// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useIncidents } from './useIncidents';

describe('useIncidents', () => {
  it('asks for the summary and keeps the reply', () => {
    const send = vi.fn(() => true);
    const { result } = renderHook(() => useIncidents(send));
    act(() => result.current.onIncidentsGet());
    expect(send).toHaveBeenCalledWith({ t: 'incidents-get' });
    const summary = { since: null, groups: [] };
    act(() => { expect(result.current.onMsg({ t: 'incidents', summary })).toBe(true); });
    expect(result.current.incidents).toEqual(summary);
    expect(result.current.onMsg({ t: 'crons', items: [] })).toBe(false);
  });
});
