# Terrarium (AWS Open Data, Mapzen/Tilezen) elevation: wide DEMs for the horizon.
# Usage: uv run --with pillow --with numpy python make_terrain.py <tile-cache-dir> terrain.json
import math, io, urllib.request, json, base64, sys, os
from PIL import Image
import numpy as np
TILES = sys.argv[1]; OUT = sys.argv[2]
def tx(lon, z): return (lon + 180) / 360 * 2**z
def ty(lat, z): return (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * 2**z
def tile(z, x, y):
    p = os.path.join(TILES, f"{z}_{x}_{y}.png")
    if not os.path.exists(p):
        urllib.request.urlretrieve(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png", p)
    a = np.asarray(Image.open(p).convert('RGB')).astype(np.float64)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
def grid(bbox, z, nx, ny):
    lon0, lat0, lon1, lat1 = bbox
    x0, x1 = int(tx(lon0, z)), int(tx(lon1, z)); y0, y1 = int(ty(lat1, z)), int(ty(lat0, z))
    mos = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256))
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            mos[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = tile(z, x, y)
    out = np.zeros((ny, nx))
    for j in range(ny):
        lat = lat1 - (lat1 - lat0) * j / (ny - 1)
        py = (ty(lat, z) - y0) * 256 - 0.5
        for i in range(nx):
            lon = lon0 + (lon1 - lon0) * i / (nx - 1)
            px = (tx(lon, z) - x0) * 256 - 0.5
            a, b = int(px), int(py); u, v = px - a, py - b
            out[j, i] = (mos[b, a] * (1 - u) + mos[b, a + 1] * u) * (1 - v) + (mos[b + 1, a] * (1 - u) + mos[b + 1, a + 1] * u) * v
    out = np.maximum(out, 0)
    print(bbox, z, 'min/max', out.min(), out.max())
    return base64.b64encode(np.round(out).astype('<i2').tobytes()).decode()
LOCAL = [-47.0559, -23.8614, -46.2559, -23.2614]
REGION = [-50.6559, -26.5614, -42.6559, -20.5614]
J = {"source": "Terrarium (Mapzen/Tilezen, AWS Open Data: SRTM, GMTED, ETOPO1), metres, i16 LE, rows north to south, equirectangular over bbox",
     "local": {"bbox": LOCAL, "z": 10, "nx": 321, "ny": 241, "data": grid(LOCAL, 10, 321, 241)},
     "region": {"bbox": REGION, "z": 7, "nx": 257, "ny": 193, "data": grid(REGION, 7, 257, 193)}}
open(OUT, 'w').write(json.dumps(J))
