// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useDeckOff } from './useDeckOff';

describe('useDeckOff', () => {
  it('forces only when turns in flight were on screen', () => {
    const off = vi.fn();
    const { result, rerender } = renderHook(({ n }: { n: number }) => useDeckOff(n, off), { initialProps: { n: 0 } });
    act(() => { result.current.ask(); });
    expect(result.current.confirming).toBe(true);
    act(() => { result.current.confirm(); });
    rerender({ n: 2 });
    act(() => { result.current.confirm(); });
    expect(off.mock.calls).toEqual([[false], [true]]);
  });
});
