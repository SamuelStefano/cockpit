import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dueCrons, getCrons, startCronLoop, carryHeldDue, markRan, saveCron, pauseBotRoutines } from './crons';
import { isDue, midnightInTz } from '../shared/cron-schedule';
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

  it('a daily cron held across midnight still fires once after the release', async () => {
    const midnight = midnightInTz(Date.now());
    const slot = midnight - 5 * MIN;
    const daily = cron('nightly', { createdAt: slot - 10 * 24 * 60 * MIN, lastRun: slot - 24 * 60 * MIN, schedule: { kind: 'daily', atMinute: 23 * 60 + 55 } });
    writeFileSync(process.env.COCKPIT_CRONS!, JSON.stringify([daily]));

    await carryHeldDue(slot + 2 * MIN);
    const after = midnight + 4 * MIN;
    expect(isDue(daily, after)).toBe(false);
    const [held] = await getCrons();
    expect(held.heldDueAt).toBe(slot);
    expect(dueCrons([held], after).map((c) => c.id)).toEqual(['nightly']);

    await markRan('nightly', after);
    const [ran] = await getCrons();
    expect(ran.heldDueAt).toBeUndefined();
    expect(isDue(ran, after + MIN)).toBe(false);
    await carryHeldDue(after + MIN);
    expect((await getCrons())[0].heldDueAt).toBeUndefined();
  });

  it.each([
    ['pausing', (c: Cron) => saveCron({ ...c, enabled: false })],
    ['a schedule change', (c: Cron) => saveCron({ ...c, schedule: { kind: 'daily', atMinute: 12 * 60 } })],
    ['pausing the bot', () => pauseBotRoutines('b1')],
  ])('%s drops the held slot', async (_name, edit) => {
    const slot = midnightInTz(Date.now()) - 5 * MIN;
    const daily = cron('nightly', { botId: 'b1', createdAt: slot - 10 * 24 * 60 * MIN, schedule: { kind: 'daily', atMinute: 23 * 60 + 55 } });
    writeFileSync(process.env.COCKPIT_CRONS!, JSON.stringify([daily]));
    await carryHeldDue(slot + 2 * MIN);
    const [held] = await getCrons();
    await saveCron({ ...held, name: 'renamed' });
    expect((await getCrons())[0].heldDueAt).toBe(slot);

    await edit(held);
    const [after] = await getCrons();
    expect(after.heldDueAt).toBeUndefined();
    await saveCron({ ...after, enabled: true });
    expect((await getCrons())[0].heldDueAt).toBeUndefined();
  });
});
