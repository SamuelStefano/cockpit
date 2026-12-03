import type { WebSocket } from 'ws';
import { buildVillagePanel, type VillagePanel } from '../../shared/village-panel';
import { getTeam } from '../team';
import { readTeamLog, readTeamPause } from '../team-log';
import { readPendingQuestions } from '../team-pending';
import { readTasksCached } from '../team-state-cache';
import { readAlertMemory } from '../village/alert-store';
import { send } from './broadcast';
import { botLiveCount, botLiveKey } from './runs';

export async function villagePanelSnapshot(now = Date.now()): Promise<VillagePanel> {
  const [team, log, tasks, memory] = await Promise.all([getTeam(), readTeamLog(), readTasksCached(), readAlertMemory()]);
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

export async function sendVillagePanel(ws: WebSocket): Promise<void> {
  send(ws, { t: 'village-panel', panel: await villagePanelSnapshot() });
}
