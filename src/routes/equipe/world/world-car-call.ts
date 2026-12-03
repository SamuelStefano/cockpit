import type { Box, Solids } from './world-collision';
import { distanceToBox } from './world-car-door';
import { footArea, overlaps } from './world-car-return';
import type { CarState } from './world-drive';
import type { VehicleModel } from './world-traffic';
import { objects, propsOf, type Pt, type V2Map } from './world-v2-check';
import { footBox } from './world-vehicle-size';

export const CALL_KEY = 'C';
export const CALL_MODEL: VehicleModel = 'hatch';
export const CALL_MIN_GAP = 8;
export const CALL_REACH = 64;
export const PEOPLE_CLEAR = 8;
export const TRAFFIC_CLEAR = 40;
export const NO_SPOT_TEXT = 'sem espaço para o carro';
const SEARCH = 128;
const STEP = 8;
const SIGHT_STEP = 2;

export const houseAreas = (m: V2Map): Box[] =>
  objects(m).filter((o) => !o.point && propsOf(o).kind === 'house').map((o) => ({ x: o.x, y: o.y, w: o.width, h: o.height }));

export function hitsSolid(m: V2Map, solids: Solids, b: Box, skip: ReadonlySet<Box>): boolean {
  if (b.x < 0 || b.y < 0 || b.x + b.w > m.width * m.tilewidth || b.y + b.h > m.height * m.tileheight) return true;
  for (let ty = Math.floor(b.y / m.tileheight); ty <= Math.floor((b.y + b.h - 0.001) / m.tileheight); ty++) {
    for (let tx = Math.floor(b.x / m.tilewidth); tx <= Math.floor((b.x + b.w - 0.001) / m.tilewidth); tx++) {
      if ((solids[ty * m.width + tx] ?? []).some((s) => !skip.has(s) && overlaps(s, b))) return true;
    }
  }
  return false;
}

export function openGround(m: V2Map, solids: Solids, houses: readonly Box[], b: Box, skip: ReadonlySet<Box> = new Set()): boolean {
  return !houses.some((h) => overlaps(h, b)) && !hitsSolid(m, solids, b, skip);
}

const grow = (b: Box, by: number): Box => ({ x: b.x - by, y: b.y - by, w: b.w + by * 2, h: b.h + by * 2 });

function inSight(m: V2Map, solids: Solids, from: Pt, b: Box): boolean {
  const to = { x: Math.min(b.x + b.w, Math.max(b.x, from.x)), y: Math.min(b.y + b.h, Math.max(b.y, from.y)) };
  const n = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / SIGHT_STEP);
  for (let i = 1; i < n; i++) {
    const dot = { x: from.x + ((to.x - from.x) * i) / n - 1, y: from.y + ((to.y - from.y) * i) / n - 2, w: 2, h: 2 };
    if (hitsSolid(m, solids, dot, new Set())) return false;
  }
  return true;
}

export interface CallScene {
  map: V2Map;
  solids: Solids;
  houses: readonly Box[];
  player: Pt;
  people: readonly Pt[];
  traffic: readonly Box[];
}

export function findCallSpot(model: VehicleModel, scene: CallScene): CarState | null {
  const { map, solids, houses, player } = scene;
  const taken = [
    ...[player, ...scene.people].map((p) => grow(footArea(p), PEOPLE_CLEAR)),
    ...scene.traffic.map((t) => grow(t, TRAFFIC_CLEAR)),
  ];
  const found: { spot: CarState; box: Box; gap: number; far: number }[] = [];
  for (let dy = -SEARCH; dy <= SEARCH; dy += STEP) {
    for (let dx = -SEARCH; dx <= SEARCH; dx += STEP) {
      for (const face of ['right', 'up'] as const) {
        const spot: CarState = { x: Math.round(player.x) + dx, y: Math.round(player.y) + dy, face, speed: 0 };
        const box = footBox(model, face, spot);
        const gap = distanceToBox(player, box);
        if (gap >= CALL_MIN_GAP && gap <= CALL_REACH) found.push({ spot, box, gap, far: Math.hypot(dx, dy) });
      }
    }
  }
  found.sort((a, b) => a.gap - b.gap || a.far - b.far);
  const hit = found.find(({ box }) => !taken.some((t) => overlaps(t, box)) && openGround(map, solids, houses, box) && inSight(map, solids, player, box));
  return hit?.spot ?? null;
}
