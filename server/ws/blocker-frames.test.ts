import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WebSocket } from 'ws';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerMsg } from '../../shared/protocol';
import { addBlocker } from '../blockers/store';
import { _resetBlockerClients, BLOCKER_POLL_MS, handleBlockerFrame } from './blocker-frames';

let dir: string;
beforeEach(() => {
  vi.useFakeTimers();
  dir = mkdtempSync(join(tmpdir(), 'blocker-frames-'));
  process.env.COCKPIT_BLOCKERS = join(dir, 'blockers.json');
  process.env.COCKPIT_PUSH_KEYS = join(dir, 'keys.json');
  process.env.COCKPIT_PUSH_SUBS = join(dir, 'subs.json');
});
afterEach(() => {
  _resetBlockerClients();
  vi.useRealTimers();
  for (const k of ['COCKPIT_BLOCKERS', 'COCKPIT_PUSH_KEYS', 'COCKPIT_PUSH_SUBS']) delete process.env[k];
  rmSync(dir, { recursive: true, force: true });
});

function socket() {
  const frames: ServerMsg[] = [];
  const ws = { OPEN: 1, readyState: 1, send: (s: string) => { frames.push(JSON.parse(s)); }, on: () => {} } as unknown as WebSocket;
  return { ws, frames };
}

describe('blocker frames', () => {
  it('pushes once per new item', () => {
    const { ws, frames } = socket();
    const push = vi.fn(async () => {});
    handleBlockerFrame(ws, { t: 'blocker-add', reqId: 'a', owner: 'Ada', text: 'x' }, push);
    handleBlockerFrame(ws, { t: 'blocker-add', reqId: 'b', owner: 'Ada', text: 'x' }, push);
    expect(push).toHaveBeenCalledTimes(1);
    expect(frames).toMatchObject([{ t: 'blocker-result', ok: true, created: true }, { t: 'blocker-result', ok: true, created: false }]);
  });

  it('only sends blocker text to sockets that asked for it', () => {
    const asked = socket();
    const other = socket();
    handleBlockerFrame(asked.ws, { t: 'blocker-get' });
    handleBlockerFrame(other.ws, { t: 'blocker-add', reqId: 'a', owner: 'Ada', text: 'secret' }, async () => {});
    expect(asked.frames.at(-1)).toMatchObject({ t: 'blockers', items: [{ text: 'secret' }] });
    expect(JSON.stringify(other.frames)).not.toContain('secret');
  });

  it('picks up items written by the other Deck process', () => {
    const { ws, frames } = socket();
    handleBlockerFrame(ws, { t: 'blocker-get' });
    addBlocker({ owner: 'Ada', text: 'from elsewhere' });
    vi.advanceTimersByTime(BLOCKER_POLL_MS);
    expect(frames.at(-1)).toMatchObject({ t: 'blockers', items: [{ text: 'from elsewhere' }] });
  });

  it('reports a broken file as a failure, not as an empty list', () => {
    writeFileSync(join(dir, 'blockers.json'), 'nope');
    const { ws, frames } = socket();
    handleBlockerFrame(ws, { t: 'blocker-get' });
    expect(frames.at(-1)).toMatchObject({ t: 'blockers', failed: true });
  });
});
