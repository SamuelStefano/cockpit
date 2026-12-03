set -e
npm ci --silent 2>&1 | tail -3
w() { node scripts/world-v2/walk-gif.mjs "$@" > /tmp/walk.log 2>&1 || { tail -20 /tmp/walk.log; exit 1; }; tail -2 /tmp/walk.log; }
w placas1203a 41,38 wait:1200,e:150,wait:2800,e:150,wait:800,a:700,wait:600
w placas1203b 80,37 wait:1200,e:150,wait:2600,s:700,wait:900
w placas1203c 65,58 wait:1200,e:150,wait:2200,d:700,wait:900
cd ~/vila-gif
~/.local/bin/uv run --with pillow python - <<'PY'
from PIL import Image, ImageSequence
f, d = [], []
for n in "abc":
    g = Image.open("placas1203%s.gif" % n)
    for fr in ImageSequence.Iterator(g):
        f.append(fr.convert("RGB").resize((720, 450), Image.NEAREST).quantize(96))
        d.append(fr.info.get("duration", 60))
f[0].save("placas1203.gif", save_all=True, append_images=f[1:], duration=d, loop=0, optimize=True)
print(len(f))
PY
