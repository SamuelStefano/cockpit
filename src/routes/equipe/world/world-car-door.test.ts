import { describe, it, expect } from 'vitest';
import raw from '../../../../public/world/v2/world.tmj?raw';
import { NO_ROOM_MS, addSolid, carPrompt, distanceToBox, exitSpot, nearestBox, removeSolid } from './world-car-door';
import { buildSolids, footBlocked } from './world-collision';
import { objects, propsOf, type V2Map } from './world-v2-check';
import { buildLayout, tileAt } from './world-v2-layout';
import { footBox } from './world-vehicle-size';

const car = { x: 100, y: 100, w: 28, h: 56 };

describe('car doors', () => {
  it('picks the closest car in reach only', () => {
    expect(distanceToBox({ x: 110, y: 110 }, car)).toBe(0);
    expect(nearestBox({ x: 90, y: 120 }, [{ x: 300, y: 0, w: 10, h: 10 }, car])).toBe(1);
    expect(nearestBox({ x: 0, y: 0 }, [car])).toBe(-1);
  });

  it('says there is no room for a moment after a failed exit', () => {
    expect(carPrompt(false, 0, NO_ROOM_MS)).toBe('E · Dirigir');
    expect(carPrompt(true, 10, NO_ROOM_MS)).toBe('sem espaço para sair');
    expect(carPrompt(true, NO_ROOM_MS, NO_ROOM_MS)).toBe('E · Sair do carro');
  });

  it('exits on the driver side and falls back to another free side', () => {
    expect(exitSpot(car, 'up', () => true)!.x).toBeLessThan(car.x);
    expect(exitSpot(car, 'up', (p) => p.x > car.x + car.w)!.x).toBeGreaterThan(car.x + car.w);
    expect(exitSpot(car, 'up', () => false)).toBeNull();
  });

  it('lets the player leave every parked car of the village onto a walkable tile', () => {
    const map = JSON.parse(raw) as V2Map;
    const solids = buildSolids(map);
    const { reach } = buildLayout(map);
    for (const o of objects(map).filter((q) => propsOf(q).kind === 'parked-car')) {
      const box = footBox('van', 'up', o);
      addSolid(map, solids, box);
      expect(footBlocked(map, solids, o.x, o.y)).toBe(true);
      const spot = exitSpot(box, 'up', (p) => {
        const t = tileAt(map, p.x, p.y - 1);
        return reach.has(t.y * map.width + t.x) && !footBlocked(map, solids, p.x, p.y);
      });
      expect(spot).not.toBeNull();
      removeSolid(map, solids, box);
      expect(footBlocked(map, solids, o.x, o.y)).toBe(false);
    }
  });
});
