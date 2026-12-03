import { describe, it, expect } from 'vitest';
import raw from '../../../../public/world/v2/world.tmj?raw';
import { objects, propsOf, rectOf, type V2Map } from './world-v2-check';
import { footBox } from './world-vehicle-size';
import {
  MAX_VEHICLES, MIN_VEHICLES, VEHICLE_SPEED, buildRoadGraph, createTraffic, findCycle, mulberry32, stepTraffic, type Traffic,
} from './world-traffic';

const map = JSON.parse(raw) as V2Map;
const rects = objects(map, 'zones').filter((o) => propsOf(o).kind === 'road').map((o) => rectOf(map, o));
const graph = buildRoadGraph(rects, map.tilewidth);
const heldNodes = (t: Traffic): number[] => [...t.holders.keys()];
const run = (t: Traffic, ms: number, speed = 1, walkers: { x: number; y: number }[] = []) => {
  let last = stepTraffic(t, 0, speed, walkers);
  for (let e = 0; e < ms; e += 50) last = stepTraffic(t, 50, speed, walkers);
  return last;
};

describe('road graph', () => {
  it('has nodes joined into a connected network from the map road rects', () => {
    expect(rects.length).toBeGreaterThan(5);
    expect(graph.nodes.length).toBeGreaterThan(50);
    for (const [i, ns] of graph.adj.entries()) for (const n of ns) expect(graph.adj[n]).toContain(i);
  });

  it('closes loops: a found cycle returns to its first node through adjacent nodes', () => {
    const rng = mulberry32(3);
    const start = createTraffic(graph, 3, 8).vehicles[0]!.cycle[0]!;
    const cycle = findCycle(graph, start, rng)!;
    expect(cycle.length).toBeGreaterThanOrEqual(6);
    expect(new Set(cycle).size).toBe(cycle.length);
    cycle.forEach((n, k) => expect(graph.adj[n]).toContain(cycle[(k + 1) % cycle.length]));
  });

  it('vehicles come back to their starting spot after a full lap', () => {
    const t = createTraffic(graph, 7, 8);
    const v = t.vehicles[0]!;
    const start = v.cycle[v.i];
    let lap = 0;
    for (let k = 1; k < v.cycle.length; k++) {
      const a = graph.nodes[v.cycle[k - 1]!]!;
      const b = graph.nodes[v.cycle[k]!]!;
      lap += Math.hypot(a.x - b.x, a.y - b.y);
    }
    const c = graph.nodes[v.cycle[v.cycle.length - 1]!]!;
    const d = graph.nodes[v.cycle[0]!]!;
    lap += Math.hypot(c.x - d.x, c.y - d.y);
    const solo = createTraffic(graph, 7, 8);
    solo.vehicles.splice(1);
    solo.holders.clear();
    solo.holders.set(solo.vehicles[0]!.cycle[solo.vehicles[0]!.i]!, 0);
    run(solo, (lap / VEHICLE_SPEED) * 1000 + 100);
    const w = solo.vehicles[0]!;
    expect(w.cycle[w.i]).toBe(start);
  });
});

describe('spawn', () => {
  it('keeps the count between 8 and 14', () => {
    for (const asked of [0, 3, 8, 11, 14, 50]) {
      const n = createTraffic(graph, 5, asked).vehicles.length;
      expect(n).toBeGreaterThanOrEqual(MIN_VEHICLES);
      expect(n).toBeLessThanOrEqual(MAX_VEHICLES);
    }
  });

  it('is deterministic for a seed', () => {
    const a = run(createTraffic(graph, 9), 4000);
    const b = run(createTraffic(graph, 9), 4000);
    expect(a).toEqual(b);
    expect(run(createTraffic(graph, 10), 4000)).not.toEqual(a);
  });

  it('never puts two vehicles on one node', () => {
    const t = createTraffic(graph, 11, 14);
    expect(new Set(heldNodes(t)).size).toBe(t.vehicles.length);
    for (let k = 0; k < 400; k++) {
      stepTraffic(t, 50, 4, []);
      expect(new Set(heldNodes(t)).size).toBe(t.vehicles.length);
      const spots = t.vehicles.filter((v) => v.t === 0).map((v) => v.cycle[v.i]);
      expect(new Set(spots).size).toBe(spots.length);
    }
  });
});

describe('behaviour', () => {
  it('stops for a pedestrian on the road ahead and resumes when it leaves', () => {
    const t = createTraffic(graph, 4, 8);
    const first = stepTraffic(t, 0, 1, [])[0]!;
    const v = t.vehicles[0]!;
    const next = graph.nodes[v.cycle[(v.i + 1) % v.cycle.length]!]!;
    const here = graph.nodes[v.cycle[v.i]!]!;
    const dir = { x: Math.sign(next.x - here.x), y: Math.sign(next.y - here.y) };
    const walker = { x: first.x + dir.x * 20, y: first.y + dir.y * 20 };
    const blocked = stepTraffic(t, 200, 1, [walker]);
    expect(blocked[0]!.moving).toBe(false);
    expect(blocked[0]!.x).toBeCloseTo(first.x);
    expect(blocked[0]!.y).toBeCloseTo(first.y);
    const freed = run(t, 500, 1, []);
    expect(freed[0]!.moving || freed[0]!.x !== first.x || freed[0]!.y !== first.y).toBe(true);
  });

  it('ignores pedestrians away from its lane', () => {
    const t = createTraffic(graph, 4, 8);
    const first = stepTraffic(t, 0, 1, [])[0]!;
    const far = stepTraffic(t, 100, 1, [{ x: first.x + 500, y: first.y + 500 }]);
    expect(far[0]!.moving).toBe(true);
  });

  it('travels proportionally to the world speed', () => {
    const dist = (speed: number): number => {
      const t = createTraffic(graph, 6, 8);
      t.vehicles.splice(1);
      t.holders.clear();
      t.holders.set(t.vehicles[0]!.cycle[t.vehicles[0]!.i]!, 0);
      const a = stepTraffic(t, 0, speed, [])[0]!;
      const b = stepTraffic(t, 100, speed, [])[0]!;
      return Math.hypot(b.x - a.x, b.y - a.y);
    };
    expect(dist(1)).toBeCloseTo(VEHICLE_SPEED * 0.1, 3);
    expect(dist(2)).toBeCloseTo(2 * dist(1), 3);
    expect(dist(0.5)).toBeCloseTo(dist(1) / 2, 3);
  });

  it('animates the wheels between two frames while moving', () => {
    const t = createTraffic(graph, 6, 8);
    const seen = new Set<number>();
    for (let k = 0; k < 40; k++) seen.add(stepTraffic(t, 50, 1, [])[0]!.wheel);
    expect(seen).toEqual(new Set([0, 1]));
  });

  it('keeps moving over a long run without gridlock', () => {
    const t = createTraffic(graph, 12, 14);
    run(t, 60_000, 4);
    const before = t.vehicles.map((v) => v.odo);
    run(t, 10_000, 4);
    expect(t.vehicles.filter((v, i) => v.odo > before[i]!).length).toBeGreaterThan(t.vehicles.length / 2);
  });

  it('reports the obstacle holding traffic', () => {
    const t = createTraffic(graph, 6, 8);
    t.vehicles.splice(1);
    t.holders.clear();
    t.holders.set(t.vehicles[0]!.cycle[t.vehicles[0]!.i]!, 0);
    const first = stepTraffic(t, 0, 1, [])[0]!;
    const ahead = { left: [-70, 0], right: [70, 0], up: [0, -70], down: [0, 70] }[first.face];
    const car = footBox('hatch', first.face, { x: first.x + ahead[0]!, y: first.y + ahead[1]! });
    for (let k = 0; k < 20; k++) stepTraffic(t, 50, 1, [], [car]);
    expect(t.blockers.has(car)).toBe(true);
    stepTraffic(t, 50, 1, []);
    expect(t.blockers.size).toBe(0);
  });

  it('lets crossing traffic through a queue stuck behind an obstacle', () => {
    const cross = { nodes: [{ x: 0, y: 100 }, { x: 400, y: 100 }, { x: 216, y: 0 }, { x: 216, y: 400 }], adj: [[1], [0], [3], [2]] };
    const t = createTraffic(graph, 6, 8);
    const base = { ...t.vehicles[0]!, model: 'hatch' as const };
    t.graph = cross;
    t.vehicles = [{ ...base, id: 0, cycle: [0, 1], i: 0, t: 200 }, { ...base, id: 1, cycle: [2, 3], i: 0, t: 70 }];
    t.holders = new Map([[1, 0], [3, 1]]);
    const car = footBox('hatch', 'right', { x: 270, y: 116 });
    for (let k = 0; k < 140; k++) stepTraffic(t, 50, 1, [], [car]);
    expect(t.vehicles[0]!.t).toBe(200);
    expect(t.vehicles[1]!.t).toBeGreaterThan(150);
  });

  it('queues behind the car of the player and never drives through it', () => {
    const t = createTraffic(graph, 6, 8);
    t.vehicles.splice(1);
    t.holders.clear();
    t.holders.set(t.vehicles[0]!.cycle[t.vehicles[0]!.i]!, 0);
    const first = stepTraffic(t, 0, 1, [])[0]!;
    const ahead = { left: [-70, 0], right: [70, 0], up: [0, -70], down: [0, 70] }[first.face];
    const car = footBox('hatch', first.face, { x: first.x + ahead[0]!, y: first.y + ahead[1]! });
    let last = first;
    for (let k = 0; k < 300; k++) last = stepTraffic(t, 50, 1, [], [car])[0]!;
    expect(last.moving).toBe(false);
    expect(Math.hypot(last.x - first.x, last.y - first.y)).toBeLessThan(70);
  });
});
