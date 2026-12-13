import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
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
import { ASK_EVERY_MS, HANDOFF_SLACK_MS, QUESTION_QUIET_MS, QUIET_MS, REASK_FLOOR_MS, autoRotateLimit, autoRotateOff, autoRotateTick, decideRotation, handoffRequest, readTail, scanTranscript, secretLines } from './autorotate';

const SID = '11111111-1111-1111-1111-111111111111';
const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const file = (name: string, body: unknown) => writeFileSync(join(h.dir, name), typeof body === 'string' ? body : JSON.stringify(body));
const handoff = (at: number, text = 'estado: x') => {
  file('handoffs/vegeta1.md', text);
  utimesSync(join(h.dir, 'handoffs', 'vegeta1.md'), at / 1000, at / 1000);
};
const entry = (type: string, at: number, content: unknown) => JSON.stringify({ type, timestamp: new Date(at).toISOString(), message: { content } });
const transcript = (...lines: string[]) => {
  file('t.jsonl', lines.join('\n'));
  utimesSync(h.transcript, (NOW - HOUR) / 1000, (NOW - HOUR) / 1000);
};
const sessionOf = async () => (await getTeam())[0].sessionId;

beforeEach(async () => {
  mkdirSync(join(h.dir, 'handoffs'), { recursive: true });
  Object.assign(h, { ctx: 250_000, alive: [], transcript: join(h.dir, 't.jsonl') });
  h.threads.clear();
  h.startRun.mockReset().mockImplementation((o: { sessionKey: string }) => { h.threads.set(o.sessionKey, {}); });
  transcript(entry('user', NOW - 2 * HOUR, 'faça x'));
  await saveBot({ id: 'vegeta1', name: 'vegeta1', label: '', instructions: '', mascot: { shape: 'blob', color: '#22c55e' }, profile: 'full' });
  await bindBotSession('vegeta1', SID);
});
afterEach(() => {
  delete process.env.COCKPIT_AUTOROTATE;
  delete process.env.COCKPIT_AUTOROTATE_TOKENS;
  rmSync(h.dir, { recursive: true, force: true });
});

describe('decideRotation', () => {
  const base = { now: NOW, limit: 200_000, ctxTokens: 200_000, lastActivity: NOW - HOUR, lastInbound: NOW - 2 * HOUR };
  it('waits when unknown, small, blocked or not quiet', () => {
    expect(decideRotation({ ...base, ctxTokens: undefined })).toBe('wait');
    expect(decideRotation({ ...base, ctxTokens: 199_999 })).toBe('wait');
    expect(decideRotation({ ...base, blocked: 'running' })).toBe('wait');
    expect(decideRotation({ ...base, lastActivity: undefined })).toBe('wait');
    expect(decideRotation({ ...base, lastActivity: NOW - QUIET_MS + 1 })).toBe('wait');
  });
  it('rotates on a recent valid handoff, asks on a stale or invalid one, once per 6h', () => {
    const edge = base.lastActivity - HANDOFF_SLACK_MS;
    const inside = { ...base, lastInbound: base.lastActivity - 60_000 };
    expect(decideRotation({ ...inside, handoff: { ok: true, mtime: inside.lastInbound - 1 } })).toBe('ask');
    expect(decideRotation({ ...base, lastInbound: undefined, handoff: { ok: true, mtime: NOW } })).toBe('ask');
    expect(decideRotation({ ...base, handoff: { ok: true, mtime: edge } })).toBe('rotate');
    expect(decideRotation({ ...base, handoff: { ok: true, mtime: edge - 1 } })).toBe('ask');
    expect(decideRotation({ ...base, handoff: { ok: false, mtime: NOW } })).toBe('ask');
    expect(decideRotation({ ...base, askedAt: NOW - HOUR })).toBe('wait');
    expect(decideRotation({ ...base, askedAt: NOW - ASK_EVERY_MS })).toBe('ask');
  });
  it('asks again early only for a newer message, never back to back', () => {
    const asked = { ...base, askedAt: NOW - REASK_FLOOR_MS };
    expect(decideRotation({ ...asked, lastInbound: asked.askedAt + 1 })).toBe('ask');
    expect(decideRotation({ ...asked, lastInbound: asked.askedAt - 1 })).toBe('wait');
    expect(decideRotation({ ...asked, askedAt: NOW - REASK_FLOOR_MS + 1, lastInbound: NOW })).toBe('wait');
  });
  it('waits much longer when the bot ended on a question', () => {
    const q = { ...base, endsWithQuestion: true };
    expect(decideRotation({ ...q, lastActivity: NOW - QUESTION_QUIET_MS + 1 })).toBe('wait');
    expect(decideRotation({ ...q, lastActivity: NOW - QUESTION_QUIET_MS })).toBe('ask');
  });
});

describe('secretLines', () => {
  const fake = 'hunter' + '22';

  it('gives line numbers, never for a command substitution', () => {
    expect(secretLines('NODE_AUTH_TOKEN=$(gh auth token)\nexport GH_TOKEN="$(gh auth token)"')).toEqual([]);
    expect(secretLines(`ok\npassword=${fake}\nNODE_AUTH_TOKEN=$(gh auth token)\ntoken=${fake}`)).toEqual([2, 4]);
    expect(secretLines(`password=\n${fake}`)).toEqual([2]);
    expect(secretLines(`TOKEN=$(echo ${fake})`)).toEqual([1]);
    expect(secretLines(`TOKEN=$(curl -H "Authorization: Bearer ${fake}${fake}" x)`)).toEqual([1]);
  });

  it('refuses any other substitution and anything glued to the allowed one', () => {
    for (const line of [
      `TOKEN=$(curl -u adm:${fake} https://x)`,
      `DB_PASSWORD=$(mysql -p${fake})`,
      `API_KEY=$(vault login ${fake})`,
      `TOKEN=$(/bin/echo ${fake})`,
      `TOKEN=$(gh auth token)${fake}`,
      `TOKEN="$(gh auth token)"${fake}`,
      `TOKEN="$(gh auth token)${fake}"`,
    ]) expect(secretLines(line), line).toEqual([1]);
    expect(secretLines('TOKEN=$(gh auth token); ls')).toEqual([]);
  });

  it('tells the bot where, without the value, and that request is not inbound', async () => {
    handoff(NOW - HOUR, `estado: x\npassword=${fake}`);
    await autoRotateTick(NOW);
    const { prompt } = h.startRun.mock.calls[0][0] as { prompt: string };
    expect(prompt).toContain('parece conter um segredo (linha 2)');
    expect(prompt).not.toContain(fake);
    expect(scanTranscript(entry('user', NOW, prompt), handoffRequest('vegeta1'), 7).lastInbound).toBeUndefined();
  });
});

describe('scanTranscript', () => {
  const ask = (name: string) => entry('assistant', NOW, [{ type: 'tool_use', name }]);
  const result = entry('user', NOW + 5, [{ type: 'tool_result' }]);
  const scan = (...l: string[]) => scanTranscript(l.join('\n'), 'REQ', 7);
  it('holds a question or plan until the human answers', () => {
    expect(scan(ask('ExitPlanMode'), result).open).toBe(true);
    expect(scan(ask('AskUserQuestion'), entry('user', NOW, 'A')).open).toBe(false);
  });
  it('dates the last real inbound message, not tool results or our own request', () => {
    const queued = JSON.stringify({ type: 'attachment', timestamp: new Date(NOW + 1).toISOString(), attachment: { type: 'queued_command', prompt: 'pare' } });
    expect(scan(entry('user', NOW, 'oi'), result, entry('user', NOW + 9, 'REQ')).lastInbound).toBe(NOW);
    expect(scan(entry('user', NOW, 'oi'), queued).lastInbound).toBe(NOW + 1);
  });
  it('spots a trailing question', () => {
    expect(scan(entry('assistant', NOW, [{ type: 'text', text: '**Posso seguir?**' }])).endsWithQuestion).toBe(true);
    expect(scan(entry('assistant', NOW, [{ type: 'text', text: 'Feito.' }])).endsWithQuestion).toBe(false);
  });
});

describe('settings and tail', () => {
  it('reads the switch and floors the limit', () => {
    for (const v of ['0', 'false', 'OFF']) { process.env.COCKPIT_AUTOROTATE = v; expect(autoRotateOff()).toBe(true); }
    process.env.COCKPIT_AUTOROTATE_TOKENS = '5';
    expect(autoRotateLimit()).toBe(100_000);
  });
  it('reads only the end of a transcript', () => {
    file('t.jsonl', 'abcdef');
    expect(readTail(h.transcript, 3).text).toBe('def');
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

  it('does not rotate over a message that arrived after the handoff', async () => {
    handoff(NOW - HOUR - 120_000);
    transcript(entry('user', NOW - HOUR - 60_000, 'não toque em prod'));
    await autoRotateTick(NOW);
    expect(await sessionOf()).toBe(SID);
    expect(h.startRun).toHaveBeenCalledTimes(1);
  });

  it('rotates once the requested handoff is written in the last turn', async () => {
    await autoRotateTick(NOW);
    expect(statSync(join(h.dir, 'autorotate.json')).mode & 0o777).toBe(0o600);
    h.threads.clear();
    transcript(entry('user', NOW - 2 * HOUR, 'faça x'), entry('user', NOW, handoffRequest('vegeta1')));
    utimesSync(h.transcript, (NOW + 60_000) / 1000, (NOW + 60_000) / 1000);
    handoff(NOW + 30_000);
    await autoRotateTick(NOW + HOUR);
    expect(await sessionOf()).toBeUndefined();
  });

  it('does not rotate on a handoff that holds a secret', async () => {
    handoff(NOW - HOUR, 'password=hunter2abc');
    await autoRotateTick(NOW);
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
