import type { Pt, V2Map } from './world-v2-check';
import { seatPoint, tileAt, type Face4, type V2Layout } from './world-v2-layout';

export interface PlayerSeat { tile: Pt; x: number; y: number; face: Face4 }

export const SIT_REACH = 44;
const TAP_RADIUS = 18;

export function playerSeats(l: V2Layout): PlayerSeat[] {
  return [...l.benches, ...l.desks, ...l.chairs].map((s) => ({ tile: s.tile, face: s.face, ...seatPoint(l.map, s.tile, true) }));
}

export const seatTaken = (seat: PlayerSeat, taken: readonly Pt[]): boolean => taken.some((t) => t.x === seat.tile.x && t.y === seat.tile.y);

export function nearestSeat(m: V2Map, from: Pt, seats: readonly PlayerSeat[], taken: readonly Pt[], reach = SIT_REACH): PlayerSeat | null {
  const at = tileAt(m, from.x, from.y - 1);
  let best: PlayerSeat | null = null;
  let bestD = reach;
  for (const s of seats) {
    // adjacent tiles only, so a seat behind a wall is never offered
    if (Math.abs(s.tile.x - at.x) > 1 || Math.abs(s.tile.y - at.y) > 1 || seatTaken(s, taken)) continue;
    const d = Math.hypot(s.x - from.x, s.y - from.y);
    if (d <= bestD) { best = s; bestD = d; }
  }
  return best;
}

export const onSeat = (p: Pt, s: PlayerSeat): boolean => Math.hypot(p.x - s.x, p.y - (s.y - 10)) <= TAP_RADIUS;
