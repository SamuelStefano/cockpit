import { objects, propsOf, type Pt, type V2Map } from './world-v2-check';
import { groundProps, type Face4 } from './world-v2-layout';

export interface FishingSpot { face: Face4; x: number; y: number }

const PROBES = [16, 28, 40, 52];
const FOUNTAIN_REACH = 28;
const FOUNTAIN_INSET = 22;
const DIRS: Record<Face4, Pt> = { down: { x: 0, y: 1 }, up: { x: 0, y: -1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

const isWater = (m: V2Map, x: number, y: number): boolean => groundProps(m, x, y)?.surface === 'water';

const faceOf = (dx: number, dy: number): Face4 => (Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down'));

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

function fountainSpot(m: V2Map, from: Pt): FishingSpot | null {
  for (const o of objects(m)) {
    if (propsOf(o).kind !== 'fountain') continue;
    const dx = clamp(from.x, o.x, o.x + o.width) - from.x;
    const dy = clamp(from.y, o.y, o.y + o.height) - from.y;
    if (Math.hypot(dx, dy) > FOUNTAIN_REACH) continue;
    const x = clamp(from.x, o.x + FOUNTAIN_INSET, o.x + o.width - FOUNTAIN_INSET);
    const y = clamp(from.y, o.y + FOUNTAIN_INSET, o.y + o.height - FOUNTAIN_INSET);
    return { x, y, face: faceOf(x - from.x, y - from.y) };
  }
  return null;
}

export function fishingSpot(m: V2Map, from: Pt, facing: Face4): FishingSpot | null {
  const order = [facing, ...(Object.keys(DIRS) as Face4[]).filter((f) => f !== facing)];
  for (const face of order) {
    const d = DIRS[face];
    const at = (r: number): Pt => ({ x: from.x + d.x * r, y: from.y - 4 + d.y * r });
    const hit = PROBES.find((r) => isWater(m, at(r).x, at(r).y));
    if (hit === undefined) continue;
    const far = at(hit + 24);
    return { face, ...(isWater(m, far.x, far.y) ? far : at(hit + 4)) };
  }
  return fountainSpot(m, from);
}
