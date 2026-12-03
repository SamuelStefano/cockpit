import { describe, it, expect } from 'vitest';
import meta from '../../../../public/world/v2/vehicles.json';
import { VEHICLE_FOOT, VEHICLE_FRAME, footBox, spriteBase } from './world-vehicle-size';

describe('vehicle size', () => {
  it('mirrors the sheet metadata', () => {
    expect(meta.foot).toEqual(VEHICLE_FOOT);
    expect(meta.frame.w).toBe(VEHICLE_FRAME);
    expect(meta.frame.h).toBe(VEHICLE_FRAME);
  });

  it('makes every car much longer than a person is wide and anchors the sprite under the footprint', () => {
    for (const [model, f] of Object.entries(VEHICLE_FOOT)) if (model !== 'motorbike') expect(f.side[0]).toBeGreaterThanOrEqual(64);
    expect(footBox('hatch', 'left', { x: 100, y: 100 })).toEqual({ x: 68, y: 89, w: 64, h: 22 });
    expect(spriteBase('hatch', 'up', { x: 100, y: 100 })).toEqual({ x: 100, y: 128 });
  });
});
