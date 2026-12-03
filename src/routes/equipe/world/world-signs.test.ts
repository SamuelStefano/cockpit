import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nearestSign, onSign, readSigns } from './world-signs';
import { buildSolids, footBlocked } from './world-collision';
import { buildLayout, standPoint, tileAt } from './world-v2-layout';
import type { V2Map } from './world-v2-check';

const map = JSON.parse(readFileSync('public/world/v2/world.tmj', 'utf8')) as V2Map;
const signs = readSigns(map);

describe('readable signs', () => {
  it('places street plates and place signs with title and text', () => {
    expect(signs.length).toBeGreaterThanOrEqual(25);
    for (const s of signs) {
      expect(s.title.length, s.title).toBeGreaterThan(0);
      expect(s.lines.length, s.title).toBeGreaterThan(0);
    }
    expect(signs.map((s) => s.title)).toContain('Biblioteca');
  });

  it('can be read from a reachable tile next to the post', () => {
    const layout = buildLayout(map);
    const solids = buildSolids(map);
    const unread = signs.filter((s) => {
      const t = tileAt(map, s.x, s.y);
      return ![[0, 1], [-1, 0], [1, 0], [0, -1]].some(([dx, dy]) => {
        const n = { x: t.x + dx!, y: t.y + dy! };
        const p = standPoint(map, n);
        return layout.reach.has(n.y * map.width + n.x) && !footBlocked(map, solids, p.x, p.y) && nearestSign(p, [s]) !== null;
      });
    });
    expect(unread.map((s) => s.title)).toEqual([]);
  });

  it('picks the closest sign within reach and hits the post on tap', () => {
    const a = { x: 0, y: 0, title: 'a', lines: [] };
    const b = { x: 30, y: 0, title: 'b', lines: [] };
    expect(nearestSign({ x: 20, y: 0 }, [a, b])).toBe(b);
    expect(nearestSign({ x: 200, y: 0 }, [a, b])).toBeNull();
    expect(onSign({ x: 2, y: -30 }, a)).toBe(true);
    expect(onSign({ x: 40, y: 0 }, a)).toBe(false);
  });
});
