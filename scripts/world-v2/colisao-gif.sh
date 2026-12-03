set -e
g=scripts/world-v2/walk-gif.mjs
node $g col_a 17,20 wait:900,d:1200,wait:500,s:700,wait:600
node $g col_b 23,22 wait:900,a:1400,wait:500,w:500,wait:600
node $g col_c 24,14 wait:900,s:1200,wait:500,a:600,wait:600
~/.local/bin/uv run --with pillow python -c "
import os
from PIL import Image,ImageSequence
os.chdir(os.path.expanduser('~/vila-gif'))
f,d=[],[]
for n in 'abc':
    g=Image.open('col_%s.gif'%n)
    for fr in ImageSequence.Iterator(g):
        f.append(fr.convert('RGB').resize((720,450),Image.NEAREST).quantize(96)); d.append(fr.info.get('duration',60))
f[0].save('colisao-casas.gif',save_all=True,append_images=f[1:],duration=d,loop=0,optimize=True)
"
cp ~/vila-gif/colisao-casas.gif colisao-casas.gif
git add -f colisao-casas.gif
git -c user.name=vila-gif -c user.email=vila-gif@localhost commit -qm "chore: gif output"
git push -qf origin HEAD:refs/heads/tmp/vila-colisao-gif-out-1203
echo pushed
