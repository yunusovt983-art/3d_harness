# Usage: curl -o radar.tif https://planetarymaps.usgs.gov/mosaic/Venus_Magellan_C3-MDIR_Global_Mosaic_2025m.tif
#        python3 make_radar.py radar.tif radar.png radar.json  (also writes radar_dn.bin for make_fmap_tiles.py) && sips -s format jpeg -s formatOptions 88 radar.png --out radar.jpg
# Magellan C3-MDIR SAR mosaic (USGS 2025 m GeoTIFF, equirectangular, 8-bit, NoData 0)
# → 2048×1024 area means over valid pixels (blocks <50% valid are gaps), gaps filled by window means,
# linear stretch between the 0.5 and 99.5 percentiles. Columns stay from lon −180 east.
import struct, sys, zlib, json
src, out_png, out_json = sys.argv[1:4]
f = open(src, 'rb'); f.seek(4); ifd = struct.unpack('<I', f.read(4))[0]
f.seek(ifd); n = struct.unpack('<H', f.read(2))[0]; tags = {}
for _ in range(n):
    tag, typ, cnt, val = struct.unpack('<HHII', f.read(12)); tags[tag] = (typ, cnt, val)
W, H = tags[256][2], tags[257][2]
f.seek(tags[273][2]); offs = struct.unpack('<%dI' % H, f.read(4 * H))
w, h = 2048, 1024
xe = [round(i * W / w) for i in range(w + 1)]
sums = [0] * (w * h); cnts = [0] * (w * h)
for y in range(H):
    f.seek(offs[y]); row = f.read(W); base = (y * h // H) * w
    for i in range(w):
        seg = row[xe[i]:xe[i + 1]]
        c = len(seg) - seg.count(0)
        if c: sums[base + i] += sum(seg); cnts[base + i] += c
# a block counts as data only when at least half of it is valid: swath edges are dark
area = [(xe[i + 1] - xe[i]) for i in range(w)]
rows = [0] * h
for y in range(H): rows[y * h // H] += 1
val = [sums[i] / cnts[i] if cnts[i] >= 0.5 * area[i % w] * rows[i // w] else None for i in range(w * h)]
gaps = [i for i, v in enumerate(val) if v is None]; ngaps = len(gaps)
# fill gaps with the mean of valid pixels in a growing window (summed-area tables, x wraps)
r = 2
while gaps:
    S = [[0.0] * (2 * w + 1) for _ in range(h + 1)]; C = [[0] * (2 * w + 1) for _ in range(h + 1)]
    for y in range(h):
        rs = 0.0; rc = 0; Sp, Cp, Sy, Cy = S[y], C[y], S[y + 1], C[y + 1]
        for x in range(2 * w):
            v = val[y * w + x % w]
            if v is not None: rs += v; rc += 1
            Sy[x + 1] = Sp[x + 1] + rs; Cy[x + 1] = Cp[x + 1] + rc
    fill = {}
    for i in gaps:
        x, y = i % w + w // 2, i // w
        y0, y1, x0, x1 = max(0, y - r), min(h, y + r + 1), x - r, x + r + 1
        c = C[y1][x1] - C[y0][x1] - C[y1][x0] + C[y0][x0]
        if c: fill[i] = (S[y1][x1] - S[y0][x1] - S[y1][x0] + S[y0][x0]) / c
    for i, v in fill.items(): val[i] = v
    gaps = [i for i in gaps if val[i] is None]; r *= 2
srt = sorted(val); lo, hi = srt[int(0.005 * len(srt))], srt[int(0.995 * len(srt))]
# tone curve shared with the FMAP tiles: linear up to 80 % of the stretch, then an
# exponential shoulder, so the brightest highlands (Maxwell Montes) keep their texture
import math
def tone(v):
    x = (v - lo) / (hi - lo)
    y = x if x < 0.8 else 0.8 + 0.2 * (1 - math.exp(-(x - 0.8) / 0.2))
    return max(0, min(255, round(255 * y)))
open(out_png[:-4] + '_dn.bin', 'wb').write(struct.pack('<%df' % (w * h), *val))
raw = bytearray()
for y in range(h):
    raw.append(0)
    raw += bytes(tone(v) for v in val[y * w:(y + 1) * w])
def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
open(out_png, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 0, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(bytes(raw), 9)) + chunk(b'IEND', b''))
meta = {
  'source': 'Magellan C3-MIDR SAR mosaic (PDS Geosciences Node; Ford, Pettengill, Liu, Quigley), USGS Astrogeology «Venus Magellan Global C3-MDIR Mosaic 2025m», public domain',
  'url': 'https://astrogeology.usgs.gov/search/map/venus_magellan_global_c3_mdir_mosaic_2025m',
  'projection': 'equirectangular, lon −180…180 east (left→right), lat +90…−90 (top→bottom)',
  'width': w, 'height': h, 'source_size': [W, H],
  'processing': 'area mean of valid pixels (NoData 0 skipped; a block with <50%% valid is a gap), gaps filled by window means of growing radius, stretch x = (DN − %.1f)/(%.1f − %.1f), tone y = x below 0.8, else 0.8 + 0.2·(1 − exp(−(x − 0.8)/0.2)), pixel = 255·y' % (lo, hi, lo),
  'stretch_dn': [lo, hi], 'tone_knee': 0.8,
  'gap_pixels_filled': ngaps, 'gap_fraction': round(ngaps / (w * h), 4),
}
json.dump(meta, open(out_json, 'w'), ensure_ascii=False, indent=1); print(json.dumps(meta, ensure_ascii=False, indent=1))
