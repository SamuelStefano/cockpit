import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acquireSessionLock, releaseSessionLock, setSessionLockChild, readSessionLock, parseProcStart, NO_CHILD_GRACE_MS, UNVERIFIED_MAX_AGE_MS, type SessionLockDeps } from './session-run-lock';

const SID = 'bdc3dd93-a4be-4444-8310-d7190c56a1e8';
let dir: string;
let alive: Set<number>;
let starts: Map<number, string>;
let cmds: Map<number, string>;
let orphans: number[];
let clock: number;
const deps = (pid: number): SessionLockDeps => ({
  dir, pid, pidAlive: (p) => alive.has(p), procStart: (p) => starts.get(p), cmdline: (p) => cmds.get(p),
  resumeProcs: () => orphans, now: () => clock,
});

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'deck-session-lock-')); alive = new Set([100, 200]); starts = new Map([[100, 's100'], [200, 's200'], [300, 's300']]); cmds = new Map(); orphans = []; clock = 1_000_000; });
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

  it('treats a reused owner pid (different start time) as dead', () => {
    const a = acquireSessionLock(SID, deps(100));
    if (!('token' in a)) throw new Error('expected lock');
    setSessionLockChild(SID, a.token, 300, deps(100));
    alive.delete(300);
    starts.set(100, 'other-process');
    clock += NO_CHILD_GRACE_MS + 1;
    expect('token' in acquireSessionLock(SID, deps(200))).toBe(true);
  });

  it('without start times, a non-deck cmdline is a reused pid and an old unverifiable owner expires', () => {
    starts.clear();
    const a = acquireSessionLock(SID, deps(100));
    if (!('token' in a)) throw new Error('expected lock');
    setSessionLockChild(SID, a.token, 300, deps(100));
    alive.delete(300);
    cmds.set(100, 'nginx: worker');
    expect('token' in acquireSessionLock(SID, deps(200))).toBe(true);
    releaseSessionLock(SID, readSessionLock(SID, deps(200))!.token, deps(200));
    cmds.set(100, 'node server/agent-main.ts');
    const b = acquireSessionLock(SID, deps(100));
    if (!('token' in b)) throw new Error('expected lock');
    setSessionLockChild(SID, b.token, 300, deps(100));
    alive.delete(300);
    expect('heldBy' in acquireSessionLock(SID, deps(200))).toBe(true);
    clock += UNVERIFIED_MAX_AGE_MS + 1;
    expect('token' in acquireSessionLock(SID, deps(200))).toBe(true);
  });

  it('refuses a second run of the same session inside one process', () => {
    const a = acquireSessionLock(SID, deps(100), { isOwnLive: () => true });
    expect('token' in a).toBe(true);
    const b = acquireSessionLock(SID, deps(100), { isOwnLive: () => true });
    expect('heldBy' in b && b.heldBy.owner).toBe(100);
  });

  it('lets the same run take over its own lock, and reclaims a leaked own lock', () => {
    const a = acquireSessionLock(SID, deps(100));
    if (!('token' in a)) throw new Error('expected lock');
    const b = acquireSessionLock(SID, deps(100), { takeover: a.token });
    expect('token' in b && b.token !== a.token).toBe(true);
    expect('token' in acquireSessionLock(SID, deps(100), { isOwnLive: () => false })).toBe(true);
  });

  it('keeps the lock while the dead owner has no recorded child, until the grace ends', () => {
    acquireSessionLock(SID, deps(100));
    alive.delete(100);
    expect('heldBy' in acquireSessionLock(SID, deps(200))).toBe(true);
    clock += NO_CHILD_GRACE_MS + 1;
    expect('token' in acquireSessionLock(SID, deps(200))).toBe(true);
  });

  it('keeps the lock when a claude --resume of the session survives its dead owner unrecorded', () => {
    acquireSessionLock(SID, deps(100));
    alive.delete(100);
    clock += NO_CHILD_GRACE_MS + 1;
    orphans = [4242];
    expect('heldBy' in acquireSessionLock(SID, deps(200))).toBe(true);
    orphans = [];
    expect('token' in acquireSessionLock(SID, deps(200))).toBe(true);
  });

  it('parses the start time after the comm field even with spaces and parens', () => {
    const stat = '12 (node (x) y) S 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 99999 20';
    expect(parseProcStart(stat)).toBe('99999');
  });

  it('a stale release from a replaced run does not drop the newer lock', () => {
    const old = acquireSessionLock(SID, deps(100));
    const next = acquireSessionLock(SID, deps(100), { takeover: 'token' in old ? old.token : undefined });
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
