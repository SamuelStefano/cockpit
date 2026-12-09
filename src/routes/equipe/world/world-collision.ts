// Avatar collision in pixels. A blocked tile stays blocked for NPC routes (tile grid); the avatar only
// collides with the part of the prop that touches the ground, read from the art (hitboxes.json).
import hitboxes from './hitboxes.json';
import { V2_BLOCKING_LAYERS, blockedTiles, propsOf, type Pt, type V2Map } from './world-v2-check';
import { nearestReachable, standPoint, tileAt } from './world-v2-layout';

export interface Box { x: number; y: number; w: number; h: number }
export type Solids = (readonly Box[] | undefined)[];

export const FOOT_HALF_W = 6;
export const FOOT_H = 6;
export const NAV_CELL = 4;

const TABLE = hitboxes as unknown as Record<string, Record<string, [number, number, number, number]>>;

export function buildSolids(m: V2Map): Solids {
  const byGid = new Map<number, Box>();
  const capByGid = new Map<number, Box>();
  for (const ts of m.tilesets) {
    for (const t of ts.tiles ?? []) {
      if (propsOf(t).block !== true) continue;
      const hit = TABLE[ts.name]?.[String(t.id)];
      const [x, y, w, h] = hit ?? [0, 0, m.tilewidth, m.tileheight];
      byGid.set(ts.firstgid + t.id, { x, y, w, h });
      const cap = TABLE[`${ts.name}:walls`]?.[String(t.id)];
      if (cap) capByGid.set(ts.firstgid + t.id, { x: cap[0], y: cap[1], w: cap[2], h: cap[3] });
    }
  }
  const out: Box[][] = new Array(m.width * m.height);
  for (const l of m.layers) {
    if (l.type !== 'tilelayer' || !(V2_BLOCKING_LAYERS as readonly string[]).includes(l.name)) continue;
    (l.data ?? []).forEach((g, i) => {
      // Furniture and house wall caps shrink to their art; any other wall or ground tile stays a full square.
      const full = byGid.has(g) && l.name !== 'furniture_low';
      const cap = l.name === 'walls' ? capByGid.get(g) : undefined;
      const b = cap ?? (full ? { x: 0, y: 0, w: m.tilewidth, h: m.tileheight } : byGid.get(g));
      if (!b || b.w <= 0 || b.h <= 0) return;
      (out[i] ??= []).push({ x: (i % m.width) * m.tilewidth + b.x, y: Math.floor(i / m.width) * m.tileheight + b.y, w: b.w, h: b.h });
    });
  }
  return out;
}

// (x, y) is the avatar's feet: the footprint is [x - halfW, x + halfW) x [y - h, y).
export function footBlocked(m: V2Map, solids: Solids, x: number, y: number, halfW = FOOT_HALF_W, h = FOOT_H): boolean {
  const l = x - halfW;
  const r = x + halfW;
  const t = y - h;
  if (l < 0 || t < 0 || r > m.width * m.tilewidth || y > m.height * m.tileheight) return true;
  for (let ty = Math.floor(t / m.tileheight); ty <= Math.floor((y - 0.001) / m.tileheight); ty++) {
    for (let tx = Math.floor(l / m.tilewidth); tx <= Math.floor((r - 0.001) / m.tilewidth); tx++) {
      for (const b of solids[ty * m.width + tx] ?? []) if (l < b.x + b.w && r > b.x && t < b.y + b.h && y > b.y) return true;
    }
  }
  return false;
}

const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

const lineFree = (m: V2Map, s: Solids, a: Pt, b: Pt): boolean => {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2);
  for (let i = 1; i <= n; i++) if (footBlocked(m, s, a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n)) return false;
  return true;
};

export const MAX_VISITS = 40_000;

// Where a click should really lead: the point itself when the avatar can stand there, else the closest
// free spot within `slack` px, else the closest reachable tile. Cheap, so one search is enough.
export function resolveTarget(m: V2Map, solids: Solids, reach: Set<number>, to: Pt, slack = 48): Pt | null {
  const blocked = blockedTiles(m);
  const usable = (p: Pt): boolean => {
    if (footBlocked(m, solids, p.x, p.y)) return false;
    const t = tileAt(m, p.x, p.y - 1);
    const k = t.y * m.width + t.x;
    return reach.has(k) || blocked.has(k);
  };
  if (usable(to)) return to;
  for (let r = NAV_CELL; r <= slack; r += NAV_CELL) {
    for (const [dx, dy] of STEPS) {
      const p = { x: to.x + dx * r, y: to.y + dy * r };
      if (usable(p)) return p;
    }
  }
  const tile = nearestReachable(m, reach, tileAt(m, to.x, to.y));
  return tile ? standPoint(m, tile) : null;
}

const octile = (dx: number, dy: number): number => Math.max(dx, dy) + 0.414 * Math.min(dx, dy);

function push(heap: [number, number][], item: [number, number]): void {
  let i = heap.push(item) - 1;
  for (let up = (i - 1) >> 1; i > 0 && heap[up]![0] > item[0]; i = up, up = (i - 1) >> 1) heap[i] = heap[up]!;
  heap[i] = item;
}

function pop(heap: [number, number][]): number {
  const top = heap[0]![1];
  const last = heap.pop()!;
  if (heap.length === 0) return top;
  let i = 0;
  for (let c = 1; c < heap.length; i = c, c = 2 * c + 1) {
    if (c + 1 < heap.length && heap[c + 1]![0] < heap[c]![0]) c++;
    if (heap[c]![0] >= last[0]) break;
    heap[i] = heap[c]!;
  }
  heap[i] = last;
  return top;
}

// Click-to-walk route in pixels: A* on a NAV_CELL grid, capped at MAX_VISITS cells, then straightened.
// Ends on `to`, or on the closest point reached within `slack` px of it. Empty when there is no way.
export function findFootPath(m: V2Map, solids: Solids, from: Pt, to: Pt, slack = 48, stats?: { visited: number }): Pt[] {
  const W = Math.floor((m.width * m.tilewidth) / NAV_CELL);
  const H = Math.floor((m.height * m.tileheight) / NAV_CELL);
  const sx = Math.round(from.x / NAV_CELL);
  const sy = Math.round(from.y / NAV_CELL);
  if (sx < 0 || sy < 0 || sx >= W || sy >= H) return [];
  const gx = to.x / NAV_CELL;
  const gy = to.y / NAV_CELL;
  const start = sy * W + sx;
  const prev = new Map<number, number>([[start, -1]]);
  const cost = new Map<number, number>([[start, 0]]);
  const done = new Set<number>();
  const heap: [number, number][] = [[0, start]];
  let best = -1;
  let bestD = slack * slack;
  while (heap.length > 0 && done.size < MAX_VISITS) {
    const cur = pop(heap);
    if (done.has(cur)) continue;
    done.add(cur);
    const cx = cur % W;
    const cy = (cur - cx) / W;
    const d = (cx * NAV_CELL - to.x) ** 2 + (cy * NAV_CELL - to.y) ** 2;
    if (d <= bestD) { best = cur; bestD = d; }
    if (d <= (NAV_CELL * NAV_CELL) / 2) break;
    for (const [dx, dy] of STEPS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const k = ny * W + nx;
      const g = cost.get(cur)! + (dx && dy ? 1.414 : 1);
      if (done.has(k) || g >= (cost.get(k) ?? Infinity) || footBlocked(m, solids, nx * NAV_CELL, ny * NAV_CELL)) continue;
      if (dx && dy && (footBlocked(m, solids, nx * NAV_CELL, cy * NAV_CELL) || footBlocked(m, solids, cx * NAV_CELL, ny * NAV_CELL))) continue;
      cost.set(k, g);
      prev.set(k, cur);
      push(heap, [g + 1.001 * octile(Math.abs(nx - gx), Math.abs(ny - gy)), k]);
    }
  }
  if (stats) stats.visited = done.size;
  if (best < 0 || best === start) return [];
  const cells: Pt[] = [];
  for (let k = best; k !== -1; k = prev.get(k)!) cells.push({ x: (k % W) * NAV_CELL, y: Math.floor(k / W) * NAV_CELL });
  cells.reverse();
  cells[0] = from;
  const out: Pt[] = [];
  let anchor = 0;
  for (let i = 2; i < cells.length; i++) {
    if (!lineFree(m, solids, cells[anchor]!, cells[i]!)) { out.push(cells[i - 1]!); anchor = i - 1; }
  }
  out.push(cells[cells.length - 1]!);
  return out;
}
