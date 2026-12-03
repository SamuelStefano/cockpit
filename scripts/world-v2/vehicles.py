#!/usr/bin/env python3
"""Village traffic: 6 original vehicle models (hatch, van, bus, taxi, truck, motorbike) in 96x96 frames,
sized against the 32x48 bots (a person is about 35 px tall, a hatchback 64 px long).

Sheet: 2 columns (wheel frame A, B) x 24 rows; row = model * 4 + direction, directions in the order
left, down, up, right (same as the bots). Own palette, drawn procedurally; nothing is copied from any game.
Anchor: bottom centre (0.5, 1) at the lowest pixel row. Writes public/world/v2/vehicles.png and vehicles.json.

Run: python3 scripts/world-v2/vehicles.py [--out DIR]
"""
import argparse
import json
import os

from PIL import Image

W, H = 96, 96
LENGTH = {"hatch": 64, "taxi": 66, "van": 70, "bus": 90, "truck": 86, "motorbike": 44}
SCREEN_H = {"hatch": 62, "taxi": 64, "van": 66, "bus": 88, "truck": 86, "motorbike": 46}
# ground footprint in px: seen from the side [length, depth], seen from an end [width, length]
SIDE_DEPTH = {"hatch": 22, "taxi": 22, "van": 22, "bus": 24, "truck": 24, "motorbike": 12}
END_LENGTH = {"hatch": 56, "taxi": 58, "van": 60, "bus": 82, "truck": 80, "motorbike": 36}
DIRS = ("left", "down", "up", "right")
MODELS = ("hatch", "van", "bus", "taxi", "truck", "motorbike")
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(os.path.dirname(HERE)), "public", "world", "v2")

PAL = {
    "ink": (30, 26, 40), "tire": (44, 42, 56), "hub": (170, 176, 190), "hubd": (110, 116, 132),
    "glass": (150, 205, 232), "glassd": (96, 150, 190), "head": (255, 238, 150), "tail": (232, 64, 72),
    "chrome": (200, 204, 214),
    "red": (214, 70, 74), "redd": (150, 44, 60), "redl": (240, 120, 108),
    "blue": (70, 120, 200), "blued": (44, 76, 140), "bluel": (120, 168, 232),
    "ora": (240, 150, 50), "orad": (176, 98, 40), "oral": (255, 196, 110),
    "yel": (250, 206, 60), "yeld": (196, 150, 34), "yell": (255, 236, 130),
    "grn": (80, 170, 110), "grnd": (46, 112, 78), "grnl": (150, 214, 160),
    "gry": (176, 182, 196), "gryd": (120, 126, 146), "gryl": (222, 226, 236),
    "wht": (238, 236, 232), "whtd": (186, 184, 190),
    "skin": (238, 178, 138), "shirt": (60, 70, 120),
}
BODY = {
    "hatch": ("red", "redd", "redl"), "van": ("blue", "blued", "bluel"), "bus": ("ora", "orad", "oral"),
    "taxi": ("yel", "yeld", "yell"), "truck": ("gry", "gryd", "gryl"), "motorbike": ("grn", "grnd", "grnl"),
}


class Cv:
    def __init__(self):
        self.px = {}

    def put(self, x, y, c):
        if 0 <= x < W and 0 <= y < H:
            self.px[(x, y)] = PAL[c]

    def rect(self, x0, y0, x1, y1, c):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                self.put(x, y, c)

    def box(self, x0, y0, x1, y1, c, r=3):
        """rounded rectangle"""
        for y in range(y0, y1 + 1):
            cut = max(0, r - min(y - y0, y1 - y))
            self.rect(x0 + cut, y, x1 - cut, y, c)

    def slant(self, x0, x1, y0, y1, left, right, c):
        """trapezoid between rows y0..y1 whose top is inset by `left` and `right` pixels"""
        n = max(1, y1 - y0)
        for y in range(y0, y1 + 1):
            k = (y1 - y) / n
            self.rect(x0 + round(left * k), y, x1 - round(right * k), y, c)

    def image(self):
        im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        out = dict(self.px)
        for (x, y) in self.px:
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                q = (x + dx, y + dy)
                if q not in self.px and 0 <= q[0] < W and 0 <= q[1] < H:
                    out[q] = PAL["ink"]
        for (x, y), c in out.items():
            im.putpixel((x, y), c + (255,))
        return im


GROUND = H - 2


def disc(cv, cx, cy, r, c):
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dx * dx + dy * dy <= r * r + r // 2:
                cv.put(cx + dx, cy + dy, c)


def wheel(cv, cx, r, frame):
    cy = GROUND - r
    disc(cv, cx, cy, r + 2, "ink")
    disc(cv, cx, cy, r, "tire")
    disc(cv, cx, cy, r - 3, "hubd")
    arms = ((0, 1), (0, -1), (1, 0), (-1, 0)) if frame == 0 else ((1, 1), (-1, -1), (1, -1), (-1, 1))
    reach = r - 3 if frame == 0 else r - 4
    for dx, dy in arms:
        for k in range(1, reach + 1):
            cv.put(cx + dx * k, cy + dy * k, "hub")
    cv.put(cx, cy, "ink")


def paint_body(cv, x0, y0, x1, y1, model, r=4):
    base, dark, light = BODY[model]
    cv.box(x0, y0, x1, y1, base, r)
    cv.rect(x0 + r, y0, x1 - r, y0 + 1, light)
    cv.rect(x0 + 1, y1 - 4, x1 - 1, y1 - 2, dark)
    cv.rect(x0 + r, y1 - 1, x1 - r, y1, dark)


def window(cv, x0, y0, x1, y1, left=0, right=0, c="glass"):
    cv.slant(x0, x1, y0, y1, left, right, c)
    for k in range(min(y1 - y0, 6)):
        cv.put(x0 + left + 2 + (6 - k) // 2, y0 + 1 + k, "gryl")


def lamps(cv, x0, x1, y):
    cv.rect(x1 - 2, y, x1, y + 3, "head")
    cv.rect(x0, y, x0 + 1, y + 3, "tail")
    cv.rect(x1 - 1, y + 7, x1 + 1, y + 9, "chrome")
    cv.rect(x0 - 1, y + 7, x0 + 1, y + 9, "chrome")


def side(model, frame):
    cv = Cv()
    base, dark, light = BODY[model]
    length = LENGTH[model]
    x0 = (W - length) // 2
    x1 = x0 + length - 1
    g = GROUND
    if model in ("hatch", "taxi"):
        cv.slant(x0 + 4, x1 - 17, g - 35, g - 21, 8, 13, base)
        cv.rect(x0 + 13, g - 35, x1 - 31, g - 34, light)
        window(cv, x0 + 9, g - 31, x0 + 26, g - 22, 5, 0)
        window(cv, x0 + 30, g - 31, x1 - 22, g - 22, 0, 8)
        paint_body(cv, x0, g - 22, x1, g - 6, model, 5)
        cv.rect(x0 + 28, g - 20, x0 + 28, g - 9, dark)
        cv.rect(x0 + 20, g - 18, x0 + 24, g - 18, "ink")
        cv.rect(x0 + 32, g - 18, x0 + 36, g - 18, "ink")
        lamps(cv, x0, x1, g - 18)
        if model == "taxi":
            cv.rect(x0 + 21, g - 41, x0 + 33, g - 36, "wht")
            cv.rect(x0 + 24, g - 39, x0 + 30, g - 38, "ink")
            for x in range(x0 + 3, x1 - 3):
                cv.put(x, g - 14 + (x // 3) % 2, "ink")
        wheels, r = (x0 + 13, x1 - 13), 7
    elif model == "van":
        cv.slant(x0, x1, g - 44, g - 20, 3, 15, base)
        cv.rect(x0 + 6, g - 44, x1 - 17, g - 43, light)
        window(cv, x1 - 24, g - 39, x1 - 6, g - 26, 0, 8)
        window(cv, x0 + 26, g - 39, x1 - 28, g - 26)
        paint_body(cv, x0, g - 23, x1, g - 6, model, 4)
        cv.rect(x0 + 2, g - 22, x1 - 2, g - 21, "gryl")
        cv.rect(x0 + 24, g - 40, x0 + 24, g - 9, dark)
        cv.rect(x0 + 6, g - 36, x0 + 20, g - 28, "gryl")
        cv.rect(x0 + 8, g - 33, x0 + 18, g - 31, dark)
        lamps(cv, x0, x1, g - 18)
        wheels, r = (x0 + 14, x1 - 14), 7
    elif model == "bus":
        paint_body(cv, x0, g - 51, x1, g - 7, model, 5)
        cv.rect(x0 + 3, g - 47, x1 - 3, g - 46, "wht")
        for k in range(5):
            x = x0 + 5 + k * 14
            window(cv, x, g - 43, x + 11, g - 28)
        window(cv, x1 - 16, g - 43, x1 - 2, g - 20, 0, 2)
        cv.rect(x0 + 1, g - 23, x1 - 18, g - 20, "wht")
        cv.rect(x1 - 16, g - 18, x1 - 8, g - 8, "glassd")
        cv.rect(x1 - 12, g - 18, x1 - 12, g - 8, "ink")
        lamps(cv, x0, x1, g - 17)
        wheels, r = (x0 + 17, x1 - 27), 8
    elif model == "truck":
        cv.box(x0, g - 52, x1 - 28, g - 17, "gry", 2)
        cv.rect(x0 + 2, g - 52, x1 - 30, g - 50, "gryl")
        for x in range(x0 + 11, x1 - 30, 11):
            cv.rect(x, g - 48, x, g - 20, "gryd")
        cv.rect(x0, g - 20, x1 - 28, g - 17, "gryd")
        cv.rect(x0 + 2, g - 16, x1 - 26, g - 10, "tire")
        cv.slant(x1 - 24, x1, g - 41, g - 20, 2, 7, BODY["van"][0])
        cv.rect(x1 - 21, g - 41, x1 - 9, g - 40, BODY["van"][2])
        window(cv, x1 - 18, g - 37, x1 - 4, g - 25, 0, 4)
        paint_body(cv, x1 - 24, g - 23, x1, g - 7, "van", 3)
        lamps(cv, x1 - 24, x1, g - 17)
        cv.rect(x0, g - 15, x0 + 1, g - 12, "tail")
        wheels, r = (x0 + 12, x0 + 29, x1 - 12), 8
    else:
        wheels, r = (x0 + 8, x1 - 8), 8
    for cx in wheels:
        wheel(cv, cx, r, frame)
    if model == "motorbike":
        cv.box(x0 + 9, g - 19, x1 - 11, g - 8, base, 3)
        cv.rect(x0 + 11, g - 10, x1 - 13, g - 8, dark)
        cv.rect(x0 + 5, g - 21, x0 + 18, g - 18, "ink")
        cv.slant(x1 - 17, x1 - 8, g - 25, g - 14, 4, 0, light)
        cv.rect(x1 - 14, g - 28, x1 - 10, g - 26, "chrome")
        cv.slant(x0 + 12, x0 + 23, g - 32, g - 21, 4, 0, "shirt")
        cv.rect(x0 + 19, g - 28, x1 - 13, g - 26, "shirt")
        cv.rect(x0 + 16, g - 20, x0 + 25, g - 16, "tire")
        cv.box(x0 + 15, g - 42, x0 + 25, g - 33, "red", 3)
        cv.rect(x0 + 21, g - 38, x0 + 25, g - 35, "skin")
        cv.rect(x1 - 8, g - 21, x1 - 6, g - 19, "head")
        cv.rect(x0 + 3, g - 20, x0 + 4, g - 19, "tail")
    return cv.image()


FRONT_W = {"hatch": 28, "taxi": 28, "van": 30, "bus": 30, "truck": 30, "motorbike": 10}


def tyres(cv, x0, x1, frame):
    for tx in (x0 - 1, x1 - 4):
        cv.box(tx, GROUND - 11, tx + 5, GROUND, "tire", 2)
        for y in range(GROUND - 9 + frame * 2, GROUND, 4):
            cv.rect(tx + 1, y, tx + 4, y, "hubd")


def end(model, frame, front):
    cv = Cv()
    base, dark, light = BODY[model]
    w = FRONT_W[model]
    x0 = (W - w) // 2
    x1 = x0 + w - 1
    g = GROUND
    glass = "glass" if front else "glassd"
    lamp = "head" if front else "tail"
    if model == "motorbike":
        cv.box(x0 + 2, g - 15, x1 - 2, g, "tire", 3)
        for y in range(g - 12 + frame * 2, g, 4):
            cv.rect(x0 + 3, y, x1 - 3, y, "hubd")
        cv.box(x0, g - 25, x1, g - 13, base, 3)
        cv.box(x0 - 3, g - 37, x1 + 3, g - 23, "shirt", 4)
        cv.rect(x0 - 5, g - 27, x1 + 5, g - 26, "chrome" if front else "tire")
        cv.box(x0, g - 47, x1, g - 37, "red", 4)
        if front:
            cv.rect(x0 + 2, g - 42, x1 - 2, g - 39, "skin")
        cv.box(x0 + 3, g - 22, x1 - 3, g - 19, lamp, 1)
        return cv.image()
    tyres(cv, x0, x1, frame)
    total = SCREEN_H[model]
    top = g - total
    if model in ("hatch", "taxi"):
        paint_body(cv, x0, top, x1, g - 5, model, 6)
        far, near_ = (9, 8) if front else (8, 9)
        roof0, roof1 = top + far + 7, g - 5 - 13 - near_ - 11
        cv.slant(x0 + 3, x1 - 3, top + far, roof0 - 1, 2, 2, "glassd" if front else "glass")
        cv.box(x0 + 3, roof0, x1 - 3, roof1, light, 3)
        cv.rect(x0 + 5, roof0 + 2, x1 - 5, roof1 - 2, base)
        window(cv, x0 + 2, roof1 + 1, x1 - 2, roof1 + 11, 2, 2, glass)
        face = g - 18
        if model == "taxi":
            mid = (roof0 + roof1) // 2
            cv.rect(x0 + 7, mid - 3, x1 - 7, mid + 3, "wht")
            cv.rect(x0 + 9, mid, x1 - 9, mid + 1, "ink")
    elif model == "van":
        paint_body(cv, x0, top, x1, g - 5, model, 5)
        cv.box(x0 + 3, top + 3, x1 - 3, g - 36, light, 3)
        cv.rect(x0 + 5, top + 5, x1 - 5, g - 38, base)
        window(cv, x0 + 2, g - 34, x1 - 2, g - 21, 1, 1, glass)
        face = g - 18
    elif model == "bus":
        paint_body(cv, x0, top, x1, g - 5, model, 5)
        cv.box(x0 + 3, top + 3, x1 - 3, g - 44, "wht", 3)
        for y in (top + 10, top + 28):
            cv.box(x0 + 7, y, x1 - 7, y + 9, "gry", 2)
        window(cv, x0 + 2, g - 40, x1 - 2, g - 21, 1, 1, glass)
        cv.rect(x0 + 6, g - 43, x1 - 6, g - 42, "yel")
        face = g - 18
    else:
        blue, blued, bluel = BODY["van"]
        if front:
            cv.box(x0, top, x1, g - 40, "gry", 2)
            cv.rect(x0 + 2, top + 2, x1 - 2, g - 44, "gryl")
            for y in range(top + 12, g - 46, 11):
                cv.rect(x0 + 2, y, x1 - 2, y, "gryd")
            paint_body(cv, x0, g - 39, x1, g - 5, "van", 4)
            cv.rect(x0 + 3, g - 37, x1 - 3, g - 35, bluel)
            window(cv, x0 + 2, g - 33, x1 - 2, g - 21, 1, 1)
        else:
            paint_body(cv, x0 + 2, top, x1 - 2, top + 20, "van", 4)
            cv.rect(x0 + 4, top + 3, x1 - 4, top + 5, bluel)
            cv.box(x0, top + 17, x1, g - 5, "gry", 2)
            cv.rect(x0 + 2, top + 19, x1 - 2, g - 34, "gryl")
            cv.rect(x0 + 1, g - 32, x1 - 1, g - 6, "gry")
            cv.rect(W // 2 - 1, g - 31, W // 2, g - 7, "gryd")
            cv.rect(W // 2 - 4, g - 20, W // 2 - 3, g - 15, "ink")
            cv.rect(W // 2 + 2, g - 20, W // 2 + 3, g - 15, "ink")
        face = g - 18
    if front or model != "truck":
        cv.rect(x0 + 1, face, x1 - 1, face, dark if model != "truck" else BODY["van"][1])
    cv.box(x0 + 2, g - 14, x0 + 7, g - 10, lamp, 1)
    cv.box(x1 - 7, g - 14, x1 - 2, g - 10, lamp, 1)
    if front:
        for y in (g - 13, g - 11):
            cv.rect(x0 + 10, y, x1 - 10, y, "ink")
    else:
        cv.rect(W // 2 - 5, g - 13, W // 2 + 4, g - 10, "wht")
    cv.rect(x0 + 1, g - 8, x1 - 1, g - 6, "chrome")
    return cv.image()


def draw(model, d, frame):
    if d == "right":
        return side(model, frame)
    if d == "left":
        return side(model, frame).transpose(Image.FLIP_LEFT_RIGHT)
    return end(model, frame, d == "down")


def build():
    sheet = Image.new("RGBA", (W * 2, H * len(MODELS) * len(DIRS)), (0, 0, 0, 0))
    rows = {}
    for mi, m in enumerate(MODELS):
        for di, d in enumerate(DIRS):
            row = mi * len(DIRS) + di
            rows.setdefault(m, {})[d] = row
            for f in range(2):
                sheet.paste(draw(m, d, f), (f * W, row * H))
    meta = {
        "frame": {"w": W, "h": H, "origin": [0.5, 1]},
        "sheet": {"w": sheet.width, "h": sheet.height, "columns": 2},
        "directions": list(DIRS),
        "models": list(MODELS),
        "rows": rows,
        "wheel_frames": 2,
        "wheel_px": 7,
        "foot": {m: {"side": [LENGTH[m], SIDE_DEPTH[m]], "end": [FRONT_W[m], END_LENGTH[m]]} for m in MODELS},
    }
    return sheet, meta


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=OUT)
    a = ap.parse_args()
    sheet, meta = build()
    os.makedirs(a.out, exist_ok=True)
    sheet.save(os.path.join(a.out, "vehicles.png"))
    with open(os.path.join(a.out, "vehicles.json"), "w") as fh:
        json.dump(meta, fh, indent=2)
        fh.write("\n")
    print("vehicles.png %dx%d, %d models x %d directions" % (sheet.width, sheet.height, len(MODELS), len(DIRS)))


if __name__ == "__main__":
    main()
