import type { WebSocket } from 'ws';
import { buildVillagePanel, type VillagePanel } from '../../shared/village-panel';
import { getTeam } from '../team';
import { readTeamPause } from '../team-log';
import { readPendingQuestions } from '../team-pending';
import { readTasksCached, readTeamLogCached } from '../team-state-cache';
import { readAlertMemory } from '../village/alert-store';
import { send } from './broadcast';
import { botLiveCount, botLiveKey } from './runs';
import { sharedSnapshot } from './shared-snapshot';

export const VILLAGE_PANEL_CACHE_MS = 1500;

export async function villagePanelSnapshot(now = Date.now()): Promise<VillagePanel> {
  const [team, log, tasks, memory] = await Promise.all([getTeam(), readTeamLogCached(), readTasksCached(), readAlertMemory()]);
  const sessions = new Map(team.map((b) => [b.id, b.sessionId]));
  return buildVillagePanel({
    agentIds: team.map((b) => b.id),
    pause: readTeamPause(),
    log,
    asking: new Map(readPendingQuestions().map((p) => [p.botId, p.at])),
    working: (id) => botLiveCount(id) > 0 || !!botLiveKey(id, sessions.get(id)),
    tasks,
    alerts: memory.open,
    now,
  });
}

const cachedPanel = sharedSnapshot(() => villagePanelSnapshot(), VILLAGE_PANEL_CACHE_MS);

// `fresh` after an admin action: the answer must already show what it changed.
export async function sendVillagePanel(ws: WebSocket, fresh = false): Promise<void> {
  if (fresh) cachedPanel.invalidate();
  send(ws, { t: 'village-panel', panel: await cachedPanel.get() });
}

export function _resetVillagePanelCache(): void {
  cachedPanel.invalidate();
}
