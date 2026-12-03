import os
from PIL import Image, ImageSequence

os.chdir(os.path.expanduser("~/vila-gif"))
f, d = [], []
for n in "abc":
    g = Image.open("placas1203%s.gif" % n)
    for fr in ImageSequence.Iterator(g):
        f.append(fr.convert("RGB").resize((720, 450), Image.NEAREST).quantize(96))
        d.append(fr.info.get("duration", 60))
f[0].save("placas1203.gif", save_all=True, append_images=f[1:], duration=d, loop=0, optimize=True)
print("concat", len(f))
