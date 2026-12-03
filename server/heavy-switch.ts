import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ExecutorPause } from '../shared/heavy-job';
import { teamFile } from './team-log';

export function heavySwitchFile(): string {
  return process.env.COCKPIT_HEAVY_SWITCH ?? join(dirname(process.env.COCKPIT_HEAVY_JOBS ?? teamFile()), 'heavy-switch.json');
}

// Read from disk on every use: two Deck processes share it. No file means available;
// a file that cannot be understood keeps the owner's PC alone.
export function readHeavyPause(): ExecutorPause | null {
  let text: string;
  try { text = readFileSync(heavySwitchFile(), 'utf8'); } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? null : 'owner';
  }
  try {
    const j = JSON.parse(text) as { paused?: unknown; by?: unknown };
    if (j.paused === false) return null;
    return j.by === 'machine' ? 'machine' : 'owner';
  } catch { return 'owner'; }
}

export function writeHeavyPause(by: ExecutorPause | null): void {
  const file = heavySwitchFile();
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(by ? { paused: true, by } : { paused: false }) + '\n', 'utf8');
  renameSync(tmp, file);
}
