import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'deck-pending-freeze-'));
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

import { startRun, startParkedDrainer, runParkedNow } from './runs';
import { threads, killAllRuns } from './threads';
import { freezePending } from './pending';
import { addParked, parkedView } from './parked';
import { run } from '../engine/claude';

type Opts = { onClose: () => void };

describe('shutdown with a parked item waiting', () => {
  it('leaves it on disk and spawns nothing after the kill', () => {
    startParkedDrainer(60_000);
    startRun({ ws: null, sessionKey: 's1', prompt: 'first', resumeId: 's1', queued: true });
    const added = addParked('s1', { prompt: 'recado', resumeId: 's1' }) as { id: string };
    freezePending();
    killAllRuns({ preserveLive: true });
    (vi.mocked(run).mock.calls[0][0] as unknown as Opts).onClose();
    expect(runParkedNow('s1', added.id, 'admin')).toEqual({ reject: 'falhou' });
    expect(parkedView().map((x) => x.text)).toEqual(['recado']);
    expect(run).toHaveBeenCalledOnce();
    expect(threads.has('s1')).toBe(false);
  });
});
