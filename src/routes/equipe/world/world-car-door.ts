import type { Box, Solids } from './world-collision';
import type { VehicleFace } from './world-traffic';
import type { Pt, V2Map } from './world-v2-check';

export const ENTER_REACH = 26;
const EXIT_GAPS = [8, 16, 28, 40];
export const NO_ROOM_MS = 1500;

export const carPrompt = (driving: boolean, now: number, noRoomUntil: number): string =>
  !driving ? 'E · Dirigir' : now < noRoomUntil ? 'sem espaço para sair' : 'E · Sair do carro';

export const distanceToBox = (p: Pt, b: Box): number => Math.hypot(Math.max(b.x - p.x, 0, p.x - b.x - b.w), Math.max(b.y - p.y, 0, p.y - b.y - b.h));

export function nearestBox(p: Pt, boxes: readonly Box[], reach = ENTER_REACH): number {
  let best = -1;
  let bestD = reach;
  boxes.forEach((b, i) => {
    const d = distanceToBox(p, b);
    if (d <= bestD) { best = i; bestD = d; }
  });
  return best;
}

// (x, y) of the result is where the avatar's feet land: driver side first, then the other side, rear and front.
export function exitSpot(car: Box, face: VehicleFace, free: (p: Pt) => boolean): Pt | null {
  const cx = car.x + car.w / 2;
  const cy = car.y + car.h / 2;
  for (const gap of EXIT_GAPS) {
    const at: Record<VehicleFace, Pt> = {
      left: { x: car.x - gap, y: cy + 3 },
      right: { x: car.x + car.w + gap, y: cy + 3 },
      up: { x: cx, y: car.y - gap },
      down: { x: cx, y: car.y + car.h + gap },
    };
    const order: Record<VehicleFace, VehicleFace[]> = {
      right: ['up', 'down', 'left', 'right'],
      left: ['down', 'up', 'right', 'left'],
      up: ['left', 'right', 'down', 'up'],
      down: ['right', 'left', 'up', 'down'],
    };
    for (const side of order[face]) if (free(at[side])) return at[side];
  }
  return null;
}

function cellsOf(m: V2Map, b: Box): number[] {
  const out: number[] = [];
  for (let ty = Math.floor(b.y / m.tileheight); ty <= Math.floor((b.y + b.h - 0.001) / m.tileheight); ty++) {
    for (let tx = Math.floor(b.x / m.tilewidth); tx <= Math.floor((b.x + b.w - 0.001) / m.tilewidth); tx++) out.push(ty * m.width + tx);
  }
  return out;
}

export function addSolid(m: V2Map, solids: Solids, b: Box): void {
  for (const i of cellsOf(m, b)) solids[i] = [...(solids[i] ?? []), b];
}

export function removeSolid(m: V2Map, solids: Solids, b: Box): void {
  for (const i of cellsOf(m, b)) solids[i] = (solids[i] ?? []).filter((s) => s !== b);
}
