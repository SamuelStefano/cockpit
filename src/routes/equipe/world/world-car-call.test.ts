import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CALL_MODEL, CALL_REACH, TRAFFIC_CLEAR, findCallSpot, houseAreas, openGround, type CallScene } from './world-car-call';
import { buildSolids, type Box, type Solids } from './world-collision';
import { addSolid, distanceToBox } from './world-car-door';
import { footArea, overlaps } from './world-car-return';
import { PlayerCars, type PlayerCarsHost } from './world-player-cars';
import { roadTiles, boxOnRoad } from './world-road-mask';
import { footBox } from './world-vehicle-size';
import type { Pt, V2Map } from './world-v2-check';
import { buildLayout, depthsFor, standPoint } from './world-v2-layout';

const field = (): V2Map => ({ width: 20, height: 20, tilewidth: 32, tileheight: 32, tilesets: [], layers: [] });
const player: Pt = { x: 320, y: 320 };
const scene = (patch: Partial<CallScene> = {}): CallScene => ({ map: field(), solids: [], houses: [], player, people: [], traffic: [], ...patch });
const boxAt = (s: CallScene): Box | null => {
  const spot = findCallSpot(CALL_MODEL, s);
  return spot && footBox(CALL_MODEL, spot.face, spot);
};
const walled = (map: V2Map, ...boxes: Box[]): Solids => {
  const solids: Solids = [];
  for (const b of boxes) addSolid(map, solids, b);
  return solids;
};

describe('calling the car', () => {
  it('appears right next to the player without covering them', () => {
    const box = boxAt(scene())!;
    expect(distanceToBox(player, box)).toBeLessThanOrEqual(CALL_REACH);
    expect(overlaps(box, footArea(player))).toBe(false);
  });

  it('never lands on a person', () => {
    const people = [{ x: 370, y: 320 }, { x: 270, y: 320 }];
    const box = boxAt(scene({ people }))!;
    for (const p of people) expect(overlaps(box, footArea(p))).toBe(false);
  });

  it('never lands on a house or a solid', () => {
    const map = field();
    const house = { x: 330, y: 200, w: 200, h: 130 };
    const wall = { x: 100, y: 200, w: 210, h: 130 };
    const box = boxAt(scene({ map, houses: [house], solids: walled(map, wall) }))!;
    expect(overlaps(box, house)).toBe(false);
    expect(overlaps(box, wall)).toBe(false);
  });

  it('keeps clear of moving traffic', () => {
    const car = footBox('van', 'right', { x: 400, y: 320 });
    const box = boxAt(scene({ traffic: [car] }))!;
    expect(overlaps(box, { x: car.x - TRAFFIC_CLEAR, y: car.y - TRAFFIC_CLEAR, w: car.w + TRAFFIC_CLEAR * 2, h: car.h + TRAFFIC_CLEAR * 2 })).toBe(false);
  });

  it('does not appear across a wall from a boxed-in player', () => {
    const map = field();
    const solids = walled(map, { x: 288, y: 288, w: 64, h: 8 }, { x: 288, y: 336, w: 64, h: 8 }, { x: 288, y: 288, w: 8, h: 56 }, { x: 344, y: 288, w: 8, h: 56 });
    expect(findCallSpot(CALL_MODEL, scene({ map, solids }))).toBeNull();
  });

  it('reports no spot when everything around is a house', () => {
    expect(findCallSpot(CALL_MODEL, scene({ houses: [{ x: 0, y: 0, w: 640, h: 640 }] }))).toBeNull();
  });

  it('stays inside the map', () => {
    const box = boxAt(scene({ player: { x: 8, y: 8 } }))!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
  });
});

const city = JSON.parse(readFileSync('public/world/v2/world.tmj', 'utf8')) as V2Map;

describe('own car in the village', () => {
  it('can be called at the avatar spawn on open ground that is not road', () => {
    const layout = buildLayout(city);
    const at = standPoint(city, layout.spawn);
    const solids = buildSolids(city);
    const houses = houseAreas(city);
    const spot = findCallSpot(CALL_MODEL, { map: city, solids, houses, player: at, people: [], traffic: [] })!;
    const box = footBox(CALL_MODEL, spot.face, spot);
    expect(openGround(city, solids, houses, box)).toBe(true);
    expect(boxOnRoad(city, roadTiles(city), box)).toBe(false);
  });

  const world = (map: V2Map = field()) => {
    const sprites: unknown[] = [];
    const sprite = () => {
      const s = { displayHeight: 96, setOrigin: () => s, setFrame: () => s, setPosition: () => s, setDepth: () => s };
      sprites.push(s);
      return s;
    };
    const avatar = { x: 320, y: 320, setVisible: () => avatar, setPosition: (x: number, y: number) => { avatar.x = x; avatar.y = y; return avatar; } };
    const solids: Solids = [];
    const time = { now: 1000 };
    const host = {
      scene: { time, add: { sprite }, input: { pointer1: { isDown: false }, mousePointer: { isDown: false } } },
      map, solids, reach: new Set(Array.from({ length: map.width * map.height }, (_, i) => i)), depths: depthsFor(map),
      avatar, avatarLabel: { setVisible: () => undefined }, prompt: {}, texture: 'v', rows: {},
    } as unknown as PlayerCarsHost;
    return { cars: new PlayerCars(host), avatar, solids, sprites, time, map };
  };
  const drive = (w: ReturnType<typeof world>, vx: number, vy: number, steps: number) => {
    for (let i = 0; i < steps; i++) w.cars.drive(50, { vx, vy }, true, [], []);
  };

  it('moves the same car when called again, never duplicating it', () => {
    const w = world();
    w.cars.call([], []);
    w.avatar.setPosition(120, 500);
    w.cars.call([], []);
    expect(w.cars.footprints()).toHaveLength(1);
    expect(w.sprites).toHaveLength(1);
    expect(distanceToBox(w.avatar, w.cars.footprints()[0]!)).toBeLessThanOrEqual(CALL_REACH);
    expect(new Set(w.solids.flatMap((s) => s ?? []))).toEqual(new Set(w.cars.footprints()));
  });

  it('leaves the car where it was and says so when there is no room', () => {
    const w = world();
    w.cars.call([], []);
    const before = w.cars.footprints()[0]!;
    w.cars.call([], [{ x: 0, y: 0, w: 640, h: 640 }]);
    expect(w.cars.footprints()).toEqual([before]);
    expect(w.solids.flatMap((s) => s ?? [])).toContain(before);
    expect(w.cars.callFailed).toBe(true);
  });

  it('drives off road and stops at a solid', () => {
    const w = world();
    w.cars.call([], []);
    expect(w.cars.interact()).toBe(true);
    const wall = { x: 500, y: 0, w: 32, h: 640 };
    addSolid(w.map, w.solids, wall);
    const start = w.avatar.x;
    drive(w, 1, 0, 80);
    expect(w.avatar.x).toBeGreaterThan(start);
    expect(overlaps(w.cars.footprints()[0]!, { ...wall, x: wall.x + 8 })).toBe(false);
    expect(w.avatar.x).toBeLessThan(wall.x);
  });

  it('ignores a call while driving', () => {
    const w = world();
    w.cars.call([], []);
    w.cars.interact();
    const before = w.cars.footprints()[0];
    w.cars.call([], []);
    expect(w.cars.driving).toBe(true);
    expect(w.cars.footprints()).toEqual([before]);
  });
});
