"""Pack city and GFS data from crates/harness_ide/assets/globe for the overview page.
Run: python -I prep3d.py   (needs numpy and pillow). Output: ../overview-models/city-*.json, wind-*.json, ../overview-img/city3d-*.jpg
Hosts serve only json/jpg/png etc., so binaries are gzip + base64 inside JSON; the viewer unpacks them with DecompressionStream."""
import base64, gzip, json, struct, pathlib
import numpy as np
from PIL import Image

SRC = pathlib.Path(__file__).resolve().parents[2] / 'crates/harness_ide/assets/globe'
OUT = pathlib.Path(__file__).resolve().parents[1]
CITIES = {'ny': 2048, 'rio': 1024, 'saopaulo': 1024, 'buenosaires': 1024, 'london': 1024, 'paris': 2048, 'tokyo': 1024, 'sydney': 1024, 'dubai': 1024}

def pack(b):
    return base64.b64encode(gzip.compress(bytes(b), 9, mtime=0)).decode()

for c, size in CITIES.items():
    raw = (SRC / f'{c}.bin').read_bytes()
    x, y, w, h = struct.unpack('<4H', raw[:8])
    dem = np.frombuffer((SRC / f'{c}.dem').read_bytes(), '<i2').reshape(512, 512)
    nx, ny_ = w * 64 + 1, h * 64 + 1
    x0, y0 = 256 - w * 32, 256 - h * 32
    crop = np.maximum(dem[y0:y0 + ny_, x0:x0 + nx], 0).astype('<i2')  # sea level floor, quarter-metre units
    json.dump({'tiles': [x, y, w, h], 'demW': nx, 'demH': ny_, 'dem': pack(crop.tobytes()), 'bld': pack(raw[8:])},
              open(OUT / f'overview-models/city-{c}.json', 'w'), separators=(',', ':'))
    im = Image.open(SRC / f'{c}.jpg').convert('RGB')
    if im.width > size: im = im.resize((size, size * im.height // im.width), Image.LANCZOS)
    im.save(OUT / f'overview-img/city3d-{c}.jpg', quality=82, optimize=True)
    print(c, w, h, crop.shape, im.size)

# GFS 0.25 deg, one lead: TCDC u8, PRMSL i16 (0.1 hPa), UGRD, VGRD i16 (0.1 m/s) at 10 m; planar, north to south from lon 0
d = (SRC / 'gfs.bin').read_bytes(); N = 1440 * 721
tc = np.frombuffer(d, 'u1', N).reshape(721, 1440)[::2, ::2]
p, u, v = [np.frombuffer(d, '<i2', N, N + 2 * N * i).reshape(721, 1440) for i in range(3)]
# 700 hPa, 1 degree, T,U,V i16 in 0.01 units
g7 = np.frombuffer((SRC / '../../../math_physics/assets/gfs700.bin').resolve().read_bytes(), '<i2').reshape(3, 181, 360)
json.dump({'sw': 1440, 'sh': 721, 'u': pack(u.astype('<i2').tobytes()), 'v': pack(v.astype('<i2').tobytes()),
           'pw': 720, 'ph': 361, 'p': pack(p[::2, ::2].astype('<i2').tobytes()), 'c': pack(np.ascontiguousarray(tc).tobytes()),
           'uw': 360, 'uh': 181, 'u7': pack(g7[1].tobytes()), 'v7': pack(g7[2].tobytes())},
          open(OUT / 'overview-models/wind-gfs.json', 'w'), separators=(',', ':'))
print('wind ok')
