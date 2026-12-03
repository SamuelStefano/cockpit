import { objects, propsOf, tileOf, type Pt, type V2Map } from './world-v2-check';
import { tileAt } from './world-v2-layout';

export const PC_LIFT = 21;
const PC_SIZE = 32;
export const PC_REACH = 56;

export interface WorldPc { tile: Pt; x: number; y: number; w: number; h: number }

export function readPcs(m: V2Map): WorldPc[] {
  return objects(m).filter((o) => propsOf(o).kind === 'pc').map((o) => {
    const tile = tileOf(m, o);
    return { tile, x: tile.x * m.tilewidth, y: tile.y * m.tileheight - PC_LIFT, w: PC_SIZE, h: PC_SIZE };
  });
}

export const pcDistance = (from: Pt, pc: WorldPc): number => Math.hypot(pc.x + pc.w / 2 - from.x, pc.y + pc.h - from.y);

export function nearestPc(m: V2Map, from: Pt, pcs: readonly WorldPc[], reach = PC_REACH): WorldPc | null {
  const at = tileAt(m, from.x, from.y - 1);
  let best: WorldPc | null = null;
  let bestD = reach;
  for (const pc of pcs) {
    // adjacent tiles only, so a computer behind a wall is never offered
    if (Math.abs(pc.tile.x - at.x) > 1 || Math.abs(pc.tile.y - at.y) > 1) continue;
    const d = pcDistance(from, pc);
    if (d <= bestD) { best = pc; bestD = d; }
  }
  return best;
}

export const pcAt = (p: Pt, pcs: readonly WorldPc[]): WorldPc | null =>
  pcs.find((pc) => p.x >= pc.x && p.x < pc.x + pc.w && p.y >= pc.y && p.y < pc.y + pc.h) ?? null;
