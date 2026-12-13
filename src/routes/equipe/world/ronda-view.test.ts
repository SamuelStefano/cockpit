import { describe, expect, it } from 'vitest';
import type { VillagePanel } from '../../../../shared/village-panel';
import { ageText, meetingFromItem, rondaView } from './ronda-view';

const NOW = 100 * 3_600_000;
const panel: VillagePanel = {
  clock: { now: NOW, timeZone: 'America/Sao_Paulo' },
  pause: { paused: true, since: NOW - 5 * 60_000, by: 'admin' },
  blocked: { total: 1, items: [{ id: 'mheld0001', from: 'a', to: 'b', hop: 6, cause: 'hops', at: NOW - 2 * 3_600_000, resendable: true }] },
  houses: [{ agentId: 'a', running: false, balloon: 'asking', since: NOW - 30 * 60_000 }],
  openTasks: { total: 1, unowned: 1, unownedItems: [{ id: 't1', since: NOW - 50 * 3_600_000 }] },
  alerts: [],
};
const name = (id: string) => id.toUpperCase();

describe('rondaView', () => {
  it('keeps loading and offline apart from an empty list', () => {
    expect(rondaView({ status: 'loading' }, name, () => undefined)).toEqual({ status: 'loading' });
    expect(rondaView({ status: 'offline' }, name, () => undefined)).toEqual({ status: 'offline' });
    const empty = { ...panel, pause: { paused: false, since: null, by: null }, blocked: { total: 0, items: [] }, houses: [], openTasks: { total: 0, unowned: 0, unownedItems: [] } };
    expect(rondaView({ status: 'live', panel: empty, receivedAt: NOW, now: NOW }, name, () => undefined)).toEqual({ status: 'live', rows: [] });
  });

  it('rows questions first, then oldest first, with one action each', () => {
    const v = rondaView({ status: 'live', panel, receivedAt: NOW, now: NOW }, name, (id) => (id === 't1' ? 'Fazer X' : undefined));
    if (v.status !== 'live') throw new Error('not live');
    expect(v.rows.map((r) => [r.title, r.action, r.age])).toEqual([
      ['A fez uma pergunta', 'answer', 'há 30 min'],
      ['Fazer X', 'assign', 'há 2 d'],
      ['Recado de A para B', 'resend', 'há 2 h'],
      ['Equipe pausada', 'resume', 'há 5 min'],
    ]);
  });

  it('formats ages', () => {
    expect(ageText(10_000)).toBe('agora');
  });
});

describe('meetingFromItem', () => {
  it('maps items to participants and question', () => {
    expect(meetingFromItem({ kind: 'question', key: 'q:a', agentId: 'a', since: 1 }, 'T')).toEqual({ participants: ['a'], question: 'T' });
    expect(meetingFromItem({ kind: 'hop', key: 'h:1', msgId: '1', from: 'a', to: 'b', cause: 'paused' as never, resendable: true, since: 1 }, 'T').participants).toEqual(['a', 'b']);
    expect(meetingFromItem({ kind: 'hop', key: 'h:1', msgId: '1', from: 'a', to: 'a', cause: 'paused' as never, resendable: true, since: 1 }, 'T').participants).toEqual(['a']);
    expect(meetingFromItem({ kind: 'pause', key: 'pause', by: null, since: 1 }, 'T').participants).toEqual([]);
  });
});
