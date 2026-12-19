"""Download GFS 0.25 deg f000..f024 (NOAA open data on AWS S3) and pack 1-degree json for the browser.
uv venv env && uv pip install --python env/bin/python eccodes numpy
env/bin/python docs/atmosphere-data/fetch_gfs_hours.py CACHE_DIR   (run from repo root)
Cycle 2026-12-16 12Z, hourly. 1 degree = every 4th real 0.25 degree cell (nothing interpolated).
Checks: f003 must equal crates/harness_ide/assets/globe/gfs.bin at the same cells.
"""
import base64, concurrent.futures as cf, json, subprocess, sys
from pathlib import Path
import eccodes as ec, numpy as np

RUN, DAY, CYC = "2026121612", "20261216", "12"
CACHE = Path(sys.argv[1]); CACHE.mkdir(parents=True, exist_ok=True)
OUT = Path(__file__).resolve().parent
URL = f"https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.{DAY}/{CYC}/atmos/gfs.t{CYC}z.pgrb2.0p25.f"
SURF = [("PRMSL", "mean sea level"), ("UGRD", "10 m above ground"), ("VGRD", "10 m above ground"), ("TCDC", "entire atmosphere")]
P700 = [("UGRD", "700 mb"), ("VGRD", "700 mb"), ("TMP", "700 mb"), ("HGT", "700 mb")]

def get(url, *a):
    return subprocess.check_output(["curl", "-q", "-fsS", "--retry", "3", "--max-time", "120", *a, url])

def index(f):
    rows = [l.split(":") for l in get(URL + f"{f:03}.idx").decode().splitlines()]
    return rows

def pick(rows, var, level):
    for i, r in enumerate(rows):
        if r[3] == var and r[4] == level and "ave" not in r[5] and "acc" not in r[5]:
            return int(r[1]), int(rows[i + 1][1]) - 1
    return None

def field(f, rows, var, level):
    p = CACHE / f"f{f:03}_{var}_{level.replace(' ', '_')}.grib2"
    if not p.exists():
        span = pick(rows, var, level)
        if span is None:
            return None
        p.write_bytes(get(URL + f"{f:03}", "-r", f"{span[0]}-{span[1]}"))
    msg = ec.codes_new_from_message(p.read_bytes())
    try:
        assert ec.codes_get(msg, "Ni") == 1440 and ec.codes_get(msg, "Nj") == 721 and ec.codes_get(msg, "scanningMode") == 0
        assert ec.codes_get(msg, "dataDate") == int(DAY) and ec.codes_get(msg, "dataTime") == int(CYC) * 100
        assert ec.codes_get(msg, "latitudeOfFirstGridPointInDegrees") == 90
        return ec.codes_get_values(msg).reshape(721, 1440)
    finally:
        ec.codes_release(msg)

def hour(f):
    rows = index(f)
    return f, [field(f, rows, *k) for k in SURF], [field(f, rows, *k) for k in P700]

with cf.ThreadPoolExecutor(8) as ex:
    res = sorted(ex.map(hour, range(25)))

b64 = lambda a: base64.b64encode(a.tobytes()).decode()
def q(a, k, t):  # 1 degree stride, quantize
    return np.rint(a[::4, ::4] * k).astype(t)

# verification against the repo snapshot gfs.bin (f003, 0.25 deg planar: TCDC u8, PRMSL/U/V i16 * .1)
raw = (Path(__file__).resolve().parents[2] / "crates/harness_ide/assets/globe/gfs.bin").read_bytes()
N = 1440 * 721
repo = {"c": np.frombuffer(raw[:N], np.uint8).reshape(721, 1440),
        "p": np.frombuffer(raw[N:3 * N], "<i2").reshape(721, 1440),
        "u": np.frombuffer(raw[3 * N:5 * N], "<i2").reshape(721, 1440),
        "v": np.frombuffer(raw[5 * N:7 * N], "<i2").reshape(721, 1440)}
f3 = res[3][1]
chk = {"p": np.abs(np.rint(f3[0] * .1) - repo["p"]).max(), "u": np.abs(np.rint(f3[1] * 10) - repo["u"]).max(),
       "v": np.abs(np.rint(f3[2] * 10) - repo["v"]).max(), "c": np.abs(np.rint(f3[3]) - repo["c"]).max()}
print("f003 vs gfs.bin max abs diff (quantized units):", chk)
assert all(v <= 1 for v in chk.values()), chk

surf = {"p": [], "u": [], "v": [], "c": []}
for f, s, _ in res:
    c = s[3] if s[3] is not None else res[1][1][3]   # f000 has no TCDC: reuse f001
    surf["p"].append(q(s[0], .1, "<i2")); surf["u"].append(q(s[1], 10, "<i2")); surf["v"].append(q(s[2], 10, "<i2"))
    surf["c"].append(q(c, 1, "u1"))
print("f000 cloud missing:", res[0][1][3] is None)
(OUT / "surface-hours.json").write_text(json.dumps(dict(
    w=360, h=181, lat0=90, dlat=-1, lon0=0, dlon=1, hours=25, run=RUN, source="NOAA GFS 0.25 deg, every 4th cell",
    scale=dict(p=.1, u=.1, v=.1, c=1), cloud_f000_from_f001=res[0][1][3] is None,
    **{k: [b64(a) for a in v] for k, v in surf.items()}), separators=(",", ":")))
p7 = {"u": [], "v": [], "t": [], "z": []}
for f, _, s in res:
    p7["u"].append(q(s[0], 10, "<i2")); p7["v"].append(q(s[1], 10, "<i2")); p7["t"].append(q(s[2], 10, "<i2")); p7["z"].append(q(s[3], 1, "<i2"))
(OUT / "p700-hours.json").write_text(json.dumps(dict(
    w=360, h=181, lat0=90, dlat=-1, lon0=0, dlon=1, hours=25, run=RUN, source="NOAA GFS 0.25 deg, every 4th cell",
    scale=dict(u=.1, v=.1, t=.1, z=1), **{k: [b64(a) for a in v] for k, v in p7.items()}), separators=(",", ":")))
for a in surf.values(): print(a[0].shape, a[0].min(), a[0].max())
