import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TeamBot } from '../shared/protocol';

const dir = mkdtempSync(join(tmpdir(), 'deck-team-outbox-hold-'));
const outbox = join(dir, 'outbox');
mkdirSync(outbox, { recursive: true });
process.env.COCKPIT_TEAM_OUTBOX = outbox;
process.env.COCKPIT_TEAM_LOG = join(dir, 'log.jsonl');
process.env.COCKPIT_TEAM_PAUSE = join(dir, 'paused.json');

const { drainOutbox } = await import('./team-outbox');
type Delivery = import('./team-outbox').Delivery;
const { readTeamLog } = await import('./team-log');

const bot = (id: string): TeamBot => ({ id, name: id, label: '', instructions: '', mascot: { shape: 'drop', color: '#22c55e' }, profile: 'full', createdAt: 1, updatedAt: 1 });
const team = [bot('lead1'), bot('ativ1'), bot('mark1')];
// Real ids are `m` + base36 time + hex, so the name order is the send order.
const spool = (id: string, to: string, text: string) =>
  writeFileSync(join(outbox, `${id}.json`), JSON.stringify({ id, from: 'lead1', to, text, hop: 1, ts: 1 }));

describe('team outbox during a deploy hold', () => {
  it('leaves messages in the spool, then delivers each once in send order', async () => {
    spool('mlx0a001aa', 'ativ1', 'primeira');
    spool('mlx0a002bb', 'mark1', 'segunda');
    spool('mlx0a003cc', 'ativ1', 'terceira');
    const deliver = vi.fn(async (): Promise<Delivery> => 'delivered');
    let held = true;
    const deps = { getTeam: async () => team, deliver, held: () => held, now: () => 1_000 };

    await drainOutbox(deps, outbox);
    expect(deliver).not.toHaveBeenCalled();
    expect(readdirSync(outbox).filter((f) => f.endsWith('.json')).sort()).toEqual(['mlx0a001aa.json', 'mlx0a002bb.json', 'mlx0a003cc.json']);

    // A process that boots during the hold (the restart) does not claim them either.
    await drainOutbox({ ...deps }, outbox);
    expect(deliver).not.toHaveBeenCalled();

    held = false;
    await drainOutbox(deps, outbox);
    await drainOutbox(deps, outbox);
    expect(deliver.mock.calls.map((c) => (c as unknown as [{ text: string }])[0].text)).toEqual(['primeira', 'segunda', 'terceira']);
    expect((await readTeamLog()).map((m) => m.id)).toEqual(['mlx0a001aa', 'mlx0a002bb', 'mlx0a003cc']);
  });
});
