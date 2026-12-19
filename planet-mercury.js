// Меркурий: орбита Кеплера, вращение 3:2, прецессия перигелия ОТО и
// теплопроводность реголита. Чистое ядро расчётов сверху, сцена и DOM ниже.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const DAY = 86400, SIGMA = 5.670374e-8, DEG = Math.PI / 180, ARCSEC = DEG / 3600;

// ---------- pure core ----------

// Mean anomaly → eccentric anomaly, true anomaly, distance in units of a.
function kepler(M, e) {
  let E = M + e * Math.sin(M);
  for (let i = 0; i < 8; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
  return { E, nu, r: 1 - e * Math.cos(E) };
}

// Schwarzschild perihelion advance per orbit, radians: 6πGM/(c²a(1−e²)).
const precessionPerOrbit = (gm, c, a, e) => 6 * Math.PI * gm / (c * c * a * (1 - e * e));

const solarDay = (rot, orb) => 1 / (1 / rot - 1 / orb);

// dν/dt of a Kepler orbit, rad/day.
const nuRate = (nu, e, P) => (2 * Math.PI / P) * (1 + e * Math.cos(nu)) ** 2 / (1 - e * e) ** 1.5;

// Surface temperature of a regolith column over solar days: ρc ∂T/∂t = ∂z(k ∂zT),
// top: εσT⁴ = F + k ∂zT (linearised per step), bottom: geothermal flux.
// Backward Euler with a Thomas solve; forcing (r, ν, θ per step) is shared by all columns.
function regolith(P, forcing, lat, lon, days = 3) {
  const { density: rho, heat: c, inertia, eps, albedo, lum, geo } = P;
  const k = inertia * inertia / (rho * c);
  const nz = 40, z = Array.from({ length: nz }, (_, i) => 2e-4 * (1.2 ** i - 1) / 0.2);
  const N = forcing.n, dt = forcing.dt, T = new Float64Array(nz).fill(250);
  const lo = new Float64Array(nz), di = new Float64Array(nz), up = new Float64Array(nz), rh = new Float64Array(nz);
  const out = new Float32Array(N), cl = Math.cos(lat);
  for (let s = 0; s < days * N; s++) {
    const j = s % N, r = forcing.r[j];
    const ha = forcing.theta[j] - forcing.nu[j] + lon;
    const F = (1 - albedo) * lum / (4 * Math.PI * r * r) * Math.max(0, cl * Math.cos(ha));
    const T0 = T[0], h0 = z[1] - z[0], C0 = rho * c * h0 / 2 / dt, rad = eps * SIGMA * T0 ** 4;
    lo[0] = 0; di[0] = C0 + 4 * rad / T0 + k / h0; up[0] = -k / h0; rh[0] = C0 * T0 + F + 3 * rad;
    for (let i = 1; i < nz - 1; i++) {
      const h1 = z[i] - z[i - 1], h2 = z[i + 1] - z[i], C = rho * c * (h1 + h2) / 2 / dt;
      lo[i] = -k / h1; up[i] = -k / h2; di[i] = C + k / h1 + k / h2; rh[i] = C * T[i];
    }
    const i = nz - 1, h1 = z[i] - z[i - 1], C = rho * c * h1 / 2 / dt;
    lo[i] = -k / h1; di[i] = C + k / h1; up[i] = 0; rh[i] = C * T[i] + geo;
    for (let q = 1; q < nz; q++) { const m = lo[q] / di[q - 1]; di[q] -= m * up[q - 1]; rh[q] -= m * rh[q - 1]; }
    T[nz - 1] = rh[nz - 1] / di[nz - 1];
    for (let q = nz - 2; q >= 0; q--) T[q] = (rh[q] - up[q] * T[q + 1]) / di[q];
    if (s >= (days - 1) * N) out[j] = T[0];
  }
  return out;
}

// Orbit state over one solar day sampled in n steps, starting at perihelion.
function dayForcing(p, n) {
  const Psol = solarDay(p.rotation_days, p.orbit_days), dt = Psol * DAY / n;
  const a = p.a_au * p.au_km * 1e3, f = { n, dt, r: new Float64Array(n), nu: new Float64Array(n), theta: new Float64Array(n) };
  for (let j = 0; j < n; j++) {
    const t = (j + 1) * Psol / n, k = kepler(2 * Math.PI * t / p.orbit_days, p.e);
    f.r[j] = a * k.r; f.nu[j] = k.nu; f.theta[j] = 2 * Math.PI * t / p.rotation_days;
  }
  return f;
}

// ---------- shell ----------

const $ = (id) => document.getElementById(id);
const fmt = (x, d = 0) => x.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });

const p = await (await fetch('planet-data/mercury/params.json')).json();
const reg = { density: p.regolith.density_kg_m3, heat: p.regolith.heat_capacity_j_kg_k, inertia: p.regolith.thermal_inertia, eps: p.emissivity, albedo: p.bond_albedo, lum: p.solar_luminosity_w, geo: p.regolith.geothermal_w_m2 };
const Psol = solarDay(p.rotation_days, p.orbit_days);
const aM = p.a_au * p.au_km;
const dPhi = precessionPerOrbit(p.gm_sun_km3_s2, p.c_km_s, aM, p.e);
const perCentury = dPhi * 36525 / p.orbit_days / ARCSEC;

// Temperature map: 36 longitudes × 9 latitudes (5°…85°, mirrored south), 720 steps per solar day.
const NS = 720, NLON = 36, NLAT = 9;
const forcing = dayForcing(p, NS);
const t0 = performance.now();
const cols = [];
for (let a = 0; a < NLAT; a++) for (let b = 0; b < NLON; b++)
  cols.push(regolith(reg, forcing, (5 + 10 * a) * DEG, 2 * Math.PI * ((b + 0.5) / NLON - 0.5)));
const hot = regolith(reg, forcing, 0, 0), warm = regolith(reg, forcing, 0, 90 * DEG);
const tModel = performance.now() - t0;

const Tmin = Math.min(...hot, ...warm), Tmax = Math.max(...hot), TwarmMax = Math.max(...warm);
const rPeri = p.a_au * (1 - p.e), rApo = p.a_au * (1 + p.e);
const flux = (rau) => p.solar_luminosity_w / (4 * Math.PI * (rau * p.au_km * 1e3) ** 2);
const Teq = (rau) => ((1 - p.bond_albedo) * flux(rau) / (p.emissivity * SIGMA)) ** 0.25;

// Sun's apparent motion across one solar day.
const omega = 360 / p.rotation_days;
const sunRate = Array.from({ length: NS }, (_, j) => [(j + 1) * Psol / NS, omega - nuRate(forcing.nu[j], p.e, p.orbit_days) / DEG]);
// Two perihelion passages per solar day; days of retrograde Sun per passage.
const backDays = sunRate.filter(([, v]) => v < 0).length * Psol / NS / 2;

// ---------- figures ----------
const figs = [
  [fmt(Psol, 2) + ' сут', 'солнечные сутки = 2 оборота по орбите'],
  [fmt(perCentury, 2) + '″', 'прецессия перигелия ОТО за столетие'],
  [fmt(Tmax) + ' K', 'максимум на горячем полюсе, модель'],
  [fmt(Tmin) + ' K', 'минимум ночью на экваторе, модель'],
  [fmt(rPeri, 3) + '–' + fmt(rApo, 3), 'расстояние до Солнца, а. е.'],
  [fmt(flux(rPeri) / flux(rApo), 2) + '×', 'перигелий ярче афелия'],
];
$('figs').innerHTML = figs.map(([a, b]) => `<div class="fig"><strong>${a}</strong><span>${b}</span></div>`).join('');

// ---------- equations ----------
const eqs = [
  ['M = E - e\\sin E,\\qquad r = a(1 - e\\cos E),\\qquad \\tan\\tfrac{\\nu}{2} = \\sqrt{\\tfrac{1+e}{1-e}}\\,\\tan\\tfrac{E}{2}',
    `Уравнение Кеплера, решается итерациями Ньютона каждый кадр. e = ${fmt(p.e, 5)}, a = ${fmt(p.a_au, 5)} а. е.`, 1],
  ['\\frac{P_\\text{rot}}{P_\\text{orb}} = \\frac{2}{3},\\qquad P_\\odot = \\Bigl(\\frac{1}{P_\\text{rot}} - \\frac{1}{P_\\text{orb}}\\Bigr)^{-1} = ' + fmt(Psol, 2).replace(',', '{,}') + '\\ \\text{сут}',
    `Резонанс спин-орбита: ${fmt(p.rotation_days, 4)} / ${fmt(p.orbit_days, 4)} = ${fmt(p.rotation_days / p.orbit_days, 4)}. Солнечные сутки равны двум годам Меркурия.`, 1],
  ['\\Delta\\varphi = \\frac{6\\pi G M_\\odot}{c^2 a (1-e^2)} = ' + fmt(dPhi / ARCSEC, 4).replace(',', '{,}') + '\'\'\\ \\text{за оборот} \\;\\Rightarrow\\; ' + fmt(perCentury, 2).replace(',', '{,}') + '\'\'\\ \\text{за столетие}',
    `Прецессия перигелия по ОТО. Наблюдаемые ${fmt(p.observed.perihelion_total_arcsec_century, 1)}″ за столетие складываются из ${fmt(p.observed.perihelion_planets_arcsec_century, 1)}″ от притяжения планет и 43″ от ОТО.`, 1],
  ['\\ddot{\\mathbf r}_\\text{1PN} = \\frac{GM_\\odot}{c^2 r^3}\\Bigl[\\Bigl(\\frac{4GM_\\odot}{r} - v^2\\Bigr)\\mathbf r + 4(\\mathbf r\\cdot\\mathbf v)\\,\\mathbf v\\Bigr]',
    'Поправка 1PN в интеграторе Studio (<code>nbody.rs</code>, функция <code>schwarzschild</code>). Тест <code>relativity_advances_mercury_perihelion</code> получает из неё 42,98 ± 0,1″ за столетие, как и формула выше.', 1],
  ['\\rho c\\,\\frac{\\partial T}{\\partial t} = \\frac{\\partial}{\\partial z}\\Bigl(k\\frac{\\partial T}{\\partial z}\\Bigr),\\qquad \\varepsilon\\sigma T_0^4 = (1-A)\\frac{L_\\odot}{4\\pi r^2}\\max(0,\\cos\\varphi\\cos h) + k\\frac{\\partial T}{\\partial z}\\Big|_0',
    `Теплопроводность реголита. Тепловая инерция √(kρc) = ${p.regolith.thermal_inertia}, A = ${fmt(p.bond_albedo, 3)}, ε = ${fmt(p.emissivity, 2)}. Часовой угол h = θ − ν + λ. Счёт 326 колонок занял ${fmt(tModel)} мс.`, 1],
  ['T_\\text{ss} = \\Bigl[\\frac{(1-A)L_\\odot}{4\\pi r^2\\,\\varepsilon\\sigma}\\Bigr]^{1/4} = ' + fmt(Teq(rPeri)) + '\\ \\text{K (перигелий)},\\ ' + fmt(Teq(rApo)) + '\\ \\text{K (афелий)}',
    `Мгновенное лучистое равновесие в подсолнечной точке. Модель с теплопроводностью даёт ${fmt(Tmax)} K на горячем полюсе и ${fmt(TwarmMax)} K на тёплом.`, 1],
  ['\\dot h = \\omega_\\text{rot} - \\dot\\nu,\\qquad \\dot\\nu = n\\,\\frac{(1+e\\cos\\nu)^2}{(1-e^2)^{3/2}}',
    `В перигелии ν̇ = ${fmt(nuRate(0, p.e, p.orbit_days) / DEG, 2)}°/сут больше скорости вращения ${fmt(omega, 2)}°/сут. Солнце идёт по небу назад около ${fmt(backDays, 0)} суток за каждый проход перигелия.`, 1],
];
$('eqs').innerHTML = eqs.map(([tex, text]) => `<div class="eq"><div class="k" data-tex="${tex.replace(/"/g, '&quot;')}"></div><p><span class="tag calc">рассчитано</span>${text}</p></div>`).join('');
document.querySelectorAll('[data-tex]').forEach((el) => {
  try { katex.render(el.dataset.tex, el, { displayMode: true, throwOnError: false }); } catch { el.textContent = el.dataset.tex; }
});

// ---------- charts ----------
function lineChart(box, series, { ylo, yhi, zero, unit }) {
  const svg = box.querySelector('svg'), tip = $('tip');
  const draw = () => {
    const W = svg.clientWidth, H = svg.clientHeight, L = 44, R = 10, Tp = 8, B = 26;
    const xs = series[0].pts.map((q) => q[0]), x0 = xs[0], x1 = xs[xs.length - 1];
    const X = (x) => L + (x - x0) / (x1 - x0) * (W - L - R), Y = (y) => Tp + (yhi - y) / (yhi - ylo) * (H - Tp - B);
    const step = (yhi - ylo) / 4, ticks = [0, 1, 2, 3, 4].map((i) => ylo + i * step);
    const xt = [0, 44, 88, 132, 176].filter((v) => v <= x1);
    let s = ticks.map((t) => `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="#2c2a33"/><text x="${L - 6}" y="${Y(t) + 4}" fill="#a8a4b3" font-size="12" text-anchor="end">${fmt(t)}</text>`).join('');
    s += xt.map((t) => `<text x="${X(t)}" y="${H - 6}" fill="#a8a4b3" font-size="12" text-anchor="middle">${t}</text>`).join('');
    if (zero) s += `<line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" stroke="#6b6777"/>`;
    s += series.map((q) => `<polyline fill="none" stroke="${q.color}" stroke-width="2" stroke-linejoin="round" points="${q.pts.map(([x, y]) => X(x).toFixed(1) + ',' + Y(y).toFixed(1)).join(' ')}"/>`).join('');
    s += `<text x="${W - R}" y="${H - 6}" fill="#a8a4b3" font-size="12" text-anchor="end">сут</text><line id="${box.id}x" y1="${Tp}" y2="${H - B}" stroke="#ece9f1" stroke-opacity=".5" visibility="hidden"/>`;
    svg.innerHTML = s;
    svg.onpointermove = (ev) => {
      const rc = svg.getBoundingClientRect(), x = x0 + (ev.clientX - rc.left - L) / (W - L - R) * (x1 - x0);
      if (x < x0 || x > x1) return svg.onpointerleave();
      const i = Math.min(xs.length - 1, Math.max(0, Math.round((x - x0) / (x1 - x0) * (xs.length - 1))));
      const ln = svg.querySelector('line[id]'); ln.setAttribute('x1', X(xs[i])); ln.setAttribute('x2', X(xs[i])); ln.setAttribute('visibility', 'visible');
      tip.style.display = 'block';
      tip.textContent = `${fmt(xs[i], 1)} сут · ` + series.map((q) => `${q.name} ${fmt(q.pts[i][1], 1)} ${unit}`).join(' · ');
      tip.style.left = (Math.min(innerWidth - tip.offsetWidth - 8, ev.clientX + 12) + scrollX) + 'px'; tip.style.top = (ev.clientY + scrollY - 34) + 'px';
    };
    svg.onpointerleave = () => { tip.style.display = 'none'; const ln = svg.querySelector('line[id]'); if (ln) ln.setAttribute('visibility', 'hidden'); };
  };
  const ro = new ResizeObserver(draw); ro.observe(svg);
}
$('tip').style.position = 'absolute';
const days = (j) => (j + 1) * Psol / NS;
lineChart($('cT'), [
  { name: '0°', color: '#e76624', pts: Array.from(hot, (T, j) => [days(j), T]) },
  { name: '90°', color: '#338ced', pts: Array.from(warm, (T, j) => [days(j), T]) },
], { ylo: 0, yhi: 800, unit: 'K' });
lineChart($('cS'), [{ name: 'ḣ', color: '#338ced', pts: sunRate }], { ylo: -2, yhi: 6, zero: true, unit: '°/сут' });

// ---------- scene ----------
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 2000);
camera.position.set(0, 21, 25);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;

const SCALE = 12 / p.a_au; // scene units per au
// stars (stylised background)
{
  const n = 1500, g = new THREE.BufferGeometry(), v = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const u = Math.random() * 2 - 1, f = Math.random() * 2 * Math.PI, s = Math.sqrt(1 - u * u); v.set([600 * s * Math.cos(f), 600 * u, 600 * s * Math.sin(f)], 3 * i); }
  g.setAttribute('position', new THREE.BufferAttribute(v, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9a96a8, size: 1.2, sizeAttenuation: false })));
}
// Sun
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, '#fff7e0'); g.addColorStop(0.2, '#ffd27a'); g.addColorStop(0.5, 'rgba(255,150,50,.25)'); g.addColorStop(1, 'rgba(255,120,40,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const sun = new THREE.Mesh(new THREE.SphereGeometry(0.9, 48, 24), new THREE.MeshBasicMaterial({ color: 0xffe2a0 }));
scene.add(sun);
const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false }));
glow.scale.setScalar(6); scene.add(glow);

// orbit ellipse, perihelion marker and rosette trail
const orbit = new THREE.Group(); scene.add(orbit);
{
  const pts = [];
  for (let i = 0; i <= 256; i++) { const E = i / 256 * 2 * Math.PI; pts.push(new THREE.Vector3(p.a_au * (Math.cos(E) - p.e) * SCALE, 0, -p.a_au * Math.sqrt(1 - p.e * p.e) * Math.sin(E) * SCALE)); }
  orbit.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x8a86a0, transparent: true, opacity: 0.6 })));
  orbit.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(rPeri * SCALE, 0, 0)]), new THREE.LineBasicMaterial({ color: 0xffb35c })));
}
const TRAIL = 6000, trailPos = new Float32Array(TRAIL * 3), trailGeo = new THREE.BufferGeometry();
trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3)); trailGeo.setDrawRange(0, 0);
scene.add(new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0x338ced, transparent: true, opacity: 0.55 })));
let trailN = 0;

// Mercury
const loader = new THREE.TextureLoader();
const surf = loader.load('planet-data/mercury/surface.jpg'); surf.colorSpace = THREE.SRGBColorSpace; surf.anisotropy = 8;
const tData = new Uint8Array(NLON * NLAT * 2 * 4);
const tTex = new THREE.DataTexture(tData, NLON, NLAT * 2, THREE.RGBAFormat);
tTex.magFilter = tTex.minFilter = THREE.LinearFilter; tTex.wrapS = THREE.RepeatWrapping;
const mat = new THREE.ShaderMaterial({
  uniforms: { map: { value: surf }, temp: { value: tTex }, mode: { value: 0 }, sunPos: { value: new THREE.Vector3() } },
  vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vW;
    void main(){ vUv=uv; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform sampler2D map; uniform sampler2D temp; uniform float mode; uniform vec3 sunPos;
    varying vec2 vUv; varying vec3 vN; varying vec3 vW;
    vec3 ramp(float x){ // 80 K → 720 K
      vec3 c[7]; c[0]=vec3(.106,.122,.420); c[1]=vec3(.184,.384,.788); c[2]=vec3(.247,.690,.784); c[3]=vec3(.949,.827,.353); c[4]=vec3(.949,.541,.173); c[5]=vec3(.776,.184,.110); c[6]=vec3(1.,.949,.816);
      x=clamp(x,0.,1.)*6.; int i=int(min(floor(x),5.)); float f=x-float(i);
      vec3 a=c[0],b=c[1]; for(int k=0;k<6;k++){ if(k==i){ a=c[k]; b=c[k+1]; } } return mix(a,b,f); }
    void main(){
      vec3 base=texture2D(map,vUv).rgb; vec3 L=normalize(sunPos-vW); float d=max(dot(normalize(vN),L),0.);
      vec3 lit=base*(0.04+1.15*d);
      float T=texture2D(temp,vec2(vUv.x,vUv.y)).r*700.+50.;
      vec3 tc=ramp((T-80.)/640.)*(0.55+0.6*dot(base,vec3(.33)));
      vec3 col=mix(lit,tc,mode);
      gl_FragColor=vec4(pow(col,vec3(1./2.2)),1.);
    }`,
});
const R0 = 0.5;
const mercury = new THREE.Mesh(new THREE.SphereGeometry(R0, 96, 48), mat);
scene.add(mercury);
const needle = new THREE.Group();
{
  const m = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.35, 8), m); shaft.rotation.z = -Math.PI / 2; shaft.position.x = R0 + 0.17;
  const tipc = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.12, 12), m); tipc.rotation.z = -Math.PI / 2; tipc.position.x = R0 + 0.4;
  needle.add(shaft, tipc);
}
mercury.add(needle);

// ---------- state ----------
const st = { t: 0, playing: true, speed: 8, precLog: 5, view: 'orbit', layer: 0, lastIdx: -1 };
const setPressed = (on, off) => { $(on).setAttribute('aria-pressed', 'true'); $(off).setAttribute('aria-pressed', 'false'); };
$('vOrbit').onclick = () => { st.view = 'orbit'; setPressed('vOrbit', 'vGlobe'); camera.position.set(0, 21, 25); controls.target.set(0, 0, 0); $('note').textContent = 'Размеры Солнца и планеты увеличены, расстояния в масштабе орбиты.'; };
$('vGlobe').onclick = () => { st.view = 'globe'; setPressed('vGlobe', 'vOrbit'); const q = mercury.position; controls.target.copy(q); camera.position.set(q.x + 1.2, q.y + 0.5, q.z + 1.2); $('note').textContent = 'Вид на шар. Красная игла — долгота 0°, горячий полюс.'; };
$('lTex').onclick = () => { st.layer = 0; setPressed('lTex', 'lTemp'); $('scale').hidden = true; };
$('lTemp').onclick = () => { st.layer = 1; setPressed('lTemp', 'lTex'); $('scale').hidden = false; };
const readSpeed = () => { st.speed = +$('spd').value; $('spdOut').textContent = fmt(st.speed, 1) + ' сут/с'; };
const readPrec = () => { st.precLog = +$('prec').value; $('precOut').textContent = '×' + (st.precLog < 0.05 ? '1 (реально)' : '10^' + fmt(st.precLog, 1)); };
$('spd').oninput = readSpeed; $('prec').oninput = () => { readPrec(); trailN = 0; };
readSpeed(); readPrec();
$('play').onclick = () => { st.playing = !st.playing; $('play').textContent = st.playing ? 'Пауза' : 'Пуск'; $('play').setAttribute('aria-pressed', String(st.playing)); };
$('reset').onclick = () => { st.t = 0; st.varpi = 0; trailN = 0; };
st.varpi = 0; // accumulated perihelion shift on screen, radians

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas);

const varpi0 = 0; // the scene's x axis points to the J2000 perihelion
let last = performance.now();
const prevPos = new THREE.Vector3();
function frame(now) {
  const dts = Math.min(0.1, (now - last) / 1000); last = now;
  const dtd = st.playing ? st.speed * dts : 0;
  st.t += dtd;
  st.varpi += dPhi * (st.precLog < 0.05 ? 1 : 10 ** st.precLog) * dtd / p.orbit_days;
  const k = kepler(2 * Math.PI * st.t / p.orbit_days, p.e);
  const az = varpi0 + st.varpi + k.nu, rr = p.a_au * k.r * SCALE;
  prevPos.copy(mercury.position);
  mercury.position.set(rr * Math.cos(az), 0, -rr * Math.sin(az));
  const theta = 2 * Math.PI * st.t / p.rotation_days;
  mercury.rotation.y = varpi0 + st.varpi + Math.PI + theta;
  orbit.rotation.y = st.varpi;
  mat.uniforms.sunPos.value.set(0, 0, 0);
  mat.uniforms.mode.value = st.layer;
  // temperature texture for the current phase of the solar day
  const idx = Math.floor((((st.t % Psol) + Psol) % Psol) / Psol * NS) % NS;
  if (idx !== st.lastIdx) {
    st.lastIdx = idx;
    for (let a = 0; a < NLAT; a++) for (let b = 0; b < NLON; b++) {
      const v = Math.max(0, Math.min(255, Math.round((cols[a * NLON + b][(idx + NS - 1) % NS] - 50) / 700 * 255)));
      const north = (NLAT + a) * NLON + b, south = (NLAT - 1 - a) * NLON + b;
      tData[4 * north] = tData[4 * south] = v;
    }
    tTex.needsUpdate = true;
  }
  if (dtd > 0) {
    if (trailN < TRAIL) trailN++; else trailPos.copyWithin(0, 3);
    trailPos.set([mercury.position.x, 0, mercury.position.z], 3 * (trailN - 1));
    trailGeo.attributes.position.needsUpdate = true; trailGeo.setDrawRange(0, trailN);
  }
  if (st.view === 'globe') { const d = mercury.position.clone().sub(prevPos); camera.position.add(d); controls.target.copy(mercury.position); }
  controls.update();
  glow.material.rotation = 0;
  const orbits = st.t / p.orbit_days, turns = st.t / p.rotation_days;
  const shownArc = st.varpi / ARCSEC, realArc = dPhi * orbits / ARCSEC;
  $('hud').textContent =
    `t = ${fmt(st.t, 1)} сут\n` +
    `оборотов по орбите ${fmt(orbits, 2)}\n` +
    `оборотов вокруг оси ${fmt(turns, 2)}  (3:2)\n` +
    `r = ${fmt(p.a_au * k.r, 3)} а. е.\n` +
    `местное время на 0°: ${fmt(((((theta - k.nu) / (2 * Math.PI) + 0.5) % 1 + 1) % 1) * 24, 1)} ч\n` +
    `сдвиг перигелия: ${shownArc > 3600 ? fmt(shownArc / 3600, 1) + '°' : fmt(shownArc, 2) + '″'}\n` +
    `(реально ${fmt(realArc, 3)}″)`;
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
