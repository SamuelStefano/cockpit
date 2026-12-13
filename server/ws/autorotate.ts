import { closeSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TeamBot } from '../../shared/protocol';
import { botThreadKey } from '../../shared/team';
import { checkHandoff } from '../../shared/bot-handoff';
import { isAgentModel } from '../../shared/agents';
import { lastUsageOf } from '../db';
import { redactSecrets } from '../redact-secrets';
import { readAliveSessionIds } from '../canvas/cv-liveness';
import { sessionPath } from '../sessions/records';
import { getTeam } from '../team';
import { handoffPath, rotateBot } from '../team-rotate';
import { botTurnParams, botDenyRules } from '../team-prompt';
import { isTeamPaused, teamOutboxDir } from '../team-log';
import { teamPendingFile } from '../team-pending';
import { executorConfigured } from '../heavy-executor';
import { readMemoriesSafe } from '../memories';
import { AWAITING_PATH } from './awaiting';
import { PARKED_PATH } from './parked';
import { LIVE_PATH } from './recover';
import { resumableId } from './resume';
import { readSessionLock, isLockLive, defaultSessionLockDeps } from './session-run-lock';
import { hasPending } from './pending';
import { botLiveKey, hasResumeOffer, startRun } from './runs';
import { isDeployHeld } from '../deploy-hold';
import { threads } from './threads';
import { ctxVerdict, inResetCooldown } from './ctx-guard';
import { quotaHold } from './quota';
import { authHold } from './auth-health';
import { memoryVerdict, readMemInfo } from './mem-guard';
import { getLastPlanUsage } from './usage-plan';
import { broadcast } from './broadcast';
import { scheduleTeamStatePush } from './team-state-push';

export const DEFAULT_LIMIT = 200_000;
export const QUIET_MS = 3 * 60_000;
export const HANDOFF_SLACK_MS = 15 * 60_000;
export const ASK_EVERY_MS = 6 * 60 * 60_000;
export const REASK_FLOOR_MS = 30 * 60_000;
export const QUESTION_QUIET_MS = 60 * 60_000;
export const MIN_LIMIT = 100_000;
const TICK_MS = 60_000;
const TAIL_BYTES = 2_000_000;

export function autoRotateLimit(): number {
  const n = Number(process.env.COCKPIT_AUTOROTATE_TOKENS);
  return Number.isFinite(n) && n > 0 ? Math.max(n, MIN_LIMIT) : DEFAULT_LIMIT;
}

export function autoRotateOff(): boolean {
  return ['0', 'false', 'off'].includes((process.env.COCKPIT_AUTOROTATE ?? '').trim().toLowerCase());
}

const statePath = () => process.env.COCKPIT_AUTOROTATE_STATE ?? join(homedir(), '.cockpit', 'autorotate.json');

export interface RotateInput {
  now: number;
  limit: number;
  ctxTokens?: number;
  blocked?: string;
  lastActivity?: number;
  lastInbound?: number;
  endsWithQuestion?: boolean;
  handoff?: { ok: boolean; mtime: number };
  askedAt?: number;
}

export function decideRotation(i: RotateInput): 'wait' | 'ask' | 'rotate' {
  if (i.ctxTokens === undefined || i.ctxTokens < i.limit || i.blocked) return 'wait';
  if (i.lastActivity === undefined || i.now - i.lastActivity < (i.endsWithQuestion ? QUESTION_QUIET_MS : QUIET_MS)) return 'wait';
  // The handoff must have seen every message; the slack only covers the bot's own trailing output.
  if (i.handoff?.ok && i.lastInbound !== undefined && i.handoff.mtime > i.lastInbound && i.handoff.mtime >= i.lastActivity - HANDOFF_SLACK_MS) return 'rotate';
  if (i.askedAt !== undefined) {
    const since = i.now - i.askedAt;
    const newInbound = i.lastInbound !== undefined && i.lastInbound > i.askedAt;
    if (since < (newInbound ? REASK_FLOOR_MS : ASK_EVERY_MS)) return 'wait';
  }
  return 'ask';
}

// Missing file = empty; unreadable or corrupt throws, so the caller does nothing.
function readStrict(path: string): unknown {
  let text: string;
  try { text = readFileSync(path, 'utf8'); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw e; }
  return JSON.parse(text);
}

function queuedInOutbox(botId: string): boolean {
  return [teamOutboxDir(), join(teamOutboxDir(), 'processing')].some((dir) => {
    let names: string[];
    try { names = readdirSync(dir); }
    catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false; throw e; }
    return names.filter((n) => n.endsWith('.json')).some((n) => (readStrict(join(dir, n)) as { to?: unknown } | undefined)?.to === botId);
  });
}

export function blockedReason(bot: TeamBot, sid: string): string | undefined {
  try {
    const key = botThreadKey(bot.id);
    const keys = [sid, key];
    if (botLiveKey(bot.id, sid) || keys.some((k) => threads.has(k))) return 'running';
    const lockDeps = defaultSessionLockDeps();
    const lock = readSessionLock(sid, lockDeps);
    if (lock && isLockLive(lock, lockDeps, sid)) return 'locked';
    const live = Object.values((readStrict(LIVE_PATH) ?? {}) as Record<string, { sessionId?: string; sessionKey?: string; params?: { botId?: string; botSide?: boolean } }>);
    if (live.some((r) => r.sessionId === sid || keys.includes(r.sessionKey ?? '') || (r.params?.botId === bot.id && !r.params.botSide))) return 'live-run';
    const awaiting = (readStrict(AWAITING_PATH) ?? []) as string[];
    if (keys.some((k) => awaiting.includes(k))) return 'awaiting';
    const questions = (readStrict(teamPendingFile()) ?? []) as { botId?: string }[];
    if (questions.some((q) => q.botId === bot.id)) return 'question';
    const parked = Object.entries((readStrict(PARKED_PATH) ?? {}) as Record<string, { resumeId?: string; botId?: string }[]>);
    if (parked.some(([k, items]) => items.length && (keys.includes(k) || items.some((x) => x.resumeId === sid || x.botId === bot.id)))) return 'parked';
    if (keys.some(hasPending) || queuedInOutbox(bot.id)) return 'queued';
    if (keys.some(hasResumeOffer)) return 'resume-offer';
    return undefined;
  } catch {
    return 'unknown';
  }
}

export interface TranscriptState { open: boolean; lastInbound?: number; endsWithQuestion: boolean }

// `open`: a question or plan nobody answered. `lastInbound`: the newest message that
// reached the bot (person, peer, routine), not counting our own handoff request.
export function scanTranscript(transcript: string, ownRequest: string, undated: number): TranscriptState {
  const out: TranscriptState = { open: false, endsWithQuestion: false };
  for (const line of transcript.split('\n')) {
    let j: {
      type?: string; isSidechain?: boolean; isMeta?: boolean; timestamp?: string;
      message?: { content?: unknown }; attachment?: { type?: string; prompt?: unknown };
    };
    try { j = JSON.parse(line); } catch { continue; }
    if (!j || j.isSidechain || j.isMeta) continue;
    const queued = j.type === 'attachment' && j.attachment?.type === 'queued_command';
    const c = queued ? j.attachment?.prompt : j.message?.content;
    const blocks = Array.isArray(c) ? (c as { type?: string; name?: string; text?: string }[]) : [];
    const text = typeof c === 'string' ? c : blocks.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n');
    if (j.type === 'assistant') {
      if (blocks.some((b) => b.type === 'tool_use' && (b.name === 'AskUserQuestion' || b.name === 'ExitPlanMode'))) out.open = true;
      if (text.trim()) out.endsWithQuestion = /\?[\s*_`"')\]]*$/.test(text);
    } else if ((j.type === 'user' || queued) && (typeof c === 'string' || blocks.some((b) => b.type !== 'tool_result'))) {
      if (text.startsWith('[Request interrupted')) continue;
      out.open = false;
      if (text.trim() === ownRequest || text.trim().startsWith(`${ownRequest} ${REFUSED}`)) continue;
      const at = Date.parse(j.timestamp ?? '');
      out.lastInbound = Math.max(out.lastInbound ?? 0, Number.isFinite(at) ? at : undated);
    }
  }
  return out;
}

export function readTail(path: string, max = TAIL_BYTES): { text: string; mtime: number } {
  const fd = openSync(path, 'r');
  try {
    const st = fstatSync(fd);
    const buf = Buffer.alloc(Math.min(st.size, max));
    const n = readSync(fd, buf, 0, buf.length, st.size - buf.length);
    return { text: buf.toString('utf8', 0, n), mtime: st.mtimeMs };
  } finally {
    closeSync(fd);
  }
}

function transcriptOf(botId: string, sid: string): Pick<RotateInput, 'lastActivity' | 'lastInbound' | 'endsWithQuestion'> {
  const path = sessionPath(sid);
  if (!path) return {};
  try {
    const { text, mtime } = readTail(path);
    const { open, lastInbound, endsWithQuestion } = scanTranscript(text, handoffRequest(botId), mtime);
    return open ? {} : { lastActivity: mtime, lastInbound, endsWithQuestion };
  } catch {
    return {};
  }
}

// Allowlist only: a command with free arguments can carry the literal itself. Anything glued
// after the `)`, or after its closing quote, would be part of the value.
const SAFE_SUBSTITUTION = /\$\(gh auth token\)(?=["']?(?:[\s;&,]|$))/g;

export function secretLines(text: string): number[] {
  const scanned = text.replace(SAFE_SUBSTITUTION, '$$_');
  if (redactSecrets(scanned) === scanned) return [];
  const lines = scanned.split('\n');
  const hits = lines.flatMap((l, i) => (redactSecrets(l) === l ? [] : [i + 1]));
  if (hits.length) return hits;
  // A key and its value on different lines only match together.
  const end = lines.findIndex((_, i) => {
    const head = lines.slice(0, i + 1).join('\n');
    return redactSecrets(head) !== head;
  });
  return [end + 1];
}

function refusedLines(botId: string): number[] {
  try { return secretLines(readFileSync(handoffPath(botId), 'utf8')); } catch { return []; }
}

function handoffOf(botId: string): RotateInput['handoff'] {
  try {
    const path = handoffPath(botId);
    const text = readFileSync(path, 'utf8');
    return { ok: checkHandoff(text).ok && secretLines(text).length === 0, mtime: statSync(path).mtimeMs };
  } catch {
    return undefined;
  }
}

function writeAsked(asked: Record<string, number>): void {
  const path = statePath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.tmp`, JSON.stringify(asked), { encoding: 'utf8', mode: 0o600 });
  renameSync(`${path}.tmp`, path);
}

const REFUSED = 'O handoff atual foi recusado porque parece conter um segredo';

export function handoffRequest(botId: string, secretAt: number[] = []): string {
  const base = `Seu contexto está grande e o Deck vai abrir um chat novo para você. Escreva o handoff em ${handoffPath(botId)}, com até 300 palavras, sem segredos. Não faça mais nada.`;
  if (!secretAt.length) return base;
  return `${base} ${REFUSED} (linha ${secretAt.join(', ')}). Reescreva sem o valor.`;
}

async function askHandoff(team: TeamBot[], bot: TeamBot, sid: string, now: number): Promise<boolean> {
  const key = botThreadKey(bot.id);
  const turn = botTurnParams(team, key, undefined, await readMemoriesSafe(), executorConfigured());
  if (!turn || turn.resumeId !== sid || !resumableId(sid)) return false;
  const denied = await botDenyRules(turn);
  if (!isAgentModel(turn.model)) {
    const { kind } = ctxVerdict({ sessionId: sid, sessionKey: key, usage: getLastPlanUsage() });
    if (kind === 'quota' || kind === 'cold-busy' || authHold() || quotaHold() || inResetCooldown()) return false;
  }
  if (memoryVerdict(readMemInfo()) === 'low' || blockedReason(bot, sid)) return false;
  const asked = (readStrict(statePath()) ?? {}) as Record<string, number>;
  const recent = Object.fromEntries(Object.entries(asked).filter(([, at]) => now - at < ASK_EVERY_MS));
  writeAsked({ ...recent, [sid]: now });
  // queued: an explicit prompt, so the context hard cap must not reject it.
  startRun({
    ws: null, sessionKey: key, prompt: handoffRequest(bot.id, refusedLines(bot.id)), resumeId: sid, queued: true, msgId: `autorotate-${now.toString(36)}`,
    mode: turn.mode, model: turn.model, effort: turn.effort ?? 'low', botId: bot.id,
    appendSystemPrompt: turn.appendSystemPrompt, profile: turn.profile,
    ...(denied.length ? { disallowedSkills: denied } : {}),
  });
  if (threads.has(key)) return true;
  writeAsked(recent);
  return false;
}

// One action per tick: handoff turns and cold starts never pile up.
export async function autoRotateTick(now = Date.now()): Promise<void> {
  // A handoff request is a new bot turn: it waits out a deploy hold like the others.
  if (autoRotateOff() || isTeamPaused() || isDeployHeld()) return;
  const team = await getTeam();
  const limit = autoRotateLimit();
  for (const bot of team) {
    const sid = bot.sessionId;
    if (!sid || bot.id.endsWith('-e2e') || bot.name.endsWith('-e2e')) continue;
    const ctxTokens = lastUsageOf(sid)?.ctxTokens;
    if (ctxTokens === undefined || ctxTokens < limit) continue;
    const alive = await readAliveSessionIds();
    const asked = (readStrict(statePath()) ?? {}) as Record<string, number>;
    const action = decideRotation({
      now, limit, ctxTokens,
      blocked: alive.includes(sid) ? 'process' : blockedReason(bot, sid),
      ...transcriptOf(bot.id, sid),
      handoff: handoffOf(bot.id),
      askedAt: asked[sid],
    });
    if (action === 'rotate') {
      const r = await rotateBot(bot.id, (b) => b.sessionId !== sid || !!blockedReason(b, sid), now);
      if (!r.ok) continue;
      broadcast({ t: 'team', bots: r.bots });
      scheduleTeamStatePush();
      return;
    }
    if (action === 'ask' && await askHandoff(team, bot, sid, now)) return;
  }
}

// Agent process only, like the parked drainer: two tickers would ask twice.
export function startAutoRotate(): void {
  const loop = () => {
    void autoRotateTick()
      .catch((e) => console.error('[autorotate]', (e as Error).message))
      .finally(() => { setTimeout(loop, TICK_MS).unref(); });
  };
  setTimeout(loop, TICK_MS).unref();
}
