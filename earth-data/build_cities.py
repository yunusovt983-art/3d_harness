"""Обновляет поле "page" в docs/earth-data/cities.json по наличию docs/city-<id>.html на диске.
python3 docs/earth-data/build_cities.py   (из корня репозитория или откуда угодно)
Новый город: добавьте объект в массив cities.json (id, name, lat, lon, img, desc, side) и запустите скрипт.
"""
import json
from pathlib import Path

here = Path(__file__).resolve().parent
docs = here.parent
path = here / "cities.json"
cities = json.loads(path.read_text())
for c in cities:
    c["page"] = (docs / f"city-{c['id']}.html").is_file()
    print(f"{c['id']:10} {'страница есть' if c['page'] else 'нет страницы'}")
path.write_text("[\n" + ",\n".join(json.dumps(c, ensure_ascii=False) for c in cities) + "\n]\n")
