import importlib.util,json,os
s=importlib.util.spec_from_file_location("r","scripts/world-v2/run-gif.py");rg=importlib.util.module_from_spec(s);s.loader.exec_module(rg)
m=json.load(open(os.path.join(rg.V2,"world.tmj")));b=rg.blocked_tiles(m)
print("    "+"".join(str(x%10) for x in range(44,70)))
for y in range(22,40):print("%3d "%y+"".join("#" if y*m["width"]+x in b else "." for x in range(44,70)))
