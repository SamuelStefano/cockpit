import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Cron, TeamBot } from '../../shared/protocol';

const runs = vi.hoisted(() => ({ startRun: vi.fn((_o: Record<string, unknown>): 'parked' | undefined => 'parked'), isDrainerEnabled: vi.fn(() => true), botLiveKey: vi.fn((): string | undefined => undefined) }));
vi.mock('./runs', () => runs);
const parked = vi.hoisted(() => {
  const map: Record<string, { prompt: string }[]> = {};
  return {
    map,
    loadParked: () => map,
    addParked: vi.fn((key: string, item: { prompt: string }) => { (map[key] ??= []).push(item); return { id: 'p1' }; }),
  };
});
vi.mock('./parked', () => parked);
vi.mock('./pending', () => ({ enqueuePending: vi.fn(() => true) }));
vi.mock('./resume', () => ({ resumableId: (id?: string) => id }));
vi.mock('../canvas/term-stats', () => ({ hasInteractiveClaude: vi.fn(async () => false) }));
vi.mock('../canvas/cv-liveness', () => ({ readBusyElsewhereSessionIds: vi.fn(async () => []) }));
vi.mock('./broadcast', () => ({ broadcast: vi.fn(), send: vi.fn() }));
const team = vi.hoisted(() => ({ getTeam: vi.fn(async (): Promise<TeamBot[]> => []) }));
vi.mock('../team', () => team);

import { fireRecado } from './cron-recado';
import { threads } from './threads';
import { getCrons, saveCron } from '../crons';
import { appendTeamLog, readTeamLog, setTeamPaused } from '../team-log';
import { processClaimed } from '../team-outbox';
import { pendingDir } from './pending-store';

const iris = { id: 'iris1', name: 'Íris', label: '', instructions: '', mascot: { shape: 'drop', color: '#22c55e' }, profile: 'full', createdAt: 1, updatedAt: 1 } as TeamBot;
const cron: Cron = { id: '6c53c9ee', name: 'ronda', kind: 'recado', botId: 'iris1', prompt: 'faça a ronda', schedule: { kind: 'interval', everyMinutes: 25 }, enabled: true, createdAt: 1 };
const last = async () => (await getCrons())[0].history?.at(-1);

beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'deck-recado-'));
  process.env.HOME = dir;
  process.env.COCKPIT_CRONS = join(dir, 'crons.json');
  process.env.COCKPIT_TEAM_LOG = join(dir, 'log.jsonl');
  process.env.COCKPIT_TEAM_PAUSE = join(dir, 'pause.json');
  for (const k of Object.keys(parked.map)) delete parked.map[k];
  threads.clear();
  vi.clearAllMocks();
  runs.botLiveKey.mockReturnValue(undefined);
  team.getTeam.mockResolvedValue([iris]);
  await saveCron(cron);
});

describe('recado cron', () => {
  it('delivers into the bot conversation, marked as a cron, at hop 1 and alone in its turn', async () => {
    runs.startRun.mockImplementationOnce(() => { threads.set('bot-iris1', {} as never); return undefined; });
    expect(await fireRecado(cron)).toBe('started');
    const opts = runs.startRun.mock.calls[0][0];
    expect(opts).toMatchObject({ sessionKey: 'bot-iris1', botId: 'iris1', teamHop: 1 });
    expect(opts.teamMsg).toBeUndefined();
    expect(opts.prompt).toMatch(/^\[Mensagem de Cron automático 6c53c9ee\]\n[^\n]+\nfaça a ronda$/);
    expect(await readTeamLog()).toMatchObject([{ from: '@cron', to: 'iris1', status: 'delivered' }]);
    expect(await last()).toMatchObject({ outcome: 'started' });
  });

  it('waits behind a live turn once, then skips while its message is still queued', async () => {
    runs.botLiveKey.mockReturnValue('bot-iris1');
    expect(await fireRecado(cron)).toBe('started');
    expect(await last()).toMatchObject({ reason: 'na fila' });
    expect(await fireRecado(cron)).toBe('skipped');
    expect(parked.addParked).toHaveBeenCalledTimes(1);
    expect(runs.startRun).not.toHaveBeenCalled();
    expect((await last())?.reason).toMatch(/ainda está na fila/);
    expect(await fireRecado({ ...cron, id: 'other1' })).toBe('started');
  });

  it('sees its message in another process\'s in-turn queue', async () => {
    mkdirSync(pendingDir(), { recursive: true });
    writeFileSync(join(pendingDir(), '1-0.json'), JSON.stringify({ k: [{ prompt: '[Mensagem de Cron automático 6c53c9ee]\nx' }] }));
    expect(await fireRecado(cron)).toBe('skipped');
  });

  it('records a team pause, a removed bot and a failed delivery with the reason', async () => {
    await setTeamPaused(true);
    expect(await fireRecado(cron)).toBe('skipped');
    expect((await last())?.reason).toBe('equipe pausada');
    await setTeamPaused(false);
    runs.startRun.mockImplementationOnce(() => { throw new Error('boom'); });
    expect(await fireRecado(cron)).toBe('skipped');
    expect((await last())?.reason).toBe('boom');
    team.getTeam.mockResolvedValue([]);
    expect(await fireRecado(cron)).toBe('bot-gone');
    expect(runs.startRun).toHaveBeenCalledTimes(1);
  });

  const spend = async (from: string) => {
    for (let i = 0; i < 30; i++) await appendTeamLog({ id: `m${from.length}spent${i}`, from, to: 'iris1', text: 'x', ts: Date.now(), status: 'delivered', hop: 1 });
  };
  const villageNotice = async () => {
    const path = join(process.env.HOME!, 'n.json');
    writeFileSync(path, JSON.stringify({ id: 'mnotice123', from: 'village', to: 'iris1', text: 'retida', notice: true }));
    return processClaimed(path, { getTeam: team.getTeam, deliver: async () => 'delivered' });
  };

  it('is not dropped when the village budget is spent', async () => {
    await spend('village');
    expect(await fireRecado(cron)).toBe('started');
    expect(await villageNotice()).toMatchObject({ status: 'blocked' });
  });

  it('has its own bounded hourly budget, which leaves the village\'s alone', async () => {
    await spend('@cron');
    expect(await fireRecado(cron)).toBe('skipped');
    expect((await last())?.reason).toMatch(/teto de 30/);
    expect(await villageNotice()).toMatchObject({ status: 'delivered' });
  });

  it('cannot be spoofed by a spool file, and an edit keeps the history', async () => {
    const path = join(process.env.HOME!, 'm.json');
    writeFileSync(path, JSON.stringify({ id: 'mabc12345', from: '@cron', to: 'iris1', text: 'x', hop: 1, cron: '6c53c9ee' }));
    const deliver = vi.fn();
    expect(await processClaimed(path, { getTeam: team.getTeam, deliver })).toMatchObject({ status: 'blocked' });
    expect(deliver).not.toHaveBeenCalled();
    await fireRecado(cron);
    await saveCron({ ...cron, name: 'novo', history: [] });
    expect((await getCrons())[0].history).toHaveLength(1);
  });
});
