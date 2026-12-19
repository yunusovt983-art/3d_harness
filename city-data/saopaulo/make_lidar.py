"""PMSP lidar 2017 ground -> nested core grid for city-saopaulo.js (lidar.json).

Step 1 (scratchpad grid_ground.py): LAZ sheets MDS_color_<sheet>.laz from
s3://laz-m3dc-pmsp (index: WFS geoportal:quadricula_folha_mds), class 2 points binned
into a 2 m grid (sum, count) over 4x4 km of EPSG:31983 -> ground2m.npz.
Step 2 (this file): 4 m bins -> outlier filter -> Delaunay TIN (linear) -> heights at the
vertices of the core mesh (k x finer than the 70 m Terrarium mesh, same Mercator frame).

python -I make_lidar.py ground2m.npz city.json lidar.json   (numpy, scipy, pyproj)
"""
import sys, json, base64
import numpy as np
from scipy.interpolate import LinearNDInterpolator
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree
from pyproj import Transformer

src, city, out = sys.argv[1:4]
G = np.load(src)
N, S, X0, Y0 = int(G['n']), float(G['s']), float(G['x0']), float(G['y0'])
s4 = G['sum'].reshape(N // 2, 2, N // 2, 2).sum((1, 3)); c4 = G['cnt'].reshape(N // 2, 2, N // 2, 2).sum((1, 3))
M, S4 = N // 2, 2 * S
have = c4 > 0
z = np.where(have, s4 / np.maximum(c4, 1), np.nan)
jj, ii = np.nonzero(have)
pts = np.c_[ii + 0.5, jj + 0.5]; val = z[have]
gy, gx = np.mgrid[0:M, 0:M] + 0.5
for _ in range(2):  # outliers: residual against a smoothed TIN surface (sigma 12 m) above 3 m
    full = LinearNDInterpolator(pts, val)(gx, gy)
    full = np.where(np.isnan(full), np.nanmean(val), full)
    res = val - gaussian_filter(full, 3)[jj, ii]
    keep = np.abs(res) < 3
    print('outliers dropped', int((~keep).sum()))
    pts, val, jj, ii = pts[keep], val[keep], jj[keep], ii[keep]
tin = LinearNDInterpolator(pts, val)
tree = cKDTree(pts)

J = json.load(open(city)); T = J['tiles']
DEM_L = T['x'] * 64 + T['w'] * 32 - 256; DEM_T = T['y'] * 64 + T['h'] * 32 - 256
dem = np.frombuffer(base64.b64decode(J['dem']['data']), '<i2').reshape(512, 512) * 0.25
i0 = j0 = 100; nq = 56; k = 12; n = nq * k + 1; blend = 4
ss = np.arange(n) / k
fx = 2 * (i0 + ss); fy = 2 * (j0 + ss)
X = (DEM_L + fx + 0.5) / 64; Y = (DEM_T + fy + 0.5) / 64
lon = X / 16384 * 360 - 180
lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * Y / 16384))))
LON, LAT = np.meshgrid(lon, lat)
ux, uy = Transformer.from_crs(4326, 31983, always_xy=True).transform(LON, LAT)
cx = (ux - X0) / S4; cy = (Y0 + N * S - uy) / S4
h = tin(cx, cy)
miss = np.isnan(h)
if miss.any():
    _, nn = tree.query(np.c_[cx[miss], cy[miss]]); h[miss] = val[nn]
meas = have[np.clip(cy.astype(int), 0, M - 1), np.clip(cx.astype(int), 0, M - 1)]
FX, FY = np.meshgrid(fx, fy)  # Terrarium at the same points (bilinear), for the datum check
I = np.floor(FX).astype(int); Jn = np.floor(FY).astype(int); u = FX - I; v = FY - Jn
terr = (dem[Jn, I] * (1 - u) + dem[Jn, I + 1] * u) * (1 - v) + (dem[Jn + 1, I] * (1 - u) + dem[Jn + 1, I + 1] * u) * v
d = (terr - h)[meas]
off, scale = 600.0, 0.1
q = np.clip(np.round((h - off) / scale), 0, 65535).astype('<u2')
info = {
    'source': 'PMSP / GeoSampa, levantamento LiDAR 2017 (MDS_color_*.laz, s3://laz-m3dc-pmsp), classe 2 (solo)',
    'license': 'CC BY-SA 4.0 (GeoSampa); AWS Open Data / OpenTopography list GPLv3',
    'crs': 'EPSG:31983 -> Web Mercator frame of city.json; heights orthometric as delivered',
    'i0': i0, 'j0': j0, 'nq': nq, 'k': k, 'n': n, 'blend': blend, 'off': off, 'scale': scale,
    'step_m': round(float(np.hypot(ux[0, 1] - ux[0, 0], uy[0, 1] - uy[0, 0])), 2),
    'measured': round(float(meas.mean()), 3), 'points_4m': int(len(val)),
    'h_min': round(float(h.min()), 1), 'h_max': round(float(h.max()), 1),
    'terrarium_minus_lidar_median': round(float(np.median(d)), 2),
    'terrarium_minus_lidar_mad': round(float(np.median(np.abs(d - np.median(d)))), 2),
    'data': base64.b64encode(q.tobytes()).decode(),
}
json.dump(info, open(out, 'w'), separators=(',', ':'))
print({a: b for a, b in info.items() if a != 'data'})
