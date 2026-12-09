import { describe, expect, it } from 'vitest';
import { CLOCK_STOPPED_AFTER_MS, EMPTY_ALERT_MEMORY, judgeAlerts } from './village-alerts';
import { buildVillagePanel, type VillagePanelInput } from './village-panel';

const panel = (now: number, over: Partial<VillagePanelInput> = {}) => buildVillagePanel({
  agentIds: ['a'], pause: { paused: false, since: null, by: null }, log: [], asking: new Map(), working: () => false,
  tasks: [{ id: 't0', createdAt: 0, column: 'today' }], alerts: [], now, ...over,
});

describe('village alerts', () => {
  it('opens a stopped clock only after the grace, and only once', () => {
    const first = judgeAlerts(panel(0), EMPTY_ALERT_MEMORY);
    expect(first.opened).toEqual([]);
    const late = judgeAlerts(panel(CLOCK_STOPPED_AFTER_MS), first.memory);
    expect(late.opened).toEqual([{ kind: 'clock-stopped', owner: 'ada', since: CLOCK_STOPPED_AFTER_MS }]);
    expect(judgeAlerts(panel(CLOCK_STOPPED_AFTER_MS * 2), late.memory).opened).toEqual([]);
  });

  it('closes when the state ends and reopens on the next one', () => {
    const paused = { pause: { paused: true, since: 1, by: null } };
    const on = judgeAlerts(panel(1, paused), EMPTY_ALERT_MEMORY);
    expect(on.opened.map((a) => a.kind)).toEqual(['paused']);
    const off = judgeAlerts(panel(2, { tasks: [] }), on.memory);
    expect(off.memory.open).toEqual([]);
    expect(judgeAlerts(panel(3, paused), off.memory).opened).toHaveLength(1);
  });

  it('keeps the clock going while an asking house is still running', () => {
    const p = panel(0, { asking: new Map([['a', 0]]), working: () => true });
    expect(p.houses[0]).toMatchObject({ running: true, balloon: 'asking' });
    expect(judgeAlerts(p, EMPTY_ALERT_MEMORY).memory.idleSince).toBeNull();
  });

  it('counts open tasks without backlog and done, unowned included', () => {
    const p = panel(0, { tasks: [{ id: 't1', createdAt: 5, column: 'today' }, { id: 't2', createdAt: 1, column: 'week', ownerBotId: 'a' }, { id: 't3', createdAt: 1, column: 'backlog' }, { id: 't4', createdAt: 1, column: 'done' }] });
    expect(p.openTasks).toEqual({ total: 2, unowned: 1, unownedItems: [{ id: 't1', since: 5 }] });
  });
});
