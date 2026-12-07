import type { WebSocket } from 'ws';
import type { ClientMsg, Message, ServerMsg, ToolCall } from '../../shared/protocol';
import { botIdFromKey } from '../../shared/team';
import { releaseDelta } from '../../shared/team-talk';
import { redactText } from '../../shared/diag';
import { WATCH_COMMAND_MAX, WATCH_MAX_ITEMS, WATCH_TEXT_MAX, type WatchItem } from '../../shared/team-watch';
import type { Role } from '../auth';
import { parseSession } from '../sessions/parse';
import { getTeam } from '../team';
import { redactSecrets } from '../redact-secrets';
import { authorize } from './authz';
import { addBroadcastTap, send } from './broadcast';
import { threads } from './threads';

// Admin-only: a bot's current session streamed into the village modal. Text is
// masked with the same rules as the chat (redactText for the talk dialog, redactSecrets
// for the live view) before it leaves this module; the canvas gets none of it.
interface Sub { botId: string; delta: string; thinking: string }
const subs = new Map<WebSocket, Sub>();
let untap: (() => void) | null = null;

const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const SHELL = /^(Bash|PowerShell|Shell)$/i;

export const maskWatchText = (s: string, max = WATCH_TEXT_MAX): string => redactSecrets(redactText(s.slice(0, max * 2))).slice(0, max);

const commandItem = (t: ToolCall): Extract<WatchItem, { kind: 'command' }> => ({
  kind: 'command', id: t.id, command: maskWatchText(t.command || t.label || '', WATCH_COMMAND_MAX), status: t.status, ...(t.exit !== undefined ? { exit: t.exit } : {}),
});

export function watchItemsFrom(messages: Message[]): WatchItem[] {
  const items: WatchItem[] = [];
  for (const m of messages) {
    if (m.role === 'user') items.push({ kind: 'message', id: m.id, role: 'user', text: maskWatchText(m.text), ts: m.ts });
    else if (m.role === 'assistant') {
      m.blocks.forEach((b, i) => {
        const id = `${m.id}:${i}`;
        if (b.type === 'text') items.push({ kind: 'message', id, role: 'assistant', text: maskWatchText(b.md), ts: m.ts });
        else if (b.type === 'thinking') items.push({ kind: 'thinking', id, text: maskWatchText(b.text) });
        else if (b.type === 'tool' && SHELL.test(b.tool.name)) items.push(commandItem(b.tool));
      });
    }
  }
  return items.slice(-WATCH_MAX_ITEMS);
}

const ownerOf = (sessionKey: string): string | undefined => threads.get(sessionKey)?.params.botId ?? botIdFromKey(sessionKey) ?? undefined;

function emit(botId: string, chunk: Extract<ServerMsg, { t: 'team-watch-chunk' }>['chunk'], only?: WebSocket): void {
  for (const [ws, sub] of subs) if (sub.botId === botId && (!only || ws === only)) send(ws, { t: 'team-watch-chunk', botId, chunk });
}

function flush(botId: string): void {
  for (const [ws, sub] of subs) {
    if (sub.botId !== botId) continue;
    if (sub.delta.trim()) send(ws, { t: 'team-watch-chunk', botId, chunk: { kind: 'delta', text: maskWatchText(releaseDelta(sub.delta, ' ').out.trimEnd()) } });
    if (sub.thinking.trim()) send(ws, { t: 'team-watch-chunk', botId, chunk: { kind: 'thinking', text: maskWatchText(releaseDelta(sub.thinking, ' ').out.trimEnd()) } });
    sub.delta = '';
    sub.thinking = '';
  }
}

function stream(botId: string, field: 'delta' | 'thinking', text: string): void {
  for (const [ws, sub] of subs) {
    if (sub.botId !== botId) continue;
    const r = releaseDelta(sub[field], text);
    sub[field] = r.tail;
    if (r.out) send(ws, { t: 'team-watch-chunk', botId, chunk: { kind: field, text: redactSecrets(r.out) } });
  }
}

function onFrame(m: ServerMsg): void {
  if (subs.size === 0 || !('sessionKey' in m) || typeof m.sessionKey !== 'string') return;
  const botId = ownerOf(m.sessionKey);
  if (!botId) return;
  if (m.t === 'delta') stream(botId, 'delta', m.text);
  else if (m.t === 'thinking') stream(botId, 'thinking', m.text);
  else if (m.t === 'tool') { if (SHELL.test(m.tool.name)) emit(botId, { kind: 'command', item: commandItem(m.tool) }); }
  else if (m.t === 'done') { flush(botId); emit(botId, { kind: 'done' }); }
  else if (m.t === 'error') { flush(botId); emit(botId, { kind: 'error', message: maskWatchText(m.message, 400) }); }
}

function drop(ws: WebSocket): void {
  subs.delete(ws);
  if (subs.size === 0) { untap?.(); untap = null; }
}

export async function sendWatch(ws: WebSocket, msg: Extract<ClientMsg, { t: 'team-watch-get' }>, role?: Role): Promise<void> {
  if (!role || !authorize(role, 'team-watch-get')) return;
  if (typeof msg.botId !== 'string' || !ID_RE.test(msg.botId)) { send(ws, { t: 'error', message: 'bot inválido' }); return; }
  const botId = msg.botId;
  const bot = (await getTeam()).find((b) => b.id === botId);
  if (!bot) { send(ws, { t: 'error', message: 'bot não encontrado' }); return; }
  if (!subs.has(ws)) ws.on('close', () => drop(ws));
  subs.set(ws, { botId, delta: '', thinking: '' });
  untap ??= addBroadcastTap(onFrame);
  if (!bot.sessionId) { send(ws, { t: 'team-watch', botId, state: 'no-session', items: [] }); return; }
  try {
    const parsed = await parseSession(bot.sessionId);
    send(ws, { t: 'team-watch', botId, state: 'ready', items: parsed ? watchItemsFrom(parsed.messages) : [] });
  } catch {
    send(ws, { t: 'team-watch', botId, state: 'error', items: [], message: 'Não consegui ler a sessão.' });
  }
}

export function stopWatch(ws: WebSocket, role?: Role): void {
  if (!role || !authorize(role, 'team-watch-stop')) return;
  drop(ws);
}

export function _resetWatchForTests(): void {
  subs.clear();
  untap?.(); untap = null;
}
