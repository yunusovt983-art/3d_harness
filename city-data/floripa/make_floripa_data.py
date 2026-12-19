"""Prepare data for docs/city-floripa.html (Florianópolis, Santa Catarina island).

Run from the repository root:
  uv run --with numpy --with pillow --with rasterio --with scipy \
      python -I docs/city-data/floripa/make_floripa_data.py CACHE_DIR

Inputs (all data, nothing invented here):
  crates/harness_ide/assets/globe/floripa.{dem,bin,rim,roads,jpg} and -region.jpg, -local.jpg
  crates/harness_ide/assets/solar/2.jpg  (Earth, Solar System Scope, CC BY 4.0)
  Mapzen/AWS Terrarium tiles (z12 for the island, z8 for the region)
  Copernicus Sentinel-2 L2A TCI 22JGQ 2026-08-21 (URL from floripa-local.txt), 10 m

Outputs in docs/city-data/floripa/:
  earth.jpg region.jpg local.jpg plan.jpg s2.jpg water-local.png water-s2.png terrain.json geo.json
"""
import base64, io, json, math, os, shutil, sys, urllib.request
import numpy as np
from PIL import Image

ROOT = os.getcwd()
GLOBE = os.path.join(ROOT, "crates/harness_ide/assets/globe")
OUT = os.path.join(ROOT, "docs/city-data/floripa")
CACHE = sys.argv[1]
os.makedirs(CACHE, exist_ok=True)

LON, LAT = -48.56511, -27.59381  # city.rs
LOCAL = (LON - 0.4, LON + 0.4, LAT + 0.3, LAT - 0.3)  # west, east, north, south (city.rs: 0.8 x 0.6 deg)
REGION = (LON - 4, LON + 4, LAT + 3, LAT - 3)  # 8 x 6 deg
S2 = (-48.665, -48.405, -27.505, -27.715)  # 10 m Sentinel crop: bridge, centre, Lagoa da Conceição, Joaquina


def merc(lon, lat, z):
    n = 2 ** z
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n


def unmerc_lat(y, z):
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 2 ** z))))


def b64(a):
    return base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()


def tile(z, x, y):
    path = os.path.join(CACHE, f"t{z}_{x}_{y}.png")
    if not os.path.exists(path):
        url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
        with urllib.request.urlopen(url, timeout=60) as r, open(path, "wb") as f:
            f.write(r.read())
    a = np.asarray(Image.open(path).convert("RGB")).astype(np.float64)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768


def terrarium_grid(box, z, w, h):
    west, east, north, south = box
    x0, y0 = merc(west, north, z)
    x1, y1 = merc(east, south, z)
    tx0, ty0, tx1, ty1 = int(x0), int(y0), int(x1), int(y1)
    mosaic = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256))
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            mosaic[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = tile(z, tx, ty)
    lons = west + (np.arange(w) + 0.5) / w * (east - west)
    lats = north + (np.arange(h) + 0.5) / h * (south - north)
    px = ((lons + 180) / 360 * 2 ** z - tx0) * 256 - 0.5
    py = np.array([(merc(0, la, z)[1] - ty0) * 256 - 0.5 for la in lats])
    X, Y = np.meshgrid(px, py)
    i, j = np.floor(X).astype(int), np.floor(Y).astype(int)
    fx, fy = X - i, Y - j
    i = np.clip(i, 0, mosaic.shape[1] - 2)
    j = np.clip(j, 0, mosaic.shape[0] - 2)
    m = mosaic
    return (m[j, i] * (1 - fx) * (1 - fy) + m[j, i + 1] * fx * (1 - fy)
            + m[j + 1, i] * (1 - fx) * fy + m[j + 1, i + 1] * fx * fy)


def sample(img, box, lons, lats):
    """Bilinear sample of an equirectangular float image over box."""
    west, east, north, south = box
    h, w = img.shape[:2]
    X = (lons - west) / (east - west) * w - 0.5
    Y = (lats - north) / (south - north) * h - 0.5
    i = np.clip(np.floor(X).astype(int), 0, w - 2)
    j = np.clip(np.floor(Y).astype(int), 0, h - 2)
    fx, fy = np.clip(X - i, 0, 1), np.clip(Y - j, 0, 1)
    if img.ndim == 3:
        fx, fy = fx[..., None], fy[..., None]
    return (img[j, i] * (1 - fx) * (1 - fy) + img[j, i + 1] * fx * (1 - fy)
            + img[j + 1, i] * (1 - fx) * fy + img[j + 1, i + 1] * fx * fy)


def water_mask(rgb, elev, lons, lats):
    """Water from colour and Terrarium height; the result is a classification, not a survey."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    bright = (r + g + b) / 3
    bluish = (b - r > 6) & (g - r > 4) & (bright < 150)
    deep = (bright < 45) & (b >= g * 0.85) & (b > r)
    # Lagoa da Conceição: dark water; the box is a manual hint that keeps dark mangroves out.
    box = (lons > -48.49) & (lons < -48.42) & (lats < -27.52) & (lats > -27.64)
    lagoon = box & (bright < 28) & (elev < 7.0) & (g < 34)
    return ((elev < -1.5) | ((elev < 3.0) & (bluish | deep)) | lagoon).astype(np.float64)


def shore_png(mask, metres_per_px, path, exposure):
    from scipy import ndimage
    mask = ndimage.binary_opening(mask > 0.5, iterations=1)
    mask = ndimage.binary_closing(mask, iterations=1)
    # keep only sizeable water bodies (drop dark-roof noise)
    lab, n = ndimage.label(mask)
    sizes = ndimage.sum(mask, lab, range(1, n + 1))
    keep = np.zeros(n + 1, bool)
    keep[1:] = sizes > 400
    mask = keep[lab]
    inside = ndimage.distance_transform_edt(mask) * metres_per_px
    outside = ndimage.distance_transform_edt(~mask) * metres_per_px
    # R: water (soft edge), G: distance from shore into water (0..255 m),
    # B: exposure to Atlantic swell (artistic surf strength, 0..255), smoothed.
    soft = ndimage.gaussian_filter(mask.astype(np.float64), 0.7)
    expo = ndimage.gaussian_filter(exposure(mask).astype(np.float64), 6)
    rgb = np.stack([soft * 255, np.clip(inside, 0, 255), np.clip(expo, 0, 255)], -1)
    Image.fromarray(rgb.round().astype(np.uint8)).save(path, optimize=True)
    return mask


def main():
    os.makedirs(OUT, exist_ok=True)
    shutil.copy(os.path.join(ROOT, "crates/harness_ide/assets/solar/2.jpg"), os.path.join(OUT, "earth.jpg"))
    shutil.copy(os.path.join(GLOBE, "floripa-region.jpg"), os.path.join(OUT, "region.jpg"))
    shutil.copy(os.path.join(GLOBE, "floripa-local.jpg"), os.path.join(OUT, "local.jpg"))
    shutil.copy(os.path.join(GLOBE, "floripa.jpg"), os.path.join(OUT, "plan.jpg"))

    # Heights.
    lw, lh = 640, 480
    # Terrarium holds a few void/bathymetry spikes (down to -11 km) inside the bay and lagoon.
    local = np.clip(terrarium_grid(LOCAL, 12, lw, lh), -60, None)
    region = terrarium_grid(REGION, 8, 256, 192)

    # Sentinel-2 10 m crop, reprojected to an equirectangular grid.
    s2w, s2h = 2048, 1856
    s2path = os.path.join(CACHE, "s2.npy")
    if not os.path.exists(s2path):
        import rasterio
        from rasterio.vrt import WarpedVRT
        from rasterio.transform import from_bounds
        from rasterio.enums import Resampling
        url = open(os.path.join(GLOBE, "floripa-local.txt")).read().split()[0]
        dst = from_bounds(S2[0], S2[3], S2[1], S2[2], s2w, s2h)
        with rasterio.open("/vsicurl/" + url) as src, WarpedVRT(src, crs="EPSG:4326", transform=dst, width=s2w, height=s2h, resampling=Resampling.bilinear) as vrt:
            arr = vrt.read([1, 2, 3])
        np.save(s2path, arr.transpose(1, 2, 0))
    s2 = np.load(s2path)
    Image.fromarray(s2.astype(np.uint8)).save(os.path.join(OUT, "s2.jpg"), quality=86)

    # Water masks.
    loc_rgb = np.asarray(Image.open(os.path.join(GLOBE, "floripa-local.jpg")).convert("RGB")).astype(np.float64)
    H, W = loc_rgb.shape[:2]
    lons = LOCAL[0] + (np.arange(W) + 0.5) / W * 0.8
    lats = LOCAL[2] - (np.arange(H) + 0.5) / H * 0.6
    LO, LA = np.meshgrid(lons, lats)
    elev_l = sample(local, LOCAL, LO, LA)
    m_local = water_mask(loc_rgb, elev_l, LO, LA)
    def expo_local(m):
        # Open Atlantic east of the island and at the northern beaches; sheltered bays and lagoon.
        open_sea = (LO > -48.47) | (LA > -27.45) | (LA < -27.80)
        lagoon = (LO > -48.49) & (LO < -48.435) & (LA < -27.52) & (LA > -27.64)
        return np.where(open_sea & ~lagoon, 255, 45) * m
    m_local = shore_png(m_local, 0.8 / W * 111320 * math.cos(math.radians(LAT)), os.path.join(OUT, "water-local.png"), expo_local)

    lons = S2[0] + (np.arange(s2w) + 0.5) / s2w * (S2[1] - S2[0])
    lats = S2[2] + (np.arange(s2h) + 0.5) / s2h * (S2[3] - S2[2])
    LO, LA = np.meshgrid(lons, lats)
    elev_s = sample(local, LOCAL, LO, LA)
    m_s2 = water_mask(s2.astype(np.float64), elev_s, LO, LA)
    # OSM plan (floripa.jpg, Web Mercator z14 tiles of .bin) gives the exact shoreline in the centre.
    x0, y0, tw, th = np.frombuffer(open(os.path.join(GLOBE, "floripa.bin"), "rb").read(8), "<u2")
    plan = np.asarray(Image.open(os.path.join(GLOBE, "floripa.jpg")).convert("RGB")).astype(np.float64)
    ph, pw = plan.shape[:2]
    PX = ((LO + 180) / 360 * 16384 - x0) / tw * pw
    PY = np.array([(merc(0, la, 14)[1] - y0) / th * ph for la in lats])[:, None] * np.ones_like(PX)
    inside = (PX >= 0) & (PX < pw - 1) & (PY >= 0) & (PY < ph - 1)
    pc = plan[np.clip(PY.astype(int), 0, ph - 1), np.clip(PX.astype(int), 0, pw - 1)]
    plan_water = (np.abs(pc[..., 0] - 37) < 22) & (np.abs(pc[..., 1] - 80) < 22) & (np.abs(pc[..., 2] - 107) < 24)
    m_s2 = np.where(inside, plan_water, m_s2)
    def expo_s2(m):
        from scipy import ndimage
        lab, _ = ndimage.label(m)
        ocean = set(np.unique(lab[:, -1])) - {0}  # water bodies that touch the eastern (Atlantic) edge
        return np.where(np.isin(lab, list(ocean)), 255, 40) * m
    shore_png(m_s2, (S2[1] - S2[0]) / s2w * 111320 * math.cos(math.radians(LAT)), os.path.join(OUT, "water-s2.png"), expo_s2)

    # Terrain bounds of the city DEM (README: Terrarium z12, step 1/64 of a z14 tile, centred on .bin).
    cx, cy = x0 + tw / 2, y0 + th / 2
    dem_box = [cx - 4, cy - 4, cx + 4, cy + 4]  # z14 tile units

    def bbox_deg(b):
        return {"west": b[0], "east": b[1], "north": b[2], "south": b[3]}

    terrain = {
        "center": {"lon": LON, "lat": LAT},
        "local": dict(bbox_deg(LOCAL), w=lw, h=lh, unit=0.1, data=b64(np.clip(local * 10, -32000, 32000).round().astype("<i2"))),
        "region": dict(bbox_deg(REGION), w=256, h=192, unit=1.0, data=b64(np.clip(region, -32000, 32000).round().astype("<i2"))),
        "city": {"z14": dem_box, "w": 512, "h": 512, "unit": 0.25,
                 "data": base64.b64encode(open(os.path.join(GLOBE, "floripa.dem"), "rb").read()).decode()},
        "s2": bbox_deg(S2),
        "sources": {
            "local/region": "Mapzen Terrain Tiles (Terrarium) on AWS Open Data, z12 / z8",
            "city": "crates/harness_ide/assets/globe/floripa.dem (Terrarium z12, 0.25 m units)",
        },
    }
    json.dump(terrain, open(os.path.join(OUT, "terrain.json"), "w"), separators=(",", ":"))
    geo = {
        "z14": [int(x0), int(y0), int(tw), int(th)],
        "bin": base64.b64encode(open(os.path.join(GLOBE, "floripa.bin"), "rb").read()).decode(),
        "rim": base64.b64encode(open(os.path.join(GLOBE, "floripa.rim"), "rb").read()).decode(),
        "roads": base64.b64encode(open(os.path.join(GLOBE, "floripa.roads"), "rb").read()).decode(),
        "source": "OpenFreeMap 20261214_190122_pt, © OpenMapTiles © OpenStreetMap contributors, ODbL 1.0",
    }
    json.dump(geo, open(os.path.join(OUT, "geo.json"), "w"), separators=(",", ":"))
    print("local h range", local.min(), local.max(), "region", region.min(), region.max())
    print("s2 nonzero", (s2.sum(-1) > 0).mean())


main()
