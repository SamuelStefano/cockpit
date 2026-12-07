import { describe, expect, it } from 'vitest';
import { distanceGain, engineMix, footstepTick, HEAR_FAR_PX, HEAR_NEAR_PX, loadMuted, saveMuted } from './sound-logic';
import { avatarStep } from './world-speed';

const stepsIn = (ms: number, running: boolean): number => {
  let acc = 0;
  let n = 0;
  for (let t = 0; t < ms; t += 16) { const r = footstepTick(acc, avatarStep(16, running), running); acc = r.acc; if (r.step) n++; }
  return n;
};

describe('footstepTick', () => {
  it('steps faster when running', () => {
    expect(stepsIn(3000, false)).toBeGreaterThanOrEqual(9);
    expect(stepsIn(3000, true)).toBeGreaterThan(stepsIn(3000, false));
  });
  it('is silent while still and primes the next step', () => {
    const r = footstepTick(30, 0, false);
    expect(r.step).toBe(false);
    expect(r.acc).toBeGreaterThan(0);
  });
});

describe('distance gain', () => {
  it('is full up close, zero far away and falls in between', () => {
    expect(distanceGain(0)).toBe(1);
    expect(distanceGain(HEAR_FAR_PX)).toBe(0);
    const mid = distanceGain((HEAR_NEAR_PX + HEAR_FAR_PX) / 2);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(distanceGain(Number.NaN)).toBe(0);
  });
  it('follows the loudest car and pans toward it', () => {
    const mix = engineMix({ x: 0, y: 0 }, [{ x: 300, y: 0, moving: true }, { x: -100, y: 0, moving: true }]);
    expect(mix.gain).toBeCloseTo(distanceGain(100));
    expect(mix.pan).toBeLessThan(0);
    expect(engineMix({ x: 0, y: 0 }, [])).toEqual({ gain: 0, pan: 0 });
    expect(engineMix({ x: 0, y: 0 }, [{ x: 0, y: 0, moving: false }]).gain).toBeLessThan(1);
  });
});

describe('mute storage', () => {
  it('round-trips and defaults to sound on', () => {
    const data = new Map<string, string>();
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    expect(loadMuted(store)).toBe(false);
    saveMuted(true, store);
    expect(loadMuted(store)).toBe(true);
    saveMuted(false, store);
    expect(loadMuted(store)).toBe(false);
  });
  it('survives a blocked storage', () => {
    const store = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    expect(loadMuted(store)).toBe(false);
    expect(() => saveMuted(true, store)).not.toThrow();
  });
});
