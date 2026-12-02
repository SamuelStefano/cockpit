#!/usr/bin/env python3
"""Village traffic: 6 original vehicle models (hatch, van, bus, taxi, truck, motorbike) in 32x16 frames.

Sheet: 2 columns (wheel frame A, B) x 24 rows; row = model * 4 + direction, directions in the order
left, down, up, right (same as the bots). Own palette, drawn procedurally; nothing is copied from any game.
Anchor: bottom centre (0.5, 1). Writes public/world/v2/vehicles.png and vehicles.json.

Run: python3 scripts/world-v2/vehicles.py [--out DIR]
"""
import argparse
import json
import os

from PIL import Image

W, H = 32, 16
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


def body_box(cv, x0, y0, x1, y1, model):
    base, dark, light = BODY[model]
    cv.rect(x0, y0, x1, y1, base)
    cv.rect(x0, y1 - 1, x1, y1, dark)
    cv.rect(x0 + 1, y0, x1 - 1, y0, light)


def wheel(cv, cx, cy, r, frame):
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dx * dx + dy * dy <= r * r + r // 2:
                cv.put(cx + dx, cy + dy, "tire")
    spokes = ((0, -1), (0, 1)) if frame == 0 else ((-1, 0), (1, 0))
    cv.put(cx, cy, "hubd")
    for dx, dy in spokes:
        cv.put(cx + dx, cy + dy, "hub")


def side(model, frame):
    cv = Cv()
    base, dark, light = BODY[model]
    if model == "hatch":
        body_box(cv, 3, 8, 28, 12, model)
        cv.rect(8, 4, 21, 7, base)
        cv.rect(9, 5, 14, 7, "glass")
        cv.rect(16, 5, 20, 7, "glass")
        cv.rect(10, 3, 19, 3, light)
        cv.put(28, 9, "head")
        cv.put(3, 9, "tail")
        wheels = ((9, 13), (22, 13))
    elif model == "taxi":
        body_box(cv, 3, 8, 28, 12, model)
        cv.rect(8, 4, 22, 7, base)
        cv.rect(9, 5, 14, 7, "glass")
        cv.rect(16, 5, 21, 7, "glass")
        cv.rect(13, 2, 17, 3, "wht")
        cv.rect(13, 3, 17, 3, "ink")
        cv.rect(4, 10, 27, 10, "ink")
        cv.put(28, 9, "head")
        cv.put(3, 9, "tail")
        wheels = ((9, 13), (22, 13))
    elif model == "van":
        body_box(cv, 2, 3, 29, 12, model)
        cv.rect(22, 4, 28, 8, "glass")
        cv.rect(22, 4, 22, 8, "glassd")
        cv.rect(4, 6, 10, 8, "gryl")
        cv.rect(2, 9, 29, 9, "gryl")
        cv.put(29, 10, "head")
        cv.put(2, 10, "tail")
        wheels = ((8, 13), (23, 13))
    elif model == "bus":
        body_box(cv, 1, 2, 30, 12, model)
        for x in (3, 8, 13, 18, 23):
            cv.rect(x, 4, x + 3, 7, "glass")
        cv.rect(27, 4, 29, 9, "glass")
        cv.rect(1, 9, 30, 9, "wht")
        cv.rect(1, 3, 30, 3, "wht")
        cv.put(30, 11, "head")
        cv.put(1, 11, "tail")
        wheels = ((7, 13), (24, 13))
    elif model == "truck":
        cv.rect(1, 2, 20, 11, "gry")
        cv.rect(1, 2, 20, 2, "gryl")
        cv.rect(1, 10, 20, 11, "gryd")
        cv.rect(1, 6, 20, 6, "gryd")
        base, dark, light = BODY["van"]
        cv.rect(21, 5, 30, 12, base)
        cv.rect(21, 11, 30, 12, dark)
        cv.rect(22, 4, 28, 4, light)
        cv.rect(25, 5, 29, 8, "glass")
        cv.put(30, 10, "head")
        cv.put(1, 10, "tail")
        wheels = ((6, 13), (11, 13), (26, 13))
    else:
        cv.rect(11, 8, 19, 10, "grn")
        cv.rect(11, 10, 19, 10, "grnd")
        cv.rect(19, 5, 21, 8, "gry")
        cv.rect(8, 7, 11, 8, "ink")
        cv.rect(14, 4, 17, 7, "shirt")
        cv.rect(15, 1, 18, 3, "skin")
        cv.rect(15, 1, 18, 1, "ink")
        cv.put(22, 9, "head")
        cv.put(7, 9, "tail")
        wheels = ((9, 12), (23, 12))
    for cx, cy in wheels:
        wheel(cv, cx, cy, 2 if model != "motorbike" else 3, frame)
    return cv.image()


FRONT_W = {"hatch": 14, "van": 15, "bus": 16, "taxi": 14, "truck": 16, "motorbike": 5}


def end(model, frame, front):
    cv = Cv()
    base, dark, light = BODY[model]
    w = FRONT_W[model]
    x0 = (W - w) // 2
    x1 = x0 + w - 1
    lamp = "head" if front else "tail"
    if model == "motorbike":
        cv.rect(14, 5, 17, 9, "shirt")
        cv.rect(14, 2, 17, 4, "skin")
        cv.rect(14, 2, 17, 2, "ink")
        cv.rect(15, 10, 16, 14, "tire")
        cv.put(15 + frame, 11, "hubd")
        cv.rect(14, 8, 17, 8, "grn")
        cv.put(15, 9 if front else 8, lamp)
        return cv.image()
    top = {"van": 1, "bus": 1, "truck": 1}.get(model, 3)
    body_box(cv, x0, top, x1, 12, model)
    if model in ("hatch", "taxi"):
        cv.rect(x0 + 2, top + 1, x1 - 2, top + 4, "glass" if front else "glassd")
        cv.rect(x0, top + 5, x1, top + 5, light)
    else:
        cv.rect(x0 + 1, top + 1, x1 - 1, top + 5, "glass" if front else "glassd")
    if model == "taxi":
        cv.rect(x0 + 4, 1, x1 - 4, 2, "wht")
        cv.rect(x0 + 4, 2, x1 - 4, 2, "ink")
    if model == "truck" and not front:
        cv.rect(x0, top + 1, x1, 9, "gry")
        cv.rect(x0, top + 5, x1, top + 5, "gryd")
    cv.rect(x0 + 1, 10, x0 + 2, 10, lamp)
    cv.rect(x1 - 2, 10, x1 - 1, 10, lamp)
    cv.rect(x0 + 3, 11, x1 - 3, 11, "chrome")
    for tx in (x0 - 1, x1 + 1):
        cv.rect(tx, 10 + frame, tx, 13 + frame, "tire")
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
        "wheel_px": 5,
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
