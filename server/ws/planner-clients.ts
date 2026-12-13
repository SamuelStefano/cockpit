import type { WebSocket } from 'ws';
import type { PlannerTask } from '../../shared/planner';
import type { ServerMsg } from '../../shared/protocol';
import { plannerPrStates } from '../planner/pr-states';
import { send } from './broadcast';
import { scheduleTeamStatePush } from './team-state-push';

// Admin-only fan-out: 'planner-get' is admin-gated in authz.ts, so any socket
// that registers here is already admin. broadcast() would reach every role.
const clients = new Set<WebSocket>();

export function registerPlannerClient(ws: WebSocket): void {
  if (clients.has(ws)) return;
  clients.add(ws);
  ws.on('close', () => clients.delete(ws));
}

// Sent after the board, so a slow GitHub never delays it.
export async function sendPlannerPrs(tasks: PlannerTask[], targets: Iterable<WebSocket> = clients): Promise<void> {
  const states = await plannerPrStates(tasks);
  if (!Object.keys(states).length) return;
  for (const ws of targets) send(ws, { t: 'planner-prs', states });
}

export function emitPlannerMsg(msg: ServerMsg): void {
  for (const ws of clients) send(ws, msg);
  if (msg.t !== 'planner-board') return;
  scheduleTeamStatePush();
  if (clients.size) void sendPlannerPrs(msg.tasks);
}

export function _resetPlannerClients(): void {
  clients.clear();
}
