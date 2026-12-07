#!/usr/bin/env python3
"""Builds public/world/v2/world.tmj: the 128x80 city map (32 px tiles) of the village, from Lara's
zones (mapa-cidade-zonas.json) and the v2 tilesets. Deterministic.

The first 96x64 tiles are the original town; the land east (x >= 96) and south (y >= 64) of it is the
"Bosque e Lago" district. Nothing of the original town moves when the map grows.

Run: python3 scripts/world-v2/gen-map.py [--stage base|full]  (base = the civic centre only)

Buildings are drawn cut away: the facade band (roof + front wall, or a landmark facade) sits on the
door side, the rest of the footprint is the visible interior. Collision = tiles with `block` in the
layers ground, walls and furniture_low; ground2, furniture_high and lights never block, so the upper
half of a doorway and roof overhangs go there.
"""
import json
import os
import sys
import unicodedata
import xml.etree.ElementTree as ET
from collections import deque

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
V2 = os.path.join(ROOT, "public", "world", "v2")
OUT = os.path.join(V2, "world.tmj")
HOMES = os.path.join(ROOT, "scripts", "team-homes.json")

W, H, T = 128, 80, 32
OLD_W, OLD_H = 96, 64
LAYERS = ["ground", "ground2", "walls", "furniture_low", "furniture_high", "lights"]
BLOCKING = ("ground", "walls", "furniture_low")


# ---------------------------------------------------------------- tilesets

def load_tileset(name, firstgid):
    root = ET.parse(os.path.join(V2, name + ".tsx")).getroot()
    img = root.find("image")
    tiles, props = [], {}
    for t in root.findall("tile"):
        tid = int(t.get("id"))
        entry = {"id": tid, "type": t.get("type")}
        pr = {}
        ps = t.find("properties")
        if ps is not None:
            plist = []
            for p in ps.findall("property"):
                typ = p.get("type", "string")
                raw = p.get("value")
                val = raw == "true" if typ == "bool" else int(raw) if typ == "int" else float(raw) if typ == "float" else raw
                plist.append({"name": p.get("name"), "type": typ, "value": val})
                pr[p.get("name")] = val
            entry["properties"] = plist
        an = t.find("animation")
        if an is not None:
            entry["animation"] = [{"tileid": int(f.get("tileid")), "duration": int(f.get("duration"))}
                                  for f in an.findall("frame")]
        props[tid] = pr
        tiles.append(entry)
    ts = {
        "firstgid": firstgid, "name": root.get("name"), "tilewidth": int(root.get("tilewidth")),
        "tileheight": int(root.get("tileheight")), "tilecount": int(root.get("tilecount")),
        "columns": int(root.get("columns")), "image": img.get("source"), "imagewidth": int(img.get("width")),
        "imageheight": int(img.get("height")), "margin": 0, "spacing": 0, "tiles": tiles,
    }
    items = json.load(open(os.path.join(V2, name + ".json")))["items"]
    return ts, items, props


TS_EXT, ITEMS_EXT, PROPS_EXT = load_tileset("tiles-exterior", 1)
TS_INT, ITEMS_INT, PROPS_INT = load_tileset("tiles-interior", 1 + TS_EXT["tilecount"])
TS_XT, ITEMS_XT, PROPS_XT = load_tileset("tiles-extra", TS_INT["firstgid"] + TS_INT["tilecount"])
SETS = {"ext": (TS_EXT, ITEMS_EXT, PROPS_EXT), "int": (TS_INT, ITEMS_INT, PROPS_INT), "xt": (TS_XT, ITEMS_XT, PROPS_XT)}


def h32(*a):
    v = 2166136261
    for x in a:
        v = ((v ^ (x & 0xffffffff)) * 16777619) & 0xffffffff
    return v


# ---------------------------------------------------------------- world model

class World:
    def __init__(self):
        self.L = {n: [[0] * W for _ in range(H)] for n in LAYERS}
        self.objects = []
        self.zones = []
        self.corner = [["G"] * (W + 1) for _ in range(H + 1)]
        self.buildings = []
        self.reserved = set()

    def gid(self, ts, name, i=0, j=0):
        tset, items, _ = SETS[ts]
        tid = items[name]["ids"][j][i]
        return tset["firstgid"] + tid if tid >= 0 else 0

    def route(self, ts, tid, layer):
        p = SETS[ts][2].get(tid, {})
        if p.get("overlay") == "shadow":
            return "ground2"
        if p.get("overlay") in ("glow", "light"):
            return "lights"
        if p.get("layer") == "above":
            return "furniture_high"
        return layer

    def put(self, ts, name, x, y, layer="furniture_low", route=True, soft=False, cell_layer=None):
        """Stamp an item with its top-left tile at (x, y). soft: only into empty cells.
        cell_layer(i, j, layer) may move single tiles to another layer."""
        tset, items, _ = SETS[ts]
        it = items[name]
        for j, row in enumerate(it["ids"]):
            for i, tid in enumerate(row):
                if tid < 0:
                    continue
                X, Y = x + i, y + j
                if not (0 <= X < W and 0 <= Y < H):
                    continue
                lay = self.route(ts, tid, layer) if route else layer
                if cell_layer:
                    lay = cell_layer(i, j, lay)
                if soft and self.L[lay][Y][X]:
                    continue
                self.L[lay][Y][X] = tset["firstgid"] + tid

    def shadow_of(self, ts, name, x, y):
        if name + "_shadow" in SETS[ts][1]:
            self.put(ts, name + "_shadow", x, y, "ground2", soft=True)

    def clear(self, x, y, layers):
        for n in layers:
            self.L[n][y][x] = 0

    def obj(self, name, x, y, w=0, h=0, point=False, **props):
        o = {"id": len(self.objects) + 1, "name": name, "type": "", "x": x, "y": y, "width": w, "height": h,
             "rotation": 0, "visible": True}
        if point:
            o["point"] = True
        o["properties"] = [prop(k, v) for k, v in props.items()]
        self.objects.append(o)
        return o

    def rect_obj(self, name, x, y, w, h, **props):
        return self.obj(name, x * T, y * T, w * T, h * T, **props)

    def point_obj(self, name, x, y, **props):
        return self.obj(name, x * T + T // 2, y * T + T // 2, point=True, **props)

    def zone(self, name, kind, x, y, w, h):
        self.zones.append((name, kind, x, y, w, h))

    def paint(self, x0, y0, x1, y1, k, inset=False):
        """terrain k on the corners of tiles x0..x1, y0..y1 (inclusive); inset keeps the soft edge inside"""
        d = 1 if inset else 0
        for y in range(max(0, y0 + d), min(H, y1 + 1) + 1):
            for x in range(max(0, x0 + d), min(W, x1 + 1) + 1):
                self.corner[y][x] = k

    def blocked(self, x, y):
        if not (0 <= x < W and 0 <= y < H):
            return True
        for n in BLOCKING:
            g = self.L[n][y][x]
            if g and props_of(g).get("block") is True:
                return True
        return False


def props_of(g):
    if g >= TS_XT["firstgid"]:
        return PROPS_XT.get(g - TS_XT["firstgid"], {})
    if g >= TS_INT["firstgid"]:
        return PROPS_INT.get(g - TS_INT["firstgid"], {})
    return PROPS_EXT.get(g - 1, {})


def prop(k, v):
    if isinstance(v, bool):
        return {"name": k, "type": "bool", "value": v}
    if isinstance(v, int):
        return {"name": k, "type": "int", "value": v}
    if isinstance(v, float):
        return {"name": k, "type": "float", "value": v}
    if isinstance(v, str) and len(v) == 9 and v.startswith("#"):
        return {"name": k, "type": "color", "value": v}
    return {"name": k, "type": "string", "value": v}


# ---------------------------------------------------------------- terrain

AUTO = {frozenset("GP"): ("auto_grass_plaza", "G"), frozenset("GD"): ("auto_grass_path", "G"),
        frozenset("GS"): ("auto_grass_sand", "G"), frozenset("SW"): ("auto_sand_water", "S")}


def resolve(cs):
    cs = list(cs)
    k = set(cs)
    if "D" in k and "P" in k:
        cs = ["P" if c == "D" else c for c in cs]
    if "D" in set(cs) and ("S" in set(cs) or "W" in set(cs)):
        cs = ["S" if c == "D" else c for c in cs]
    if "W" in set(cs) and "G" in set(cs):
        cs = ["S" if c == "G" else c for c in cs]
    if "P" in set(cs) and "S" in set(cs):
        cs = ["S" if c == "P" else c for c in cs]
    return tuple(cs)


def terrain(w):
    for y in range(H):
        for x in range(W):
            cs = resolve((w.corner[y][x], w.corner[y][x + 1], w.corner[y + 1][x + 1], w.corner[y + 1][x]))
            kinds = set(cs)
            if len(kinds) == 1:
                k = cs[0]
                r = h32(x, y, 7)
                if k == "G":
                    name = ["grass_0", "grass_0", "grass_1", "grass_2", "grass_0", "grass_3", "grass_1"][r % 7]
                elif k == "P":
                    name = "plaza_pavers_cracked" if r % 13 == 0 else "plaza_pavers"
                else:
                    name = {"D": "dirt", "S": "sand", "W": "water"}[k]
                w.L["ground"][y][x] = w.gid("ext", name)
            else:
                set_name, a = AUTO[frozenset(kinds)]
                bits = [0 if v == a else 1 for v in cs]
                k = bits[0] * 8 + bits[1] * 4 + bits[2] * 2 + bits[3]
                w.L["ground"][y][x] = w.gid("ext", set_name, k % 4, k // 4)


def set_ground(w, x, y, ts, name):
    w.L["ground"][y][x] = w.gid(ts, name)


# ---------------------------------------------------------------- nature and props

def tree(w, x, y, variant="round"):
    w.put("ext", "tree_%s_shadow" % variant, x, y + 2, "ground2", soft=True)
    w.put("ext", "tree_%s_trunk" % variant, x, y + 1, "furniture_low")
    w.put("ext", "tree_%s_canopy" % variant, x, y, "furniture_high")
    w.point_obj("tree-%d-%d" % (x, y), x, y + 2, kind="tree", variant=variant)


def lamp(w, x, y):
    w.put("ext", "lamp_day", x, y, "furniture_low")
    w.put("ext", "shadow_pole", x, y + 1, "ground2", soft=True)
    w.put("ext", "lamp_glow", x - 1, y - 1, "lights", soft=True)
    w.point_obj("lamp-%d-%d" % (x, y), x, y + 1, kind="lamp")


def bench(w, x, y, facing="down", seats=False):
    name = {"down": "bench_front", "up": "bench_back"}[facing]
    w.put("ext", name, x, y, "furniture_low")
    w.put("ext", "shadow_wide", x, y, "ground2", soft=True)
    w.point_obj("bench-%d-%d" % (x, y), x, y, kind="bench", face=facing, seats=2)


def bush(w, x, y, kind="plain"):
    w.put("ext", "bush_" + kind, x, y, "furniture_low")
    w.put("ext", "shadow_round", x, y, "ground2", soft=True)


def hedge_h(w, x0, x1, y):
    for x in range(x0, x1 + 1):
        p = "single" if x0 == x1 else "h_l" if x == x0 else "h_r" if x == x1 else "h_m"
        w.put("ext", "hedge_" + p, x, y, "furniture_low")
        w.put("ext", "hedge_shadow_" + p, x, y, "ground2", soft=True)


def fence_h(w, x0, x1, y):
    for x in range(x0, x1 + 1):
        p = "h_l" if x == x0 else "h_r" if x == x1 else "h_m"
        w.put("ext", "fence_" + p, x, y, "furniture_low")


def decal(w, x, y, name):
    if not w.L["ground2"][y][x]:
        w.put("ext", name, x, y, "ground2")


# ---------------------------------------------------------------- buildings

FACADE = {"window_arched", "window_square", "window_shop", "window_pair"}


def building(w, b):
    """b: id, x, y, w, h, door (bottom|top|west), band (south|north|None), wall, roof, roof_rows, bays,
    landmark, lm_x, iwall (interior wall colour), floor"""
    x, y, bw, bh = b["x"], b["y"], b["w"], b["h"]
    band = b.get("band")
    F = (b.get("roof_rows", 1) + 2) if band else 0
    floor = b.get("floor", "floor_wood_h")
    for j in range(bh):
        for i in range(bw):
            w.reserved.add((x + i, y + j))
    if band == "south":
        top_wall = True
        fy0, fy1 = y + 3, y + bh - F - 1
        band_y = y + bh - F
        bottom_cap = False
    elif band == "north":
        top_wall = False
        fy0, fy1 = y + F, y + bh - 2
        band_y = y
        bottom_cap = True
    else:
        top_wall = True
        fy0, fy1 = y + 3, y + bh - 2
        band_y = None
        bottom_cap = True
    iw = b.get("iwall", "cream")
    if top_wall:
        for i in range(bw):
            if 0 < i < bw - 1:
                w.put("int", "cap_top", x + i, y, "walls")
                p = "l" if i == 1 else "r" if i == bw - 2 else "m"
                w.put("int", "wall_%s_%s" % (iw, p), x + i, y + 1, "walls")
        w.put("int", "cap_nw", x, y, "walls")
        w.put("int", "cap_ne", x + bw - 1, y, "walls")
        for i in range(1, bw - 1):
            w.put("int", "shadow_wall_corner" if i == 1 else "shadow_wall_base", x + i, y + 3, "ground2")
    side0 = y + 1 if top_wall else y + F
    side1 = (y + bh - F - 1) if band == "south" else y + bh - 2
    for yy in range(side0, side1 + 1):
        w.put("int", "cap_left", x, yy, "walls")
        w.put("int", "cap_right", x + bw - 1, yy, "walls")
        if yy > (y + 3 if top_wall else y + F):
            w.put("int", "shadow_wall_left", x + 1, yy, "ground2", soft=True)
    if not top_wall:
        for i in range(1, bw - 1):
            w.put("int", "shadow_wall_base", x + i, y + F, "ground2", soft=True)
    if bottom_cap:
        for i in range(1, bw - 1):
            w.put("int", "cap_bottom", x + i, y + bh - 1, "walls")
        w.put("int", "cap_sw", x, y + bh - 1, "walls")
        w.put("int", "cap_se", x + bw - 1, y + bh - 1, "walls")
    door = b["door"]
    if door == "west":
        dy = b["door_y"]
        w.clear(x, dy, ["walls"])
        dx = x
    elif door == "east":
        dy = b["door_y"]
        w.clear(x + bw - 1, dy, ["walls"])
        dx = x + bw - 1
    else:
        dx = b["door_x"]
        dy = y if door == "top" else y + bh - 1
    if band:
        facade(w, b, band_y, F, dx if door in ("top", "bottom") else None)
    if band == "south":
        for i in range(bw):
            w.put("ext", "shadow_ground_m", x + i, y + bh, "ground2", soft=True)
        w.put("ext", "shadow_ground_end", x + bw, y + bh, "ground2", soft=True)
    b["floor_rows"] = (fy0, fy1)
    cells = set()
    r0 = y if band == "north" else y + 1
    r1 = y + bh - 1 if band == "south" else y + bh - 2
    for yy in range(r0, r1 + 1):
        for xx in range(x + 1, x + bw - 1):
            cells.add((xx, yy))
    if band:
        for yy in range(band_y, band_y + F):
            for xx in range(x, x + bw):
                cells.add((xx, yy))
    if door == "west":
        cells.add((x, b["door_y"]))
    b["floor_cells"] = cells
    b["door_tile"] = (dx, dy)
    b["front"] = {"bottom": (dx, y + bh), "top": (dx, y - 1), "west": (x - 1, dy), "east": (x + bw, dy)}[door]
    b["inside"] = {"bottom": (dx, band_y - 1 if band else dy - 1), "top": (dx, y + F), "west": (x + 1, dy),
                   "east": (x + bw - 2, dy)}[door]
    w.buildings.append(b)
    return b


def facade(w, b, by, F, door_x):
    x, bw = b["x"], b["w"]
    roof_rows = F - 2
    bays = b.get("bays") or ["window_square"]
    wall, roof = b.get("wall_ext", b["wall"]), b["roof"]
    wy = by + roof_rows
    for i in range(bw):
        p = "l" if i == 0 else "r" if i == bw - 1 else "m"
        for r in range(roof_rows):
            row = "eave" if r == roof_rows - 1 else "top"
            deco = (b.get("roof_decos") or {}).get(i) if p == "m" and r == 0 else None
            piece = "roof_%s_%s_m_%s" % (roof, row, deco) if deco else "roof_%s_%s_%s" % (roof, row, p)
            w.put("ext", piece, x + i, by + r, "furniture_high")
            # the side walls go on under the roof: walk behind it indoors, never out through its ends
            if p != "m":
                w.put("int", "cap_left" if p == "l" else "cap_right", x + i, by + r, "walls")
        X = x + i
        if X == door_x:
            w.put("ext", "wall_%s_%s" % (wall, p), X, wy, "ground2", route=False)
            w.put("ext", b.get("door_item", "door_panel"), X, wy, "furniture_low")
            continue
        w.put("ext", "wall_%s_%s" % (wall, p), X, wy, "walls")
        if 0 < i < bw - 1:
            bay = bays[(i - 1) % len(bays)]
            if bay:
                w.put("ext", bay, X, wy, "furniture_low")
    for c, item in (b.get("awnings") or {}).items():
        w.put("ext", item, x + c, wy, "furniture_high")
    for c, item in (b.get("signs") or {}).items():
        w.put("ext", item, x + c, wy, "furniture_high")
    if door_x is not None and b.get("door_lamp", True) and not b.get("landmark"):
        for side in (-1, 1):
            X = door_x + side
            if x < X < x + bw - 1 and not w.L["furniture_high"][wy][X]:
                w.clear(X, wy, ["furniture_low"])
                w.put("ext", "wall_lamp_day", X, wy, "furniture_low")
                w.put("ext", "wall_lamp_glow", X, wy, "lights")
                break
    sign = "sign_" + b["id"]
    if not b.get("landmark") and sign in ITEMS_XT:
        it = ITEMS_XT[sign]
        assert it["roof"] == roof, (b["id"], it["roof"], roof)
        sx = x + (bw - it["w"]) // 2
        sy = by + roof_rows - 1
        w.put("xt", sign, sx, sy, "furniture_high")
        b["sign_px"] = (sx * T + it["text"][0], sy * T + it["text"][1], it["text"][2], it["text"][3])
        if "pr_slot" in it:
            b["slot_px"] = (sx * T + it["pr_slot"][0], sy * T + it["pr_slot"][1], it["pr_slot"][2], it["pr_slot"][3])
    annex = b.get("annex")
    lm = b.get("landmark") or annex
    if lm:
        lts = b.get("lm_ts", "ext")
        it = SETS[lts][1][lm]
        lw, lh = it["w"], it["h"]
        lx = b["lm_x"]
        ly = wy + 2 - lh
        if annex:
            for j in range(lh):
                for i in range(lw):
                    w.reserved.add((lx + i, ly + j))
        elif "text" in it:
            b["sign_px"] = (lx * T + it["text"][0], ly * T + it["text"][1], it["text"][2], it["text"][3])
        else:
            b["sign_px"] = (lx * T, ly * T, lw * T, (lh - 2) * T)
            b["sign_builtin"] = True
        if "pr_slot" in it and not annex:
            b["slot_px"] = (lx * T + it["pr_slot"][0], ly * T + it["pr_slot"][1], it["pr_slot"][2], it["pr_slot"][3])
        for j in range(lh):
            for i in range(lw):
                tid = it["ids"][j][i]
                X, Y = lx + i, ly + j
                if tid < 0:
                    continue
                gid = SETS[lts][0]["firstgid"] + tid
                if Y >= by:
                    w.clear(X, Y, ["walls", "furniture_low", "furniture_high", "ground2"])
                if j < lh - 2:
                    w.L["furniture_high"][Y][X] = gid
                elif X == door_x:
                    w.L["ground2"][Y][X] = gid
                else:
                    w.L["walls"][Y][X] = gid


def desk(w, b, x, y, seat, bot=None, face="up"):
    """desk_single at (x, y), chair below, monitor on the left desk tile"""
    w.put("int", "desk_single", x, y)
    w.shadow_of("int", "desk_single", x, y)
    if face == "up":
        w.put("int", "chair_up", x, y + 1)
        w.shadow_of("int", "chair_up", x, y + 1)
        sx, sy = x, y + 1
    else:
        w.put("int", "chair_down", x, y - 1)
        w.shadow_of("int", "chair_down", x, y - 1)
        sx, sy = x, y - 1
    pid = b["id"]
    props = {"project": pid, "seat": seat, "face": face}
    if bot:
        props["bot"] = bot
    w.point_obj("%s-desk-%d" % (pid, seat), sx, sy, **props)
    pc = {"kind": "pc", "house": pid, "seat": seat, "state": "on" if bot else "off",
          "view": "front" if face == "up" else "back"}
    if bot:
        pc["bot"] = bot
    w.point_obj("%s-pc-%d" % (pid, seat), x, y, **pc)
    b.setdefault("desks", []).append((sx, sy))


def wall_decor(w, b, i, name, ts="int"):
    w.put(ts, name, b["x"] + i, b["y"] + 1, "furniture_low")
    if name.startswith("window_") and ts == "int":
        w.put("int", "window_light", b["x"] + i, b["y"] + 3, "lights", soft=True)


def item(w, name, x, y, ts="int"):
    w.put(ts, name, x, y, "furniture_low")
    w.shadow_of(ts, name, x, y)


def yard(w, name, x, y):
    """a small prop on open grass beside a house; skipped when the cell is taken"""
    it = ITEMS_EXT[name]
    cells = [(x + i, y + j) for j in range(it["h"]) for i in range(it["w"])]
    if any((cx, cy) in w.reserved or w.blocked(cx, cy) or w.L["furniture_low"][cy][cx] or
           w.L["furniture_high"][cy][cx] for cx, cy in cells):
        return False
    w.put("ext", name, x, y, "furniture_low")
    w.put("ext", "yard_shadow_" + name, x, y, "ground2", soft=True)
    for c in cells:
        w.reserved.add(c)
    return True


HOUSE_YARDS = (
    ("qa", "board_bug", 6, 25), ("qa", "box_stack", 5, 22), ("qa", "bike", 17, 24),
    ("deck", "board_coffee", 19, 25), ("deck", "bike", 30, 24),
    ("dfl", "bird_house", 5, 36), ("dfl", "pot_red", 17, 38), ("dfl", "pot_red", 6, 39),
    ("itera", "flag_pole", 30, 36), ("itera", "board_menu", 19, 38),
    ("servidores", "box_stack", 53, 6), ("servidores", "bin_green", 42, 6),
    ("prefeitura", "topiary", 40, 15), ("prefeitura", "topiary", 56, 15), ("prefeitura", "flag_pole", 56, 18),
    ("estudio", "lantern_post", 65, 23), ("estudio", "box_stack", 80, 25),
    ("radio", "pot_red", 91, 24), ("radio", "bike", 91, 21),
    ("corte-radar", "lantern_post", 60, 38), ("corte-radar", "bin_green", 60, 42),
    ("banco", "topiary", 4, 55), ("banco", "topiary", 19, 55), ("banco", "lantern_post", 19, 58),
    ("biblioteca", "bird_house", 24, 55), ("biblioteca", "bin_green", 39, 56), ("biblioteca", "lantern_post", 24, 58),
    ("seguranca", "bin_green", 50, 43), ("seguranca", "box_stack", 60, 43),
)


def house_yards(w):
    placed = []
    for house, name, x, y in HOUSE_YARDS:
        it = ITEMS_EXT[name]
        if all(is_grass(w, x + i, y + j) for j in range(it["h"]) for i in range(it["w"])) and yard(w, name, x, y):
            placed.append((house, name))
    return placed


def rug(w, name, x, y):
    w.put("int", name, x, y, "ground2")


def house_obj(w, b, homes):
    props = {"kind": b.get("kind", "house"), "id": b["id"], "label": b["label"], "door": b["door"],
             "tint": b["tint"]}
    if props["kind"] == "house":
        props["project"] = b["id"]
    if b.get("department"):
        props["department"] = b["department"]
    if b.get("icon"):
        props["icon"] = b["icon"]
    dx, dy = b["door_tile"]
    props["doorX"], props["doorY"] = dx, dy
    w.rect_obj(b["id"], b["x"], b["y"], b["w"], b["h"], **props)
    w.zone(b["label"], "building", b["x"], b["y"], b["w"], b["h"])
    if "sign_px" in b:
        sx, sy, sw, sh = b["sign_px"]
        w.obj("%s-sign" % b["id"], sx, sy, sw, sh, kind="sign", house=b["id"], label=b["label"].upper(),
              builtin=bool(b.get("sign_builtin")))
    if "slot_px" in b:
        sx, sy, sw, sh = b["slot_px"]
        w.obj("%s-pr-slot" % b["id"], sx, sy, sw, sh, kind="pr-slot", house=b["id"])


# ---------------------------------------------------------------- zones

def zone_roads(w):
    roads = [
        ("Avenida Central", "path", 46, 21, 4, 1),
        ("Avenida Central (sul)", "road", 46, 39, 4, 16),
        ("Rua da Montanha", "road", 31, 10, 34, 2),
        ("Rua Leste-Oeste (oeste)", "street", 2, 29, 38, 3),
        ("Rua Leste-Oeste (leste)", "street", 57, 29, 36, 3),
        ("Rua dos Projetos", "road", 2, 47, 74, 3),
        ("Travessa Engenharia", "road", 31, 12, 2, 17),
        ("Travessa Growth", "road", 63, 12, 2, 17),
        ("Beco dos Projetos", "road", 17, 32, 2, 15),
        ("Beco do Jardim", "road", 73, 32, 2, 15),
    ]
    for name, kind, x, y, rw, rh in roads:
        w.paint(x, y, x + rw - 1, y + rh - 1, "D", inset=True)
        w.rect_obj(name, x, y, rw, rh, kind=kind)
        w.zone(name, "path" if kind == "path" else "road", x, y, rw, rh)


def zone_plaza(w):
    px, py, pw, ph = 40, 22, 17, 16
    w.paint(px, py, px + pw - 1, py + ph - 1, "P")
    w.rect_obj("plaza", px, py, pw, ph, kind="plaza", tint="#ffe3cba6", tint2="#ffd8bd94")
    w.zone("Praça Central", "plaza", px, py, pw, ph)


SALA_AT = (43, 26)
SEG_AT = (52, 39)
FOUNTAIN_AT = (54, 23)


WALL_WINGS = (("left", "wall_wing_left", 43), ("right", "wall_wing_right", 50))
WALL_BASE_Y = 24


def monitor_wall(w):
    for wing, name, x in WALL_WINGS:
        it = ITEMS_XT[name]
        y = WALL_BASE_Y - it["h"] + 1
        w.put("xt", name, x, y, "furniture_low")
        w.reserved.update({(x + i, y + j) for i in range(it["w"]) for j in range(it["h"])})
        sx, sy, sw, sh = it["screen"]
        w.obj("wall-screen-" + wing, x * T + sx, y * T + sy, sw, sh, kind="wall-screen", wing=wing)


def plaza_detail(w):
    fx, fy = FOUNTAIN_AT
    cx, cy = fx + 1, fy + 1
    for y in range(22, 38):
        for x in range(40, 57):
            if abs(x - cx) + abs(y - cy) <= 3 and (x, y) not in w.reserved:
                set_ground(w, x, y, "ext", "plaza_checker")
    w.put("ext", "fountain", fx, fy, "furniture_low")
    w.put("ext", "fountain_shadow", fx, fy + 2, "ground2")
    w.rect_obj("fountain", fx, fy, 3, 3, kind="fountain")
    w.point_obj("bug-spot", cx, cy, kind="bug-spot")
    w.point_obj("plaza-spawn-avatar", 48, 36, kind="plaza-spawn", role="avatar")
    w.point_obj("plaza-spawn-center", 48, 24, kind="plaza-spawn", role="center", rx=6, ry=2)
    w.put("int", "corkboard", 41, 23, "furniture_high")
    w.put("ext", "fence_h_l", 41, 24, "furniture_low")
    w.put("ext", "fence_h_r", 42, 24, "furniture_low")
    w.put("ext", "shadow_wide", 41, 24, "ground2")
    w.rect_obj("quadro", 41, 23, 2, 2, kind="board", id="quadro", label="Quadro", door="bottom",
               tint="#fff0d9a8", icon="int:corkboard")
    for s, xx in enumerate((41, 42)):
        w.point_obj("quadro-spot-%d" % s, xx, 25, room="quadro", seat=s, face="up")
    for i, p in enumerate("lmr"):
        w.put("ext", "awning_red_" + p, 53 + i, 32, "furniture_high")
    w.put("int", "shop_counter", 53, 33, "furniture_low")
    w.put("int", "shop_counter_shadow", 53, 33, "ground2")
    item(w, "barrel", 56, 34, "ext")
    item(w, "crate_stack", 56, 32, "ext")
    w.rect_obj("loja", 53, 32, 3, 3, kind="shop", id="loja", label="Loja", door="bottom", tint="#ffc85050",
               icon="ext:sign_cup")
    for s, xx in enumerate((53, 55)):
        w.point_obj("loja-spot-%d" % s, xx, 35, room="loja", seat=s, face="up")
    for x, y in ((41, 27), (53, 27), (42, 35), (51, 35)):
        lamp(w, x, y)
    monitor_wall(w)
    for x in (40, 54):
        bench(w, x, 36, "down")
    bench(w, 41, 33, "up")
    bench(w, 55, 27, "down")
    for x in (45, 50):
        bench(w, x, 35, "up")
    for x in (43, 52):
        w.put("ext", "flower_box", x, 36, "furniture_low")
        w.put("ext", "shadow_wide", x, 36, "ground2", soft=True)
    for x, y in ((40, 22), (56, 22), (40, 37), (56, 37)):
        w.put("ext", "flower_pot", x, y, "furniture_low")


def zone_mountain(w):
    w.zone("Montanha dos Servidores", "area", 28, 0, 40, 10)
    for y in range(0, 8):
        for x in range(28, 68):
            set_ground(w, x, y, "ext", "rock_ground")
    for x in range(28, 68):
        if 44 <= x <= 51:
            continue
        set_ground(w, x, 7, "ext", "cliff_top")
        set_ground(w, x, 8, "ext", "cliff_face_alt" if h32(x, 3) % 3 == 0 else "cliff_face")
        set_ground(w, x, 9, "ext", "cliff_base")
    for k, x in enumerate((33, 37, 41, 55, 59)):
        w.put("ext", "tower_shadow", x, 5, "ground2")
        w.put("ext", "server_tower_green", x, 3, "furniture_low")
        w.rect_obj("box%d" % (k + 1), x, 3, 2, 3, kind="tower", id="box%d" % (k + 1), label="box%d" % (k + 1))
        w.zone("torre box%d" % (k + 1), "tower", x, 3, 2, 3)
    for k in range(0, 27, 2):
        tree(w, k, (k * 5) % 3 - 1 if k else -1, "pine")
    for k in range(68, W, 2):
        tree(w, k, (k * 7) % 3 - 1, "pine")
    for x, y in ((26, 2), (66, 2), (26, 5), (66, 5), (28, -1), (64, -1), (30, 2), (62, -1), (31, -1),
                 (44, -2), (50, -2), (35, 0), (58, 0), (39, 1), (53, 4), (63, 5)):
        tree(w, x, y, "pine")


def zone_cabine(w, homes):
    b = building(w, {"id": "servidores", "label": "Cabine dos Servidores", "x": 44, "y": 1, "w": 8, "h": 9,
                     "door": "bottom", "door_x": 48, "band": "south", "wall": "stone", "roof": "slate",
                     "roof_rows": 1, "bays": ["window_square", None, "window_square"], "iwall": "night",
                     "floor": "floor_raised", "roof_decos": {1: "dish", 6: "vent"}, "department": "operations", "tint": "#ff6c8ebf",
                     "icon": "ext:sign_gear", "signs": {1: "sign_gear"}})
    for i in (2, 3, 5):
        item(w, "server_rack", 44 + i, 2)
    wall_decor(w, b, 4, "ac_unit")
    wall_decor(w, b, 6, "cable_tray")
    wall_decor(w, b, 1, "cable_tray")
    seat_desks(w, b, homes, [(45, 4), (49, 5)])
    item(w, "ups", 50, 7)
    item(w, "ups", 47, 4)
    house_obj(w, b, homes)


def zone_prefeitura(w, homes):
    b = building(w, {"id": "prefeitura", "label": "Prefeitura", "x": 42, "y": 12, "w": 13, "h": 9,
                     "door": "bottom", "door_x": 48, "band": "south", "wall": "cream", "roof": "terra",
                     "roof_rows": 1, "bays": ["window_arched", "window_pair"], "landmark": "town_hall", "lm_x": 46,
                     "iwall": "cream", "department": "direction", "roof_decos": {1: "dormer", 11: "vane"},
                     "floor": lambda i, j: "carpet_red" if i == 6 and j >= 3 else "floor_checker_warm",
                     "tint": "#ffd96c4a", "icon": "ext:town_hall"})
    for i in (2, 9):
        wall_decor(w, b, i, "window_r")
    wall_decor(w, b, 6, "clock")
    wall_decor(w, b, 4, "art_landscape")
    wall_decor(w, b, 7, "art_abstract")
    item(w, "bookshelf_0", 43, 14)
    item(w, "bookshelf_2", 53, 14)
    item(w, "flag_stand", 47, 14)
    item(w, "bust", 49, 14)
    seat_desks(w, b, homes, [(44, 15), (51, 15)])
    item(w, "plant_ficus", 53, 17)
    item(w, "plant_ficus", 43, 17)
    house_obj(w, b, homes)


def zone_sala(w):
    bx, by = SALA_AT
    b = building(w, {"id": "sala", "kind": "meeting", "label": "Sala de Reunião", "x": bx, "y": by, "w": 10,
                     "h": 9, "door": "west", "door_y": by + 5, "band": None, "iwall": "sky",
                     "floor": lambda i, j: "carpet_green" if 2 <= i <= 6 and 3 <= j <= 7 else "floor_wood_light",
                     "tint": "#ffb88a6a", "icon": "int:meeting_round_8"})
    wall_decor(w, b, 1, "whiteboard")
    wall_decor(w, b, 4, "clock")
    wall_decor(w, b, 6, "window_g")
    wall_decor(w, b, 7, "corkboard")
    w.put("int", "meeting_round_8", bx + 2, by + 3, "furniture_low")
    w.put("int", "meeting_round_8_shadow", bx + 2, by + 3, "ground2")
    seats = [(2, 0, "down"), (1, 0, "down"), (3, 0, "down"), (0, 2, "right"), (4, 2, "left"), (1, 4, "up"),
             (2, 4, "up"), (3, 4, "up")]
    for s, (i, j, face) in enumerate(seats):
        w.point_obj("sala-chair-%d" % s, bx + 2 + i, by + 3 + j, room="sala", seat=s, face=face,
                    **({"role": "moderator"} if s == 0 else {}))
    for s, (i, j, face) in enumerate([(1, 4, "right"), (1, 6, "right"), (7, 4, "left"), (7, 6, "left")]):
        w.point_obj("sala-spot-%d" % s, bx + i, by + j, kind="spot", room="sala", seat=8 + s, face=face)
    item(w, "plant_monstera", bx + 8, by + 6)
    item(w, "plant_ficus", bx + 1, by + 1)
    item(w, "lamp_floor", bx + 8, by + 1)
    w.put("int", "glow_floor_lamp", bx + 7, by, "lights", soft=True)
    house_obj(w, b, {})


def seat_desks(w, b, homes, spots, face="up"):
    bots = sorted([k for k, v in homes.items() if v["house"] == b["id"]], key=lambda k: homes[k]["seat"])
    by_seat = {homes[k]["seat"]: k for k in bots}
    for s, (x, y) in enumerate(spots):
        desk(w, b, x, y, s, by_seat.get(s), face)


# ---------------------------------------------------------------- stage 2 zones

def zone_engenharia(w, homes):
    w.zone("Bairro Engenharia", "area", 2, 15, 37, 31)
    qa = building(w, {"id": "qa", "label": "Oficina QA", "x": 7, "y": 18, "w": 10, "h": 10, "door": "bottom",
                      "door_x": 12, "band": "south", "wall": "brick", "roof": "terra", "roof_rows": 1,
                      "bays": ["window_shop", "window_square"], "iwall": "brick", "floor": "floor_concrete",
                      "roof_decos": {8: "chimney"},
                      "department": "engineering", "tint": "#ff6fa8dc", "icon": "ext:sign_gear",
                      "signs": {2: "sign_gear"}, "door_item": "door_glass"})
    wall_decor(w, qa, 1, "whiteboard")
    wall_decor(w, qa, 3, "pegboard")
    wall_decor(w, qa, 4, "window_g")
    wall_decor(w, qa, 5, "clock")
    wall_decor(w, qa, 6, "pegboard")
    item(w, "bug_jars", 15, 20)
    item(w, "toolbox", 14, 21)
    seat_desks(w, qa, homes, [(8, 21), (11, 21), (14, 22)][:2] + [(8, 23)])
    item(w, "workbench", 13, 24)
    item(w, "toolbox", 15, 23)
    house_obj(w, qa, homes)

    deck = building(w, {"id": "deck", "label": "Casa Deck", "x": 20, "y": 16, "w": 10, "h": 12, "door": "bottom",
                        "door_x": 25, "band": "south", "wall": "blue", "roof": "slate", "roof_rows": 1,
                        "bays": ["window_pair", "window_square"], "iwall": "cream", "roof_decos": {8: "chimney"},
                        "floor": lambda i, j: "floor_checker_warm" if i >= 5 and j <= 3 else "floor_wood_h",
                        "department": "engineering", "tint": "#fff08a3c", "icon": "ext:sign_cup",
                        "awnings": {1: "awning_blue_l", 2: "awning_blue_r", 7: "awning_blue_l",
                                    8: "awning_blue_r"}, "door_item": "door_arched"})
    wall_decor(w, deck, 1, "window_r")
    wall_decor(w, deck, 3, "art_landscape")
    wall_decor(w, deck, 4, "clock")
    wall_decor(w, deck, 6, "wall_cabinet")
    wall_decor(w, deck, 7, "hood")
    item(w, "counter", 25, 18)
    item(w, "counter_sink", 26, 18)
    item(w, "counter_stove", 27, 18)
    item(w, "fridge", 28, 18)
    item(w, "bookshelf_0", 21, 18)
    item(w, "arcade", 22, 18)
    item(w, "coffee_machine", 24, 18)
    rug(w, "rug_rect", 23, 21)
    seat_desks(w, deck, homes, [(21, 20), (27, 20), (21, 23), (24, 23), (27, 23), (24, 20)])
    house_obj(w, deck, homes)

    dfl = building(w, {"id": "dfl", "label": "Casa DFL", "x": 7, "y": 33, "w": 10, "h": 9, "door": "top",
                       "door_x": 12, "band": "north", "wall": "cream", "roof": "green", "roof_rows": 1,
                       "bays": ["window_arched", "window_pair"], "floor": "floor_stone",
                       "roof_decos": {1: "dormer", 8: "solar"},
                       "department": "engineering", "tint": "#ff8ab87a", "wall_ext": "timber", "icon": "ext:sign_flower",
                       "signs": {7: "sign_flower"}})
    seat_desks(w, dfl, homes, [(8, 37), (14, 37)])
    item(w, "sofa", 8, 39)
    item(w, "plant_monstera", 15, 39)
    rug(w, "rug_round", 10, 38)
    for x in (8, 10, 14):
        item(w, "planter", x, 36)
    item(w, "watering_can", 15, 36)
    item(w, "plant_succulent", 13, 40)
    house_obj(w, dfl, homes)

    itera = building(w, {"id": "itera", "label": "Casa Itera", "x": 20, "y": 33, "w": 10, "h": 9, "door": "top",
                         "door_x": 25, "band": "north", "wall": "pink", "roof": "brown", "roof_rows": 1,
                         "bays": ["window_shop", "window_arched"], "floor": "floor_wood_light",
                         "roof_decos": {1: "chimney", 8: "vane"}, "wall_ext": "mint",
                         "department": "engineering", "tint": "#ff3fd17f", "icon": "ext:sign_bread",
                         "awnings": {1: "awning_green_l", 2: "awning_green_r", 7: "awning_green_l",
                                     8: "awning_green_r"}})
    seat_desks(w, itera, homes, [(21, 37), (27, 37), (21, 39)])
    item(w, "bookshelf_1", 28, 39)
    rug(w, "rug_rect", 24, 37)
    item(w, "beanbag_green", 24, 39)
    item(w, "beanbag_yellow", 26, 40)
    item(w, "globe", 23, 36)
    item(w, "book_pile", 22, 36)
    house_obj(w, itera, homes)


def zone_seguranca(w, homes):
    sx, sy = SEG_AT
    seg = building(w, {"id": "seguranca", "label": "Segurança", "x": sx, "y": sy, "w": 7, "h": 8, "door": "top",
                       "door_x": sx + 3, "band": "north", "wall": "cream", "roof": "slate", "roof_rows": 1,
                       "landmark": "security", "lm_x": sx + 2, "floor": "floor_concrete", "wall_ext": "stone",
                       "roof_decos": {1: "antenna"},
                       "department": "engineering", "tint": "#ff4a6fa5", "icon": "ext:security"})
    w.put("ext", "siren", sx + 3, sy - 1, "furniture_high")
    w.put("ext", "siren_glow", sx + 3, sy - 1, "lights")
    seat_desks(w, seg, homes, [(sx + 1, sy + 3), (sx + 1, sy + 5)])
    item(w, "vault_door", sx + 4, sy + 3)
    item(w, "locker", sx + 5, sy + 4)
    house_obj(w, seg, homes)


def seguranca_road(w):
    x, y = 50, 38
    w.paint(x, y, x + 7, y, "D")
    w.rect_obj("Rua da Segurança", x, y, 8, 1, kind="path")
    w.zone("Rua da Segurança", "path", x, y, 8, 1)


def zone_growth(w, homes):
    w.zone("Bairro Growth", "area", 61, 15, 32, 31)
    est = building(w, {"id": "estudio", "label": "Estúdio", "x": 67, "y": 16, "w": 12, "h": 12,
                       "door": "bottom", "door_x": 73, "band": "south", "wall": "blue", "roof": "slate",
                       "roof_rows": 1, "bays": ["window_square"], "landmark": "studio", "lm_x": 72,
                       "iwall": "rose", "floor": "floor_studio", "department": "growth", "tint": "#fff08a24",
                       "roof_decos": {2: "skylight", 9: "skylight"},
                       "icon": "ext:studio"})
    wall_decor(w, est, 2, "screen")
    wall_decor(w, est, 8, "window_r")
    wall_decor(w, est, 9, "poster_film")
    wall_decor(w, est, 10, "poster_film")
    w.put("int", "stage", 68, 19, "furniture_low")
    w.put("int", "stage_shadow", 68, 19, "ground2")
    item(w, "softbox", 76, 18)
    item(w, "camera_tripod", 77, 18)
    seat_desks(w, est, homes, [(68, 22), (75, 21), (71, 21)])
    item(w, "softbox", 77, 22)
    item(w, "camera_tripod", 68, 24)
    house_obj(w, est, homes)

    rad = building(w, {"id": "radio", "label": "Rádio", "x": 81, "y": 17, "w": 9, "h": 11, "door": "bottom",
                       "door_x": 85, "band": "south", "wall": "pink", "roof": "slate", "roof_rows": 1,
                       "bays": ["window_pair"], "landmark": "radio", "lm_x": 84, "iwall": "foam",
                       "floor": "carpet_mustard", "roof_decos": {1: "antenna", 7: "antenna"}, "department": "growth", "tint": "#ffe86fa0", "icon": "ext:radio"})
    wall_decor(w, rad, 2, "on_air")
    wall_decor(w, rad, 5, "on_air")
    seat_desks(w, rad, homes, [(82, 20), (86, 20)])
    item(w, "sofa", 82, 22)
    item(w, "vinyl_shelf", 88, 19)
    item(w, "speaker", 82, 18)
    item(w, "mixing_desk", 85, 23)
    item(w, "mic_stand", 87, 23)
    item(w, "mic_stand", 84, 23)
    house_obj(w, rad, homes)

    tor = building(w, {"id": "corte-radar", "label": "Torre Corte Radar", "x": 62, "y": 33, "w": 7, "h": 13,
                       "door": "bottom", "door_x": 65, "band": "south", "wall": "blue", "roof": "slate",
                       "roof_rows": 1, "bays": ["window_square"], "annex": "radar_tower", "lm_ts": "xt",
                       "lm_x": 69, "iwall": "sky", "floor": "carpet_navy", "wall_ext": "navy", "department": "growth",
                       "tint": "#ffa970d8", "icon": "xt:radar_tower"})
    wall_decor(w, tor, 1, "map_wall")
    wall_decor(w, tor, 4, "map_wall")
    seat_desks(w, tor, homes, [(63, 37), (66, 37), (63, 40), (66, 40)])
    item(w, "radar_console", 66, 43)
    item(w, "ups", 67, 36)
    house_obj(w, tor, homes)

    # Feira / jardim
    w.zone("Feira / jardim", "area", 77, 34, 13, 9)
    hedge_h(w, 77, 82, 34)
    hedge_h(w, 85, 89, 34)
    hedge_h(w, 77, 89, 42)
    w.paint(83, 34, 84, 41, "D", inset=True)
    w.paint(77, 37, 89, 38, "D", inset=True)
    for x, y in ((78, 35), (80, 35), (87, 35), (78, 40), (80, 40), (82, 40)):
        decal(w, x, y, "flower_patch")
    for x, y in ((79, 39), (89, 40), (88, 35)):
        bush(w, x, y, "flower")
    bench(w, 80, 36, "down")
    bench(w, 86, 36, "down")
    for i, p in enumerate("lmr"):
        w.put("ext", "awning_yellow_" + p, 86 + i, 39, "furniture_high")
    w.put("int", "shop_counter", 86, 40, "furniture_low")
    w.put("int", "shop_counter_shadow", 86, 40, "ground2")
    item(w, "barrel", 85, 40, "ext")


def zone_sul(w, homes):
    ban = building(w, {"id": "banco", "label": "Banco", "x": 6, "y": 51, "w": 12, "h": 10, "door": "top",
                       "door_x": 12, "band": "north", "wall": "cream", "roof": "terra", "roof_rows": 2,
                       "bays": ["window_arched"], "landmark": "bank", "lm_x": 10, "floor": "floor_marble",
                       "wall_ext": "stone", "roof_decos": {1: "chimney", 10: "chimney"},
                       "department": "finance", "tint": "#ff9ccf6a", "icon": "ext:bank"})
    seat_desks(w, ban, homes, [(7, 56), (14, 56), (7, 58)])
    item(w, "vault_door", 15, 58)
    item(w, "teller_counter", 10, 57)
    item(w, "gold_bars", 16, 55)
    item(w, "money_bags", 15, 55)
    item(w, "gold_bars", 16, 57)
    house_obj(w, ban, homes)

    lib = building(w, {"id": "biblioteca", "label": "Biblioteca", "x": 26, "y": 51, "w": 12, "h": 10,
                       "door": "top", "door_x": 32, "band": "north", "wall": "brick", "roof": "slate",
                       "roof_rows": 2, "bays": ["window_square"], "landmark": "library", "lm_x": 30,
                       "floor": "floor_parquet", "roof_decos": {1: "chimney", 10: "skylight"}, "department": "operations", "tint": "#ffa970d8",
                       "icon": "ext:library"})
    for i, x in enumerate((27, 28, 35, 36)):
        item(w, "bookshelf_%d" % (i % 3), x, 55)
    rug(w, "rug_round", 31, 56)
    item(w, "reading_table", 28, 56)
    item(w, "globe", 33, 55)
    item(w, "book_pile", 34, 55)
    seat_desks(w, lib, homes, [(27, 58), (30, 58), (33, 58), (35, 57)])
    house_obj(w, lib, homes)

    # Parque
    w.zone("Parque (ociosos)", "area", 52, 51, 22, 12)
    w.paint(52, 54, 73, 55, "D", inset=True)
    w.paint(62, 50, 63, 62, "D", inset=True)
    water = {(x, y) for x in range(55, 59) for y in range(60, 63)} | {(56, 59), (57, 59), (54, 61), (59, 61)}
    for (x, y) in water:
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                w.corner[y + dy][x + dx] = "S"
    for (x, y) in water:
        w.corner[y][x] = "W"
    for x, y, v in ((52, 51, "round"), (55, 51, "autumn"), (66, 51, "round"), (70, 51, "pine"), (51, 57, "pine"),
                    (66, 58, "autumn"), (70, 58, "round"), (60, 51, "round")):
        tree(w, x, y, v)
    for x, y, f in ((57, 53, "down"), (65, 53, "down"), (65, 57, "up"), (69, 61, "down")):
        bench(w, x, y, f)
    for x, y in ((55, 56), (68, 56), (60, 60), (65, 61)):
        decal(w, x, y, "flower_patch")
    lamp(w, 60, 53)
    lamp(w, 68, 53)

    # Porto
    w.zone("Porto (deploys)", "area", 77, 46, 19, 18)
    w.paint(77, 46, 95, 63, "S")
    w.paint(82, 52, 95, 63, "W")
    w.paint(84, 51, 91, 51, "W")
    w.paint(80, 57, 82, 63, "W")
    w.paint(79, 60, 80, 63, "W")
    w.paint(93, 50, 95, 51, "W")
    for y in range(49, 60):
        for x in (85, 86):
            w.reserved.add((x, y))
    w.rect_obj("pier", 85, 49, 2, 11, kind="pier", id="pier", label="Píer")
    w.zone("píer", "pier", 85, 49, 2, 11)


def pier_detail(w):
    for y in range(49, 60):
        for x in (85, 86):
            set_ground(w, x, y, "ext", "dock_planks_v")
    for y in range(52, 59):
        w.put("ext", "dock_edge_w", 85, y, "ground2")
        w.put("ext", "dock_edge_e", 86, y, "ground2")
    w.put("ext", "dock_edge_s", 85, 59, "furniture_low")
    w.put("ext", "dock_edge_s", 86, 59, "furniture_low")
    w.put("ext", "dock_bollard", 87, 50, "furniture_low")
    w.put("ext", "dock_rope_coil", 83, 50, "furniture_low")
    for k, (bt, x, y) in enumerate((("fish", 87, 55), ("row", 83, 56))):
        w.put("ext", "boat_shadow", x, y, "ground2")
        w.put("ext", "boat_" + bt, x, y, "furniture_low")
        w.rect_obj("boat-%d" % k, x, y, 2, 2, kind="boat", variant=bt)
    item(w, "barrel", 80, 50, "ext")
    item(w, "crate", 81, 50, "ext")
    item(w, "crate_stack", 79, 49, "ext")
    w.rect_obj("porto-sign", 87, 47, 3, 2, kind="dock-sign", image="fx/porto-sign.png", label="PORTO")
    lamp(w, 84, 49)


# ---------------------------------------------------------------- Bosque e Lago (east and south)

LAKE_PIER = (111, 13, 2, 8)
FOREST_CLEARINGS = [(104, 13, 17, 23), (24, 64, 14, 5)]


def sea_north_shore(x):
    return 50 if x < 100 else 51 if x < 105 else 52 if x < 114 else 51 if x < 120 else 50


def sea_west_shore(y):
    return 79 if y <= 67 else 78 if y <= 72 else 76 if y <= 75 else 74


def zone_bosque(w):
    w.zone("Bosque e Lago", "area", OLD_W, 0, W - OLD_W, 46)
    w.zone("Bosque do Sul", "area", 0, OLD_H, 77, H - OLD_H)
    # the sea of the port keeps going east and south, so the old map edge is no longer a coast cut
    for cx in range(OLD_W + 1, W + 1):
        top = 47 if 112 <= cx < 122 else 46
        for cy in range(top, H + 1):
            w.corner[cy][cx] = "S" if cy < sea_north_shore(cx) else "W"
    for cy in range(OLD_H + 1, H + 1):
        c = sea_west_shore(cy)
        for cx in range(c - 2, OLD_W + 1):
            w.corner[cy][cx] = "S" if cx < c else "W"
    # lake
    water = {(cx, cy) for cx in range(104, 121) for cy in range(15, 27)
             if ((cx - 112.5) / 6.0) ** 2 + ((cy - 20.5) / 4.6) ** 2 <= 1.0}
    for (x, y) in water:
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                w.corner[y + dy][x + dx] = "S"
    for (x, y) in water:
        w.corner[y][x] = "W"
    # islet in the bay
    for cx in range(103, 116):
        for cy in range(60, 71):
            d = ((cx - 109) / 5.5) ** 2 + ((cy - 65) / 4.2) ** 2
            if d <= 1.0:
                w.corner[cy][cx] = "G" if d <= 0.45 else "S"
    w.zone("Ilhota", "area", 103, 60, 12, 10)
    w.rect_obj("lago", 106, 16, 13, 9, kind="lake", id="lago", label="Lago")
    w.zone("Lago", "lake", 105, 15, 15, 11)
    px, py, pw, ph = LAKE_PIER
    w.rect_obj("pier-lago", px, py, pw, ph, kind="lake-pier", id="pier-lago", label="Píer do Lago")
    w.zone("píer do lago", "pier", px, py, pw, ph)
    w.zone("Piquenique do Lago", "picnic", 105, 27, 14, 8)
    w.zone("Clareira do Sul", "picnic", 24, 64, 14, 5)
    trails = [
        ("Estrada do Bosque", "road", 93, 29, 10, 3),
        ("Trilha do Lago (oeste)", "trail", 102, 11, 2, 27),
        ("Trilha do Lago (norte)", "trail", 102, 11, 20, 2),
        ("Trilha do Lago (leste)", "trail", 120, 11, 2, 27),
        ("Trilha do Lago (sul)", "trail", 102, 36, 20, 2),
        ("Trilha da Praia", "trail", 110, 37, 2, 9),
        ("Trilha do Parque", "trail", 62, 62, 2, 8),
        ("Trilha da Avenida", "trail", 46, 55, 2, 15),
        ("Trilha do Bosque", "trail", 8, 69, 68, 2),
    ]
    for name, kind, x, y, rw, rh in trails:
        x0 = x - 1 if name == "Estrada do Bosque" else x
        w.paint(x0, y, x + rw - 1, y + rh - 1, "D", inset=True)
        w.rect_obj(name, x, y, rw, rh, kind=kind)
        w.zone(name, kind, x, y, rw, rh)
    w.paint(px, 12, px + 1, 13, "D")
    w.paint(111, 33, 112, 36, "D")
    w.paint(30, 67, 31, 69, "D")


def is_grass(w, x, y):
    g = w.L["ground"][y][x]
    return 1 <= g <= 4


def can_tree(w, x, y):
    if x < 0 or y < 0 or x + 1 >= W or y + 2 >= H:
        return False
    for j in range(3):
        for i in range(2):
            X, Y = x + i, y + j
            if not is_grass(w, X, Y) or w.L["furniture_high"][Y][X] or w.L["furniture_low"][Y][X] or \
                    (X, Y) in w.reserved:
                return False
    return True


def forest(w, x0, y0, x1, y1, density, variants, seed):
    """scatter trees over the free grass of a rectangle; density = chance in 100 per tile"""
    for y in range(y0, y1 + 1):
        for x in range(x0, x1 + 1):
            if in_clearing(x, y):
                continue
            r = h32(x, y, seed)
            if r % 100 < density and can_tree(w, x, y):
                tree(w, x, y, variants[(r >> 8) % len(variants)])


GROVE_PALETTES = [("pine", "pine", "round"), ("round", "round", "autumn"), ("autumn", "round", "pine"),
                  ("pine", "autumn", "pine"), ("round", "pine", "round"), ("autumn", "autumn", "round")]


def in_clearing(x, y):
    return any(cx - 2 < x < cx + cw and cy - 3 < y < cy + ch for cx, cy, cw, ch in FOREST_CLEARINGS)


def groves(w, x0, y0, x1, y1, seed, gap=(2, 4), vertical=False):
    """Woods along a strip: groups of 3-5 trees of a mixed palette, loosely placed inside the strip, with a
    clearing of gap[0]..gap[1] tiles between groups. Everything comes from h32, so the map stays reproducible."""
    lo, hi = (y0, y1) if vertical else (x0, x1)
    m0, m1 = (x0, x1) if vertical else (y0, y1)
    pos = lo + h32(seed, 0) % 2
    while pos <= hi:
        n = 3 + h32(pos, seed, 1) % 3
        span = n + (4 if vertical else 3) + h32(pos, seed, 5) % 2
        pal = GROVE_PALETTES[h32(pos, seed, 2) % len(GROVE_PALETTES)]
        placed = 0
        for k in range(n * 6):
            r = h32(pos, k, seed, 3)
            a = pos + r % span
            b = m0 + (r >> 8) % (m1 - m0 + 1)
            x, y = (b, a) if vertical else (a, b)
            if a > hi or in_clearing(x, y) or not can_tree(w, x, y):
                continue
            tree(w, x, y, pal[(r >> 16) % len(pal)])
            placed += 1
            if placed == n:
                break
        pos += span + gap[0] + h32(pos, seed, 4) % (gap[1] - gap[0] + 1)


def jittered_tree(w, x, y, variant, seed):
    """a hand-placed tree nudged by up to one tile, so lists of them stop reading as rows"""
    for k in range(3):
        r = h32(x, y, seed, k)
        dx, dy = r % 3 - 1, (r >> 8) % 3 - 1
        if (dx or dy) and can_tree(w, x + dx, y + dy):
            return tree(w, x + dx, y + dy, variant)
    tree(w, x, y, variant)


def picnic(w, k, x, y):
    """two benches facing each other across a crate table"""
    bench(w, x, y, "down")
    item(w, "crate", x, y + 1, "ext")
    item(w, "crate", x + 1, y + 1, "ext")
    bench(w, x, y + 2, "up")
    w.rect_obj("picnic-%d" % k, x, y, 2, 3, kind="picnic")


def bosque_detail(w):
    px, py, pw, ph = LAKE_PIER
    for y in range(py, py + ph):
        for x in (px, px + 1):
            set_ground(w, x, y, "ext", "dock_planks_v")
    for y in range(16, py + ph - 1):
        w.put("ext", "dock_edge_w", px, y, "ground2")
        w.put("ext", "dock_edge_e", px + 1, y, "ground2")
    for x in (px, px + 1):
        w.put("ext", "dock_edge_s", x, py + ph - 1, "furniture_low")
    w.point_obj("lago-mirante", px, py + ph - 2, kind="lookout", face="down")
    w.put("ext", "dock_bollard", px + 2, 14, "furniture_low")
    w.put("ext", "boat_shadow", 114, 20, "ground2")
    w.put("ext", "boat_row", 114, 20, "furniture_low")
    bench(w, 108, 13, "down")
    bench(w, 114, 13, "down")
    bench(w, 108, 27, "up")
    bench(w, 114, 27, "up")
    lamp(w, 110, 13)
    lamp(w, 113, 34)
    w.put("ext", "signpost", 105, 27, "furniture_low")
    w.put("ext", "shadow_pole", 105, 28, "ground2", soft=True)
    w.put("ext", "signpost", 96, 27, "furniture_low")
    w.put("ext", "shadow_pole", 96, 28, "ground2", soft=True)
    picnic(w, 0, 107, 30)
    picnic(w, 1, 115, 30)
    for x, y, k in ((106, 29, "flower"), (118, 29, "berry"), (110, 31, "plain"), (113, 30, "flower"),
                    (105, 34, "berry"), (118, 34, "flower"), (106, 14, "plain"), (117, 14, "berry")):
        bush(w, x, y, k)
    for x, y in ((109, 28), (111, 29), (112, 28), (116, 28), (107, 34), (109, 33), (114, 32), (117, 33),
                 (105, 31), (119, 31), (107, 14), (116, 14), (119, 13), (104, 14)):
        decal(w, x, y, "flower_patch")
    for x, y, v in ((104, 23, "round"), (118, 23, "autumn"), (104, 31, "round"), (119, 32, "round")):
        if can_tree(w, x, y):
            tree(w, x, y, v)
    # south clearing
    picnic(w, 2, 27, 65)
    picnic(w, 3, 33, 65)
    bench(w, 70, 67, "down")
    lamp(w, 29, 66)
    w.put("ext", "signpost", 49, 66, "furniture_low")
    w.put("ext", "shadow_pole", 49, 67, "ground2", soft=True)
    for x, y, k in ((25, 65, "flower"), (36, 66, "berry"), (25, 67, "plain")):
        bush(w, x, y, k)
    for x, y in ((26, 68), (29, 64), (32, 68), (35, 64), (36, 68), (24, 66)):
        decal(w, x, y, "flower_patch")
    # woods: pines up north, mixed elsewhere, thick along the new map edges
    mixed = ["round", "round", "autumn", "pine", "round"]
    forest(w, OLD_W, 2, W - 2, 8, 45, ["pine"], 11)
    forest(w, 123, 9, W - 2, 43, 85, ["pine", "round", "pine", "autumn"], 12)
    forest(w, OLD_W, 9, 100, 43, 16, mixed, 13)
    forest(w, 104, 39, 122, 43, 22, mixed, 14)
    groves(w, 0, 75, 76, H - 3, 15, gap=(1, 3))
    groves(w, 3, 71, 76, 74, 19, gap=(3, 7))
    groves(w, 0, 61, 2, 73, 16, gap=(1, 3), vertical=True)
    groves(w, 3, 61, 48, 63, 20, gap=(2, 5))
    forest(w, 3, OLD_H, 76, 70, 14, mixed, 17)
    forest(w, 103, 60, 115, 70, 100, ["pine", "round"], 18)


BOSQUE_TARGETS = [("lake pier", (111, 19)), ("lake picnic", (109, 31)), ("lake south bank", (111, 27)),
                  ("beach trail", (111, 47)), ("south clearing", (30, 66)), ("south trail west", (9, 70)),
                  ("south trail east", (75, 70))]


DISTRICTS = [
    ("direcao", "Direção", "direction", "#ffd96c4a", (40, 12, 17, 26), (42, 21)),
    ("engenharia", "Engenharia", "engineering", "#ff6fa8dc", (2, 14, 30, 30), (30, 27)),
    ("bairro-seguranca", "Segurança", "security", "#ff4a6fa5", (50, 38, 10, 9), (50, 40)),
    ("growth", "Growth", "growth", "#fff08a24", (61, 14, 32, 32), (61, 27)),
    ("financas", "Finanças", "finance", "#ff9ccf6a", (2, 50, 19, 12), (19, 50)),
    ("operacoes-servidores", "Operações · Servidores", "operations", "#ff6c8ebf", (28, 0, 40, 10), (43, 8)),
    ("operacoes-biblioteca", "Operações · Biblioteca", "operations", "#ffa970d8", (22, 50, 20, 12), (24, 50)),
]


def districts(w):
    for did, label, sector, color, (x, y, dw, dh), (sx, sy) in DISTRICTS:
        w.rect_obj("district-" + did, x, y, dw, dh, kind="district", id=did, label=label, sector=sector,
                   color=color)
        w.put("ext", "signpost", sx, sy, "furniture_low")
        w.put("ext", "shadow_pole", sx, sy + 1, "ground2", soft=True)
        w.reserved.update({(sx, sy), (sx, sy + 1)})
        w.obj("%s-sign" % did, sx * T, sy * T, T, 2 * T, kind="sign", district=did, label=label.upper())


# ---------------------------------------------------------------- decoration

def scatter(w):
    for y in range(H):
        for x in range(W):
            g = w.L["ground"][y][x]
            if g and props_of(g) == {} and g - 1 in (0, 1, 2, 3) and not w.L["ground2"][y][x]:
                r = h32(x, y, 99) % 61
                if r == 0:
                    w.put("ext", "flower_patch", x, y, "ground2")
                elif r == 1:
                    w.put("ext", "leaf_litter", x, y, "ground2")


def border_trees(w, full):
    """the west edge of the town and, on the full map, the old east edge; the south woods are in bosque_detail"""
    groves(w, 0, 12, 2, 60 if full else 43, 21, gap=(1, 3), vertical=True)
    if full:
        groves(w, 93, 12, 95, 43, 22, gap=(2, 4), vertical=True)


def neighbourhood_trees(w, full):
    base = [(36, 14, "round"), (38, 18, "autumn"), (57, 14, "round"), (59, 18, "autumn"), (34, 23, "round"),
            (60, 23, "round"), (36, 26, "pine"), (59, 26, "pine")]
    extra = [(3, 18, "round"), (3, 23, "autumn"), (17, 21, "round"), (13, 13, "pine"), (23, 12, "autumn"),
             (8, 13, "round"), (34, 39, "round"), (43, 39, "autumn"), (2, 38, "pine"), (2, 33, "round"),
             (90, 22, "round"), (79, 21, "pine"), (66, 12, "round"), (79, 13, "autumn"), (88, 13, "round"),
             (39, 51, "round"), (21, 52, "autumn"), (2, 52, "round"), (2, 56, "pine"), (43, 52, "pine"),
             (74, 51, "autumn"), (90, 31, "pine"), (60, 44, "round"), (76, 44, "autumn")]
    for x, y, v in base + (extra if full else []):
        jittered_tree(w, x, y, v, 23)
    for x, y in ((38, 23), (58, 24), (44, 18), (52, 20)):
        bush(w, x, y, "berry" if (x + y) % 2 else "plain")


def stub(w, b):
    """short path from the free tile in front of a door to the road"""
    fx, fy = b["front"]
    dx, dy = {"bottom": (0, 1), "top": (0, -1), "west": (-1, 0), "east": (1, 0)}[b["door"]]
    for k in range(3):
        x, y = fx + dx * k, fy + dy * k
        if w.corner[y][x] == "D" or w.corner[y + 1][x + 1] == "D" or w.corner[y][x + 1] == "D" or \
                w.corner[y + 1][x] == "D":
            if k:
                break
        w.paint(x, y, x, y, "D")


# ---------------------------------------------------------------- streets

PARKING = (38, 43, 8, 4)
PARKED = (("hatch", 39, 45), ("taxi", 41, 45), ("van", 43, 45))


def zone_parking(w):
    x, y, pw, ph = PARKING
    for j in range(y, y + ph):
        for i in range(x, x + pw):
            w.clear(i, j, ("ground2", "furniture_low"))
            w.reserved.add((i, j))
    w.rect_obj("estacionamento", x, y, pw, ph, kind="parking")
    w.zone("Estacionamento", "parking", x, y, pw, ph)
    for k, (model, cx, cy) in enumerate(PARKED):
        w.obj("car-%d" % k, cx * T, cy * T, point=True, kind="parked-car", model=model, face="up")


def zone_rects(w, kind):
    return [(x, y, zw, zh) for _, k, x, y, zw, zh in w.zones if k == kind]


def asphalt(w):
    """swaps the ground under every road for asphalt, with lane lines, crosswalks and a kerbed sidewalk"""
    roads = zone_rects(w, "road")
    cells = {(i, j) for x, y, rw, rh in roads + zone_rects(w, "parking")
             for j in range(y, y + rh) for i in range(x, x + rw)}
    paint = {c: "road" for c in cells}
    horiz = [r for r in roads if r[2] >= r[3]]
    vert = [r for r in roads if r[2] < r[3]]
    junction, walks = set(), {}
    for hx, hy, hw, hh in horiz:
        for vx, vy, vw, vh in vert:
            if vx < hx or vx + vw > hx + hw or vy > hy + hh or vy + vh < hy:
                continue
            junction |= {(i, j) for i in range(vx, vx + vw) for j in range(hy, hy + hh)}
            arms = []
            for row in (hy - 1, hy + hh):
                if vy <= row < vy + vh:
                    arms.append([((i, row), "crosswalk_v") for i in range(vx, vx + vw)])
            for col in (vx - 1, vx + vw):
                if hx <= col < hx + hw:
                    arms.append([((col, j), "crosswalk_h") for j in range(hy, hy + hh)])
            if len(arms) >= 3:
                for arm in arms:
                    walks.update(arm)
    for x, y, rw, rh in roads:
        flat = rw >= rh
        width = rh if flat else rw
        for j in range(y, y + rh):
            for i in range(x, x + rw):
                if (i, j) in junction:
                    continue
                k = j - y if flat else i - x
                if width % 2 and k == width // 2:
                    paint[(i, j)] = "road_lane_h" if flat else "road_lane_v"
                elif not width % 2 and k in (width // 2 - 1, width // 2):
                    first = k == width // 2 - 1
                    paint[(i, j)] = "road_line_" + (("s" if first else "n") if flat else ("e" if first else "w"))
    paint.update({c: n for c, n in walks.items() if c in cells and c not in junction})
    for x, y, pw, ph in zone_rects(w, "parking"):
        paint.update({(i, j): "parking_line" for i in range(x, x + pw, 2) for j in range(y + 1, y + ph - 1)})
    for (i, j), name in paint.items():
        set_ground(w, i, j, "ext", name)
        g = w.L["ground2"][j][i]
        if g and props_of(g).get("overlay") != "shadow":
            w.clear(i, j, ("ground2",))
    soft = {w.gid("ext", n) for n in ("dirt", "grass_0", "grass_1", "grass_2", "grass_3")}
    soft |= {w.gid("ext", "auto_grass_path", k % 4, k // 4) for k in range(16)}
    ring = {(i + di, j + dj) for i, j in cells for di in (-1, 0, 1) for dj in (-1, 0, 1)} - cells
    for i, j in ring:
        if not (0 <= i < W and 0 <= j < H) or w.L["ground"][j][i] not in soft:
            continue
        sides = "".join(s for s, c in (("n", (i, j - 1)), ("s", (i, j + 1))) if c in cells)[:1]
        sides += "".join(s for s, c in (("e", (i + 1, j)), ("w", (i - 1, j))) if c in cells)[:1]
        set_ground(w, i, j, "ext", "sidewalk_curb_" + sides if sides else "sidewalk")
        g = w.L["ground2"][j][i]
        if g and props_of(g).get("overlay") != "shadow":
            w.clear(i, j, ("ground2",))


# ---------------------------------------------------------------- readable signs

STREET_PLATES = (
    ((30, 28), "Rua Leste-Oeste × Travessa Engenharia", "Norte: Rua da Montanha\nLeste: Praça Central"),
    ((65, 28), "Rua Leste-Oeste × Travessa Growth", "Norte: Rua da Montanha\nOeste: Praça Central"),
    ((51, 50), "Rua dos Projetos × Avenida Central", "Norte: Praça Central\nOeste: Banco e Biblioteca"),
    ((16, 46), "Rua dos Projetos × Beco dos Projetos", "Norte: Rua Leste-Oeste\nOeste: Banco\nLeste: Biblioteca"),
    ((75, 46), "Rua dos Projetos × Beco do Jardim", "Norte: Rua Leste-Oeste\nLeste: Feira, jardim e Porto"),
    ((30, 8), "Rua da Montanha", "Leste: Cabine dos Servidores\nSul: Travessa Engenharia"),
    ((94, 27), "Estrada do Bosque", "Leste: Bosque e Lago\nOeste: Rua Leste-Oeste"),
)

PLACE_SIGNS = (
    ((45, 22), "Prefeitura", "Entrada ao norte, pela Avenida Central."),
    ((42, 37), "Sala de Reunião", "Na Praça Central. A porta fica a oeste."),
    ((50, 8), "Cabine dos Servidores", "Torres box1 a box5 na montanha."),
    ((25, 50), "Biblioteca", "Entrada pela Rua dos Projetos."),
    ((19, 50), "Banco", "Entrada pela Rua dos Projetos."),
    ((22, 28), "Casa Deck", "Entrada pela Rua Leste-Oeste."),
    ((31, 33), "Casa Itera", "Entrada pela Rua Leste-Oeste."),
    ((10, 28), "Oficina QA", "Entrada pela Rua Leste-Oeste."),
    ((79, 27), "Estúdio", "Entrada pela Rua Leste-Oeste."),
    ((82, 48), "Porto", "Píer dos deploys, ao sul."),
    ((36, 42), "Estacionamento", "Chegue perto de um carro e aperte E."),
)

PATH_SIGNS = (
    ((105, 27), "Piquenique do Lago", "Trilhas em volta do Lago.\nPíer ao norte."),
    ((96, 27), "Bosque e Lago", "Leste: Lago\nOeste: Rua Leste-Oeste"),
    ((49, 66), "Trilha do Bosque", "Oeste: Clareira do Sul\nNorte: Praça Central"),
)


def read_sign(w, x, y, title, text):
    w.point_obj("read-%d-%d" % (x, y), x, y + 1, kind="read-sign", title=title, text=text)


def sign_fits(w, x, y):
    paved = [r for k in ("road", "path", "parking", "trail", "building", "pier") for r in zone_rects(w, k)]
    for cy in (y, y + 1):
        if not (0 <= x < W and 0 <= cy < H) or (x, cy) in w.reserved:
            return False
        if any(w.L[n][cy][x] for n in ("walls", "furniture_low", "furniture_high")):
            return False
        if any(rx <= x < rx + rw and ry <= cy < ry + rh for rx, ry, rw, rh in paved):
            return False
    if any(o.get("point") and o["x"] // T == x and o["y"] // T in (y, y + 1) for o in w.objects):
        return False
    return not any(w.blocked(x + dx, y + 1 + dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1))


def place_sign(w, near, item_ts, item_name, title, text):
    nx, ny = near
    spots = sorted(((nx + dx, ny + dy) for dx in range(-8, 9) for dy in range(-8, 9)),
                   key=lambda p: ((p[0] - nx) ** 2 + (p[1] - ny) ** 2, p[1], p[0]))
    for x, y in spots:
        if sign_fits(w, x, y):
            w.put(item_ts, item_name, x, y, "furniture_low")
            w.put("ext", "shadow_pole", x, y + 1, "ground2", soft=True)
            w.reserved.update({(x, y), (x, y + 1)})
            read_sign(w, x, y, title, text)
            return
    raise SystemExit("no room for sign %s near %s" % (title, near))


def readable_signs(w, full):
    if not full:
        return
    for _, label, _, _, _, (x, y) in DISTRICTS:
        read_sign(w, x, y, label, "Você está no distrito %s." % label)
    for (x, y), title, text in PATH_SIGNS:
        read_sign(w, x, y, title, text)
    for near, title, text in STREET_PLATES:
        place_sign(w, near, "xt", "signpost_street", title, text)
    for near, title, text in PLACE_SIGNS:
        place_sign(w, near, "ext", "signpost", title, text)


# ---------------------------------------------------------------- checks

def walk_check(w, extra_targets=()):
    sx, sy = 48, 34
    seen = {(sx, sy)}
    q = deque([(sx, sy)])
    while q:
        x, y = q.popleft()
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            n = (x + dx, y + dy)
            if n not in seen and not w.blocked(*n):
                seen.add(n)
                q.append(n)
    errs = []
    for b in w.buildings:
        for s in b.get("desks", []):
            if s not in seen:
                errs.append("%s seat %s unreachable" % (b["id"], s))
        fx, fy = b["front"]
        if w.blocked(fx, fy):
            errs.append("%s front %s blocked" % (b["id"], b["front"]))
        if b["door_tile"] not in seen:
            errs.append("%s door %s unreachable" % (b["id"], b["door_tile"]))
    for name, (x, y) in extra_targets:
        if (x, y) not in seen:
            errs.append("%s %s unreachable" % (name, (x, y)))
    return errs


# ---------------------------------------------------------------- output

def write(w, path):
    layers = []
    lid = 1
    for n in LAYERS:
        layers.append({"id": lid, "name": n, "type": "tilelayer", "x": 0, "y": 0, "width": W, "height": H,
                       "opacity": 1, "visible": True, "data": "@@%s@@" % n})
        lid += 1
    layers.append({"id": lid, "name": "objects", "type": "objectgroup", "draworder": "topdown", "x": 0, "y": 0,
                   "opacity": 1, "visible": True, "objects": w.objects})
    lid += 1
    zones = []
    for k, (name, kind, x, y, zw, zh) in enumerate(w.zones):
        zones.append({"id": len(w.objects) + k + 1, "name": name, "type": "", "x": x * T, "y": y * T,
                      "width": zw * T, "height": zh * T, "rotation": 0, "visible": True,
                      "properties": [prop("kind", kind)]})
    layers.append({"id": lid, "name": "zones", "type": "objectgroup", "draworder": "topdown", "x": 0, "y": 0,
                   "opacity": 1, "visible": True, "objects": zones})
    m = {"compressionlevel": -1, "type": "map", "version": "1.10", "tiledversion": "1.11.2", "orientation":
         "orthogonal", "renderorder": "right-down", "width": W, "height": H, "tilewidth": T, "tileheight": T,
         "infinite": False, "nextlayerid": lid + 1, "nextobjectid": len(w.objects) + len(zones) + 1,
         "properties": [prop("generator", "scripts/world-v2/gen-map.py")],
         "tilesets": [TS_EXT, TS_INT, TS_XT], "layers": layers}
    s = json.dumps(m, indent=1, ensure_ascii=False)
    for n in LAYERS:
        rows = [",".join(str(v) for v in w.L[n][y]) for y in range(H)]
        s = s.replace('"@@%s@@"' % n, "[\n" + ",\n".join(rows) + "\n]")
    with open(path, "w") as f:
        f.write(s + "\n")


def load_homes(path):
    """team-homes.json is {"homes": {"<slug>": {"house": "<house id>", "seat": <n>}}}; slug = bot id (Íris -> iris)"""
    return {slug: {"house": e["house"], "seat": e["seat"]} for slug, e in json.load(open(path))["homes"].items()}


def build(stage):
    full = stage == "full"
    homes = load_homes(HOMES)
    w = World()
    zone_roads(w)
    zone_plaza(w)
    zone_cabine(w, homes)
    zone_prefeitura(w, homes)
    zone_sala(w)
    if full:
        zone_engenharia(w, homes)
        zone_seguranca(w, homes)
        seguranca_road(w)
        zone_growth(w, homes)
        zone_sul(w, homes)
        zone_bosque(w)
    for b in w.buildings:
        stub(w, b)
    terrain(w)
    zone_mountain(w)
    for b in w.buildings:
        fl = b.get("floor", "floor_wood_h")
        for (x, y) in b["floor_cells"]:
            i, j = x - b["x"], y - b["y"]
            w.L["ground"][y][x] = w.gid("int", fl(i, j) if callable(fl) else fl)
    plaza_detail(w)
    if full:
        pier_detail(w)
        districts(w)
    neighbourhood_trees(w, full)
    border_trees(w, full)
    if full:
        bosque_detail(w)
    scatter(w)
    zone_parking(w)
    asphalt(w)
    readable_signs(w, full)
    if full:
        w.yards = house_yards(w)
    errs = walk_check(w, BOSQUE_TARGETS if full else ())
    return w, errs


def main():
    stage = "full"
    if "--stage" in sys.argv:
        stage = sys.argv[sys.argv.index("--stage") + 1]
    w, errs = build(stage)
    for e in errs:
        print("WALK:", e)
    write(w, OUT)
    print("wrote", OUT, os.path.getsize(OUT), "bytes;", len(w.objects), "objects;", len(w.buildings), "buildings")
    if errs:
        sys.exit(1)


if __name__ == "__main__":
    main()
