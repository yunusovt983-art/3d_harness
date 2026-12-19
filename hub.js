// Обзор с высоты: одна карта всех страниц артефакта, просмотр поверх главной и поиск.
// Список страниц один, здесь: новую страницу достаточно дописать в PAGES.

const PAGES = [
  // Производство: от миллиметра до метра
  {g: 'make', id: 'objects', title: '3D-объекты', href: '#objects', img: 'overview-img/belaz-hero.jpg', note: 'Моторы Tesla и Siemens, БЕЛАЗ, РД-0410, столик'},
  {g: 'make', id: 'engines', title: 'Двигатели', href: '#engines', img: 'overview-img/rd0410-stand.jpg', note: 'ЭМ-01, мотор-колесо, ракетный РД-0410'},
  {g: 'make', id: 'pilot', title: 'Пилот: столик', href: '#pilot', img: 'overview-img/em01-stand.jpg', note: '$200 при себестоимости до $60'},
  {g: 'make', id: 'crates', title: 'Код и крейты', href: '#crates', note: '15 крейтов Rust, архитектура'},
  // Земля
  {g: 'earth', id: 'earth', title: 'Планета Земля', href: 'earth.html', img: 'overview-img/planet-2.jpg', round: true, note: 'Глобус, день и ночь, полёт к городам'},
  {g: 'earth', id: 'atmosphere', title: 'Атмосфера', href: 'atmosphere.html', note: 'GFS по часам, циклоны, частицы RK2'},
  {g: 'earth', id: 'magnetosphere', title: 'Магнитосфера', href: 'magnetosphere.html', note: 'Вспышка и удар CME по полю Земли'},
  {g: 'earth', id: 'vegetation', title: 'Прогноз растительности', href: 'vegetation.html', note: 'NDVI кофе, Трес-Понтас'},
  {g: 'city', id: 'newyork', title: 'Нью-Йорк', href: 'city-newyork.html', img: 'overview-img/city3d-ny.jpg', note: 'Манхэттен, статуя Свободы'},
  {g: 'city', id: 'rio', title: 'Рио-де-Жанейро', href: 'city-rio.html', img: 'overview-img/city3d-rio.jpg', note: 'Христос на Корковаду, бухта'},
  {g: 'city', id: 'saopaulo', title: 'Сан-Паулу', href: 'city-saopaulo.html', img: 'overview-img/city3d-saopaulo.jpg', note: 'Авенида Паулиста, холмы'},
  {g: 'city', id: 'ba', title: 'Буэнос-Айрес', href: 'city-ba.html', img: 'overview-img/city3d-buenosaires.jpg', note: 'Обелиск, El Faro'},
  {g: 'city', id: 'floripa', title: 'Флорианополис', href: 'city-floripa.html', img: 'city-data/floripa/earth.jpg', note: 'Остров, мост Эрсилиу Лус'},
  // Солнечная система
  {g: 'sky', id: 'solar', title: 'Солнечная система', href: 'solar.html', img: 'overview-img/planet-8.jpg', round: true, note: 'N тел, Йошида 6, эллипсы и фокусы'},
  {g: 'sky', id: 'sun', title: 'Солнце', href: 'planet-sun.html', img: 'overview-img/planet-8.jpg', round: true, note: 'Протуберанцы, ветер Паркера'},
  {g: 'sky', id: 'mercury', title: 'Меркурий', href: 'planet-mercury.html', img: 'overview-img/planet-0.jpg', round: true, note: 'Резонанс 3:2, 43″ за век'},
  {g: 'sky', id: 'venus', title: 'Венера', href: 'planet-venus.html', img: 'overview-img/planet-1.jpg', round: true, note: '738 K, 92 бар'},
  {g: 'sky', id: 'moon', title: 'Луна', href: 'planet-moon.html', img: 'solar-data/moon.jpg', round: true, note: 'Фазы, либрации, приливы'},
  {g: 'sky', id: 'mars', title: 'Марс', href: 'planet-mars.html', img: 'overview-img/planet-3.jpg', round: true, note: 'Небо, Фобос, перелёт Хомана'},
  {g: 'sky', id: 'jupiter', title: 'Юпитер', href: 'planet-jupiter.html', img: 'overview-img/planet-4.jpg', round: true, note: 'Резонанс Лапласа, нагрев Ио'},
  {g: 'sky', id: 'saturn', title: 'Сатурн', href: 'planet-saturn.html', img: 'overview-img/planet-5.jpg', round: true, note: 'Кольца, Мимас, частицы льда'},
  {g: 'sky', id: 'uranus', title: 'Уран', href: 'planet-uranus.html', img: 'overview-img/planet-6.jpg', round: true, note: 'Ось 98°, сезоны по 42 года'},
  {g: 'sky', id: 'neptune', title: 'Нептун', href: 'planet-neptune.html', img: 'overview-img/planet-7.jpg', round: true, note: 'Тритон, открытие по возмущениям'},
  // Галактика
  {g: 'galaxy', id: 'galaxy', title: 'Галактика и Sgr A*', href: 'galaxy.html', note: 'Тень чёрной дыры, S2, формулы'},
  // Математика под всем этим
  {g: 'math', id: 'math', title: 'Уравнения и компилятор', href: 'math.html', note: '68 уравнений, LaTeX → Rust'},
];

const GROUPS = [
  {g: 'make', title: 'Изделие и производство', scale: '0,3 м – 20 м', hue: 'var(--accent)'},
  {g: 'earth', title: 'Планета Земля', scale: '12 742 км', hue: 'var(--info)'},
  {g: 'city', title: 'Города', scale: '10 – 80 км', hue: 'var(--ok)'},
  {g: 'sky', title: 'Солнечная система', scale: '60 а. е.', hue: 'var(--warn)'},
  {g: 'galaxy', title: 'Галактика', scale: '30 кпк', hue: 'var(--accent)'},
  {g: 'math', title: 'Основание: уравнения', scale: 'под каждым масштабом', hue: 'var(--muted)'},
];

const esc = s => s.replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const isPage = p => !p.href.startsWith('#');

function card(p) {
  const thumb = p.img
    ? `<span class="hub-thumb${p.round ? ' round' : ''}" style="background-image:url('${p.img}')"></span>`
    : `<span class="hub-thumb blank" aria-hidden="true">${esc(p.title.slice(0, 1))}</span>`;
  return `<a class="hub-card" href="${p.href}" data-id="${p.id}">${thumb}<span class="hub-text"><b>${esc(p.title)}</b><small>${esc(p.note)}</small></span>${isPage(p) ? '<span class="hub-open" aria-hidden="true">↗</span>' : ''}</a>`;
}

function render() {
  const root = document.getElementById('hub-map');
  if (!root) return;
  root.innerHTML = GROUPS.map(G => {
    const items = PAGES.filter(p => p.g === G.g);
    return `<div class="hub-group" style="--hue:${G.hue}"><div class="hub-head"><span class="hub-dot"></span><h3>${esc(G.title)}</h3><span class="hub-scale">${esc(G.scale)}</span><span class="hub-count">${items.length}</span></div><div class="hub-cards">${items.map(card).join('')}</div></div>`;
  }).join('');
}

// Просмотр страницы поверх главной: одна страница за раз, стрелки листают, Esc закрывает.
let order = PAGES.filter(isPage), at = -1;
function viewer() {
  let d = document.getElementById('hub-viewer');
  if (d) return d;
  d = document.createElement('dialog');
  d.id = 'hub-viewer';
  d.innerHTML = `<div class="hv-bar"><button type="button" class="hv-btn" data-go="-1" aria-label="Предыдущая страница">←</button><b id="hv-title"></b><button type="button" class="hv-btn" data-go="1" aria-label="Следующая страница">→</button><a class="hv-btn" id="hv-tab" target="_blank" rel="noopener">В отдельной вкладке</a><button type="button" class="hv-btn" data-close aria-label="Закрыть">Закрыть ✕</button></div><iframe id="hv-frame" title="Страница проекта" allowfullscreen></iframe>`;
  document.body.append(d);
  d.addEventListener('click', e => {
    if (e.target.closest('[data-close]') || e.target === d) d.close();
    const go = e.target.closest('[data-go]');
    if (go) open(order[(at + Number(go.dataset.go) + order.length) % order.length].id);
  });
  d.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' && e.altKey) open(order[(at + 1) % order.length].id);
    if (e.key === 'ArrowLeft' && e.altKey) open(order[(at - 1 + order.length) % order.length].id);
  });
  d.addEventListener('close', () => { if (!d.open) document.getElementById('hv-frame').src = 'about:blank'; });
  return d;
}
function open(id) {
  const p = PAGES.find(x => x.id === id);
  if (!p) return;
  if (!isPage(p)) { document.querySelector(p.href)?.scrollIntoView({behavior: 'smooth'}); return; }
  const d = viewer();
  at = order.indexOf(p);
  document.getElementById('hv-title').textContent = p.title;
  document.getElementById('hv-tab').href = p.href;
  const f = document.getElementById('hv-frame');
  f.src = p.href;
  try { if (!d.open) d.showModal(); } catch { location.href = p.href; return; }
  // В песочнице просмотра артефакта встроенный фрейм может не загрузиться:
  // если за 3 с в нём нет нужной страницы, открываем её обычным переходом.
  const want = new URL(p.href, location.href).pathname.split('/').pop();
  clearTimeout(open.t);
  open.t = setTimeout(() => {
    if (!d.open || at !== order.indexOf(p)) return;
    let ok = false;
    try { const w = f.contentWindow; ok = !!w && w.location.pathname.endsWith(want) && w.document.readyState !== 'loading' && !!w.document.body?.childElementCount; } catch { ok = false; }
    if (!ok) location.href = p.href;
  }, 3000);
}

// Поиск по всем страницам: кнопка «Все страницы» или клавиша /.
function palette() {
  let d = document.getElementById('hub-palette');
  if (d) return d;
  d = document.createElement('dialog');
  d.id = 'hub-palette';
  d.innerHTML = `<label for="hp-q" class="hp-label">Перейти к странице</label><input id="hp-q" type="search" placeholder="Сатурн, атмосфера, Рио…" autocomplete="off"><div id="hp-list" role="listbox"></div><p class="hp-hint">Enter открывает, Esc закрывает</p>`;
  document.body.append(d);
  const q = d.querySelector('#hp-q'), list = d.querySelector('#hp-list');
  const draw = () => {
    const s = q.value.trim().toLowerCase();
    const hits = PAGES.filter(p => !s || (p.title + ' ' + p.note).toLowerCase().includes(s));
    list.innerHTML = hits.map((p, i) => `<button type="button" class="hp-item${i ? '' : ' on'}" data-id="${p.id}" role="option"><b>${esc(p.title)}</b><small>${esc(p.note)}</small></button>`).join('') || '<p class="hp-hint">Ничего не нашлось</p>';
  };
  q.addEventListener('input', draw);
  q.addEventListener('keydown', e => { if (e.key === 'Enter') { const b = list.querySelector('.hp-item'); if (b) { d.close(); open(b.dataset.id); } } });
  list.addEventListener('click', e => { const b = e.target.closest('.hp-item'); if (b) { d.close(); open(b.dataset.id); } });
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  d._draw = draw;
  return d;
}
function showPalette() { const d = palette(); d._draw(); d.showModal(); d.querySelector('#hp-q').select(); }

document.addEventListener('click', e => {
  const a = e.target.closest('.hub-card, [data-hub-open]');
  if (a) { e.preventDefault(); open(a.dataset.id || a.dataset.hubOpen); return; }
  if (e.target.closest('[data-hub-search]')) showPalette();
});
document.addEventListener('keydown', e => {
  if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '') && !document.querySelector('dialog[open]')) { e.preventDefault(); showPalette(); }
});

render();
