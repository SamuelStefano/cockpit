// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VillagePanel } from '../../../../shared/village-panel';
import { useVillagePanelFeed } from './useVillagePanelFeed';

const panel = (): VillagePanel => ({ clock: { now: 0, timeZone: 'America/Sao_Paulo' }, pause: { paused: false, since: null, by: null }, blocked: { total: 0, items: [] }, houses: [], openTasks: { total: 0, unowned: 0, unownedItems: [] }, alerts: [] });

describe('useVillagePanelFeed', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('polls every 10 s only while connected', () => {
    const get = vi.fn();
    const h = renderHook(({ on }) => useVillagePanelFeed(on, null, get), { initialProps: { on: false } });
    expect(h.result.current.status).toBe('offline');
    expect(get).not.toHaveBeenCalled();
    h.rerender({ on: true });
    expect(get).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(20_000); });
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('never trusts a snapshot left from before the mount and expires a silent feed', () => {
    const get = vi.fn();
    const old = panel();
    const h = renderHook(({ p }) => useVillagePanelFeed(true, p, get), { initialProps: { p: old as VillagePanel | null } });
    expect(h.result.current.status).toBe('loading');
    h.rerender({ p: panel() });
    expect(h.result.current.status).toBe('live');
    act(() => { vi.advanceTimersByTime(31_000); });
    expect(h.result.current.status).toBe('offline');
  });

  it('gives up on a first answer that never comes', () => {
    const get = vi.fn();
    const h = renderHook(() => useVillagePanelFeed(true, null, get));
    act(() => { vi.advanceTimersByTime(31_000); });
    expect(h.result.current.status).toBe('offline');
  });
});
