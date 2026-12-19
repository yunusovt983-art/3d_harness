#!/usr/bin/env python3
"""Снимок космической погоды NOAA SWPC для docs/magnetosphere.html.

Артефакт не может делать fetch на чужие хосты, поэтому данные сохраняются
здесь, с датой загрузки. Запуск: python3 -I build_snapshot.py <папка с json>
Ожидаемые файлы (https://services.swpc.noaa.gov/...):
  json/rtsw/rtsw_wind_1m.json, json/rtsw/rtsw_mag_1m.json,
  json/goes/primary/xrays-1-day.json, json/goes/primary/xray-flares-7-day.json,
  products/noaa-planetary-k-index.json
"""
import json, sys, os, datetime as dt
from collections import defaultdict

src = sys.argv[1]
load = lambda f: json.load(open(os.path.join(src, f)))
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'snapshot.json')

def bucket(rows, key, fields, step_min):
    acc = defaultdict(lambda: defaultdict(list))
    for r in rows:
        if r.get('active') is False: continue
        t = dt.datetime.fromisoformat(r[key].rstrip('Z'))
        b = t.replace(minute=t.minute - t.minute % step_min, second=0)
        for f in fields:
            v = r.get(f)
            if v is not None: acc[b][f].append(v)
    res = []
    for b in sorted(acc):
        row = {'t': b.strftime('%Y-%m-%dT%H:%MZ')}
        for f in fields:
            vs = acc[b][f]
            row[f] = float('%.4g' % (sum(vs) / len(vs))) if vs else None
        res.append(row)
    return res

wind = bucket(load('json_rtsw_rtsw_wind_1m.json'), 'time_tag', ['proton_speed', 'proton_density'], 30)
mag = bucket(load('mag1m.json'), 'time_tag', ['bt', 'bz_gsm'], 30)
xr = [r for r in load('xrays-1-day.json') if r['energy'] == '0.1-0.8nm']
xray = [{'t': r['t'], 'flux': r['flux']} for r in bucket(xr, 'time_tag', ['flux'], 10)]
flares = [{k: f[k] for k in ('begin_time', 'max_time', 'end_time', 'max_class')} for f in load('xray-flares-7-day.json')]
kp = [{'t': k['time_tag'][:16] + 'Z', 'kp': k['Kp']} for k in load('noaa-planetary-k-index.json')]
snap = {
    'source': 'NOAA SWPC services.swpc.noaa.gov: RTSW (DSCOVR/ACE, L1), GOES-18 XRS 0.1–0.8 нм, планетарный Kp',
    'fetched': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'),
    'note': 'Снимок, а не поток: страница не обновляет его сама. Усреднение 30 мин (ветер, ММП) и 10 мин (рентген).',
    'wind': wind, 'mag': mag, 'xray': xray, 'flares': flares, 'kp': kp,
}
json.dump(snap, open(out, 'w'), ensure_ascii=False, separators=(',', ':'))
print(out, os.path.getsize(out), len(wind), len(mag), len(xray), len(flares), len(kp))
