# Seam check: along the outer edge of each FMAP region, 16×16 px block means of the
# level-7 tiles (inner strip) vs radar.png sampled bilinearly at the same points.
import json, math, struct, sys, zlib
tiles, radar_png = sys.argv[1:3]
def readpng(p, w):
    b = open(p, 'rb').read(); i = 8; idat = b''
    while i < len(b):
        n = struct.unpack('>I', b[i:i + 4])[0]
        if b[i + 4:i + 8] == b'IDAT': idat += b[i + 8:i + 8 + n]
        i += 12 + n
    raw = zlib.decompress(idat); h = len(raw) // (w + 1)
    return b''.join(raw[r * (w + 1) + 1:(r + 1) * (w + 1)] for r in range(h))
R = readpng(radar_png, 2048)
def rad(lon, lat):
    fx = (lon + 180) / 360 * 2048 - 0.5; fy = (90 - lat) / 180 * 1024 - 0.5
    x0, y0 = math.floor(fx), math.floor(fy); tx, ty = fx - x0, fy - y0
    g = lambda x, y: R[y * 2048 + x % 2048]
    return (g(x0, y0) * (1 - tx) + g(x0 + 1, y0) * tx) * (1 - ty) + (g(x0, y0 + 1) * (1 - tx) + g(x0 + 1, y0 + 1) * tx) * ty
idx = json.load(open(tiles + '/index.json')); T = 180 / 128
for r in idx['regions']:
    d = []; B = []
    for y in range(r['y'], r['y'] + r['ny']):
        for x in range(r['x'], r['x'] + r['nx']):
            px = readpng('%s/7/%d_%d.png' % (tiles, x, y), 256)
            for by in range(16):
                for bx in range(16):
                    edge = (x == r['x'] and bx == 0) or (x == r['x'] + r['nx'] - 1 and bx == 15) or (y == r['y'] and by == 0) or (y == r['y'] + r['ny'] - 1 and by == 15)
                    if not edge: continue
                    t = sum(px[(by * 16 + j) * 256 + bx * 16 + i] for j in range(16) for i in range(16)) / 256
                    lon = -180 + (x + (bx * 16 + 8) / 256) * T; lat = 90 - (y + (by * 16 + 8) / 256) * T
                    d.append(t - rad(lon, lat)); B.append(rad(lon, lat))
    print(r['id'], 'edge blocks', len(d), 'mean diff %.2f, mean |diff| %.2f, max |diff| %.1f DN' % (sum(d) / len(d), sum(map(abs, d)) / len(d), max(map(abs, d))))
    for lo, hi in ((0, 128), (128, 200), (200, 240), (240, 256)):
        sel = [x for x, b in zip(d, B) if lo <= b < hi]
        if sel: print('   radar %3d–%3d: n %3d mean diff %.2f' % (lo, hi, len(sel), sum(sel) / len(sel)))
