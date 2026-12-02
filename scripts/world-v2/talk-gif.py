#!/usr/bin/env python3
import argparse
import importlib.util
import json
import math
import os
from collections import deque

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))

_spec = importlib.util.spec_from_file_location("run_gif", os.path.join(HERE, "run-gif.py"))
rg = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(rg)

ZOOM = 2
VIEW_W, VIEW_H = 320, 288
SALA_CENTER = (1760, 1360)
SALA = (1600, 1216, 320, 288)
SEAT_DROP = 6
FOOT_PAD = 2
SPEED = rg.AVATAR_TILES_PER_S * 32 * rg.RUN_MULT
FIT_STEPS = ((32, 1, 2), (24, 1, 2), (16, 1, 2), (16, 2, 5))
LEAD_MS = 500
SIT_GAP_MS = 700
TALK_MS = 6000
TURN_MS = 1200
HOLD_MS = 1500
TAIL_MS = 800
FOLLOW_LERP = 0.12
NEAR_PX = 200
SIM_HZ = 60
SIM_PER_FRAME = 5
ARRIVE_SPREAD_MS = 6000
STAGGER_MS = 130
CAST = (("ada", 1), ("otto", 2))
INK = (34, 30, 48, 255)
PAPER = (255, 255, 255, 255)

MAP_PROPS = lambda o: {p["name"]: p["value"] for p in o.get("properties", [])}


def objects(m):
    return [o for l in m["layers"] if l["type"] == "objectgroup" and l["name"] == "objects" for o in l["objects"]]


def tile_of(m, o):
    return int(o["x"] // m["tilewidth"]), int(o["y"] // m["tileheight"])


def find_chairs(m):
    chairs = []
    for o in objects(m):
        p = MAP_PROPS(o)
        if "kind" not in p and p.get("room") == "sala":
            chairs.append({"tile": tile_of(m, o), "face": p.get("face", "down"), "seat": int(p["seat"]),
                           "moderator": p.get("role") == "moderator"})
    chairs.sort(key=lambda c: c["seat"])
    head = next((c for c in chairs if c["moderator"]), chairs[0])
    return [c for c in chairs if c is not head] + [head]


def find_spots(m):
    spots = []
    for o in objects(m):
        p = MAP_PROPS(o)
        if p.get("kind") == "spot" and p.get("room") == "sala":
            spots.append({"tile": tile_of(m, o), "face": p.get("face", "down"), "seat": int(p["seat"]), "standing": True})
    return sorted(spots, key=lambda c: c["seat"])


def desk_bots(m):
    return sorted({MAP_PROPS(o)["bot"] for o in objects(m)
                   if "kind" not in MAP_PROPS(o) and MAP_PROPS(o).get("bot") and "project" in MAP_PROPS(o)})


def in_sala(x, y):
    return SALA[0] <= x < SALA[0] + SALA[2] and SALA[1] <= y < SALA[1] + SALA[3]


def find_start(m, bot):
    desk = next(o for o in objects(m) if "kind" not in MAP_PROPS(o) and MAP_PROPS(o).get("bot") == bot)
    house = MAP_PROPS(desk)["project"]
    h = next(o for o in objects(m) if MAP_PROPS(o).get("kind") == "house" and MAP_PROPS(o).get("id") == house)
    p = MAP_PROPS(h)
    return tile_of(m, desk), (int(p["doorX"]), int(p["doorY"]) + 1)


def bfs(m, blocked, a, b):
    W, H = m["width"], m["height"]
    prev = {a: None}
    q = deque([a])
    while q:
        c = q.popleft()
        if c == b:
            break
        for d in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            n = (c[0] + d[0], c[1] + d[1])
            if n in prev or not (0 <= n[0] < W and 0 <= n[1] < H) or n[1] * W + n[0] in blocked:
                continue
            prev[n] = c
            q.append(n)
    if b not in prev:
        raise SystemExit("no path %s -> %s" % (a, b))
    out = []
    c = b
    while c is not None:
        out.append(c)
        c = prev[c]
    return out[::-1]


def stand(t):
    return (t[0] * 32 + 16, (t[1] + 1) * 32 - FOOT_PAD)


def build_actor(m, blocked, bot, chair):
    desk, door = find_start(m, bot)
    tiles = bfs(m, blocked, door, chair["tile"])
    pts = [stand(t) for t in tiles]
    cum = [0.0]
    for p, q in zip(pts, pts[1:]):
        cum.append(cum[-1] + math.hypot(q[0] - p[0], q[1] - p[1]))
    standing = chair.get("standing", False)
    sit = stand(chair["tile"]) if standing else (chair["tile"][0] * 32 + 16, (chair["tile"][1] + 1) * 32 - SEAT_DROP)
    return {"bot": bot, "pts": pts, "cum": cum, "len": cum[-1], "face": chair["face"], "sit": sit,
            "rest": "idle" if standing else "sit", "delay": LEAD_MS, "walk_ms": cum[-1] / SPEED * 1000}


def along(a, dist, back):
    d = max(0.0, min(a["len"], dist))
    if back:
        d = a["len"] - d
    i = max(1, next((k for k, c in enumerate(a["cum"]) if c >= d), len(a["cum"]) - 1))
    p, q = a["pts"][i - 1], a["pts"][i]
    seg = a["cum"][i] - a["cum"][i - 1]
    r = (d - a["cum"][i - 1]) / seg if seg else 0
    dx, dy = q[0] - p[0], q[1] - p[1]
    if back:
        dx, dy = -dx, -dy
    face = ("right" if dx > 0 else "left") if abs(dx) >= abs(dy) else ("down" if dy > 0 else "up")
    return (p[0] + (q[0] - p[0]) * r, p[1] + (q[1] - p[1]) * r), face


def state(a, t, plan):
    t_in = a["delay"]
    arrive = t_in + a["walk_ms"]
    if t < t_in:
        return {"x": a["pts"][0][0], "y": a["pts"][0][1], "anim": "idle", "face": "down"}
    if t < arrive:
        (x, y), face = along(a, (t - t_in) * SPEED / 1000, False)
        return {"x": x, "y": y, "anim": "walk", "face": face}
    if t < plan["leave"]:
        return {"x": a["sit"][0], "y": a["sit"][1], "anim": a["rest"], "face": a["face"]}
    (x, y), face = along(a, (t - plan["leave"]) * SPEED / 1000, True)
    if t >= plan["leave"] + a["walk_ms"]:
        return {"x": a["pts"][0][0], "y": a["pts"][0][1], "anim": "idle", "face": "down"}
    return {"x": x, "y": y, "anim": "walk", "face": face}


def speaker(t, plan, n=2):
    k = t - plan["talk"]
    if k < 0 or k >= TALK_MS:
        return []
    turn = int(k // TURN_MS) % 2
    if n == 2:
        return [(turn, int((k % TURN_MS) // 400) % 3 + 1)]
    return [(j, int(((k + j * STAGGER_MS) % TURN_MS) // 400) % 3 + 1) for j in range(n) if j % 2 == turn]


def window(a, back):
    step = 20
    for ms in range(0, int(a["walk_ms"]) + step, step):
        (x, y), _ = along(a, ms * SPEED / 1000, back)
        if not in_sala(x, y):
            return ms
    return int(a["walk_ms"])


def simulate(m, actors):
    compact = len(actors) > 2
    arrive = max(a["delay"] + a["walk_ms"] for a in actors)
    plan = {"talk": arrive + SIT_GAP_MS}
    plan["leave"] = plan["talk"] + TALK_MS + HOLD_MS
    end = plan["leave"] + max(a["walk_ms"] for a in actors) + TAIL_MS
    t = 0.0
    if compact:
        end = plan["leave"] + max(window(a, True) for a in actors) + TAIL_MS
        t = max(0.0, min(a["delay"] + a["walk_ms"] - window(a, True) for a in actors) - LEAD_MS)
    map_w, map_h = m["width"] * 32, m["height"] * 32
    dt = 1000 / SIM_HZ
    sx, sy = SALA_CENTER[0] - VIEW_W / 2, SALA_CENTER[1] - VIEW_H / 2
    first = [state(a, 0, plan) for a in actors]
    d0 = min(first, key=lambda s: math.hypot(s["x"] - SALA_CENTER[0], s["y"] - SALA_CENTER[1]))
    sx = rg.clamp(d0["x"] - VIEW_W / 2, 0, map_w - VIEW_W)
    sy = rg.clamp(d0["y"] - 16 - VIEW_H / 2, 0, map_h - VIEW_H)
    if compact:
        sx, sy = SALA[0], SALA[1]
    frames = []
    i = 0
    while t < end:
        st = [state(a, t, plan) for a in actors]
        if compact:
            if i % SIM_PER_FRAME == 0:
                frames.append({"now": t, "cam": (sx, sy), "actors": st, "who": speaker(t, plan, len(actors))})
            i += 1
            t += dt
            continue
        gap = math.hypot(st[0]["x"] - st[1]["x"], st[0]["y"] - st[1]["y"])
        if gap > NEAR_PX:
            near = min(st, key=lambda s: math.hypot(s["x"] - SALA_CENTER[0], s["y"] - SALA_CENTER[1]))
            tx, ty = near["x"], near["y"] - 16
        else:
            tx, ty = (st[0]["x"] + st[1]["x"]) / 2, (st[0]["y"] + st[1]["y"]) / 2 - 16
        if all(SALA[0] <= s["x"] < SALA[0] + SALA[2] and SALA[1] <= s["y"] < SALA[1] + SALA[3] for s in st):
            tx, ty = SALA_CENTER
        sx = rg.clamp(sx + (tx - VIEW_W / 2 - sx) * FOLLOW_LERP, 0, map_w - VIEW_W)
        sy = rg.clamp(sy + (ty - VIEW_H / 2 - sy) * FOLLOW_LERP, 0, map_h - VIEW_H)
        if i % SIM_PER_FRAME == 0:
            frames.append({"now": t, "cam": (rg.js_round(sx), rg.js_round(sy)), "actors": st, "who": speaker(t, plan)})
        i += 1
        t += dt
    return frames


class Cast:
    def __init__(self, bots):
        self.s = [rg.Sprites(b) for b in bots]

    def cell(self, k, s):
        sp = self.s[k]
        a = sp.anims[sp.gait if s["anim"] == "walk" else s["anim"]]
        i = int(s["now"] // rg.RUN_FRAME_MS) % a["frames"] if s["anim"] == "walk" else int(s["now"] * a["fps"] // 1000) % a["frames"]
        row = a["rows"][s["face"]]
        return sp.sheet.crop((i * sp.fw, row * sp.fh, (i + 1) * sp.fw, (row + 1) * sp.fh))


def bubble(dots):
    w, h = 19, 11
    im = Image.new("RGBA", (w, h + 3), (0, 0, 0, 0))
    px = im.load()
    for y in range(h):
        for x in range(w):
            edge = x in (0, w - 1) or y in (0, h - 1)
            corner = x in (0, w - 1) and y in (0, h - 1)
            if not corner:
                px[x, y] = INK if edge else PAPER
    for k, (x, y) in enumerate(((w // 2 - 1, h + 0), (w // 2, h + 1), (w // 2, h + 2))):
        px[x, y] = INK if k else PAPER
    px[w // 2 - 1, h - 1] = PAPER
    px[w // 2, h - 1] = PAPER
    px[w // 2 - 1, h] = INK
    px[w // 2 + 1, h - 1] = INK
    for d in range(dots):
        x0 = 4 + d * 4
        for dy in (4, 5):
            for dx in (0, 1):
                px[x0 + dx, dy] = INK
    return im


def draw(f, base, over, cast):
    cx, cy = f["cam"]
    box = (cx, cy, cx + VIEW_W, cy + VIEW_H)
    im = base.crop(box)
    items = []
    for k, s in enumerate(f["actors"]):
        s = dict(s, now=f["now"])
        sp = cast.s[k]
        items.append((100 + s["y"], cast.cell(k, s), rg.js_round(s["x"]) - sp.fw // 2, rg.js_round(s["y"]) - sp.fh))
    for _, cell, px, py in sorted(items, key=lambda it: it[0]):
        rg.paste(im, cell, px - cx, py - cy)
    im.alpha_composite(over.crop(box))
    for who, dots in f["who"]:
        s = f["actors"][who]
        b = bubble(dots)
        rg.paste(im, b, rg.js_round(s["x"]) - b.width // 2 - cx, rg.js_round(s["y"]) - 48 - b.height - cy + 6)
    return im.convert("RGB").resize((VIEW_W * ZOOM, VIEW_H * ZOOM), Image.NEAREST)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--bots", type=int, default=2)
    ap.add_argument("--smoke", action="store_true")
    ap.add_argument("--max-bytes", type=int, default=rg.MAX_BYTES)
    a = ap.parse_args()
    m = json.load(open(os.path.join(rg.V2, "world.tmj")))
    blocked = rg.blocked_tiles(m)
    chairs = find_chairs(m)
    by_seat = {c["seat"]: c for c in chairs}
    if a.bots == 2:
        names = [b for b, _ in CAST]
        actors = [build_actor(m, blocked, bot, by_seat[seat]) for bot, seat in CAST]
    else:
        slots = chairs + find_spots(m)
        if a.bots < 2 or a.bots > len(slots):
            raise SystemExit("--bots must be 2..%d" % len(slots))
        names = [b for b, _ in CAST] + [b for b in desk_bots(m) if b not in dict(CAST)]
        names = names[:a.bots]
        if len(names) < a.bots:
            raise SystemExit("only %d bots with desks" % len(names))
        actors = [build_actor(m, blocked, bot, slot) for bot, slot in zip(names, slots)]
        longest = max(x["walk_ms"] for x in actors)
        for x in actors:
            x["delay"] = LEAD_MS + max(0.0, longest - ARRIVE_SPREAD_MS - x["walk_ms"])
    sim = simulate(m, actors)
    base, over = rg.split_map(m)
    cast = Cast(names)
    frames = [draw(f, base, over, cast) for f in sim]
    for colors, keep, of in (FIT_STEPS[:1] if a.smoke else FIT_STEPS):
        data = rg.encode(frames, colors, keep, of)
        if not a.max_bytes or len(data) <= a.max_bytes:
            break
    with open(a.out, "wb") as fh:
        fh.write(data)
    secs = len(sim) * sum(rg.FRAME_MS) / len(rg.FRAME_MS) / 1000
    print("%s: %d frames, %.1f s, %d colours, keep %d/%d, %d bytes%s" % (
        a.out, len(frames), secs, colors, keep, of, len(data), " (OVER)" if len(data) > a.max_bytes else ""))


if __name__ == "__main__":
    main()
