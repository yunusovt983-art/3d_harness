# For each FMAP left-look window, read from another FMAP BigTIFF only the span of every
# row between its first and last NoData pixel; writes <id>_<look>.raw of the same window
# shape (0 outside spans). Layouts (uncompressed, one row per strip, 506928 columns):
#   right:  byte = 3695971 + row·506928 + col              (rows from 84° N, like left look)
#   stereo: byte = 2773705 + (row − 9764)·506928 + col     (rows from 77.07° N)
import json, os, sys, urllib.request, concurrent.futures as cf
LOOKS = {'right': ('RightLook', 3695971, 0), 'stereo': ('StereoLook', 2773705, 9764)}
src, look = sys.argv[1], sys.argv[2]
name, BASE, SHIFT = LOOKS[look]; W = 506928
URL = 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Venus_Magellan_%s_mosaic_global_75m.tif' % name
def fetch(row, c0, c1):
    req = urllib.request.Request(URL, headers={'Range': 'bytes=%d-%d' % (BASE + (row - SHIFT) * W + c0, BASE + (row - SHIFT) * W + c1 - 1)})
    err = None
    for _ in range(5):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                b = r.read()
                if len(b) == c1 - c0: return b
        except Exception as e: err = e
    raise RuntimeError('row %d: %s' % (row, err))
for g in json.load(open(src + '/windows.json')):
    if look in g.get('skip', []): continue
    left = open('%s/%s.raw' % (src, g['id']), 'rb').read()
    cw = g['c1'] - g['c0']; nr = g['r1'] - g['r0']
    for prev in ('right',):  # gaps already closed by an earlier look need no read
        p = '%s/%s_%s.raw' % (src, g['id'], prev)
        if prev != look and os.path.exists(p): pr = open(p, 'rb').read(); left = bytes(l or r for l, r in zip(left, pr))
    jobs = []
    for r in range(nr):
        row = left[r * cw:(r + 1) * cw]; a = row.find(0)
        if a >= 0: jobs.append((r, a, row.rfind(0) + 1))
    out = bytearray(len(left)); total = 0
    with cf.ThreadPoolExecutor(48) as ex:
        for (r, a, b), data in zip(jobs, ex.map(lambda j: fetch(g['r0'] + j[0], g['c0'] + j[1], g['c0'] + j[2]), jobs)):
            out[r * cw + a:r * cw + b] = data; total += b - a
    open('%s/%s_%s.raw' % (src, g['id'], look), 'wb').write(out)
    gaps = sum(1 for i in range(len(left)) if left[i] == 0)
    still = sum(1 for i in range(len(left)) if left[i] == 0 and out[i] == 0)
    print(g['id'], 'read %.1f MB' % (total / 1e6), 'gaps', gaps, 'filled by ' + look + ' look %.1f%%' % (100 * (gaps - still) / max(1, gaps)), 'left after both %.3f%%' % (100 * still / len(left)), flush=True)
