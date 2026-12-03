import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { EMPTY_ALERT_MEMORY, type AlertMemory } from '../../shared/village-alerts';

export function villageAlertsFile(): string {
  return process.env.COCKPIT_VILLAGE_ALERTS ?? join(homedir(), '.cockpit', 'village-alerts.json');
}

// On disk so a restart does not notify again for a state that never ended.
export async function readAlertMemory(): Promise<AlertMemory> {
  try {
    const j = JSON.parse(await readFile(villageAlertsFile(), 'utf8'));
    return { idleSince: typeof j?.idleSince === 'number' ? j.idleSince : null, open: Array.isArray(j?.open) ? j.open : [] };
  } catch { return EMPTY_ALERT_MEMORY; }
}

export async function writeAlertMemory(memory: AlertMemory): Promise<void> {
  const file = villageAlertsFile();
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(memory), 'utf8');
  await rename(tmp, file);
}
