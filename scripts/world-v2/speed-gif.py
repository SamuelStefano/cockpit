#!/usr/bin/env python3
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
tg = load("talk_gif", "talk-gif.py")
from pixkit import PALETTE, glyph_pixels

ZOOM = 2
VIEW_W, VIEW_H = 320, 288
CAM_CENTER = (1808, 976)
BOT_SPEED = 90
STEPS = ((0.5, "0,5x"), (1, "1x"), (2, "2x"), (4, "4x"))
STEP_MS = 3000
CAST = ("ada", "otto")
LOOP = ((51, 29), (62, 29), (62, 32), (51, 32))
GREEN = (63, 209, 127, 255)
CHIP_OFF = (34, 30, 48, 255)
CHIP_EDGE = (90, 84, 110, 255)
TEXT_OFF = (225, 222, 235, 255)
TEXT_ON = (12, 28, 18, 255)
SC = 2


def build_loop(m, blocked):
    pts = []
    for a, b in zip(LOOP, LOOP[1:] + LOOP[:1]):
        seg = tg.bfs(m, blocked, a, b)
        pts += seg[:-1]
    px = [tg.stand(t) for t in pts]
    cum = [0.0]
    for p, q in zip(px, px[1:] + px[:1]):
        cum.append(cum[-1] + math.hypot(q[0] - p[0], q[1] - p[1]))
    return px, cum


def at(px, cum, d):
    d %= cum[-1]
    i = next(k for k in range(1, len(cum)) if cum[k] >= d)
    p, q = px[i - 1], px[i % len(px)]
    r = (d - cum[i - 1]) / ((cum[i] - cum[i - 1]) or 1)
    dx, dy = q[0] - p[0], q[1] - p[1]
    face = ("right" if dx > 0 else "left") if abs(dx) >= abs(dy) else ("down" if dy > 0 else "up")
    return p[0] + dx * r, p[1] + dy * r, face


def simulate(px, cum):
    total = STEP_MS * len(STEPS)
    dt = 1000 / rg.SIM_HZ
    dists = [0.0, cum[-1] / 2]
    clock = 0.0
    frames = []
    i = 0
    t = 0.0
    while t < total:
        k = min(int(t // STEP_MS), len(STEPS) - 1)
        speed = STEPS[k][0]
        for j in range(2):
            dists[j] += BOT_SPEED * dt * speed / 1000
        clock += dt * speed
        if i % rg.SIM_PER_FRAME == 0:
            bots = []
            for j in range(2):
                x, y, face = at(px, cum, dists[j])
                bots.append({"x": x, "y": y, "face": face})
            frames.append({"clock": clock, "step": k, "bots": bots})
        i += 1
        t += dt
    return frames


def cell(sp, s, clock):
    a = sp.anims["walk"]
    n = int(clock // rg.WALK_FRAME_MS) % a["frames"]
    row = a["rows"][s["face"]]
    return sp.sheet.crop((n * sp.fw, row * sp.fh, (n + 1) * sp.fw, (row + 1) * sp.fh))


def text_w(s):
    return sum(3 * SC if c == "," else 4 * SC for c in s) - SC


def put_text(im, s, x0, y0, color):
    px = im.load()
    x = x0
    for c in s:
        if c == ",":
            pts, w = [(1, 3), (1, 4), (0, 5)], 2
        else:
            pts, w = glyph_pixels(c.upper()), 3
        for gx, gy in pts:
            for dy in range(SC):
                for dx in range(SC):
                    px[x + gx * SC + dx, y0 + gy * SC + dy] = color
        x += (w + 1) * SC


def hud(im, active):
    pad, gap, h = 4, 3, 5 * SC + 8
    widths = [text_w(lbl) + 2 * pad for _, lbl in STEPS]
    x = im.width - sum(widths) - gap * (len(STEPS) - 1) - 6
    y = 6
    px = im.load()
    for k, ((_, lbl), w) in enumerate(zip(STEPS, widths)):
        on = k == active
        for yy in range(h):
            for xx in range(w):
                edge = xx in (0, w - 1) or yy in (0, h - 1)
                corner = xx in (0, w - 1) and yy in (0, h - 1)
                if not corner:
                    px[x + xx, y + yy] = GREEN if on else (CHIP_EDGE if edge else CHIP_OFF)
        put_text(im, lbl, x + pad, y + 4, TEXT_ON if on else TEXT_OFF)
        x += w + gap


def draw(f, base, over, sprites, cam):
    cx, cy = cam
    box = (cx, cy, cx + VIEW_W, cy + VIEW_H)
    im = base.crop(box)
    items = []
    for sp, s in zip(sprites, f["bots"]):
        items.append((100 + s["y"], cell(sp, s, f["clock"]), rg.js_round(s["x"]) - sp.fw // 2, rg.js_round(s["y"]) - sp.fh))
    for _, c, x, y in sorted(items, key=lambda it: it[0]):
        rg.paste(im, c, x - cx, y - cy)
    im.alpha_composite(over.crop(box))
    im = im.convert("RGBA").resize((VIEW_W * ZOOM, VIEW_H * ZOOM), Image.NEAREST)
    hud(im, f["step"])
    return im.convert("RGB")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--smoke", action="store_true")
    ap.add_argument("--max-bytes", type=int, default=rg.MAX_BYTES)
    a = ap.parse_args()
    m = json.load(open(os.path.join(rg.V2, "world.tmj")))
    blocked = rg.blocked_tiles(m)
    px, cum = build_loop(m, blocked)
    sim = simulate(px, cum)
    base, over = rg.split_map(m)
    sprites = [rg.Sprites(b) for b in CAST]
    cam = (rg.js_round(CAM_CENTER[0] - VIEW_W / 2), rg.js_round(CAM_CENTER[1] - VIEW_H / 2))
    frames = [draw(f, base, over, sprites, cam) for f in sim]
    for colors, keep, of in (rg.FIT_STEPS[:1] if a.smoke else rg.FIT_STEPS):
        data = rg.encode(frames, colors, keep, of)
        if not a.max_bytes or len(data) <= a.max_bytes:
            break
    with open(a.out, "wb") as fh:
        fh.write(data)
    secs = len(sim) * sum(rg.FRAME_MS) / len(rg.FRAME_MS) / 1000
    print("%s: %d frames, %.1f s, loop %.0f px, %d colours, keep %d/%d, %d bytes%s" % (
        a.out, len(frames), secs, cum[-1], colors, keep, of, len(data), " (OVER)" if len(data) > a.max_bytes else ""))


if __name__ == "__main__":
    main()
