import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebSocket } from 'ws';
import type { VillagePanel } from '../../shared/village-panel';
import { _resetVillagePanelCache, sendVillagePanel } from './village-panel-frames';

const reads = vi.hoisted(() => ({ log: 0, tasks: 0 }));
vi.mock('../team', () => ({ getTeam: async () => [{ id: 'a', sessionId: 's1' }] }));
vi.mock('../team-log', () => ({ readTeamPause: () => ({ paused: false, since: null, by: null }), readTeamLog: async () => { throw new Error('full log reread'); } }));
vi.mock('../team-pending', () => ({ readPendingQuestions: () => [] }));
vi.mock('../team-state-cache', () => ({
  readTeamLogCached: async () => { reads.log++; return [{ id: 'm1', from: 'a', to: 'b', text: 't', ts: Date.now(), status: 'blocked', hop: 6 }]; },
  readTasksCached: async () => { reads.tasks++; return []; },
}));
vi.mock('../village/alert-store', () => ({ readAlertMemory: async () => ({ open: [] }) }));
vi.mock('./runs', () => ({ botLiveCount: () => 0, botLiveKey: () => undefined, queuedBehindQuestions: () => new Map([['aaaa', 7]]) }));

const socket = () => {
  const panels: VillagePanel[] = [];
  const ws = { OPEN: 1, readyState: 1, send: (raw: string) => { panels.push(JSON.parse(raw).panel); } } as unknown as WebSocket;
  return { ws, panels };
};

describe('village-panel frame', () => {
  beforeEach(() => { _resetVillagePanelCache(); reads.log = 0; reads.tasks = 0; });

  it('answers concurrent and repeated pulls from one read of the cached log and board', async () => {
    const tabs = [socket(), socket(), socket()];
    await Promise.all(tabs.map((t) => sendVillagePanel(t.ws)));
    await sendVillagePanel(tabs[1].ws);
    expect(reads).toEqual({ log: 1, tasks: 1 });
    expect(tabs.map((t) => t.panels.length)).toEqual([1, 2, 1]);
    expect(tabs[0].panels[0].houses[0]).toMatchObject({ agentId: 'a', balloon: 'blocked' });
  });

  it('recomputes after an admin action asks for a fresh answer', async () => {
    const tab = socket();
    await sendVillagePanel(tab.ws);
    await sendVillagePanel(tab.ws, true);
    expect(reads.log).toBe(2);
    expect(tab.panels).toHaveLength(2);
  });
});
