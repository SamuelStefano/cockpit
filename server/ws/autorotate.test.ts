import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const h = vi.hoisted(() => {
  const dir = `${process.env.TMPDIR ?? '/tmp'}/deck-autorotate-${process.pid}-${Date.now()}`;
  Object.assign(process.env, {
    COCKPIT_TEAM: `${dir}/team.json`, COCKPIT_TEAM_LOG: `${dir}/log.jsonl`, COCKPIT_HANDOFFS: `${dir}/handoffs`,
    COCKPIT_PARKED: `${dir}/parked.json`, COCKPIT_AWAITING: `${dir}/awaiting.json`, COCKPIT_LIVE_RUNS: `${dir}/live.json`,
    COCKPIT_TEAM_PENDING: `${dir}/pending.json`, COCKPIT_TEAM_OUTBOX: `${dir}/outbox`, COCKPIT_TEAM_PAUSE: `${dir}/pause.json`,
    COCKPIT_SESSION_LOCK_DIR: `${dir}/locks`, COCKPIT_AUTOROTATE_STATE: `${dir}/autorotate.json`,
  });
  return { dir, ctx: 250_000, alive: [] as string[], transcript: '', startRun: vi.fn(), threads: new Map<string, unknown>() };
});

vi.mock('../db', () => ({ lastUsageOf: () => ({ ctxTokens: h.ctx, ts: 0 }) }));
vi.mock('../canvas/cv-liveness', () => ({ readAliveSessionIds: async () => h.alive }));
vi.mock('../sessions/records', () => ({ sessionPath: () => h.transcript }));
vi.mock('./resume', () => ({ resumableId: (id: string) => id }));
vi.mock('./runs', () => ({ startRun: h.startRun, botLiveKey: () => undefined, hasResumeOffer: () => false }));
vi.mock('./threads', () => ({ threads: h.threads }));
vi.mock('./ctx-guard', () => ({ ctxVerdict: () => ({ kind: 'hard' }), inResetCooldown: () => false }));
vi.mock('./mem-guard', () => ({ memoryVerdict: () => 'ok', readMemInfo: () => ({}) }));
vi.mock('./broadcast', () => ({ broadcast: vi.fn() }));
vi.mock('./team-state-push', () => ({ scheduleTeamStatePush: vi.fn() }));

import { bindBotSession, getTeam, saveBot } from '../team';
import { ASK_EVERY_MS, HANDOFF_SLACK_MS, QUIET_MS, autoRotateTick, decideRotation, openPrompt } from './autorotate';

const SID = '11111111-1111-1111-1111-111111111111';
const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const file = (name: string, body: unknown) => writeFileSync(join(h.dir, name), typeof body === 'string' ? body : JSON.stringify(body));
const handoff = (at: number, text = 'estado: x') => {
  file('handoffs/vegeta1.md', text);
  utimesSync(join(h.dir, 'handoffs', 'vegeta1.md'), at / 1000, at / 1000);
};
const sessionOf = async () => (await getTeam())[0].sessionId;

beforeEach(async () => {
  mkdirSync(join(h.dir, 'handoffs'), { recursive: true });
  Object.assign(h, { ctx: 250_000, alive: [], transcript: join(h.dir, 't.jsonl') });
  h.threads.clear();
  h.startRun.mockReset().mockImplementation((o: { sessionKey: string }) => { h.threads.set(o.sessionKey, {}); });
  file('t.jsonl', '');
  utimesSync(h.transcript, (NOW - HOUR) / 1000, (NOW - HOUR) / 1000);
  await saveBot({ id: 'vegeta1', name: 'vegeta1', label: '', instructions: '', mascot: { shape: 'blob', color: '#22c55e' }, profile: 'full' });
  await bindBotSession('vegeta1', SID);
});
afterEach(() => {
  delete process.env.COCKPIT_AUTOROTATE;
  rmSync(h.dir, { recursive: true, force: true });
});

describe('decideRotation', () => {
  const base = { now: NOW, limit: 200_000, ctxTokens: 200_000, lastActivity: NOW - HOUR };
  it('waits when unknown, small, blocked or not quiet', () => {
    expect(decideRotation({ ...base, ctxTokens: undefined })).toBe('wait');
    expect(decideRotation({ ...base, ctxTokens: 199_999 })).toBe('wait');
    expect(decideRotation({ ...base, blocked: 'running' })).toBe('wait');
    expect(decideRotation({ ...base, lastActivity: undefined })).toBe('wait');
    expect(decideRotation({ ...base, lastActivity: NOW - QUIET_MS + 1 })).toBe('wait');
  });
  it('rotates on a recent valid handoff, asks on a stale or invalid one, once per 6h', () => {
    const edge = base.lastActivity - HANDOFF_SLACK_MS;
    expect(decideRotation({ ...base, handoff: { ok: true, mtime: edge } })).toBe('rotate');
    expect(decideRotation({ ...base, handoff: { ok: true, mtime: edge - 1 } })).toBe('ask');
    expect(decideRotation({ ...base, handoff: { ok: false, mtime: NOW } })).toBe('ask');
    expect(decideRotation({ ...base, askedAt: NOW - HOUR })).toBe('wait');
    expect(decideRotation({ ...base, askedAt: NOW - ASK_EVERY_MS })).toBe('ask');
  });
});

describe('openPrompt', () => {
  const ask = (name: string) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name }] } });
  const result = JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result' }] } });
  it('holds a question or plan until the human answers', () => {
    expect(openPrompt([ask('ExitPlanMode'), result].join('\n'))).toBe(true);
    expect(openPrompt([ask('AskUserQuestion'), JSON.stringify({ type: 'user', message: { content: 'A' } })].join('\n'))).toBe(false);
  });
});

describe('autoRotateTick', () => {
  it('asks once through a queued turn, even after the turn ends', async () => {
    await autoRotateTick(NOW);
    h.threads.clear();
    await autoRotateTick(NOW + HOUR);
    expect(h.startRun).toHaveBeenCalledTimes(1);
    expect(h.startRun.mock.calls[0][0]).toMatchObject({ sessionKey: 'bot-vegeta1', resumeId: SID, queued: true });
    expect(await sessionOf()).toBe(SID);
  });

  it('rotates with a recent handoff', async () => {
    handoff(NOW - HOUR);
    await autoRotateTick(NOW);
    expect(await sessionOf()).toBeUndefined();
    expect(h.startRun).not.toHaveBeenCalled();
  });

  it.each([
    ['a live process', () => { h.alive = [SID]; }],
    ['a running turn here', () => { h.threads.set('bot-vegeta1', {}); }],
    ['a live run', () => file('live.json', { k: { sessionId: SID } })],
    ['an awaiting latch', () => file('awaiting.json', [SID])],
    ['a pending question', () => file('pending.json', [{ botId: 'vegeta1' }])],
    ['a parked item', () => file('parked.json', { [SID]: [{ id: 'a', prompt: 'p' }] })],
    ['a queued team message', () => { mkdirSync(join(h.dir, 'outbox')); file('outbox/m1.json', { to: 'vegeta1' }); }],
    ['a corrupt state file', () => file('parked.json', '{')],
    ['a paused team', () => file('pause.json', { paused: true })],
    ['a missing transcript', () => { h.transcript = join(h.dir, 'nope'); }],
    ['the kill switch', () => { process.env.COCKPIT_AUTOROTATE = '0'; }],
    ['a small context', () => { h.ctx = 1000; }],
  ])('does nothing with %s', async (_name, arrange) => {
    handoff(NOW - HOUR);
    arrange();
    await autoRotateTick(NOW);
    expect(await sessionOf()).toBe(SID);
    expect(h.startRun).not.toHaveBeenCalled();
  });
});
