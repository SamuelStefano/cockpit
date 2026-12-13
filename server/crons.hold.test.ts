import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dueCrons, getCrons, startCronLoop } from './crons';
import type { Cron } from '../shared/protocol';

const MIN = 60_000;
const cron = (id: string, over: Partial<Cron>): Cron => ({
  id, name: id, prompt: `run ${id}`, enabled: true, createdAt: Date.now() - 60 * MIN,
  schedule: { kind: 'interval', everyMinutes: 5 }, ...over,
} as Cron);

describe('crons during a deploy hold', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'deck-crons-hold-')); process.env.COCKPIT_CRONS = join(dir, 'crons.json'); });
  afterEach(() => { vi.useRealTimers(); delete process.env.COCKPIT_CRONS; rmSync(dir, { recursive: true, force: true }); });

  it('due crons come oldest slot first', () => {
    const now = Date.now();
    const list = [
      cron('late', { lastRun: now - 6 * MIN }),
      cron('early', { lastRun: now - 30 * MIN }),
      cron('once', { schedule: { kind: 'once', atMs: now - 10 * MIN } }),
      cron('idle', { lastRun: now - MIN }),
    ];
    expect(dueCrons(list, now).map((c) => c.id)).toEqual(['early', 'once', 'late']);
  });

  it('a held tick fires and marks nothing; the release fires each cron once, in order', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const now = Date.now();
    // Due six times over by now: it must still run once.
    writeFileSync(process.env.COCKPIT_CRONS!, JSON.stringify([
      cron('every', { lastRun: now - 31 * MIN }),
      cron('oldest', { lastRun: now - 40 * MIN }),
    ]));
    let held = true;
    const fired: string[] = [];
    startCronLoop((c) => { fired.push(c.id); return 'started'; }, () => held);

    await vi.advanceTimersByTimeAsync(30_000);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fired).toEqual([]);
    expect((await getCrons()).map((c) => c.lastRun)).toEqual([now - 31 * MIN, now - 40 * MIN]);

    held = false;
    await vi.advanceTimersByTimeAsync(30_000);
    await vi.waitFor(() => expect(fired).toEqual(['oldest', 'every']));
    await vi.waitFor(async () => expect((await getCrons()).every((c) => (c.lastRun ?? 0) >= now)).toBe(true));
    await vi.advanceTimersByTimeAsync(30_000);
    await new Promise((r) => setImmediate(r));
    expect(fired).toEqual(['oldest', 'every']);
  });
});
