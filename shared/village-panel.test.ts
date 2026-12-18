import { describe, expect, it } from 'vitest';
import { judgeTeamMessage, MAX_TEAM_HARD_HOPS, MAX_TEAM_MSGS_PER_HOUR, type TeamMessage } from './team-messages';
import { resendIdOf } from './ronda';
import { blockCause, buildVillagePanel, PANEL_BLOCKED_CAP, type VillagePanelInput } from './village-panel';

const msg = (over: Partial<TeamMessage> = {}): TeamMessage => ({ id: 'm', from: 'a', to: 'b', text: 'TEXT-SECRET', ts: 100, status: 'blocked', hop: 6, reason: 'REASON-SECRET', ...over });
const build = (over: Partial<VillagePanelInput> = {}) => buildVillagePanel({
  agentIds: ['a', 'b'], pause: { paused: false, since: null, by: null }, log: [], asking: new Map(), working: () => false, tasks: [], alerts: [], now: 200, ...over,
});

describe('village panel', () => {
  it('maps every real brake to its cause', () => {
    const cause = (o: { paused: boolean; hop: number; sentLastHour: number }) => {
      const v = judgeTeamMessage(o);
      return v.ok ? null : blockCause(v.reason);
    };
    expect(cause({ paused: true, hop: 1, sentLastHour: 0 })).toBe('paused');
    expect(cause({ paused: false, hop: MAX_TEAM_HARD_HOPS, sentLastHour: 0 })).toBe('hops');
    expect(cause({ paused: false, hop: 1, sentLastHour: MAX_TEAM_MSGS_PER_HOUR })).toBe('budget');
    expect(blockCause(undefined)).toBe('other');
  });

  it('carries no message text or reason', () => {
    expect(JSON.stringify(build({ log: [msg()] }))).not.toMatch(/SECRET/);
  });

  it('caps the list but counts the whole window, known agents only', () => {
    const log = [...Array.from({ length: PANEL_BLOCKED_CAP + 3 }, () => msg()), msg({ from: 'gone' })];
    const p = build({ log });
    expect(p.blocked.total).toBe(PANEL_BLOCKED_CAP + 3);
    expect(p.blocked.items).toHaveLength(PANEL_BLOCKED_CAP);
  });

  it('picks one balloon per house: asking, then blocked, then working', () => {
    expect(build({ log: [msg()], asking: new Map([['a', 50]]) }).houses[0]).toEqual({ agentId: 'a', running: false, balloon: 'asking', since: 50 });
    expect(build({ log: [msg()], working: () => true }).houses.map((h) => h.balloon)).toEqual(['blocked', 'working']);
    expect(build({ log: [msg(), msg({ ts: 150, status: 'delivered' })] }).houses[0].balloon).toBeNull();
  });

  it('carries how many messages an open question holds, only for asking houses', () => {
    const [a, b] = build({ asking: new Map([['a', 50]]), queued: new Map([['a', 7], ['b', 3]]) }).houses;
    expect(a.queued).toBe(7);
    expect(b).not.toHaveProperty('queued');
  });

  it('takes the newest send by time per agent, the later line on a tie', () => {
    expect(build({ log: [msg({ ts: 150, status: 'delivered' }), msg({ ts: 120 })] }).houses[0].balloon).toBeNull();
    expect(build({ log: [msg({ ts: 150, status: 'delivered' }), msg({ ts: 150 })] }).houses[0]).toMatchObject({ balloon: 'blocked', since: 150 });
    expect(build({ log: [msg({ from: 'b', ts: 150 }), msg({ from: 'a', ts: 160, status: 'delivered' })] }).houses.map((h) => h.balloon)).toEqual([null, 'blocked']);
  });

  it('exposes the held id and hides one already resent', () => {
    const p = build({ log: [msg({ id: 'mheld0001' }), msg({ id: 'mdone00001', text: 'team_task_done t1' })] });
    expect(p.blocked.items.map((h) => [h.id, h.resendable])).toEqual([['mheld0001', true], ['mdone00001', false]]);
    const after = build({ log: [msg({ id: 'mheld0001' }), msg({ id: resendIdOf('mheld0001'), status: 'delivered', ts: 150 })] });
    expect(after.blocked.items).toEqual([]);
  });
});
