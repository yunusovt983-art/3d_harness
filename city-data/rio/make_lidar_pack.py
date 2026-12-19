# Собирает снятые точки ("i,j" -> м) в lidar.json для city-rio.js.
# Запуск: pack.py OUT "Корковаду=heights.json" "Сахарная Голова=heights-pao.json"
# Каждый участок — окно сетки, i16 с шагом 0,05 м, -32768 = нет данных.
import base64, json, struct, sys
S = 0.05
patches = []
for arg in sys.argv[2:]:
    name, path = arg.split('=', 1)
    d = json.load(open(path))
    ij = [tuple(map(int, k.split(','))) for k in d]
    i0, j0 = min(i for i, _ in ij), min(j for _, j in ij)
    w, h = max(i for i, _ in ij) - i0 + 1, max(j for _, j in ij) - j0 + 1
    vals = []
    for j in range(j0, j0 + h):
        for i in range(i0, i0 + w):
            v = d.get(f'{i},{j}')
            vals.append(-32768 if v is None else max(-32767, min(32767, round(v / S))))
    ok = [v for v in d.values() if v is not None]
    patches.append({'name': name, 'i0': i0, 'j0': j0, 'w': w, 'h': h, 'nodata': len(vals) - len(ok), 'min': min(ok), 'max': max(ok),
                    'b64_i16le': base64.b64encode(struct.pack(f'<{len(vals)}h', *vals)).decode()})
    print(name, i0, j0, w, h, 'nodata', len(vals) - len(ok), 'min', round(min(ok), 1), 'max', round(max(ok), 1))
json.dump({'source': 'Modelo Digital de Terreno, LiDAR 2019, Instituto Pereira Passos (IPP), Prefeitura da Cidade do Rio de Janeiro, © IPP/PCRJ. Сервис https://pgeo3.rio.rj.gov.br/arcgis/rest/services/Cartografia/Modelo_Digital_de_Terreno__Lidar_2019__escala_1_10_000_/MapServer (identify, значение пикселя). Модель рельефа без крон и крыш, шаг 5 м. Открытая лицензия официально не указана.',
           'grid': 'узлы сетки city-rio.js: DEM x0=6221, y0=9262 (тайлы z14), 96 узлов на тайл', 'scale': S, 'patches': patches},
          open(sys.argv[1], 'w'), ensure_ascii=False)
