// Уран: сезоны «на боку», кольца и спутники. Рассчитано: направление на Солнце
// (орбита интегратора Studio), подсолнечная широта, инсоляция, GM по III закону
// Кеплера, прецессия от J2. Стилизация: ширина узких колец, размеры тел, фазы.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const DEG = Math.PI / 180, S0 = 1361, OBL = 23.4392911 * DEG, J2000_YEAR = 2000.0;
const [P, ORBIT] = await Promise.all([
  fetch('planet-data/uranus/uranus.json').then((r) => r.json()),
  fetch('planet-data/uranus/orbit.json').then((r) => r.json()),
]);
const R = P.R_eq_km;

// ---------- pure core: vectors, orbit, seasons ----------
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// IAU pole (equatorial J2000) → ecliptic J2000 unit vector.
function poleEcliptic(ra, dec) {
  const [a, d] = [ra * DEG, dec * DEG];
  const x = Math.cos(d) * Math.cos(a), y = Math.cos(d) * Math.sin(a), z = Math.sin(d);
  return [x, y * Math.cos(OBL) + z * Math.sin(OBL), -y * Math.sin(OBL) + z * Math.cos(OBL)];
}
const POLE = poleEcliptic(P.pole_ra, P.pole_dec);
// Heliocentric position at decimal year (linear interpolation of yearly anchors).
function helio(year, track = ORBIT.uranus) {
  const k = Math.min(359.999, Math.max(0, year - J2000_YEAR + 180));
  const i = Math.floor(k), f = k - i, a = track[i], b = track[i + 1];
  return [0, 1, 2].map((j) => a[j] + f * (b[j] - a[j]));
}
function season(year) {
  const r = helio(year), d = Math.hypot(...r);
  const s = r.map((x) => -x / d);
  return { r: d, s, delta: Math.asin(dot(POLE, s)) };
}
// Daily-mean top-of-atmosphere insolation, W/m².
function insolation(phi, delta, r) {
  const t = -Math.tan(phi) * Math.tan(delta);
  const h0 = t >= 1 ? 0 : t <= -1 ? Math.PI : Math.acos(t);
  return Math.max(0, S0 / (Math.PI * r * r) * (h0 * Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.sin(h0)));
}
// Orbit normal from consecutive yearly positions; obliquity is measured from the
// orbit plane (not the ecliptic) and from the right-hand spin pole −p̂.
const ORBIT_N = norm(ORBIT.uranus.slice(0, -1).reduce((n, r, i) => cross(r, ORBIT.uranus[i + 1]).map((x, k) => n[k] + x), [0, 0, 0]));
const obliquity = Math.acos(-dot(POLE, ORBIT_N)) / DEG;
// Equinoxes (δ crosses 0) and solstices (|δ| extrema) on 1820–2180.
function events() {
  const out = [];
  let prev = season(1820).delta, prevD = 0;
  for (let y = 1820.05; y <= 2179.9; y += 0.05) {
    const d = season(y).delta, dd = d - prev;
    if (prev * d < 0) out.push({ year: y - 0.05 * d / (d - prev), kind: d > 0 ? 'равноденствие (С)' : 'равноденствие (Ю)' });
    if (prevD * dd < 0) out.push({ year: y - 0.05, kind: prev > 0 ? 'солнцестояние, лето на С' : 'солнцестояние, лето на Ю', delta: prev });
    prev = d; prevD = dd;
  }
  return out;
}
const EVENTS = events();
const GM_SYS = P.GM_km3s2 + P.GM_moons_km3s2.reduce((a, b) => a + b, 0);
const kepGM = (m) => 4 * Math.PI ** 2 * m.a_km ** 3 / (m.period_d * 86400) ** 2;
const nodePeriod = (a_km, inc = 0) => { // days
  const n = Math.sqrt(P.GM_km3s2 / a_km ** 3);
  return 2 * Math.PI / (1.5 * n * P.J2 * (R / a_km) ** 2 * Math.cos(inc * DEG)) / 86400;
};
const fmt = (x, d = 0) => x.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });
const yearOf = (y) => { const Y = Math.floor(y), m = Math.floor((y - Y) * 12); return `${['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'][m]} ${Y}`; };

// ---------- shell: 3D scene ----------
const stage = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 5000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.minDistance = 1.6; controls.maxDistance = 400;
const V = (e) => new THREE.Vector3(e[0], e[2], -e[1]); // ecliptic → three (y = ecliptic north)

// stars
{
  const g = new THREE.BufferGeometry(), n = 2500, pos = new Float32Array(n * 3);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) {
    const u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    pos.set([1500 * s * Math.cos(t), 1500 * u, 1500 * s * Math.sin(t)], i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x8899aa, size: 1.3, sizeAttenuation: false })));
}
scene.add(new THREE.AmbientLight(0x223344, 0.35));
const sunLight = new THREE.DirectionalLight(0xffffff, 3.2);
scene.add(sunLight, sunLight.target);
const sunSprite = new THREE.Mesh(new THREE.SphereGeometry(4, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff2c0 }));
scene.add(sunSprite);

// Equatorial frame: local +Y = IAU north pole.
const poleV = V(POLE).normalize();
const qAlign = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), poleV);
const eq = new THREE.Group(); eq.quaternion.copy(qAlign); scene.add(eq);

const tex = await new THREE.TextureLoader().loadAsync('planet-data/uranus/texture.jpg');
tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
const planet = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 }));
planet.scale.y = 1 - 0.0229; // flattening 1 − R_pol/R_eq (24973/25559)
eq.add(planet);
document.getElementById('loading').remove();

// axis + equator
const axisGroup = new THREE.Group(); eq.add(axisGroup);
axisGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -1.9, 0), new THREE.Vector3(0, 1.9, 0)]), new THREE.LineBasicMaterial({ color: 0x9fe6ff })));
{
  const pts = []; for (let i = 0; i <= 128; i++) { const a = i / 128 * Math.PI * 2; pts.push(new THREE.Vector3(1.004 * Math.cos(a), 0, 1.004 * Math.sin(a))); }
  axisGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x9fe6ff, transparent: true, opacity: 0.6 })));
}
// ecliptic normal for comparison
const eclArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 0), 2.2, 0xffd27f, 0.12, 0.06);
scene.add(eclArrow);

// rings
const ringGroup = new THREE.Group(); eq.add(ringGroup);
const ringMats = [];
for (const r of P.rings) {
  const w = r.dust ? r.w_km : Math.max(r.w_km, 120);
  const geo = new THREE.RingGeometry((r.r_km - w / 2) / R, (r.r_km + w / 2) / R, 256, 1);
  const mat = new THREE.MeshLambertMaterial({ color: r.dust ? 0x6a7f8f : 0x3a3633, side: THREE.DoubleSide, transparent: true, opacity: r.dust ? 0.12 : r.name === 'ε' ? 0.95 : 0.8, depthWrite: false });
  mat.userData.base = new THREE.Color(mat.color);
  const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; ringGroup.add(m); ringMats.push(mat);
}

// moons
const moonGroup = new THREE.Group(), orbitGroup = new THREE.Group(); eq.add(moonGroup, orbitGroup);
const moons = P.moons.map((m, i) => {
  const a = m.a_km / R, tilt = new THREE.Group(); tilt.rotation.x = m.i_deg * DEG;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(6 * m.r_km / R, 24, 16), new THREE.MeshStandardMaterial({ color: m.color, roughness: 1 }));
  tilt.add(mesh); moonGroup.add(tilt);
  const pts = []; for (let k = 0; k <= 180; k++) { const t = k / 180 * Math.PI * 2; pts.push(new THREE.Vector3(a * Math.cos(t), 0, -a * Math.sin(t))); }
  const ol = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x5f8f9f, transparent: true, opacity: 0.45 }));
  ol.rotation.x = m.i_deg * DEG; orbitGroup.add(ol);
  return { ...m, a, mesh, phase0: 2.4 * i + 0.3 };
});

// labels
const labels = [];
function label(html, obj, offset = new THREE.Vector3()) {
  const el = document.createElement('div'); el.className = 'label'; el.innerHTML = html; stage.append(el);
  labels.push({ el, obj, offset }); return el;
}
moons.forEach((m) => label(m.name, m.mesh));
const ringEps = new THREE.Object3D(); ringEps.position.set(P.rings.find((r) => r.name === 'ε').r_km / R, 0, 0); ringGroup.add(ringEps);
label('кольцо ε<small>51 149 км</small>', ringEps);
const poleTip = new THREE.Object3D(); poleTip.position.set(0, 1.95, 0); axisGroup.add(poleTip);
label('С (IAU)<small>вращение ретроградное</small>', poleTip);
label('Солнце', sunSprite);

// ---------- state & UI ----------
const $ = (id) => document.getElementById(id);
let year = +$('year').value, last = performance.now();
const setYear = (y) => { year = y; $('year').value = y.toFixed(2); };
$('year').addEventListener('input', (e) => { year = +e.target.value; drawHeatMarker(); });
$('b1986').onclick = () => setYear(1986.07);
$('b2007').onclick = () => setYear(EVENTS.find((e) => e.year > 2000 && e.kind.startsWith('равноденствие')).year);
$('b2030').onclick = () => setYear(EVENTS.find((e) => e.year > 2020 && e.kind.startsWith('солнцестояние')).year);
for (const [id, g] of [['cRings', ringGroup], ['cMoons', moonGroup], ['cOrbits', orbitGroup], ['cAxis', axisGroup]]) $(id).onchange = (e) => { g.visible = e.target.checked; if (id === 'cAxis') eclArrow.visible = e.target.checked; };
$('cLabels').onchange = (e) => labels.forEach((l) => (l.el.style.display = e.target.checked ? '' : 'none'));
const applyGain = () => ringMats.forEach((m) => m.color.copy(m.userData.base).multiplyScalar(+$('ringGain').value / 2.5));
$('ringGain').oninput = applyGain; applyGain();

function sunDir() { return V(season(year).s).normalize(); }
function view(kind) {
  const s = sunDir(), side = new THREE.Vector3().crossVectors(s, new THREE.Vector3(0, 1, 0)).normalize();
  const d = kind === 'sun' ? s.clone().multiplyScalar(9) : kind === 'side' ? side.multiplyScalar(8).addScaledVector(s, 5).addScaledVector(new THREE.Vector3(0, 1, 0), 3) : s.clone().multiplyScalar(40).add(side.multiplyScalar(30)).add(new THREE.Vector3(0, 25, 0));
  camera.position.copy(d); controls.target.set(0, 0, 0);
}
$('vSun').onclick = () => view('sun'); $('vSide').onclick = () => view('side'); $('vMoons').onclick = () => view('moons');
view('side');

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const ROT_D = Math.abs(P.rot_period_h) / 24;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const speed = +$('speed').value;
  year += speed * dt / 365.25;
  if (year > 2180) year = 1820;
  if (speed) $('year').value = year.toFixed(2);
  const days = (year - J2000_YEAR) * 365.25;
  const st = season(year), s = V(st.s).normalize();
  sunLight.position.copy(s).multiplyScalar(50); sunSprite.position.copy(s).multiplyScalar(320);
  planet.rotation.y = -2 * Math.PI * (days / ROT_D % 1); // retrograde about IAU north
  for (const m of moons) {
    const th = -2 * Math.PI * days / m.period_d + m.phase0;
    m.mesh.position.set(m.a * Math.cos(th), 0, -m.a * Math.sin(th));
  }
  const q = insolation(Math.PI / 2, st.delta, st.r), qs = insolation(-Math.PI / 2, st.delta, st.r);
  $('hud').innerHTML = `<b>${yearOf(year)}</b> · r = ${fmt(st.r, 2)} а. е.<br>подсолнечная широта <b>${fmt(st.delta / DEG, 1)}°</b><br>`
    + `поток S₀/r² = ${fmt(S0 / st.r ** 2, 2)} Вт/м²<br>северный полюс: ${q > 0 ? 'день, ' + fmt(q, 2) + ' Вт/м²' : 'полярная ночь'}<br>южный полюс: ${qs > 0 ? 'день, ' + fmt(qs, 2) + ' Вт/м²' : 'полярная ночь'}<br>наклон оси ${fmt(obliquity, 2)}°`;
  controls.update();
  renderer.render(scene, camera);
  const w = stage.clientWidth, h = stage.clientHeight, v = new THREE.Vector3();
  for (const l of labels) {
    l.obj.getWorldPosition(v); v.add(l.offset);
    const behind = v.clone().sub(camera.position).dot(camera.getWorldDirection(new THREE.Vector3())) < 0;
    v.project(camera);
    l.el.style.visibility = behind ? 'hidden' : 'visible';
    l.el.style.transform = `translate(-50%,-100%) translate(${(v.x + 1) / 2 * w}px,${(1 - v.y) / 2 * h}px)`;
  }
  if (speed && Math.floor(now / 250) !== Math.floor((now - dt * 1000) / 250)) drawHeatMarker();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- charts ----------
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function fit(cv) {
  const r = cv.getBoundingClientRect(), k = Math.min(devicePixelRatio, 2);
  cv.width = r.width * k; cv.height = r.height * k;
  const c = cv.getContext('2d'); c.setTransform(k, 0, 0, k, 0, 0); return [c, r.width, r.height];
}
const inferno = (t) => { // compact inferno approximation
  const stops = [[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]];
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)), f = x - i;
  return stops[i].map((v, j) => Math.round(v + f * (stops[i + 1][j] - v)));
};
const Y0 = 1900, Y1 = 2160;
let heatBase = null;
function drawHeat() {
  const cv = $('heat'), [c, W, H] = fit(cv), L = 46, B = 26, pw = W - L - 70, ph = H - B - 10;
  const img = c.createImageData(Math.round(pw), Math.round(ph));
  const cols = img.width, rows = img.height, qmax = 4.1;
  for (let x = 0; x < cols; x++) {
    const st = season(Y0 + (Y1 - Y0) * x / (cols - 1));
    for (let y = 0; y < rows; y++) {
      const phi = (90 - 180 * y / (rows - 1)) * DEG, [r, g, b] = inferno(insolation(phi, st.delta, st.r) / qmax);
      img.data.set([r, g, b, 255], (y * cols + x) * 4);
    }
  }
  c.fillStyle = css('--surface'); c.fillRect(0, 0, W, H);
  const off = document.createElement('canvas'); off.width = cols; off.height = rows; off.getContext('2d').putImageData(img, 0, 0);
  c.drawImage(off, L, 10, pw, ph);
  c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath();
  for (let x = 0; x <= pw; x += 2) { const d = season(Y0 + (Y1 - Y0) * x / pw).delta / DEG; c[x ? 'lineTo' : 'moveTo'](L + x, 10 + (90 - d) / 180 * ph); }
  c.stroke();
  c.fillStyle = css('--muted'); c.font = '11px ' + css('--mono');
  for (let y = Y0; y <= Y1; y += 20) { const x = L + (y - Y0) / (Y1 - Y0) * pw; c.fillText(y, x - 14, H - 8); }
  for (const lat of [90, 45, 0, -45, -90]) c.fillText((lat > 0 ? '+' : '') + lat + '°', 4, 14 + (90 - lat) / 180 * ph);
  for (let i = 0; i <= 40; i++) { const [r, g, b] = inferno(1 - i / 40); c.fillStyle = `rgb(${r},${g},${b})`; c.fillRect(W - 58, 10 + i / 41 * ph, 12, ph / 40 + 1); }
  c.fillStyle = css('--muted'); c.fillText(fmt(qmax, 1), W - 42, 18); c.fillText('0', W - 42, 10 + ph); c.fillText('Вт/м²', W - 44, 10 + ph / 2);
  for (const [y, t] of [[1986.07, 'Вояджер-2'], [2007.93, ''], [2030.3, '']]) { const x = L + (y - Y0) / (Y1 - Y0) * pw; c.fillStyle = '#9fe6ff'; c.fillRect(x - 0.5, 10, 1, 6); if (t) c.fillText(t, x + 3, 22); }
  heatBase = c.getImageData(0, 0, cv.width, cv.height);
  heatGeom = { L, pw, ph };
  drawHeatMarker();
}
let heatGeom;
function drawHeatMarker() {
  if (!heatBase) return;
  const c = $('heat').getContext('2d'); c.putImageData(heatBase, 0, 0);
  const { L, pw, ph } = heatGeom, x = L + (year - Y0) / (Y1 - Y0) * pw;
  if (year < Y0 || year > Y1) return;
  c.strokeStyle = '#9fe6ff'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x, 10); c.lineTo(x, 10 + ph); c.stroke();
}
// Annual mean over one orbit (2007.9 → +84.02 yr), monthly samples.
const ANNUAL = (() => {
  const lats = [], q = [], n = Math.round(84.02 * 12);
  for (let la = -90; la <= 90; la += 2) lats.push(la);
  const acc = lats.map(() => 0);
  for (let k = 0; k < n; k++) { const st = season(2007.9 + k / 12); lats.forEach((la, i) => (acc[i] += insolation(la * DEG, st.delta, st.r) / n)); }
  return { lats, q: acc };
})();
function drawAnnual() {
  const [c, W, H] = fit($('annual')), L = 40, B = 24, pw = W - L - 10, ph = H - B - 10, qm = Math.max(...ANNUAL.q) * 1.1;
  c.fillStyle = css('--surface'); c.fillRect(0, 0, W, H);
  c.strokeStyle = css('--line'); c.strokeRect(L, 10, pw, ph);
  c.strokeStyle = css('--accent'); c.lineWidth = 2; c.beginPath();
  ANNUAL.lats.forEach((la, i) => c[i ? 'lineTo' : 'moveTo'](L + (la + 90) / 180 * pw, 10 + ph * (1 - ANNUAL.q[i] / qm))); c.stroke();
  c.fillStyle = css('--muted'); c.font = '11px ' + css('--mono');
  for (const la of [-90, -45, 0, 45, 90]) c.fillText(la + '°', L + (la + 90) / 180 * pw - 10, H - 6);
  for (const v of [0, 0.5, 1]) c.fillText(fmt(v, 1), 6, 14 + ph * (1 - v / qm));
}
function seasonsCard() {
  const rows = EVENTS.filter((e) => e.year > 1940 && e.year < 2110).map((e) => `<tr><td class="n">${yearOf(e.year)}</td><td>${e.kind}${e.delta ? `, δ = ${fmt(e.delta / DEG, 1)}°` : ''}</td></tr>`).join('');
  const eq = EVENTS.filter((e) => e.kind.startsWith('равноденствие')).map((e) => e.year);
  const gaps = eq.slice(1).map((y, i) => y - eq[i]);
  $('seasons').innerHTML = `<b>Сезоны по орбите интегратора</b> <span class="tag calc">рассчитано</span><p class="note" style="margin:4px 0">Средний промежуток между равноденствиями ${fmt(gaps.reduce((a, b) => a + b, 0) / gaps.length, 2)} года, то есть полоборота. Сезон (от равноденствия до солнцестояния) около 21 года.</p><table>${rows}</table>`;
}
function tables() {
  const syncKm = Math.cbrt(P.GM_km3s2 * (Math.abs(P.rot_period_h) * 3600) ** 2 / (4 * Math.PI ** 2));
  $('rings').innerHTML = '<tr><th>Кольцо</th><th>Радиус, км</th><th>R / R<sub>♅</sub></th><th>Ширина, км</th><th>Период частиц, ч</th></tr>' + P.rings.map((r) => {
    const T = 2 * Math.PI * Math.sqrt(r.r_km ** 3 / P.GM_km3s2) / 3600;
    return `<tr><td>${r.name}${r.dust ? ' (пылевое)' : ''}</td><td class="n">${fmt(r.r_km)}</td><td class="n">${fmt(r.r_km / R, 3)}</td><td class="n">${fmt(r.w_km)}</td><td class="n">${fmt(T, 2)}</td></tr>`;
  }).join('') + `<tr><td colspan="5" class="note">Синхронная орбита (период частиц = сутки Урана 17,24 ч): ${fmt(syncKm)} км = ${fmt(syncKm / R, 2)} R. Все плотные кольца лежат внутри неё и обгоняют вращение планеты. <span class="tag calc">рассчитано</span></td></tr>`;
  $('moons').innerHTML = '<tr><th>Спутник</th><th>a, км</th><th>a / R</th><th>T, сут</th><th>i, °</th><th>Радиус, км</th><th>GM по Кеплеру, км³/с²</th><th>Δ от nbody.rs</th><th>Узел от J₂, лет</th></tr>' + P.moons.map((m) => {
    const g = kepGM(m);
    return `<tr><td>${m.name}</td><td class="n">${fmt(m.a_km)}</td><td class="n">${fmt(m.a_km / R, 2)}</td><td class="n">${fmt(m.period_d, 6)}</td><td class="n">${fmt(m.i_deg, 2)}</td><td class="n">${fmt(m.r_km, 1)}</td><td class="n">${fmt(g)}</td><td class="n">${fmt((g / GM_SYS - 1) * 100, 2)}%</td><td class="n">${fmt(nodePeriod(m.a_km, m.i_deg) / 365.25, 1)}</td></tr>`;
  }).join('') + `<tr><td colspan="9" class="note">GM системы в <code>nbody.rs</code>: ${fmt(GM_SYS)} км³/с² (планета ${fmt(P.GM_km3s2)} + спутники). Отличия укладываются в точность входных данных: большие полуоси JPL даны с шагом 100 км, у Миранды это ±0,04% по a и ±0,12% по a³. Поправка J₂ к среднему движению, 3/2·J₂·(R/a)², у Миранды всего ${fmt(1.5 * P.J2 * (R / P.moons[0].a_km) ** 2 * 100, 3)}%.</td></tr>`;
  $('precEps').textContent = fmt(nodePeriod(51149), 0);
}
function checks() {
  const near = (y) => EVENTS.filter((e) => e.kind.startsWith('равноденствие')).reduce((b, e) => (Math.abs(e.year - y) < Math.abs(b - y) ? e.year : b), 0);
  const eq = EVENTS.filter((e) => e.kind.startsWith('равноденствие')).map((e) => e.year), gaps = eq.slice(1).map((y, i) => y - eq[i]);
  const st = season(2026), sphere = (() => { let s = 0; const n = 720; for (let i = 0; i < n; i++) { const phi = -Math.PI / 2 + (i + 0.5) * Math.PI / n; s += insolation(phi, st.delta, st.r) * Math.cos(phi) * Math.PI / n / 2; } return s; })();
  const iq = (la) => ANNUAL.q[ANNUAL.lats.indexOf(la)];
  const list = [
    ['Наклон оси из полюса pck00011', `${fmt(obliquity, 2)}°`, Math.abs(obliquity - 97.77) < 0.05, '97,77° ± 0,05°'],
    ['Подсолнечная широта при пролёте Вояджера-2 (24.01.1986)', `${fmt(season(1986.07).delta / DEG, 1)}°`, season(1986.07).delta / DEG < -80, 'южный полюс у Солнца, < −80°'],
    ['Равноденствие 2007 года', yearOf(near(2007.9)), Math.abs(near(2007.9) - 2007.93) < 0.5, '7 декабря 2007 ± 0,5 года'],
    ['Полуоборот между равноденствиями', `${fmt(Math.min(...gaps), 1)}–${fmt(Math.max(...gaps), 1)} года`, gaps.every((g) => Math.abs(g - 42) < 2.5), '84,02 / 2 ± 2,5 (эксцентриситет 0,046)'],
    ['Баланс энергии: ∫Q̄ по сфере = S₀/(4r²)', `${fmt(sphere, 4)} / ${fmt(S0 / 4 / st.r ** 2, 4)}`, Math.abs(sphere / (S0 / 4 / st.r ** 2) - 1) < 0.003, 'отличие < 0,3%'],
    ['Полюс за оборот получает больше экватора', `${fmt(iq(90), 3)} > ${fmt(iq(0), 3)} Вт/м²`, iq(90) > iq(0), 'верно для наклона > 54°'],
    ['GM из III закона Кеплера (Оберон) против nbody.rs', `${fmt((kepGM(P.moons[4]) / GM_SYS - 1) * 100, 3)}%`, Math.abs(kepGM(P.moons[4]) / GM_SYS - 1) < 0.003, 'отличие < 0,3%'],
  ];
  $('checks').innerHTML = '<tr><th>Проверка</th><th>Значение</th><th>Критерий</th><th>Итог</th></tr>' + list.map(([n, v, ok, c]) => `<tr><td>${n}</td><td class="n">${v}</td><td class="note">${c}</td><td><span class="st ${ok ? 'ok' : 'no'}">${ok ? 'пройдена' : 'не пройдена'}</span></td></tr>`).join('');
}
function renderTex() {
  if (!window.katex) return setTimeout(renderTex, 100);
  document.querySelectorAll('[data-tex]').forEach((el) => katex.render(el.dataset.tex, el, { displayMode: true, throwOnError: false }));
}
drawHeat(); drawAnnual(); seasonsCard(); tables(); checks(); renderTex();
addEventListener('resize', () => { drawHeat(); drawAnnual(); });
window.__uranus = { season, insolation, EVENTS, obliquity };
