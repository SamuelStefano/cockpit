import type { WebSocket } from 'ws';
import type { Role } from '../auth';
import { readDeployWait } from '../deploy-wait';
import { send } from './broadcast';

// Admin only: it names other conversations. authorize() already refuses the frame to
// any other role; checked again here so a missing role never reads anything.
export async function sendDeployWait(ws: WebSocket, role?: Role): Promise<void> {
  if (role !== 'admin') return;
  send(ws, { t: 'deploy-wait', wait: await readDeployWait() });
}
