import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

export interface SessionLockRecord {
  owner: number;
  ownerStart?: string;
  child?: number;
  childStart?: string;
  token: string;
  since: number;
}

export interface SessionLockDeps {
  dir: string;
  pid: number;
  pidAlive: (pid: number) => boolean;
  procStart: (pid: number) => string | undefined;
  cmdline: (pid: number) => string | undefined;
  resumeProcs: (sessionId: string) => number[];
  now: () => number;
}

export interface AcquireOptions {
  takeover?: string;
  isOwnLive?: (token: string) => boolean;
}

export type AcquireResult = { token: string } | { heldBy: SessionLockRecord };

export const NO_CHILD_GRACE_MS = 60_000;
export const UNVERIFIED_MAX_AGE_MS = 30 * 60_000;
const SESSION_ID_RE = /^[0-9a-f-]{8,64}$/i;
const DECK_PROC_RE = /node|claude|tsx|bun/i;

function defaultPidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

export function parseProcStart(stat: string): string | undefined {
  const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  return rest[19] || undefined;
}

function defaultProcStart(pid: number): string | undefined {
  try { return parseProcStart(readFileSync(`/proc/${pid}/stat`, 'utf8')); } catch { return undefined; }
}

function defaultCmdline(pid: number): string | undefined {
  try { return readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' '); } catch { return undefined; }
}

function defaultResumeProcs(sessionId: string): number[] {
  const out: number[] = [];
  let names: string[];
  try { names = readdirSync('/proc'); } catch { return out; }
  for (const n of names) {
    if (!/^\d+$/.test(n)) continue;
    const parts = defaultCmdline(Number(n))?.split(' ');
    if (!parts) continue;
    const i = parts.indexOf('--resume');
    if (i >= 0 && parts[i + 1] === sessionId && parts.some((p) => /claude/.test(p))) out.push(Number(n));
  }
  return out;
}

export function defaultSessionLockDeps(): SessionLockDeps {
  return {
    dir: process.env.COCKPIT_SESSION_LOCK_DIR ?? join(homedir(), '.cockpit', 'session-locks'),
    pid: process.pid,
    pidAlive: defaultPidAlive,
    procStart: defaultProcStart,
    cmdline: defaultCmdline,
    resumeProcs: defaultResumeProcs,
    now: Date.now,
  };
}

function lockPath(d: SessionLockDeps, sessionId: string): string {
  return join(d.dir, `${sessionId}.lock`);
}

export function readSessionLock(sessionId: string, d: SessionLockDeps = defaultSessionLockDeps()): SessionLockRecord | undefined {
  try {
    const rec = JSON.parse(readFileSync(lockPath(d, sessionId), 'utf8')) as SessionLockRecord;
    return typeof rec?.owner === 'number' && typeof rec.token === 'string' ? rec : undefined;
  } catch { return undefined; }
}

type Identity = 'same' | 'reused' | 'unknown' | 'dead';

function identity(d: SessionLockDeps, pid: number, start: string | undefined): Identity {
  if (!d.pidAlive(pid)) return 'dead';
  const cur = d.procStart(pid);
  if (start !== undefined && cur !== undefined) return cur === start ? 'same' : 'reused';
  const cmd = d.cmdline(pid);
  if (cmd !== undefined) return DECK_PROC_RE.test(cmd) ? 'unknown' : 'reused';
  return 'unknown';
}

export function isLockLive(rec: SessionLockRecord, d: SessionLockDeps, sessionId?: string): boolean {
  const age = d.now() - rec.since;
  const child = rec.child ? identity(d, rec.child, rec.childStart) : 'dead';
  if (child === 'same') return true;
  if (child === 'unknown' && age < UNVERIFIED_MAX_AGE_MS) return true;
  const owner = identity(d, rec.owner, rec.ownerStart);
  if (owner === 'same') return true;
  if (owner === 'unknown' && age < UNVERIFIED_MAX_AGE_MS) return true;
  if (!rec.child && age < NO_CHILD_GRACE_MS) return true;
  if (sessionId && d.resumeProcs(sessionId).some((p) => p !== d.pid)) return true;
  return false;
}

export function acquireSessionLock(sessionId: string, d: SessionLockDeps = defaultSessionLockDeps(), opts: AcquireOptions = {}): AcquireResult {
  if (!SESSION_ID_RE.test(sessionId)) throw new Error('invalid session id');
  mkdirSync(d.dir, { recursive: true });
  const path = lockPath(d, sessionId);
  const rec: SessionLockRecord = { owner: d.pid, ownerStart: d.procStart(d.pid), token: randomUUID(), since: d.now() };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fd = openSync(path, 'wx');
      try { writeSync(fd, JSON.stringify(rec)); } finally { closeSync(fd); }
      return { token: rec.token };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
    const held = readSessionLock(sessionId, d);
    if (held && held.owner === d.pid) {
      const mine = opts.takeover === held.token || opts.isOwnLive?.(held.token) === false;
      if (!mine) return { heldBy: held };
      rmSync(path, { force: true });
      continue;
    }
    if (held && isLockLive(held, d, sessionId)) return { heldBy: held };
    rmSync(path, { force: true });
  }
  const held = readSessionLock(sessionId, d);
  return { heldBy: held ?? { owner: -1, token: '', since: d.now() } };
}

export function setSessionLockChild(sessionId: string, token: string, child: number | undefined, d: SessionLockDeps = defaultSessionLockDeps()): void {
  if (!child) return;
  const held = readSessionLock(sessionId, d);
  if (!held || held.token !== token) return;
  try { writeFileSync(lockPath(d, sessionId), JSON.stringify({ ...held, child, childStart: d.procStart(child) })); } catch { /* the owner pid still guards it */ }
}

export function releaseSessionLock(sessionId: string, token: string, d: SessionLockDeps = defaultSessionLockDeps()): void {
  const held = readSessionLock(sessionId, d);
  if (!held || held.token !== token) return;
  rmSync(lockPath(d, sessionId), { force: true });
}
