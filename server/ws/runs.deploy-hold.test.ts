import { describe, it, expect, beforeEach, vi } from 'vitest';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'deck-runs-hold-'));
process.env.COCKPIT_PARKED = join(dir, 'parked.json');
process.env.COCKPIT_QUEUE_PAUSE = join(dir, 'queue-paused.json');
process.env.COCKPIT_AWAITING = join(dir, 'awaiting.json');
process.env.COCKPIT_DEPLOY_HOLD_FILE = join(dir, 'deploy-hold.json');

vi.mock('../canvas/cv-liveness', () => ({ readBusyElsewhereSessionIds: vi.fn(async () => []) }));
vi.mock('../canvas/orchestrator', () => ({ readOrchestratorSync: () => undefined, isTmuxAliveSync: () => false, paneLostClaudeSync: () => false, tmuxStateSync: () => 'alive' }));
vi.mock('../db', () => ({ lastUsageOf: () => null }));
vi.mock('../engine/claude', () => ({ run: vi.fn(() => ({ kill: vi.fn(), send: vi.fn(() => false) })), resolveMcpSelection: vi.fn(() => undefined) }));
vi.mock('./resume', () => ({ resumableId: vi.fn((id?: string) => id) }));
vi.mock('./broadcast', () => ({ broadcast: vi.fn(), send: vi.fn(), setWss: vi.fn() }));
vi.mock('./translate', () => ({ translate: vi.fn((_k: string, th: object) => { Object.assign(th, { text: 'ok', endReason: 'success' }); }) }));
vi.mock('../summary', () => ({ summarize: vi.fn(async () => {}) }));
vi.mock('./incidents', () => ({ recordIncident: vi.fn() }));
vi.mock('./recover', () => ({ markRunLive: vi.fn(), clearRunLive: vi.fn(), takeOrphanRuns: vi.fn(() => []) }));

type Opts = { prompt: string; onEvent: (e: unknown) => void; onClose: () => void };
type Mods = {
  runs: typeof import('./runs');
  threads: typeof import('./threads');
  parked: typeof import('./parked');
  pending: typeof import('./pending');
  store: typeof import('./pending-store');
  claude: typeof import('../engine/claude');
};
const load = async (): Promise<Mods> => ({
  runs: await import('./runs'), threads: await import('./threads'), parked: await import('./parked'),
  pending: await import('./pending'), store: await import('./pending-store'), claude: await import('../engine/claude'),
});

const hold = (untilMs: number) => writeFileSync(process.env.COCKPIT_DEPLOY_HOLD_FILE!, JSON.stringify({ until: untilMs }));
const release = () => rmSync(process.env.COCKPIT_DEPLOY_HOLD_FILE!, { force: true });
const BOT = { teamHop: 1, teamMsg: true } as const;

let m: Mods;
const calls = () => vi.mocked(m.claude.run).mock.calls.map((c) => c[0] as unknown as Opts);
const prompts = () => calls().map((c) => c.prompt);
const finish = (i: number) => { calls()[i].onEvent({ type: 'assistant' }); calls()[i].onClose(); };

describe('deploy hold on the turn queues', () => {
  beforeEach(async () => {
    release();
    rmSync(process.env.COCKPIT_PARKED!, { force: true });
    vi.resetModules();
    m = await load();
    m.runs.startParkedDrainer(3_600_000);
    m.threads.threads.clear();
    vi.mocked(m.claude.run).mockClear();
  });

  it('parked bot messages wait while a human item in another chat still runs', () => {
    hold(Date.now() + 5 * 60_000);
    m.parked.addParked('botchat', { prompt: 'bot says hi', ...BOT });
    m.parked.addParked('human', { prompt: 'meu pedido' });
    m.runs.drainParked();
    m.runs.drainParked();
    expect(prompts()).toEqual(['meu pedido']);
    release();
    m.runs.drainParked();
    expect(prompts()).toEqual(['meu pedido', 'bot says hi']);
  });

  it('an expired deadline holds nothing, even with the file left behind (dead script)', () => {
    hold(Date.now() - 1_000);
    m.parked.addParked('botchat', { prompt: 'bot says hi', ...BOT });
    m.runs.drainParked();
    expect(prompts()).toEqual(['bot says hi']);
  });

  it('a human message during a hold runs now; the bot ones queued in-turn move to disk and stop blocking the deploy', () => {
    m.runs.startRun({ ws: null, sessionKey: 's1', prompt: 'first', resumeId: 's1' });
    m.pending.enqueuePending('s1', { ws: null, prompt: 'h1' });
    m.pending.enqueuePending('s1', { ws: null, prompt: 'b1', ...BOT, qid: 'team-b1' });
    m.pending.enqueuePending('s1', { ws: null, prompt: 'h2' });
    hold(Date.now() + 5 * 60_000);
    finish(0);
    expect(prompts()).toEqual(['first', 'h1\n\nh2']);
    expect(m.pending.hasPending('s1')).toBe(false);
    // No queue file of this live process: scripts/pending-live.sh sees nothing to wait for.
    expect(existsSync(join(m.store.pendingDir(), `${m.store.ownerId()}.json`))).toBe(false);
    expect(m.parked.parkedView().map((x) => [x.sessionKey, x.id, x.text])).toEqual([['s1', 'team-b1', 'b1']]);

    // The human turn ends while still held: the bot message keeps waiting.
    finish(1);
    expect(prompts()).toHaveLength(2);
    release();
    m.runs.drainParked();
    expect(prompts()).toEqual(['first', 'h1\n\nh2', 'b1']);
    expect(m.parked.parkedView()).toEqual([]);
  });

  it('held items survive a restart and run once each, in order, after the release', async () => {
    hold(Date.now() + 5 * 60_000);
    // Handoff-like bot turns (hop, no batching mark): each one runs alone.
    m.parked.addParked('bot-a', { prompt: 'one', teamHop: 1 });
    m.parked.addParked('bot-a', { prompt: 'two', teamHop: 2 });
    m.runs.drainParked();
    expect(prompts()).toEqual([]);

    vi.resetModules();
    m = await load();
    m.runs.startParkedDrainer(3_600_000);
    vi.mocked(m.claude.run).mockClear();
    m.runs.drainParked();
    expect(prompts()).toEqual([]);

    release();
    m.runs.drainParked();
    m.runs.drainParked();
    expect(prompts()).toEqual(['one']);
    finish(0);
    expect(prompts()).toEqual(['one', 'two']);
    finish(1);
    m.runs.drainParked();
    expect(prompts()).toEqual(['one', 'two']);
  });

  it('a "send now" click on a held bot item still runs it', () => {
    hold(Date.now() + 5 * 60_000);
    const r = m.parked.addParked('botchat', { prompt: 'bot says hi', ...BOT });
    if (!('id' in r)) throw new Error('not parked');
    expect(m.runs.runParkedNow('botchat', r.id, 'admin')).toEqual({ ok: true });
    expect(prompts()).toEqual(['bot says hi']);
  });
});
