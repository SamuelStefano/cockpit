// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const requestSttToken = vi.fn(async (): Promise<string | null> => 'token');
vi.mock('../../../cockpit/tts-bus', () => ({ requestSttToken: () => requestSttToken() }));

class FakeSocket {
  static OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 1;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() { FakeSocket.all.push(this); }
  send() {}
  close() {}
  emit(message_type: string, text?: string) { this.onmessage?.({ data: JSON.stringify({ message_type, text }) }); }
}

const node = () => ({ connect: vi.fn(), disconnect: vi.fn(), onaudioprocess: null });
class FakeAudioContext {
  sampleRate = 16000;
  destination = {};
  resume = async () => {};
  createMediaStreamSource = node;
  createScriptProcessor = node;
}

const stopTrack = vi.fn();
const flush = () => vi.advanceTimersByTimeAsync(0);
const last = () => FakeSocket.all[FakeSocket.all.length - 1];

async function open() {
  const { startScribe, scribePaused } = await import('./scribe-capture');
  const handlers = { onHeard: vi.fn(), onFatal: vi.fn(), onUnavailable: vi.fn() };
  startScribe(handlers);
  await flush();
  return { ...handlers, scribePaused };
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  FakeSocket.all = [];
  stopTrack.mockClear();
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('AudioContext', FakeAudioContext);
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop: stopTrack }] }) },
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('startScribe', () => {
  it('hands over once when the quota is exhausted, releases the mic and pauses Scribe', async () => {
    const h = await open();
    last().emit('session_started');
    last().emit('quota_exceeded');
    last().onclose?.();
    await flush();
    expect(h.onUnavailable).toHaveBeenCalledTimes(1);
    expect(h.onFatal).not.toHaveBeenCalled();
    expect(stopTrack).toHaveBeenCalled();
    expect(FakeSocket.all).toHaveLength(1);
    expect(h.scribePaused()).toBe(true);
    vi.advanceTimersByTime(10 * 60_000);
    expect(h.scribePaused()).toBe(false);
  });

  it('does not reconnect forever when each session starts and closes at once', async () => {
    const h = await open();
    for (let i = 0; i < 4; i++) { last().emit('session_started'); last().onclose?.(); await flush(); }
    expect(FakeSocket.all).toHaveLength(4);
    expect(h.onUnavailable).toHaveBeenCalledTimes(1);
  });

  it('keeps reconnecting after sessions that lasted', async () => {
    const h = await open();
    for (let i = 0; i < 6; i++) {
      last().emit('session_started');
      await vi.advanceTimersByTimeAsync(10_000);
      last().onclose?.();
      await flush();
    }
    expect(FakeSocket.all).toHaveLength(7);
    expect(h.onUnavailable).not.toHaveBeenCalled();
  });
});
