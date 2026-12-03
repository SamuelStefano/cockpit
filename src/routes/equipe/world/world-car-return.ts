import { FOOT_H, FOOT_HALF_W, type Box } from './world-collision';
import type { CarState } from './world-drive';
import type { VehicleModel } from './world-traffic';
import type { Pt } from './world-v2-check';
import { VEHICLE_FRAME, footBox } from './world-vehicle-size';

export const ABANDON_MS = 4000;

export const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export const footArea = (p: Pt): Box => ({ x: p.x - FOOT_HALF_W, y: p.y - FOOT_H, w: FOOT_HALF_W * 2, h: FOOT_H });

const offCamera = (b: Box, view: Box): boolean =>
  !overlaps(b, { x: view.x - VEHICLE_FRAME, y: view.y - VEHICLE_FRAME, w: view.w + VEHICLE_FRAME * 2, h: view.h + VEHICLE_FRAME * 2 });

// A car that keeps holding traffic goes back to a free parking spot, only while neither end is on camera.
export function reclaimCar(
  car: { model: VehicleModel; box: Box; blockedMs: number },
  blocking: boolean,
  dtMs: number,
  view: Box,
  homes: readonly CarState[],
  others: readonly Box[],
): { blockedMs: number; spot: CarState | null } {
  if (!blocking) return { blockedMs: 0, spot: null };
  const blockedMs = car.blockedMs + dtMs;
  if (blockedMs < ABANDON_MS || !offCamera(car.box, view)) return { blockedMs, spot: null };
  const spot = homes.find((h) => {
    const b = footBox(car.model, h.face, h);
    return offCamera(b, view) && !others.some((o) => overlaps(b, o));
  });
  return spot ? { blockedMs: 0, spot } : { blockedMs, spot: null };
}
