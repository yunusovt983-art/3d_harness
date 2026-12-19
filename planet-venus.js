// Венера: радиационный баланс, адиабата и гидростатика (сверка с VIRA),
// ретроградное вращение, суперротация облаков, рассеяние в дымке и рельеф.
// Чистое ядро расчётов сверху, сцена и DOM ниже.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const DAY = 86400, SIGMA = 5.670374e-8, RGAS = 8.314462618, DEG = Math.PI / 180;

// ---------- pure core ----------

const solarFlux = (lum, d) => lum / (4 * Math.PI * d * d);
// Effective (emission) temperature of a planet in radiative balance.
const effectiveT = (S, A) => (S * (1 - A) / (4 * SIGMA)) ** 0.25;
// Radiative-convective estimate: adiabat g/cp from the emission level down.
const surfaceT = (Te, g, cp, ze) => Te + g / cp * ze;
// Grey Eddington atmosphere: optical depth that gives Ts.
const greyTau = (Ts, Te) => 4 / 3 * ((Ts / Te) ** 4 - 1);
// Surface pressure of a thin atmosphere of mass M.
const surfaceP = (M, g, R) => M * g / (4 * Math.PI * R * R);
// Solar day for signed sidereal periods (negative = retrograde).
const solarDay = (rot, orb) => 1 / Math.abs(1 / rot - 1 / orb);

const lerpTable = (xs, ys, x) => {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) { const f = (x - xs[i - 1]) / (xs[i] - xs[i - 1]); return ys[i - 1] + f * (ys[i] - ys[i - 1]); }
  return ys[ys.length - 1];
};

// dp/dz = −p μ g(z) / (R T(z)), integrated in ln p from the surface.
function hydrostatic(ps, T, zs, mu, g0, Rkm) {
  const out = [ps];
  let lnp = Math.log(ps), z = 0;
  const dz = 0.05, f = (z) => -mu * g0 * (Rkm / (Rkm + z)) ** 2 / (RGAS * T(z)) * 1e3;
  for (let i = 1; i < zs.length; i++) {
    while (z < zs[i] - 1e-9) { const h = Math.min(dz, zs[i] - z); lnp += h * (f(z) + 4 * f(z + h / 2) + f(z + h)) / 6; z += h; }
    out.push(Math.exp(lnp));
  }
  return out;
}

// Magellan GTDR packed as RGB: h_m = R·256 + G − 4000 above the reference sphere,
// columns from lon −180 east. Returns km above the mean radius, columns from lon 0
// (the sphere's u = lon/360 convention).
function decodeTopography(rgba, w, h, offsetKm) {
  const out = new Float32Array(w * h), half = w / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 4 * (y * w + x);
    out[y * w + (x + half) % w] = (rgba[i] * 256 + rgba[i + 1] - 4000) / 1000 + offsetKm;
  }
  return out;
}

// Unit vector for (lat, east lon) in the sphere's own frame (three.js SphereGeometry, u = lon/360).
const dirOf = (lat, lon) => { const u = lon / 360 * 2 * Math.PI, c = Math.cos(lat * DEG); return [-Math.cos(u) * c, Math.sin(lat * DEG), Math.sin(u) * c]; };

// ---------- data ----------

const $ = (id) => document.getElementById(id);
const fmt = (x, d = 0) => x.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });
const [p, vira] = await Promise.all(['params', 'vira'].map((n) => fetch(`planet-data/venus/${n}.json`).then((r) => r.json())));

const R = p.radius_km * 1e3, g0 = p.gm_km3_s2 * 1e9 / (R * R), mu = p.molar_mass_g_mol / 1e3;
const S = solarFlux(p.solar_luminosity_w, p.a_au * p.au_m);
const Psol = solarDay(p.rotation_days, p.orbit_days);
const ps = surfaceP(p.atmosphere_mass_kg, g0, R) / 1e5;
// VIRA gives ρ and T; p = ρRT/μ (ideal gas). At the surface CO₂ is not ideal
// (ideal gas gives ~1% less), so the tabulated VIRA surface pressure is used there.
vira.p_bar = vira.z_km.map((z, i) => (i === 0 ? vira.surface_pressure_pa : vira.rho_kg_m3[i] * RGAS * vira.t_k[i] / mu) / 1e5);
const Tvira = (z) => lerpTable(vira.z_km, vira.t_k, z);
const pHyd = hydrostatic(ps, Tvira, vira.z_km, mu, g0, p.radius_km);
const Hs = RGAS * vira.t_k[0] / (mu * g0) / 1e3;
const vCloud = 2 * Math.PI * (R + p.cloud_top_km * 1e3) / (p.cloud_period_days * DAY);
const vSurf = 2 * Math.PI * R / (Math.abs(p.rotation_days) * DAY);

// ---------- figures ----------
const Te0 = effectiveT(S, p.bond_albedo), Ts0 = surfaceT(Te0, g0, p.cp_co2_j_kg_k, p.emission_height_km * 1e3);
const iz = (z) => vira.z_km.indexOf(z);
$('figs').innerHTML = [
  [fmt(Ts0) + ' K', `у поверхности (измерено ${p.surface_temperature_k} K)`],
  [fmt(ps, 1) + ' бар', `давление p = Mg/4πR² (VIRA ${fmt(vira.p_bar[0], 1)})`],
  [fmt(Psol, 1) + ' сут', 'солнечные сутки, Солнце встаёт на западе'],
  [fmt(vCloud) + ' м/с', `ветер у верхней кромки облаков, в ${fmt(vCloud / vSurf)} раз быстрее поверхности`],
  [fmt(S) + ' Вт/м²', 'солнечная постоянная у Венеры'],
  [fmt(Hs, 1) + ' км', 'шкала высот у поверхности RT/μg'],
].map(([a, b]) => `<div class="fig"><strong>${a}</strong><span>${b}</span></div>`).join('');
$('pNote').textContent = `Интегрирование от ${fmt(ps, 1)} бар: на 50 км ${fmt(pHyd[iz(50)], 2)} бар (VIRA ${fmt(vira.p_bar[iz(50)], 2)}), на 80 км ${fmt(pHyd[iz(80)], 4)} (VIRA ${fmt(vira.p_bar[iz(80)], 4)}).`;

// ---------- equations ----------
const tex = (x, d) => fmt(x, d).replace(/\s/g, '\\,').replace(',', '{,}');
const eqs = [
  [`\\frac{1}{P_\\odot} = \\Bigl|\\frac{1}{P_\\text{rot}} - \\frac{1}{P_\\text{orb}}\\Bigr|,\\quad P_\\text{rot} = ${tex(p.rotation_days, 2)}\\ \\text{сут} \\;\\Rightarrow\\; P_\\odot = ${tex(Psol, 2)}\\ \\text{сут}`,
    'Минус у периода вращения означает ретроградное вращение (наклон оси 177,4°). Год Венеры короче её звёздных суток.'],
  [`v = \\frac{2\\pi (R + z_c)}{P_c} = \\frac{2\\pi \\cdot ${tex(p.radius_km + p.cloud_top_km, 0)}\\ \\text{км}}{${tex(p.cloud_period_days, 0)}\\ \\text{сут}} = ${tex(vCloud, 0)}\\ \\text{м/с}`,
    `Суперротация. Поверхность на экваторе движется со скоростью ${fmt(vSurf, 2)} м/с, облака в ${fmt(vCloud / vSurf)} раз быстрее.`],
  [`T_e = \\Bigl[\\frac{S(1-A)}{4\\sigma}\\Bigr]^{1/4},\\quad S = \\frac{L_\\odot}{4\\pi d^2} = ${tex(S, 0)}\\ \\text{Вт/м}^2 \\;\\Rightarrow\\; T_e = ${tex(Te0, 0)}\\ \\text{K}`,
    'Радиационный баланс: поглощённый свет равен тепловому излучению планеты в космос.'],
  [`T_s = T_e + \\Gamma z_e,\\qquad \\Gamma = \\frac{g}{c_p} = \\frac{${tex(g0, 2)}}{${tex(p.cp_co2_j_kg_k, 0)}} = ${tex(g0 / p.cp_co2_j_kg_k * 1e3, 2)}\\ \\text{K/км}`,
    `Радиационно-конвективная оценка: излучение уходит с высоты z<sub>e</sub> ≈ ${p.emission_height_km} км, ниже температура растёт по сухой адиабате. Получаем ${fmt(Ts0)} K.`],
  [`T_s^4 = T_e^4\\Bigl(1 + \\tfrac{3}{4}\\tau\\Bigr) \\;\\Rightarrow\\; \\tau = ${tex(greyTau(p.surface_temperature_k, Te0), 0)}`,
    'Серая атмосфера Эддингтона. Чтобы получить 737 K, нужна тепловая оптическая толщина около 140: столько дают CO₂ при 92 бар, пары воды и облака.'],
  [`p_s = \\frac{M_\\text{atm}\\,g}{4\\pi R^2} = ${tex(ps, 1)}\\ \\text{бар},\\qquad \\frac{dp}{dz} = -\\frac{p\\,\\mu\\,g(z)}{R_g T(z)}`,
    `Масса атмосферы ${fmt(p.atmosphere_mass_kg / 1e20, 1)}·10²⁰ кг, μ = ${fmt(p.molar_mass_g_mol, 2)} г/моль (96,5% CO₂, 3,5% N₂). Профиль давления справа получен интегрированием по T(z) из VIRA.`],
  ['p(\\theta) = \\frac{1-g^2}{4\\pi\\,(1 + g^2 - 2g\\cos\\theta)^{3/2}},\\qquad I = \\int \\beta\\, n(s)\\, p(\\theta)\\, e^{-\\tau_\\text{view}(s) - \\tau_\\odot(s)}\\, ds',
    'Однократное рассеяние в шейдере дымки над облаками. Капли H₂SO₄ около 1 мкм рассеивают свет вперёд, g = 0,7. Масштаб высоты увеличен, чтобы свечение было видно.'],
];
$('eqs').innerHTML = eqs.map(([t, text], i) => `<div class="eq"><div class="k" data-tex="${t.replace(/"/g, '&quot;')}"></div><p><span class="tag ${i === 6 ? 'styl' : 'calc'}">${i === 6 ? 'полуфизично' : 'рассчитано'}</span>${text}</p></div>`).join('');
document.querySelectorAll('[data-tex]').forEach((el) => {
  try { katex.render(el.dataset.tex, el, { displayMode: true, throwOnError: false }); } catch { el.textContent = el.dataset.tex; }
});

// ---------- profile charts ----------
function profileChart(box, getSeries, { xlo, xhi, log, unit, digits }) {
  const svg = box.querySelector('svg'), tip = $('tip');
  const draw = () => {
    const series = getSeries();
    const W = svg.clientWidth, H = svg.clientHeight, L = 40, Rr = 12, Tp = 8, B = 26;
    const fx = log ? Math.log10 : (x) => x, X = (x) => L + (fx(x) - fx(xlo)) / (fx(xhi) - fx(xlo)) * (W - L - Rr);
    const Y = (z) => Tp + (80 - z) / 80 * (H - Tp - B);
    const xt = log ? [1e-3, 1e-2, 1e-1, 1, 10, 100].filter((v) => v >= xlo && v <= xhi) : [200, 300, 400, 500, 600, 700];
    let s = [0, 20, 40, 60, 80].map((z) => `<line x1="${L}" x2="${W - Rr}" y1="${Y(z)}" y2="${Y(z)}" stroke="#2c2a33"/><text x="${L - 6}" y="${Y(z) + 4}" fill="#a8a4b3" font-size="12" text-anchor="end">${z}</text>`).join('');
    s += xt.map((v) => `<text x="${X(v)}" y="${H - 6}" fill="#a8a4b3" font-size="12" text-anchor="middle">${log ? (v >= 1 ? v : v.toString().replace('.', ',')) : v}</text>`).join('');
    for (const q of series) {
      const pts = q.pts.filter(([x, z]) => x >= xlo && x <= xhi && z <= 80);
      s += q.dots ? pts.map(([x, z]) => `<circle cx="${X(x)}" cy="${Y(z)}" r="4.5" fill="${q.color}" stroke="#1e1d23" stroke-width="2"/>`).join('')
        : `<polyline fill="none" stroke="${q.color}" stroke-width="2" points="${pts.map(([x, z]) => X(x).toFixed(1) + ',' + Y(z).toFixed(1)).join(' ')}"/>`;
    }
    s += `<line class="hx" x1="${L}" x2="${W - Rr}" stroke="#ece9f1" stroke-opacity=".5" visibility="hidden"/>`;
    svg.innerHTML = s;
    svg.onpointermove = (ev) => {
      const rc = svg.getBoundingClientRect(), z = 80 - (ev.clientY - rc.top - Tp) / (H - Tp - B) * 80;
      if (z < 0 || z > 80) return svg.onpointerleave();
      const zz = Math.round(z / 5) * 5, ln = svg.querySelector('.hx');
      ln.setAttribute('y1', Y(zz)); ln.setAttribute('y2', Y(zz)); ln.setAttribute('visibility', 'visible');
      tip.style.display = 'block';
      tip.textContent = `${zz} км · ` + series.map((q) => `${q.name} ${fmt(lerpTable(q.pts.map((a) => a[1]), q.pts.map((a) => a[0]), zz), digits(zz))} ${unit}`).join(' · ');
      tip.style.left = (Math.min(innerWidth - tip.offsetWidth - 8, ev.clientX + 12) + scrollX) + 'px'; tip.style.top = (ev.clientY + scrollY - 34) + 'px';
    };
    svg.onpointerleave = () => { tip.style.display = 'none'; const ln = svg.querySelector('.hx'); if (ln) ln.setAttribute('visibility', 'hidden'); };
  };
  const ro = new ResizeObserver(draw); ro.observe(svg);
  return draw;
}
$('tip').style.position = 'absolute';

// greenhouse calculator
const calc = { A: p.bond_albedo, ze: p.emission_height_km, cp: p.cp_co2_j_kg_k };
const model = () => {
  const Te = effectiveT(S, calc.A), Gam = g0 / calc.cp * 1e3, Ts = Te + Gam * calc.ze;
  return { Te, Gam, Ts, pts: Array.from({ length: 81 }, (_, z) => [z < calc.ze ? Ts - Gam * z : Te, z]) };
};
const viraT = vira.z_km.map((z, i) => [vira.t_k[i], z]);
const drawT = profileChart($('cT'), () => [{ name: 'VIRA', color: '#e76624', pts: viraT, dots: true }, { name: 'модель', color: '#338ced', pts: model().pts }], { xlo: 150, xhi: 800, unit: 'K', digits: () => 0 });
profileChart($('cP'), () => [{ name: 'VIRA', color: '#e76624', pts: vira.z_km.map((z, i) => [vira.p_bar[i], z]), dots: true }, { name: 'расчёт', color: '#338ced', pts: vira.z_km.map((z, i) => [pHyd[i], z]) }], { xlo: 1e-3, xhi: 200, log: true, unit: 'бар', digits: (z) => (z > 55 ? 4 : 2) });
function updateCalc() {
  calc.A = +$('cA').value; calc.ze = +$('cZ').value; calc.cp = +$('cC').value;
  $('cAo').textContent = fmt(calc.A, 2); $('cZo').textContent = calc.ze; $('cCo').textContent = calc.cp;
  const m = model();
  $('green').innerHTML = [
    [fmt(m.Te) + ' K', 'T<sub>e</sub>, температура излучения в космос'],
    [fmt(m.Gam, 2) + ' K/км', 'Γ = g/c<sub>p</sub>, сухая адиабата'],
    [fmt(m.Ts) + ' K', `T<sub>s</sub> у поверхности, ${m.Ts >= p.surface_temperature_k ? '+' : '−'}${fmt(Math.abs(m.Ts - p.surface_temperature_k))} K к измерению`],
    [fmt(greyTau(m.Ts, m.Te)), 'τ серой атмосферы для такой T<sub>s</sub>'],
  ].map(([a, b]) => `<div class="fig"><strong>${a}</strong><span>${b}</span></div>`).join('');
  drawT();
}
['cA', 'cZ', 'cC'].forEach((id) => $(id).addEventListener('input', updateCalc));
updateCalc();

// ---------- scene ----------
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.002, 2000);
camera.position.set(0.6, 0.9, 3.6);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.minDistance = 1.02; controls.maxDistance = 12;

const stars = (() => {
  const n = 1500, g = new THREE.BufferGeometry(), v = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const u = Math.random() * 2 - 1, f = Math.random() * 2 * Math.PI, s = Math.sqrt(1 - u * u); v.set([500 * s * Math.cos(f), 500 * u, 500 * s * Math.sin(f)], 3 * i); }
  g.setAttribute('position', new THREE.BufferAttribute(v, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9a96a8, size: 1.2, sizeAttenuation: false }));
})();
scene.add(stars);
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, '#fffbe8'); g.addColorStop(0.15, '#ffe2a0'); g.addColorStop(0.5, 'rgba(255,170,70,.2)'); g.addColorStop(1, 'rgba(255,140,40,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false }));
sunSprite.scale.setScalar(40); scene.add(sunSprite);

const sunLight = new THREE.DirectionalLight(0xfff1d8, 2.2); scene.add(sunLight);
const hemi = new THREE.HemisphereLight(0xffb060, 0x2a1608, 0.0); scene.add(hemi);

// surface relief
const topoMeta = await (await fetch('planet-data/venus/topography.json')).json();
const HW = topoMeta.width, HH = topoMeta.height;
const heights = await (async () => {
  const bmp = await createImageBitmap(await (await fetch('planet-data/venus/topography.png')).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas'); c.width = HW; c.height = HH;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
  return decodeTopography(x.getImageData(0, 0, HW, HH).data, HW, HH, topoMeta.reference_radius_km - p.radius_km);
})();
// Magellan C3-MIDR radar mosaic (grey backscatter). Its columns start at lon −180,
// the sphere's u starts at lon 0, hence the half-turn offset.
const radarTex = new THREE.TextureLoader().load('planet-data/venus/radar.jpg');
radarTex.colorSpace = THREE.SRGBColorSpace; radarTex.anisotropy = 8;
radarTex.wrapS = THREE.RepeatWrapping; radarTex.offset.x = 0.5;
const surfGeo = new THREE.SphereGeometry(1, 512, 256);
const basePos = surfGeo.attributes.position.array.slice();
function sampleH(u, v) {
  const x = (u * HW - 0.5 + HW) % HW, y = Math.min(HH - 1, Math.max(0, (1 - v) * HH - 0.5));
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, x1 = (x0 + 1) % HW, y1 = Math.min(HH - 1, y0 + 1);
  return (heights[y0 * HW + x0] * (1 - fx) + heights[y0 * HW + x1] * fx) * (1 - fy) + (heights[y1 * HW + x0] * (1 - fx) + heights[y1 * HW + x1] * fx) * fy;
}
const uvs = surfGeo.attributes.uv.array, hv = new Float32Array(uvs.length / 2);
for (let i = 0; i < hv.length; i++) hv[i] = sampleH(uvs[2 * i], uvs[2 * i + 1]);
function displace(ex) {
  const pos = surfGeo.attributes.position.array;
  for (let i = 0; i < hv.length; i++) { const s = 1 + hv[i] / p.radius_km * ex; pos[3 * i] = basePos[3 * i] * s; pos[3 * i + 1] = basePos[3 * i + 1] * s; pos[3 * i + 2] = basePos[3 * i + 2] * s; }
  surfGeo.attributes.position.needsUpdate = true; surfGeo.computeVertexNormals();
}
// Orange tint: stylisation of the light under the clouds.
const surfMat = new THREE.MeshStandardMaterial({ map: radarTex, color: 0xffc08a, roughness: 0.95, metalness: 0 });
// Holes under the active FMAP regions (uv box: u = east lon/360, v = 0.5 + lat/180).
const holes = { value: [new THREE.Vector4(2, 2, 2, 2), new THREE.Vector4(2, 2, 2, 2)] }, holeOn = { value: [0, 0] };
surfMat.onBeforeCompile = (sh) => {
  sh.uniforms.holes = holes; sh.uniforms.holeOn = holeOn;
  sh.vertexShader = 'varying vec2 vGeoUv;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvGeoUv = uv;');
  sh.fragmentShader = 'varying vec2 vGeoUv;\nuniform vec4 holes[2];\nuniform float holeOn[2];\n' + sh.fragmentShader.replace('void main() {',
    'void main() {\nfor (int i = 0; i < 2; i++) { vec4 b = holes[i]; if (holeOn[i] > 0.5 && vGeoUv.x > b.x && vGeoUv.x < b.y && vGeoUv.y > b.z && vGeoUv.y < b.w) discard; }');
};
const surface = new THREE.Mesh(surfGeo, surfMat);
const body = new THREE.Group(); body.add(surface); scene.add(body);

// ---------- Magellan FMAP 75 m tiles near the camera ----------
// Quadtree on the equirectangular grid: level z tile (x, y) spans 180/2^z degrees,
// x from 180° W, y from 90° N; only the regions in fmap/index.json are cut.
const fmap = await fetch('planet-data/venus/fmap/index.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
const tiles = new Map(), tileLoader = new THREE.TextureLoader();
fmap?.regions.forEach((r, i) => {
  const T = 180 / 2 ** r.z, lonW = (-180 + r.x * T + 360) % 360, latN = 90 - r.y * T;
  holes.value[i].set(lonW / 360, (lonW + r.nx * T) / 360, 0.5 + (latN - r.ny * T) / 180, 0.5 + latN / 180);
});
let tileFrame = 0, tileLoading = 0, tileStats = { shown: 0, zmax: 0 };
const tileBox = (z, x, y) => { const T = 180 / 2 ** z; return { lon0: -180 + x * T, lat0: 90 - y * T, T }; };
// Atlas cell of a tile: file z/(x>>g)_(y>>g).jpg holds 2^g × 2^g tiles.
const atlasOf = (z, x, y) => { const g = fmap.atlas_shift[z], n = 2 ** g; return { url: fmap.path.replace('{z}', z).replace('{ax}', x >> g).replace('{ay}', y >> g), i: x - ((x >> g) << g), j: y - ((y >> g) << g), n }; };
const atlasTex = new Map(); // url → { tex, refs, waiting }
function tileGeometry(z, x, y, ex, geo) {
  const { i: ai, j: aj, n: an } = atlasOf(z, x, y);
  const { lon0, lat0, T } = tileBox(z, x, y), N = 16, pos = new Float32Array((N + 1) ** 2 * 3), uv = new Float32Array((N + 1) ** 2 * 2);
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const lat = lat0 - T * j / N, lon = (lon0 + T * i / N + 360) % 360, k = j * (N + 1) + i;
    const s = 1 + sampleH(lon / 360, 0.5 + lat / 180) / p.radius_km * ex, d = dirOf(lat, lon);
    pos.set([d[0] * s, d[1] * s, d[2] * s], 3 * k); uv.set([(ai + i / N) / an, 1 - (aj + j / N) / an], 2 * k);
  }
  const g = geo || new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (!geo) { const idx = []; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i; idx.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2); } g.setIndex(idx); }
  g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
}
function tileEntry(z, x, y) {
  const key = `${z}/${x}_${y}`;
  let e = tiles.get(key);
  if (!e) {
    e = { z, x, y, state: 'new', mesh: null, ex: 0, used: 0 };
    tiles.set(key, e);
  }
  if (e.state === 'new' && tileLoading < 8) {
    e.state = 'loading';
    const { url } = atlasOf(z, x, y);
    let a = atlasTex.get(url);
    const ready = (tex) => {
      const mat = new THREE.MeshStandardMaterial({ map: tex, color: 0xffc08a, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1 - z, polygonOffsetUnits: -4 - 2 * z });
      e.mesh = new THREE.Mesh(tileGeometry(z, x, y, st.ex), mat); e.ex = st.ex; e.mesh.visible = false; e.url = url;
      body.add(e.mesh); e.state = 'ready';
    };
    if (!a) {
      a = { tex: null, refs: 0, waiting: [] }; atlasTex.set(url, a); tileLoading++;
      tileLoader.load(url, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; a.tex = tex; tileLoading--;
        a.waiting.splice(0).forEach((f) => f(tex));
      }, undefined, () => { tileLoading--; a.waiting.splice(0); atlasTex.delete(url); e.state = 'error'; });
    }
    a.refs++;
    if (a.tex) ready(a.tex); else a.waiting.push(ready);
  }
  return e;
}
// Wanted leaves: refine while a tile would cover more than 1.5 × 256 screen pixels.
// A region is active when one of its level-7 tiles is big on screen; then all its
// tiles are drawn and the base sphere is cut out under it (see holes below).
function wantedTiles() {
  const out = [];
  if (!fmap || !surface.visible) { fmap?.regions.forEach((r) => (r.active = false)); return out; }
  const k = canvas.clientHeight / (2 * Math.tan(camera.fov * DEG / 2)), cam = body.worldToLocal(camera.position.clone());
  const size = (z, x, y) => {
    const { lon0, lat0, T } = tileBox(z, x, y), lat = lat0 - T / 2, lon = (lon0 + T / 2 + 360) % 360;
    const c = new THREE.Vector3(...dirOf(lat, lon)).multiplyScalar(1 + sampleH(lon / 360, 0.5 + lat / 180) / p.radius_km * st.ex);
    return T * DEG / Math.max(1e-5, c.distanceTo(cam)) * k;
  };
  const visit = (z, x, y) => {
    if (size(z, x, y) > 384 && z < fmap.zmax) { for (let q = 0; q < 4; q++) visit(z + 1, 2 * x + (q & 1), 2 * y + (q >> 1)); }
    else out.push([z, x, y]);
  };
  for (const r of fmap.regions) {
    const roots = [];
    for (let y = r.y; y < r.y + r.ny; y++) for (let x = r.x; x < r.x + r.nx; x++) roots.push([x, y]);
    r.active = roots.some(([x, y]) => size(r.z, x, y) > 96);
    if (r.active) roots.forEach(([x, y]) => visit(r.z, x, y));
  }
  return out;
}
function updateTiles() {
  if (!fmap) return;
  tileFrame++;
  const show = new Set();
  for (const [z, x, y] of wantedTiles()) {
    let e = tileEntry(z, x, y);
    // until the leaf arrives, show its nearest loaded ancestor
    for (let zz = z - 1, xx = x >> 1, yy = y >> 1; e.state !== 'ready' && zz >= fmap.zmin; zz--, xx >>= 1, yy >>= 1) {
      const a = tiles.get(`${zz}/${xx}_${yy}`); if (a && a.state === 'ready') e = a;
    }
    if (e.state === 'ready') show.add(e);
  }
  // cut the base sphere only where every level-7 tile of the region is ready
  fmap.regions.forEach((r, i) => {
    let ready = r.active;
    for (let y = r.y; ready && y < r.y + r.ny; y++) for (let x = r.x; ready && x < r.x + r.nx; x++) ready = tiles.get(`${r.z}/${x}_${y}`)?.state === 'ready';
    holeOn.value[i] = ready ? 1 : 0;
  });
  tileStats = { shown: show.size, zmax: 0 };
  for (const e of tiles.values()) {
    if (!e.mesh) continue;
    const on = show.has(e);
    if (on && e.ex !== st.ex) { tileGeometry(e.z, e.x, e.y, st.ex, e.mesh.geometry); e.ex = st.ex; }
    e.mesh.visible = on;
    if (on) { e.used = tileFrame; tileStats.zmax = Math.max(tileStats.zmax, e.z); }
    else if (tileFrame - e.used > 900) { body.remove(e.mesh); e.mesh.geometry.dispose(); e.mesh.material.dispose(); const a = atlasTex.get(e.url); if (a && --a.refs === 0) { a.tex.dispose(); atlasTex.delete(e.url); } tiles.delete(`${e.z}/${e.x}_${e.y}`); }
  }
}

// clouds: sulfuric acid deck at 70 km, Minnaert-darkened, bright
const Rc = 1 + p.cloud_top_km / p.radius_km;
const cloudTex = new THREE.TextureLoader().load('planet-data/venus/clouds.jpg'); cloudTex.colorSpace = THREE.SRGBColorSpace; cloudTex.anisotropy = 8;
const sunDir = new THREE.Vector3(1, 0, 0);
const cloudMat = new THREE.ShaderMaterial({
  uniforms: { map: { value: cloudTex }, sunDir: { value: sunDir } },
  vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vW;
    void main(){ vUv=uv; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform sampler2D map; uniform vec3 sunDir; varying vec2 vUv; varying vec3 vN; varying vec3 vW;
    void main(){
      vec3 n=normalize(vN), V=normalize(cameraPosition-vW);
      float mu0=dot(n,sunDir), mu=max(dot(n,V),0.02);
      float k=0.85, lit=pow(max(mu0,0.),k)*pow(mu,k-1.);
      float twi=smoothstep(-0.12,0.08,mu0)*0.06;
      vec3 c=texture2D(map,vUv).rgb;
      c=mix(vec3(dot(c,vec3(.33))),c,.85)*vec3(1.02,.96,.84);
      vec3 col=c*(lit*1.05+twi);
      gl_FragColor=vec4(pow(col,vec3(1./2.2)),1.);
    }`,
});
const clouds = new THREE.Mesh(new THREE.SphereGeometry(Rc, 128, 64), cloudMat);
scene.add(clouds);

// haze above the clouds: single scattering, Henyey–Greenstein phase, numeric march
const Ra = Rc + 0.035;
const hazeMat = new THREE.ShaderMaterial({
  uniforms: { sunDir: { value: sunDir }, Rc: { value: Rc }, Ra: { value: Ra }, Hh: { value: 0.006 }, beta: { value: 90 } },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
  vertexShader: `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform vec3 sunDir; uniform float Rc, Ra, Hh, beta; varying vec3 vW;
    vec2 hit(vec3 o, vec3 d, float r){ float b=dot(o,d), c=dot(o,o)-r*r, h=b*b-c; if(h<0.) return vec2(1e9,-1e9); h=sqrt(h); return vec2(-b-h,-b+h); }
    float hg(float c, float g){ float g2=g*g; return (1.-g2)/(12.566*pow(1.+g2-2.*g*c,1.5)); }
    void main(){
      vec3 o=cameraPosition, d=normalize(vW-o);
      vec2 ta=hit(o,d,Ra); vec2 tc=hit(o,d,Rc);
      float t0=max(ta.x,0.), t1=ta.y; if(tc.x>0. && tc.x<1e8) t1=min(t1,tc.x);
      if(t1<=t0){ discard; }
      float ds=(t1-t0)/16., tauV=0.; vec3 acc=vec3(0.);
      float cth=dot(d,sunDir);
      vec3 cM=vec3(1.,.9,.7)*hg(cth,.7), cR=vec3(.35,.45,.9)*0.0597*(1.+cth*cth);
      for(int i=0;i<16;i++){
        vec3 p=o+d*(t0+ds*(float(i)+.5)); float r=length(p);
        float n=exp(-(r-Rc)/Hh);
        float mu=dot(p/r,sunDir);
        vec2 sh=hit(p,sunDir,Rc); float lit=(sh.x>0. && sh.x<1e8)?0.:1.;
        float tauS=beta*Hh*n/max(mu+0.12,0.03);
        acc+=n*exp(-tauV-tauS)*lit*ds*(cM+0.5*cR);
        tauV+=beta*n*ds;
      }
      vec3 col=beta*acc*2.2;
      gl_FragColor=vec4(pow(col,vec3(1./2.2)),1.);
    }`,
});
const haze = new THREE.Mesh(new THREE.SphereGeometry(Ra, 128, 64), hazeMat);
scene.add(haze);

// labels for highlands (under the clouds)
const labelsEl = $('labels');
const labs = p.highlands.filter((h, i, a) => a.findIndex((q) => q.name === h.name) === i && h.h >= 2.5 && h.name !== 'Земля Иштар').map((h) => {
  const el = document.createElement('div'); el.className = 'lab'; el.textContent = h.name; el.hidden = true; labelsEl.append(el);
  return { el, h, hk: sampleH(h.lon / 360, 0.5 + h.lat / 180), local: new THREE.Vector3(...dirOf(h.lat, h.lon)) };
});

// ---------- state ----------
const st = { t: 0, playing: true, speed: 0.5, ex: 25, view: 'space' };
const pressed = (id, on) => $(id).setAttribute('aria-pressed', String(on));
const SPOTS = { maxwell: { at: [65, 3.3], from: [50, 342] }, cleopatra: { at: [65.8, 7.0], from: [62.5, 4.5], alt: 25 }, maat: { at: [0.5, 194.6], from: [-6, 189], alt: 50 } };
function setView(v, spot = 'maxwell') {
  st.view = v; pressed('vSpace', v === 'space'); pressed('vUnder', v === 'under');
  const under = v === 'under';
  clouds.visible = !under && $('lClouds').getAttribute('aria-pressed') === 'true';
  haze.visible = !under && $('lHaze').getAttribute('aria-pressed') === 'true';
  stars.visible = sunSprite.visible = !under;
  surface.visible = under || !clouds.visible; // exaggerated relief would pierce the cloud deck
  scene.fog = under ? new THREE.FogExp2(0x9a6430, 1.5) : null;
  scene.background = under ? new THREE.Color(0x9a6430) : null;
  hemi.intensity = under ? 1.3 : 0; sunLight.intensity = under ? 0.9 : 2.2;
  sunLight.color.set(under ? 0xffb070 : 0xfff1d8);
  if (under) {
    // camera over a landmark of the FMAP regions (default: Ishtar Terra towards Maxwell Montes)
    const sp = SPOTS[spot], target = new THREE.Vector3(...dirOf(...sp.at)), from = new THREE.Vector3(...dirOf(...sp.from));
    controls.target.copy(target.multiplyScalar(1 + sampleH(sp.at[1] / 360, 0.5 + sp.at[0] / 180) / p.radius_km * st.ex));
    camera.position.copy(from.multiplyScalar(1 + (sp.alt || 70) / p.radius_km * st.ex));
    controls.minDistance = 0.002;
    $('note').textContent = 'Под облаками: радарная мозаика и альтиметрия Magellan, высоты усилены. Оранжевый тон и рассеянный свет — стилизация.';
  } else {
    camera.position.set(0.6, 0.9, 3.6); controls.target.set(0, 0, 0); controls.minDistance = 1.02;
    $('note').textContent = 'Облака: текстура Solar System Scope, вращение за 4 суток. Свечение у края — однократное рассеяние в дымке над облаками.';
  }
}
$('vSpace').onclick = () => setView('space');
$('vUnder').onclick = () => setView('under');
$('gMaxwell').onclick = () => setView('under', 'maxwell');
$('gCleo').onclick = () => setView('under', 'cleopatra');
$('gMaat').onclick = () => setView('under', 'maat');
const toggle = (id) => () => { pressed(id, $(id).getAttribute('aria-pressed') !== 'true'); setView(st.view); };
$('lClouds').onclick = toggle('lClouds'); $('lHaze').onclick = toggle('lHaze');
const readSpd = () => { st.speed = +$('spd').value; $('spdOut').textContent = fmt(st.speed, 2) + ' сут/с'; };
const readEx = () => { st.ex = +$('ex').value; $('exOut').textContent = '×' + st.ex; displace(st.ex); };
$('spd').oninput = readSpd; $('ex').oninput = readEx; readSpd(); readEx();
$('play').onclick = () => { st.playing = !st.playing; $('play').textContent = st.playing ? 'Пауза' : 'Пуск'; pressed('play', st.playing); };

new ResizeObserver(() => { const w = canvas.clientWidth, h = canvas.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }).observe(canvas);

let last = performance.now();
const tmp = new THREE.Vector3();
function frame(now) {
  const dts = Math.min(0.1, (now - last) / 1000); last = now;
  if (st.playing) st.t += st.speed * dts;
  // world frame: Sun goes round in the orbital period, the body turns retrograde.
  const sunAz = 2 * Math.PI * st.t / p.orbit_days + 0.6;
  const bodyRot = 2 * Math.PI * st.t / p.rotation_days; // negative: clockwise from the north
  const cloudRot = -2 * Math.PI * st.t / p.cloud_period_days;
  if (st.view === 'under') {
    // body frame, so the camera stays over the ground: the Sun moves with the solar day
    body.rotation.y = 0;
    sunDir.set(Math.cos(sunAz - bodyRot), 0, -Math.sin(sunAz - bodyRot));
  } else {
    body.rotation.y = bodyRot;
    sunDir.set(Math.cos(sunAz), 0, -Math.sin(sunAz));
  }
  clouds.rotation.y = cloudRot;
  sunLight.position.copy(sunDir).multiplyScalar(10);
  sunSprite.position.copy(sunDir).multiplyScalar(300);
  // local solar time at Maxwell Montes: hour angle = Sun azimuth − point azimuth
  const ptAz = Math.atan2(-dirOf(65, 3.3)[2], dirOf(65, 3.3)[0]) + bodyRot;
  const lt = ((((sunAz - ptAz) / (2 * Math.PI) + 0.5) % 1) + 1) % 1 * 24;
  $('hud').textContent =
    `t = ${fmt(st.t, 1)} сут\n` +
    `планета: ${fmt(st.t / Math.abs(p.rotation_days) * 360, 1)}° назад\n` +
    `облака: ${fmt(st.t / p.cloud_period_days, 2)} оборота\n` +
    `солнечные сутки ${fmt(Psol, 1)} сут\n` +
    `местное время, гора Максвелла: ${fmt(lt, 1)} ч` +
    (tileStats.shown ? `\nFMAP: ${tileStats.shown} тайлов, уровень ${tileStats.zmax} (${fmt(180 / 2 ** tileStats.zmax / 256 * DEG * p.radius_km * 1000)} м/пкс)` : '');
  controls.update();
  updateTiles();
  for (const L of labs) {
    if (st.view !== 'under') { L.el.hidden = true; continue; }
    tmp.copy(L.local).multiplyScalar(1 + L.hk / p.radius_km * st.ex);
    const n = L.local, toCam = camera.position.clone().sub(tmp);
    const vis = n.dot(toCam) > 0 && toCam.length() < 0.6;
    tmp.project(camera);
    if (!vis || tmp.z > 1) { L.el.hidden = true; continue; }
    L.el.hidden = false;
    L.el.style.left = ((tmp.x + 1) / 2 * canvas.clientWidth) + 'px';
    L.el.style.top = ((1 - tmp.y) / 2 * canvas.clientHeight) + 'px';
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
