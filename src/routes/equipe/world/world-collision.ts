// Avatar collision in pixels. A blocked tile stays blocked for NPC routes (tile grid); the avatar only
// collides with the part of the prop that touches the ground, read from the art (hitboxes.json).
import hitboxes from './hitboxes.json';
import { V2_BLOCKING_LAYERS, propsOf, type Pt, type V2Map } from './world-v2-check';

export interface Box { x: number; y: number; w: number; h: number }
export type Solids = (readonly Box[] | undefined)[];

export const FOOT_HALF_W = 6;
export const FOOT_H = 6;
export const NAV_CELL = 4;

const TABLE = hitboxes as unknown as Record<string, Record<string, [number, number, number, number]>>;

export function buildSolids(m: V2Map): Solids {
  const byGid = new Map<number, Box>();
  for (const ts of m.tilesets) {
    for (const t of ts.tiles ?? []) {
      if (propsOf(t).block !== true) continue;
      const hit = TABLE[ts.name]?.[String(t.id)];
      const [x, y, w, h] = hit ?? [0, 0, m.tilewidth, m.tileheight];
      byGid.set(ts.firstgid + t.id, { x, y, w, h });
    }
  }
  const out: Box[][] = new Array(m.width * m.height);
  for (const l of m.layers) {
    if (l.type !== 'tilelayer' || !(V2_BLOCKING_LAYERS as readonly string[]).includes(l.name)) continue;
    (l.data ?? []).forEach((g, i) => {
      const b = byGid.get(g);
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

// Click-to-walk route in pixels: breadth-first on a NAV_CELL grid, then straightened. Ends on `to`,
// or on the closest reachable point within `slack` px of it. Empty when there is no way.
export function findFootPath(m: V2Map, solids: Solids, from: Pt, to: Pt, slack = 48): Pt[] {
  const W = Math.floor((m.width * m.tilewidth) / NAV_CELL);
  const H = Math.floor((m.height * m.tileheight) / NAV_CELL);
  const sx = Math.round(from.x / NAV_CELL);
  const sy = Math.round(from.y / NAV_CELL);
  if (sx < 0 || sy < 0 || sx >= W || sy >= H) return [];
  const prev = new Int32Array(W * H).fill(-2);
  const queue = new Int32Array(W * H);
  const start = sy * W + sx;
  prev[start] = -1;
  queue[0] = start;
  let tail = 1;
  let best = -1;
  let bestD = slack * slack;
  for (let head = 0; head < tail; head++) {
    const cur = queue[head]!;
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
      if (prev[k] !== -2 || footBlocked(m, solids, nx * NAV_CELL, ny * NAV_CELL)) continue;
      if (dx && dy && (footBlocked(m, solids, nx * NAV_CELL, cy * NAV_CELL) || footBlocked(m, solids, cx * NAV_CELL, ny * NAV_CELL))) continue;
      prev[k] = cur;
      queue[tail++] = k;
    }
  }
  if (best < 0 || best === start) return [];
  const cells: Pt[] = [];
  for (let k = best; k !== -1; k = prev[k]!) cells.push({ x: (k % W) * NAV_CELL, y: Math.floor(k / W) * NAV_CELL });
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
