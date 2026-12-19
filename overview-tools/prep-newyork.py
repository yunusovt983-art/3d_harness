"""Pack New York water mask and the CC0 Statue of Liberty mesh for docs/city-newyork.html.
Run: python -I prep-newyork.py (numpy, scipy, pillow)."""
import base64, gzip, json, pathlib
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter

SRC = pathlib.Path(__file__).resolve().parents[2] / 'crates/harness_ide/assets/globe'
OUT = pathlib.Path(__file__).resolve().parents[1] / 'city-data/newyork'
OUT.mkdir(parents=True, exist_ok=True)
# OpenFreeMap water polygons rasterised over the 4x4 z14 tile extent (ny_water.py). 4096 px -> 2048.
m = np.array(Image.open(SRC / 'ny-water.png')).astype(np.float32)
m = np.array(Image.fromarray((m * 255).astype(np.uint8)).resize((2048, 2048), Image.BOX)).astype(np.float32) / 255
soft = gaussian_filter(m, 1.2)
d_in = distance_transform_edt(m > .5)  # px from shore, inside water
px = 7420 / 2048  # about 3.6 m per px
g = np.clip(d_in * px / 70, 0, 1)
rgb = np.dstack([soft, g, np.zeros_like(g)])
Image.fromarray((rgb * 255).astype(np.uint8)).save(OUT / 'water.png', optimize=True)
# Statue: triangles above the source plinth only (z >= 31.5), f32 XYZ east/south/up
t = np.fromfile(SRC / 'ny-liberty.bin', '<f4').reshape(-1, 3, 3)
t = t[~(t[:, :, 2] < 31.5).all(1)]
json.dump({'tris': len(t), 'data': base64.b64encode(gzip.compress(t.astype('<f4').tobytes(), 9, mtime=0)).decode()}, open(OUT / 'liberty.json', 'w'), separators=(',', ':'))
print(len(t))

# ---- photographic maps for the statue (public-domain/CC0 photos from ny-study.md) ----
from PIL import ImageFilter
face = Image.open(SRC / 'ny-study-face.jpg').convert('RGB')   # Face_of_Statue_of_Liberty.jpg / CloseUp... robe and crown, real patina
crop = face.crop((330, 700, 1450, 1780)).resize((1024, 1024), Image.LANCZOS)  # smooth robe folds on the left, no sky
a = np.asarray(crop).astype(np.float32) / 255
lum = a @ np.array([.3, .59, .11], np.float32)
blur = np.asarray(Image.fromarray((lum * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(70))).astype(np.float32) / 255
flat = a * (lum.mean() / np.maximum(blur, .05))[..., None]  # remove baked light and shade, keep stains and streaks
mean = flat.reshape(-1, 3).mean(0); flat = np.clip(.5 * mean + (flat - mean) * 1.15 + .5 * mean, 0, 1)
# seamless: cross-blend with the image shifted by half
sh = np.roll(np.roll(flat, 512, 0), 512, 1)
yy, xx = np.mgrid[0:1024, 0:1024]
wx = np.minimum(xx, 1023 - xx) / 512.0; wy = np.minimum(yy, 1023 - yy) / 512.0
w = np.clip(np.minimum(wx, wy) * 2.2, 0, 1)[..., None]
tile = flat * w + sh * (1 - w)
Image.fromarray((np.clip(tile, 0, 1) * 255).astype(np.uint8)).save(OUT / 'patina.jpg', quality=88)
hp = lum - blur; hp = (hp - hp.min()) / (hp.max() - hp.min())
hpt = hp * w[..., 0] + np.roll(np.roll(hp, 512, 0), 512, 1) * (1 - w[..., 0])
Image.fromarray((hpt * 255).astype(np.uint8)).resize((512, 512)).save(OUT / 'patina-bump.png')
print('maps ok')

# GFS total cloud cover (TCDC, %) at 0.25 deg, one lead (cycle 12 UTC 16.12.2026 +3 h), for the cloud shell. Row 0 = 90N, column 0 = lon 0.
tc_full = np.frombuffer((SRC / 'gfs.bin').read_bytes(), 'u1', 1440 * 721).reshape(721, 1440)
Image.fromarray((np.clip(tc_full.astype(np.float32) * 2.55, 0, 255)).astype(np.uint8)).save(OUT / 'cloud.png', optimize=True)
print('cloud ok')
