import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nearestSeat, onSeat, playerSeats } from './world-sit';
import { buildLayout, standPoint } from './world-v2-layout';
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
