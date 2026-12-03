import type { Box } from './world-collision';
import type { Pt, TileRect } from './world-v2-check';
import { footBox, isSideways } from './world-vehicle-size';

export const VEHICLE_MODELS = ['hatch', 'van', 'bus', 'taxi', 'truck', 'motorbike'] as const;
export type VehicleModel = (typeof VEHICLE_MODELS)[number];
export type VehicleFace = 'left' | 'down' | 'up' | 'right';

export const VEHICLE_SPEED = 110;
export const MIN_VEHICLES = 8;
export const MAX_VEHICLES = 14;
export const LANE_OFFSET = 16;
export const MAX_EDGE = 128;
export const JOIN_TOLERANCE = 64;
export const STOP_AHEAD = 24;
export const STOP_BEHIND = 6;
export const STOP_SIDE = 20;
export const CAR_GAP = 12;
export const GHOST_MS = 1600;
export const SPAWN_SPACING = 130;
export const TURN_BLEND = 28;
export const YIELD_MS = 5000;
export const WHEEL_PX = 7;

export interface RoadGraph { nodes: Pt[]; adj: number[][] }

export interface VehicleState {
  id: number;
  model: VehicleModel;
  x: number;
  y: number;
  face: VehicleFace;
  wheel: 0 | 1;
  moving: boolean;
}

interface Vehicle {
  id: number;
  model: VehicleModel;
  cycle: number[];
  i: number;
  t: number;
  odo: number;
  wait: number;
  stopped: boolean;
  jam: number;
  ghost: number;
  held: boolean;
}

export interface Traffic {
  graph: RoadGraph;
  vehicles: Vehicle[];
  holders: Map<number, number>;
  blockers: Set<Box>;
}

export const mulberry32 = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

interface Span { fixed: number; a: number; b: number; horizontal: boolean; cuts: Set<number> }

function spans(rects: TileRect[], tile: number): Span[] {
  const groups = new Map<string, { fixed: number; horizontal: boolean; ranges: [number, number][] }>();
  for (const r of rects) {
    const horizontal = r.w >= r.h;
    const fixed = horizontal ? (r.y + r.h / 2) * tile : (r.x + r.w / 2) * tile;
    const range: [number, number] = horizontal ? [r.x * tile, (r.x + r.w) * tile] : [r.y * tile, (r.y + r.h) * tile];
    const k = `${horizontal ? 'h' : 'v'}${fixed}`;
    const g = groups.get(k) ?? { fixed, horizontal, ranges: [] };
    g.ranges.push(range);
    groups.set(k, g);
  }
  const out: Span[] = [];
  for (const g of groups.values()) {
    g.ranges.sort((p, q) => p[0] - q[0]);
    let cur: [number, number] | null = null;
    for (const r of g.ranges) {
      if (cur && r[0] <= cur[1]) cur[1] = Math.max(cur[1], r[1]);
      else {
        if (cur) out.push({ fixed: g.fixed, a: cur[0], b: cur[1], horizontal: g.horizontal, cuts: new Set(cur) });
        cur = [r[0], r[1]];
      }
    }
    if (cur) out.push({ fixed: g.fixed, a: cur[0], b: cur[1], horizontal: g.horizontal, cuts: new Set(cur) });
  }
  return out;
}

export function buildRoadGraph(rects: TileRect[], tile: number): RoadGraph {
  const all = spans(rects, tile);
  const hs = all.filter((s) => s.horizontal);
  const vs = all.filter((s) => !s.horizontal);
  for (const h of hs) {
    for (const v of vs) {
      if (v.fixed < h.a - JOIN_TOLERANCE || v.fixed > h.b + JOIN_TOLERANCE) continue;
      if (h.fixed < v.a - JOIN_TOLERANCE || h.fixed > v.b + JOIN_TOLERANCE) continue;
      h.cuts.add(v.fixed);
      v.cuts.add(h.fixed);
    }
  }
  const nodes: Pt[] = [];
  const index = new Map<string, number>();
  const adj: number[][] = [];
  const node = (x: number, y: number): number => {
    const k = `${x},${y}`;
    let n = index.get(k);
    if (n === undefined) { n = nodes.length; index.set(k, n); nodes.push({ x, y }); adj.push([]); }
    return n;
  };
  const link = (p: number, q: number): void => {
    if (p === q || adj[p]!.includes(q)) return;
    adj[p]!.push(q);
    adj[q]!.push(p);
  };
  for (const s of all) {
    const cuts = [...s.cuts].sort((p, q) => p - q);
    const dense: number[] = [];
    cuts.forEach((c, k) => {
      dense.push(c);
      const next = cuts[k + 1];
      if (next === undefined) return;
      const parts = Math.ceil((next - c) / MAX_EDGE);
      for (let j = 1; j < parts; j++) dense.push(Math.round(c + ((next - c) * j) / parts));
    });
    const ids = dense.map((c) => (s.horizontal ? node(c, s.fixed) : node(s.fixed, c)));
    for (let k = 1; k < ids.length; k++) link(ids[k - 1]!, ids[k]!);
  }
  return { nodes, adj };
}

const MIN_CYCLE = 6;
const DFS_BUDGET = 4000;

export function findCycle(g: RoadGraph, start: number, rng: () => number): number[] | null {
  const path = [start];
  const seen = new Set([start]);
  let budget = DFS_BUDGET;
  const shuffled = (a: number[]): number[] => {
    const c = [...a];
    for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [c[i], c[j]] = [c[j]!, c[i]!]; }
    return c;
  };
  const go = (n: number): boolean => {
    if (budget-- <= 0) return false;
    for (const m of shuffled(g.adj[n]!)) {
      if (m === start && path.length >= MIN_CYCLE && path[path.length - 2] !== start) return true;
      if (seen.has(m)) continue;
      seen.add(m);
      path.push(m);
      if (go(m)) return true;
      path.pop();
      seen.delete(m);
    }
    return false;
  };
  return go(start) ? path : null;
}

export function createTraffic(graph: RoadGraph, seed: number, count: number = 11): Traffic {
  const rng = mulberry32(seed);
  const want = Math.max(MIN_VEHICLES, Math.min(MAX_VEHICLES, Math.round(count)));
  const t: Traffic = { graph, vehicles: [], holders: new Map(), blockers: new Set() };
  const ring = graph.nodes.map((_, i) => i).filter((i) => graph.adj[i]!.length >= 2);
  let tries = 0;
  while (t.vehicles.length < want && ring.length > 0 && tries++ < want * 40) {
    const start = ring[Math.floor(rng() * ring.length)]!;
    const cycle = findCycle(graph, start, rng);
    if (!cycle) continue;
    const i = Math.floor(rng() * cycle.length);
    const at = cycle[i]!;
    if (t.holders.has(at)) continue;
    const spot = graph.nodes[at]!;
    if (t.vehicles.some((o) => Math.hypot(graph.nodes[o.cycle[o.i]!]!.x - spot.x, graph.nodes[o.cycle[o.i]!]!.y - spot.y) < SPAWN_SPACING)) continue;
    const id = t.vehicles.length;
    t.holders.set(at, id);
    t.vehicles.push({
      id, model: VEHICLE_MODELS[Math.floor(rng() * VEHICLE_MODELS.length)]!, cycle, i, t: 0, odo: rng() * 100, wait: 0, stopped: false, jam: 0, ghost: 0, held: false,
    });
  }
  return t;
}

const nextOf = (v: Vehicle): number => v.cycle[(v.i + 1) % v.cycle.length]!;

function edge(g: RoadGraph, from: number, to: number): Pt {
  const a = g.nodes[from]!;
  const b = g.nodes[to]!;
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
}

const heading = (g: RoadGraph, v: Vehicle): Pt => edge(g, v.cycle[v.i]!, nextOf(v));

// The lane offset eases from the previous edge into this one, so corners do not teleport.
function position(g: RoadGraph, v: Vehicle): Pt {
  const a = g.nodes[v.cycle[v.i]!]!;
  const h = heading(g, v);
  const prev = edge(g, v.cycle[(v.i + v.cycle.length - 1) % v.cycle.length]!, v.cycle[v.i]!);
  const k = Math.min(1, v.t / TURN_BLEND);
  const ox = -(prev.y + (h.y - prev.y) * k);
  const oy = prev.x + (h.x - prev.x) * k;
  return { x: a.x + h.x * v.t + ox * LANE_OFFSET, y: a.y + h.y * v.t + oy * LANE_OFFSET };
}

const faceOf = (h: Pt): VehicleFace => (Math.abs(h.x) >= Math.abs(h.y) ? (h.x < 0 ? 'left' : 'right') : (h.y < 0 ? 'up' : 'down'));

const boxOf = (g: RoadGraph, v: Vehicle): Box => footBox(v.model, faceOf(heading(g, v)), position(g, v));

function relative(g: RoadGraph, v: Vehicle, at: Pt): { fwd: number; lat: number } {
  const h = heading(g, v);
  const p = position(g, v);
  const dx = at.x - p.x;
  const dy = at.y - p.y;
  return { fwd: dx * h.x + dy * h.y, lat: Math.abs(dx * -h.y + dy * h.x) };
}

function extents(g: RoadGraph, v: Vehicle, b: Box): { along: number; across: number } {
  const side = isSideways(faceOf(heading(g, v)));
  return { along: side ? b.w : b.h, across: side ? b.h : b.w };
}

export const trafficBoxes = (tr: Traffic): Box[] => tr.vehicles.map((v) => boxOf(tr.graph, v));

const sameWay = (g: RoadGraph, a: Vehicle, b: Vehicle): boolean => {
  const p = heading(g, a);
  const q = heading(g, b);
  return p.x * q.x + p.y * q.y > 0.5;
};

function pedestrianAhead(g: RoadGraph, v: Vehicle, walkers: readonly Pt[]): boolean {
  const half = extents(g, v, boxOf(g, v)).along / 2;
  return walkers.some((w) => {
    const r = relative(g, v, w);
    return r.fwd > -STOP_BEHIND && r.fwd <= half + STOP_AHEAD && r.lat <= STOP_SIDE;
  });
}

function boxAhead(g: RoadGraph, v: Vehicle, b: Box): boolean {
  const mine = extents(g, v, boxOf(g, v));
  const other = extents(g, v, b);
  const r = relative(g, v, { x: b.x + b.w / 2, y: b.y + b.h / 2 });
  return r.fwd > 0 && r.fwd <= (mine.along + other.along) / 2 + CAR_GAP && r.lat < (mine.across + other.across) / 2 - 2;
}

// Cars queue behind each other and behind the player; knots and crossing traffic dissolve after YIELD_MS.
function carAhead(tr: Traffic, v: Vehicle, obstacles: readonly Box[], dtMs: number): boolean {
  const g = tr.graph;
  const blocker = obstacles.find((b) => boxAhead(g, v, b));
  if (blocker) { tr.blockers.add(blocker); v.held = true; return true; }
  const lead = v.ghost > 0 ? undefined : tr.vehicles.find((o) => o !== v && boxAhead(g, v, boxOf(g, o)));
  v.held = !!lead?.held && sameWay(g, v, lead);
  if (!lead) { v.jam = 0; return false; }
  v.jam = v.held ? 0 : v.jam + dtMs;
  if (v.jam <= YIELD_MS) return true;
  v.jam = 0;
  v.ghost = GHOST_MS;
  return false;
}

function reverse(v: Vehicle): void {
  v.cycle = [...v.cycle].reverse();
  v.i = v.cycle.length - 1 - v.i;
  v.wait = 0;
}

function tryDepart(tr: Traffic, v: Vehicle, dtMs: number): boolean {
  const to = nextOf(v);
  const holder = tr.holders.get(to);
  if (holder === undefined) {
    tr.holders.set(to, v.id);
    tr.holders.delete(v.cycle[v.i]!);
    v.wait = 0;
    return true;
  }
  v.wait += dtMs;
  const other = tr.vehicles[holder]!;
  const headOn = other.t === 0 && nextOf(other) === v.cycle[v.i] && v.id < other.id;
  if (headOn || v.wait > YIELD_MS) reverse(v);
  return false;
}

export function stepTraffic(tr: Traffic, dtMs: number, speed: number, walkers: readonly Pt[], obstacles: readonly Box[] = []): VehicleState[] {
  const g = tr.graph;
  tr.blockers.clear();
  for (const v of tr.vehicles) {
    let left = (VEHICLE_SPEED * dtMs * speed) / 1000;
    v.stopped = false;
    v.ghost = Math.max(0, v.ghost - dtMs * speed);
    if (carAhead(tr, v, obstacles, dtMs * speed)) { v.stopped = true; continue; }
    for (let guard = 0; guard < 16 && left > 1e-6; guard++) {
      if (pedestrianAhead(g, v, walkers)) { v.stopped = true; break; }
      if (v.t === 0 && !tryDepart(tr, v, dtMs)) { v.stopped = true; break; }
      const a = g.nodes[v.cycle[v.i]!]!;
      const b = g.nodes[nextOf(v)]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const move = Math.min(left, len - v.t);
      v.t += move;
      v.odo += move;
      left -= move;
      if (v.t >= len - 1e-9) { v.i = (v.i + 1) % v.cycle.length; v.t = 0; }
    }
  }
  return tr.vehicles.map((v) => {
    const p = position(g, v);
    return { id: v.id, model: v.model, x: p.x, y: p.y, face: faceOf(heading(g, v)), wheel: (v.stopped ? 0 : Math.floor(v.odo / WHEEL_PX) % 2) as 0 | 1, moving: !v.stopped };
  });
}
