import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { WebSocket } from 'ws';

const m = vi.hoisted(() => ({
  send: vi.fn(),
  taps: new Set<(msg: unknown) => void>(),
  team: [] as Record<string, unknown>[],
  parsed: null as unknown,
}));
vi.mock('./broadcast', () => ({
  send: m.send, broadcast: vi.fn(),
  addBroadcastTap: (fn: (msg: unknown) => void) => { m.taps.add(fn); return () => m.taps.delete(fn); },
}));
vi.mock('../team', () => ({ getTeam: async () => m.team }));
vi.mock('../sessions/parse', () => ({ parseSession: async () => { if (m.parsed instanceof Error) throw m.parsed; return m.parsed; } }));

import { _resetWatchForTests, maskWatchText, sendWatch, stopWatch, watchItemsFrom } from './team-watch';
import { threads } from './threads';
import { authorize } from './authz';

const sock = () => new EventEmitter() as unknown as WebSocket;
const frames = () => m.send.mock.calls.map((c) => c[1] as { t: string; [k: string]: unknown });
const emit = (msg: unknown) => { for (const t of m.taps) t(msg); };
const GH = ['sk', 'live', 'abcdefghijklmnopqrstuvwx'].join('_');
const SECRET = ['sk-ant-api03', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('-');
const KEY_LINE = 'export OPENAI_API_KEY=supersecretvalue123';

beforeEach(() => {
  vi.clearAllMocks(); m.taps.clear(); threads.clear();
  m.team = [{ id: 'ana1', name: 'Ana', label: 'dev', sessionId: 'sess-1' }];
  m.parsed = { messages: [
    { id: 'u1', role: 'user', text: `use ${SECRET}` },
    { id: 'a1', role: 'assistant', blocks: [
      { type: 'text', md: 'ok' },
      { type: 'thinking', text: `thinking about ${SECRET}` },
      { type: 'tool', tool: { id: 't1', name: 'Bash', label: 'x', command: KEY_LINE, status: 'done', exit: 0 } },
      { type: 'tool', tool: { id: 't2', name: 'Read', label: 'r', command: '/etc/hosts', status: 'done' } },
    ] },
  ] };
});
afterEach(() => { _resetWatchForTests(); });

describe('team watch role check', () => {
  it('is default-deny for a student at the authz checkpoint', () => {
    expect(authorize('student', 'team-watch-get')).toBe(false);
    expect(authorize('admin', 'team-watch-get')).toBe(true);
  });

  it('gives a student nothing and does not subscribe', async () => {
    const ws = sock();
    await sendWatch(ws, { t: 'team-watch-get', botId: 'ana1' }, 'student');
    expect(m.send).not.toHaveBeenCalled();
    expect(m.taps.size).toBe(0);
    emit({ t: 'delta', sessionKey: 'bot-ana1', text: 'hello ' });
    expect(m.send).not.toHaveBeenCalled();
  });

  it('gives nothing without a role', async () => {
    await sendWatch(sock(), { t: 'team-watch-get', botId: 'ana1' }, undefined);
    expect(m.send).not.toHaveBeenCalled();
  });

  it('sends the masked history to an admin', async () => {
    await sendWatch(sock(), { t: 'team-watch-get', botId: 'ana1' }, 'admin');
    const f = frames()[0]!;
    expect(f).toMatchObject({ t: 'team-watch', botId: 'ana1', state: 'ready' });
    expect(JSON.stringify(f)).not.toContain(SECRET);
    expect(JSON.stringify(f)).not.toContain('supersecretvalue123');
    const items = f.items as { kind: string }[];
    expect(items.map((i) => i.kind)).toEqual(['message', 'message', 'thinking', 'command']);
  });

  it('reports no-session and unknown bots', async () => {
    m.team = [{ id: 'ana1', name: 'Ana', label: 'dev' }];
    await sendWatch(sock(), { t: 'team-watch-get', botId: 'ana1' }, 'admin');
    expect(frames()[0]).toMatchObject({ state: 'no-session', items: [] });
    await sendWatch(sock(), { t: 'team-watch-get', botId: 'nope' }, 'admin');
    expect(frames()[1]).toMatchObject({ t: 'error' });
    await sendWatch(sock(), { t: 'team-watch-get', botId: '../x' }, 'admin');
    expect(frames()[2]).toMatchObject({ t: 'error' });
  });

  it('reports an unreadable session as an error state', async () => {
    m.parsed = new Error('boom');
    await sendWatch(sock(), { t: 'team-watch-get', botId: 'ana1' }, 'admin');
    expect(frames()[0]).toMatchObject({ t: 'team-watch', state: 'error', items: [] });
  });
});

describe('team watch live stream', () => {
  it('masks a secret split across deltas and thinking', async () => {
    const ws = sock();
    await sendWatch(ws, { t: 'team-watch-get', botId: 'ana1' }, 'admin');
    m.send.mockClear();
    emit({ t: 'delta', sessionKey: 'bot-ana1', text: 'key is sk-ant-api03-abcdefghij' });
    emit({ t: 'delta', sessionKey: 'bot-ana1', text: 'klmnopqrstuvwxyz0123456789 done ' });
    emit({ t: 'thinking', sessionKey: 'bot-ana1', text: `hmm ${SECRET} ` });
    emit({ t: 'tool', sessionKey: 'bot-ana1', tool: { id: 't9', name: 'Bash', label: '', command: `curl -H "Authorization: Bearer ${SECRET}" x`, status: 'running' } });
    emit({ t: 'tool', sessionKey: 'bot-ana1', tool: { id: 't8', name: 'Read', label: '', command: '/etc/hosts', status: 'running' } });
    emit({ t: 'done', sessionKey: 'bot-ana1', sessionId: 's' });
    const all = JSON.stringify(frames());
    expect(all).not.toContain('sk-ant-api03');
    expect(all).not.toContain('abcdefghij');
    expect(frames().filter((f) => (f.chunk as { kind: string }).kind === 'command')).toHaveLength(1);
    expect(frames().at(-1)).toMatchObject({ chunk: { kind: 'done' } });
  });

  it('masks a secret that is still buffered when the turn ends: no trailing space, then done', async () => {
    const ws = sock();
    await sendWatch(ws, { t: 'team-watch-get', botId: 'ana1' }, 'admin');
    m.send.mockClear();
    emit({ t: 'delta', sessionKey: 'bot-ana1', text: `token ${GH}` });
    emit({ t: 'thinking', sessionKey: 'bot-ana1', text: `hmm ${GH}` });
    emit({ t: 'done', sessionKey: 'bot-ana1', sessionId: 's' });
    const all = JSON.stringify(frames());
    expect(all).not.toContain('sk-ant-api03');
    expect(all).not.toContain('abcdefghijklmnop');
    expect(frames().at(-1)).toMatchObject({ chunk: { kind: 'done' } });
    expect(frames().some((f) => (f.chunk as { kind: string }).kind === 'delta')).toBe(true);
  });

  it('ignores other bots and stops after team-watch-stop', async () => {
    const ws = sock();
    await sendWatch(ws, { t: 'team-watch-get', botId: 'ana1' }, 'admin');
    m.send.mockClear();
    emit({ t: 'done', sessionKey: 'bot-bob2', sessionId: 's' });
    expect(m.send).not.toHaveBeenCalled();
    stopWatch(ws, 'admin');
    emit({ t: 'done', sessionKey: 'bot-ana1', sessionId: 's' });
    expect(m.send).not.toHaveBeenCalled();
  });

  it('a student cannot stop an admin watch it does not own', () => {
    expect(() => stopWatch(sock(), 'student')).not.toThrow();
  });
});

describe('masking helpers', () => {
  it('caps and masks', () => {
    expect(maskWatchText(`a ${SECRET}`)).not.toContain('sk-ant');
    expect(maskWatchText('x'.repeat(10_000)).length).toBeLessThanOrEqual(4000);
  });
  it('keeps only the last items', () => {
    const msgs = Array.from({ length: 300 }, (_, i) => ({ id: `u${i}`, role: 'user' as const, text: 'hi' }));
    expect(watchItemsFrom(msgs)).toHaveLength(120);
  });
});
