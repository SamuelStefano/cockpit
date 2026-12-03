import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { EMPTY_ALERT_MEMORY, PANEL_ALERT_OWNER, type AlertMemory } from '../../shared/village-alerts';
import type { PanelAlert } from '../../shared/village-panel';

export function villageAlertsFile(): string {
  return process.env.COCKPIT_VILLAGE_ALERTS ?? join(homedir(), '.cockpit', 'village-alerts.json');
}

// The file goes out to every role: only the closed enums and a number leave it.
function coerceAlert(raw: unknown): PanelAlert[] {
  const a = raw as Partial<PanelAlert> | null;
  if (!a || typeof a.kind !== 'string' || !Object.hasOwn(PANEL_ALERT_OWNER, a.kind) || typeof a.since !== 'number') return [];
  return [{ kind: a.kind, owner: PANEL_ALERT_OWNER[a.kind], since: a.since }];
}

// On disk so a restart does not notify again for a state that never ended.
export async function readAlertMemory(): Promise<AlertMemory> {
  try {
    const j = JSON.parse(await readFile(villageAlertsFile(), 'utf8'));
    return { idleSince: typeof j?.idleSince === 'number' ? j.idleSince : null, open: Array.isArray(j?.open) ? j.open.flatMap(coerceAlert) : [] };
  } catch { return EMPTY_ALERT_MEMORY; }
}

export async function writeAlertMemory(memory: AlertMemory): Promise<void> {
  const file = villageAlertsFile();
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(memory), 'utf8');
  await rename(tmp, file);
}
