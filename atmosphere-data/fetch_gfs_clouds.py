"""GFS cloud cover (TCDC, %) on 9 isobaric levels, every 3 h f000..f024, 1 degree (every 4th 0.25 deg cell).
env/bin/python docs/atmosphere-data/fetch_gfs_clouds.py CACHE_DIR   (run from repo root; same cycle as fetch_gfs_hours.py)
Output: clouds-hours.json, levels bottom to top; one uint8 plane per (hour, level).
"""
import base64, concurrent.futures as cf, json, subprocess, sys
from pathlib import Path
import eccodes as ec, numpy as np

DAY, CYC = "20261216", "12"
LEVELS = [950, 850, 750, 650, 550, 450, 350, 250, 150]
HOURS = list(range(0, 25, 3))
CACHE = Path(sys.argv[1]); CACHE.mkdir(parents=True, exist_ok=True)
OUT = Path(__file__).resolve().parent
URL = f"https://noaa-gfs-bdp-pds.s3.amazonaws.com/gfs.{DAY}/{CYC}/atmos/gfs.t{CYC}z.pgrb2.0p25.f"

def get(url, *a):
    return subprocess.check_output(["curl", "-q", "-fsS", "--retry", "3", "--max-time", "120", *a, url])

def hour(f):
    rows = [l.split(":") for l in get(URL + f"{f:03}.idx").decode().splitlines()]
    planes = []
    for lev in LEVELS:
        i = next(i for i, r in enumerate(rows) if r[3] == "TCDC" and r[4] == f"{lev} mb")
        p = CACHE / f"c{f:03}_{lev}.grib2"
        if not p.exists():
            p.write_bytes(get(URL + f"{f:03}", "-r", f"{rows[i][1]}-{int(rows[i + 1][1]) - 1}"))
        m = ec.codes_new_from_message(p.read_bytes())
        try:
            assert ec.codes_get(m, "Ni") == 1440 and ec.codes_get(m, "Nj") == 721 and ec.codes_get(m, "dataTime") == int(CYC) * 100
            v = ec.codes_get_values(m).reshape(721, 1440)
        finally:
            ec.codes_release(m)
        planes.append(np.clip(np.rint(v[::4, ::4]), 0, 100).astype("u1"))
    return f, planes

with cf.ThreadPoolExecutor(8) as ex:
    res = dict(ex.map(hour, HOURS))
vol = [base64.b64encode(np.stack(res[f]).tobytes()).decode() for f in HOURS]   # (level, lat, lon) per hour
print({f: [int(p.mean()) for p in res[f]] for f in (0, 12)})
(OUT / "clouds-hours.json").write_text(json.dumps(dict(
    w=360, h=181, levels=LEVELS, hours=HOURS, run=DAY + CYC, source="NOAA GFS 0.25 deg TCDC on isobaric levels, every 4th cell",
    layout="per hour: [level][lat N to S][lon 0 to 359]", vol=vol), separators=(",", ":")))
