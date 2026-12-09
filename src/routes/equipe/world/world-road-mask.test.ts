import { describe, it, expect } from 'vitest';
import raw from '../../../../public/world/v2/world.tmj?raw';
import { buildSolids, footBlocked } from './world-collision';
import { boxOnRoad, roadTiles } from './world-road-mask';
import { blockedTiles, objects, propsOf, type V2Map } from './world-v2-check';
import { footBox } from './world-vehicle-size';

const map = JSON.parse(raw) as V2Map;
const road = roadTiles(map);
const parked = objects(map).filter((o) => propsOf(o).kind === 'parked-car');

describe('road mask', () => {
  it('covers asphalt that is free of blocking tiles', () => {
    const blocked = blockedTiles(map);
    expect(road.size).toBeGreaterThan(500);
    expect([...road].filter((k) => blocked.has(k))).toEqual([]);
  });

  it('accepts boxes fully on asphalt and rejects grass and the map edge', () => {
    expect(boxOnRoad(map, road, { x: 5 * 32, y: 30 * 32, w: 50, h: 14 })).toBe(true);
    expect(boxOnRoad(map, road, { x: 5 * 32, y: 28 * 32 + 20, w: 50, h: 14 })).toBe(false);
    expect(boxOnRoad(map, road, { x: -10, y: 0, w: 20, h: 20 })).toBe(false);
  });

  it('parks every player car on asphalt', () => {
    expect(parked.length).toBeGreaterThanOrEqual(3);
    const solids = buildSolids(map);
    for (const o of parked) {
      expect(boxOnRoad(map, road, footBox('hatch', 'up', o))).toBe(true);
      expect(footBlocked(map, solids, o.x, o.y)).toBe(false);
    }
  });
});
