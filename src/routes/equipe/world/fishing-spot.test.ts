import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fishingSpot } from './fishing-spot';
import { buildSolids, footBlocked } from './world-collision';
import { objects, propsOf, type V2Map } from './world-v2-check';
import { buildLayout, groundProps, standPoint } from './world-v2-layout';

const map = JSON.parse(readFileSync('public/world/v2/world.tmj', 'utf8')) as V2Map;
const layout = buildLayout(map);
const solids = buildSolids(map);
const feet = [...layout.reach].map((k) => standPoint(map, { x: k % map.width, y: Math.floor(k / map.width) })).filter((p) => !footBlocked(map, solids, p.x, p.y));
const spots = feet.flatMap((p) => { const s = fishingSpot(map, p, 'down'); return s ? [{ p, s }] : []; });

describe('fishing spots on the real map', () => {
  it('finds shores reachable on foot and nothing at the spawn', () => {
    expect(spots.some(({ s }) => groundProps(map, s.x, s.y)?.surface === 'water')).toBe(true);
    expect(fishingSpot(map, standPoint(map, layout.spawn), 'down')).toBeNull();
  });

  it('offers the plaza fountain', () => {
    const o = objects(map).find((x) => propsOf(x).kind === 'fountain')!;
    expect(spots.some(({ s }) => s.x > o.x && s.x < o.x + o.width && s.y > o.y && s.y < o.y + o.height)).toBe(true);
  });
});
