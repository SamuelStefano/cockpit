// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { SOUND_MUTE_STORAGE_KEY } from './sound-logic';
import { useWorldMute } from './useWorldMute';

const press = (target: EventTarget) => act(() => { target.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true })); });

afterEach(() => { localStorage.clear(); document.body.innerHTML = ''; });

describe('useWorldMute', () => {
  it('toggles on M, persists and ignores typing', () => {
    const { result, unmount } = renderHook(() => useWorldMute(true));
    press(document.body);
    expect(result.current.muted).toBe(true);
    expect(localStorage.getItem(SOUND_MUTE_STORAGE_KEY)).toBe('1');
    const input = document.body.appendChild(document.createElement('input'));
    press(input);
    expect(result.current.muted).toBe(true);
    unmount();
  });
});
