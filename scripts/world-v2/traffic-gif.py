#!/usr/bin/env python3
"""Traffic preview GIF on public/world/v2/world.tmj: vehicles loop over the street graph, one bot crosses the
street and the cars stop for it, and the world speed steps 0,5x / 1x / 2x. The logic is a port of
src/routes/equipe/world/world-traffic.ts (same graph, seeded rng, node reservation, pedestrian stop).

Run: python3 scripts/world-v2/traffic-gif.py --out FILE [--smoke] [--seed N] [--cars N] [--max-bytes N]
"""
import argparse
import importlib.util
import json
import math
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, file))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


rg = load("run_gif", "run-gif.py")

ZOOM = 2
VIEW_W, VIEW_H = 320, 288
CAM_CENTER = (1100, 976)
SPEED = 110
LANE = 8
MAX_EDGE = 128
TOL = 64
STOP_AHEAD, STOP_BEHIND, STOP_SIDE = 40, 6, 22
YIELD_MS = 5000
WHEEL_PX = 5
MIN_CYCLE = 6
BUDGET = 4000
STEPS = (0.5, 1, 2)
STEP_MS = 4000
WALKER = "ada"
WALK_SPEED = 90
CROSS = ((1130, 872), (1130, 1086))
MODELS = ("hatch", "van", "bus", "taxi", "truck", "motorbike")
M32 = 0xFFFFFFFF


def imul(a, b):
    return (a * b) & M32


def mulberry32(seed):
    st = [seed & M32]

    def rng():
        st[0] = (st[0] + 0x6D2B79F5) & M32
        t = st[0]
        t = imul(t ^ (t >> 15), t | 1)
        t ^= (t + imul(t ^ (t >> 7), t | 61)) & M32
        return ((t ^ (t >> 14)) & M32) / 4294967296

    return rng


def spans(rects, tile):
    groups = {}
    for r in rects:
        hor = r["w"] >= r["h"]
        fixed = (r["y"] + r["h"] / 2) * tile if hor else (r["x"] + r["w"] / 2) * tile
        rng_ = [r["x"] * tile, (r["x"] + r["w"]) * tile] if hor else [r["y"] * tile, (r["y"] + r["h"]) * tile]
        groups.setdefault(("h" if hor else "v", fixed), []).append(rng_)
    out = []
    for (k, fixed), ranges in groups.items():
        ranges.sort(key=lambda p: p[0])
        cur = None
        for r in ranges:
            if cur and r[0] <= cur[1]:
                cur[1] = max(cur[1], r[1])
            else:
                if cur:
                    out.append({"fixed": fixed, "a": cur[0], "b": cur[1], "h": k == "h", "cuts": {cur[0], cur[1]}})
                cur = [r[0], r[1]]
        if cur:
            out.append({"fixed": fixed, "a": cur[0], "b": cur[1], "h": k == "h", "cuts": {cur[0], cur[1]}})
    return out


def build_graph(rects, tile):
    allsp = spans(rects, tile)
    hs = [s for s in allsp if s["h"]]
    vs = [s for s in allsp if not s["h"]]
    for h in hs:
        for v in vs:
            if v["fixed"] < h["a"] - TOL or v["fixed"] > h["b"] + TOL:
                continue
            if h["fixed"] < v["a"] - TOL or h["fixed"] > v["b"] + TOL:
                continue
            h["cuts"].add(v["fixed"])
            v["cuts"].add(h["fixed"])
    nodes, index, adj = [], {}, []

    def node(x, y):
        k = (x, y)
        if k not in index:
            index[k] = len(nodes)
            nodes.append((x, y))
            adj.append([])
        return index[k]

    for s in allsp:
        cuts = sorted(s["cuts"])
        dense = []
        for k, c in enumerate(cuts):
            dense.append(c)
            if k + 1 < len(cuts):
                nxt = cuts[k + 1]
                parts = math.ceil((nxt - c) / MAX_EDGE)
                for j in range(1, parts):
                    dense.append(rg.js_round(c + (nxt - c) * j / parts))
        ids = [node(c, s["fixed"]) if s["h"] else node(s["fixed"], c) for c in dense]
        for p, q in zip(ids, ids[1:]):
            if p != q and q not in adj[p]:
                adj[p].append(q)
                adj[q].append(p)
    return nodes, adj


def find_cycle(adj, start, rng):
    path, seen, budget = [start], {start}, [BUDGET]

    def shuffled(a):
        c = list(a)
        for i in range(len(c) - 1, 0, -1):
            j = int(rng() * (i + 1))
            c[i], c[j] = c[j], c[i]
        return c

    def go(n):
        budget[0] -= 1
        if budget[0] <= 0:
            return False
        for m in shuffled(adj[n]):
            if m == start and len(path) >= MIN_CYCLE and (len(path) < 2 or path[-2] != start):
                return True
            if m in seen:
                continue
            seen.add(m)
            path.append(m)
            if go(m):
                return True
            path.pop()
            seen.discard(m)
        return False

    return path if go(start) else None


class Car:
    def __init__(self, id_, model, cycle, i, odo):
        self.id, self.model, self.cycle, self.i, self.t, self.odo, self.wait, self.stopped = id_, model, cycle, i, 0.0, odo, 0.0, False


class Traffic:
    def __init__(self, nodes, adj, seed, count):
        self.nodes, self.adj, self.holders, self.cars = nodes, adj, {}, []
        rng = mulberry32(seed)
        want = max(8, min(14, round(count)))
        ring = [i for i in range(len(nodes)) if len(adj[i]) >= 2]
        tries = 0
        while len(self.cars) < want and ring and tries < want * 40:
            tries += 1
            start = ring[int(rng() * len(ring))]
            cyc = find_cycle(adj, start, rng)
            if not cyc:
                continue
            i = int(rng() * len(cyc))
            if cyc[i] in self.holders:
                continue
            self.holders[cyc[i]] = len(self.cars)
            self.cars.append(Car(len(self.cars), MODELS[int(rng() * len(MODELS))], cyc, i, rng() * 100))

    def nxt(self, v):
        return v.cycle[(v.i + 1) % len(v.cycle)]

    def head(self, v):
        a, b = self.nodes[v.cycle[v.i]], self.nodes[self.nxt(v)]
        n = math.hypot(b[0] - a[0], b[1] - a[1]) or 1
        return (b[0] - a[0]) / n, (b[1] - a[1]) / n

    def pos(self, v):
        a = self.nodes[v.cycle[v.i]]
        hx, hy = self.head(v)
        return a[0] + hx * v.t - hy * LANE, a[1] + hy * v.t + hx * LANE

    def blocked(self, v, walkers):
        hx, hy = self.head(v)
        px, py = self.pos(v)
        for wx, wy in walkers:
            dx, dy = wx - px, wy - py
            fwd = dx * hx + dy * hy
            lat = abs(dx * -hy + dy * hx)
            if -STOP_BEHIND < fwd <= STOP_AHEAD and lat <= STOP_SIDE:
                return True
        return False

    def depart(self, v, dt):
        to = self.nxt(v)
        holder = self.holders.get(to)
        if holder is None:
            self.holders[to] = v.id
            self.holders.pop(v.cycle[v.i], None)
            v.wait = 0
            return True
        v.wait += dt
        other = self.cars[holder]
        if (other.t == 0 and self.nxt(other) == v.cycle[v.i] and v.id < other.id) or v.wait > YIELD_MS:
            v.cycle = v.cycle[::-1]
            v.i = len(v.cycle) - 1 - v.i
            v.wait = 0
        return False

    def step(self, dt, speed, walkers):
        out = []
        for v in self.cars:
            left = SPEED * dt * speed / 1000
            v.stopped = False
            for _ in range(16):
                if left <= 1e-6:
                    break
                if self.blocked(v, walkers):
                    v.stopped = True
                    break
                if v.t == 0 and not self.depart(v, dt):
                    v.stopped = True
                    break
                a, b = self.nodes[v.cycle[v.i]], self.nodes[self.nxt(v)]
                ln = math.hypot(b[0] - a[0], b[1] - a[1])
                mv = min(left, ln - v.t)
                v.t += mv
                v.odo += mv
                left -= mv
                if v.t >= ln - 1e-9:
                    v.i = (v.i + 1) % len(v.cycle)
                    v.t = 0
        for v in self.cars:
            x, y = self.pos(v)
            hx, hy = self.head(v)
            face = ("right" if hx > 0 else "left") if abs(hx) >= abs(hy) else ("down" if hy > 0 else "up")
            out.append({"model": v.model, "x": x, "y": y, "face": face, "wheel": 0 if v.stopped else int(v.odo // WHEEL_PX) % 2})
        return out


def road_rects(m):
    zones = next(l for l in m["layers"] if l.get("type") == "objectgroup" and l["name"] == "zones")
    tw, th = m["tilewidth"], m["tileheight"]
    res = []
    for o in zones["objects"]:
        props = {p["name"]: p["value"] for p in o.get("properties", [])}
        if props.get("kind") == "road":
            res.append({"x": rg.js_round(o["x"] / tw), "y": rg.js_round(o["y"] / th), "w": rg.js_round(o["width"] / tw), "h": rg.js_round(o["height"] / th)})
    return res


def walker_at(d):
    (x0, y0), (x1, y1) = CROSS
    ln = abs(y1 - y0)
    d %= 2 * ln
    if d <= ln:
        return x0, y0 + d, "down"
    return x0, y1 - (d - ln), "up"


def simulate(tr, secs):
    dt = 1000 / rg.SIM_HZ
    total = STEP_MS * len(STEPS)
    frames, clock, wd, t, i = [], 0.0, 0.0, 0.0, 0
    tr.step(0, 1, [])
    pause = 0.0
    while t < total:
        k = min(int(t // STEP_MS), len(STEPS) - 1)
        speed = STEPS[k]
        wx, wy, face = walker_at(wd)
        tr_out = tr.step(dt, speed, [(wx, wy)])
        wd += WALK_SPEED * dt * speed / 1000
        clock += dt * speed
        if i % rg.SIM_PER_FRAME == 0:
            frames.append({"clock": clock, "cars": tr_out, "walker": {"x": wx, "y": wy, "face": face}})
        i += 1
        t += dt
    return frames


def car_cell(sheet, meta, c):
    row = meta["rows"][c["model"]][c["face"]]
    return sheet.crop((c["wheel"] * 32, row * 16, c["wheel"] * 32 + 32, row * 16 + 16))


def draw(f, base, over, sheet, meta, sp, cam):
    cx, cy = cam
    box = (cx, cy, cx + VIEW_W, cy + VIEW_H)
    im = base.crop(box)
    items = []
    for c in f["cars"]:
        items.append((c["y"], car_cell(sheet, meta, c), rg.js_round(c["x"]) - 16, rg.js_round(c["y"]) - 16))
    w = f["walker"]
    n = int(f["clock"] // rg.WALK_FRAME_MS) % sp.anims["walk"]["frames"]
    row = sp.anims["walk"]["rows"][w["face"]]
    items.append((w["y"], sp.sheet.crop((n * sp.fw, row * sp.fh, (n + 1) * sp.fw, (row + 1) * sp.fh)), rg.js_round(w["x"]) - sp.fw // 2, rg.js_round(w["y"]) - sp.fh))
    for _, c, x, y in sorted(items, key=lambda it: it[0]):
        rg.paste(im, c, x - cx, y - cy)
    im.alpha_composite(over.crop(box))
    return im.convert("RGBA").resize((VIEW_W * ZOOM, VIEW_H * ZOOM), Image.NEAREST).convert("RGB")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--smoke", action="store_true")
    ap.add_argument("--seed", type=int, default=20260)
    ap.add_argument("--cars", type=int, default=11)
    ap.add_argument("--max-bytes", type=int, default=rg.MAX_BYTES)
    a = ap.parse_args()
    m = json.load(open(os.path.join(rg.V2, "world.tmj")))
    nodes, adj = build_graph(road_rects(m), m["tilewidth"])
    tr = Traffic(nodes, adj, a.seed, a.cars)
    sim = simulate(tr, STEP_MS * len(STEPS))
    base, over = rg.split_map(m)
    meta = json.load(open(os.path.join(rg.V2, "vehicles.json")))
    sheet = Image.open(os.path.join(rg.V2, "vehicles.png")).convert("RGBA")
    sp = rg.Sprites(WALKER)
    cam = (rg.js_round(CAM_CENTER[0] - VIEW_W / 2), rg.js_round(CAM_CENTER[1] - VIEW_H / 2))
    frames = [draw(f, base, over, sheet, meta, sp, cam) for f in sim]
    for colors, keep, of in (rg.FIT_STEPS[:1] if a.smoke else rg.FIT_STEPS):
        data = rg.encode(frames, colors, keep, of)
        if not a.max_bytes or len(data) <= a.max_bytes:
            break
    with open(a.out, "wb") as fh:
        fh.write(data)
    print("%s: %d cars, %d frames, %d colours, %d bytes%s" % (a.out, len(tr.cars), len(frames), colors, len(data), " (OVER)" if len(data) > a.max_bytes else ""))


if __name__ == "__main__":
    main()
