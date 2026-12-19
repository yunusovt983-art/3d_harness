# Pack FMAP 256 px tiles into atlases: level z tile (x, y) lives in file z/(x>>g)_(y>>g)
# with g = 2 for z >= 9, 1 for z = 8, 0 for z = 7 (atlas = 2^g × 2^g tiles).
import os, struct, sys, zlib, json
src, out = sys.argv[1:3]
TS = 256
def readpng(p):
    b = open(p, 'rb').read(); i = 8; idat = b''
    while i < len(b):
        n = struct.unpack('>I', b[i:i + 4])[0]; t = b[i + 4:i + 8]
        if t == b'IDAT': idat += b[i + 8:i + 8 + n]
        i += 12 + n
    raw = zlib.decompress(idat)
    return b''.join(raw[r * (TS + 1) + 1:(r + 1) * (TS + 1)] for r in range(TS))
def writepng(p, px, w, h):
    raw = b''.join(b'\0' + px[y * w:(y + 1) * w] for y in range(h))
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    open(p, 'wb').write(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 0, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw, 6)) + ch(b'IEND', b''))
med = {}
for z in (7, 8, 9, 10):
    g = 2 if z >= 9 else (1 if z == 8 else 0); n = 2 ** g; W = n * TS
    groups = {}
    for f in os.listdir('%s/%d' % (src, z)):
        x, y = map(int, f[:-4].split('_')); groups.setdefault((x >> g, y >> g), []).append((x, y))
    os.makedirs('%s/%d' % (out, z), exist_ok=True)
    for (ax, ay), lst in groups.items():
        assert len(lst) == n * n, (z, ax, ay, len(lst))
        px = bytearray(W * W)
        for x, y in lst:
            t = readpng('%s/%d/%d_%d.png' % (src, z, x, y)); i, j = x - (ax << g), y - (ay << g)
            for r in range(TS): o = (j * TS + r) * W + i * TS; px[o:o + TS] = t[r * TS:(r + 1) * TS]
        writepng('%s/%d/%d_%d.png' % (out, z, ax, ay), bytes(px), W, W)
    print(z, len(groups), 'atlases of', n, 'x', n)
