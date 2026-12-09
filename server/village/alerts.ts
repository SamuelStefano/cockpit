import { judgeAlerts } from '../../shared/village-alerts';
import type { PanelAlert } from '../../shared/village-panel';
import { broadcast } from '../ws/broadcast';
import { isDrainerEnabled } from '../ws/runs';
import { villagePanelSnapshot } from '../ws/village-panel-frames';
import { readAlertMemory, writeAlertMemory } from './alert-store';

export const ALERT_INTERVAL_MS = 60_000;

export async function checkVillageAlerts(now = Date.now()): Promise<PanelAlert[]> {
  const { memory, opened } = judgeAlerts(await villagePanelSnapshot(now), await readAlertMemory());
  await writeAlertMemory(memory);
  for (const alert of opened) broadcast({ t: 'village-alert', alert });
  return opened;
}

let started = false;

// Agent process only, like the round: two writers would notify twice.
export function startVillageAlerts(intervalMs = ALERT_INTERVAL_MS): void {
  if (started || !isDrainerEnabled()) return;
  started = true;
  const loop = () => {
    void checkVillageAlerts()
      .catch((e) => console.error('[village-alerts]', (e as Error).message))
      .finally(() => { setTimeout(loop, intervalMs).unref(); });
  };
  setTimeout(loop, intervalMs).unref();
}
