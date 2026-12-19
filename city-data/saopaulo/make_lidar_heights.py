"""Building heights for docs/city-saopaulo.html from the São Paulo city LiDAR (GeoSampa, May–July 2017).

Run from the repository root:
  uv run --with 'laspy[lazrs]' --with numpy --with pillow \
      python -I docs/city-data/saopaulo/make_lidar_heights.py CACHE_DIR [--delete]

Source: Prefeitura Municipal de São Paulo, LiDAR 2017 point clouds, public bucket
  s3://laz-m3dc-pmsp (sa-east-1), tiles MDS_color_<sheet>.laz, LAS 1.2 format 3, EPSG:31983.
  Registry: https://registry.opendata.aws/pmsp-lidar/ . The registry lists GPL-3.0; GeoSampa terms not confirmed.

Classification differs from tile to tile: some carry ASPRS ground (2) and building (6) classes,
others put every point into the non-standard class 19. Ground therefore comes from class 2 where it
exists and from the lowest returns otherwise. Noise classes 7 and 18 are dropped.

Method, per OSM footprint from city.json (same order as the buildings block):
  1. All points go into a 1 m grid in UTM 23S: highest point (zmax) and lowest point (zmin) per cell.
  2. Each cell belongs to the smallest footprint that covers it, so a tower drawn inside a block or
     podium outline owns its own cells and the outline keeps the rest.
     Roof = median of zmax over the footprint's own cells, shrunk by 1 m (walls and eaves excluded).
  3. Ground = cells 2–12 m outside the footprint that lie in no footprint (streets, yards):
     median of class-2 cells if there are at least 8 of them, otherwise the 20th percentile of the
     lowest return per cell (lowest returns pass through tree crowns).
  4. Height = roof − ground, metres. Written as u16 decimetres; 65535 = no value: a part with
     min_height > 0, under 30 m² of own cells (small parts, or an outline almost wholly covered by
     smaller footprints inside it), fewer than 8 ground cells, or roof − ground < 2 m (no building
     in 2017, likely built later). The scene keeps OSM there.

Output: docs/city-data/saopaulo/lidar-heights.json
"""
import base64
import concurrent.futures as cf
import json
import math
import re
import struct
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import laspy
import numpy as np
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent
BUCKET = "https://laz-m3dc-pmsp.s3.sa-east-1.amazonaws.com/"
CELL = 1.0
NONE = 65535


# ---------- pure geometry ----------

def utm23s(lon, lat):
    """SIRGAS 2000 / UTM zone 23S (EPSG:31983), GRS80 ellipsoid, metres."""
    a, f, k0 = 6378137.0, 1 / 298.257222101, 0.9996
    e2 = f * (2 - f)
    ep2 = e2 / (1 - e2)
    phi, lam = np.radians(lat), np.radians(lon)
    N = a / np.sqrt(1 - e2 * np.sin(phi) ** 2)
    T, C = np.tan(phi) ** 2, ep2 * np.cos(phi) ** 2
    A = np.cos(phi) * (lam - math.radians(-45.0))
    e4, e6 = e2 * e2, e2 ** 3
    M = a * ((1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * phi
             - (3 * e2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * np.sin(2 * phi)
             + (15 * e4 / 256 + 45 * e6 / 1024) * np.sin(4 * phi) - (35 * e6 / 3072) * np.sin(6 * phi))
    x = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000
    y = k0 * (M + N * np.tan(phi) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24
                                     + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720)) + 1e7
    return x, y


def tile_lonlat(tiles, u, v):
    """u, v in 1/4096 of a z14 tile from the NW corner of the tile block."""
    n = 2.0 ** tiles["z"]
    x, y = tiles["x"] + u / 4096, tiles["y"] + v / 4096
    return x / n * 360 - 180, np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * y / n))))


def footprints(city):
    """Decode the buildings block: [(lo, hi, [ring as (N,2) UTM array, ...]), ...] in file order."""
    d, T = base64.b64decode(city["buildings"]["data"]), city["tiles"]
    out, o = [], 0
    while o < len(d):
        lo, hi, nr = struct.unpack_from("<3H", d, o)
        o += 6
        rings = []
        for _ in range(nr):
            (n,) = struct.unpack_from("<H", d, o)
            uv = np.frombuffer(d, "<u2", n * 2, o + 2).reshape(n, 2).astype(float)
            o += 2 + n * 4
            rings.append(np.column_stack(utm23s(*tile_lonlat(T, uv[:, 0], uv[:, 1]))))
        out.append((lo, hi, rings))
    return out


def scene_box(city, margin=60.0):
    T = city["tiles"]
    lon, lat = tile_lonlat(T, np.array([0, 4096 * T["w"]]), np.array([4096 * T["h"], 0]))
    xs, ys = utm23s(np.array([lon[0], lon[1], lon[0], lon[1]]), np.array([lat[0], lat[0], lat[1], lat[1]]))
    return xs.min() - margin, ys.min() - margin, xs.max() + margin, ys.max() + margin


def mask(rings, x0, y0, w, h, grow=0):
    """Raster mask of a footprint (outer ring minus holes) on the CELL grid, offset grow cells (±)."""
    img = Image.new("1", (w, h), 0)
    dr = ImageDraw.Draw(img)
    for k, r in enumerate(rings):
        pts = [((x - x0) / CELL, (y0 - y) / CELL) for x, y in r]
        dr.polygon(pts, fill=0 if k else 1)
    m = np.array(img, bool)
    for _ in range(abs(grow)):
        p = np.pad(m, 1, constant_values=False)
        nb = [p[1:-1, :-2], p[1:-1, 2:], p[:-2, 1:-1], p[2:, 1:-1]]
        m = (m | nb[0] | nb[1] | nb[2] | nb[3]) if grow > 0 else (m & nb[0] & nb[1] & nb[2] & nb[3])
    return m


def heights(fps, zmax, zmin, zgnd, occupied, owner, box):
    """Pure: per footprint (median roof cell − ground around it) in decimetres, or NONE; and ground source."""
    X0, Y1 = box[0], box[3]
    H, W = zmax.shape
    out = np.full(len(fps), NONE, np.uint16)
    src = np.zeros(len(fps), np.uint8)  # 1 class-2 ground, 2 lowest returns, 3 under 30 m² own cells, 4 below 2 m
    for i, (lo, hi, rings) in enumerate(fps):
        if lo > 0:
            continue
        r = rings[0]
        pad = 14
        i0 = max(int((r[:, 0].min() - X0) / CELL) - pad, 0)
        i1 = min(int((r[:, 0].max() - X0) / CELL) + pad + 1, W)
        j0 = max(int((Y1 - r[:, 1].max()) / CELL) - pad, 0)
        j1 = min(int((Y1 - r[:, 1].min()) / CELL) + pad + 1, H)
        if i1 <= i0 or j1 <= j0:
            continue
        ox, oy = X0 + i0 * CELL, Y1 - j0 * CELL
        w, h = i1 - i0, j1 - j0
        inner = mask(rings, ox, oy, w, h, -1)
        ring = mask(rings, ox, oy, w, h, 12) & ~mask(rings, ox, oy, w, h, 2) & ~occupied[j0:j1, i0:i1]
        mine = owner[j0:j1, i0:i1] == i
        full = mask(rings, ox, oy, w, h, 0) & mine
        if full.sum() < 30:  # under 30 m² of own roof: spires, kiosks, slivers between parts
            src[i] = 3
            continue
        inner = inner & mine
        if inner.sum() < 4:
            inner = full
        roof = zmax[j0:j1, i0:i1][inner]
        ground = zmin[j0:j1, i0:i1][ring]
        g2 = zgnd[j0:j1, i0:i1][ring]
        roof, ground, g2 = roof[np.isfinite(roof)], ground[np.isfinite(ground)], g2[np.isfinite(g2)]
        if roof.size < 4:
            continue
        if g2.size >= 8:
            g, src[i] = float(np.median(g2)), 1
        elif ground.size >= 8:
            g, src[i] = float(np.percentile(ground, 20)), 2
        else:
            continue
        dz = float(np.median(roof)) - g
        if dz < 2.0:
            src[i] = 4
            continue
        out[i] = int(round(min(dz, 6553.0) * 10))
    return out, src


# ---------- shell: network and files ----------

def get(url, rng=None):
    req = urllib.request.Request(url, headers={"Range": rng} if rng else {})
    for attempt in range(6):
        try:
            return urllib.request.urlopen(req, timeout=120).read()
        except Exception:
            if attempt == 5:
                raise


def tile_index(cache):
    """Bucket listing and LAS header bounds of every tile, cached as tiles.txt."""
    path = cache / "tiles.txt"
    if path.exists():
        return [(k, *map(float, b.split(","))) for k, b in (l.split() for l in path.read_text().split("\n") if l)]
    keys, token = [], None
    while True:
        q = "?list-type=2&max-keys=1000" + (f"&continuation-token={urllib.parse.quote(token)}" if token else "")
        s = get(BUCKET + q).decode()
        keys += re.findall(r"<Key>(.*?)</Key>", s)
        m = re.search(r"<NextContinuationToken>(.*?)</NextContinuationToken>", s)
        if not m:
            break
        token = m.group(1)

    def bounds(k):
        b = get(BUCKET + k, "bytes=0-226")
        maxx, minx, maxy, miny = struct.unpack_from("<4d", b, 179)
        return k, minx, miny, maxx, maxy

    with cf.ThreadPoolExecutor(12) as ex:
        rows = list(ex.map(bounds, keys))
    path.write_text("\n".join(f"{k} {a},{b},{c},{d}" for k, a, b, c, d in rows))
    return rows


def fetch(cache, key):
    p = cache / key
    if not p.exists():
        tmp = p.with_suffix(".part")
        tmp.write_bytes(get(BUCKET + key))
        tmp.rename(p)
    return p


def grids(files, box, delete=False):
    W = int(math.ceil((box[2] - box[0]) / CELL))
    H = int(math.ceil((box[3] - box[1]) / CELL))
    zmax = np.full(H * W, -np.inf, np.float32)
    zmin = np.full(H * W, np.inf, np.float32)
    zgnd = np.full(H * W, np.inf, np.float32)
    total, classes = 0, {}
    for f in files:
        las = laspy.read(f)
        x, y, z = np.asarray(las.x), np.asarray(las.y), np.asarray(las.z, np.float32)
        c = np.asarray(las.classification)
        i = ((x - box[0]) / CELL).astype(np.int64)
        j = ((box[3] - y) / CELL).astype(np.int64)
        ok = (i >= 0) & (i < W) & (j >= 0) & (j < H) & (c != 7) & (c != 18)
        k = j[ok] * W + i[ok]
        np.maximum.at(zmax, k, z[ok])
        np.minimum.at(zmin, k, z[ok])
        g = ok & (c == 2)
        np.minimum.at(zgnd, j[g] * W + i[g], z[g])
        u, n = np.unique(c[ok], return_counts=True)
        for a, b in zip(u.tolist(), n.tolist()):
            classes[a] = classes.get(a, 0) + b
        total += int(ok.sum())
        print(f.name, int(ok.sum()), "points in box", flush=True)
        if delete:
            f.unlink()
    for a in (zmax, zmin, zgnd):
        a[~np.isfinite(a)] = np.nan
    return zmax.reshape(H, W), zmin.reshape(H, W), zgnd.reshape(H, W), total, classes


def main():
    cache = Path(sys.argv[1]).resolve()
    delete = "--delete" in sys.argv  # free disk: remove each tile after it is read
    cache.mkdir(parents=True, exist_ok=True)
    city = json.loads((OUT / "city.json").read_text())
    box = scene_box(city)
    sel = sorted(k for k, a, b, c, d in tile_index(cache) if c > box[0] and a < box[2] and d > box[1] and b < box[3])
    npz = cache / "grids.npz"  # 1 m grids, so the footprint step reruns without the tiles
    if npz.exists():
        g = np.load(npz, allow_pickle=False)
        zmax, zmin, zgnd, total = g["zmax"], g["zmin"], g["zgnd"], int(g["total"])
        classes = dict(zip(g["ck"].tolist(), g["cv"].tolist()))
    else:
        with cf.ThreadPoolExecutor(4) as ex:
            files = ex.map(lambda k: fetch(cache, k), sel)  # lazy: tiles are read as they arrive
            zmax, zmin, zgnd, total, classes = grids(files, box, delete)
        np.savez_compressed(npz, zmax=zmax, zmin=zmin, zgnd=zgnd, total=total,
                            ck=np.array(list(classes)), cv=np.array(list(classes.values())))
    fps = footprints(city)
    H, W = zmax.shape
    owner = np.full((H, W), -1, np.int32)  # index of the smallest footprint covering each cell
    area = np.array([0.5 * abs(np.dot(r[:, 0], np.roll(r[:, 1], 1)) - np.dot(r[:, 1], np.roll(r[:, 0], 1)))
                     for r in (rs[0] for _, _, rs in fps)])
    for n in np.argsort(-area):  # largest first, smaller footprints overwrite
        r = fps[n][2][0]
        i0, j0 = max(int((r[:, 0].min() - box[0]) / CELL) - 1, 0), max(int((box[3] - r[:, 1].max()) / CELL) - 1, 0)
        i1, j1 = min(int((r[:, 0].max() - box[0]) / CELL) + 2, W), min(int((box[3] - r[:, 1].min()) / CELL) + 2, H)
        if i1 <= i0 or j1 <= j0:
            continue
        img = Image.new("1", (i1 - i0, j1 - j0), 0)
        ImageDraw.Draw(img).polygon([((x - box[0]) / CELL - i0, (box[3] - y) / CELL - j0) for x, y in r], fill=1)
        owner[j0:j1, i0:i1][np.array(img, bool)] = n
    occupied = owner >= 0
    dm, src = heights(fps, zmax, zmin, zgnd, occupied, owner, box)
    have = dm != NONE
    osm = np.array([hi for lo, hi, _ in fps], float)
    lid = dm[have] / 10.0
    diff = lid - osm[have]
    stats = {
        "buildings": len(fps), "with_lidar": int(have.sum()), "points": total, "tiles": len(sel),
        "median_lidar_m": round(float(np.median(lid)), 1), "median_osm_m": round(float(np.median(osm[have])), 1),
        "median_diff_m": round(float(np.median(diff)), 1), "mad_diff_m": round(float(np.median(np.abs(diff))), 1),
        "under_30m2": int((src == 3).sum()), "below_2m": int((src == 4).sum()),
        "below_2m_osm_above_6m": int(((src == 4) & (osm > 6)).sum()),
        "share_abs_diff_below_3m": round(float((np.abs(diff) < 3).mean()), 3),
        "p90_abs_diff_m": round(float(np.percentile(np.abs(diff), 90)), 1),
        "ground_class2": int((src == 1).sum()), "ground_lowest": int((src == 2).sum()),
        "classes": {str(k): v for k, v in sorted(classes.items())},
    }
    doc = {
        "about": "Building heights from São Paulo city LiDAR 2017 (GeoSampa / PMSP), roof median minus ground "
                 "around the footprint. See make_lidar_heights.py.",
        "survey": "2017-05/2017-07", "crs": "EPSG:31983", "cell_m": CELL,
        "format": "u16 LE per building in city.json order, decimetres; 65535 = no value",
        "tiles": sel, "stats": stats,
        "ground_source": "u8 per building: 1 class-2 ground, 2 lowest returns; no value: 0 too few cells "
                         "or min_height > 0, 3 under 30 m² of own cells, 4 roof − ground < 2 m",
        "ground": base64.b64encode(src.tobytes()).decode(),
        "data": base64.b64encode(dm.astype("<u2").tobytes()).decode(),
    }
    (OUT / "lidar-heights.json").write_text(json.dumps(doc, separators=(",", ":")))
    print(json.dumps(stats, ensure_ascii=False))


if __name__ == "__main__":
    main()
