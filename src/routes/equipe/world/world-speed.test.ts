import { describe, it, expect } from 'vitest';
import { DEFAULT_WORLD_SPEED, WORLD_SPEEDS, clampSpeed, parseStoredSpeed, speedLabel, stepSpeed } from './world-speed';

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
