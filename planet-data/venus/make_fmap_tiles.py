# Cut FMAP windows (from make_fmap_fetch.py) into a 256 px equirectangular quadtree:
# level z tile (x, y) spans 180/2^z degrees, x from 180° W, y from 90° N.
# Level 10 (~73 m/px) by nearest sampling of the 75 m source, levels 9…7 by 2×2 means.
# Brightness is matched to the base mosaic radar.png (C3-MIDR, 2048×1024), so the region
# edge has no seam. Both layers share one tone curve (radar.json: stretch + shoulder):
#   1. calibration: least squares of C3 cell means (radar_dn.bin) against FMAP block means;
#   2. per cell DN offset c with mean(tone(a·DN + b + c)) = tone(C3 cell mean), bilinear in c;
#   3. NoData (DN 0) takes the radar.png value itself.
import json, math, struct, sys, zlib, os
src, radar_png, radar_json, out = sys.argv[1:5]
TS, ZMAX, ZMIN, RW, RH = 256, 10, 7, 2048, 1024
win = json.load(open(src + '/windows.json'))
def readpng(p, w):
    b = open(p, 'rb').read(); i = 8; idat = b''
    while i < len(b):
        n = struct.unpack('>I', b[i:i + 4])[0]
        if b[i + 4:i + 8] == b'IDAT': idat += b[i + 8:i + 8 + n]
        i += 12 + n
    raw = zlib.decompress(idat)
    assert all(raw[r * (w + 1)] == 0 for r in range(len(raw) // (w + 1)))
    return b''.join(raw[r * (w + 1) + 1:(r + 1) * (w + 1)] for r in range(len(raw) // (w + 1)))
RADAR = readpng(radar_png, RW)
RDN = struct.unpack('<%df' % (RW * RH), open(radar_png[:-4] + '_dn.bin', 'rb').read())
RJ = json.load(open(radar_json)); LO, HI = RJ['stretch_dn']; KNEE = RJ['tone_knee']
def tone(v):
    x = (v - LO) / (HI - LO)
    return 255 * (x if x < KNEE else KNEE + (1 - KNEE) * (1 - math.exp(-(x - KNEE) / (1 - KNEE))))
def png(path, px):
    raw = bytearray()
    for y in range(TS): raw.append(0); raw += px[y * TS:(y + 1) * TS]
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', TS, TS, 8, 0, 0, 0, 0)) + ch(b'IDAT', zlib.compress(bytes(raw), 6)) + ch(b'IEND', b''))
def bilinear(grid, lon, lat):
    # grid indexed [gy][gx] on radar.png cells; cell centres at (gx+0.5, gy+0.5)
    fx = (lon + 180) / 360 * RW - 0.5; fy = (90 - lat) / 180 * RH - 0.5
    x0, y0 = math.floor(fx), math.floor(fy); tx, ty = fx - x0, fy - y0
    g = lambda x, y: grid(x % RW, min(RH - 1, max(0, y)))
    return (g(x0, y0) * (1 - tx) + g(x0 + 1, y0) * tx) * (1 - ty) + (g(x0, y0 + 1) * (1 - tx) + g(x0 + 1, y0 + 1) * tx) * ty
radar = lambda x, y: RADAR[y * RW + x]
index = {'tile': TS, 'zmin': ZMIN, 'zmax': ZMAX, 'regions': [],
         'source': 'Magellan SAR FMAP left look 75 m (USGS Astrogeology, NSSDC), public domain',
         'url': 'https://astrogeology.usgs.gov/search/map/venus_magellan_sar_fmap_left_look_global_mosaic_75m',
         'brightness': 'calibrated to C3-MIDR DN by least squares over radar.jpg cells, per cell DN offset solved for equal mean brightness under the shared tone curve (radar.json), bilinear across cells; NoData → radar.jpg'}
for g in win:
    buf = open('%s/%s.raw' % (src, g['id']), 'rb').read()
    # fill left-look NoData from other looks (make_fmap_fetch_gaps.py: right, then stereo),
    # shifted per row by the DN difference to left look (overlap pixels and gap edges ±3 px),
    # smoothed over ±64 rows; the other looks light slopes from another side or angle
    cw0 = g['c1'] - g['c0']; nr0 = g['r1'] - g['r0']; filled = {}
    for look in ('right', 'stereo'):
        p = '%s/%s_%s.raw' % (src, g['id'], look)
        if not os.path.exists(p): continue
        rb = open(p, 'rb').read(); buf = bytearray(buf)
        diff = [None] * nr0
        for r in range(nr0):
            o = r * cw0; L = buf[o:o + cw0]; R = rb[o:o + cw0]; a = L.find(0)
            if a < 0: continue
            b = L.rfind(0) + 1; ds = []
            for k in range(max(0, a - 3), min(cw0, b + 3)):
                if not R[k]: continue
                if L[k]: ds.append(L[k] - R[k])
                else:
                    nb = [L[j] for j in range(max(0, k - 3), min(cw0, k + 4)) if L[j]]
                    if nb: ds.append(sum(nb) / len(nb) - R[k])
            if len(ds) >= 5: diff[r] = (sum(ds), len(ds))
        known = [d for d in diff if d]
        if not known: continue
        glob = sum(d[0] for d in known) / sum(d[1] for d in known)
        acc = [(0.0, 0)]
        for d in diff: acc.append((acc[-1][0] + (d[0] if d else 0), acc[-1][1] + (d[1] if d else 0)))
        n = 0
        for r in range(nr0):
            lo, hi = max(0, r - 64), min(nr0, r + 65); sm, cnt = acc[hi][0] - acc[lo][0], acc[hi][1] - acc[lo][1]
            off = sm / cnt if cnt >= 50 else glob
            o = r * cw0; row = buf[o:o + cw0]
            if 0 not in row: continue
            for k in range(cw0):
                if row[k] == 0 and rb[o + k]: buf[o + k] = max(1, min(255, round(rb[o + k] + off))); n += 1
        buf = bytes(buf); filled[look] = n
        print(g['id'], look, 'look: mean offset %+.1f DN, rows with own estimate %d, filled %d' % (glob, len(known), n), flush=True)
    cw = g['c1'] - g['c0']; D = g['deg_per_px']
    # block means of valid FMAP DN over radar.png cells (every 3rd pixel)
    S, N, A, H = {}, {}, {}, {}
    for r in range(0, g['r1'] - g['r0'], 3):
        gy = int((90 - (84 - (g['r0'] + r + 0.5) * D)) / 180 * RH); row = buf[r * cw:(r + 1) * cw]
        for c in range(0, cw, 3):
            gx = int(((g['c0'] + c + 0.5) * D) / 360 * RW) % RW; k = (gx, gy); v = row[c]
            A[k] = A.get(k, 0) + 1
            if v:
                S[k] = S.get(k, 0) + v; N[k] = N.get(k, 0) + 1
                if k not in H: H[k] = [0] * 256
                H[k][v] += 1
    full = [k for k in S if N[k] > 0.8 * A[k] and A[k] > 50]
    xs = [S[k] / N[k] for k in full]; ys = [RDN[k[1] * RW + k[0]] for k in full]
    mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
    a = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sum((x - mx) ** 2 for x in xs); b = my - a * mx
    # per cell offset c such that the mean of clamp(a·DN + b + c, 0, 255) over the cell equals
    # radar.png there: mean preserving even where the base mosaic is near saturation
    def solve(k):
        h, n, t = H[k], N[k], min(254.0, max(1.0, tone(RDN[k[1] * RW + k[0]])))
        m = lambda c: sum(h[v] * max(0.0, min(255.0, tone(a * v + b + c))) for v in range(1, 256) if h[v]) / n
        lo, hi = -150.0, 150.0
        for _ in range(30):
            mid = (lo + hi) / 2
            if m(mid) < t: lo = mid
            else: hi = mid
        return (lo + hi) / 2
    res = {k: solve(k) for k in S if N[k] > 0.3 * A[k]}
    rms = math.sqrt(sum(v * v for v in res.values()) / len(res))
    mres = sum(res.values()) / len(res)
    # cells outside the region take the residual of the nearest cell inside it
    keys = list(res)
    near = {}
    def corr(x, y):
        v = res.get((x, y))
        if v is None:
            if (x, y) not in near: near[(x, y)] = res[min(keys, key=lambda k: (min(abs(k[0] - x), RW - abs(k[0] - x))) ** 2 + (k[1] - y) ** 2)]
            v = near[(x, y)]
        return v
    lut = {}
    def table(c):
        if c not in lut: lut[c] = bytes([0] + [max(0, min(255, round(tone(a * v + b + c)))) for v in range(1, 256)])
        return lut[c]
    k = 2 ** (ZMAX - 7); T = 180 / 2 ** ZMAX; SEG = 32
    tiles = {}; nodata = 0
    for y in range(g['ty'] * k, (g['ty'] + g['ny']) * k):
        lats = [90 - (y * TS + j + 0.5) * T / TS for j in range(TS)]
        rows = [round((84 - lat) / D - 0.5) - g['r0'] for lat in lats]
        for x in range(g['tx'] * k, (g['tx'] + g['nx']) * k):
            lons = [-180 + (x * TS + i + 0.5) * T / TS for i in range(TS)]
            cols = [round((lon + 180) / D - 0.5) - g['c0'] for lon in lons]
            px = bytearray(TS * TS)
            for j, r in enumerate(rows):
                base = r * cw; srow = bytes(buf[base + c] for c in cols); o = j * TS
                for s in range(0, TS, SEG):
                    c = round(bilinear(corr, lons[s + SEG // 2], lats[j]))
                    px[o + s:o + s + SEG] = srow[s:s + SEG].translate(table(c))
                if 0 in srow:
                    for i, v in enumerate(srow):
                        if v == 0: px[o + i] = max(0, min(255, round(bilinear(radar, lons[i], lats[j])))); nodata += 1
            tiles[(x, y)] = px
    os.makedirs('%s/%d' % (out, ZMAX), exist_ok=True)
    for (x, y), px in tiles.items(): png('%s/%d/%d_%d.png' % (out, ZMAX, x, y), px)
    n = len(tiles)
    for z in range(ZMAX - 1, ZMIN - 1, -1):
        os.makedirs('%s/%d' % (out, z), exist_ok=True)
        par = {}
        for (x, y) in {(x // 2, y // 2) for (x, y) in tiles}:
            px = bytearray(TS * TS)
            for qy in range(2):
                for qx in range(2):
                    c = tiles[(2 * x + qx, 2 * y + qy)]
                    for j in range(TS // 2):
                        a0, b0 = c[2 * j * TS:(2 * j + 1) * TS], c[(2 * j + 1) * TS:(2 * j + 2) * TS]
                        o = (qy * TS // 2 + j) * TS + qx * TS // 2
                        px[o:o + TS // 2] = bytes((a0[2 * i] + a0[2 * i + 1] + b0[2 * i] + b0[2 * i + 1] + 2) >> 2 for i in range(TS // 2))
            par[(x, y)] = px
            png('%s/%d/%d_%d.png' % (out, z, x, y), px)
        tiles = par; n += len(par)
    index['regions'].append({'id': g['id'], 'name': g['name'], 'z': 7, 'x': g['tx'], 'y': g['ty'], 'nx': g['nx'], 'ny': g['ny'],
        'gain': round(a, 4), 'offset': round(b, 2), 'cells_fit': len(full), 'residual_rms': round(rms, 2),
        'nodata_fraction': g['nodata_fraction'], 'filled_from_other_looks': filled, 'nodata_after_fill': round(buf.count(0) / len(buf), 4), 'tiles': n})
    print(g['id'], 'tiles', n, 'gain %.3f offset %.1f cells %d residual rms %.2f mean %.2f nodata px %d' % (a, b, len(full), rms, mres, nodata), flush=True)
json.dump(index, open(out + '/index.json', 'w'), ensure_ascii=False, indent=1)
