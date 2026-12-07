// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useVillageRound } from './useVillageRound';
import type { ClientMsg } from '../../shared/protocol';

const mount = () => {
  const sent: ClientMsg[] = [];
  const send = vi.fn((m: ClientMsg) => { sent.push(m); return true; });
  return { ...renderHook(() => useVillageRound(send)), sent };
};

describe('useVillageRound', () => {
  it('sends the three frames', () => {
    const { result, sent } = mount();
    act(() => { result.current.api.villageRound.onGet(); result.current.api.villageRound.onDry(); result.current.api.villageRound.onConfig({ enabled: true, dailyCap: 3 }); });
    expect(sent).toEqual([{ t: 'village-get' }, { t: 'village-dry' }, { t: 'village-config', enabled: true, dailyCap: 3 }]);
  });

  it('stores view and plan, ignores other frames', () => {
    const { result } = mount();
    act(() => {
      expect(result.current.onMsg({ t: 'village', village: { enabled: false, dailyCap: 6, paused: false, claimed: [], events: [] } })).toBe(true);
      expect(result.current.onMsg({ t: 'village-plan', plan: { claims: [{ botId: 'a', taskId: 't' }], releases: [] } })).toBe(true);
      expect(result.current.onMsg({ t: 'pong' } as never)).toBe(false);
    });
    expect(result.current.api.villageRound.view?.dailyCap).toBe(6);
    expect(result.current.api.villageRound.plan?.claims).toHaveLength(1);
  });

  it('dry clears the stale plan', () => {
    const { result } = mount();
    act(() => { result.current.onMsg({ t: 'village-plan', plan: { claims: [], releases: [] } }); });
    act(() => { result.current.api.villageRound.onDry(); });
    expect(result.current.api.villageRound.plan).toBe(null);
  });
});
