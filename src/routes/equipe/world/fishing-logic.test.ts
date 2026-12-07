import { describe, expect, it } from 'vitest';
import { FAST_TIMING, FISH, Fishing, TIMING, fishingTiming, pickFish } from './fishing-logic';

function rig(roll = 0) {
  const clock = { t: 0 };
  return { clock, f: new Fishing(() => roll, () => clock.t) };
}

function toBite(r: ReturnType<typeof rig>) {
  r.f.press();
  r.clock.t += TIMING.castMs;
  r.f.tick();
  r.clock.t += TIMING.waitMinMs;
  return r.f.tick();
}

describe('fishing state machine', () => {
  it('casts, waits, bites and catches inside the window', () => {
    const r = rig();
    expect(toBite(r)).toEqual({ type: 'bite' });
    r.clock.t += TIMING.biteMs - 1;
    expect(r.f.press()).toEqual({ type: 'catch', fish: FISH[0] });
    expect(r.f.active).toBe(false);
  });

  it('misses when late, even if the press arrives before the tick', () => {
    const r = rig();
    toBite(r);
    r.clock.t += TIMING.biteMs;
    expect(r.f.press()).toEqual({ type: 'miss', reason: 'late' });
    expect(r.f.active).toBe(false);
  });

  it('ignores presses while casting, misses when early and cancels', () => {
    const r = rig();
    r.f.press();
    expect(r.f.press()).toBeNull();
    r.clock.t += TIMING.castMs;
    r.f.tick();
    expect(r.f.press()).toEqual({ type: 'miss', reason: 'early' });
    r.f.press();
    r.f.cancel();
    r.clock.t += 60_000;
    expect(r.f.tick()).toBeNull();
  });

  it('picks by weight and only speeds up in demo mode', () => {
    expect(pickFish(0).id).toBe('lambari');
    expect(pickFish(0.999).id).toBe('dourado');
    expect(fishingTiming('?demo=1&peixe=rapido')).toBe(FAST_TIMING);
    expect(fishingTiming('?peixe=rapido')).toBe(TIMING);
  });
});
