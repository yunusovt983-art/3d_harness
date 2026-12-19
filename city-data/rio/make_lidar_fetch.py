# Аргументы: полуширина квадрата, м; центр lon lat; файл вывода.
# Снимает высоты LiDAR 2019 (IPP, MDT 5 м) в узлах сетки рельефа city-rio.js вокруг статуи.
import json, math, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
B = 'https://pgeo3.rio.rj.gov.br/arcgis/rest/services/Cartografia/Modelo_Digital_de_Terreno__Lidar_2019__escala_1_10_000_/MapServer/identify'
X0, Y0, N, SPT = 6221, 9262, 768, 96
RADM = float(sys.argv[1]) if len(sys.argv) > 1 else 700
LON0, LAT0 = (float(sys.argv[2]), float(sys.argv[3])) if len(sys.argv) > 3 else (-43.21049, -22.95192)
lon = lambda tx: tx / 16384 * 360 - 180
lat = lambda ty: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * ty / 16384))))
cos0 = math.cos(math.radians(LAT0)); R = 6371000
pts = []
for j in range(N):
    for i in range(N):
        lo, la = lon(X0 + i / SPT), lat(Y0 + j / SPT)
        dx, dz = math.radians(lo - LON0) * R * cos0, math.radians(la - LAT0) * R
        if abs(dx) <= RADM and abs(dz) <= RADM: pts.append((i, j, lo, la))
out = sys.argv[4] if len(sys.argv) > 4 else 'heights.json'
done = json.load(open(out)) if os.path.exists(out) else {}
todo = [p for p in pts if f'{p[0]},{p[1]}' not in done]
print(len(pts), 'points,', len(todo), 'to fetch', flush=True)
def get(p):
    i, j, lo, la = p
    q = f'{B}?geometry={lo:.7f},{la:.7f}&geometryType=esriGeometryPoint&sr=4326&layers=all&tolerance=0&mapExtent={lo-.001},{la-.001},{lo+.001},{la+.001}&imageDisplay=100,100,96&returnGeometry=false&f=json'
    for t in range(4):
        try:
            r = json.load(urllib.request.urlopen(q, timeout=60))['results']
            v = r[0]['attributes'].get('Classify.Pixel Value') if r else None
            return f'{i},{j}', (float(v) if v not in (None, 'NoData') else None)
        except Exception:
            time.sleep(2 + t * 3)
    return f'{i},{j}', 'err'
n = 0
with ThreadPoolExecutor(6) as ex:
    for k, v in ex.map(get, todo):
        if v != 'err': done[k] = v
        n += 1
        if n % 200 == 0:
            json.dump(done, open(out, 'w')); print(n, 'done', flush=True)
json.dump(done, open(out, 'w')); print('finished', len(done), flush=True)
