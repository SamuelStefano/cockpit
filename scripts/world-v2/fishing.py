#!/usr/bin/env python3
"""Builds public/world/v2/ui/fishing.png: 8 frames of 32x24 (5 original fish, bobber, dipped bobber,
bite bubble) with the shared v2 palette. Deterministic.

Run from anywhere: python3 scripts/world-v2/fishing.py
"""
import os
import sys

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from pixkit import C  # noqa: E402

OUT = os.path.join(os.path.dirname(os.path.dirname(HERE)), "public", "world", "v2", "ui", "fishing.png")
W, H = 32, 24


def frame():
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im)


def fish(body, belly, fin, box, extra=None):
    im, d = frame()
    x0, y0, x1, y1 = box
    mid = (y0 + y1) // 2
    d.polygon([(x1 - 3, mid), (29, mid - 6), (29, mid + 6)], fill=C(fin), outline=C("ol0"))
    d.polygon([(x0 + 6, y0 + 2), (x0 + 11, y0 - 3), (x1 - 6, y0 + 2)], fill=C(fin), outline=C("ol0"))
    d.ellipse(box, fill=C(body), outline=C("ol0"))
    d.chord((x0 + 2, y0 + 2, x1 - 2, y1 - 1), 20, 160, fill=C(belly))
    d.rectangle((x0 + 4, mid - 3, x0 + 6, mid - 1), fill=C("wh"))
    d.point((x0 + 4, mid - 2), fill=C("ol0"))
    d.line((x0 + 1, mid + 2, x0 + 4, mid + 2), fill=C("ol0"))
    if extra:
        extra(d, mid)
    return im


def whiskers(d, mid):
    d.line((6, mid + 2, 1, mid + 7), fill=C("ol0"))
    d.line((8, mid + 3, 6, mid + 9), fill=C("ol0"))


def spikes(d, mid):
    for x, y, dx, dy in ((12, 4, -2, -3), (18, 4, 1, -3), (12, 20, -2, 3), (18, 20, 1, 3), (7, 7, -3, -2)):
        d.line((x, y, x + dx, y + dy), fill=C("ol0"))
    for x, y in ((14, 9), (19, 11), (16, 14)):
        d.point((x, y), fill=C("h1"))


def shine(d, mid):
    for x, y in ((13, mid - 3), (17, mid), (21, mid - 3)):
        d.line((x, y, x + 1, y + 2), fill=C("y2"))
    for x, y in ((3, 4), (27, 21)):
        d.line((x - 2, y, x + 2, y), fill=C("wh"))
        d.line((x, y - 2, x, y + 2), fill=C("wh"))


def bobber(dip):
    im, d = frame()
    if not dip:
        d.ellipse((12, 8, 19, 15), fill=C("wh"), outline=C("ol0"))
        d.chord((12, 8, 19, 15), 180, 360, fill=C("r1"), outline=C("ol0"))
        d.line((15, 5, 15, 8), fill=C("ol0"))
        d.arc((9, 12, 22, 18), 0, 180, fill=C("a3"))
    else:
        d.chord((12, 10, 19, 18), 180, 360, fill=C("r1"), outline=C("ol0"))
        d.arc((8, 11, 23, 19), 0, 360, fill=C("a3"))
        for x, y in ((8, 8), (23, 8), (11, 5), (20, 5)):
            d.rectangle((x, y, x + 1, y + 1), fill=C("wh"))
    return im


def bang():
    im, d = frame()
    d.ellipse((7, 0, 24, 18), fill=C("y1"), outline=C("ol0"))
    d.polygon([(13, 17), (16, 23), (19, 17)], fill=C("y1"), outline=C("ol0"))
    d.rectangle((14, 3, 17, 11), fill=C("r0"))
    d.rectangle((14, 13, 17, 15), fill=C("r0"))
    return im


def main():
    frames = [
        fish("a2", "a3", "a1", (6, 8, 23, 17)),
        fish("m2", "t3", "r1", (3, 5, 24, 19)),
        fish("w1", "t2", "w0", (3, 8, 25, 18), whiskers),
        fish("y0", "t4", "h2", (7, 4, 24, 20), spikes),
        fish("y1", "y2", "r1", (4, 6, 24, 19), shine),
        bobber(False),
        bobber(True),
        bang(),
    ]
    sheet = Image.new("RGBA", (W * len(frames), H), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        sheet.paste(f, (i * W, 0))
    sheet.save(OUT)
    print("fishing.png %dx%d ok" % sheet.size)


if __name__ == "__main__":
    main()
