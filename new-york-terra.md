# Нью-Йорк · Studio на terra

## Выбор копии

На этой установке macOS работай с Нью-Йорком на terra. Не пиши на Kingston. Перед запуском проверь монтирование тома.

Корень данных — `/Volumes/terra/Harness_3D/NewYork/N1hj0hoKY3s/network`.

- `ny-publish/` — рабочий Git-репозиторий. Перед изменениями сверь HEAD, ветку, статус, источники и Wiki. Слияние Rowan вошло в main как `81c9cc8`. Alder был локальной правкой поверх него, поэтому проверяй фактический diff. Не подменяй рабочее дерево целиком архивной копией.
- `studio/` — предыдущая копия без истории Git. В `crates/harness_ide/assets/globe` здесь остались локальные кадры для H3_NY_FRAMES.
- `harbor/` — галереи, кадры, ролики, вспомогательные скрипты. Старые скрипты могут менять файлы в studio. Перед повторным использованием проверь пути. Для каждого нового варианта создавай отдельный каталог.
- `target/` рядом с репозиторием — кэш Cargo. Упакованное приложение находится в `ny-publish/target/Harness 3D.app`.

## Показ готовой версии

Для просьбы показать последнюю сцену проверь доступность сборки и соответствие исходникам. На этапе Alder запуск с локальными кадрами выполнялся так:

```sh
cd /Volumes/terra/Harness_3D/NewYork/N1hj0hoKY3s/network
test -x 'ny-publish/target/Harness 3D.app/Contents/MacOS/Harness3D' && ./harbor/Alder.command
```

Alder.command и галерея хранятся вне Git. Если их нет, после сборки выполни из корня проекта `python3 scripts/ny_terra.py sh "New York.command"`.

Сценарий открывает новую копию через macOS open с --new-york и передаёт переменные через --env. Если нужное окно уже открыто, можно вывести его вперёд. Проверка --check-startup подтверждает инициализацию. Реальный показ проверяй по окну. Открывай приложение только по запросу.

`harbor/Alder.html` сравнивает Rowan и Alder по десяти видам с общим разделителем. Якоря #temple, #leaf, #gates45 и #entry45 открывают детали. `harbor/Alder.jpg` — статическое сравнение. Видео Rowan.mp4 относится к предыдущей версии.

## Сборка и проверка

Глобальная конфигурация Cargo на этой машине указывала на Kingston даже при запуске из terra. Используй [скрипт проверки путей](../scripts/ny_terra.py). Он выбирает ny-publish, выставляет пути Cargo, TMPDIR, H3_NY_FRAMES, H3_STREET_CACHE и проверяет workspace_root, target_directory и build_directory через cargo metadata. Без команды он выводит проверенные пути. Каждую следующую команду запускай через него в том же формате. Это проверка путей, а не файловая песочница. Отдельно проверяй выходные пути пользовательских скриптов, перенаправлений и Git-хуков.

```sh
cd /Volumes/terra/Harness_3D/NewYork/N1hj0hoKY3s/network/ny-publish
ny="$PWD/scripts/ny_terra.py"
python3 "$ny" git status -sb
python3 "$ny" cargo fmt --all --check
python3 "$ny" cargo test --locked --offline -j 3 -p harness_ide --bin harness_ide -- 'city::orbit::' --test-threads=1
python3 "$ny" cargo test --locked --offline -j 3 -p harness_ide --bin harness_ide -- north_views --ignored --nocapture --test-threads=1
CARGO_NET_OFFLINE=true CARGO_BUILD_JOBS=3 python3 "$ny" sh scripts/build-ide-macos
python3 "$ny" codesign --verify --strict 'target/Harness 3D.app'
python3 "$ny" 'target/Harness 3D.app/Contents/MacOS/Harness3D' --check-startup
```

При --ignored помощник создаёт новый H3_ORBIT_DIR под harbor и печатает путь в stderr. Для кадров без локальных JPEG можно вызвать `python3 "$ny" env -u H3_NY_FRAMES cargo test …`. Предпочитай последовательные сборки при нехватке памяти. После изменения встроенного WGSL дождись новой сборки и сверь содержимое scene.wgsl с байтами приложения и тестового бинарника. Существующий New York.command может открыть старый бинарник. Проверку Wiki запускай через тот же помощник по AGENTS.md.

## Карта кода

Вход --new-york ведёт через harness_ide.rs и Globe::new_york к MANHATTAN. В `crates/harness_ide/src/atmosphere/globe/city/orbit/`:

- `../orbit.rs` — кнопки глав, Pose и экспорт. `tour.rs` и `mesh/harbor.rs` задают постановочный пролёт на 40 секунд. Мост начинается в 0 с, Intrepid в 9 с, Статуя в 21 с, факел в 31 с. Четыре главы используют три локальные системы координат. Переходы между площадками монтажные.
- `gpu.rs`, `gpu/hudson.rs`, `gpu/materials.rs`, `gpu/pier.rs`, `scene.wgsl` — проходы, упаковка геометрии, фотопроекции и освещение. Сохраняй работу Рио, его отдельное отражение и атлас. При изменении общих привязок проверь также rio_sculpture_views.
- `mesh/harbor/avenue.rs` — транспорт, голова и волосы. Проверяй вместе с WGSL, материалами 106 и 107, тремя битами перехода у корней и разницей вертикальных координат 55 мм. Сравни portrait и glance. Отдельно контролируй цвет, блик и силуэт над ухом.
- `mesh/harbor/portrait.rs` — рельеф статуи и растительность. Сверяй twigs, bark, canopy. Стыки колец ветвей сравнивай по XYZ. У соседних граней могут различаться UV. Проверяй лимит геометрии и появление тёмной каймы на фоне неба.
- `mesh/harbor/north.rs` — склад. Камера gates45 показывает две уличные роллеты и вход 628–642 W 45th St, entry45 — сетчатые створки проезда. В `crates/harness_ide/assets/globe/ny-storage.md` записаны ссылки на панорамы 2017, 2022 и 2026 годов и границы реконструкции. Шрифт, крепления и профиль ламелей оценочные.
- `mesh/harbor/liberty.rs`, `regalia.rs` в той же папке — статуя и детали. `mesh/hudson.rs`, `mesh/manhattan.rs`, `mesh/east.rs`, `street/data.rs` и `street/network.rs` относятся к городской сцене, дорогам и уличному режиму. При промахе кэша возможны сетевые запросы.

## Кадры и варианты режима

Для сравнения одинаковых камер используй north_views. Для пролёта используй harbor_views. Для orbit_movie задай H3_TOUR=1 и при необходимости H3_SHUTTER=1, убери H3_NY_DETAIL, H3_NY_LIFE и H3_NY_REEL из окружения. Эти переменные включают отдельные режимы городской съёмки, даже если задать значение 0. H3_MOVIE_4K включает UHD. Перед проверкой готового MP4 сверь фактическую разметку глав и параметры через ffprobe.

В H3_NY_FRAMES читаются шесть локальных JPEG 1920 × 1080 из New York City 2 (Team BlackSheep) — ny-002320.jpg, ny-pier-{6300,7260,7800,8460}.jpg, ny-sky-14580.jpg. При отсутствии кадров Studio использует встроенные фасады и градиент неба. Режим указывай при сравнении. Храни исходные кадры вне Git. Условия и атрибуция остальных материалов приведены в README.md и ny-*.md каталога assets/globe. Для северных ворот используй ссылки на панорамы без переноса их пикселей в текстуры.
