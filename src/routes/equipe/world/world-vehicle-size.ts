import type { Box } from './world-collision';
import type { Pt } from './world-v2-check';
import type { VehicleFace, VehicleModel } from './world-traffic';

export const VEHICLE_FRAME = 96;
// Mirrors `foot` in public/world/v2/vehicles.json: [length, depth] seen from the side, [width, length] from an end.
export const VEHICLE_FOOT: Record<VehicleModel, { side: [number, number]; end: [number, number] }> = {
  hatch: { side: [64, 22], end: [28, 56] },
  van: { side: [70, 22], end: [30, 60] },
  bus: { side: [90, 24], end: [30, 82] },
  taxi: { side: [66, 22], end: [28, 58] },
  truck: { side: [86, 24], end: [30, 80] },
  motorbike: { side: [44, 12], end: [10, 36] },
};

export const isSideways = (face: VehicleFace): boolean => face === 'left' || face === 'right';

export function footBox(model: VehicleModel, face: VehicleFace, at: Pt): Box {
  const [w, h] = VEHICLE_FOOT[model][isSideways(face) ? 'side' : 'end'];
  return { x: at.x - w / 2, y: at.y - h / 2, w, h };
}

// Bottom-centre anchor of the sprite for a vehicle whose footprint centre is `at`.
export const spriteBase = (model: VehicleModel, face: VehicleFace, at: Pt): Pt => ({ x: at.x, y: at.y + footBox(model, face, at).h / 2 });
