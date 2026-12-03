import { describe, it, expect } from 'vitest';
import raw from '../../../../public/world/v2/world.tmj?raw';
import hitboxes from './hitboxes.json';
import { buildSolids, findFootPath, footBlocked, resolveTarget, FOOT_HALF_W, MAX_VISITS } from './world-collision';
import { blockedTiles, objects, propsOf, tileOf, type V2Map } from './world-v2-check';
import { buildLayout, standPoint } from './world-v2-layout';

const map = JSON.parse(raw) as V2Map;
const solids = buildSolids(map);
const layout = buildLayout(map);
const T = map.tilewidth;
const table = hitboxes as unknown as Record<string, Record<string, number[]>>;
const lowGids = new Set(map.layers.find((l) => l.name === 'furniture_low')!.data!.filter(Boolean));
const blockingProps = map.tilesets.flatMap((ts) => (ts.tiles ?? [])
  .filter((t) => propsOf(t).block === true && lowGids.has(ts.firstgid + t.id))
  .map((t) => ({ set: ts.name, id: t.id, gid: ts.firstgid + t.id })));

describe('prop hitboxes', () => {
  it('every box fits inside its tile', () => {
    for (const boxes of Object.values(table)) {
      for (const [x, y, w, h] of Object.values(boxes)) {
        expect(x! >= 0 && y! >= 0 && w! >= 0 && h! >= 0 && x! + w! <= T && y! + h! <= T).toBe(true);
      }
    }
  });

  it('every blocking prop on the map still stops the avatar on its box and nowhere outside it', () => {
    const data = map.layers.find((l) => l.name === 'furniture_low')!.data!;
    for (const p of blockingProps) {
      const i = data.indexOf(p.gid);
      const box = table[p.set]?.[String(p.id)] ?? [0, 0, T, T];
      const [x, y, w, h] = box as [number, number, number, number];
      if (w === 0) continue;
      const ox = (i % map.width) * T;
      const oy = Math.floor(i / map.width) * T;
      expect(footBlocked(map, solids, ox + x + w / 2, oy + y + h, 1, 1), `${p.set}:${p.id} base`).toBe(true);
      const only = new Array(solids.length);
      only[i] = solids[i]!.filter((b) => b.x === ox + x && b.y === oy + y);
      if (y >= 2) expect(footBlocked(map, only, ox + T / 2, oy + y, 1, 1), `${p.set}:${p.id} above`).toBe(false);
    }
  });

  it('covers every tree, bush, lamp and plant tighter than a full tile', () => {
    const trees = objects(map).filter((o) => propsOf(o).kind === 'tree');
    expect(trees.length).toBeGreaterThan(200);
    for (const t of trees) {
      const at = tileOf(map, t);
      const row = at.y;
      const boxes = [at.x, at.x + 1].flatMap((x) => solids[row * map.width + x] ?? []);
      expect(boxes.length, `tree at ${at.x},${row}`).toBeGreaterThan(0);
      for (const b of boxes) expect(b.w < T || b.h < T, `tree at ${at.x},${row}`).toBe(true);
    }
  });
});

describe('house wall caps', () => {
  const houses = objects(map).filter((o) => ['house', 'meeting'].includes(String(propsOf(o).kind)));

  // Flood the avatar footprint from the middle of the room with the door sealed: it must stay in the house.
  it('lets the avatar reach the wall art and never slip through it, in every house', () => {
    expect(houses.length).toBeGreaterThanOrEqual(13);
    for (const h of houses) {
      const p = propsOf(h);
      const sealed = solids.slice();
      // A facade door is a passage as deep as the facade, which starts at the door tile.
      const step = p.door === 'top' ? 1 : p.door === 'bottom' ? -1 : 0;
      for (let k = 0; k < (step ? 4 : 1); k++) {
        const [dx, dy] = [Number(p.doorX), Number(p.doorY) + k * step];
        sealed[dy * map.width + dx] = [{ x: dx * T, y: dy * T, w: T, h: T }];
      }
      const queue: [number, number][] = [];
      for (let y = h.y + T; y < h.y + h.height && !queue.length; y += 4) {
        const x = h.x + h.width / 2;
        if (y > h.y + h.height / 2 && !footBlocked(map, sealed, x, y)) queue.push([x, y]);
      }
      expect(queue.length, h.name).toBe(1);
      const seen = new Set([queue[0]!.join()]);
      let minX = Infinity;
      let maxX = -Infinity;
      while (queue.length) {
        const [x, y] = queue.pop()!;
        expect(x > h.x && x < h.x + h.width && y > h.y && y < h.y + h.height + 1, `${h.name} leaks at ${x},${y}`).toBe(true);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        for (const [nx, ny] of [[x + 4, y], [x - 4, y], [x, y + 4], [x, y - 4]] as const) {
          if (!seen.has(`${nx},${ny}`) && !footBlocked(map, sealed, nx, ny)) { seen.add(`${nx},${ny}`); queue.push([nx, ny]); }
        }
      }
      expect(maxX - minX, h.name).toBeGreaterThan(h.width - 4 * T);
    }
  });

  it('frees the see-through part of each side cap from outside', () => {
    for (const h of houses) {
      const y = h.y + h.height / 2;
      expect(footBlocked(map, solids, h.x + 8, y), `${h.name} west`).toBe(false);
      expect(footBlocked(map, solids, h.x + h.width - 8, y), `${h.name} east`).toBe(false);
    }
  });
});

describe('footBlocked', () => {
  it('never frees a walkable tile center nor opens the map border', () => {
    const blocked = blockedTiles(map);
    for (const k of layout.reach) {
      if (blocked.has(k)) continue;
      const p = standPoint(map, { x: k % map.width, y: Math.floor(k / map.width) });
      expect(footBlocked(map, solids, p.x, p.y, FOOT_HALF_W, 2), `tile ${p.x},${p.y}`).toBe(false);
    }
    expect(footBlocked(map, solids, -1, 100)).toBe(true);
  });

  it('lets the avatar pass above a trunk but not through it', () => {
    const tree = objects(map).find((o) => propsOf(o).kind === 'tree')!;
    const at = tileOf(map, tree);
    const row = at.y;
    const cx = (at.x + 1) * T;
    expect(footBlocked(map, solids, cx, row * T + T - 2)).toBe(true);
    expect(footBlocked(map, solids, cx, row * T + 12)).toBe(false);
  });
});

describe('findFootPath', () => {
  it('walks from the spawn to every bench and desk neighbourhood without crossing a box', () => {
    const from = standPoint(map, layout.spawn);
    for (const b of layout.benches.filter((x) => Math.hypot(x.entry!.x * T - from.x, x.entry!.y * T - from.y) < 600).slice(0, 6)) {
      const to = standPoint(map, b.entry!);
      const path = findFootPath(map, solids, from, to);
      expect(path.length, `bench ${b.tile.x},${b.tile.y}`).toBeGreaterThan(0);
      for (const p of path) expect(footBlocked(map, solids, p.x, p.y)).toBe(false);
    }
  });

  it('returns nothing for a point sealed inside a wall', () => {
    expect(findFootPath(map, solids, standPoint(map, layout.spawn), { x: 2, y: 2 }, 0)).toEqual([]);
  });
});

describe('click cost', () => {
  const from = standPoint(map, layout.spawn);
  const centers = objects(map, 'zones').filter((z) => propsOf(z).kind === 'building').map((z) => ({ x: z.x + z.width / 2, y: z.y + z.height / 2 }));
  const anywhere = [{ x: 2, y: 2 }, { x: map.width * T - 2, y: map.height * T - 2 }, ...centers];

  it('resolves clicks on buildings, borders and water to a free point and never exceeds the visit cap', () => {
    expect(centers.length).toBeGreaterThan(5);
    for (const click of anywhere) {
      const to = resolveTarget(map, solids, layout.reach, click);
      if (!to) continue;
      expect(footBlocked(map, solids, to.x, to.y)).toBe(false);
      const stats = { visited: 0 };
      findFootPath(map, solids, from, to, 48, stats);
      expect(stats.visited).toBeLessThanOrEqual(MAX_VISITS);
    }
  });

  it('stops at the cap when the goal cannot be reached', () => {
    const stats = { visited: 0 };
    expect(findFootPath(map, solids, from, { x: 2, y: 2 }, 0, stats)).toEqual([]);
    expect(stats.visited).toBe(MAX_VISITS);
  });

  it('still reaches a nearby goal visiting a small part of the cap', () => {
    const stats = { visited: 0 };
    const to = resolveTarget(map, solids, layout.reach, { x: from.x + 96, y: from.y })!;
    expect(findFootPath(map, solids, from, to, 48, stats).length).toBeGreaterThan(0);
    expect(stats.visited).toBeLessThan(MAX_VISITS / 4);
  });

  it('crosses a screenful of town within the cap', () => {
    for (const b of layout.benches) {
      const to = standPoint(map, b.entry!);
      if (Math.hypot(to.x - from.x, to.y - from.y) > 600) continue;
      expect(findFootPath(map, solids, from, to).length, `bench ${b.tile.x},${b.tile.y}`).toBeGreaterThan(0);
    }
  });
});
