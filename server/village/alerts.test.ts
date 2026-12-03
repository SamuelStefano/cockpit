import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkVillageAlerts } from './alerts';

const broadcast = vi.hoisted(() => vi.fn());
vi.mock('../ws/broadcast', () => ({ broadcast }));
vi.mock('../ws/runs', () => ({ isDrainerEnabled: () => true }));
vi.mock('../ws/village-panel-frames', () => ({
  villagePanelSnapshot: async (now: number) => ({ clock: { now }, pause: { paused: true }, openTasks: { total: 0 }, houses: [] }),
}));

describe('village alert watcher', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'alerts-'));
    process.env.COCKPIT_VILLAGE_ALERTS = join(dir, 'a.json');
  });
  afterEach(() => {
    delete process.env.COCKPIT_VILLAGE_ALERTS;
    rmSync(dir, { recursive: true, force: true });
  });

  it('notifies once while the state lasts, across reads of the file', async () => {
    await checkVillageAlerts(1);
    await checkVillageAlerts(2);
    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(broadcast).toHaveBeenCalledWith({ t: 'village-alert', alert: { kind: 'paused', owner: 'iris', since: 1 } });
  });
});
