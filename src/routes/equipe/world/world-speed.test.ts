import { describe, it, expect } from 'vitest';
import { avatarStep, gaitScale, playerTicks, DEFAULT_WORLD_SPEED, WORLD_SPEEDS, clampSpeed, parseStoredSpeed, speedLabel, stepSpeed } from './world-speed';

describe('world speed', () => {
  it('offers four levels with 1x default', () => {
    expect(WORLD_SPEEDS).toEqual([0.5, 1, 2, 4]);
    expect(DEFAULT_WORLD_SPEED).toBe(1);
  });

  it('labels with a pt-BR comma', () => {
    expect(WORLD_SPEEDS.map(speedLabel)).toEqual(['0,5x', '1x', '2x', '4x']);
  });

  it('clamps to the nearest level and survives garbage', () => {
    expect(clampSpeed(3.1)).toBe(4);
    expect(clampSpeed(100)).toBe(4);
    expect(clampSpeed(0)).toBe(0.5);
    expect(clampSpeed(NaN)).toBe(1);
  });

  it('steps up and down without overflowing', () => {
    expect(stepSpeed(1, 1)).toBe(2);
    expect(stepSpeed(1, -1)).toBe(0.5);
    expect(stepSpeed(4, 1)).toBe(4);
    expect(stepSpeed(0.5, -1)).toBe(0.5);
  });

  it('parses stored values strictly', () => {
    expect(parseStoredSpeed(null)).toBe(1);
    expect(parseStoredSpeed('2')).toBe(2);
    expect(parseStoredSpeed('0.5')).toBe(0.5);
    expect(parseStoredSpeed('3')).toBe(1);
    expect(parseStoredSpeed('abc')).toBe(1);
  });
});

describe('player speed', () => {
  it('repeats the 1x step instead of making it longer', () => {
    expect(playerTicks(16, 1)).toEqual([16]);
    expect(playerTicks(16, 4)).toEqual([16, 16, 16, 16]);
    expect(playerTicks(16, 0.5)).toEqual([8]);
  });

  it('caps the leg animation', () => {
    expect(gaitScale(0.5)).toBe(0.5);
    expect(gaitScale(4)).toBe(2.5);
  });
});

describe('avatarStep', () => {
  it('never moves more than half a 32 px tile per frame, even running with a 50 ms spike', () => {
    expect(avatarStep(50, true)).toBeLessThanOrEqual(16);
    expect(avatarStep(33, true)).toBeLessThanOrEqual(16);
  });
  it('walks at the base speed in a single tick', () => {
    expect(avatarStep(16, false)).toBeCloseTo((130 * 16) / 1000);
  });
});
