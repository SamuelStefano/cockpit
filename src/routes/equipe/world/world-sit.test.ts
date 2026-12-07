import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nearestSeat, onSeat, playerSeats, standSpot } from './world-sit';
import { buildLayout, standPoint, tileAt } from './world-v2-layout';
import type { V2Map } from './world-v2-check';

const map = JSON.parse(readFileSync('public/world/v2/world.tmj', 'utf8')) as V2Map;
const layout = buildLayout(map);
const seats = playerSeats(layout);
const bench = layout.benches[0]!;
const from = standPoint(map, bench.entry);

describe('player seats', () => {
  it('offers benches, desk chairs and meeting chairs', () => {
    expect(seats).toHaveLength(layout.benches.length + layout.desks.length + layout.chairs.length);
  });

  it('finds the seat next to the avatar and keeps its facing', () => {
    const s = nearestSeat(map, from, seats, [])!;
    expect(s.tile).toEqual(bench.tile);
    expect(s.face).toBe(bench.face);
    expect(onSeat({ x: s.x, y: s.y - 10 }, s)).toBe(true);
  });

  it('skips a seat taken by a bot', () => {
    expect(nearestSeat(map, from, seats, [bench.tile])?.tile).not.toEqual(bench.tile);
  });

  it('offers nothing far from any seat', () => {
    expect(nearestSeat(map, { x: 16, y: 16 }, seats, [])).toBeNull();
  });
});

describe('standing up', () => {
  const same = (a: { x: number; y: number }) => a.x === from.x && a.y === from.y;

  it('returns to where the avatar sat down from when still free', () => {
    expect(standSpot(map, layout.reach, from, () => true)).toEqual(from);
  });

  it('picks a free reachable tile beside an occupied return point', () => {
    const spot = standSpot(map, layout.reach, from, (p) => !same(p));
    const t = tileAt(map, spot.x, spot.y - 1);
    const at = tileAt(map, from.x, from.y - 1);
    expect(same(spot)).toBe(false);
    expect(layout.reach.has(t.y * map.width + t.x)).toBe(true);
    expect(Math.max(Math.abs(t.x - at.x), Math.abs(t.y - at.y))).toBeLessThanOrEqual(2);
  });

  it('falls back to the return point when nothing is free', () => {
    expect(standSpot(map, layout.reach, from, () => false)).toEqual(from);
  });
});
