import { describe, it, expect } from 'vitest';
import raw from '../../../../public/world/v2/world.tmj?raw';
import homesRaw from '../../../../scripts/team-homes.json?raw';
import { blockedTiles, objects, propsOf, reachable, rectOf, tileOf, type Homes, type V2Map } from './world-v2-check';

const map = JSON.parse(raw) as V2Map;
const homes = (JSON.parse(homesRaw) as { homes: Homes }).homes;
const houses = objects(map).filter((o) => ['house', 'meeting'].includes(String(propsOf(o).kind)));
const layer = (name: string) => map.layers.find((l) => l.name === name)!.data!;
const FRONT = { top: [0, -1], bottom: [0, 1], west: [-1, 0], east: [1, 0] } as const;
const frontOf = (o: (typeof houses)[number]) => {
  const p = propsOf(o);
  const [dx, dy] = FRONT[String(p.door) as keyof typeof FRONT];
  return { x: Number(p.doorX) + dx, y: Number(p.doorY) + dy };
};

describe('committed world.tmj houses', () => {
  it('keeps the cell in front of every door free of yard props', () => {
    const low = layer('furniture_low');
    for (const h of houses) {
      const f = frontOf(h);
      expect(low[f.y * map.width + f.x], `${h.name} front ${f.x},${f.y}`).toBe(0);
    }
  });

  it('reaches every door from the plaza spawn', () => {
    const spawn = objects(map).find((o) => propsOf(o).kind === 'plaza-spawn' && propsOf(o).role === 'avatar')!;
    const seen = reachable(map, blockedTiles(map), tileOf(map, spawn));
    for (const h of houses) {
      const f = frontOf(h);
      expect(seen.has(f.y * map.width + f.x), `${h.name} front`).toBe(true);
      expect(seen.has(Number(propsOf(h).doorY) * map.width + Number(propsOf(h).doorX)), `${h.name} door`).toBe(true);
    }
  });

  it('has no overlapping building rectangles', () => {
    const rs = houses.map((h) => ({ n: h.name, r: rectOf(map, h) }));
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i]!.r;
      const b = rs[j]!.r;
      expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, `${rs[i]!.n} / ${rs[j]!.n}`).toBe(false);
    }
  });

  it('gives each bot exactly one desk, in its own house and seat', () => {
    const desks = objects(map).filter((o) => propsOf(o).bot !== undefined && propsOf(o).project !== undefined);
    expect(desks).toHaveLength(Object.keys(homes).length);
    for (const [slug, home] of Object.entries(homes)) {
      const mine = desks.filter((d) => propsOf(d).bot === slug);
      expect(mine, slug).toHaveLength(1);
      expect(propsOf(mine[0]!).project, slug).toBe(home.house);
      expect(propsOf(mine[0]!).seat, slug).toBe(home.seat);
    }
  });
});
