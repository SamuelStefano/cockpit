import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'deck-session-lock-run-'));
process.env.COCKPIT_PARKED = join(dir, 'parked.json');
process.env.COCKPIT_QUEUE_PAUSE = join(dir, 'queue-paused.json');
process.env.COCKPIT_AWAITING = join(dir, 'awaiting.json');
process.env.COCKPIT_TEAM_PENDING = join(dir, 'team-pending.json');
process.env.COCKPIT_SESSION_LOCK_DIR = join(dir, 'locks');

const SID = '6ef8f243-a5aa-4082-bb40-29b66e7fa756';
const team = vi.hoisted(() => ({ bindBotSideSession: vi.fn(async (): Promise<unknown[] | null> => [{ id: 'capo1' }]), bindBotSession: vi.fn(async (): Promise<unknown[] | null> => [{ id: 'capo1' }]) }));
vi.mock('../team', () => team);
vi.mock('../canvas/cv-liveness', () => ({ readBusyElsewhereSessionIds: vi.fn(async () => []) }));
vi.mock('../canvas/orchestrator', () => ({ readOrchestratorSync: () => undefined, isTmuxAliveSync: () => false, paneLostClaudeSync: () => false, tmuxStateSync: () => 'alive' }));
vi.mock('../terminals', () => ({ hasTerm: vi.fn(() => false), openTerm: vi.fn(), inputTerm: vi.fn() }));
vi.mock('../db', () => ({ lastUsageOf: () => null }));
vi.mock('../engine/claude', () => ({
  run: vi.fn(() => ({ kill: vi.fn(), send: vi.fn(() => false), pid: process.pid })),
  resolveMcpSelection: vi.fn(() => undefined),
}));
vi.mock('./resume', () => ({ resumableId: vi.fn((id?: string) => id) }));
vi.mock('./broadcast', () => ({ broadcast: vi.fn(), send: vi.fn(), setWss: vi.fn() }));
vi.mock('./translate', () => ({
  translate: vi.fn((_k: string, thread: { sessionId?: string }, ev: { session_id?: string }) => { if (ev.session_id) thread.sessionId ??= ev.session_id; }),
}));
vi.mock('../summary', () => ({ summarize: vi.fn(async () => {}) }));
vi.mock('../engine/triage', () => ({ classify: vi.fn(), quickAnswer: vi.fn(), killSideRuns: vi.fn(), killSideRunsFor: vi.fn() }));
vi.mock('./incidents', () => ({ recordIncident: vi.fn() }));
vi.mock('./recover', () => ({ markRunLive: vi.fn(), clearRunLive: vi.fn(), takeOrphanRuns: vi.fn(() => []) }));
vi.mock('../agents/acp-run', () => ({ runAgent: vi.fn(() => ({ kill: vi.fn(), send: vi.fn(() => false) })) }));

import { writeFileSync, mkdirSync } from 'node:fs';
import { startRun } from './runs';
import { threads } from './threads';
import { run } from '../engine/claude';
import { readSessionLock } from './session-run-lock';

type Close = () => void;
const lastOnClose = (): Close => (vi.mocked(run).mock.calls.at(-1)![0] as unknown as { onClose: Close }).onClose;

describe('one --resume per session across Deck processes', () => {
  beforeEach(() => { threads.clear(); vi.clearAllMocks(); });

  it('refuses a resume while another live process holds the session', () => {
    mkdirSync(join(dir, 'locks'), { recursive: true });
    writeFileSync(join(dir, 'locks', `${SID}.lock`), JSON.stringify({ owner: process.ppid, token: 'other', since: 1 }));
    expect(startRun({ ws: null, sessionKey: 'bot-dev', prompt: 'hi', resumeId: SID, botId: 'capo1' })).toBe('rejected');
    expect(run).not.toHaveBeenCalled();
    expect(threads.has('bot-dev')).toBe(false);
  });

  it('holds the lock for its own run and frees it on close so the auto-resume can take it', () => {
    writeFileSync(join(dir, 'locks', `${SID}.lock`), JSON.stringify({ owner: 999999999, token: 'dead', since: 1 }));
    startRun({ ws: null, sessionKey: 'bot-dev', prompt: 'hi', resumeId: SID, botId: 'capo1' });
    expect(run).toHaveBeenCalledTimes(1);
    expect(readSessionLock(SID)).toMatchObject({ owner: process.pid, child: process.pid });
    const first = readSessionLock(SID)!.token;
    lastOnClose()();
    const after = readSessionLock(SID);
    expect(vi.mocked(run).mock.calls.length).toBe(2);
    expect(after?.token).not.toBe(first);
    lastOnClose()();
    expect(readSessionLock(SID)).toBeUndefined();
  });
});
