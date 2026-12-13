import type { WebSocket } from 'ws';
import { maxHop, sameBotRun, sameParams, threads, type RunParams } from './threads';
import { saveOwnQueue } from './pending-store';
import { MAX_PROMPT_BYTES } from '../../shared/limits';
import { MAX_TEAM_BATCH_BYTES } from '../../shared/team-messages';
import { isBotOriginated } from '../deploy-hold';

// Fila de prompts triados como 'wait'/'merge' enquanto o turno da sessão rodava.
// Drenada (sequencialmente) no onClose do turno atual — um turno por vez, mantendo
// a invariante "1 runMsg por sessão" do cliente. merge marca p/ enquadrar como
// continuação no drain.
export interface QueuedSend extends RunParams {
  // null: server/canvas/flows.ts enqueues an in-process pending item for a
  // flow-target session that's live on THIS process but has no drainer here
  // (see runs.ts isDrainerEnabled) — same "no client attached" shape startRun
  // already handles everywhere else.
  ws: WebSocket | null;
  prompt: string;
  msgId?: string;
  merge?: boolean;
  // A plain bot→bot message: never shares a turn with anything else.
  teamMsg?: boolean;
  // Stable id, reused as the parked item id (dedupe across a restart).
  qid?: string;
  // Session to continue if this process dies before draining.
  resumeId?: string;
  at?: number;
}

const pending = new Map<string, QueuedSend[]>();
let frozen = false;

// `ws` cannot survive a restart; everything else is what the run needs.
function persist(): void {
  saveOwnQueue(new Map([...pending].map(([k, arr]) => [k, arr.map(({ ws: _ws, ...rest }) => rest)])));
}

// Shutdown: the killed children still close, and draining then would take items
// off disk just to spawn turns that die with the process.
export function freezePending(): void { frozen = true; }
export function isPendingFrozen(): boolean { return frozen; }

export function notePendingResume(sessionKey: string, resumeId: string): void {
  const arr = pending.get(sessionKey);
  if (!arr?.some((x) => x.resumeId !== resumeId)) return;
  for (const it of arr) it.resumeId = resumeId;
  persist();
}

export function framePrompt(merge: boolean | undefined, prompt: string): string {
  return merge ? `Complemento do pedido anterior:\n\n${prompt}` : prompt;
}

// Teto da fila por sessão: sem isto, marteladas num turno ocupado enfileiram sem
// limite — cada item segura um prompt (até maxPromptBytes) e um ws, a memória
// cresce a noite toda. Acima do teto, recusa com erro em vez de acumular.
export const MAX_PENDING = 50;

export function enqueuePending(sessionKey: string, item: QueuedSend): boolean {
  const arr = pending.get(sessionKey) ?? [];
  if (arr.length >= MAX_PENDING) return false;
  arr.push({
    ...item,
    at: item.at ?? Date.now(),
    qid: item.qid ?? item.msgId ?? `pn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    resumeId: item.resumeId ?? threads.get(sessionKey)?.sessionId,
  });
  pending.set(sessionKey, arr);
  persist();
  return true;
}

export function hasPending(sessionKey: string): boolean {
  return !!pending.get(sessionKey)?.length;
}

// Coalesce: junta itens CONSECUTIVOS de mesma classe (merge/wait) e mesmos params
// de turno num único --resume — vários prompts enfileirados viravam N turnos
// sequenciais, cada um re-lendo o contexto e re-pensando (latência empilhada).
// Divergência de params impede merge seguro → para o batch. A comparação campo a
// campo fica no sameParams, que deriva a lista de RUN_PARAM_KEYS: duplicá-la aqui
// foi como o `effort` ficou de fora antes, coalescendo turnos de esforço diferente.
export function sameTurnParams(a: QueuedSend, b: QueuedSend): boolean {
  if (a.merge !== b.merge || !a.teamMsg !== !b.teamMsg) return false;
  // A hop without the mark is a handoff or a village round: it runs alone.
  if (!a.teamMsg && a.teamHop !== undefined) return false;
  return a.teamMsg ? sameBotRun(a, b) : sameParams(a, b);
}

// Room for the "Complemento do pedido anterior" frame added below.
const MERGE_FRAME_BYTES = 64;

// Tira o próximo lote da fila e devolve o prompt já enquadrado. `first` carrega os
// params do turno; merge enquadra como complemento explícito.
export function takePendingBatch(sessionKey: string): { first: QueuedSend; text: string } | null {
  const arr = pending.get(sessionKey);
  if (!arr || arr.length === 0) return null;
  const first = arr.shift()!;
  const batch = [first];
  // Stop merging before the joined prompt would pass the prompt cap: two 60 KB
  // pastes merged into one 120 KB turn were rejected by startRun and BOTH lost.
  // What doesn't fit stays queued as the next batch.
  let bytes = Buffer.byteLength(first.prompt, 'utf8');
  const cap = first.teamMsg ? MAX_TEAM_BATCH_BYTES : MAX_PROMPT_BYTES - MERGE_FRAME_BYTES;
  while (arr.length && sameTurnParams(first, arr[0])) {
    const add = Buffer.byteLength(arr[0].prompt, 'utf8') + 2;
    if (bytes + add > cap) break;
    bytes += add;
    batch.push(arr.shift()!);
  }
  if (arr.length === 0) pending.delete(sessionKey);
  // Off disk BEFORE the dispatch: never delivered twice.
  persist();
  const joined = batch.map((b) => b.prompt).join('\n\n');
  return { first: first.teamMsg ? { ...first, teamHop: maxHop(batch) } : first, text: framePrompt(first.merge, joined) };
}

// Esvazia a fila de uma vez, pra migrá-la inteira pra fila estacionada (disco)
// quando os tokens acabam.
export function takeAllPending(sessionKey: string): QueuedSend[] {
  const arr = pending.get(sessionKey);
  if (!arr || arr.length === 0) return [];
  pending.delete(sessionKey);
  persist();
  return arr;
}

// Deploy hold: takes only the bot messages, in order, and leaves the human ones to
// run. Held in memory they would keep scripts/pending-live.sh blocking the deploy.
export function takeBotPending(sessionKey: string): QueuedSend[] {
  const arr = pending.get(sessionKey);
  if (!arr?.some(isBotOriginated)) return [];
  const rest = arr.filter((x) => !isBotOriginated(x));
  if (rest.length) pending.set(sessionKey, rest); else pending.delete(sessionKey);
  persist();
  return arr.filter(isBotOriginated);
}
