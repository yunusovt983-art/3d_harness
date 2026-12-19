"""Regional 0.25 degree patch of the surface fields, f000..f024, from the GRIB cache of fetch_gfs_hours.py.
env/bin/python docs/atmosphere-data/fetch_gfs_patch.py CACHE_DIR   (run fetch_gfs_hours.py first; same cycle)
Box: lon 170E..230E (130W), lat 75N..30N. Real 0.25 degree cells, nothing interpolated.
"""
import base64, json, sys
from pathlib import Path
import eccodes as ec, numpy as np

CACHE = Path(sys.argv[1]); OUT = Path(__file__).resolve().parent
R0, R1, C0, C1 = 60, 240, 680, 920   # rows 75N..30N, cols 170E..230E inclusive
FIELDS = [("p", "PRMSL_mean_sea_level", .1, "<i2"), ("u", "UGRD_10_m_above_ground", 10, "<i2"),
          ("v", "VGRD_10_m_above_ground", 10, "<i2"), ("c", "TCDC_entire_atmosphere", 1, "u1")]

def load(f, name):
    m = ec.codes_new_from_message((CACHE / f"f{f:03}_{name}.grib2").read_bytes())
    try:
        assert ec.codes_get(m, "Ni") == 1440 and ec.codes_get(m, "Nj") == 721
        return ec.codes_get_values(m).reshape(721, 1440)
    finally:
        ec.codes_release(m)

out = {k: [] for k, *_ in FIELDS}
for f in range(25):
    for k, name, scale, t in FIELDS:
        v = load(f, name)[R0:R1 + 1, C0:C1 + 1]
        out[k].append(base64.b64encode(np.rint(v * scale).astype(t).tobytes()).decode())
h, w = R1 - R0 + 1, C1 - C0 + 1
(OUT / "patch-hours.json").write_text(json.dumps(dict(
    w=w, h=h, lon0=170, lat0=75, step=.25, hours=25, run="2026121612", scale=dict(p=.1, u=.1, v=.1, c=1),
    source="NOAA GFS 0.25 deg, regional box", **out), separators=(",", ":")))
print(w, h)
