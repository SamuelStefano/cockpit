import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// Deploy hold: scripts/deploy-when-idle.sh writes this file when a merged version
// has waited too long for an idle box. While it holds, NEW bot and cron turns wait
// so the running ones drain and the restart finds a window. Human turns never wait.
//
// The deadline lives in the file itself and every reader checks it: a past, absurdly
// far or unreadable deadline reads as released. Nothing depends on the script
// surviving to delete the file.
export const DEPLOY_HOLD_MAX_MS = 10 * 60_000;
// Clock skew between the script's `date` and this process.
const SLACK_MS = 60_000;

export const deployHoldPath = () => process.env.COCKPIT_DEPLOY_HOLD_FILE ?? join(homedir(), '.cockpit', 'deploy-hold.json');

export function deployHoldEnabled(): boolean {
  return !['0', 'false', 'off'].includes((process.env.DECK_DEPLOY_HOLD ?? '').trim().toLowerCase());
}

// The hold's deadline (ms), or null when nothing holds.
export function deployHoldUntil(now = Date.now()): number | null {
  if (!deployHoldEnabled()) return null;
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(deployHoldPath(), 'utf8')); } catch { return null; }
  const until = raw && typeof raw === 'object' ? (raw as { until?: unknown }).until : undefined;
  if (typeof until !== 'number' || !Number.isFinite(until)) return null;
  if (until <= now || until - now > DEPLOY_HOLD_MAX_MS + SLACK_MS) return null;
  return until;
}

export const isDeployHeld = (now = Date.now()): boolean => deployHoldUntil(now) !== null;

// A turn another bot asked for: a team message, a handoff or a village round. A
// human's own message carries neither mark.
export function isBotOriginated(p: { teamHop?: number; teamMsg?: boolean }): boolean {
  return p.teamHop !== undefined || !!p.teamMsg;
}
