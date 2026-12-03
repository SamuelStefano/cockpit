import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TEAM_WALL_STEPS, type TeamWallItem } from '../../../../shared/team-wall';
import { buildSolids, footBlocked } from './world-collision';
import { blockedTiles, objects, propsOf, tileOf, type V2Map } from './world-v2-check';
import { buildLayout, findPathV2 } from './world-v2-layout';
import { WALL_CELL, WALL_ICONS, hitWall, orderWall, wallBadge, wallBays, wallInView, wallName, wallSlots, wallTiles } from './world-wall';

const map = JSON.parse(readFileSync('public/world/v2/world.tmj', 'utf8')) as V2Map;
const bays = wallBays(map);
const slots = wallSlots(bays);
const item = (n: number): TeamWallItem => ({ agentId: `a${n}`, nome: `Bot ${String(n).padStart(2, '0')}`, status: 'working', ultimoPasso: 'reading', paralelas: 0, slotExtra: null });
const items = (n: number): TeamWallItem[] => Array.from({ length: n }, (_, i) => item(i));
const tileKey = (x: number, y: number): number => y * map.width + x;

describe('monitor wall layout', () => {
  it('fits at least 25 integer, non-overlapping monitors inside the two bays', () => {
    expect(bays).toHaveLength(2);
    expect(slots.length).toBeGreaterThanOrEqual(25);
    for (const s of slots) {
      expect(Number.isInteger(s.x) && Number.isInteger(s.y)).toBe(true);
      expect(bays.some((b) => s.x >= b.x && s.y >= b.y && s.x + WALL_CELL.w <= b.x + b.w && s.y + WALL_CELL.h <= b.y + b.h)).toBe(true);
      expect(slots.filter((o) => o.x < s.x + s.w && s.x < o.x + o.w && o.y < s.y + s.h && s.y < o.y + o.h)).toHaveLength(1);
    }
  });

  it('keeps a stable order whatever order the feed comes in', () => {
    const list = items(8);
    expect(orderWall([...list].reverse())).toEqual(orderWall(list));
  });

  it('turns the last slot into a +N counter on overflow', () => {
    const tiles = wallTiles(slots, items(slots.length + 4));
    expect(tiles.at(-1)).toMatchObject({ kind: 'more', count: 5 });
    expect(tiles.filter((t) => t.kind === 'agent')).toHaveLength(slots.length - 1);
    expect(wallTiles(slots, items(slots.length)).every((t) => t.kind === 'agent')).toBe(true);
    expect(wallTiles(slots, items(1))[1]!.kind).toBe('empty');
  });

  it('hit tests only agent monitors', () => {
    const tiles = wallTiles(slots, items(1));
    expect(hitWall(tiles, slots[0]!.x + 3, slots[0]!.y + 3)).toBe('a0');
    expect(hitWall(tiles, slots[1]!.x + 3, slots[1]!.y + 3)).toBeNull();
    expect(hitWall(tiles, slots[0]!.x - 1, slots[0]!.y)).toBeNull();
  });

  it('shortens names, caps the badge and has one distinct icon per step', () => {
    expect(wallName('Anderson Silva')).toBe('Ander');
    expect(wallName('Íris')).toBe('Íris');
    expect(wallBadge(0)).toBeNull();
    expect(wallBadge(3)).toBe('+3');
    expect(new Set(TEAM_WALL_STEPS.map((s) => WALL_ICONS[s].join(''))).size).toBe(TEAM_WALL_STEPS.length);
  });

  it('knows when the camera sees the wall', () => {
    expect(wallInView(bays, { x: bays[0]!.x, y: bays[0]!.y, w: 10, h: 10 })).toBe(true);
    expect(wallInView(bays, { x: 0, y: 0, w: 200, h: 200 })).toBe(false);
  });
});

describe('monitor wall on the map', () => {
  const layout = buildLayout(map);
  const blocked = blockedTiles(map);

  it('blocks both wing bases and leaves the city hall path free', () => {
    for (const x of [43, 44, 45, 46, 47, 50, 51, 52, 53]) expect(blocked.has(tileKey(x, 24))).toBe(true);
    for (const x of [48, 49]) for (let y = 21; y <= 25; y++) expect(blocked.has(tileKey(x, y))).toBe(false);
  });

  it('stops the avatar on one straight line along each wing base', () => {
    const solids = buildSolids(map);
    const top = 24 * 32 + 13;
    const bottom = 24 * 32 + 31;
    for (const [from, to] of [[43, 48], [50, 54]] as const) {
      for (let x = from * 32 + 6; x <= to * 32 - 6; x += 2) {
        expect(footBlocked(map, solids, x, top + 1)).toBe(true);
        expect(footBlocked(map, solids, x, bottom)).toBe(true);
        expect(footBlocked(map, solids, x, top)).toBe(false);
        expect(footBlocked(map, solids, x, bottom + 7)).toBe(false);
      }
    }
  });

  it('routes walkers around the wall base', () => {
    const path = findPathV2(map, layout.blocked, { x: 45, y: 25 }, { x: 45, y: 23 });
    expect(path.length).toBeGreaterThan(2);
    expect(path.every((p) => !blocked.has(tileKey(p.x, p.y)))).toBe(true);
  });

  it('keeps spawns off the wall and never stands a bot hidden behind it', () => {
    const hidden = (x: number, y: number): boolean => bays.some((b) => (x + 1) * 32 > b.x && x * 32 < b.x + b.w && (y + 1) * 32 > b.y && y * 32 < b.y + b.h);
    for (const o of objects(map).filter((p) => propsOf(p).kind === 'plaza-spawn')) {
      const t = tileOf(map, o);
      expect(hidden(t.x, t.y) || blocked.has(tileKey(t.x, t.y))).toBe(false);
    }
    expect(layout.plaza.some((p) => hidden(p.x, p.y))).toBe(false);
  });
});
