import type { WebSocket } from 'ws';
import { buildTeamWall, type TeamWall } from '../../shared/team-wall';
import { getTeam } from '../team';
import { readPendingQuestions } from '../team-pending';
import { getLive } from '../agent-live';
import { wallEventSeq, wallEvents } from '../wall-events';
import { send } from './broadcast';
import { botLiveCount, botLiveKey } from './runs';
import { sharedSnapshot } from './shared-snapshot';

export const TEAM_WALL_CACHE_MS = 1000;

export async function teamWallSnapshot(now = Date.now()): Promise<TeamWall> {
  const team = await getTeam();
  return buildTeamWall({
    team,
    // A tab driving the bound session carries no botId: botLiveKey still finds it.
    liveCount: (id, sessionId) => Math.max(botLiveCount(id), botLiveKey(id, sessionId) ? 1 : 0),
    waiting: new Set(readPendingQuestions().map((p) => p.botId)),
    runningTool: (id) => {
      const live = getLive(id);
      return live?.status === 'running' ? live.tool : undefined;
    },
    events: wallEvents(now),
    now,
  });
}

// Keyed by the event seq: a sound recorded after the cached wall was built busts it,
// and tabs dedupe by seq, so a repeated wall never replays one.
const cachedWall = sharedSnapshot(() => teamWallSnapshot(), TEAM_WALL_CACHE_MS, wallEventSeq);

// Pull only and one payload for every role: there is nothing here to filter per socket.
export async function sendTeamWall(ws: WebSocket): Promise<void> {
  send(ws, { t: 'team-wall', wall: await cachedWall.get() });
}

export function _resetTeamWallCache(): void {
  cachedWall.invalidate();
}
