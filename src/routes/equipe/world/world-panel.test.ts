import { describe, expect, it } from 'vitest';
import type { VillagePanel } from '../../../../shared/village-panel';
import { botNamer, houseBalloons, panelModel, type PanelFeed } from './world-panel';

const NOW = Date.UTC(2026, 11, 3, 18, 0);
const base: VillagePanel = { clock: { now: NOW, timeZone: 'America/Sao_Paulo' }, pause: { paused: false, since: null, by: null }, blocked: { total: 0, items: [] }, houses: [{ agentId: 'ada', balloon: 'working', since: null }] };
const live = (patch: Partial<VillagePanel> = {}, later = 0): PanelFeed => ({ status: 'live', panel: { ...base, ...patch }, receivedAt: 1000, now: 1000 + later });
const name = botNamer([{ id: 'ada', name: 'Ada' }]);

describe('panelModel', () => {
  it('runs the clock in the feed time zone while someone works', () => {
    const { model, hold } = panelModel(live({}, 120_000), true, name, null);
    expect(model.clock).toEqual({ tone: 'running', minutes: 15 * 60 + 2, label: '15:02', note: null });
    expect(model.gate).toEqual({ state: 'open' });
    expect(hold).toBeNull();
  });

  it('freezes at the pause start and says since when and by whom', () => {
    const { model } = panelModel(live({ pause: { paused: true, since: NOW - 3_600_000, by: 'admin' } }, 60_000), false, name, null);
    expect(model.clock).toMatchObject({ tone: 'stopped', label: '14:00', note: 'parado: pausa' });
    expect(model.gate).toEqual({ state: 'closed', lines: ['Pausada desde 14:00', 'por um admin'] });
  });

  it('admits an unrecorded pause start and author', () => {
    const { model } = panelModel(live({ pause: { paused: true, since: null, by: null } }), false, name, null);
    expect(model.gate).toEqual({ state: 'closed', lines: ['Pausada (início não registrado)', 'autor não registrado'] });
  });

  it('stays frozen across polls while tasks are open and nobody works', () => {
    const houses: VillagePanel['houses'] = [{ agentId: 'ada', balloon: 'asking', since: NOW }];
    const first = panelModel(live({ houses }), true, name, null);
    const second = panelModel(live({ houses, clock: { ...base.clock, now: NOW + 600_000 } }), true, name, first.hold);
    expect(second.model.clock).toMatchObject({ tone: 'stopped', label: '15:00', note: 'parado: ninguém trabalha' });
    expect(panelModel(live({ houses }), false, name, null).model.clock.tone).toBe('running');
    expect(panelModel(live({ houses }), null, name, null).model.clock.tone).toBe('unknown');
  });

  it.each(['loading', 'offline'] as const)('never looks fine while %s', (status) => {
    const { model } = panelModel({ status }, true, name, null);
    expect(model.clock.tone).toBe('unknown');
    expect(model.gate.state).toBe('unknown');
    expect(model.houses).toEqual([]);
  });

  it('counts only hops held by pause, chain or budget, newest first, with names', () => {
    const hop = { from: 'ada', to: 'village', hop: 1, at: NOW };
    const { model } = panelModel(live({ blocked: { total: 3, items: [{ ...hop, cause: 'hops', at: NOW - 60_000 }, { ...hop, cause: 'other' }, { ...hop, to: 'gone', cause: 'budget' }] } }), true, name, null);
    expect(model.carrier?.count).toBe('2');
    expect(model.carrier?.rows.map((r) => [r.from, r.to, r.cause])).toEqual([['Ada', 'bot removido', 'teto de envios atingido'], ['Ada', 'Vila', 'cadeia de repasses longa demais']]);
    expect(panelModel(live({ blocked: { total: 1, items: [{ ...hop, cause: 'other' }] } }), true, name, null).model.carrier).toBeNull();
    expect(panelModel(live({ blocked: { total: 30, items: [{ ...hop, cause: 'paused' }] } }), true, name, null).model.carrier?.count).toBe('1+');
  });
});

describe('houseBalloons', () => {
  it('keeps one balloon per house, the most urgent first, and one over a homeless bot', () => {
    const npcs = [{ id: 'a', homeV2: 'deck' }, { id: 'b', project: 'deck' }, { id: 'c', project: 'deck' }, { id: 'd' }, { id: 'e', homeV2: 'dfl' }];
    const houses: VillagePanel['houses'] = [
      { agentId: 'a', balloon: 'working', since: null }, { agentId: 'b', balloon: 'asking', since: 1 }, { agentId: 'c', balloon: 'asking', since: 1 },
      { agentId: 'd', balloon: 'blocked', since: 1 }, { agentId: 'e', balloon: null, since: null },
    ];
    expect(houseBalloons(houses, npcs, new Set(['deck', 'dfl'])).map((b) => [b.key, b.kind, b.text])).toEqual([['house:deck', 'asking', 'Te espera x2'], ['bot:d', 'blocked', 'Travado']]);
  });
});
