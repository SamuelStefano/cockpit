import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { AgentSourceSync, TeamBot, TeamBotInput } from '../shared/protocol';
import { MAX_BOTS, wouldCycle } from '../shared/team';
import { sameSource } from '../shared/agent-source';
import { withFileLockAsync } from './ws/file-lock';
import { teamFile } from './team-log';
import { recordIncident } from './ws/incidents';


export async function getTeam(): Promise<TeamBot[]> {
  try { const j = JSON.parse(await readFile(teamFile(), 'utf8')); return Array.isArray(j) ? j : []; } catch { return []; }
}

// For the parked drain, which is synchronous end to end.
export function getTeamSync(): TeamBot[] {
  try {
    const j = JSON.parse(readFileSync(teamFile(), 'utf8'));
    if (Array.isArray(j)) return j;
    reportUnreadableTeam('not-a-list');
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') reportUnreadableTeam(code ?? 'invalid-json');
  }
  return [];
}

// The drain reads the file on every tick: one incident per hour is enough.
const UNREADABLE_EVERY_MS = 3600_000;
let unreadableAt = -Infinity;
// `reason` is structural only: a JSON.parse message quotes the file's content.
function reportUnreadableTeam(reason: string): void {
  if (Date.now() - unreadableAt < UNREADABLE_EVERY_MS) return;
  unreadableAt = Date.now();
  recordIncident({ kind: 'team-unreadable', sessionKey: '-', detail: `team.json: ${reason}` });
}

async function writeTeam(list: TeamBot[]): Promise<void> {
  const file = teamFile();
  await mkdir(dirname(file), { recursive: true });
  // Per-process random tmp name: both backend processes write this file, and a
  // shared `.tmp` let one rename the other's half-written file into place.
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, JSON.stringify(list, null, 2) + '\n', 'utf8');
  await rename(tmp, file);
}

// In-process chain orders this process; the file lock orders it against the other.
let writeChain: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const locked = () => withFileLockAsync(teamFile(), fn);
  const next = writeChain.then(locked, locked);
  writeChain = next.catch(() => {});
  return next;
}

export type SaveResult = { ok: true; bots: TeamBot[] } | { ok: false; error: string };

export function saveBot(input: TeamBotInput, now = Date.now()): Promise<SaveResult> {
  return serialize(async (): Promise<SaveResult> => {
    const all = await getTeam();
    const i = all.findIndex((b) => b.id === input.id);
    if (i < 0 && all.length >= MAX_BOTS) return { ok: false, error: `a equipe já tem ${MAX_BOTS} bots` };
    if (input.parentId && !all.some((b) => b.id === input.parentId)) return { ok: false, error: 'chefe não encontrado' };
    if (wouldCycle(all, input.id, input.parentId)) return { ok: false, error: 'essa chefia formaria um ciclo' };
    const prev = i >= 0 ? all[i] : undefined;
    // sessionId and createdAt are the server's: a stale browser copy must never
    // rewind the bot's thread to an older session.
    const bot: TeamBot = { ...input, createdAt: prev?.createdAt ?? now, updatedAt: now };
    if (prev?.sessionId) bot.sessionId = prev.sessionId;
    if (prev?.previousSessionIds) bot.previousSessionIds = prev.previousSessionIds;
    // The bot form does not edit `home`/`homeSeat` yet: a save without them keeps the stored ones.
    if (bot.home === undefined && prev?.home) bot.home = prev.home;
    if (bot.homeSeat === undefined && prev?.homeSeat !== undefined) bot.homeSeat = prev.homeSeat;
    if (prev?.rotatedAt) bot.rotatedAt = prev.rotatedAt;
    if (prev?.sourceSync && bot.source && sameSource(prev.source, bot.source)) bot.sourceSync = prev.sourceSync;
    if (bot.primary) for (const b of all) if (b.id !== bot.id) delete b.primary;
    if (i >= 0) all[i] = bot; else all.push(bot);
    // Exactly one primary while the team is non-empty: the roster's lead card and
    // fatia C's "who talks to the human" both assume it exists.
    if (!all.some((b) => b.primary)) all[0].primary = true;
    await writeTeam(all);
    return { ok: true, bots: all };
  });
}

export function deleteBot(id: string, now = Date.now()): Promise<TeamBot[]> {
  return serialize(async () => {
    const all = await getTeam();
    const gone = all.find((b) => b.id === id);
    const rest = all.filter((b) => b.id !== id);
    for (const b of rest) if (b.parentId === id) { delete b.parentId; b.updatedAt = now; }
    if (gone && rest.length && !rest.some((b) => b.primary)) rest[0].primary = true;
    await writeTeam(rest);
    return rest;
  });
}

// Binds the session the bot's turn actually ran in. Returns the new list only
// when something changed, so the caller broadcasts once per real rebinding.
export function bindBotSession(id: string, sessionId: string, now = Date.now()): Promise<TeamBot[] | null> {
  return serialize(async () => {
    const all = await getTeam();
    const bot = all.find((b) => b.id === id);
    if (!bot || bot.sessionId === sessionId) return null;
    // A rotated-out session never comes back: a late turn on it would undo the rotation.
    if (bot.previousSessionIds?.includes(sessionId)) return null;
    bot.sessionId = sessionId;
    delete bot.rotatedAt;
    bot.updatedAt = now;
    await writeTeam(all);
    return all;
  });
}

// Records a parallel conversation: it speaks as the bot but never becomes the main
// session (team_send and the Kanban keep aiming at `sessionId`).
export function bindBotSideSession(id: string, sessionId: string, now = Date.now()): Promise<TeamBot[] | null> {
  return serialize(async () => {
    const all = await getTeam();
    const bot = all.find((b) => b.id === id);
    if (!bot || bot.sessionId === sessionId || bot.extraSessionIds?.includes(sessionId) || bot.previousSessionIds?.includes(sessionId)) return null;
    bot.extraSessionIds = [...(bot.extraSessionIds ?? []), sessionId].slice(-5);
    bot.updatedAt = now;
    await writeTeam(all);
    return all;
  });
}

export type RotateResult = { ok: true; bots: TeamBot[] } | { ok: false; error: string };

// Drops the bot's bound session so its next turn starts a new one. Only the server
// writes team.json (every write is serialized), and the busy check runs inside the
// serialized section so a turn cannot slip in between the check and the write.
export function rotateBotSession(id: string, isBusy: (bot: TeamBot) => boolean, now = Date.now()): Promise<RotateResult> {
  return serialize(async (): Promise<RotateResult> => {
    const all = await getTeam();
    const bot = all.find((b) => b.id === id);
    if (!bot) return { ok: false, error: 'bot não encontrado' };
    if (isBusy(bot)) return { ok: false, error: 'bot ocupado' };
    if (bot.sessionId) bot.previousSessionIds = [...(bot.previousSessionIds ?? []).filter((x) => x !== bot.sessionId), bot.sessionId].slice(-10);
    delete bot.sessionId;
    bot.rotatedAt = now;
    bot.updatedAt = now;
    await writeTeam(all);
    return { ok: true, bots: all };
  });
}

// Records the last sync of a repo-backed agent. Returns the new list for the broadcast.
export function setSourceSync(id: string, sync: AgentSourceSync): Promise<TeamBot[] | null> {
  return serialize(async () => {
    const all = await getTeam();
    const bot = all.find((b) => b.id === id);
    if (!bot?.source) return null;
    bot.sourceSync = sync;
    await writeTeam(all);
    return all;
  });
}
