// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { VillagePanel } from '../../../../shared/village-panel';
import { loadLastSeen, MIN_AWAY_MS, saveLastSeen } from './since-last-seen';
import { useRonda } from './useRonda';
import type { PanelFeed } from './world-panel';

const panel = {
  clock: { now: 1000 }, houses: [], blocked: { items: [] }, alerts: [],
  pause: { paused: true, by: null, since: 500 }, openTasks: { unownedItems: [] },
} as unknown as VillagePanel;
const feed: PanelFeed = { status: 'live', panel, now: 1000, receivedAt: 1000 };
const nameOf = (id: string) => id;
const title = () => undefined;
const mount = () => renderHook(() => useRonda(feed, nameOf, title, 'u1'));

afterEach(() => { cleanup(); localStorage.clear(); });

describe('useRonda last seen', () => {
  it('does not report a hidden item as resolved', () => {
    saveLastSeen({ at: Date.now() - MIN_AWAY_MS, items: [{ key: 'pause', title: 'Equipe pausada' }], working: [] }, 'u1');
    const { result } = mount();
    act(() => result.current.markDone('pause'));
    expect(result.current.count).toBe(0);
    expect(result.current.summary).toBeNull();
  });

  it('saves on pagehide and keeps the summary until dismissed', () => {
    saveLastSeen({ at: Date.now() - MIN_AWAY_MS, items: [], working: [] }, 'u1');
    const first = mount();
    expect(first.result.current.summary?.added).toBe(1);
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    expect(loadLastSeen('u1')?.items).toHaveLength(1);
    first.unmount();
    const second = mount();
    expect(second.result.current.summary?.added).toBe(1);
    act(() => second.result.current.dismiss());
    expect(second.result.current.summary).toBeNull();
    expect(loadLastSeen('u1')?.baseline).toBeUndefined();
  });
});
