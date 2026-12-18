import type { WebSocket } from 'ws';
import type { Role } from '../auth';

const roles = new WeakMap<WebSocket, Role>();

export function setSocketRole(ws: WebSocket, role: Role): void {
  roles.set(ws, role);
}

export function socketRole(ws: WebSocket): Role | undefined {
  return roles.get(ws);
}

export function isAdminOnlyPush(t: string): boolean {
  return t === 'village' || t === 'blockers' || t.startsWith('team-') || t.startsWith('village-') || t.startsWith('planner-');
}
