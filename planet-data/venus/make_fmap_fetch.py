# Read windows of the USGS Magellan FMAP left-look 75 m BigTIFF with HTTP Range requests.
# The file is uncompressed, one row per strip, rows contiguous:
# byte(row, col) = 3695971 + row * 506928 + col; row 0 = 84° N, col 0 = 180° W, 75 m/px.
import json, math, sys, urllib.request, concurrent.futures as cf
URL = 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Venus_Magellan_LeftLook_mosaic_global_75m.tif'
BASE, W = 3695971, 506928
D = 75 / 6051000 * 180 / math.pi          # degrees per pixel
T7 = 180 / 2 ** 7                         # level-7 tile, degrees
def window(ty0, ny, tx0, nx):
    lat_top, lat_bot = 90 - ty0 * T7, 90 - (ty0 + ny) * T7
    lon_l, lon_r = -180 + tx0 * T7, -180 + (tx0 + nx) * T7
    r0, r1 = math.floor((84 - lat_top) / D) - 1, math.ceil((84 - lat_bot) / D) + 1
    c0, c1 = math.floor((lon_l + 180) / D) - 1, math.ceil((lon_r + 180) / D) + 1
    return r0, r1, c0, c1
def fetch(row, c0, c1):
    req = urllib.request.Request(URL, headers={'Range': 'bytes=%d-%d' % (BASE + row * W + c0, BASE + row * W + c1 - 1)})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                b = r.read()
                if len(b) == c1 - c0: return row, b
        except Exception as e:
            err = e
    raise RuntimeError('row %d failed: %s' % (row, err))
regions = json.loads(sys.argv[1]); out = sys.argv[2]
meta = []
for g in regions:
    r0, r1, c0, c1 = window(g['ty'], g['ny'], g['tx'], g['nx'])
    buf = bytearray((r1 - r0) * (c1 - c0))
    with cf.ThreadPoolExecutor(48) as ex:
        for row, b in ex.map(lambda r: fetch(r, c0, c1), range(r0, r1)):
            i = (row - r0) * (c1 - c0); buf[i:i + len(b)] = b
    open('%s/%s.raw' % (out, g['id']), 'wb').write(buf)
    zero = buf.count(0) / len(buf)
    meta.append({**g, 'r0': r0, 'r1': r1, 'c0': c0, 'c1': c1, 'deg_per_px': D, 'nodata_fraction': round(zero, 4)})
    print(g['id'], r1 - r0, 'x', c1 - c0, 'MB', round(len(buf) / 1e6, 1), 'nodata', round(zero, 4), flush=True)
json.dump(meta, open(out + '/windows.json', 'w'), indent=1)
