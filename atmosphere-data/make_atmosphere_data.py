"""Береговая линия для браузера (stdlib). Поля GFS собирает fetch_gfs_hours.py.
python3 docs/atmosphere-data/make_atmosphere_data.py  (из корня репозитория)
"""
import json
from pathlib import Path

root = Path(__file__).resolve().parents[2]
out = Path(__file__).resolve().parent
coast = json.loads((root / "crates/harness_ide/assets/coast.json").read_text())
(out / "coast.json").write_text(json.dumps([[[round(x, 2), round(y, 2)] for x, y in ring] for ring in coast], separators=(",", ":")))
