"""Pack Buenos Aires data from crates/harness_ide/assets/globe for docs/city-ba.html.
Run from the project root: uv run --with numpy --with pillow --with scipy python -I docs/city-data/ba/prep.py
(add --with pyshp --with pyproj and --contours <curvasdenivel_caba.shp> for the GCBA contour relief)
Artifact hosts serve json/jpg/png only, so binaries go gzip + base64 into ba.json; the page unpacks them with DecompressionStream.
Masks (water, parks) are derived here from colours of the source images; they are classifications, not survey data."""
import base64, gzip, json, struct, pathlib, shutil
import numpy as np
from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parents[3]
SRC = ROOT / 'crates/harness_ide/assets/globe'
OUT = pathlib.Path(__file__).resolve().parent
OBELISCO = (-34.60374, -58.38156)  # places.rs OBELISCO
FARO = (-34.612306, -58.359444)  # Torres El Faro, sources.html of the Penthouse study


def pack(b):
    return base64.b64encode(gzip.compress(bytes(b), 9, mtime=0)).decode()


def flood(mask, seeds):
    """Connected part of a boolean mask reachable from seeds (x, y)."""
    from scipy import ndimage
    lab, _ = ndimage.label(mask)
    keep = {lab[y, x] for x, y in seeds} - {0}
    return np.isin(lab, list(keep))


def close(mask, r):
    """Morphological closing with a square of radius r (fills speckles of boats, waves)."""
    im = Image.fromarray(mask.astype('u1') * 255)
    from PIL import ImageFilter
    im = im.filter(ImageFilter.MaxFilter(2 * r + 1)).filter(ImageFilter.MinFilter(2 * r + 1))
    return np.array(im) > 127


raw = (SRC / 'buenosaires.bin').read_bytes()
tx, ty, tw, th = struct.unpack('<4H', raw[:8])
dem = np.frombuffer((SRC / 'buenosaires.dem').read_bytes(), '<i2').reshape(512, 512)
dem = np.maximum(dem, 0).astype('<i2')  # sea level floor, quarter metres
# --contours <curvasdenivel_caba.shp>: bare-earth relief of CABA from the GCBA 1 m contours (see contours.py);
# without it the page gets plain Terrarium, which over the centre includes rooftops (up to +25 m).
import sys
dem_src = None
if '--contours' in sys.argv:
    sys.path.insert(0, str(OUT)); import contours
    dem, dem_src, _, _ = contours.blend(dem, (tx, ty, tw, th), sys.argv[sys.argv.index('--contours') + 1])

# --- city plan (OpenFreeMap render, 1024 px over the .bin rectangle)
plan = Image.open(SRC / 'buenosaires.jpg').convert('RGB')
pa = np.asarray(plan).astype(int)
cols, counts = np.unique((pa // 8).reshape(-1, 3), axis=0, return_counts=True)
top = [(tuple(int(v) * 8 + 4 for v in c), int(n)) for c, n in sorted(zip(cols, counts), key=lambda t: -t[1])[:12]]
water_c = np.array([38, 74, 104])  # dark blue of the plan
wplan = close(np.abs(pa - water_c).sum(2) < 60, 2)

# --- Sentinel-2 local mosaic, lon +-0.4, lat +-0.3 around the destination centre
loc = Image.open(SRC / 'buenosaires-local.jpg').convert('RGB')
la = np.asarray(loc).astype(int)
river = np.median(la[200:600, 900:1400].reshape(-1, 3), 0)
from scipy import ndimage
g = la.mean(2)
std = np.sqrt(np.maximum(ndimage.uniform_filter(g * g, 7) - ndimage.uniform_filter(g, 7) ** 2, 0))
sim = (np.abs(la - river).sum(2) < 55) & (std < 6)
wloc = close(flood(sim, [(1200, 300), (1400, 500), (900, 150)]), 3)

# --- Blue Marble region, lon +-4, lat +-3
reg = Image.open(SRC / 'buenosaires-region.jpg').convert('RGB')
ra = np.asarray(reg).astype(int)
estuary = np.median(ra[360:420, 520:640].reshape(-1, 3), 0)
ocean = np.median(ra[600:700, 850:1000].reshape(-1, 3), 0)
wr = flood(np.abs(ra - estuary).sum(2) < 80, [(600, 390), (540, 360), (700, 440)])
wo = flood((np.abs(ra - ocean).sum(2) < 60) | (ra.sum(2) < 90), [(950, 650), (1000, 740)])
wreg = close(wr | wo, 2)

for name, m in (('water-plan', wplan), ('water-local', wloc), ('water-region', wreg)):
    Image.fromarray(m.astype('u1') * 255).save(OUT / f'{name}.png', optimize=True)

plan.save(OUT / 'plan.jpg', quality=90)
loc.save(OUT / 'local.jpg', quality=86, optimize=True)
reg.save(OUT / 'region.jpg', quality=88, optimize=True)
earth = Image.open(ROOT / 'crates/harness_ide/assets/solar/2.jpg').convert('RGB')
earth.save(OUT / 'earth.jpg', quality=85, optimize=True)

# --- park points for trees: green plan pixels, jittered grid ~9 m
green = (pa[:, :, 1] > pa[:, :, 0] + 18) & (pa[:, :, 1] > pa[:, :, 2] + 18)
rng = np.random.default_rng(7)
ys, xs = np.nonzero(green[::2, ::2])
pick = rng.random(len(xs)) < 0.55
trees = np.stack([xs[pick] * 2 + rng.random(pick.sum()) * 2, ys[pick] * 2 + rng.random(pick.sum()) * 2], 1) / 1024  # fractions of the .bin rectangle
trees = (trees * 65535).astype('<u2')

meta = {
    'tiles': [tx, ty, tw, th], 'demN': 512, 'demUnit': 0.25,
    'dem': pack(dem.tobytes()), **({'demSrc': dem_src} if dem_src else {}), 'bld': pack(raw[8:]),
    'rim': pack((SRC / 'buenosaires.rim').read_bytes()), 'roads': pack((SRC / 'buenosaires.roads').read_bytes()),
    'trees': pack(trees.tobytes()),
    'local': {'lon': [-58.38156 - .4, -58.38156 + .4], 'lat': [-34.60374 - .3, -34.60374 + .3]},
    'region': {'lon': [-58.38156 - 4, -58.38156 + 4], 'lat': [-34.60374 - 3, -34.60374 + 3]},
    'obelisco': OBELISCO, 'faro': FARO,
    'stats': {'waterPlan': float(wplan.mean()), 'waterLocal': float(wloc.mean()), 'waterRegion': float(wreg.mean()),
              'localEmpty': float((la.sum(2) == 0).mean()), 'trees': int(len(trees)), 'riverRGB': [int(v) for v in river]},
}
json.dump(meta, open(OUT / 'ba.json', 'w'), separators=(',', ':'))
print('tiles', tx, ty, tw, th, 'trees', len(trees))
print('plan colours', top)
print({k: round(v, 4) if isinstance(v, float) else v for k, v in meta['stats'].items()})
