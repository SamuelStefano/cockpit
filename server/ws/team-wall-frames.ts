import type { WebSocket } from 'ws';
import { buildTeamWall, type TeamWall } from '../../shared/team-wall';
import { getTeam } from '../team';
import { readPendingQuestions } from '../team-pending';
import { getLive } from '../agent-live';
import { wallEvents } from '../wall-events';
import { send } from './broadcast';
import { botLiveCount, botLiveKey } from './runs';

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

// Pull only and one payload for every role: there is nothing here to filter per socket.
export async function sendTeamWall(ws: WebSocket): Promise<void> {
  send(ws, { t: 'team-wall', wall: await teamWallSnapshot() });
}
