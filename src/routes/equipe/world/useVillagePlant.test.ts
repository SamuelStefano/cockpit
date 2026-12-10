import { describe, expect, it } from 'vitest';
import type { BoxInfo } from '../../../../shared/boxes';
import { pickPlantBox } from './useVillagePlant';

const power = (over = {}) => ({ state: 'on' as const, canPowerOff: false, canPauseHeavy: false, onCommand: null, at: null, ...over });
const box = (id: string, label: string, p?: ReturnType<typeof power>): BoxInfo => ({ id, label, online: true, lastSeen: null, power: p });

describe('pickPlantBox', () => {
  it('hides for students (no controls)', () => {
    expect(pickPlantBox([box('a', 'PC SAMUEL', power())])).toBeNull();
  });
  it('prefers the PC among controllable boxes', () => {
    const c = power({ canPauseHeavy: true });
    expect(pickPlantBox([box('a', 'vps', c), box('b', 'PC SAMUEL', c)])?.id).toBe('b');
  });
  it('falls back to the first controllable box', () => {
    expect(pickPlantBox([box('a', 'vps', power({ canPowerOff: true }))])?.id).toBe('a');
  });
});
