import { describe, it, expect } from 'vitest';
import type { Box } from './world-collision';
import { footBox } from './world-vehicle-size';
import { DRIVE_MAX, avoidCars, driveBox, stepCar, type CarState, type DriveInput, type Fits } from './world-drive';

const inside = (r: Box) => (b: Box): boolean => b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h;
const across = inside({ x: 0, y: 0, w: 2000, h: 96 });
const down = inside({ x: 500, y: 0, w: 64, h: 800 });
const crossing: Fits = (b) => across(b) || down(b);
const run = (c: CarState, input: DriveInput, ms: number, fits: Fits = crossing): CarState => {
  let s = c;
  for (let t = 0; t < ms; t += 16) s = stepCar('hatch', s, input, 16, fits);
  return s;
};
const start: CarState = { x: 100, y: 48, face: 'right', speed: 0 };

describe('driving', () => {
  it('accelerates up to the top speed and coasts to a stop', () => {
    const early = run(start, { vx: 1, vy: 0 }, 200);
    const later = run(start, { vx: 1, vy: 0 }, 1500);
    expect(early.speed).toBeGreaterThan(0);
    expect(early.speed).toBeLessThan(later.speed);
    expect(later.speed).toBe(DRIVE_MAX);
    expect(run(later, { vx: 0, vy: 0 }, 2000).speed).toBe(0);
  });

  it('never leaves the road', () => {
    const end = run(start, { vx: 1, vy: 0 }, 15000);
    expect(end.speed).toBe(0);
    expect(crossing(driveBox('hatch', end.face, end.x, end.y))).toBe(true);
    expect(end.x).toBeLessThanOrEqual(2000 - 26);
  });

  it('turns only once the side street is reachable', () => {
    const early = run(start, { vx: 1, vy: 0 }, 300);
    expect(run(early, { vx: 0, vy: 1 }, 100).face).toBe('right');
    const turned = run(run(start, { vx: 1, vy: 0 }, 900), { vx: 0, vy: 1 }, 3000);
    expect(turned.face).toBe('down');
    expect(turned.y).toBeGreaterThan(200);
    expect(down(driveBox('hatch', turned.face, turned.x, turned.y))).toBe(true);
  });

  it('brakes before heading back', () => {
    const fast = run(start, { vx: 1, vy: 0 }, 800);
    const braking = run(fast, { vx: -1, vy: 0 }, 100);
    expect(braking.face).toBe('right');
    expect(braking.speed).toBeLessThan(fast.speed);
    expect(run(fast, { vx: -1, vy: 0 }, 1500).face).toBe('left');
  });

  it('does not start moving on a turn it cannot make', () => {
    expect(run(start, { vx: 0, vy: 1 }, 500, inside({ x: 0, y: 30, w: 400, h: 36 }))).toEqual(start);
  });
});

describe('npc cars', () => {
  const drive = (from: CarState, input: DriveInput, ms: number, others: Box[]): CarState => {
    let s = from;
    for (let t = 0; t < ms; t += 16) s = stepCar('hatch', s, input, 16, avoidCars('hatch', s, others, crossing));
    return s;
  };
  const npc = footBox('van', 'left', { x: 300, y: 48 });

  it('stops short of a car ahead and can still reverse', () => {
    const hit = drive(start, { vx: 1, vy: 0 }, 3000, [npc]);
    expect(hit.x + 32).toBeLessThanOrEqual(npc.x);
    expect(hit.x + 32).toBeGreaterThan(npc.x - 3);
    expect(drive(hit, { vx: -1, vy: 0 }, 800, [npc]).x).toBeLessThan(hit.x - 20);
  });

  it('can back out of an overlap but not push deeper', () => {
    const inside: CarState = { ...start, x: 260 };
    expect(drive(inside, { vx: 1, vy: 0 }, 500, [npc]).x).toBe(inside.x);
    expect(drive(inside, { vx: -1, vy: 0 }, 800, [npc]).x).toBeLessThan(inside.x - 20);
  });
});

describe('people on foot', () => {
  const drive = (from: CarState, input: DriveInput, ms: number, people: Box[]): CarState => {
    let s = from;
    for (let t = 0; t < ms; t += 16) s = stepCar('hatch', s, input, 16, avoidCars('hatch', s, [], crossing, people));
    return s;
  };
  const person = (x: number): Box => ({ x: x - 6, y: 45, w: 12, h: 6 });

  it('stops short of a person and can still reverse', () => {
    const hit = drive(start, { vx: 1, vy: 0 }, 3000, [person(300)]);
    expect(hit.x + 32).toBeLessThanOrEqual(294);
    expect(hit.x + 32).toBeGreaterThan(291);
    expect(drive(hit, { vx: -1, vy: 0 }, 800, [person(300)]).x).toBeLessThan(hit.x - 20);
  });

  it('backs away from a person already under the car', () => {
    expect(drive(start, { vx: 1, vy: 0 }, 500, [person(120)]).x).toBe(start.x);
    expect(drive(start, { vx: -1, vy: 0 }, 800, [person(120)]).x).toBeLessThan(start.x - 20);
  });

  it('is never pinned by people under both ends', () => {
    expect(drive(start, { vx: -1, vy: 0 }, 800, [person(80), person(120)]).x).toBeLessThan(start.x - 20);
  });
});
