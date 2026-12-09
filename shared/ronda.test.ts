import { describe, expect, it } from 'vitest';
import type { PlannerTask } from './planner';
import { TEAM_MSG_ID_RE } from './team-messages';
import { assignOwner, buildRonda, resendIdOf } from './ronda';
import type { VillagePanel } from './village-panel';

const NOW = 1_000_000;
const panel = (over: Partial<VillagePanel> = {}): VillagePanel => ({
  clock: { now: NOW, timeZone: 'America/Sao_Paulo' },
  pause: { paused: false, since: null, by: null },
  blocked: { total: 0, items: [] },
  houses: [],
  openTasks: { total: 0, unowned: 0, unownedItems: [] },
  alerts: [],
  ...over,
});
const hop = { id: 'mhop00001', from: 'a', to: 'b', hop: 6, cause: 'hops' as const, at: NOW - 300, resendable: true };

describe('buildRonda', () => {
  it('is empty when nothing is stuck', () => {
    expect(buildRonda(panel({ houses: [{ agentId: 'a', running: true, balloon: 'working', since: null }] }))).toEqual([]);
  });

  it('orders every source by how long it has been stuck', () => {
    const items = buildRonda(panel({
      pause: { paused: true, since: NOW - 100, by: 'admin' },
      blocked: { total: 1, items: [hop] },
      houses: [{ agentId: 'q', running: false, balloon: 'asking', since: NOW - 500 }, { agentId: 'c', running: false, balloon: 'blocked', since: NOW - 50 }],
      openTasks: { total: 1, unowned: 1, unownedItems: [{ id: 'task1', since: NOW - 900 }] },
      alerts: [{ kind: 'clock-stopped', owner: 'ada', since: NOW - 200 }],
    }));
    expect(items.map((i) => i.kind)).toEqual(['task', 'question', 'hop', 'alert', 'pause', 'house-blocked']);
  });

  it('does not repeat a blocked house, pause or hop alert already listed', () => {
    const items = buildRonda(panel({
      pause: { paused: true, since: null, by: null },
      blocked: { total: 1, items: [hop] },
      houses: [{ agentId: 'a', running: false, balloon: 'blocked', since: NOW - 10 }],
      alerts: [{ kind: 'paused', owner: 'iris', since: 1 }, { kind: 'hop-held', owner: 'iris', since: 1 }],
    }));
    expect(items.map((i) => i.kind)).toEqual(['hop', 'pause']);
  });
});

describe('resendIdOf', () => {
  it('stays a valid message id', () => {
    expect(resendIdOf(`m${'a'.repeat(32)}`)).toMatch(TEAM_MSG_ID_RE);
    expect(resendIdOf('mabcdef')).toMatch(TEAM_MSG_ID_RE);
  });
  it('does not collide on ids sharing a long prefix', () => {
    const base = `m${'a'.repeat(31)}`;
    expect(resendIdOf(`${base}1`)).not.toBe(resendIdOf(`${base}2`));
    expect(resendIdOf('mabcdef')).toBe(resendIdOf('mabcdef'));
  });
});

describe('assignOwner', () => {
  const task = (over: Partial<PlannerTask> = {}): PlannerTask => ({ id: 't1', title: 'x', description: '', links: [], difficulty: 'easy', column: 'today', order: 0, createdAt: 1, updatedAt: 1, ...over } as PlannerTask);
  it('sets the owner of an open unowned task', () => {
    const r = assignOwner([task()], 't1', 'bot1', ['bot1'], 5);
    expect(r.ok && r.tasks[0]).toMatchObject({ ownerBotId: 'bot1', updatedAt: 5 });
  });
  it('refuses unknown bot, missing, closed and owned tasks', () => {
    expect(assignOwner([task()], 't1', 'evil', ['bot1'], 5).ok).toBe(false);
    expect(assignOwner([task()], 'nope', 'bot1', ['bot1'], 5).ok).toBe(false);
    expect(assignOwner([task({ column: 'done' })], 't1', 'bot1', ['bot1'], 5).ok).toBe(false);
    expect(assignOwner([task({ ownerSector: 'tech' as PlannerTask['ownerSector'] })], 't1', 'bot1', ['bot1'], 5).ok).toBe(false);
  });
});
