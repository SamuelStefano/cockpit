"""Per-house identity kit: themed floors, interior walls, furniture, roof decorations, exterior walls and yard
props. Same 48-colour palette and Part shading as furniture.py / buildings.py. Every item is appended at the end
of its atlas so the older tile ids never move."""
import math
import random

import numpy as np
from PIL import Image

from pixkit import (T, C, R, rgb, blank, fill, put, hline, vline, rect, grid, m_ellipse, m_rect, m_rrect, m_poly,
                    m_capsule, Part, draw_parts)
import furniture as fu
import buildings as bd


def P(name, mask, ramp, z, **kw):
    return Part(name, mask, ramp, z, **kw)


# ================================================================ floors (tileable 32x32)
def floor_concrete():
    im = fill(T, T, "m2")
    rnd = random.Random(31)
    for _ in range(40):
        put(im, rnd.randrange(T), rnd.randrange(T), C(rnd.choice(["m1", "t2", "m1"])))
    hline(im, 0, 31, 0, "m1")
    vline(im, 0, 0, 31, "m1")
    hline(im, 0, 31, 1, "t2")
    # a yellow safety stripe dash on the joint
    for x in range(4, 12):
        put(im, x, 16, C("y0"))
    return im


def floor_parquet():
    im = fill(T, T, "w2")
    for by in range(0, 32, 8):
        for bx in range(0, 32, 8):
            horiz = ((bx + by) // 8) % 2 == 0
            for k in range(0, 8, 4):
                if horiz:
                    hline(im, bx, bx + 7, by + k, "w1")
                    hline(im, bx, bx + 7, by + k + 1, "w3")
                else:
                    vline(im, bx + k, by, by + 7, "w1")
                    vline(im, bx + k + 1, by, by + 7, "w3")
    return im


def floor_stone():
    im = fill(T, T, "t2")
    slabs = [(0, 0, 13, 10), (14, 0, 31, 10), (0, 11, 9, 20), (10, 11, 24, 20), (25, 11, 31, 20), (0, 21, 17, 31),
             (18, 21, 31, 31)]
    for k, (x0, y0, x1, y1) in enumerate(slabs):
        rect(im, x0, y0, x1, y1, ["t2", "t3", "t2", "t1"][k % 4] if k % 3 else "t3")
        hline(im, x0, x1, y0, "t1")
        vline(im, x0, y0, y1, "t1")
        put(im, x0 + 1, y0 + 1, C("t4"))
    return im


def floor_raised():
    im = fill(T, T, "m1")
    rect(im, 1, 1, 30, 30, "m2")
    hline(im, 0, 31, 0, "m0")
    vline(im, 0, 0, 31, "m0")
    hline(im, 1, 30, 1, "t2")
    for x in range(6, 27, 4):
        for y in range(6, 27, 4):
            put(im, x, y, C("m1"))
    return im


def floor_studio():
    im = fill(T, T, "m0")
    for p in range(4):
        y0 = p * 8
        hline(im, 0, 31, y0, "ol0")
        hline(im, 0, 31, y0 + 1, "m1")
        vline(im, [5, 21, 12, 27][p], y0, y0 + 7, "ol0")
    return im


def floor_marble():
    im = fill(T, T, "t4")
    for q in range(2):
        for r in range(2):
            if (q + r) % 2:
                rect(im, q * 16, r * 16, q * 16 + 15, r * 16 + 15, "wh")
    for t in range(30):
        put(im, t, int(8 + 6 * math.sin(t / 5.0)), C("t2"))
    hline(im, 0, 31, 0, "t3")
    vline(im, 0, 0, 31, "t3")
    return im


# ================================================================ interior walls (32x64, pieces l/m/r/s)
IWALLS = {"brick": ("h2", "h3", "h1", "h0"), "night": ("p0", "p1", "m0", "ol0"),
          "rose": ("k1", "s3", "k0", "r0"), "foam": ("p1", "p2", "p0", "ol0")}


def iwall(colour, piece):
    base, hi, lo, dark = IWALLS[colour]
    im = fill(T, 64, base)
    a = np.array(im)
    ys, xs = np.mgrid[0:64, 0:T]
    if colour == "brick":
        row = ys // 5
        bx = (xs + (row % 2) * 5) % 10
        a[(ys % 5 == 4) | (bx == 9), :3] = rgb("t1")
        a[(ys % 5 == 0) & (bx < 3), :3] = rgb(hi)
        alt = ((xs + (row % 2) * 5) // 10 + row * 3) % 5 == 0
        a[alt & (ys % 5 < 4) & (bx < 9), :3] = rgb(lo)
    elif colour == "night":
        a[(xs % 8 == 0), :3] = rgb(lo)
        a[(xs % 8 == 1), :3] = rgb(hi)
        led = ((xs * 7 + ys * 3) % 23 == 0) & (xs % 8 > 2)
        a[led, :3] = rgb("g2")
        a[((xs * 5 + ys) % 41 == 0) & (xs % 8 > 2), :3] = rgb("a2")
    elif colour == "rose":
        a[(xs % 10) < 5, :3] = rgb(hi)
        a[(xs % 10) == 5, :3] = rgb(lo)
    elif colour == "foam":
        cx, cy = xs % 8, ys % 8
        a[(cx + cy) < 4, :3] = rgb(hi)
        a[(cx + cy) > 10, :3] = rgb(lo)
        a[(cx == 7) | (cy == 7), :3] = rgb(dark)
    im = Image.fromarray(a, "RGBA")
    hline(im, 0, 31, 0, dark)
    hline(im, 0, 31, 1, "t4")
    hline(im, 0, 31, 2, "t2")
    hline(im, 0, 31, 3, lo)
    hline(im, 0, 31, 56, "wh")
    rect(im, 0, 57, 31, 61, "t4" if colour != "night" else "m1")
    hline(im, 0, 31, 62, "t2" if colour != "night" else "m0")
    hline(im, 0, 31, 63, "ol1")
    if piece in ("l", "s"):
        vline(im, 0, 0, 63, dark)
        vline(im, 1, 4, 62, lo)
    if piece in ("r", "s"):
        vline(im, 31, 0, 63, dark)
        vline(im, 30, 4, 62, lo)
    return im


# ================================================================ furniture
TOP = ["w0", "w2", "w3", "t4"]


def workbench():
    W, H = 64, T
    im = blank(W, H)
    draw_parts(im, [P("legs", m_rect(W, H, 3, 14, 6, 30) | m_rect(W, H, 57, 14, 60, 30), R["dark_wood"], 0),
                    P("shelf", m_rect(W, H, 3, 24, 60, 27), R["wood"], 1),
                    P("top", m_rect(W, H, 0, 4, 63, 15), TOP, 2, light=True),
                    P("vise", m_rect(W, H, 4, 0, 13, 6), R["steel"], 3),
                    P("hammer", m_rect(W, H, 22, 8, 33, 9) | m_rect(W, H, 31, 5, 34, 11), R["steel"], 3),
                    P("handle", m_rect(W, H, 20, 8, 28, 9), R["red"], 4, outline=False),
                    P("lens", m_ellipse(W, H, 46, 8, 4, 4), R["steel"], 3),
                    P("bug", m_ellipse(W, H, 46, 8, 2, 2), R["green"], 5, outline=False)])
    rect(im, 8, 21, 14, 23, "r1")
    rect(im, 40, 20, 50, 23, "a1")
    put(im, 45, 6, C("wh"))
    return im


def pegboard():
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("board", m_rect(W, H, 1, 3, 30, 28), ["w0", "w2", "w3", "t3"], 1, light=True)])
    for x in range(4, 29, 4):
        for y in range(6, 27, 4):
            put(im, x, y, C("w1"))
    draw_parts(im, [P("wrench", m_capsule(W, H, (6, 8), (6, 22), 1), R["steel"], 2),
                    P("saw", m_poly(W, H, [(11, 8), (19, 8), (19, 18), (11, 12)]), R["steel"], 2),
                    P("grip", m_rect(W, H, 11, 6, 14, 9), R["red"], 3),
                    P("driver", m_rect(W, H, 23, 6, 25, 12), R["yellow"], 2),
                    P("tip", m_rect(W, H, 24, 13, 24, 22), R["steel"], 3, outline=False),
                    P("tape", m_ellipse(W, H, 15, 23, 3, 3), R["yellow"], 2)])
    return im


def toolbox():
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("box", m_rrect(W, H, 3, 10, 28, 29, 1), R["red"], 1, band=1, light=True),
                    P("lid", m_rect(W, H, 3, 10, 28, 14), ["r0", "r0", "r1", "r2"], 2),
                    P("handle", m_rect(W, H, 11, 5, 20, 7) | m_rect(W, H, 11, 5, 12, 10) | m_rect(W, H, 19, 5, 20, 10),
                      R["metal"], 3)])
    hline(im, 6, 25, 19, "r0")
    rect(im, 14, 15, 17, 17, "t3")
    return im


def bug_jars():
    W, H = T, 64
    im = blank(W, H)
    draw_parts(im, [P("frame", m_rect(W, H, 1, 4, 30, 62), R["wood"], 1, band=1, light=True),
                    P("back", m_rect(W, H, 4, 7, 27, 59), ["w0", "w0", "w0", "w1"], 2, outline=False, band=-1)])
    bugs = ["g2", "r1", "y1", "k1", "a2", "g2"]
    k = 0
    for b in (22, 40, 58):
        hline(im, 4, 27, b, "w2")
        for x0 in (5, 17):
            draw_parts(im, [P("jar%d" % k, m_rrect(W, H, x0, b - 12, x0 + 9, b - 1, 2), ["a0", "a2", "a3", "wh"], 3,
                              band=0, light=True),
                            P("cap%d" % k, m_rect(W, H, x0 + 1, b - 14, x0 + 8, b - 12), R["metal"], 4)])
            c = bugs[k % len(bugs)]
            rect(im, x0 + 3, b - 7, x0 + 6, b - 5, c)
            put(im, x0 + 2, b - 6, C("ol0"))
            put(im, x0 + 7, b - 6, C("ol0"))
            k += 1
    return im


def gold_bars():
    W, H = T, T
    im = blank(W, H)
    parts = []
    for k, (x, y) in enumerate(((3, 22), (13, 22), (21, 22), (8, 16), (17, 16), (12, 10))):
        parts.append(P("bar%d" % k, m_poly(W, H, [(x + 1, y), (x + 8, y), (x + 9, y + 6), (x, y + 6)]),
                       ["w1", "y0", "y1", "y2"], k, band=0, light=True))
    draw_parts(im, [P("pallet", m_rect(W, H, 1, 28, 30, 31), R["wood"], -1)] + parts)
    return im


def safe():
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("body", m_rrect(W, H, 3, 4, 28, 30, 2), ["ol0", "m0", "m1", "m2"], 1, band=1, light=True),
                    P("door", m_rect(W, H, 6, 7, 25, 27), ["m0", "m0", "m1", "m2"], 2, band=0),
                    P("dial", m_ellipse(W, H, 14, 16, 4, 4), R["yellow"], 3),
                    P("lever", m_rect(W, H, 20, 14, 23, 19), R["steel"], 3)])
    put(im, 14, 13, C("ol0"))
    return im


def money_bags():
    W, H = T, T
    im = blank(W, H)
    for k, (cx, cy, r) in enumerate(((10, 21, 7), (22, 22, 6))):
        draw_parts(im, [P("bag%d" % k, m_ellipse(W, H, cx, cy, r, r - 1), ["t0", "t1", "t2", "t3"], k * 2,
                          band=1, light=True),
                        P("tie%d" % k, m_rect(W, H, cx - 2, cy - r - 2, cx + 1, cy - r + 1), R["wood"], k * 2 + 1)])
        for dx, dy in ((0, -2), (-1, -1), (0, 0), (1, 1), (0, 2)):
            put(im, cx + dx, cy + dy, C("g1"))
        vline(im, cx, cy - 3, cy + 3, "g0")
    return im


def teller_counter():
    W, H = 64, T
    im = blank(W, H)
    draw_parts(im, [P("cab", m_rect(W, H, 0, 14, 63, 30), R["dark_wood"], 1, band=0, light=True),
                    P("top", m_rect(W, H, 0, 10, 63, 15), ["t1", "t3", "t4", "wh"], 2, light=True)])
    for x in range(4, 62, 3):
        vline(im, x, 0, 9, "y0")
    hline(im, 2, 61, 0, "y1")
    for x in range(8, 60, 16):
        rect(im, x, 18, x + 9, 27, "w0")
        hline(im, x, x + 9, 18, "w2")
    rect(im, 28, 11, 35, 13, "g1")
    return im


def mic_stand():
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("base", m_ellipse(W, H, 16, 29, 7, 2), R["metal"], 0),
                    P("pole", m_rect(W, H, 15, 8, 16, 29), R["steel"], 1, outline=False),
                    P("arm", m_capsule(W, H, (16, 9), (22, 5), 0.8), R["steel"], 2, outline=False),
                    P("mic", m_rrect(W, H, 20, 0, 26, 8, 2), ["ol0", "m0", "m1", "m2"], 3, light=True)])
    for y in (2, 4, 6):
        hline(im, 21, 25, y, "m0")
    return im


def on_air():
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("box", m_rrect(W, H, 1, 8, 30, 21, 2), ["ol0", "m0", "m0", "m1"], 1),
                    P("lit", m_rect(W, H, 3, 10, 28, 19), ["r0", "r0", "r1", "r2"], 2, outline=False, light=True)])
    # "ON AIR" in 3x5 blocks
    for x0, word in ((5, [0b111, 0b101, 0b101, 0b101, 0b111]),
                     (9, [0b101, 0b111, 0b111, 0b111, 0b101]),
                     (16, [0b010, 0b101, 0b111, 0b101, 0b101]),
                     (20, [0b111, 0b010, 0b010, 0b010, 0b111]),
                     (24, [0b110, 0b101, 0b110, 0b101, 0b101])):
        for j, bits in enumerate(word):
            for i in range(3):
                if bits >> (2 - i) & 1:
                    put(im, x0 + i, 12 + j, C("wh"))
    return im


def mixing_desk():
    W, H = 64, T
    im = blank(W, H)
    draw_parts(im, [P("legs", m_rect(W, H, 4, 20, 7, 30) | m_rect(W, H, 56, 20, 59, 30), R["metal"], 0),
                    P("body", m_poly(W, H, [(2, 6), (61, 6), (63, 22), (0, 22)]), ["ol0", "m0", "m1", "m2"], 1,
                      band=0, light=True)])
    for k in range(10):
        x = 6 + k * 5
        vline(im, x, 9, 19, "ol0")
        y = 10 + (k * 7) % 8
        rect(im, x - 1, y, x + 1, y + 1, ["y1", "r2", "a3", "g3"][k % 4])
    for k in range(6):
        put(im, 8 + k * 9, 7, C("g2" if k % 3 else "r1"))
    return im


def vinyl_shelf():
    W, H = T, 64
    im = blank(W, H)
    draw_parts(im, [P("frame", m_rect(W, H, 1, 4, 30, 62), R["dark_wood"], 1, band=1, light=True)])
    covers = ["r1", "y1", "a2", "k1", "g2", "h3", "p2", "wh", "y0", "a1"]
    k = 0
    for b in (22, 40, 58):
        hline(im, 3, 28, b, "w1")
        for x in range(4, 27, 3):
            c = covers[k % len(covers)]
            k += 1
            rect(im, x, b - 13, x + 1, b - 1, c)
        draw_parts(im, [P("disc%d" % b, m_ellipse(W, H, 22, b - 8, 6, 6), ["ol0", "ol0", "m0", "m1"], 3)])
        put(im, 22, b - 8, C("r1"))
    return im


def speaker():
    W, H = T, 64
    im = blank(W, H)
    draw_parts(im, [P("box", m_rrect(W, H, 4, 6, 27, 62, 2), R["dark_wood"], 1, band=1, light=True),
                    P("tw", m_ellipse(W, H, 16, 18, 5, 5), ["ol0", "m0", "m1", "m2"], 2, light=True),
                    P("woof", m_ellipse(W, H, 16, 42, 9, 9), ["ol0", "m0", "m1", "m2"], 2, light=True),
                    P("cone", m_ellipse(W, H, 16, 42, 3, 3), R["steel"], 3)])
    return im


def reading_table():
    W, H = 64, T
    im = blank(W, H)
    draw_parts(im, [P("legs", m_rect(W, H, 3, 14, 6, 30) | m_rect(W, H, 57, 14, 60, 30), R["dark_wood"], 0),
                    P("top", m_rect(W, H, 0, 6, 63, 16), ["w0", "w1", "w2", "w3"], 1, light=True),
                    P("book", m_poly(W, H, [(10, 8), (20, 6), (30, 8), (30, 14), (20, 12), (10, 14)]),
                      R["white"], 2, band=0),
                    P("lamp", m_rect(W, H, 46, 0, 54, 4) | m_rect(W, H, 49, 4, 51, 10), R["green"], 3),
                    P("stack", m_rect(W, H, 36, 7, 42, 13), R["red"], 2)])
    vline(im, 20, 7, 12, "t2")
    for y in (9, 11):
        hline(im, 12, 18, y, "t1")
        hline(im, 22, 28, y, "t1")
    hline(im, 36, 42, 10, "y1")
    return im


def globe():
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("stand", m_rect(W, H, 14, 22, 17, 28) | m_ellipse(W, H, 16, 29, 7, 2), R["wood"], 0),
                    P("ring", m_ellipse(W, H, 16, 13, 11, 11) & ~m_ellipse(W, H, 16, 13, 9, 9), R["yellow"], 2),
                    P("sea", m_ellipse(W, H, 16, 13, 8, 8), R["water"], 1, light=True)])
    for (x, y) in ((12, 9), (13, 9), (13, 10), (14, 11), (12, 12), (18, 14), (19, 14), (19, 15), (18, 16), (20, 9)):
        put(im, x, y, C("q3"))
    return im


def book_pile():
    W, H = T, T
    im = blank(W, H)
    cols = [R["red"], R["blue"], R["green"], R["yellow"], R["navy"]]
    y = 28
    for k in range(5):
        w = 18 - (k % 2) * 4
        x = 7 + (k * 3) % 5
        draw_parts(im, [P("b%d" % k, m_rect(W, H, x, y - 4, x + w, y), cols[k], k, band=0)])
        hline(im, x + 1, x + w - 1, y - 2, "t4")
        y -= 5
    return im


def camera_tripod():
    W, H = T, 64
    im = blank(W, H)
    draw_parts(im, [P("legs", m_capsule(W, H, (16, 26), (5, 62), 1) | m_capsule(W, H, (16, 26), (27, 62), 1) |
                      m_capsule(W, H, (16, 26), (16, 60), 1), R["metal"], 0),
                    P("body", m_rrect(W, H, 6, 12, 24, 25, 2), ["ol0", "m0", "m1", "m2"], 1, light=True),
                    P("lens", m_rect(W, H, 24, 15, 30, 22), ["ol0", "m0", "m1", "a2"], 2),
                    P("top", m_rect(W, H, 9, 9, 14, 12), ["ol0", "m0", "m1", "m2"], 2)])
    put(im, 20, 15, C("r1"))
    return im


def softbox():
    W, H = T, 64
    im = blank(W, H)
    draw_parts(im, [P("legs", m_capsule(W, H, (16, 30), (6, 62), 1) | m_capsule(W, H, (16, 30), (26, 62), 1),
                      R["metal"], 0),
                    P("pole", m_rect(W, H, 15, 20, 16, 60), R["steel"], 1, outline=False),
                    P("box", m_poly(W, H, [(3, 2), (28, 2), (24, 22), (7, 22)]), ["ol0", "m0", "m1", "m2"], 2),
                    P("diff", m_poly(W, H, [(5, 4), (26, 4), (23, 20), (8, 20)]), ["t3", "t4", "wh", "wh"], 3,
                      outline=False)])
    return im


def poster_film():
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("frame", m_rect(W, H, 4, 1, 27, 30), R["dark_wood"], 1),
                    P("art", m_rect(W, H, 6, 3, 25, 28), ["p0", "p0", "p1", "p2"], 2, outline=False)])
    draw_parts(im, [P("reel", m_ellipse(W, H, 15, 12, 6, 6), R["steel"], 3)])
    for (x, y) in ((15, 9), (12, 12), (18, 12), (15, 15)):
        put(im, x, y, C("ol0"))
    hline(im, 8, 23, 23, "y1")
    hline(im, 10, 21, 25, "k1")
    return im


def cctv_wall():
    W, H = 64, T
    im = blank(W, H)
    draw_parts(im, [P("frame", m_rect(W, H, 1, 2, 62, 29), ["ol0", "m0", "m0", "m1"], 1)])
    scenes = ["g1", "a1", "p2", "q2", "a0", "g0"]
    k = 0
    for r in range(2):
        for c in range(3):
            x0, y0 = 4 + c * 20, 5 + r * 12
            rect(im, x0, y0, x0 + 16, y0 + 9, scenes[k])
            hline(im, x0, x0 + 16, y0 + 7, "m1")
            rect(im, x0 + 3 + k, y0 + 3, x0 + 5 + k, y0 + 6, "s2")
            put(im, x0 + 15, y0 + 1, C("r1"))
            k += 1
    return im


def locker():
    W, H = T, 64
    im = blank(W, H)
    draw_parts(im, [P("body", m_rect(W, H, 2, 4, 29, 62), ["m0", "m1", "m2", "a3"], 1, band=1, light=True)])
    vline(im, 15, 5, 61, "m0")
    vline(im, 16, 5, 61, "a3")
    for x0 in (5, 19):
        for y in (8, 10, 12):
            hline(im, x0, x0 + 7, y, "m0")
        rect(im, x0 + 6, 30, x0 + 7, 36, "t3")
    return im


def radar_console():
    W, H = 64, T
    im = blank(W, H)
    draw_parts(im, [P("body", m_rect(W, H, 0, 8, 63, 30), ["ol0", "m0", "m1", "m2"], 1, band=0, light=True),
                    P("scope", m_ellipse(W, H, 18, 10, 11, 9), ["ol0", "g0", "g0", "g1"], 2),
                    P("panel", m_rect(W, H, 34, 3, 60, 14), ["ol0", "p0", "p0", "p1"], 2)])
    X, Y = grid(W, H)
    a = np.array(im)
    ring = (np.abs(np.hypot(X - 18 + 0.5, Y - 10 + 0.5) - 5) < 0.5) & (a[..., 3] > 0)
    a[ring, :3] = rgb("g2")
    im = Image.fromarray(a, "RGBA")
    for t in range(8):
        put(im, 18 + t, 10 - t // 2, C("g3"))
    put(im, 13, 7, C("y1"))
    put(im, 22, 14, C("r2"))
    for k in range(5):
        hline(im, 37, 37 + 3 + (k * 5) % 17, 5 + k * 2, ["a2", "g2", "y1", "a3", "k1"][k])
    for x in range(36, 60, 4):
        put(im, x, 22, C(["g2", "y1", "r1"][x % 3]))
    return im


def map_wall():
    W, H = 64, T
    im = blank(W, H)
    draw_parts(im, [P("frame", m_rect(W, H, 1, 2, 62, 29), R["dark_wood"], 1),
                    P("sea", m_rect(W, H, 3, 4, 60, 27), R["water"], 2, outline=False),
                    P("land", m_ellipse(W, H, 16, 13, 9, 6) | m_ellipse(W, H, 42, 18, 12, 6) |
                      m_ellipse(W, H, 48, 9, 5, 3), ["q1", "q2", "q3", "q4"], 3, outline=False)])
    for (x, y, c) in ((14, 12, "r1"), (40, 18, "r1"), (48, 9, "y1"), (25, 22, "y1")):
        rect(im, x, y, x + 1, y + 1, c)
    for t in range(0, 26, 2):
        put(im, 15 + t, 13 + t // 5, C("r2"))
    return im


def planter():
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("box", m_rect(W, H, 1, 18, 30, 30), R["wood"], 1, band=1, light=True),
                    P("soil", m_rect(W, H, 3, 16, 28, 19), ["w0", "w0", "w0", "w1"], 2, outline=False)])
    rnd = random.Random(5)
    for k in range(7):
        x = 4 + k * 4
        h = rnd.randint(6, 12)
        vline(im, x, 18 - h, 17, "q1")
        put(im, x - 1, 16 - h // 2, C("q3"))
        draw_parts(im, [P("f%d" % k, m_ellipse(W, H, x, 17 - h, 2, 2), [["r0", "r1", "r1", "r2"], R["yellow"],
                                                                         R["pink"]][k % 3], 3 + k)])
    hline(im, 3, 28, 23, "w1")
    return im


def watering_can():
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("body", m_rrect(W, H, 9, 14, 22, 29, 2), R["green"], 1, band=1, light=True),
                    P("spout", m_capsule(W, H, (22, 24), (29, 13), 1.2), R["green"], 0),
                    P("handle", m_ellipse(W, H, 15, 13, 6, 5) & ~m_ellipse(W, H, 15, 13, 4, 3) &
                      m_rect(W, H, 0, 0, 31, 15), R["green"], 2)])
    return im


def chalkboard():
    W, H = 64, T
    im = blank(W, H)
    draw_parts(im, [P("frame", m_rect(W, H, 1, 2, 62, 28), R["wood"], 1, light=True),
                    P("slate", m_rect(W, H, 4, 5, 59, 24), ["q0", "q0", "q1", "q1"], 2, outline=False)])
    # a sum, a check mark and a tiny Tera leaf in chalk
    for x in range(8, 30, 2):
        put(im, x, 9, C("wh"))
    for (x, y) in ((8, 13), (9, 13), (10, 13), (12, 12), (12, 13), (12, 14), (11, 13), (13, 13), (16, 13),
                   (17, 13), (18, 13), (20, 12), (21, 13), (22, 14)):
        put(im, x, y, C("wh"))
    for t in range(5):
        put(im, 34 + t, 14 + t // 2, C("g2"))
    for t in range(9):
        put(im, 39 + t, 16 - t, C("g2"))
    for (x, y) in ((52, 10), (53, 9), (54, 9), (55, 10), (54, 11), (53, 11), (53, 12)):
        put(im, x, y, C("g3"))
    hline(im, 8, 20, 19, "y2")
    rect(im, 4, 25, 59, 27, "w1")
    rect(im, 10, 25, 13, 26, "wh")
    rect(im, 40, 25, 42, 26, "k1")
    return im


def beanbag(colour="green"):
    W, H = T, T
    im = blank(W, H)
    ramp = {"green": ["g0", "g1", "g2", "g3"], "pink": R["pink"], "yellow": R["yellow"]}[colour]
    draw_parts(im, [P("bag", m_ellipse(W, H, 16, 21, 13, 9) | m_ellipse(W, H, 14, 14, 9, 7), ramp, 1, band=1,
                      light=True)])
    vline(im, 16, 18, 26, ramp[1])
    return im


def arcade():
    W, H = T, 64
    im = blank(W, H)
    draw_parts(im, [P("cab", m_poly(W, H, [(3, 4), (28, 4), (28, 62), (3, 62)]), ["ol0", "p0", "p1", "p2"], 1, band=1,
                      light=True),
                    P("marq", m_rect(W, H, 5, 6, 26, 12), ["r0", "y0", "y1", "y2"], 2),
                    P("screen", m_rect(W, H, 6, 15, 25, 30), ["ol0", "ol0", "m0", "m0"], 2),
                    P("deck", m_poly(W, H, [(3, 32), (28, 32), (30, 40), (1, 40)]), ["ol0", "m0", "m1", "m2"], 3)])
    for (x, y, c) in ((10, 20, "g2"), (11, 20, "g2"), (18, 24, "y1"), (14, 26, "k1"), (20, 18, "a2")):
        put(im, x, y, C(c))
    rect(im, 8, 35, 9, 37, "r1")
    rect(im, 18, 35, 19, 36, "a2")
    rect(im, 22, 35, 23, 36, "y1")
    rect(im, 13, 46, 18, 50, "m0")
    put(im, 15, 48, C("y1"))
    return im


def coffee_machine():
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("body", m_rrect(W, H, 6, 2, 25, 30, 2), R["steel"], 1, band=1, light=True),
                    P("bay", m_rect(W, H, 9, 15, 22, 27), ["ol0", "m0", "m0", "m1"], 2),
                    P("cup", m_rect(W, H, 13, 22, 18, 27), R["white"], 3),
                    P("panel", m_rect(W, H, 9, 5, 22, 11), ["ol0", "p0", "p1", "p2"], 2)])
    put(im, 11, 8, C("g2"))
    put(im, 14, 8, C("r1"))
    vline(im, 15, 16, 21, "w1")
    return im


def flag_stand():
    W, H = T, 64
    im = blank(W, H)
    draw_parts(im, [P("base", m_ellipse(W, H, 9, 60, 6, 2), R["yellow"], 0),
                    P("pole", m_rect(W, H, 8, 4, 9, 60), R["yellow"], 1, outline=False),
                    P("flag", m_poly(W, H, [(10, 6), (28, 8), (27, 24), (10, 27)]), R["green"], 2, light=True)])
    draw_parts(im, [P("dia", m_poly(W, H, [(18, 10), (25, 16), (18, 23), (12, 16)]), R["yellow"], 3)])
    draw_parts(im, [P("orb", m_ellipse(W, H, 18, 16, 3, 3), R["blue"], 4)])
    put(im, 8, 2, C("y1"))
    put(im, 9, 2, C("y1"))
    return im


def bust():
    W, H = T, 64
    im = blank(W, H)
    draw_parts(im, [P("plinth", m_rect(W, H, 7, 34, 24, 62), R["white"], 0, band=1, light=True),
                    P("shoulders", m_ellipse(W, H, 16, 34, 10, 6) & m_rect(W, H, 0, 0, 31, 34), R["stone"], 1,
                      light=True),
                    P("head", m_ellipse(W, H, 16, 20, 6, 8), R["stone"], 2, light=True)])
    hline(im, 7, 24, 40, "t2")
    hline(im, 7, 24, 58, "t2")
    return im


def ac_unit():
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("body", m_rrect(W, H, 2, 6, 29, 20, 2), R["white"], 1, band=1, light=True)])
    for y in (15, 17):
        hline(im, 5, 26, y, "t1")
    put(im, 25, 9, C("g2"))
    for t in range(3):
        put(im, 10 + t * 5, 23 + t % 2, C("a3"))
    return im


def ups():
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("body", m_rrect(W, H, 4, 4, 27, 30, 1), ["ol0", "m0", "m1", "m2"], 1, band=1, light=True),
                    P("lcd", m_rect(W, H, 8, 8, 23, 13), ["ol0", "g0", "g0", "g1"], 2)])
    for k in range(4):
        rect(im, 9 + k * 4, 10, 10 + k * 4, 11, "g2" if k < 3 else "m1")
    for y in range(17, 28, 3):
        hline(im, 7, 24, y, "m0")
    put(im, 23, 16, C("y1"))
    return im


def cable_tray():
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("tray", m_rect(W, H, 0, 10, 31, 20), R["metal"], 1)])
    for k, c in enumerate(("a1", "y0", "r1", "g1")):
        hline(im, 0, 31, 12 + k * 2, c)
    return im


INTERIOR_ITEMS = [
    # name, fn, kind (block | tall | wall | thin)
    ("workbench", workbench, "block"), ("pegboard", pegboard, "wall"), ("toolbox", toolbox, "block"),
    ("bug_jars", bug_jars, "tall"), ("gold_bars", gold_bars, "block"), ("safe", safe, "block"),
    ("money_bags", money_bags, "block"), ("teller_counter", teller_counter, "block"),
    ("mic_stand", mic_stand, "block"), ("on_air", on_air, "wall"), ("mixing_desk", mixing_desk, "block"),
    ("vinyl_shelf", vinyl_shelf, "tall"), ("speaker", speaker, "tall"), ("reading_table", reading_table, "block"),
    ("globe", globe, "block"), ("book_pile", book_pile, "block"), ("camera_tripod", camera_tripod, "tall"),
    ("softbox", softbox, "tall"), ("poster_film", poster_film, "wall"), ("cctv_wall", cctv_wall, "wall"),
    ("locker", locker, "tall"), ("radar_console", radar_console, "block"), ("map_wall", map_wall, "wall"),
    ("planter", planter, "block"), ("watering_can", watering_can, "block"), ("chalkboard", chalkboard, "wall"),
    ("beanbag_green", lambda: beanbag("green"), "block"), ("beanbag_pink", lambda: beanbag("pink"), "block"),
    ("beanbag_yellow", lambda: beanbag("yellow"), "block"), ("arcade", arcade, "tall"),
    ("coffee_machine", coffee_machine, "block"), ("flag_stand", flag_stand, "tall"), ("bust", bust, "tall"),
    ("ac_unit", ac_unit, "wall"), ("ups", ups, "block"), ("cable_tray", cable_tray, "wall"),
]
FLOORS = [("floor_concrete", floor_concrete), ("floor_parquet", floor_parquet), ("floor_stone", floor_stone),
          ("floor_raised", floor_raised), ("floor_studio", floor_studio), ("floor_marble", floor_marble)]


def add_interior(A):
    """appends the themed kit to tiles-interior (call last)"""
    A.section("themed floors")
    for name, fn in FLOORS:
        A.add(name, fn())
    A.section("themed walls")
    for colour in IWALLS:
        for p in ("l", "m", "r", "s"):
            A.add("wall_%s_%s" % (colour, p), iwall(colour, p), {"block": True})
    A.section("themed furniture")
    for name, fn, kind in INTERIOR_ITEMS:
        img = fn()
        if kind == "wall":
            A.add(name, img, {"layer": "wall"})
            continue
        if kind == "block":
            A.add(name, img, {"block": True})
        else:
            h = img.height // T
            A.add(name, img, tile_props=lambda i, j, h=h: {"block": True} if j == h - 1 else {"layer": "above"})
        A.add(name + "_shadow", fu.drop_shadow(img), {"overlay": "shadow"}, info={"layer_of": name, "offset": [0, 0]})


# ================================================================ exterior: walls
EWALLS = {"stone": {"base": "t2", "hi": "t3", "lo": "t1", "out": "t0"},
          "timber": {"base": "t4", "hi": "wh", "lo": "t3", "out": "w0"},
          "navy": {"base": "p1", "hi": "p2", "lo": "p0", "out": "ol0"},
          "mint": {"base": "g3", "hi": "wh", "lo": "g2", "out": "g0"}}


def ewall_texture(colour):
    w, h = T, 64
    c = EWALLS[colour]
    im = fill(w, h, c["base"])
    a = np.array(im)
    ys, xs = np.mgrid[0:h, 0:w]
    if colour == "stone":
        row = ys // 8
        bx = (xs + (row % 2) * 6) % 12
        a[(ys % 8 == 7) | (bx == 11), :3] = rgb(c["lo"])
        a[(ys % 8 == 0) & (bx < 4), :3] = rgb(c["hi"])
        odd = (((xs + (row % 2) * 6) // 12 + row) % 3 == 0) & (ys % 8 < 7) & (bx < 11)
        a[odd, :3] = rgb("t3")
    elif colour == "timber":
        beam = (xs < 3) | (xs > 28) | (ys < 3) | ((ys > 24) & (ys < 28))
        diag = (np.abs((xs - 3) - (ys - 28) * 25 / 25.0) < 1.6) & (ys > 28) & (ys < 54)
        a[beam | diag, :3] = rgb("w1")
        a[(ys == 25) & ~((xs < 3) | (xs > 28)), :3] = rgb("w2")
    else:
        by = ys % 6
        a[by == 0, :3] = rgb(c["hi"])
        a[by == 5, :3] = rgb(c["lo"])
    return Image.fromarray(a, "RGBA")


def ewall_bay(colour, piece):
    im = ewall_texture(colour)
    bd.plinth(im, bd.PLINTH)
    if piece in ("l", "s"):
        bd.quoins(im, "l", EWALLS[colour]["out"])
    if piece in ("r", "s"):
        bd.quoins(im, "r", EWALLS[colour]["out"])
    return im


# ================================================================ exterior: roof decorations (drawn over a roof piece)
def deco_chimney(im):
    draw_parts(im, [P("body", m_rect(T, T, 19, 4, 27, 24), ["h0", "h1", "h2", "h3"], 10, band=1, light=True),
                    P("cap", m_rect(T, T, 17, 1, 29, 4), R["stone"], 11)])
    for y in range(9, 24, 4):
        hline(im, 20, 26, y, "h1")


def deco_dormer(im):
    draw_parts(im, [P("wall", m_rect(T, T, 9, 10, 22, 24), R["white"], 10),
                    P("glass", m_rect(T, T, 12, 13, 19, 22), ["a0", "a1", "a1", "a2"], 11, outline=False),
                    P("roof", m_poly(T, T, [(6, 11), (16, 2), (26, 11)]), R["wood"], 12)])
    vline(im, 15, 13, 22, "t4")
    put(im, 13, 14, C("a3"))


def deco_dish(im):
    draw_parts(im, [P("mast", m_rect(T, T, 15, 14, 17, 24), R["metal"], 10),
                    P("dish", m_ellipse(T, T, 14, 10, 9, 7) & ~m_ellipse(T, T, 18, 7, 7, 6), R["white"], 11),
                    P("arm", m_capsule(T, T, (12, 12), (21, 4), 0.8), R["metal"], 12, outline=False),
                    P("lnb", m_rect(T, T, 20, 3, 23, 5), ["ol0", "r0", "r1", "r2"], 13)])


def deco_vent(im):
    draw_parts(im, [P("pipe", m_rect(T, T, 13, 8, 18, 24), R["steel"], 10, light=True),
                    P("hat", m_rect(T, T, 10, 4, 21, 8), R["metal"], 11)])
    put(im, 15, 3, C("m2"))


def deco_solar(im):
    draw_parts(im, [P("panel", m_poly(T, T, [(4, 6), (27, 6), (30, 22), (1, 22)]), ["ol0", "p0", "a0", "a1"], 10)])
    for x in (9, 15, 21):
        vline(im, x, 7, 21, "a2")
    hline(im, 2, 29, 14, "a2")
    put(im, 7, 8, C("a3"))


def deco_vane(im):
    draw_parts(im, [P("pole", m_rect(T, T, 15, 6, 16, 24), R["metal"], 10, outline=False),
                    P("cock", m_poly(T, T, [(9, 6), (17, 2), (23, 3), (21, 7), (12, 8)]), ["ol0", "m0", "m1", "m2"],
                      11),
                    P("ball", m_ellipse(T, T, 16, 10, 2, 2), R["yellow"], 12)])
    hline(im, 11, 20, 15, "m0")


def deco_skylight(im):
    draw_parts(im, [P("frame", m_rect(T, T, 7, 8, 24, 22), R["white"], 10),
                    P("glass", m_rect(T, T, 9, 10, 22, 20), ["a0", "a1", "a2", "a3"], 11, outline=False, light=True)])
    vline(im, 15, 10, 20, "t4")


def deco_antenna(im):
    draw_parts(im, [P("mast", m_rect(T, T, 15, 1, 16, 24), R["metal"], 10, outline=False)])
    for y, half in ((4, 4), (9, 7), (14, 10)):
        hline(im, 16 - half, 15 + half, y, "m1")
    put(im, 15, 0, C("r1"))
    put(im, 16, 0, C("r1"))


DECOS = {"chimney": deco_chimney, "dormer": deco_dormer, "dish": deco_dish, "vent": deco_vent, "solar": deco_solar,
         "vane": deco_vane, "skylight": deco_skylight, "antenna": deco_antenna}


def roof_deco(kind, row, deco):
    im = bd.roof_piece(kind, row, "m")
    # keep the eave fascia visible: the deco sits on the shingles above it
    layer = blank(T, T)
    DECOS[deco](layer)
    if row == "eave":
        a = np.array(layer)
        a[26:, 3] = 0
        layer = Image.fromarray(a, "RGBA")
    im.alpha_composite(layer)
    return im


ROOF_DECOS = [("slate", "chimney"), ("slate", "dish"), ("slate", "vent"), ("slate", "solar"), ("slate", "antenna"),
              ("slate", "skylight"), ("terra", "chimney"), ("terra", "dormer"), ("terra", "vane"),
              ("terra", "skylight"), ("green", "chimney"), ("green", "dormer"), ("green", "solar"),
              ("brown", "chimney"), ("brown", "dormer"), ("brown", "vane")]


# ================================================================ exterior: yard props
def bike():
    W, H = T, T
    im = blank(W, H)
    for cx in (8, 24):
        draw_parts(im, [P("w%d" % cx, m_ellipse(W, H, cx, 23, 6, 6) & ~m_ellipse(W, H, cx, 23, 4, 4),
                          ["ol0", "ol0", "m0", "m1"], 1)])
        put(im, cx, 23, C("m2"))
    draw_parts(im, [P("frame", m_capsule(W, H, (8, 23), (15, 14), 0.8) | m_capsule(W, H, (15, 14), (24, 23), 0.8) |
                      m_capsule(W, H, (15, 14), (22, 14), 0.8) | m_capsule(W, H, (22, 14), (24, 23), 0.8),
                      ["r0", "r0", "r1", "r2"], 2, outline=False),
                    P("seat", m_rect(W, H, 12, 11, 16, 12), ["ol0", "m0", "m0", "m1"], 3),
                    P("bar", m_rect(W, H, 21, 9, 25, 10), R["metal"], 3)])
    return im


def flag_pole():
    W, H = T, 64
    im = blank(W, H)
    draw_parts(im, [P("base", m_rect(W, H, 6, 58, 12, 63), R["stone"], 0),
                    P("pole", m_rect(W, H, 8, 3, 9, 58), R["steel"], 1, outline=False),
                    P("flag", m_poly(W, H, [(10, 5), (29, 6), (28, 18), (10, 19)]), R["green"], 2, light=True),
                    P("ball", m_ellipse(W, H, 8, 2, 2, 2), R["yellow"], 3)])
    draw_parts(im, [P("dia", m_poly(W, H, [(19, 7), (26, 12), (19, 17), (12, 12)]), R["yellow"], 4)])
    return im


def sandwich_board(kind):
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("legs", m_poly(W, H, [(7, 4), (24, 4), (28, 30), (3, 30)]), R["wood"], 1, light=True),
                    P("slate", m_poly(W, H, [(9, 7), (22, 7), (25, 26), (6, 26)]), ["ol0", "m0", "m0", "m1"], 2,
                      outline=False)])
    if kind == "bug":
        draw_parts(im, [P("bug", m_ellipse(W, H, 15, 17, 4, 5), R["green"], 3)])
        for y in (14, 17, 20):
            put(im, 10, y, C("wh"))
            put(im, 20, y, C("wh"))
        hline(im, 9, 21, 23, "r1")
    elif kind == "coffee":
        draw_parts(im, [P("cup", m_rect(W, H, 11, 14, 19, 21), R["white"], 3)])
        for x in (13, 16):
            vline(im, x, 9, 12, "t3")
    else:
        for y in (11, 15, 19, 23):
            hline(im, 10, 21 - (y % 3), y, "wh")
    return im


def bin_green():
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("body", m_poly(W, H, [(8, 10), (23, 10), (22, 30), (9, 30)]), R["green"], 1, band=1, light=True),
                    P("lid", m_rrect(W, H, 6, 6, 25, 10, 1), ["g0", "g0", "g1", "g2"], 2)])
    for x in (12, 15, 18):
        vline(im, x, 13, 27, "g0")
    return im


def topiary():
    W, H = T, 64
    im = blank(W, H)
    draw_parts(im, [P("pot", m_poly(W, H, [(9, 50), (22, 50), (20, 62), (11, 62)]), ["h0", "h1", "h2", "h3"], 1,
                      light=True),
                    P("stem", m_rect(W, H, 15, 34, 16, 50), R["trunk"], 0, outline=False),
                    P("ball2", m_ellipse(W, H, 16, 38, 7, 6), R["leaf"], 2, light=True),
                    P("ball1", m_ellipse(W, H, 16, 22, 10, 10), R["leaf"], 3, light=True)])
    return im


def bird_house():
    W, H = T, 64
    im = blank(W, H)
    draw_parts(im, [P("pole", m_rect(W, H, 15, 26, 16, 62), R["wood"], 0, outline=False),
                    P("box", m_rect(W, H, 9, 14, 22, 28), R["yellow"], 1, light=True),
                    P("roof", m_poly(W, H, [(6, 15), (16, 5), (25, 15)]), R["red"], 2)])
    draw_parts(im, [P("hole", m_ellipse(W, H, 15, 20, 2, 2), ["ol0"] * 4, 3)])
    return im


def lantern_post():
    W, H = T, 64
    im = blank(W, H)
    draw_parts(im, [P("post", m_rect(W, H, 14, 20, 17, 62), R["dark_wood"], 0),
                    P("cage", m_rrect(W, H, 10, 8, 21, 20, 1), ["ol0", "m0", "m1", "m2"], 1),
                    P("glass", m_rect(W, H, 12, 11, 19, 18), R["yellow"], 2, outline=False)])
    return im


def stack_boxes():
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("b1", m_rect(W, H, 2, 16, 17, 30), ["w0", "t1", "t2", "t3"], 1, light=True),
                    P("b2", m_rect(W, H, 15, 18, 29, 30), ["w0", "t1", "t2", "t3"], 2, light=True),
                    P("b3", m_rect(W, H, 6, 4, 22, 17), ["w0", "t1", "t2", "t3"], 3, light=True)])
    for x0, y0, x1 in ((2, 22, 17), (15, 23, 29), (6, 10, 22)):
        hline(im, x0 + 1, x1 - 1, y0, "y0")
    return im


def pot_red():
    W, H = T, T
    im = blank(W, H)
    draw_parts(im, [P("pot", m_poly(W, H, [(8, 18), (23, 18), (21, 30), (10, 30)]), ["h0", "h1", "h2", "h3"], 1,
                      light=True),
                    P("leaf", m_ellipse(W, H, 15, 13, 8, 7), R["leaf"], 2, light=True)])
    for (x, y) in ((11, 10), (17, 8), (19, 14), (13, 15)):
        draw_parts(im, [P("f%d%d" % (x, y), m_ellipse(W, H, x, y, 1.6, 1.6), ["r0", "r0", "r1", "r2"], 3)])
    return im


YARD = [("bike", bike, "block"), ("flag_pole", flag_pole, "tall"), ("board_bug", lambda: sandwich_board("bug"), "block"),
        ("board_coffee", lambda: sandwich_board("coffee"), "block"), ("board_menu", lambda: sandwich_board("menu"),
                                                                       "block"),
        ("bin_green", bin_green, "block"), ("topiary", topiary, "tall"), ("bird_house", bird_house, "tall"),
        ("lantern_post", lantern_post, "tall"), ("box_stack", stack_boxes, "block"), ("pot_red", pot_red, "block")]


def add_exterior(A):
    A.section("house identity: walls")
    for colour in EWALLS:
        for p in ("l", "m", "r", "s"):
            A.add("wall_%s_%s" % (colour, p), ewall_bay(colour, p), {"block": True})
    A.section("house identity: roof decorations")
    for kind, deco in ROOF_DECOS:
        for row in ("top", "eave"):
            A.add("roof_%s_%s_m_%s" % (kind, row, deco), roof_deco(kind, row, deco), {"layer": "above", "block": True})
    A.section("house identity: yard")
    for name, fn, kind in YARD:
        img = fn()
        if kind == "block":
            A.add(name, img, {"block": True})
        else:
            h = img.height // T
            A.add(name, img, tile_props=lambda i, j, h=h: {"block": True} if j == h - 1 else {"layer": "above"})
        A.add("yard_shadow_" + name, fu.drop_shadow(img), {"overlay": "shadow"})
