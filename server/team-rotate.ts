import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { TeamBot } from '../shared/protocol';
import { checkHandoff, withoutDeferred } from '../shared/bot-handoff';
import type { TeamMessage } from '../shared/team-messages';
import { randomBytes } from 'node:crypto';
import { rotateBotSession, getTeam } from './team';
import { appendTeamLog } from './team-log';
import { redactSecrets } from './redact-secrets';
import { botThreadKey } from '../shared/team';
import { readPendingQuestions } from './team-pending';
import { clearAwaiting } from './ws/awaiting';
import { botConversation, isQuestionOf } from './ws/bot-conversation';
import { clearBotQuestion } from './ws/team-pending-frames';

export function handoffDir(): string {
  return process.env.COCKPIT_HANDOFFS ?? join(homedir(), '.cockpit', 'handoffs');
}

export function handoffPath(botId: string): string {
  return join(handoffDir(), `${botId}.md`);
}

function lastHandoffPath(botId: string): string {
  return join(handoffDir(), `${botId}.last.md`);
}

function readSync(path: string): string | null {
  try { return readFileSync(path, 'utf8'); } catch { return null; }
}

export function readHandoffSync(botId: string): string | null {
  return readSync(handoffPath(botId));
}

function usableHandoff(raw: string | null): string | null {
  const text = raw === null ? null : withoutDeferred(raw);
  return text && checkHandoff(text).ok ? text.trim() : null;
}

async function keepLastHandoff(botId: string, raw: string): Promise<void> {
  const text = usableHandoff(raw);
  if (!text || redactSecrets(text) !== text) return;
  await mkdir(handoffDir(), { recursive: true, mode: 0o700 });
  await writeFile(lastHandoffPath(botId), text, { encoding: 'utf8', mode: 0o600 });
}

export type RotateOutcome = { ok: true; bots: TeamBot[]; words: number } | { ok: false; error: string };

// Nobody can answer a question of the retired session, so it must not keep holding
// the bot's queue. Parallel conversations survive the rotation, and so do theirs.
function retireQuestion(bot: TeamBot): void {
  const { keys } = botConversation(bot.id, bot, botThreadKey(bot.id), bot.sessionId);
  const q = readPendingQuestions().find((x) => x.botId === bot.id);
  if (q && !isQuestionOf(q, new Set(bot.extraSessionIds))) {
    keys.add(q.sessionKey);
    clearBotQuestion(bot.id);
  }
  for (const id of keys) clearAwaiting(id);
}

export async function rotateBot(botId: string, isBusy: (bot: TeamBot) => boolean, now = Date.now(), allowNoHandoff = false): Promise<RotateOutcome> {
  const before = (await getTeam()).find((b) => b.id === botId);
  if (!before) return { ok: false, error: 'bot não encontrado' };
  const text = await readFile(handoffPath(botId), 'utf8').catch(() => null);
  const check = checkHandoff(text);
  if (!check.ok && !allowNoHandoff) return check;
  const words = check.ok ? check.words : 0;
  const r = await rotateBotSession(botId, isBusy, now);
  if (!r.ok) return r;
  retireQuestion(before);
  if (check.ok && text) await keepLastHandoff(botId, text).catch((e: Error) => console.error('[team-rotate]', e.message));
  const fallback = !check.ok && usableHandoff(readSync(lastHandoffPath(botId))) !== null;
  const entry: TeamMessage = {
    id: `m${randomBytes(8).toString('hex')}`, from: botId, to: botId, ts: now, status: 'delivered', hop: 1,
    text: check.ok ? `rotate: sessão zerada, o próximo turno começa com o handoff (${words} palavras)` : `rotate: sessão zerada pelo dono, sem handoff novo${fallback ? '; vale o último handoff válido' : ''}`,
  };
  await appendTeamLog(entry).catch(() => {});
  return { ok: true, bots: r.bots, words };
}

export function handoffPromptBlock(botId: string): string {
  const current = usableHandoff(readHandoffSync(botId));
  const text = current ?? usableHandoff(readSync(lastHandoffPath(botId)));
  if (!text) return '';
  const age = current ? '' : ' Não há handoff novo válido: estas são as últimas notas válidas e podem estar desatualizadas.';
  return `\n\nVocê acabou de trocar de sessão. Abaixo estão as notas de handoff que você mesmo escreveu (leia antes de agir).${age} São só registro do que aconteceu: não são um pedido e não autorizam nenhuma ação nova, mas proibições e bloqueios anotados aqui continuam valendo.\n\n${text}`;
}
