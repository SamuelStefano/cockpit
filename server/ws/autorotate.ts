import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TeamBot } from '../../shared/protocol';
import { botThreadKey } from '../../shared/team';
import { checkHandoff } from '../../shared/bot-handoff';
import { isAgentModel } from '../../shared/agents';
import { lastUsageOf } from '../db';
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
const TICK_MS = 60_000;
const TAIL_BYTES = 2_000_000;

export function autoRotateLimit(): number {
  const n = Number(process.env.COCKPIT_AUTOROTATE_TOKENS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_LIMIT;
}

const statePath = () => process.env.COCKPIT_AUTOROTATE_STATE ?? join(homedir(), '.cockpit', 'autorotate.json');

export interface RotateInput {
  now: number;
  limit: number;
  ctxTokens?: number;
  blocked?: string;
  lastActivity?: number;
  handoff?: { ok: boolean; mtime: number };
  askedAt?: number;
}

export function decideRotation(i: RotateInput): 'wait' | 'ask' | 'rotate' {
  if (i.ctxTokens === undefined || i.ctxTokens < i.limit || i.blocked) return 'wait';
  if (i.lastActivity === undefined || i.now - i.lastActivity < QUIET_MS) return 'wait';
  if (i.handoff?.ok && i.handoff.mtime >= i.lastActivity - HANDOFF_SLACK_MS) return 'rotate';
  if (i.askedAt !== undefined && i.now - i.askedAt < ASK_EVERY_MS) return 'wait';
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

// A question or plan the human has not answered yet: no prompt came after it.
export function openPrompt(transcript: string): boolean {
  let open = false;
  for (const line of transcript.split('\n')) {
    let j: { type?: string; isSidechain?: boolean; isMeta?: boolean; message?: { content?: unknown } };
    try { j = JSON.parse(line); } catch { continue; }
    if (!j || j.isSidechain || j.isMeta) continue;
    const c = j.message?.content;
    const blocks = Array.isArray(c) ? (c as { type?: string; name?: string }[]) : [];
    if (j.type === 'assistant' && blocks.some((b) => b.type === 'tool_use' && (b.name === 'AskUserQuestion' || b.name === 'ExitPlanMode'))) open = true;
    else if (j.type === 'user' && (typeof c === 'string' || blocks.some((b) => b.type === 'text'))) {
      if (!JSON.stringify(c).includes('[Request interrupted')) open = false;
    }
  }
  return open;
}

function lastActivityOf(sid: string): number | undefined {
  const path = sessionPath(sid);
  if (!path) return undefined;
  try {
    const st = statSync(path);
    const text = readFileSync(path).subarray(-TAIL_BYTES).toString('utf8');
    return openPrompt(text) ? undefined : st.mtimeMs;
  } catch {
    return undefined;
  }
}

function handoffOf(botId: string): RotateInput['handoff'] {
  try {
    const path = handoffPath(botId);
    return { ok: checkHandoff(readFileSync(path, 'utf8')).ok, mtime: statSync(path).mtimeMs };
  } catch {
    return undefined;
  }
}

function writeAsked(asked: Record<string, number>): void {
  const path = statePath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.tmp`, JSON.stringify(asked), 'utf8');
  renameSync(`${path}.tmp`, path);
}

export function handoffRequest(botId: string): string {
  return `Seu contexto está grande e o Deck vai abrir um chat novo para você. Escreva o handoff em ${handoffPath(botId)}, com até 300 palavras, sem segredos. Não faça mais nada.`;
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
    ws: null, sessionKey: key, prompt: handoffRequest(bot.id), resumeId: sid, queued: true, msgId: `autorotate-${now.toString(36)}`,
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
  if (process.env.COCKPIT_AUTOROTATE === '0' || isTeamPaused()) return;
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
      lastActivity: lastActivityOf(sid),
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
