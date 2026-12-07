import { basename } from 'node:path';
import type { WebSocket } from 'ws';
import type { ClientMsg, ServerMsg } from '../../shared/protocol';
import { addBlocker, closeBlocker, readBlockers } from '../blockers/store';
import { addSubscription, pushPublicKey, sendBlockerPush } from '../blockers/push';
import { send } from './broadcast';

export const BLOCKER_POLL_MS = 3_000;

const clients = new Set<WebSocket>();
let timer: ReturnType<typeof setInterval> | null = null;
let lastSent = '';

export function blockersFrame(): Extract<ServerMsg, { t: 'blockers' }> {
  let pushKey: string | undefined;
  try { pushKey = pushPublicKey(); } catch { pushKey = undefined; }
  try {
    return { t: 'blockers', items: readBlockers(), pushKey };
  } catch {
    return { t: 'blockers', items: [], failed: true, pushKey };
  }
}

export function publishBlockers(): void {
  const frame = blockersFrame();
  const state = JSON.stringify(frame);
  if (state === lastSent) return;
  lastSent = state;
  for (const ws of clients) send(ws, frame);
}

function stopWhenAlone(): void {
  if (clients.size || !timer) return;
  clearInterval(timer);
  timer = null;
}

function watch(ws: WebSocket): void {
  if (!clients.has(ws)) {
    clients.add(ws);
    ws.on('close', () => { clients.delete(ws); stopWhenAlone(); });
  }
  if (timer) return;
  timer = setInterval(publishBlockers, BLOCKER_POLL_MS);
  timer.unref?.();
}

type BlockerMsg = Extract<ClientMsg, { t: 'blocker-get' | 'blocker-add' | 'blocker-done' | 'blocker-push-subscribe' }>;

export function handleBlockerFrame(ws: WebSocket, msg: BlockerMsg, push: () => Promise<unknown> = sendBlockerPush): void {
  if (msg.t === 'blocker-get') {
    publishBlockers();
    watch(ws);
    send(ws, blockersFrame());
    return;
  }
  if (msg.t === 'blocker-push-subscribe') {
    try { addSubscription(msg.endpoint); } catch { send(ws, { t: 'error', message: 'não deu pra ativar os avisos neste aparelho' }); }
    return;
  }
  const reqId = String(msg.reqId).slice(0, 64);
  try {
    if (msg.t === 'blocker-add') {
      const { blocker, created, backup } = addBlocker(msg);
      send(ws, { t: 'blocker-result', reqId, ok: true, id: blocker.id, created, ...(backup ? { recovered: basename(backup) } : {}) });
      if (created) void push().catch(() => {});
    } else {
      closeBlocker(msg.id);
      send(ws, { t: 'blocker-result', reqId, ok: true, id: msg.id });
    }
    publishBlockers();
  } catch (e) {
    send(ws, { t: 'blocker-result', reqId, ok: false, error: (e as Error).message });
  }
}

export function _resetBlockerClients(): void {
  clients.clear();
  stopWhenAlone();
  lastSent = '';
}
