import type { WebSocket } from 'ws';
import type { Role } from '../auth';
import { listDeliverables, readDeliverable } from '../deliverables';
import { send } from './broadcast';

// Admin only. authorize() already refuses these frames to any other role (not in
// STUDENT_ALLOWED); checked again here so a missing role never reads the folder.
const DENIED = 'sem permissão';

export async function sendDeliverables(ws: WebSocket, role?: Role): Promise<void> {
  const r = role === 'admin' ? await listDeliverables() : { error: DENIED };
  if ('error' in r) send(ws, { t: 'deliverables', items: [], error: r.error });
  else send(ws, { t: 'deliverables', items: r });
}

export async function sendDeliverable(ws: WebSocket, path: unknown, role?: Role): Promise<void> {
  const p = typeof path === 'string' && path.length <= 512 ? path : '';
  const r = role === 'admin' ? await readDeliverable(path) : { error: DENIED };
  if ('error' in r) send(ws, { t: 'deliverable', path: p, error: r.error });
  else send(ws, { t: 'deliverable', path: p, mime: r.mime, size: r.size, mtime: r.mtime, dataB64: r.dataB64 });
}
