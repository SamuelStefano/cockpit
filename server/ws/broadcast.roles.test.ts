import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it } from 'vitest';
import type { WebSocket, WebSocketServer } from 'ws';
import type { ServerMsg } from '../../shared/protocol';
import { broadcast, setClientSource } from './broadcast';
import { serveConnection } from './serve-connection';
import { isAdminOnlyPush } from './socket-roles';

function fakeSocket() {
  const sent: string[] = [];
  const ws = Object.assign(new EventEmitter(), { readyState: 1, OPEN: 1, bufferedAmount: 0, send: (d: string) => { sent.push(d); }, terminate() {}, close() {} });
  return { ws: ws as unknown as WebSocket, sent };
}

const teamMessage = { t: 'team-message', item: { id: 'm1', from: 'a', to: 'b', text: 'bot to bot secret', at: 1 } } as unknown as ServerMsg;
const teamState = { t: 'team-state', state: { bots: [] } } as unknown as ServerMsg;
const teamPending = { t: 'team-pending', items: [] } as unknown as ServerMsg;
const villageAlert = { t: 'village-alert', alert: {} } as unknown as ServerMsg;
const done = { t: 'done', sessionKey: 'k', sessionId: 's' } as ServerMsg;

const typesAfter = (sent: string[], from: number) => sent.slice(from).map((p) => JSON.parse(p).t as string);

describe('broadcast role filter', () => {
  afterEach(() => setClientSource(null));

  it('keeps team frames from a student socket and delivers them to an admin socket', () => {
    const student = fakeSocket();
    const admin = fakeSocket();
    serveConnection(student.ws, { role: 'student', transport: 'sealed' });
    serveConnection(admin.ws, { role: 'admin', root: true, transport: 'sealed' });
    setClientSource({ clients: new Set([student.ws, admin.ws]) } as unknown as WebSocketServer);
    const s0 = student.sent.length;
    const a0 = admin.sent.length;
    for (const m of [teamMessage, teamState, teamPending, villageAlert, done]) broadcast(m);
    expect(typesAfter(student.sent, s0)).toEqual(['done']);
    expect(student.sent.slice(s0).join('')).not.toContain('bot to bot secret');
    expect(typesAfter(admin.sent, a0)).toEqual(['team-message', 'team-state', 'team-pending', 'village-alert', 'done']);
    student.ws.emit('close');
    admin.ws.emit('close');
  });

  it('denies team frames to a socket whose role was never registered', () => {
    const unknown = fakeSocket();
    setClientSource({ clients: new Set([unknown.ws]) } as unknown as WebSocketServer);
    broadcast(teamMessage);
    broadcast(done);
    expect(typesAfter(unknown.sent, 0)).toEqual(['done']);
  });

  it('classifies team, village, planner and blocker pushes as admin-only, the roster and chat frames as open', () => {
    for (const t of ['team-message', 'team-state', 'team-meeting', 'team-paused', 'team-held', 'team-talk-chunk', 'village', 'village-alert', 'planner-board', 'blockers']) expect(isAdminOnlyPush(t)).toBe(true);
    for (const t of ['team', 'delta', 'done', 'sessions', 'queue']) expect(isAdminOnlyPush(t)).toBe(false);
  });
});
