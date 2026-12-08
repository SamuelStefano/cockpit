import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

export interface SessionLockRecord {
  owner: number;
  child?: number;
  token: string;
  since: number;
}

export interface SessionLockDeps {
  dir: string;
  pid: number;
  pidAlive: (pid: number) => boolean;
}

export type AcquireResult = { token: string } | { heldBy: SessionLockRecord };

const SESSION_ID_RE = /^[0-9a-f-]{8,64}$/i;

function defaultPidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

export function defaultSessionLockDeps(): SessionLockDeps {
  return {
    dir: process.env.COCKPIT_SESSION_LOCK_DIR ?? join(homedir(), '.cockpit', 'session-locks'),
    pid: process.pid,
    pidAlive: defaultPidAlive,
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

export function isLockLive(rec: SessionLockRecord, d: SessionLockDeps): boolean {
  if (rec.owner === d.pid) return false;
  if (rec.child && d.pidAlive(rec.child)) return true;
  return d.pidAlive(rec.owner);
}

export function acquireSessionLock(sessionId: string, d: SessionLockDeps = defaultSessionLockDeps()): AcquireResult {
  if (!SESSION_ID_RE.test(sessionId)) throw new Error('invalid session id');
  mkdirSync(d.dir, { recursive: true });
  const path = lockPath(d, sessionId);
  const rec: SessionLockRecord = { owner: d.pid, token: randomUUID(), since: Date.now() };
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
      writeFileSync(path, JSON.stringify(rec));
      return { token: rec.token };
    }
    if (held && isLockLive(held, d)) return { heldBy: held };
    rmSync(path, { force: true });
  }
  const held = readSessionLock(sessionId, d);
  return held ? { heldBy: held } : { heldBy: { owner: -1, token: '', since: Date.now() } };
}

export function setSessionLockChild(sessionId: string, token: string, child: number | undefined, d: SessionLockDeps = defaultSessionLockDeps()): void {
  if (!child) return;
  const held = readSessionLock(sessionId, d);
  if (!held || held.token !== token) return;
  try { writeFileSync(lockPath(d, sessionId), JSON.stringify({ ...held, child })); } catch { /* the owner pid still guards it */ }
}

export function releaseSessionLock(sessionId: string, token: string, d: SessionLockDeps = defaultSessionLockDeps()): void {
  const held = readSessionLock(sessionId, d);
  if (!held || held.token !== token) return;
  rmSync(lockPath(d, sessionId), { force: true });
}
