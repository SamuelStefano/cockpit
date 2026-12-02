#!/usr/bin/env python3
import argparse
import importlib.util
import json
import math
import os

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, file))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


rg = load("run_gif", "run-gif.py")
tg = load("talk_gif", "talk-gif.py")

VIEW_W, VIEW_H = 704, 416
SPEED = tg.SPEED
SEAT_DROP = 6
SPRITE = {"maria-e2e": "nami", "joao-e2e": "zoro"}
LEAD_MS = 500
STAGGER_MS = 160
HOLD_MS = 2000
FOLLOW = 0.1
SIM_HZ = 60
SIM_PER_FRAME = 5
FIT_STEPS = ((24, 1, 1), (16, 1, 1), (16, 2, 3), (16, 1, 2), (16, 1, 3), (16, 1, 4))


def tile_path(m, blocked, prev, cur):
    head = [tuple(prev["tile"])] + ([tuple(prev["entry"])] if prev["entry"] else [])
    goal = tuple(cur["entry"]) if cur["entry"] else tuple(cur["tile"])
    route = tg.bfs(m, blocked, head[-1], goal)
    tiles = head[:-1] + route
    if cur["entry"]:
        tiles.append(tuple(cur["tile"]))
    return tiles


def rest_point(place):
    t = place["tile"]
    return (t[0] * 32 + 16, (t[1] + 1) * 32 - (SEAT_DROP if place["seated"] else tg.FOOT_PAD))


def rest_anim(place, moderator):
    if place["kind"] == "bench":
        return "sit"
    if place["kind"] == "chair":
        return "talk" if moderator else "sit"
    if place["seated"]:
        return "type" if place["mode"] == "working" else "sit"
    return "idle"


def leg(m, blocked, prev, cur):
    pts = [tg.stand(t) for t in tile_path(m, blocked, prev, cur)]
    cum = [0.0]
    for p, q in zip(pts, pts[1:]):
        cum.append(cum[-1] + math.hypot(q[0] - p[0], q[1] - p[1]))
    return {"pts": pts, "cum": cum, "len": cum[-1], "ms": cum[-1] / SPEED * 1000}


def actor_state(a, t, now):
    for s in a["segs"]:
        if t < s["t0"]:
            break
        last = s
    s = last
    place = s["place"]
    if "leg" not in s or t >= s["t0"] + s["leg"]["ms"] or s["leg"]["len"] == 0:
        x, y = rest_point(place)
        return {"x": x, "y": y, "anim": rest_anim(place, s["moderator"]), "face": place["face"], "moving": False, "mode": place["mode"]}
    (x, y), face = tg.along(dict(s["leg"], pts=s["leg"]["pts"]), (t - s["t0"]) * SPEED / 1000, False)
    return {"x": x, "y": y, "anim": "walk", "face": face, "moving": True, "mode": place["mode"]}


def plan(m, blocked, data):
    phases = sorted(data, key=int)
    ids = list(data[phases[0]])
    actors = {i: {"segs": []} for i in ids}
    t = 0.0
    starts = []
    for i in ids:
        actors[i]["segs"].append({"t0": 0.0, "place": data[phases[0]][i], "moderator": False})
    t = HOLD_MS
    starts.append(0)
    for k in range(1, len(phases)):
        prev, cur = data[phases[k - 1]], data[phases[k]]
        movers = [i for i in ids if prev[i]["tile"] != cur[i]["tile"]]
        end = t
        for n, i in enumerate(movers):
            lg = leg(m, blocked, prev[i], cur[i])
            t0 = t + LEAD_MS + n * STAGGER_MS
            actors[i]["segs"].append({"t0": t0, "place": cur[i], "leg": lg, "moderator": cur[i]["kind"] == "chair" and i == "iris"})
            end = max(end, t0 + lg["ms"])
        for i in ids:
            if i not in movers:
                actors[i]["segs"].append({"t0": t, "place": cur[i], "moderator": False})
        starts.append(t)
        t = end + HOLD_MS
    return actors, ids, t, starts


def render(m, blocked, data, base, over, cast, ids):
    actors, ids, end, _ = plan(m, blocked, data)
    mw, mh = m["width"] * 32, m["height"] * 32
    center = (48 * 32, 24 * 32)
    cam = [rg.clamp(center[0] - VIEW_W / 2, 0, mw - VIEW_W), rg.clamp(center[1] - VIEW_H / 2, 0, mh - VIEW_H)]
    frames = []
    tm = 0.0
    i = 0
    dt = 1000 / SIM_HZ
    while tm < end:
        st = {k: actor_state(actors[k], tm, tm) for k in ids}
        movers = [s for s in st.values() if s["moving"]]
        if movers:
            tx = sum(s["x"] for s in movers) / len(movers)
            ty = sum(s["y"] for s in movers) / len(movers) - 16
            cam[0] = rg.clamp(cam[0] + (tx - VIEW_W / 2 - cam[0]) * FOLLOW, 0, mw - VIEW_W)
            cam[1] = rg.clamp(cam[1] + (ty - VIEW_H / 2 - cam[1]) * FOLLOW, 0, mh - VIEW_H)
        if i % SIM_PER_FRAME == 0:
            frames.append(draw(tm, st, (rg.js_round(cam[0]), rg.js_round(cam[1])), base, over, cast, ids))
        i += 1
        tm += dt
    return frames


def bang():
    im = tg.bubble(0)
    px = im.load()
    for x in range(8, 11):
        for y in range(2, 7):
            px[x, y] = tg.INK
    for x in range(8, 11):
        px[x, 8] = tg.INK
        px[x, 9] = tg.INK
    return im


def draw(now, st, cam, base, over, cast, ids):
    cx, cy = cam
    box = (cx, cy, cx + VIEW_W, cy + VIEW_H)
    im = base.crop(box)
    items = []
    for k, name in enumerate(ids):
        s = dict(st[name], now=now)
        sp = cast.s[k]
        items.append((100 + s["y"], cast.cell(k, s), rg.js_round(s["x"]) - sp.fw // 2 - cx, rg.js_round(s["y"]) - sp.fh - cy))
    for _, cell, px, py in sorted(items, key=lambda it: it[0]):
        rg.paste(im, cell, px, py)
    im.alpha_composite(over.crop(box))
    b = bang()
    for name in ids:
        s = st[name]
        if s["mode"] == "waiting":
            rg.paste(im, b, rg.js_round(s["x"]) - b.width // 2 - cx, rg.js_round(s["y"]) - 48 - b.height - cy + 6)
    return im.convert("RGB")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--places", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--smoke", action="store_true")
    ap.add_argument("--max-bytes", type=int, default=rg.MAX_BYTES)
    a = ap.parse_args()
    m = json.load(open(os.path.join(rg.V2, "world.tmj")))
    blocked = rg.blocked_tiles(m)
    data = json.load(open(a.places))
    ids = list(data["0"])
    base, over = rg.split_map(m)
    cast = tg.Cast([SPRITE.get(i, i) for i in ids])
    frames = render(m, blocked, data, base, over, cast, ids)
    for colors, keep, of in (FIT_STEPS[:1] if a.smoke else FIT_STEPS):
        out = rg.encode(frames, colors, keep, of)
        if not a.max_bytes or len(out) <= a.max_bytes:
            break
    with open(a.out, "wb") as fh:
        fh.write(out)
    secs = len(frames) * sum(rg.FRAME_MS) / len(rg.FRAME_MS) / 1000
    print("%s: %d frames, %.1f s, %d colours, keep %d/%d, %d bytes%s" % (
        a.out, len(frames), secs, colors, keep, of, len(out), " (OVER)" if len(out) > a.max_bytes else ""))


if __name__ == "__main__":
    main()
