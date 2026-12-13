import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'deck-pending-drain-'));
process.env.COCKPIT_PARKED = join(dir, 'parked.json');
process.env.COCKPIT_QUEUE_PAUSE = join(dir, 'queue-paused.json');
process.env.COCKPIT_AWAITING = join(dir, 'awaiting.json');

// Small session on the first turn, above the hard cap by the time it closes.
const usage = vi.hoisted(() => ({ ctx: 0 }));

vi.mock('../canvas/cv-liveness', () => ({ readBusyElsewhereSessionIds: vi.fn(async () => []) }));
vi.mock('../canvas/orchestrator', () => ({ readOrchestratorSync: () => undefined, isTmuxAliveSync: () => false, paneLostClaudeSync: () => false, tmuxStateSync: () => 'alive' }));
vi.mock('../db', () => ({ lastUsageOf: () => (usage.ctx ? { ctxTokens: usage.ctx, at: Date.now() } : null) }));
vi.mock('../engine/claude', () => ({ run: vi.fn(() => ({ kill: vi.fn(), send: vi.fn(() => false) })), resolveMcpSelection: vi.fn(() => undefined) }));
vi.mock('./resume', () => ({ resumableId: vi.fn((id?: string) => id) }));
vi.mock('./broadcast', () => ({ broadcast: vi.fn(), send: vi.fn(), setWss: vi.fn() }));
vi.mock('./translate', () => ({ translate: vi.fn((_k: string, th: object) => { Object.assign(th, { text: 'ok', endReason: 'success' }); }) }));
vi.mock('../summary', () => ({ summarize: vi.fn(async () => {}) }));
vi.mock('./incidents', () => ({ recordIncident: vi.fn() }));
vi.mock('./recover', () => ({ markRunLive: vi.fn(), clearRunLive: vi.fn(), takeOrphanRuns: vi.fn(() => []) }));

import { startRun } from './runs';
import { threads } from './threads';
import { enqueuePending, hasPending } from './pending';
import { run } from '../engine/claude';

type Opts = { prompt: string; onEvent: (e: unknown) => void; onClose: () => void };
const calls = () => vi.mocked(run).mock.calls.map((c) => c[0] as unknown as Opts);

describe('in-turn queue drain', () => {
  beforeEach(() => { threads.clear(); vi.mocked(run).mockClear(); usage.ctx = 0; });

  it('a team message queued behind a turn survives the context hard cap', () => {
    startRun({ ws: null, sessionKey: 's1', prompt: 'first', resumeId: 's1', queued: true });
    enqueuePending('s1', { ws: null, prompt: 'team says hi', teamHop: 1 });
    usage.ctx = 900_000;
    calls()[0].onEvent({ type: 'assistant' });
    calls()[0].onClose();
    expect(calls().map((c) => c.prompt)).toEqual(['first', 'team says hi']);
    expect(hasPending('s1')).toBe(false);
  });
});
