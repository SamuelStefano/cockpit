import type { WebSocket } from 'ws';
import type { ClientMsg, ServerMsg } from '../../shared/protocol';
import { getTeam } from '../team';
import { deliverHeld, discardHeld, listHeld } from '../team-held';
import { send } from './broadcast';

export const HELD_POLL_MS = 3_000;

// Only sockets that passed the root-only `team-held-get` ever get in here.
const clients = new Map<WebSocket, string>();
let timer: ReturnType<typeof setInterval> | null = null;

async function frame(): Promise<Extract<ServerMsg, { t: 'team-held' }>> {
  return { t: 'team-held', items: await listHeld(await getTeam()) };
}

export async function publishHeld(): Promise<void> {
  const next = await frame();
  const state = JSON.stringify(next);
  for (const [ws, last] of clients) {
    if (last === state) continue;
    clients.set(ws, state);
    send(ws, next);
  }
}

function watch(ws: WebSocket, state: string): void {
  if (!clients.has(ws)) {
    ws.on('close', () => {
      clients.delete(ws);
      if (clients.size || !timer) return;
      clearInterval(timer);
      timer = null;
    });
  }
  clients.set(ws, state);
  if (timer) return;
  timer = setInterval(() => { void publishHeld().catch(() => {}); }, HELD_POLL_MS);
  timer.unref?.();
}

type HeldMsg = Extract<ClientMsg, { t: 'team-held-get' | 'team-held-deliver' | 'team-held-discard' }>;

export async function handleHeldFrame(ws: WebSocket, msg: HeldMsg): Promise<void> {
  let error: string | undefined;
  if (msg.t === 'team-held-deliver') {
    const r = await deliverHeld(msg.id, await getTeam(), Date.now(), msg.confirmed === true);
    if (!r.ok) error = r.reason;
  }
  if (msg.t === 'team-held-discard') await discardHeld(msg.id);
  const next = await frame();
  watch(ws, JSON.stringify(next));
  send(ws, error ? { ...next, error } : next);
}
