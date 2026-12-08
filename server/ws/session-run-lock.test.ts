import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acquireSessionLock, releaseSessionLock, setSessionLockChild, readSessionLock, type SessionLockDeps } from './session-run-lock';

const SID = 'bdc3dd93-a4be-4444-8310-d7190c56a1e8';
let dir: string;
let alive: Set<number>;
const deps = (pid: number): SessionLockDeps => ({ dir, pid, pidAlive: (p) => alive.has(p) });

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'deck-session-lock-')); alive = new Set([100, 200]); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe('session run lock', () => {
  it('refuses a second process while the first holds the session', () => {
    const a = acquireSessionLock(SID, deps(100));
    expect('token' in a).toBe(true);
    const b = acquireSessionLock(SID, deps(200));
    expect('heldBy' in b && b.heldBy.owner).toBe(100);
  });

  it('lets the other process in once the holder releases', () => {
    const a = acquireSessionLock(SID, deps(100));
    if (!('token' in a)) throw new Error('expected lock');
    releaseSessionLock(SID, a.token, deps(100));
    expect('token' in acquireSessionLock(SID, deps(200))).toBe(true);
  });

  it('takes over a lock whose owner and child are dead', () => {
    const a = acquireSessionLock(SID, deps(100));
    if (!('token' in a)) throw new Error('expected lock');
    setSessionLockChild(SID, a.token, 300, deps(100));
    alive.delete(100);
    expect('token' in acquireSessionLock(SID, deps(200))).toBe(true);
    expect(readSessionLock(SID, deps(200))?.owner).toBe(200);
  });

  it('stays held while an orphaned claude child outlives its dead owner', () => {
    const a = acquireSessionLock(SID, deps(100));
    if (!('token' in a)) throw new Error('expected lock');
    setSessionLockChild(SID, a.token, 300, deps(100));
    alive.delete(100);
    alive.add(300);
    const b = acquireSessionLock(SID, deps(200));
    expect('heldBy' in b && b.heldBy.child).toBe(300);
  });

  it('a stale release from a replaced run does not drop the newer lock', () => {
    const old = acquireSessionLock(SID, deps(100));
    const next = acquireSessionLock(SID, deps(100));
    if (!('token' in old) || !('token' in next)) throw new Error('expected lock');
    releaseSessionLock(SID, old.token, deps(100));
    expect(readSessionLock(SID, deps(100))?.token).toBe(next.token);
    expect('heldBy' in acquireSessionLock(SID, deps(200))).toBe(true);
  });

  it('replaces a corrupt lock file', () => {
    writeFileSync(join(dir, `${SID}.lock`), 'garbage');
    expect('token' in acquireSessionLock(SID, deps(200))).toBe(true);
  });

  it('rejects ids that could escape the lock dir', () => {
    expect(() => acquireSessionLock('../x', deps(100))).toThrow();
    expect(existsSync(join(dir, '..', 'x.lock'))).toBe(false);
  });
});
