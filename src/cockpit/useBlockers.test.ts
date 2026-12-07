// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { notifyBlocker } from '../lib/notify';
import { BLOCKER_STALE_MS, useBlockers } from './useBlockers';

vi.mock('../lib/notify', () => ({ notifyBlocker: vi.fn() }));

const item = { id: 'aaaaaaaaaaaa', owner: 'Ada', text: 'x', at: 1 };

beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); vi.mocked(notifyBlocker).mockClear(); });
afterEach(() => { vi.useRealTimers(); });

function mount() {
  const send = vi.fn(() => true);
  return { send, hook: renderHook(() => useBlockers(send, 'box')) };
}

describe('useBlockers', () => {
  it('asks only when allowed', () => {
    const { send, hook } = mount();
    act(() => { hook.result.current.sync(false, true); });
    expect(send).not.toHaveBeenCalled();
    act(() => { hook.result.current.sync(true, true); });
    expect(send).toHaveBeenCalledWith({ t: 'blocker-get' });
  });

  it('flags silence or a lost connection as unavailable', () => {
    const { hook } = mount();
    act(() => { hook.result.current.sync(true, false); });
    act(() => { vi.advanceTimersByTime(BLOCKER_STALE_MS); });
    expect(hook.result.current.api.unavailable).toBe(true);
    act(() => { hook.result.current.onMsg({ t: 'blockers', items: [] }); });
    expect(hook.result.current.api.unavailable).toBe(false);
  });

  it('keeps the last list on a read failure', () => {
    const { hook } = mount();
    act(() => { hook.result.current.onMsg({ t: 'blockers', items: [item] }); });
    act(() => { hook.result.current.onMsg({ t: 'blockers', items: [], failed: true }); });
    expect(hook.result.current.api.items).toEqual([item]);
    expect(hook.result.current.api.unavailable).toBe(true);
  });

  it('notifies each item once, across reloads', () => {
    const first = mount();
    act(() => { first.hook.result.current.onMsg({ t: 'blockers', items: [item] }); });
    act(() => { first.hook.result.current.onMsg({ t: 'blockers', items: [item] }); });
    const second = mount();
    act(() => { second.hook.result.current.onMsg({ t: 'blockers', items: [item] }); });
    expect(notifyBlocker).toHaveBeenCalledTimes(1);
  });

  it('hides quietly when the box refuses the account', () => {
    const { hook } = mount();
    act(() => { hook.result.current.sync(true, true); });
    let claimed = false;
    act(() => { claimed = hook.result.current.onMsg({ t: 'error', message: 'sem permissão', denied: 'blocker-get' }); });
    expect(claimed).toBe(true);
    expect(hook.result.current.api.visible).toBe(false);
  });
});
