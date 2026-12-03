// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createVillageAudio, playAgentCue, setVillageMuted } from './village-audio';

function fakeContext() {
  const param = () => ({ value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() });
  const stops = vi.fn();
  const oscillators = vi.fn();
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: stops, gain: param(), frequency: param(), pan: param() });
  const ctx = {
    state: 'running', currentTime: 1, sampleRate: 8, destination: {},
    createGain: node, createBiquadFilter: node, createStereoPanner: node, createBufferSource: node,
    createOscillator: () => { oscillators(); return node(); },
    createBuffer: () => ({ getChannelData: () => new Float32Array(16) }),
    resume: vi.fn(() => Promise.resolve()), suspend: vi.fn(() => Promise.resolve()), close: vi.fn(() => Promise.resolve()),
  };
  return { ctx, stops, oscillators, make: vi.fn(() => ctx as unknown as AudioContext) };
}

afterEach(() => { localStorage.clear(); vi.useRealTimers(); });

describe('village audio', () => {
  it('waits for a gesture, plays cues unless muted and releases everything', () => {
    vi.useFakeTimers();
    const f = fakeContext();
    const audio = createVillageAudio(f.make);
    playAgentCue('replied');
    expect(f.make).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('pointerdown'));
    expect(f.make).toHaveBeenCalledTimes(1);
    const base = f.oscillators.mock.calls.length;
    playAgentCue('replied');
    expect(f.oscillators.mock.calls.length).toBe(base + 2);
    setVillageMuted(true);
    playAgentCue('spoke');
    expect(f.oscillators.mock.calls.length).toBe(base + 2);
    audio.fishing('bite');
    expect(f.oscillators.mock.calls.length).toBe(base + 2);
    setVillageMuted(false);
    audio.fishing('bite');
    expect(f.oscillators.mock.calls.length).toBe(base + 5);
    audio.destroy();
    expect(f.ctx.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    window.dispatchEvent(new Event('pointerdown'));
    expect(f.make).toHaveBeenCalledTimes(1);
  });
});
