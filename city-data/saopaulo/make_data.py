"""Pack São Paulo city data for docs/city-saopaulo.html.

Run from the repository root:  python3 docs/city-data/saopaulo/make_data.py

Sources (all in crates/harness_ide/assets, see globe/README.md for licences):
  globe/saopaulo.bin    OSM building footprints and heights via OpenFreeMap (ODbL)
  globe/saopaulo.roads  OSM transportation polylines via OpenFreeMap (ODbL)
  globe/saopaulo.rim    outer ring of large building boxes (ODbL)
  globe/saopaulo.dem    Terrarium z12 elevation, i16 LE, 0.25 m units
  globe/saopaulo.jpg    cartographic ground render of the 2x2 z14 tiles (OSM landuse colours)
  globe/saopaulo-local.jpg   Copernicus Sentinel-2 mosaic, lon +-0.4, lat +-0.3
  globe/saopaulo-region.jpg  NASA GIBS Blue Marble NG, lon +-4, lat +-3
  solar/2.jpg           Earth map, Solar System Scope, CC BY 4.0
  globe/landscapes/night.jpg  NASA VIIRS City Lights 2012
  globe/surfaces/*.jpg  Poly Haven CC0 materials

The page only receives .json and .jpg: the hosting serves no .bin files.
Binary blocks are base64 inside city.json.
"""
import base64
import json
import shutil
import struct
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
GLOBE = ROOT / "crates/harness_ide/assets/globe"
OUT = Path(__file__).resolve().parent


def rings(edges):
    """Edges are written ring by ring; rebuild closed point lists."""
    out, cur = [], []
    for a, b in edges:
        if cur and cur[-1] != a:
            out.append(cur)
            cur = []
        if not cur:
            cur = [a]
        cur.append(b)
        if b == cur[0] and len(cur) > 3:
            out.append(cur[:-1])
            cur = []
    if len(cur) > 2:
        out.append(cur[:-1] if cur[-1] == cur[0] else cur)
    return [r for r in out if len(r) >= 3]


def buildings():
    d = (GLOBE / "saopaulo.bin").read_bytes()
    head = struct.unpack_from("<4H", d)
    i, out, count, skipped = 8, bytearray(), 0, 0
    while i < len(d):
        lo, hi, e, f = struct.unpack_from("<4H", d, i)
        pts = struct.unpack_from(f"<{e * 4}H", d, i + 8)
        i += 8 + e * 8 + f * 12
        edges = [((pts[k], pts[k + 1]), (pts[k + 2], pts[k + 3])) for k in range(0, len(pts), 4)]
        rs = rings(edges)
        if not rs or hi <= lo:
            skipped += 1
            continue
        out += struct.pack("<3H", lo, hi, len(rs))
        for r in rs:
            out += struct.pack("<H", len(r))
            for x, y in r:
                out += struct.pack("<2H", x, y)
        count += 1
    return head, bytes(out), count, skipped


def jpg(src, dst, size=None, quality=None):
    if size is None:
        shutil.copyfile(src, dst)
        return
    args = ["sips", "-Z", str(size)]
    if quality:
        args += ["-s", "formatOptions", str(quality)]
    subprocess.run(args + [str(src), "--out", str(dst)], check=True, capture_output=True)


def main():
    head, packed, count, skipped = buildings()
    b64 = lambda b: base64.b64encode(b).decode()
    doc = {
        "about": "São Paulo, Avenida Paulista. See make_data.py for sources and licences.",
        "tiles": {"z": 14, "x": head[0], "y": head[1], "w": head[2], "h": head[3]},
        "buildings": {"count": count, "skipped": skipped,
                      "format": "u16 lo,hi,rings; per ring u16 n, n*(u16 x,u16 y) in 1/4096 tile from NW corner",
                      "data": b64(packed)},
        "roads": {"format": "u16 n, u8 width m, u8 bridge, n*(i16 x,i16 y)",
                  "data": b64((GLOBE / "saopaulo.roads").read_bytes())},
        "rim": {"format": "5*i16: x0,y0,x1,y1 (1/4096 tile), height m",
                "data": b64((GLOBE / "saopaulo.rim").read_bytes())},
        "dem": {"format": "512x512 i16 LE, 0.25 m, Terrarium z12, centred on tiles", "size": 512,
                "data": b64((GLOBE / "saopaulo.dem").read_bytes())},
        "local": {"bbox": [-47.0559, -23.8614, -46.2559, -23.2614],
                  "scenes": (GLOBE / "saopaulo-local.txt").read_text().split()},
        "region": {"bbox": [-50.6559, -26.5614, -42.6559, -20.5614]},
    }
    (OUT / "city.json").write_text(json.dumps(doc, separators=(",", ":")))
    jpg(GLOBE / "saopaulo.jpg", OUT / "ground.jpg")
    jpg(GLOBE / "saopaulo-local.jpg", OUT / "local.jpg")
    jpg(GLOBE / "saopaulo-region.jpg", OUT / "region.jpg")
    jpg(GLOBE.parent / "solar/2.jpg", OUT / "earth.jpg")
    jpg(GLOBE / "landscapes/night.jpg", OUT / "night.jpg", 2048, 80)
    S = GLOBE / "surfaces"
    for name in ["concrete_tile_facade_Diffuse", "rectangular_facade_tiles_02_Diffuse",
                 "exterior_wall_cladding_02_Diffuse", "asphalt_02_Diffuse", "island_tree_01_leaves_diff",
                 "brick_wall_001_Diffuse"]:
        jpg(S / f"{name}.jpg", OUT / f"{name}.jpg", 512, 80)
    print(count, "buildings,", skipped, "skipped,", len(packed), "bytes")


if __name__ == "__main__":
    main()
