# Usage: curl -o topo.tif https://planetarymaps.usgs.gov/mosaic/Venus_Magellan_Topography_Global_4641m_v02.tif
#        python3 make_topography.py topo.tif topography.png topography.json   (stdlib only)
# Magellan GTDR (USGS 4641 m GeoTIFF, simple cylindrical, int16 m above 6051.0 km)
# → 1024×512 block means, gaps filled, packed as PNG: v = h + 4000 m, R = v >> 8, G = v & 255.
import struct, sys, zlib, array, json
src, out_png, out_json = sys.argv[1:4]
W, H, F = 8192, 4096, 8
w, h = W // F, H // F
f = open(src, 'rb')
f.seek(4); ifd = struct.unpack('<I', f.read(4))[0]
f.seek(ifd); n = struct.unpack('<H', f.read(2))[0]
tags = {}
for _ in range(n):
    tag, typ, cnt, val = struct.unpack('<HHII', f.read(12)); tags[tag] = (typ, cnt, val)
f.seek(tags[273][2]); offs = struct.unpack('<%dI' % H, f.read(4 * H))
sums = [0.0] * (w * h); cnts = [0] * (w * h)
row = array.array('h')
for y in range(H):
    f.seek(offs[y]); row = array.array('h'); row.frombytes(f.read(2 * W))
    base = (y // F) * w
    for bx in range(w):
        blk = [v for v in row[bx * F:(bx + 1) * F] if v != -32768]
        if blk: sums[base + bx] += sum(blk); cnts[base + bx] += len(blk)
hm = [sums[i] / cnts[i] if cnts[i] else None for i in range(w * h)]
gaps = sum(1 for v in hm if v is None)
while any(v is None for v in hm):
    nh = hm[:]
    for i, v in enumerate(hm):
        if v is not None: continue
        x, y = i % w, i // w
        nb = [hm[(y + dy) * w + (x + dx) % w] for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)) if 0 <= y + dy < h]
        nb = [q for q in nb if q is not None]
        if nb: nh[i] = sum(nb) / len(nb)
    hm = nh
raw = bytearray()
for y in range(h):
    raw.append(0)
    for x in range(w):
        v = max(0, min(65535, round(hm[y * w + x] + 4000)))
        raw += bytes((v >> 8, v & 255, 0))
def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(bytes(raw), 9)) + chunk(b'IEND', b'')
open(out_png, 'wb').write(png)
def at(lat, lon):
    x = int((lon + 180) % 360 / 360 * w); y = int((90 - lat) / 180 * h); return round(hm[y * w + x])
meta = {
  'source': 'Magellan GTDR v2 (Ford, Pettengill, Liu, Quigley 1997), USGS Astrogeology «Venus Magellan Global Topography 4641m», public domain',
  'url': 'https://astrogeology.usgs.gov/search/map/venus_magellan_global_topography_4641m',
  'projection': 'simple cylindrical, lon −180…180 east (left→right), lat +90…−90 (top→bottom)',
  'width': w, 'height': h, 'block': '8×8 mean of 4641 m pixels',
  'encoding': 'h_m = R*256 + G − 4000, height above the 6051.0 km reference sphere',
  'reference_radius_km': 6051.0,
  'gap_pixels_filled': gaps,
  'min_m': round(min(hm)), 'max_m': round(max(hm)),
  'checks_m': {'Maxwell Montes 65N 3E': at(65, 3.3), 'Maat Mons 0.5N 194.6E': at(0.5, 194.6 - 360), 'Lakshmi Planum 69N 339E': at(69, 339 - 360), 'Theia Mons 23N 281E': at(23, 281 - 360)}
}
json.dump(meta, open(out_json, 'w'), ensure_ascii=False, indent=1)
print(json.dumps(meta, ensure_ascii=False, indent=1))
