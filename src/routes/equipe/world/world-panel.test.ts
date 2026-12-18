import { describe, expect, it } from 'vitest';
import type { VillagePanel } from '../../../../shared/village-panel';
import { botNamer, houseBalloons, panelModel, type PanelFeed } from './world-panel';

const NOW = Date.UTC(2026, 11, 3, 18, 0);
const base: VillagePanel = { clock: { now: NOW, timeZone: 'America/Sao_Paulo' }, pause: { paused: false, since: null, by: null }, blocked: { total: 0, items: [] }, houses: [{ agentId: 'ada', running: true, balloon: 'working', since: null }], openTasks: { total: 1, unowned: 0, unownedItems: [] }, alerts: [] };
const live = (patch: Partial<VillagePanel> = {}, later = 0): PanelFeed => ({ status: 'live', panel: { ...base, ...patch }, receivedAt: 1000, now: 1000 + later });
const name = botNamer([{ id: 'ada', name: 'Ada' }]);

describe('panelModel', () => {
  it('runs the clock in the feed time zone while someone works', () => {
    const { model, hold } = panelModel(live({}, 120_000), name, null);
    expect(model.clock).toEqual({ tone: 'running', minutes: 15 * 60 + 2, label: '15:02', note: null });
    expect(model.gate).toEqual({ state: 'open' });
    expect(hold).toBeNull();
  });

  it('freezes at the pause start and says since when and by whom', () => {
    const { model } = panelModel(live({ pause: { paused: true, since: NOW - 3_600_000, by: 'admin' } }, 60_000), name, null);
    expect(model.clock).toMatchObject({ tone: 'stopped', label: '14:00', note: 'parado: pausa' });
    expect(model.gate).toEqual({ state: 'closed', lines: ['Pausada desde 14:00', 'por um admin'] });
  });

  it('admits an unrecorded pause start and author', () => {
    const { model } = panelModel(live({ pause: { paused: true, since: null, by: null } }), name, null);
    expect(model.gate).toEqual({ state: 'closed', lines: ['Pausada (início não registrado)', 'autor não registrado'] });
  });

  const stopped: VillagePanel['alerts'] = [{ kind: 'clock-stopped', owner: 'ada', since: NOW }];
  const idle: VillagePanel['houses'] = [{ agentId: 'ada', running: false, balloon: 'asking', since: NOW }];

  it('stays frozen at the alert while tasks are open and nobody runs', () => {
    const first = panelModel(live({ houses: idle, alerts: stopped }), name, null);
    const second = panelModel(live({ houses: idle, alerts: stopped, clock: { ...base.clock, now: NOW + 600_000 } }), name, first.hold);
    expect(second.model.clock).toMatchObject({ tone: 'stopped', label: '15:00', note: 'parado: ninguém trabalha' });
    expect(second.hold).toBeNull();
  });

  it('keeps running until the server raises the alert', () => {
    expect(panelModel(live({ houses: idle }), name, null).model.clock.tone).toBe('running');
  });

  it('drops a leftover alert once someone runs, tasks close or only another alert is open', () => {
    const busy: VillagePanel['houses'] = [{ agentId: 'ada', running: true, balloon: 'asking', since: NOW }];
    expect(panelModel(live({ houses: busy, alerts: stopped }), name, null).model.clock.tone).toBe('running');
    expect(panelModel(live({ houses: idle, alerts: stopped, openTasks: { total: 0, unowned: 0, unownedItems: [] } }), name, null).model.clock.tone).toBe('running');
    expect(panelModel(live({ houses: idle, alerts: [{ kind: 'hop-held', owner: 'iris', since: NOW }] }), name, null).model.clock.tone).toBe('running');
  });

  it.each(['loading', 'offline'] as const)('never looks fine while %s', (status) => {
    const { model } = panelModel({ status }, name, null);
    expect(model.clock.tone).toBe('unknown');
    expect(model.gate.state).toBe('unknown');
    expect(model.houses).toEqual([]);
  });

  it('counts only hops held by pause, chain or budget, newest first, with names', () => {
    const hop = { id: 'mhop00001', from: 'ada', to: 'village', hop: 1, at: NOW, resendable: true };
    const { model } = panelModel(live({ blocked: { total: 3, items: [{ ...hop, cause: 'hops', at: NOW - 60_000 }, { ...hop, cause: 'other' }, { ...hop, to: 'gone', cause: 'budget' }] } }), name, null);
    expect(model.carrier?.count).toBe('2');
    expect(model.carrier?.rows.map((r) => [r.from, r.to, r.cause])).toEqual([['Ada', 'bot removido', 'teto de envios atingido'], ['Ada', 'Vila', 'cadeia longa demais (possível loop)']]);
    expect(panelModel(live({ blocked: { total: 1, items: [{ ...hop, cause: 'other' }] } }), name, null).model.carrier).toBeNull();
    expect(panelModel(live({ blocked: { total: 30, items: [{ ...hop, cause: 'paused' }] } }), name, null).model.carrier?.count).toBe('1+');
  });
});

describe('houseBalloons', () => {
  it('keeps one balloon per house, the most urgent first, and one over a homeless bot', () => {
    const npcs = [{ id: 'a', homeV2: 'deck' }, { id: 'b', project: 'deck' }, { id: 'c', project: 'deck' }, { id: 'd' }, { id: 'e', homeV2: 'dfl' }];
    const houses: VillagePanel['houses'] = [
      { agentId: 'a', running: false, balloon: 'working', since: null }, { agentId: 'b', running: false, balloon: 'asking', since: 1 }, { agentId: 'c', running: false, balloon: 'asking', since: 1 },
      { agentId: 'd', running: false, balloon: 'blocked', since: 1 }, { agentId: 'e', running: false, balloon: null, since: null },
    ];
    expect(houseBalloons(houses, npcs, new Set(['deck', 'dfl'])).map((b) => [b.key, b.kind, b.text])).toEqual([['house:deck', 'asking', 'Te espera x2'], ['bot:d', 'blocked', 'Travado']]);
  });
});
