#!/usr/bin/env python3
"""Pixel hitboxes for every blocking prop tile, read from the tileset art (alpha).
Writes src/routes/equipe/world/hitboxes.json: {tileset: {local id: [x, y, w, h]}} in tile pixels.
The "<tileset>:walls" entries are the thin caps around the house interiors, read only on the walls layer.
Tiles not listed keep the full 32x32 square (walls, water, buildings)."""
import json
import os
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
ART = os.path.join(ROOT, "public", "world", "v2")
OUT = os.path.join(ROOT, "src", "routes", "equipe", "world", "hitboxes.json")
T = 32
SOLID = 200

# top, side and bottom caps of a house: a strip of wall, the rest of the tile is see-through
WALL_CAP = "cap_"
# only the foot touches the ground: trunk, pole, pot
THIN = ("_trunk", "lamp_day", "lamp_floor", "signpost", "plant_", "flower_pot", "easel", "dock_bollard", "bush_")
# stay full squares: they stand on water or are building-sized
FULL = ("boat_", "dock_edge", "vault_door", "stage")
# one straight base under the whole prop: legs reach lower than the frame between them
LEVEL = ("wall_wing",)
THIN_DEPTH = 9
BASE_DEPTH = 18


def opaque_box(img):
    a = img.getchannel("A").point(lambda v: 255 if v > SOLID else 0)
    return a.getbbox()


def main():
    out = {}
    for name in ("tiles-exterior", "tiles-interior", "tiles-extra"):
        meta = json.load(open(os.path.join(ART, name + ".json")))
        sheet = Image.open(os.path.join(ART, name + ".png")).convert("RGBA")
        cols = meta["columns"]
        tmj = json.load(open(os.path.join(ART, "world.tmj")))
        ts = next(t for t in tmj["tilesets"] if t["name"] == name)
        blocking = {t["id"] for t in ts.get("tiles", []) if any(p["name"] == "block" and p["value"] is True for p in t.get("properties", []))}
        used = set()
        for layer in tmj["layers"]:
            if layer["name"] == "furniture_low":
                used |= {g - ts["firstgid"] for g in layer["data"] if 0 <= g - ts["firstgid"] < ts["tilecount"]}
        boxes = {}
        for item, info in meta["items"].items():
            if item.startswith(FULL):
                continue
            ids = info.get("ids") or [[info["id"]]]
            rows = [r for r in ids if any(i in blocking and i in used for i in r)]
            thin = any(k in item for k in THIN)
            for ri, row in enumerate(rows):
                for i in row:
                    if i not in blocking or i not in used:
                        continue
                    x, y = (i % cols) * T, (i // cols) * T
                    bb = opaque_box(sheet.crop((x, y, x + T, y + T)))
                    if bb is None:
                        boxes[str(i)] = [0, 0, 0, 0]
                        continue
                    x0, y0, x1, y1 = bb
                    if thin:
                        y0 = max(y0, y1 - THIN_DEPTH)
                        # width of the foot only, not of the crown above it
                        foot = opaque_box(sheet.crop((x, y + y0, x + T, y + y1)))
                        x0, x1 = foot[0], foot[2]
                    elif ri == 0:
                        y0 = max(y0, y1 - BASE_DEPTH) if len(rows) == 1 else min(y0 + 8, y1)
                    boxes[str(i)] = [x0, y0, x1 - x0, y1 - y0]
                if item.startswith(LEVEL):
                    base = [boxes[str(i)] for i in row if str(i) in boxes]
                    top, bottom = max(b[1] for b in base), max(b[1] + b[3] for b in base)
                    for b in base:
                        b[1], b[3] = top, bottom - top
        out[name] = boxes
        caps = {}
        for item, info in meta["items"].items():
            i = info.get("id", info.get("ids", [[None]])[0][0])
            if item.startswith(WALL_CAP) and i in blocking:
                x, y = (i % cols) * T, (i // cols) * T
                x0, y0, x1, y1 = opaque_box(sheet.crop((x, y, x + T, y + T)))
                caps[str(i)] = [x0, y0, x1 - x0, y1 - y0]
        if caps:
            out[name + ":walls"] = caps
    with open(OUT, "w") as f:
        json.dump(out, f, separators=(",", ":"), sort_keys=True)
        f.write("\n")
    print({k: len(v) for k, v in out.items()})


if __name__ == "__main__":
    main()
