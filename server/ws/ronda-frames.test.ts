import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TeamMessage } from '../../shared/team-messages';
import { resendIdOf } from '../../shared/ronda';

let outbox = '';
function fresh() {
  const dir = mkdtempSync(join(tmpdir(), 'deck-ronda-'));
  outbox = join(dir, 'outbox');
  mkdirSync(outbox, { recursive: true });
  process.env.COCKPIT_TEAM_OUTBOX = outbox;
  process.env.COCKPIT_TEAM_LOG = join(dir, 'log.jsonl');
}
fresh();

const { resendHeldMessage } = await import('./ronda-frames');
const { appendTeamLog } = await import('../team-log');

const NOW = 10_000_000;
const held = (over: Partial<TeamMessage> = {}): TeamMessage => ({ id: 'mheld0001', from: 'lead1', to: 'ativ1', text: 'oi', ts: NOW - 1000, status: 'blocked', hop: 6, reason: 'cadeia longa demais (6 saltos)', ...over });

beforeEach(fresh);

describe('resendHeldMessage', () => {
  it('spools a blocked message once as a fresh chain', async () => {
    await appendTeamLog(held());
    expect(await resendHeldMessage('mheld0001', NOW)).toEqual({ ok: true, id: resendIdOf('mheld0001') });
    const files = readdirSync(outbox);
    expect(files).toEqual([`${resendIdOf('mheld0001')}.json`]);
    expect(JSON.parse(readFileSync(join(outbox, files[0]), 'utf8'))).toMatchObject({ from: 'lead1', to: 'ativ1', text: 'oi', hop: 1 });
    expect(await resendHeldMessage('mheld0001', NOW)).toEqual({ ok: false, reason: 'já reenviada' });
  });

  it('writes once when two tabs release the same message at the same time', async () => {
    await appendTeamLog(held());
    const results = await Promise.all([resendHeldMessage('mheld0001', NOW), resendHeldMessage('mheld0001', NOW)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, reason: 'já reenviada' });
    expect(readdirSync(outbox)).toEqual([`${resendIdOf('mheld0001')}.json`]);
  });

  it('refuses bad ids, delivered, old and task-done entries', async () => {
    await appendTeamLog(held({ id: 'mdelivered1', status: 'delivered' }));
    await appendTeamLog(held({ id: 'moldone001', ts: NOW - 25 * 3_600_000 }));
    await appendTeamLog(held({ id: 'mdone00001', text: 'team_task_done t1' }));
    expect((await resendHeldMessage('../x', NOW)).ok).toBe(false);
    expect((await resendHeldMessage(42, NOW)).ok).toBe(false);
    expect((await resendHeldMessage('mdelivered1', NOW)).ok).toBe(false);
    expect((await resendHeldMessage('moldone001', NOW)).ok).toBe(false);
    expect((await resendHeldMessage('mdone00001', NOW)).ok).toBe(false);
    expect((await resendHeldMessage('mmissing01', NOW)).ok).toBe(false);
    expect(readdirSync(outbox)).toEqual([]);
  });

  it('asks for confirmation before releasing a text with a secret', async () => {
    await appendTeamLog(held({ text: `token ghp_${'a1B2'.repeat(9)}` }));
    expect((await resendHeldMessage('mheld0001', NOW)).ok).toBe(false);
    expect(readdirSync(outbox)).toEqual([]);
    expect((await resendHeldMessage('mheld0001', NOW, true)).ok).toBe(true);
  });
});
