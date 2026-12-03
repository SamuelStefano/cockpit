import { describe, it, expect } from 'vitest';
import { ABANDON_MS, footArea, reclaimCar } from './world-car-return';
import type { CarState } from './world-drive';
import { footBox } from './world-vehicle-size';

const home: CarState = { x: 100, y: 100, face: 'up', speed: 0 };
const spare: CarState = { x: 160, y: 100, face: 'up', speed: 0 };
const car = (blockedMs: number) => ({ model: 'hatch' as const, box: footBox('hatch', 'right', { x: 900, y: 100 }), blockedMs });
const away = { x: 2000, y: 2000, w: 400, h: 300 };

describe('abandoned car', () => {
  it('stays while traffic has only queued briefly', () => {
    expect(reclaimCar(car(0), true, 100, away, [home], [])).toEqual({ blockedMs: 100, spot: null });
  });

  it('goes back to parking once it has held traffic long enough off camera', () => {
    expect(reclaimCar(car(ABANDON_MS), true, 16, away, [home], []).spot).toEqual(home);
  });

  it('never moves while the car or the spot is on camera', () => {
    expect(reclaimCar(car(ABANDON_MS), true, 16, { x: 800, y: 0, w: 300, h: 300 }, [home], []).spot).toBeNull();
    expect(reclaimCar(car(ABANDON_MS), true, 16, { x: 0, y: 0, w: 300, h: 300 }, [home], []).spot).toBeNull();
  });

  it('takes the next spot when the first is taken', () => {
    expect(reclaimCar(car(ABANDON_MS), true, 16, away, [home, spare], [footBox('van', 'up', home)]).spot).toEqual(spare);
  });

  it('never returns on top of someone standing in the spot', () => {
    expect(reclaimCar(car(ABANDON_MS), true, 16, away, [home, spare], [footArea(home)]).spot).toEqual(spare);
  });

  it('forgets the wait once it stops holding traffic', () => {
    expect(reclaimCar(car(ABANDON_MS), false, 16, away, [home], [])).toEqual({ blockedMs: 0, spot: null });
  });
});
