"""Rebuild the New York DEM in overview-models/city-ny.json from USGS 3DEP 1 m lidar (bare earth, public domain).
Source: https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage  (no key). Mosaic of NY_CMPG_2013 and NJ_NE6County_B23 (2023-25).
Frame: 4x4 z14 tiles from x=4821, y=6159 in EPSG:3857, requested with a half-pixel margin so pixel centres sit on the 513x513 vertex grid after 2x decimation.
Run in a scratch folder:  python prep-ny-lidar.py  (needs numpy and pillow; downloads about 5 MB; raw tif is not kept in the repo)."""
import base64, gzip, json, pathlib, subprocess, tempfile
import numpy as np
from PIL import Image

ts = 40075016.686 / 16384; o = 20037508.343
x0, x1, y1, y0 = -o + 4821 * ts, -o + 4825 * ts, o - 6159 * ts, o - 6163 * ts
ps = (x1 - x0) / 1024
bb = ','.join(f'{v:.3f}' for v in (x0 - ps / 2, y0 - ps / 2, x1 + ps / 2, y1 + ps / 2))
url = ('https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=' + bb +
       '&bboxSR=3857&imageSR=3857&size=1025,1025&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image')
tif = pathlib.Path(tempfile.mkdtemp()) / 'ny3dep.tif'
subprocess.check_call(['curl', '-sS', '--max-time', '180', '-o', str(tif), url])
a = np.array(Image.open(tif), dtype=np.float32); a = np.where((a < -100) | np.isnan(a), 0, a)
k = np.array([1, 2, 1], np.float32) / 4
def sm(x, ax):
    p = np.pad(x, [(1, 1) if i == ax else (0, 0) for i in range(2)], mode='edge'); n = x.shape[ax]
    return k[0] * np.take(p, range(0, n), ax) + k[1] * np.take(p, range(1, n + 1), ax) + k[2] * np.take(p, range(2, n + 2), ax)
b = np.maximum(sm(sm(a, 0), 1)[::2, ::2], 0)  # sea-level floor; the page masks water itself
path = pathlib.Path(__file__).resolve().parents[1] / 'overview-models/city-ny.json'
j = json.load(open(path)); j['demW'] = j['demH'] = 513
j['dem'] = base64.b64encode(gzip.compress(np.round(b / .25).astype('<i2').tobytes(), 9, mtime=0)).decode()
json.dump(j, open(path, 'w'), separators=(',', ':'))
