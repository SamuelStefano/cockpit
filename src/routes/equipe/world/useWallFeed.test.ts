// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useWallFeed } from './useWallFeed';

describe('useWallFeed', () => {
  afterEach(() => vi.useRealTimers());

  it('fetches at once, then every 4 s, only while active', () => {
    vi.useFakeTimers();
    const get = vi.fn();
    const h = renderHook(({ on }) => useWallFeed(on, get), { initialProps: { on: false } });
    vi.advanceTimersByTime(9000);
    expect(get).not.toHaveBeenCalled();
    h.rerender({ on: true });
    expect(get).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(8000);
    expect(get).toHaveBeenCalledTimes(3);
    expect(h.result.current).toBe(true);
    h.rerender({ on: false });
    expect(h.result.current).toBe(false);
    vi.advanceTimersByTime(8000);
    expect(get).toHaveBeenCalledTimes(3);
  });
});
