import type { Box } from './world-collision';
import { VEHICLE_FOOT, footBox, isSideways } from './world-vehicle-size';
import type { VehicleFace, VehicleModel } from './world-traffic';

export const DRIVE_MAX = 220;
export const DRIVE_ACCEL = 240;
export const DRIVE_BRAKE = 520;
export const DRIVE_FRICTION = 190;
export const TURN_KEEP = 0.65;
export const TURN_SNAP = 28;
export const TURN_ROOM = 64;
const MAX_STEP_MS = 50;
const SUB_PX = 2;

export interface CarState { x: number; y: number; face: VehicleFace; speed: number }
export interface DriveInput { vx: number; vy: number }
export type Fits = (box: Box) => boolean;

const DIR: Record<VehicleFace, [number, number]> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
const OPPOSITE: Record<VehicleFace, VehicleFace> = { left: 'right', right: 'left', up: 'down', down: 'up' };

// Narrower than the art, so corners are forgiving.
export function driveBox(model: VehicleModel, face: VehicleFace, x: number, y: number): Box {
  const side = isSideways(face);
  const length = (side ? VEHICLE_FOOT[model].side[0] : VEHICLE_FOOT[model].end[1]) - 12;
  const w = side ? length : 20;
  const h = side ? 14 : length;
  return { x: x - w / 2, y: y - h / 2, w, h };
}

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const centre = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const apart = (a: Box, b: Box): number => Math.hypot(centre(a).x - centre(b).x, centre(a).y - centre(b).y);

// A car already overlapping another may still move away from it, so it never gets stuck.
// With people under both ends, leaving any one of them is enough.
export function avoidCars(model: VehicleModel, car: CarState, others: readonly Box[], fits: Fits, people: readonly Box[] = []): Fits {
  const now = footBox(model, car.face, car);
  const under = people.filter((p) => overlaps(now, p));
  const clear = people.filter((p) => !overlaps(now, p));
  return (b) => {
    if (!fits(b)) return false;
    const next = footBox(model, b.w > b.h ? 'right' : 'up', centre(b));
    const leaves = (o: Box): boolean => !overlaps(next, o) || apart(next, o) >= apart(now, o);
    return others.every((o) => !overlaps(next, o) || (overlaps(now, o) && leaves(o)))
      && clear.every((p) => !overlaps(next, p))
      && (under.length === 0 || under.some(leaves));
  };
}

const wanted = (i: DriveInput): VehicleFace[] => {
  const out: VehicleFace[] = [];
  if (i.vx > 0.35) out.push('right');
  if (i.vx < -0.35) out.push('left');
  if (i.vy > 0.35) out.push('down');
  if (i.vy < -0.35) out.push('up');
  return out;
};

function turned(model: VehicleModel, c: CarState, face: VehicleFace, fits: Fits): CarState | null {
  const [hx, hy] = DIR[c.face];
  for (let d = 0; d <= TURN_SNAP; d += SUB_PX) {
    for (const along of d === 0 ? [0] : [d, -d]) {
      for (let s = 0; s <= TURN_SNAP; s += SUB_PX) {
        for (const across of s === 0 ? [0] : [s, -s]) {
          const x = c.x + hx * along - hy * across;
          const y = c.y + hy * along + hx * across;
          const side = isSideways(face);
          const ahead = driveBox(model, face, side ? c.x + DIR[face][0] * TURN_ROOM : x, side ? y : c.y + DIR[face][1] * TURN_ROOM);
          if (fits(driveBox(model, face, x, y)) && fits(ahead)) return { x, y, face, speed: c.speed * TURN_KEEP };
        }
      }
    }
  }
  return null;
}

export function stepCar(model: VehicleModel, car: CarState, input: DriveInput, dtMs: number, fits: Fits): CarState {
  const dt = Math.min(MAX_STEP_MS, Math.max(0, dtMs)) / 1000;
  const keys = wanted(input);
  let c = { ...car };
  // With two keys held the car only turns once the road ahead ends, so it does not flip back and forth.
  const open = keys.includes(c.face) && fits(driveBox(model, c.face, c.x + DIR[c.face][0] * TURN_ROOM, c.y + DIR[c.face][1] * TURN_ROOM));
  const turn = open ? undefined : keys.find((f) => isSideways(f) !== isSideways(c.face));
  const next = turn ? turned(model, c, turn, fits) : null;
  if (next) c = next;
  if (keys.includes(c.face)) c.speed = Math.min(DRIVE_MAX, c.speed + DRIVE_ACCEL * dt);
  else if (keys.includes(OPPOSITE[c.face])) {
    c.speed = Math.max(0, c.speed - DRIVE_BRAKE * dt);
    if (c.speed === 0) {
      const back = OPPOSITE[c.face];
      if (fits(driveBox(model, back, c.x, c.y))) c.face = back;
    }
  } else if (keys.length > 0 && c.speed > 0) c.speed = Math.min(DRIVE_MAX, c.speed + DRIVE_ACCEL * dt);
  else c.speed = Math.max(0, c.speed - DRIVE_FRICTION * dt);

  const [hx, hy] = DIR[c.face];
  let left = c.speed * dt;
  while (left > 1e-6) {
    const step = Math.min(SUB_PX, left);
    left -= step;
    const slide = [0, 1, -1].find((s) => fits(driveBox(model, c.face, c.x + hx * step - hy * s, c.y + hy * step + hx * s)));
    if (slide === undefined) { c.speed = 0; break; }
    c.x += hx * step - hy * slide;
    c.y += hy * step + hx * slide;
  }
  return c;
}
