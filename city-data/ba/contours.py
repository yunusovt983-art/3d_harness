"""Relief of Buenos Aires (CABA) from the city's 1 m contour lines, blended into the Terrarium DEM of ba.json.

Source: GCBA, Ministerio de Infraestructura — «Curvas de nivel» (data.buenosaires.gob.ar/dataset/elevacion-terreno),
CC BY 2.5 AR, files dated 2013, accuracy not stated. Shapefile in Gauss-Krüger BsAs (TM, Campo Inchauspe datum).
The raw shapefile is not kept in the project: pass its path.

Run from the project root:
  uv run --with numpy --with scipy --with pyshp --with pyproj python -I docs/city-data/ba/contours.py <curvasdenivel_caba.shp>
It rewrites 'dem' in ba.json (Terrarium blended with contours) and adds 'demSrc' with coverage stats.
prep.py calls blend() too when given --contours <shp>, so a full rebuild keeps the contour relief.

Method (our interpolation, not survey data): contour vertices densified to 4 m, Delaunay TIN (linear) on a 4x finer grid,
block-averaged to the 512x512 DEM grid. Outside the TIN hull (flat lowland with no 1 m crossings) the nearest contour value;
from 1.5 to 2.5 km away from any line the weight goes smoothly to Terrarium (river, province). Water flattening in city-ba.js still applies on top."""
import base64, gzip, json, math, pathlib, sys
import numpy as np

OUT = pathlib.Path(__file__).resolve().parent
GK = ('+proj=tmerc +lat_0=-34.6297166 +lon_0=-58.4627 +k=0.999998 +x_0=100000 +y_0=100000 '
      '+ellps=intl +towgs84=-148,136,90,0,0,0,0 +units=m +no_defs')  # .prj of the dataset + Campo Inchauspe -> WGS84 (EPSG:1127)


def read_lines(shp):
    import shapefile
    r = shapefile.Reader(str(shp))
    ci = [f[0] for f in r.fields[1:]].index('COTA')
    for sr in r.iterShapeRecords():
        z = float(sr.record[ci]); s = sr.shape; parts = list(s.parts) + [len(s.points)]
        for a, b in zip(parts[:-1], parts[1:]):
            if b - a >= 2: yield z, np.asarray(s.points[a:b], float)


def densify(p, step=4.0):
    out = [p[:1]]
    for a, b in zip(p[:-1], p[1:]):
        n = max(1, int(math.ceil(np.hypot(*(b - a)) / step)))
        out.append(a + (b - a) * (np.arange(1, n + 1) / n)[:, None])
    return np.concatenate(out)


def blend(dem_q, tiles, shp, unit=0.25, fine=4):
    """dem_q: 512x512 int16 quarter metres over z14 tiles (cx-4 .. cx+4). Returns (new dem, stats)."""
    from pyproj import Transformer
    from scipy.interpolate import LinearNDInterpolator
    from scipy.spatial import cKDTree
    tx, ty, tw, th = tiles; N = dem_q.shape[0]; cx, cy = tx + tw / 2, ty + th / 2
    xs, zs = [], []
    for z, p in read_lines(shp):
        d = densify(p); xs.append(d); zs.append(np.full(len(d), z))
    P = np.concatenate(xs); Z = np.concatenate(zs)
    lon, lat = Transformer.from_crs(GK, 'EPSG:4326', always_xy=True).transform(P[:, 0], P[:, 1])
    # web-mercator tile coords z14 -> fractional DEM sample index
    X = (np.asarray(lon) + 180) / 360 * 2 ** 14
    Y = (1 - np.log(np.tan(np.radians(lat)) + 1 / np.cos(np.radians(lat))) / np.pi) / 2 * 2 ** 14
    ia, ib = (X - cx + 4) * 64, (Y - cy + 4) * 64
    keep = (ia > -20) & (ib > -20) & (ia < N + 20) & (ib < N + 20)
    ia, ib, Z = ia[keep], ib[keep], Z[keep]
    M = N * fine
    g = (np.arange(M) + .5) / fine - .5  # fine cell centres in sample units
    GA, GB = np.meshgrid(g, g)
    tin = LinearNDInterpolator(np.c_[ia, ib], Z)(GA, GB)
    tree = cKDTree(np.c_[ia, ib])
    hull = ~np.isnan(tin)
    if (~hull).any(): tin[~hull] = Z[tree.query(np.c_[GA[~hull], GB[~hull]])[1]]  # outside the TIN: value of the nearest contour
    cz = lambda a: a.reshape(N, fine, N, fine).mean((1, 3))
    h = cz(tin)
    cc = np.arange(N, dtype=float); CA, CB = np.meshgrid(cc, cc)
    step = 40075016.7 * math.cos(math.radians(-34.6)) / 2 ** 14 / 64  # metres per DEM sample (~31 m)
    dm = tree.query(np.c_[CA.ravel(), CB.ravel()])[0].reshape(N, N) * step
    # Lowland east of the barranca (Puerto Madero, Retiro, La Boca) lies between the 2-4 m lines and has no crossings:
    # the nearest contour is the honest estimate there, so full weight up to 1.5 km from a line, then fade to Terrarium by 2.5 km.
    w = np.clip((2500 - dm) / 1000, 0, 1); w = w * w * (3 - 2 * w)
    ter = dem_q.astype(float) * unit
    land = (w > .99) & (ter > .5)
    diff = h[land] - ter[land]
    out = np.round((w * h + (1 - w) * ter) / unit).astype('<i2')
    stats = {'source': 'GCBA Curvas de nivel 1 m (2013, CC BY 2.5 AR)', 'vertices': int(len(Z)), 'cover': round(float((w > .99).mean()), 3),
             'blend': round(float(((w > 0) & (w < .99)).mean()), 3), 'cotaRange': [float(Z.min()), float(Z.max())],
             'vsTerrarium': {'median': round(float(np.median(diff)), 2), 'p10': round(float(np.percentile(diff, 10)), 2),
                             'p90': round(float(np.percentile(diff, 90)), 2), 'mad': round(float(np.median(np.abs(diff - np.median(diff)))), 2)}}
    return out, stats, h, w


def pack(b):
    return base64.b64encode(gzip.compress(bytes(b), 9, mtime=0)).decode()


if __name__ == '__main__':
    shp = pathlib.Path(sys.argv[1])
    ROOT = pathlib.Path(__file__).resolve().parents[3]
    ter = np.frombuffer((ROOT / 'crates/harness_ide/assets/globe/buenosaires.dem').read_bytes(), '<i2').reshape(512, 512)
    ter = np.maximum(ter, 0).astype('<i2')
    meta = json.loads((OUT / 'ba.json').read_text())
    dem, stats, h, w = blend(ter, meta['tiles'], shp, meta['demUnit'])
    meta['dem'] = pack(dem.tobytes()); meta['demSrc'] = stats
    (OUT / 'ba.json').write_text(json.dumps(meta, separators=(',', ':')))
    if len(sys.argv) > 2: np.savez_compressed(sys.argv[2], ter=ter, h=h, w=w, dem=dem)
    print(json.dumps(stats, ensure_ascii=False))
