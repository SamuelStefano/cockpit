import { describe, it, expect, beforeEach, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A turn that already answered but keeps its process alive for a background task
// (dev server, poll loop) held its parked queue for hours. The drainer now writes
// the item onto that live stdin, and still waits on a turn that is generating.
const dir = mkdtempSync(join(tmpdir(), 'deck-bg-wait-drain-'));
process.env.COCKPIT_PARKED = join(dir, 'parked.json');
process.env.COCKPIT_QUEUE_PAUSE = join(dir, 'queue-paused.json');
process.env.COCKPIT_AWAITING = join(dir, 'awaiting.json');

const S = '0c1d0b8e-5a3f-4c2a-9f0e-2b7d4e6a8c91';
vi.mock('../canvas/cv-liveness', () => ({ readBusyElsewhereSessionIds: vi.fn(async () => []) }));
vi.mock('../canvas/orchestrator', () => ({ readOrchestratorSync: () => undefined, isTmuxAliveSync: () => true, paneLostClaudeSync: () => false, tmuxStateSync: () => 'alive' }));
vi.mock('../terminals', () => ({ hasTerm: vi.fn(() => false), openTerm: vi.fn(() => false), inputTerm: vi.fn() }));
vi.mock('../db', () => ({ lastUsageOf: () => null }));
vi.mock('../engine/claude', () => ({
  run: vi.fn(() => ({ kill: vi.fn(), send: vi.fn(() => false) })),
  resolveMcpSelection: vi.fn(() => undefined),
}));
vi.mock('./resume', () => ({ resumableId: vi.fn((id?: string) => id) }));
vi.mock('./broadcast', () => ({ broadcast: vi.fn(), send: vi.fn(), setWss: vi.fn() }));
vi.mock('./translate', () => ({
  translate: vi.fn((_key: string, th: { text: string; bgWaitSince?: number }, ev: { out?: string; result?: boolean }) => {
    if (ev.out) { th.text += ev.out; th.bgWaitSince = undefined; }
    if (ev.result) th.bgWaitSince = Date.now();
  }),
}));
vi.mock('../summary', () => ({ summarize: vi.fn(async () => {}) }));
vi.mock('../engine/triage', () => ({ classify: vi.fn(), quickAnswer: vi.fn(), killSideRuns: vi.fn(), killSideRunsFor: vi.fn() }));
vi.mock('./incidents', () => ({ recordIncident: vi.fn() }));
vi.mock('./recover', () => ({ markRunLive: vi.fn(), clearRunLive: vi.fn(), takeOrphanRuns: vi.fn(() => []) }));

import { drainParked, routeSend, startParkedDrainer, startRun } from './runs';
import { markRunLive, clearRunLive } from './recover';
import { threads, type RunParams, type Thread } from './threads';
import { classify } from '../engine/triage';
import { takeAllPending } from './pending';
import type { WebSocket } from 'ws';
import { addParked, clearParked, parkedView } from './parked';
import { run } from '../engine/claude';
import { broadcast } from './broadcast';

function liveThread(extra: Partial<Thread>, send = vi.fn(() => true)) {
  threads.set(S, { handle: { kill: vi.fn(), send }, sessionId: S, prompt: 'old', params: { role: 'admin' }, ...extra } as unknown as Thread);
  return send;
}

describe('queue drainer and a turn waiting on a background task', () => {
  beforeEach(() => {
    startParkedDrainer(3_600_000);
    threads.clear();
    clearParked(S, 'admin');
    vi.mocked(run).mockClear();
    vi.mocked(broadcast).mockClear();
  });

  it('writes the queued prompt onto the live stdin once the turn has answered', () => {
    const send = liveThread({ bgWaitSince: Date.now(), pendingBgTasks: [{ task_id: 't1', description: 'vite' }] });
    addParked(S, { prompt: 'next', role: 'admin', resumeId: S });
    drainParked();
    expect(send).toHaveBeenCalledWith('next');
    expect(run).not.toHaveBeenCalled();
    expect(parkedView()).toEqual([]);
    const th = threads.get(S)!;
    expect(th.bgWaitSince).toBeUndefined();
    expect(th.prompt).toBe('next');
    expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ t: 'user', sessionKey: S, text: 'next' }));
  });

  it('keeps the item queued while the turn is still generating', () => {
    const send = liveThread({ pendingBgTasks: [{ task_id: 't1' }] });
    addParked(S, { prompt: 'next', role: 'admin', resumeId: S });
    drainParked();
    expect(send).not.toHaveBeenCalled();
    expect(parkedView().map((p) => p.text)).toEqual(['next']);
  });

  it('puts the item back without counting an attempt when stdin already closed', () => {
    liveThread({ bgWaitSince: Date.now(), pendingBgTasks: [{ task_id: 't1' }] }, vi.fn(() => false));
    addParked(S, { prompt: 'next', role: 'admin', resumeId: S });
    drainParked();
    const view = parkedView();
    expect(view.map((p) => p.text)).toEqual(['next']);
    expect(run).not.toHaveBeenCalled();
  });

  function bgWaitTurn(teamHop?: number, params: RunParams = { role: 'admin' }) {
    const send = vi.fn(() => true);
    const raiseHop = vi.fn(() => true);
    vi.mocked(run).mockReturnValueOnce({ kill: vi.fn(), send, raiseHop });
    startRun({ ...params, ws: null, sessionKey: S, prompt: 'old', resumeId: S, teamHop });
    const opts = vi.mocked(run).mock.calls[0][0];
    const emit = (ev: object) => opts.onEvent(ev as never);
    threads.get(S)!.pendingBgTasks = [{ task_id: 't1' }];
    emit({ out: 'first answer' });
    emit({ result: true });
    vi.mocked(markRunLive).mockClear();
    vi.mocked(clearRunLive).mockClear();
    vi.mocked(run).mockClear();
    return { send, raiseHop, emit, close: opts.onClose };
  }

  it('raises the live turn to the hop of the bot message it takes', () => {
    const { raiseHop } = bgWaitTurn(1);
    addParked(S, { prompt: 'from bot', role: 'admin', resumeId: S, teamHop: 4 });
    drainParked();
    expect(raiseHop).toHaveBeenCalledWith(4);
    expect(threads.get(S)!.params.teamHop).toBe(4);
  });

  it('never passes a lower hop for a second item with a lower one', () => {
    const { raiseHop, emit } = bgWaitTurn(1);
    for (const [prompt, teamHop] of [['high', 5], ['low', 2]] as const) {
      addParked(S, { prompt, role: 'admin', resumeId: S, teamHop });
      drainParked();
      emit({ out: ` took ${prompt}` });
      emit({ result: true });
    }
    expect(raiseHop.mock.calls).toEqual([[5], [5]]);
    expect(threads.get(S)!.params.teamHop).toBe(5);
  });

  it('writes nothing and requeues once when the hop cannot be raised', () => {
    const { send, raiseHop } = bgWaitTurn(1);
    raiseHop.mockReturnValue(false);
    addParked(S, { prompt: 'from bot', role: 'admin', resumeId: S, teamHop: 4 });
    drainParked();
    expect(send).not.toHaveBeenCalled();
    expect(parkedView().map((p) => p.text)).toEqual(['from bot']);
    expect(threads.get(S)!.parked).toBeUndefined();
    expect(threads.get(S)!.params.teamHop).toBe(1);
  });

  it('keeps the item on the live-runs record until the turn produces output for it', () => {
    const { send, emit } = bgWaitTurn();
    addParked(S, { prompt: 'next', role: 'admin', resumeId: S, teamHop: 2 });
    drainParked();
    const held = expect.objectContaining({ parked: expect.objectContaining({ prompt: 'next' }), parkedFrom: S });
    expect(markRunLive).toHaveBeenLastCalledWith(held);
    expect(vi.mocked(markRunLive).mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[0]);
    emit({});
    emit({ result: true });
    expect(clearRunLive).not.toHaveBeenCalled();
    expect(markRunLive).toHaveBeenLastCalledWith(held);
    emit({ out: ' second answer' });
    expect(vi.mocked(markRunLive).mock.lastCall![0].parked).toBeUndefined();
    expect(threads.get(S)!.parked).toBeUndefined();
  });

  it('requeues the item when the process closes without taking it', () => {
    const { close } = bgWaitTurn();
    addParked(S, { prompt: 'next', role: 'admin', resumeId: S });
    drainParked();
    vi.mocked(run).mockReturnValueOnce({ kill: vi.fn(), send: vi.fn(() => true) });
    close();
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'next' }));
  });

  it('does not deliver again an item the turn already took', () => {
    const { close, emit } = bgWaitTurn();
    addParked(S, { prompt: 'next', role: 'admin', resumeId: S });
    drainParked();
    emit({ out: ' done' });
    close();
    expect(run).not.toHaveBeenCalledWith(expect.objectContaining({ prompt: 'next' }));
    expect(parkedView()).toEqual([]);
  });

  it('leaves a queued item whose role differs from the live process on the queue', () => {
    const { send } = bgWaitTurn(undefined, { role: 'admin' });
    addParked(S, { prompt: 'student item', role: 'student', resumeId: S });
    drainParked();
    expect(send).not.toHaveBeenCalled();
    expect(parkedView().map((p) => p.text)).toEqual(['student item']);
  });

  it('leaves a restricted item queued behind an unrestricted live process, and runs it with its own profile after', () => {
    const { send, close } = bgWaitTurn(undefined, { role: 'admin', botId: 'b1', profile: 'full' });
    addParked(S, { prompt: 'locked bot', role: 'admin', resumeId: S, botId: 'b1', profile: 'restricted' });
    drainParked();
    expect(send).not.toHaveBeenCalled();
    vi.mocked(run).mockReturnValueOnce({ kill: vi.fn(), send: vi.fn(() => true) });
    close();
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'locked bot', profile: 'restricted' }));
  });

  describe('a message sent while the turn waits on a background task', () => {
    const ws = {} as WebSocket;
    beforeEach(() => {
      vi.mocked(classify).mockReset();
      vi.mocked(classify).mockResolvedValue({ action: 'wait', reason: '' } as never);
      takeAllPending(S);
    });

    it('goes onto the live stdin when role and profile match', async () => {
      const { send } = bgWaitTurn();
      await routeSend({ ws, sessionKey: S, prompt: 'hi', role: 'admin', msgId: 'm1' });
      expect(send).toHaveBeenCalledWith('hi');
      expect(classify).not.toHaveBeenCalled();
    });

    it('is queued, not written, when its role differs', async () => {
      const { send } = bgWaitTurn();
      await routeSend({ ws, sessionKey: S, prompt: 'hi', role: 'student', msgId: 'm1' });
      expect(send).not.toHaveBeenCalled();
      expect(takeAllPending(S).map((q) => [q.prompt, q.role])).toEqual([['hi', 'student']]);
    });

    it('is queued, not written, when its profile differs', async () => {
      const { send } = bgWaitTurn(undefined, { role: 'admin', profile: 'full' });
      await routeSend({ ws, sessionKey: S, prompt: 'hi', role: 'admin', profile: 'restricted', msgId: 'm1' });
      expect(send).not.toHaveBeenCalled();
      expect(takeAllPending(S).map((q) => [q.prompt, q.profile])).toEqual([['hi', 'restricted']]);
    });
  });
});
