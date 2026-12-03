import type { Box } from './world-collision';
import { objects, propsOf, rectOf, type V2Map } from './world-v2-check';

const DRIVABLE = new Set(['road', 'street', 'parking']);

export function roadTiles(m: V2Map): Set<number> {
  const out = new Set<number>();
  for (const o of objects(m, 'zones')) {
    if (!DRIVABLE.has(String(propsOf(o).kind))) continue;
    const r = rectOf(m, o);
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out.add(y * m.width + x);
  }
  return out;
}

export function boxOnRoad(m: V2Map, road: Set<number>, b: Box): boolean {
  if (b.x < 0 || b.y < 0 || b.x + b.w > m.width * m.tilewidth || b.y + b.h > m.height * m.tileheight) return false;
  for (let ty = Math.floor(b.y / m.tileheight); ty <= Math.floor((b.y + b.h - 0.001) / m.tileheight); ty++) {
    for (let tx = Math.floor(b.x / m.tilewidth); tx <= Math.floor((b.x + b.w - 0.001) / m.tilewidth); tx++) {
      if (!road.has(ty * m.width + tx)) return false;
    }
  }
  return true;
}
