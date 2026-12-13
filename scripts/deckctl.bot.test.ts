import { describe, it, expect } from 'vitest';
import { WebSocketServer, type WebSocket } from 'ws';
import type { AddressInfo } from 'node:net';
import { spawn } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { botSessionTarget } from './deckctl.mts';

const here = dirname(fileURLToPath(import.meta.url));
const TSX = resolve(here, '../node_modules/.bin/tsx');
const CLI = resolve(here, 'deckctl.mts');
const S = '11111111-2222-4333-8444-555555555555';

type Frame = { t: string; [k: string]: unknown };
const reply = (ws: WebSocket, m: object) => ws.send(JSON.stringify(m));

async function cli(args: string[], handle: (m: Frame, ws: WebSocket) => void, opts: { busy?: string[]; closeStdout?: boolean; closeStderr?: boolean } = {}) {
  const wss = new WebSocketServer({ port: 0 });
  await new Promise<void>((r) => wss.once('listening', r));
  const seen: Frame[] = [];
  wss.on('connection', (ws) => {
    reply(ws, { t: 'busy', keys: opts.busy ?? [] });
    ws.on('message', (raw) => {
      const m = JSON.parse(String(raw));
      seen.push(m);
      handle(m, ws);
    });
  });
  const { port } = wss.address() as AddressInfo;
  try {
    const r = await new Promise<{ code: number | null; out: string; err: string }>((done) => {
      const p = spawn(TSX, [CLI, ...args], { env: { ...process.env, COCKPIT_PORT: String(port), COCKPIT_TOKEN: 'tok' } });
      let out = '';
      let err = '';
      if (opts.closeStdout) p.stdout.destroy();
      else p.stdout.on('data', (d) => { out += d; });
      if (opts.closeStderr) p.stderr.destroy();
      else p.stderr.on('data', (d) => { err += d; });
      p.on('close', (code) => done({ code, out, err }));
    });
    return { ...r, seen };
  } finally { wss.close(); }
}

const iris = { id: 'biris0001', name: 'Íris' };

describe('botSessionTarget name matching', () => {
  it('ignores case and accents', () => {
    expect(botSessionTarget([iris], '@iris')?.botId).toBe(iris.id);
    expect(botSessionTarget([iris], '@ÍRIS')?.botId).toBe(iris.id);
  });

  it('prefers the exact name and refuses an ambiguous loose one', () => {
    const team = [iris, { id: 'biris0002', name: 'Iris' }];
    expect(botSessionTarget(team, '@iris')?.botId).toBe('biris0002');
    expect(() => botSessionTarget(team, '@ìris')).toThrow(/ambiguous/);
  });
});

describe('deckctl send to a bot', () => {
  it('starts the new session on the bot key, with no sessionId', async () => {
    const r = await cli(['send', '--bot', 'iris', 'hello'], (m, ws) => {
      if (m.t === 'team-get') reply(ws, { t: 'team', bots: [iris] });
      if (m.t === 'send') {
        reply(ws, { t: 'user', sessionKey: m.sessionKey, id: m.msgId, text: m.text, ts: 1 });
        reply(ws, { t: 'started', sessionKey: m.sessionKey, model: 'sonnet' });
      }
    });
    const sends = r.seen.filter((m) => m.t === 'send');
    expect(sends).toHaveLength(1);
    expect(sends[0]).toMatchObject({ sessionKey: `bot-${iris.id}`, text: 'hello' });
    expect(sends[0].sessionId).toBeUndefined();
    expect(r.code).toBe(0);
    expect(r.out).toContain('new session started for Íris');
  }, 30_000);

  it('waits for a running first turn to bind, then queues on its session', async () => {
    let asked = 0;
    const r = await cli(['send', '@iris', 'hello'], (m, ws) => {
      if (m.t === 'team-get') reply(ws, { t: 'team', bots: [++asked > 2 ? { ...iris, sessionId: S } : iris] });
      if (m.t === 'queue-add') reply(ws, { t: 'queue', items: [{}] });
    }, { busy: [`bot-${iris.id}`, S] });
    expect(r.seen.some((m) => m.t === 'send')).toBe(false);
    expect(r.seen.find((m) => m.t === 'queue-add')).toMatchObject({ sessionKey: S, sessionId: S });
    expect(r.code).toBe(0);
    expect(r.out).toContain('queued');
  }, 40_000);
});

describe('deckctl with a closed stdout', () => {
  it('exits 0 quietly on EPIPE', async () => {
    const tasks = Array.from({ length: 500 }, (_, i) => ({ id: `t${i}`, title: `task ${i}`, column: 'backlog', order: i, difficulty: 1, links: [], description: '', createdAt: 1, updatedAt: 1 }));
    const r = await cli(['task', 'list'], (m, ws) => {
      if (m.t === 'planner-get') reply(ws, { t: 'planner-board', tasks });
    }, { closeStdout: true });
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
  }, 30_000);

  for (const closed of ['closeStderr', 'closeStdout'] as const) {
    it(`still delivers a send with ${closed}`, async () => {
      const r = await cli(['send', S, 'hello'], (m, ws) => {
        if (m.t === 'team-get') reply(ws, { t: 'team', bots: [{ ...iris, sessionId: '99999999-2222-4333-8444-555555555555', previousSessionIds: [S] }] });
        if (m.t === 'send') {
          reply(ws, { t: 'user', sessionKey: m.sessionKey, id: m.msgId, text: m.text, ts: 1 });
          reply(ws, { t: 'started', sessionKey: m.sessionKey });
        }
      }, { [closed]: true });
      expect(r.seen.filter((m) => m.t === 'send')).toHaveLength(1);
      expect(r.code).toBe(0);
    }, 30_000);
  }
});
