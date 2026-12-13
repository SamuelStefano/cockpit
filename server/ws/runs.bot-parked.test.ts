import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Real parked.json and team.json: the bug lives between the queue and the bind.
const dir = mkdtempSync(join(tmpdir(), 'deck-bot-parked-'));
process.env.COCKPIT_PARKED = join(dir, 'parked.json');
process.env.COCKPIT_QUEUE_PAUSE = join(dir, 'queue-paused.json');
process.env.COCKPIT_AWAITING = join(dir, 'awaiting.json');
process.env.COCKPIT_TEAM = join(dir, 'team.json');
process.env.COCKPIT_TEAM_PENDING = join(dir, 'team-pending.json');
process.env.COCKPIT_HANDOFFS = dir;

const NEW = '6ef8f243-a5aa-4082-bb40-29b66e7fa756';
const OLD = '7ef8f243-a5aa-4082-bb40-29b66e7fa756';
const BOT = 'biris0001';

vi.mock('../canvas/cv-liveness', () => ({ readBusyElsewhereSessionIds: vi.fn(async () => []) }));
vi.mock('../canvas/orchestrator', () => ({ readOrchestratorSync: () => undefined, isTmuxAliveSync: () => false, paneLostClaudeSync: () => false, tmuxStateSync: () => 'alive' }));
vi.mock('../db', () => ({ lastUsageOf: () => null }));
vi.mock('../engine/claude', () => ({ run: vi.fn(() => ({ kill: vi.fn(), send: vi.fn(() => false) })), resolveMcpSelection: vi.fn(() => undefined) }));
vi.mock('./resume', () => ({ resumableId: vi.fn((id?: string) => id) }));
vi.mock('./broadcast', () => ({ broadcast: vi.fn(), send: vi.fn(), setWss: vi.fn() }));
vi.mock('./translate', () => ({ translate: vi.fn((_k: string, th: { sessionId?: string; text?: string; endReason?: string }, ev: { session_id?: string }) => { Object.assign(th, { sessionId: ev.session_id, text: 'ok', endReason: 'success' }); }) }));
vi.mock('../summary', () => ({ summarize: vi.fn(async () => {}) }));
vi.mock('../engine/triage', () => ({ classify: vi.fn(), quickAnswer: vi.fn(), killSideRuns: vi.fn(), killSideRunsFor: vi.fn() }));
vi.mock('./incidents', () => ({ recordIncident: vi.fn() }));
vi.mock('./recover', () => ({ markRunLive: vi.fn(), clearRunLive: vi.fn(), takeOrphanRuns: vi.fn(() => []) }));

import { drainParked, startParkedDrainer } from './runs';
import { threads } from './threads';
import { addParked, clearParked, parkedView } from './parked';
import { run } from '../engine/claude';
import { runParkedNow, abandonQueueQuestion } from './runs';
import { setAwaiting, clearAwaiting } from './awaiting';
import { setPendingQuestion, clearPendingQuestion } from '../team-pending';

type Opts = { prompt: string; resumeId?: string; onEvent: (e: unknown) => void; onClose: () => void };
const calls = () => vi.mocked(run).mock.calls.map((c) => c[0] as unknown as Opts);
const team = (bot: object) => writeFileSync(process.env.COCKPIT_TEAM!, JSON.stringify([{ id: BOT, name: 'Íris', ...bot }]));
const boundId = () => JSON.parse(readFileSync(process.env.COCKPIT_TEAM!, 'utf8'))[0].sessionId;
const park = (prompt: string, resumeId?: string) => addParked(`bot-${BOT}`, { prompt, resumeId, botId: BOT });

describe('parked messages of a bot', () => {
  beforeEach(() => {
    startParkedDrainer(60_000);
    threads.clear();
    clearParked(`bot-${BOT}`, 'admin');
    vi.mocked(run).mockClear();
    clearAwaiting(NEW);
    clearPendingQuestion(BOT);
    team({ previousSessionIds: [OLD], rotatedAt: 1 });
  });

  it('two sends parked on a rotated bot share one new session', async () => {
    park('one');
    park('two');
    drainParked();
    drainParked();
    expect(calls()).toHaveLength(1);
    expect(calls()[0].resumeId).toBeUndefined();
    calls()[0].onEvent({ type: 'system', session_id: NEW });
    // Turn over before the bind is written: the second item must wait for it.
    calls()[0].onClose();
    await vi.waitFor(() => expect(boundId()).toBe(NEW));
    await vi.waitFor(() => { drainParked(); expect(calls()).toHaveLength(2); });
    expect(calls()[1]).toMatchObject({ prompt: 'two', resumeId: NEW });
    expect(parkedView()).toHaveLength(0);
  });

  it('never resumes a session the bot rotated away from', () => {
    park('stale', OLD);
    drainParked();
    expect(calls()[0].resumeId).toBeUndefined();
  });

  it('holds the queue while the current session waits for an answer given in a tab', () => {
    team({ sessionId: NEW });
    setAwaiting(NEW);
    const id = (park('queued'), parkedView()[0].id);
    drainParked();
    expect(runParkedNow(`bot-${BOT}`, id)).toEqual({ reject: 'aguardando-resposta' });
    expect(calls()).toHaveLength(0);
    abandonQueueQuestion(`bot-${BOT}`);
    drainParked();
    expect(calls()[0]).toMatchObject({ prompt: 'queued', resumeId: NEW });
  });

  it('holds the queue while the bot has an open question, until it is forced', () => {
    setPendingQuestion({ botId: BOT, sessionKey: 'new-tab', questions: [{ question: 'qual?', header: 'h', options: [{ label: 'a', description: '' }] }] as never, at: 1 });
    park('queued');
    drainParked();
    expect(calls()).toHaveLength(0);
    abandonQueueQuestion(`bot-${BOT}`);
    drainParked();
    expect(calls()).toHaveLength(1);
  });
});
