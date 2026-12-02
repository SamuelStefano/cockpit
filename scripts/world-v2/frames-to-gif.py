import glob, sys
from PIL import Image
d, out = sys.argv[1], sys.argv[2]
fr = [Image.open(f).convert('RGB').quantize(64) for f in sorted(glob.glob(d + '/f*.png'))]
fr[0].save(out, save_all=True, append_images=fr[1:], duration=100, loop=0, optimize=True)
print(len(fr), 'frames')
