// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const session = { stop: vi.fn(), reset: vi.fn() };
const scribe = vi.hoisted(() => ({ paused: false, start: vi.fn() }));
let handlers: { onHeard: (h: { text: string; isFinal: boolean; confidence: number }) => void; onUnavailable: () => void } | null = null;
vi.mock('./call/scribe-capture', () => ({
  scribeSupported: () => true,
  scribePaused: () => scribe.paused,
  primeScribeAudio: vi.fn(),
  startScribe: (h: typeof handlers) => { scribe.start(); handlers = h; return session; },
}));

import { useSpeechInput } from './useSpeechInput';

describe('useSpeechInput with Scribe', () => {
  it('writes Scribe transcripts after the existing text and stops the session', () => {
    const setValue = vi.fn();
    const { result } = renderHook(() => useSpeechInput('oi', setValue));
    expect(result.current.supported).toBe(true);
    act(() => result.current.start());
    expect(result.current.listening).toBe(true);
    act(() => handlers!.onHeard({ text: 'tudo bem', isFinal: false, confidence: 0 }));
    expect(setValue).toHaveBeenLastCalledWith(expect.stringContaining('Tudo bem'));
    act(() => result.current.stop());
    expect(session.stop).toHaveBeenCalled();
    expect(result.current.listening).toBe(false);
  });
});

const recs: FakeRecognition[] = [];
class FakeRecognition {
  onresult: ((e: unknown) => void) | null = null;
  constructor() { recs.push(this); }
  start() {}
  stop() {}
}

beforeEach(() => {
  recs.length = 0;
  scribe.paused = false;
  scribe.start.mockClear();
  vi.stubGlobal('SpeechRecognition', FakeRecognition);
});
afterEach(() => vi.unstubAllGlobals());

describe('useSpeechInput when Scribe is unavailable', () => {
  it('switches to the browser engine and keeps what Scribe already heard', () => {
    const setValue = vi.fn();
    const { result } = renderHook(() => useSpeechInput('', setValue));
    act(() => result.current.start());
    act(() => { handlers!.onHeard({ text: 'primeira parte', isFinal: false, confidence: 0 }); handlers!.onUnavailable(); });
    expect(result.current.listening).toBe(true);
    act(() => recs[0].onresult?.({ resultIndex: 0, results: [{ 0: { transcript: 'segunda parte' }, isFinal: true }] }));
    expect(setValue.mock.lastCall![0]).toMatch(/primeira parte.*segunda parte/i);
  });

  it('starts the browser engine right in the tap while Scribe is paused', () => {
    scribe.paused = true;
    const { result } = renderHook(() => useSpeechInput('', vi.fn()));
    act(() => result.current.start());
    expect(scribe.start).not.toHaveBeenCalled();
    expect(recs).toHaveLength(1);
  });

  it('shows an error on desktop when no engine is left', () => {
    vi.stubGlobal('SpeechRecognition', undefined);
    const { result } = renderHook(() => useSpeechInput('', vi.fn()));
    act(() => result.current.start());
    act(() => handlers!.onUnavailable());
    expect(result.current.listening).toBe(false);
    expect(result.current.error).toBeTruthy();
  });
});
