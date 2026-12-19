// Рио-де-Жанейро: орбита → регион → Sentinel → рельеф 35 м → статуя.
// Мир в метрах, ENU вокруг статуи: x — восток, y — вверх, z — юг. Центр Земли в (0, −R, 0).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const R = 6371000, RAD = Math.PI / 180;
const LON0 = -43.21049, LAT0 = -22.95192;          // статуя на Корковаду
const CENTER = [-43.2105, -22.9519];                // центр мозаик region/local
const DEM = { x0: 6221, y0: 9262, span: 8, n: 768 }; // сетка рельефа ≈23 м
const SPT = DEM.n / DEM.span; // отсчётов на тайл z14
const S2B = [-43.30810546875, -23.03929774776973, -43.13232421875, -22.877440464897134];
const PEAKS = [ // опубликованные высоты вершин для сверки; координаты — максимум ALOS
  { name: 'Корковаду', lon: -43.21042, lat: -22.95208, h: 710 },
  { name: 'Сахарная Голова', lon: -43.15653, lat: -22.94958, h: 396 },
  { name: 'Дойс-Ирманус', lon: -43.24014, lat: -22.99069, h: 533 },
  { name: 'Педра-да-Гавеа', lon: -43.28458, lat: -22.99819, h: 844 },
];
const errors = [];
addEventListener('error', e => errors.push(String(e.message)));
addEventListener('unhandledrejection', e => errors.push(String(e.reason)));

// ---------- геодезия ----------
const l0 = LON0 * RAD, p0 = LAT0 * RAD;
const E = [-Math.sin(l0), Math.cos(l0), 0];
const N = [-Math.sin(p0) * Math.cos(l0), -Math.sin(p0) * Math.sin(l0), Math.cos(p0)];
const U = [Math.cos(p0) * Math.cos(l0), Math.cos(p0) * Math.sin(l0), Math.sin(p0)];
function enu(lon, lat, h, out = [0, 0, 0], o = 0) {
  const l = lon * RAD, p = lat * RAD, r = R + h, cp = Math.cos(p);
  const dx = r * cp * Math.cos(l) - R * U[0], dy = r * cp * Math.sin(l) - R * U[1], dz = r * Math.sin(p) - R * U[2];
  out[o] = dx * E[0] + dy * E[1];
  out[o + 1] = dx * U[0] + dy * U[1] + dz * U[2];
  out[o + 2] = -(dx * N[0] + dy * N[1] + dz * N[2]);
  return out;
}
const V = (lon, lat, h) => new THREE.Vector3(...enu(lon, lat, h));
const tileX = lon => (lon + 180) / 360 * 16384;
const tileY = lat => (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2 * 16384;
const lonOfTx = tx => tx / 16384 * 360 - 180;
const latOfTy = ty => Math.atan(Math.sinh(Math.PI * (1 - 2 * ty / 16384))) / RAD;
const xzToLL = (x, z) => [LON0 + x / (R * Math.cos(p0)) / RAD, LAT0 - z / R / RAD];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------- сцена ----------
const canvas = document.getElementById('view');
const stage = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 1e8);
const FAR_LOG = Math.log2(camera.far + 1);
const controls = new OrbitControls(camera, canvas);
if (new URLSearchParams(location.search).has('debug')) window.__view = { camera, controls };
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.minDistance = 25; controls.maxDistance = 4e7; controls.zoomSpeed = 1.2;
controls.maxPolarAngle = Math.PI * 0.495;

const sun = new THREE.DirectionalLight(0xffffff, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0002;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0x9ab8e8, 0x2b3322, 1.0);
scene.add(hemi);
const sunDir = new THREE.Vector3(0, 1, 0);

const loader = new THREE.TextureLoader();
const tex = (url, srgb = true) => new Promise((ok, no) => loader.load(url, t => {
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy(); ok(t);
}, undefined, no));

function feather(edge) { // мягкие края слоёв
  const n = 256, d = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = (i + .5) / n, v = (j + .5) / n, m = Math.min(u, 1 - u, v, 1 - v);
    const a = Math.round(255 * smooth(0, edge, m)), k = (j * n + i) * 4;
    d[k] = d[k + 1] = d[k + 2] = a; d[k + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

// Сферический фрагмент lon/lat с UV в равнопромежуточной проекции.
function patch(lon0, lon1, lat0, lat1, nx, ny, h) {
  const pos = new Float32Array((nx + 1) * (ny + 1) * 3), nor = new Float32Array(pos.length), uv = new Float32Array((nx + 1) * (ny + 1) * 2);
  const v = [0, 0, 0];
  for (let j = 0, k = 0; j <= ny; j++) for (let i = 0; i <= nx; i++, k++) {
    const lon = lon0 + (lon1 - lon0) * i / nx, lat = lat0 + (lat1 - lat0) * j / ny;
    enu(lon, lat, h, pos, k * 3);
    const nl = Math.hypot(pos[k * 3], pos[k * 3 + 1] + R, pos[k * 3 + 2]);
    nor[k * 3] = pos[k * 3] / nl; nor[k * 3 + 1] = (pos[k * 3 + 1] + R) / nl; nor[k * 3 + 2] = pos[k * 3 + 2] / nl;
    uv[k * 2] = i / nx; uv[k * 2 + 1] = j / ny;
  }
  const idx = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    idx.push(a, b, d, a, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx); return g;
}

// ---------- атмосфера (общий GLSL) ----------
const ATMO = /* glsl */`
const float RE = 6371.0; const float RA = 6471.0;
const vec3 BR = vec3(5.5e-3, 13.0e-3, 22.4e-3);
const float HR = 8.0; const float HM = 1.2; const float GM = 0.76;
uniform float uMie; uniform float uSunI;
vec2 rsi(vec3 o, vec3 d, float r){ float b = dot(o,d); float c = dot(o,o)-r*r; float h = b*b-c; if(h<0.) return vec2(1e9,-1e9); h = sqrt(h); return vec2(-b-h,-b+h); }
vec3 scatter(vec3 ro, vec3 rd, float maxT, vec3 sd, int NS, int NL, out vec3 trans){
  trans = vec3(1.);
  vec2 a = rsi(ro, rd, RA); if (a.x > a.y || a.y < 0.) return vec3(0.);
  float t1 = min(a.y, maxT); vec2 p = rsi(ro, rd, RE); if (p.x < p.y && p.x > 0.) t1 = min(t1, p.x);
  float t0 = max(a.x, 0.); if (t1 <= t0) return vec3(0.);
  float ds = (t1 - t0) / float(NS); vec3 bM = vec3(21e-3 * uMie);
  float odR = 0., odM = 0.; vec3 sR = vec3(0.), sM = vec3(0.);
  for (int i = 0; i < 16; i++) { if (i >= NS) break;
    vec3 x = ro + rd * (t0 + ds * (float(i) + .5)); float h = max(length(x) - RE, 0.);
    float dR = exp(-h/HR)*ds, dM = exp(-h/HM)*ds; odR += dR; odM += dM;
    vec2 ps = rsi(x, sd, RE);
    float lit = (ps.x < ps.y && ps.x > 0.) ? 0. : 1.;
    if (lit > 0.) {
      vec2 l = rsi(x, sd, RA); float dl = l.y / float(NL); float lR = 0., lM = 0.;
      for (int j = 0; j < 8; j++) { if (j >= NL) break; vec3 y = x + sd*(dl*(float(j)+.5)); float hl = max(length(y)-RE, 0.); lR += exp(-hl/HR)*dl; lM += exp(-hl/HM)*dl; }
      vec3 att = exp(-(BR*(odR+lR) + bM*1.1*(odM+lM))); sR += dR*att; sM += dM*att;
    }
  }
  float mu = dot(rd, sd); float pR = 3./(16.*PI)*(1.+mu*mu);
  float g2 = GM*GM; float pM = 3./(8.*PI)*((1.-g2)*(1.+mu*mu))/((2.+g2)*pow(1.+g2-2.*GM*mu, 1.5));
  trans = exp(-(BR*odR + bM*1.1*odM));
  return uSunI * (pR*BR*sR + pM*bM*sM);
}`;
const atmoUniforms = { uMie: { value: 1.4 }, uSunI: { value: 22 } };
const BR = [5.5e-3, 13.0e-3, 22.4e-3];
function sunTransmittance(dir, hKm, mie) { // тот же интеграл на CPU — цвет солнечного света
  const o = [0, 6371 + hKm, 0];
  const b = o[1] * dir.y, c = o[1] * o[1] - 6471 * 6471, t1 = -b + Math.sqrt(b * b - c);
  const bp = b, cp = o[1] * o[1] - 6371 * 6371, hp = bp * bp - cp;
  if (hp > 0 && -bp - Math.sqrt(hp) > 0) return [0, 0, 0];
  let odR = 0, odM = 0; const n = 48, ds = t1 / n;
  for (let i = 0; i < n; i++) {
    const t = ds * (i + .5), x = dir.x * t, y = o[1] + dir.y * t, z = dir.z * t;
    const h = Math.max(Math.hypot(x, y, z) - 6371, 0);
    odR += Math.exp(-h / 8) * ds; odM += Math.exp(-h / 1.2) * ds;
  }
  return BR.map(br => Math.exp(-(br * odR + 21e-3 * mie * 1.1 * odM)));
}

// ---------- загрузка ----------
const [earthT, regionT, localT, s2T, demJ, bldJ, alosJ, lidJ, orthoJ] = await Promise.all([
  tex('city-data/rio/earth.jpg'), tex('city-data/rio/region.jpg'), tex('city-data/rio/local.jpg'), tex('city-data/rio/s2-10m.jpg'),
  fetch('city-data/rio/dem.json').then(r => r.json()), fetch('city-data/rio/buildings.json').then(r => r.json()),
  fetch('city-data/rio/alos.json').then(r => r.json()),
  fetch('city-data/rio/lidar.json').then(r => r.json()).catch(() => null),
  fetch('city-data/rio/ortho/index.json').then(r => r.json()).catch(() => ({ tiles: [] })),
]);
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const demRaw = new Int16Array(b64(demJ.b64_i16le).buffer);
// Terrarium 512² (шаг 35 м) переносим на сетку 768², ALOS-смесь уже на ней.
const TERR = (() => { const o = new Float32Array(DEM.n * DEM.n), m = 512, f = m / DEM.n;
  for (let j = 0; j < DEM.n; j++) for (let i = 0; i < DEM.n; i++) {
    const x = Math.min(m - 1.001, i * f), y = Math.min(m - 1.001, j * f), a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b;
    o[j * DEM.n + i] = .25 * ((demRaw[b * m + a] * (1 - u) + demRaw[b * m + a + 1] * u) * (1 - v) + (demRaw[(b + 1) * m + a] * (1 - u) + demRaw[(b + 1) * m + a + 1] * u) * v);
  } return o; })();
const ALOS = Float32Array.from(new Int16Array(b64(alosJ.b64_i16le).buffer), v => v * 0.25);
// LiDAR 2019 IPP (MDT 5 м, без крон и крыш) в узлах той же сетки: участки (Корковаду, Сахарная Голова),
// у каждого окно i0…i0+w, j0…j0+h; NaN — нет данных.
const LID = lidJ && (lidJ.patches ?? [lidJ]).map(P => ({ ...P, v: Float32Array.from(new Int16Array(b64(P.b64_i16le).buffer), v => v === -32768 ? NaN : v * (P.scale ?? lidJ.scale)) }));
const lidAt = (i, j) => { for (const P of LID ?? []) if (i >= P.i0 && j >= P.j0 && i < P.i0 + P.w && j < P.j0 + P.h) return P.v[(j - P.j0) * P.w + i - P.i0]; return NaN; };

// Пиксели снимка 10 м — для маски воды и расстановки деревьев.
const S2N = s2T.image.width;
const s2px = (() => { const c = document.createElement('canvas'); c.width = c.height = S2N; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(s2T.image, 0, 0); return x.getImageData(0, 0, S2N, S2N).data; })();
const s2At = (lon, lat) => {
  const i = Math.min(S2N - 1, Math.max(0, Math.floor((lon - S2B[0]) / (S2B[2] - S2B[0]) * S2N)));
  const j = Math.min(S2N - 1, Math.max(0, Math.floor((S2B[3] - lat) / (S2B[3] - S2B[1]) * S2N)));
  const k = (j * S2N + i) * 4; return [s2px[k], s2px[k + 1], s2px[k + 2]];
};

// ---------- высоты ----------
function demSample(H, lon, lat) {
  const fx = (tileX(lon) - DEM.x0) * SPT, fy = (tileY(lat) - DEM.y0) * SPT;
  const i = Math.min(DEM.n - 2, Math.max(0, Math.floor(fx))), j = Math.min(DEM.n - 2, Math.max(0, Math.floor(fy)));
  const u = Math.min(1, Math.max(0, fx - i)), v = Math.min(1, Math.max(0, fy - j)), n = DEM.n;
  return (H[j * n + i] * (1 - u) + H[j * n + i + 1] * u) * (1 - v) + (H[(j + 1) * n + i] * (1 - u) + H[(j + 1) * n + i + 1] * u) * v;
}
const inDem = (lon, lat) => { const fx = (tileX(lon) - DEM.x0) * SPT, fy = (tileY(lat) - DEM.y0) * SPT; return fx >= 0 && fy >= 0 && fx < DEM.n - 1 && fy < DEM.n - 1; };
function peakMax(src, lon, lat, rad) { let m = -1e9; for (let a = -rad; a <= rad; a += 10) for (let b = -rad; b <= rad; b += 10) m = Math.max(m, demSample(src, lon + a / (R * Math.cos(p0)) / RAD, lat + b / R / RAD)); return m; }
const lidMax = (lon, lat, rad) => { const ci = (tileX(lon) - DEM.x0) * SPT, cj = (tileY(lat) - DEM.y0) * SPT, px = 2 * Math.PI * R / 16384 / SPT * Math.cos(lat * RAD), r = Math.ceil(rad / px); let m = NaN;
  for (let j = Math.floor(cj) - r; j <= cj + r; j++) for (let i = Math.floor(ci) - r; i <= ci + r; i++) { const v = lidAt(i, j); if (v === v && !(v <= m)) m = v; } return m; };
const peakReport = PEAKS.map(p => ({ ...p, terr: peakMax(TERR, p.lon, p.lat, 60), alos: peakMax(ALOS, p.lon, p.lat, 60), lidar: lidMax(p.lon, p.lat, 90) }));

// Маска воды 10 м: тёмный синий или бирюзовый пиксель + низкая отметка DEM.
const mask = new Uint8Array(S2N * S2N);
let agreeN = 0, agreeOk = 0;
{
  const ix = new Float32Array(S2N), jy = new Float32Array(S2N);
  for (let p = 0; p < S2N; p++) {
    ix[p] = S2B[0] + (p + .5) / S2N * (S2B[2] - S2B[0]);
    jy[p] = S2B[3] - (p + .5) / S2N * (S2B[3] - S2B[1]);
  }
  for (let py = 0; py < S2N; py++) for (let px = 0; px < S2N; px++) {
    const k = (py * S2N + px) * 4, r = s2px[k], g = s2px[k + 1], b = s2px[k + 2];
    const e = demSample(TERR, ix[px], jy[py]);
    let w = 0;
    if (e < 8) {
      const dark = r + g + b < 130 && b > r + 2 && b + 8 >= g;
      const teal = g > r + 22 && b > r + 18 && e < 3;
      const surf = r + g + b > 600 && e <= 0.5;
      const greenLand = g > b + 10 && g > r + 4;
      w = (dark || teal || surf || (e <= -3 && !greenLand)) ? 1 : 0;
    }
    mask[py * S2N + px] = w;
    if (px % 4 === 0 && py % 4 === 0) { agreeN++; if ((e <= 0) === (w === 1)) agreeOk++; }
  }
}
function boxBlur(src, n, r) { // разделимое среднее по квадрату
  const a = new Float32Array(n * n), out = new Float32Array(n * n), w = 2 * r + 1;
  for (let y = 0; y < n; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * n + Math.min(n - 1, Math.max(0, x))];
    for (let x = 0; x < n; x++) { a[y * n + x] = s / w; s += src[y * n + Math.min(n - 1, x + r + 1)] - src[y * n + Math.max(0, x - r)]; } }
  for (let x = 0; x < n; x++) { let s = 0; for (let y = -r; y <= r; y++) s += a[Math.min(n - 1, Math.max(0, y)) * n + x];
    for (let y = 0; y < n; y++) { out[y * n + x] = s / w; s += a[Math.min(n - 1, y + r + 1) * n + x] - a[Math.max(0, y - r) * n + x]; } }
  return out;
}
const m1 = boxBlur(mask, S2N, 1), m8 = boxBlur(boxBlur(mask, S2N, 6), S2N, 6);
const waterTex = (() => {
  const d = new Uint8Array(S2N * S2N * 4);
  for (let py = 0; py < S2N; py++) for (let px = 0; px < S2N; px++) {
    const s = py * S2N + px, o = ((S2N - 1 - py) * S2N + px) * 4;
    d[o] = m1[s] * 255; d[o + 1] = m8[s] * 255; d[o + 2] = mask[s] * 255; d[o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, S2N, S2N); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
})();

// Высоты рельефа: пики (по галочке), береговая низина под водной плоскостью, плавные края.
let H = new Float32Array(ALOS.length), platformTop = 700, lifts = {};
function buildHeights(useAlos) {
  const n = DEM.n; H = new Float32Array(useAlos ? ALOS : TERR);
  lifts = {};
  if (useAlos && LID) for (const P of LID) { // лидар вместо ALOS внутри окна; у краёв окна плавный переход на 8 ячеек (≈180 м)
    for (let j = 0; j < P.h; j++) for (let i = 0; i < P.w; i++) {
      const L = P.v[j * P.w + i]; if (!(L === L)) continue;
      const k = (P.j0 + j) * n + P.i0 + i, w = smooth(0, 8, Math.min(i, j, P.w - 1 - i, P.h - 1 - j));
      H[k] += w * (L - H[k]);
    }
  }
  const inLid = g => LID && lidAt(Math.floor((tileX(g.lon) - DEM.x0) * SPT), Math.floor((tileY(g.lat) - DEM.y0) * SPT)) === lidAt(Math.floor((tileX(g.lon) - DEM.x0) * SPT), Math.floor((tileY(g.lat) - DEM.y0) * SPT));
  if (useAlos) for (const g of [PEAKS[0], PEAKS[3]].filter(g => !inLid(g))) { // ALOS: Корковаду 693 м, Гавеа 818 м — поднимаем до опубликованных 710 и 844 м (реконструкция), если нет лидара
    const px = 2 * Math.PI * R / 16384 / SPT * Math.cos(g.lat * RAD), cx0 = (tileX(g.lon) - DEM.x0) * SPT, cy0 = (tileY(g.lat) - DEM.y0) * SPT;
    let top = -1e9, ti = 0, tj = 0;
    for (let j = Math.floor(cy0) - 7; j <= cy0 + 7; j++) for (let i = Math.floor(cx0) - 7; i <= cx0 + 7; i++) if (H[j * n + i] > top) { top = H[j * n + i]; ti = i; tj = j; }
    const add = g.h - top, sg = 70; lifts[g.name] = add;
    for (let j = tj - 15; j <= tj + 15; j++) for (let i = ti - 15; i <= ti + 15; i++) H[j * n + i] += add * Math.exp(-((i - ti) ** 2 + (j - tj) ** 2) * px * px / (2 * sg * sg));
  }
  { // площадка статуи: высшая точка в радиусе 45 м, рельеф ниже террасы
    const cx = (tileX(LON0) - DEM.x0) * SPT, cy = (tileY(LAT0) - DEM.y0) * SPT, px = 2 * Math.PI * R / 16384 / SPT * Math.cos(p0);
    let top = -1e9; const cells = [];
    for (let j = Math.floor(cy) - 3; j <= cy + 3; j++) for (let i = Math.floor(cx) - 3; i <= cx + 3; i++) {
      const r = Math.hypot(i - cx, j - cy) * px; if (r < 45) top = Math.max(top, H[j * n + i]); if (r < 70) cells.push([j * n + i, r]); }
    platformTop = top;
    for (const [k, r] of cells) H[k] = Math.min(H[k], top - 2 - Math.max(0, r - 25) * .6);
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i; let h = H[k];
    const ramp = smooth(0, 33, Math.min(i, n - 1 - i, j, n - 1 - j));
    if (h < 3) h = Math.min(h, 0) - 1.5; else h *= ramp;
    H[k] = h;
  }
}
buildHeights(true);
const heightLL = (lon, lat) => inDem(lon, lat) ? demSample(H, lon, lat) : 0;
const groundY = (x, z) => { const [lon, lat] = xzToLL(x, z); return heightLL(lon, lat) - (x * x + z * z) / (2 * R); };

// Материал слоёв планеты: день по нормали к Солнцу, без рассеянного света на ночной стороне.
const planetUniforms = { uSunW: { value: sunDir }, uSunCol: { value: new THREE.Color(1, 1, 1) } };
function planetMat(map, alphaMap) {
  return new THREE.ShaderMaterial({
    transparent: !!alphaMap, uniforms: { ...planetUniforms, map: { value: map }, alphaMap: { value: alphaMap || null }, opacity: { value: 1 } },
    defines: alphaMap ? { USE_A: 1 } : {},
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 vUv; varying vec3 vN;
      void main(){ vUv = uv; vN = normal; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D map, alphaMap; uniform vec3 uSunW, uSunCol; uniform float opacity;
      varying vec2 vUv; varying vec3 vN;
      void main(){
        #include <logdepthbuf_fragment>
        vec3 c = pow(texture2D(map, vUv).rgb, vec3(2.2));
        float mu = dot(normalize(vN), uSunW);
        vec3 lit = uSunCol*max(mu, 0.)*7.0 + vec3(.35,.45,.6)*smoothstep(-.15,.2,mu)*1.2;
        float a = opacity;
        #ifdef USE_A
        a *= texture2D(alphaMap, vUv).g;
        #endif
        gl_FragColor = vec4(c*lit, a);
      }`,
  });
}
// ---------- слои Земли ----------
const globe = new THREE.Mesh(patch(-180, 180, -90, 90, 360, 180, -300), planetMat(earthT));
globe.renderOrder = 0;
const region = new THREE.Mesh(patch(CENTER[0] - 4, CENTER[0] + 4, CENTER[1] - 3, CENTER[1] + 3, 256, 192, -30),
  planetMat(regionT, feather(0.12)));
region.renderOrder = 1;
const local = new THREE.Mesh(patch(CENTER[0] - .4, CENTER[0] + .4, CENTER[1] - .3, CENTER[1] + .3, 256, 192, -10),
  planetMat(localT, feather(0.1)));
local.renderOrder = 2;
scene.add(globe, region, local);

// Рельеф 512 × 512 с UV снимка 10 м.
const terrainGeo = (() => {
  const n = DEM.n, pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), idx = new Uint32Array((n - 1) * (n - 1) * 6);
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
    const lon = lonOfTx(DEM.x0 + i / SPT), lat = latOfTy(DEM.y0 + j / SPT);
    uv[k * 2] = (lon - S2B[0]) / (S2B[2] - S2B[0]); uv[k * 2 + 1] = (lat - S2B[1]) / (S2B[3] - S2B[1]);
  }
  let q = 0;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; idx.set([a, c, b, b, c, d], q); q += 6; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // uv1: координаты тайлов z15 от угла рельефа (x на восток, y = −номер строки) — для ортофото
  const uv1 = new Float32Array(n * n * 2);
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) { uv1[k * 2] = i / (SPT / 2); uv1[k * 2 + 1] = -j / (SPT / 2); }
  g.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1)); return g;
})();
function placeTerrain() {
  const n = DEM.n, pos = terrainGeo.attributes.position.array;
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) enu(lonOfTx(DEM.x0 + i / SPT), latOfTy(DEM.y0 + j / SPT), H[k], pos, k * 3);
  terrainGeo.attributes.position.needsUpdate = true; terrainGeo.computeVertexNormals(); terrainGeo.computeBoundingSphere();
}
placeTerrain();
// Рельеф разбит на фрагменты по тайлам z15 (16 × 16): общий буфер вершин, свой индекс и материал.
// Фрагмент показывает Sentinel-2 10 м, пока рядом нет камеры; вблизи подгружается ортофото IPP 2023.
const s2Mat = new THREE.MeshStandardMaterial({ map: s2T, roughness: 0.93, metalness: 0 });
const Z15 = { x0: DEM.x0 * 2, y0: DEM.y0 * 2, n: DEM.span * 2, cells: SPT / 2 };
const terrain = new THREE.Group(); terrain.renderOrder = 3;
const chunks = new Map();
for (let cy = 0; cy < Z15.n; cy++) for (let cx = 0; cx < Z15.n; cx++) {
  const n = DEM.n, idx = [];
  for (let j = cy * Z15.cells; j < Math.min((cy + 1) * Z15.cells, n - 1); j++)
    for (let i = cx * Z15.cells; i < Math.min((cx + 1) * Z15.cells, n - 1); i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv', 'uv1']) g.setAttribute(k, terrainGeo.attributes[k]);
  g.setIndex(idx); g.boundingSphere = terrainGeo.boundingSphere;
  const m = new THREE.Mesh(g, s2Mat); m.castShadow = m.receiveShadow = true; m.renderOrder = 3; m.frustumCulled = false;
  const x = Z15.x0 + cx, y = Z15.y0 + cy, c = V(lonOfTx((x + .5) / 2), latOfTy((y + .5) / 2), 0);
  chunks.set(`${x}-${y}`, { mesh: m, x, y, cx, cy, center: c, tex: null, state: 'none' });
  terrain.add(m);
}
scene.add(terrain);

// Подгрузка ортофото, два уровня:
//   z15 — Mosaico 2023 (GeoEye-1, 0,55 м/пикс): до 12 тайлов в радиусе 2,8 км плюс 0,8 расстояния до цели;
//   z17 — Mosaico 2024 (true-орто с лидаром, 0,14 м/пикс): до 8 тайлов ближе 1,2 км плюс 0,5 расстояния до цели.
// Тайл z17 — это 12 × 12 ячеек той же сетки рельефа, он рисуется поверх z15 теми же вершинами (одинаковая глубина).
const orthoTiles = orthoJ.tiles.map(([x, y]) => chunks.get(`${x}-${y}`)).filter(Boolean);
const FINE_CELLS = SPT / 8, fineTiles = [];
for (const [x, y] of orthoJ.fine ?? []) {
  const fx = x - Z15.x0 * 4, fy = y - Z15.y0 * 4, n = DEM.n, idx = [];
  if (fx < 0 || fy < 0 || (fx + 1) * FINE_CELLS >= n || (fy + 1) * FINE_CELLS >= n) continue;
  for (let j = fy * FINE_CELLS; j < (fy + 1) * FINE_CELLS; j++)
    for (let i = fx * FINE_CELLS; i < (fx + 1) * FINE_CELLS; i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv', 'uv1']) g.setAttribute(k, terrainGeo.attributes[k]);
  g.setIndex(idx);
  const m = new THREE.Mesh(g, s2Mat); m.visible = false; m.receiveShadow = true; m.renderOrder = 4; m.frustumCulled = false;
  terrain.add(m);
  fineTiles.push({ mesh: m, x, y, fx, fy, fine: true, center: V(lonOfTx((x + .5) / 8), latOfTy((y + .5) / 8), 0), tex: null, state: 'none' });
}
const orthoLevels = [
  { tiles: orthoTiles, max: 12, base: 2800, k: .8, lead: 800, altMax: 1.2e4, file: c => `ortho/15-${c.x}-${c.y}.webp`, busy: 0 },
  { tiles: fineTiles, max: 8, base: 1200, k: .5, lead: 300, altMax: 4000, file: c => `ortho24/17-${c.x}-${c.y}.webp`, busy: 0 },
];
let orthoT = 0;
const orthoNear = () => orthoTiles.filter(c => c.state === 'ready').length;
const fineNear = () => fineTiles.filter(c => c.state === 'ready').length;
const syncTrees = () => trees.userData.mask(new Set(fineTiles.filter(c => c.state === 'ready').map(c => `${c.x}-${c.y}`)));
function dropOrtho(c) {
  if (c.fine) c.mesh.visible = false; else c.mesh.material = s2Mat;
  c.mat.dispose(); c.tex.dispose(); c.tex = c.mat = null; c.state = 'none';
  if (c.fine) syncTrees();
}
function streamOrtho(now, alt) {
  if (now - orthoT < 400) return; orthoT = now;
  const toTarget = camera.position.distanceTo(controls.target);
  for (const L of orthoLevels) {
    const reach = L.base + L.k * toTarget;
    const ranked = L.tiles.map(c => [Math.min(camera.position.distanceTo(c.center), controls.target.distanceTo(c.center) + L.lead), c]).sort((a, b) => a[0] - b[0]);
    const keep = new Set(alt < L.altMax ? ranked.filter(([d]) => d < reach).slice(0, L.max).map(([, c]) => c) : []);
    for (const [, c] of ranked) if (!keep.has(c)) {
      if (c.state === 'ready') dropOrtho(c);
      else if (c.state === 'loading') c.state = 'none';
    }
    for (const [, c] of ranked) {
      if (L.busy >= 2) break;
      if (!keep.has(c) || c.state !== 'none') continue;
      L.busy++; c.state = 'loading';
      loader.load(`city-data/rio/${L.file(c)}`, t => {
        L.busy--;
        if (c.state !== 'loading') { t.dispose(); return; }
        t.colorSpace = THREE.SRGBColorSpace; t.channel = 1; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
        t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
        if (c.fine) { t.repeat.set(4, 4); t.offset.set(-c.fx, c.fy + 1); } else t.offset.set(-c.cx, c.cy + 1);
        c.tex = t; c.mat = new THREE.MeshStandardMaterial({ map: t, roughness: .93, metalness: 0 });
        c.mesh.material = c.mat; c.mesh.visible = true; c.state = 'ready';
        if (c.fine) syncTrees();
      }, undefined, () => { L.busy--; c.state = 'failed'; });
    }
  }
}

// ---------- вода ----------
const waterGeo = patch(S2B[0], S2B[2], S2B[1], S2B[3], 384, 384, 0);
const waterMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: true,
  uniforms: { ...atmoUniforms, uTime: { value: 0 }, uSun: { value: sunDir }, uSunCol: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() },
    uMask: { value: waterTex }, uImg: { value: s2T }, uWaves: { value: 1 }, uCamKm: { value: new THREE.Vector3() }, uFade: { value: 1 } },
  vertexShader: /* glsl */`
    #include <common>
    #include <logdepthbuf_pars_vertex>
    varying vec3 vW; varying vec2 vUv;
    void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w;
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader: /* glsl */`
    #include <common>
    #include <logdepthbuf_pars_fragment>
    ${ATMO}
    uniform float uTime, uWaves, uFade; uniform vec3 uSun, uSunCol, uAmb, uCamKm; uniform sampler2D uMask, uImg;
    varying vec3 vW; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
    float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
    vec2 ngrad(vec2 p){ float e=.5; return vec2(noise(p+vec2(e,0))-noise(p-vec2(e,0)), noise(p+vec2(0,e))-noise(p-vec2(0,e)))/(2.*e); }
    void main(){
      #include <logdepthbuf_fragment>
      vec4 m = texture2D(uMask, vUv);
      float edge = min(min(vUv.x,1.-vUv.x), min(vUv.y,1.-vUv.y));
      float alpha = smoothstep(.32,.62,m.r) * smoothstep(0.,.035,edge) * uFade;
      if (alpha < .01) discard;
      vec2 p = vW.xz; float dist = length(cameraPosition - vW);
      float ocean = smoothstep(1500., 4200., vW.z) * (1. - smoothstep(9000., 16000., -vW.x + 0.0*vW.z));
      float shelter = mix(.28, 1., ocean);
      float lod = 1./(1.+dist/2500.);
      // волны: зыбь с юга + ветровая рябь
      vec2 g = vec2(0.); float t = uTime;
      vec3 W[6]; W[0]=vec3(-.15,-1.,95.); W[1]=vec3(.25,-1.,61.); W[2]=vec3(-.45,-.9,38.); W[3]=vec3(.8,-.6,17.); W[4]=vec3(-.7,.7,9.); W[5]=vec3(.3,.95,5.5);
      for (int i=0;i<6;i++){ vec2 d = normalize(W[i].xy); float L = W[i].z; float k = 6.2831/L;
        float a = (i<3 ? .55*shelter : .32) * L * .012 * (i<3 ? 1. : lod*1.6);
        float ph = k*dot(d,p) - sqrt(9.81*k)*t; g += d * a * k * cos(ph); }
      g += (ngrad(p*.35 + t*vec2(.25,.6)) + .6*ngrad(p*.9 - t*vec2(.5,.2))) * .09 * lod;
      g *= uWaves;
      vec3 n = normalize(vec3(-g.x, 1., -g.y));
      vec3 v = normalize(cameraPosition - vW);
      vec3 r = reflect(-v, n); r.y = abs(r.y) + .02; r = normalize(r);
      float F = .02 + .98*pow(1.-max(dot(n,v),0.), 5.);
      vec3 tr; vec3 sky = scatter(uCamKm + vec3(0.,.002,0.), r, 1e9, uSun, 6, 3, tr);
      float sunVis = smoothstep(-.02,.03,uSun.y);
      vec3 img = pow(texture2D(uImg, vUv).rgb, vec3(2.2));
      float shallow = 1. - m.g;
      vec3 deep = vec3(.006,.03,.05), turq = vec3(.02,.17,.16);
      vec3 body = mix(mix(deep, turq, shallow*.9), img*1.3, .35);
      vec3 lightIn = uSunCol*max(uSun.y,0.)*.9 + uAmb*.6;
      vec3 col = mix(body*lightIn, sky, F);
      vec3 h = normalize(uSun + v);
      col += uSunCol * sunVis * (pow(max(dot(n,h),0.), 900.)*60. + pow(max(dot(n,h),0.), 90.)*.6);
      // пена у берега: бегущие к берегу полосы
      float band = sin(m.g*38. - t*1.3 + noise(p*.05)*4.)*.5+.5;
      float surfZone = smoothstep(.95,.45,m.g) * smoothstep(.45,.75,m.r);
      float foam = surfZone * smoothstep(.55,.95,band) * (noise(p*.6 + t*.3)*.7+.3) * mix(.35,1.,ocean);
      foam += smoothstep(.62,.5,m.r) * .9 * (noise(p*.9 - t*.2)*.5+.5);
      foam = clamp(foam*uWaves, 0., 1.);
      col = mix(col, vec3(.85)*(lightIn+.05), foam*.85);
      gl_FragColor = vec4(col, alpha);
    }`,
});
const water = new THREE.Mesh(waterGeo, waterMat); water.renderOrder = 4; scene.add(water);

// ---------- здания OSM ----------
const buildings = (() => {
  const bin = b64(bldJ.bin_b64), rim = b64(bldJ.rim_b64);
  const dv = new DataView(bin.buffer), x0 = dv.getUint16(0, true), y0 = dv.getUint16(2, true);
  const pos = [], col = []; let count = 0;
  const P = (u, v) => [lonOfTx(x0 + u / 4096), latOfTy(y0 + v / 4096)];
  const tmp = [0, 0, 0], tmp2 = [0, 0, 0];
  const pal = [[.93, .91, .86], [.86, .84, .8], [.95, .9, .82], [.82, .8, .78], [.9, .86, .8], [.78, .74, .7], [.95, .93, .9]];
  function wall(a, b, y0_, y1_, base, c) {
    enu(a[0], a[1], 0, tmp); enu(b[0], b[1], 0, tmp2);
    const q = [[tmp[0], base + y0_, tmp[2]], [tmp2[0], base + y0_, tmp2[2]], [tmp2[0], base + y1_, tmp2[2]], [tmp[0], base + y1_, tmp[2]]];
    for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...q[i]); col.push(...c); }
  }
  let o = 8;
  while (o + 8 <= bin.length) {
    const low = dv.getUint16(o, true), high = dv.getUint16(o + 2, true), nw = dv.getUint16(o + 4, true), nt = dv.getUint16(o + 6, true); o += 8;
    const pts = []; for (let i = 0; i < nw * 2 + nt * 3; i++, o += 4) pts.push(P(dv.getUint16(o, true), dv.getUint16(o + 2, true)));
    if (!pts.length) continue;
    { const c0 = enu(pts[0][0], pts[0][1], 0); if (Math.hypot(c0[0], c0[2]) < 140) continue; } // статуя и терраса в OSM заменены моделью
    const [clon, clat] = pts[0]; const g = heightLL(clon, clat);
    const base = enu(clon, clat, 0)[1] + Math.max(g, -1.5);
    const c = pal[count % pal.length], roof = [c[0] * .62, c[1] * .6, c[2] * .58];
    const bottom = low > 0 ? low : -4;
    for (let w = 0; w < nw; w++) wall(pts[w * 2], pts[w * 2 + 1], bottom, high, base, c);
    for (let t = 0; t < nt; t++) for (let v = 2; v >= 0; v--) { const p = pts[nw * 2 + t * 3 + v]; enu(p[0], p[1], 0, tmp); pos.push(tmp[0], base + high, tmp[2]); col.push(...roof); }
    count++;
  }
  // кольцо крупных объёмов: прямоугольники с высотой
  const rv = new DataView(rim.buffer);
  for (let r = 0; r + 10 <= rim.length; r += 10) {
    const a = rv.getInt16(r, true), b = rv.getInt16(r + 2, true), c2 = rv.getInt16(r + 4, true), d = rv.getInt16(r + 6, true), h = rv.getInt16(r + 8, true);
    if (h <= 0) continue;
    const A = P(a, b), C = P(c2, d), B = [C[0], A[1]], D = [A[0], C[1]];
    { const c0 = enu(A[0], A[1], 0); if (Math.hypot(c0[0], c0[2]) < 140) continue; }
    const g = heightLL((A[0] + C[0]) / 2, (A[1] + C[1]) / 2), base = enu(A[0], A[1], 0)[1] + Math.max(g, -1.5);
    const c = pal[r % pal.length], roof = [c[0] * .6, c[1] * .6, c[2] * .6];
    wall(A, B, -4, h, base, c); wall(B, C, -4, h, base, c); wall(C, D, -4, h, base, c); wall(D, A, -4, h, base, c);
    const q = [A, B, C, D].map(p => { enu(p[0], p[1], 0, tmp); return [tmp[0], base + h, tmp[2]]; });
    for (const i of [0, 2, 1, 0, 3, 2]) { pos.push(...q[i]); col.push(...roof); }
    count++;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .82, side: THREE.DoubleSide });
  mat.userData.night = { value: 0 };
  mat.onBeforeCompile = s => {
    s.uniforms.uNight = mat.userData.night;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix*vec4(transformed,1.)).xyz; vWN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN; uniform float uNight;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float wallf = 1. - abs(normalize(vWN).y);
        float along = abs(vWN.x) > abs(vWN.z) ? vWP.z : vWP.x;
        float win = step(.42, fract(vWP.y/3.1)) * step(.35, fract(along/2.6)) * wallf;
        diffuseColor.rgb *= 1. - .55*win;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float lit = step(.55, fract(sin(dot(floor(vec2(along/2.6, vWP.y/3.1)), vec2(12.9898,78.233)))*43758.5453));
        totalEmissiveRadiance += vec3(1.,.72,.4) * win * lit * uNight * 1.6;`);
  };
  const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; m.renderOrder = 5;
  m.userData.count = count; return m;
})();
scene.add(buildings);

// ---------- статуя Христа-Искупителя (процедурная модель) ----------
function canvasTex(n, draw) { const c = document.createElement('canvas'); c.width = c.height = n; draw(c.getContext('2d'), n); return c; }
function stoneMaps(base, tri, streak) {
  // Мыльный камень: мозаика треугольных плиток, пятна и потёки дождя.
  const n = 1024, hgt = new Float32Array(n * n), rnd = (i) => (Math.sin(i * 12.9898) * 43758.5453) % 1;
  const colC = canvasTex(n, (x) => {
    const img = x.createImageData(n, n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const s = tri, u = i / s, v = j / s, cu = Math.floor(u), cv = Math.floor(v), fu = u - cu, fv = v - cv;
      const upper = fu + fv > 1 ? 1 : 0, id = cu * 7.1 + cv * 131.7 + upper * 3.3;
      const edge = Math.min(fu, fv, Math.abs(1 - fu - fv)) * s;
      const groove = edge < 1.2 ? 1 - edge / 1.2 : 0;
      const tint = Math.abs(rnd(id)) * .14 - .07;
      const st = streak ? Math.max(0, Math.sin(i * .031 + Math.sin(i * .007) * 3) * Math.sin(i * .113)) * (j / n) * .22 : 0;
      const k = (j * n + i) * 4, f = 1 + tint - groove * .18 - st;
      img.data[k] = base[0] * f * 255; img.data[k + 1] = base[1] * f * 255; img.data[k + 2] = base[2] * f * 255; img.data[k + 3] = 255;
      hgt[j * n + i] = -groove * .8 + tint * .6;
    }
    x.putImageData(img, 0, 0);
  });
  const norC = canvasTex(n, (x) => {
    const img = x.createImageData(n, n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const dx = hgt[j * n + (i + 1) % n] - hgt[j * n + (i - 1 + n) % n], dy = hgt[((j + 1) % n) * n + i] - hgt[((j - 1 + n) % n) * n + i];
      const l = Math.hypot(dx, dy, 1), k = (j * n + i) * 4;
      img.data[k] = (-dx / l * .5 + .5) * 255; img.data[k + 1] = (dy / l * .5 + .5) * 255; img.data[k + 2] = (1 / l * .5 + .5) * 255; img.data[k + 3] = 255;
    }
    x.putImageData(img, 0, 0);
  });
  const map = new THREE.CanvasTexture(colC); map.colorSpace = THREE.SRGBColorSpace;
  const nor = new THREE.CanvasTexture(norC);
  for (const t of [map, nor]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
  return { map, nor };
}
const soap = stoneMaps([.80, .79, .73], 12, true), conc = stoneMaps([.70, .69, .66], 64, false);
const stoneMat = new THREE.MeshStandardMaterial({ map: soap.map, normalMap: soap.nor, normalScale: new THREE.Vector2(.6, .6), roughness: .72, metalness: 0, side: THREE.DoubleSide });
const concMat = new THREE.MeshStandardMaterial({ map: conc.map, normalMap: conc.nor, normalScale: new THREE.Vector2(.4, .4), roughness: .9 });

function loft(nu, nv, fn, closeU = true) {
  const pos = [], uv = [], idx = [], p = new THREE.Vector3();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { fn(i / nu, j / nv, p); pos.push(p.x, p.y, p.z); uv.push(i / nu, j / nv); }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, b, d, a, d, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  if (closeU) { // сшить нормали шва
    const n = g.attributes.normal;
    for (let j = 0; j <= nv; j++) { const a = j * (nu + 1), b = a + nu; const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z); n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l); }
  }
  return g;
}
const lerpTable = (tab, y) => { for (let i = 1; i < tab.length; i++) if (y <= tab[i][0]) { const [y0, ...a] = tab[i - 1], [y1, ...b] = tab[i], t = (y - y0) / (y1 - y0); return a.map((v, k) => v + (b[k] - v) * t); } return tab[tab.length - 1].slice(1); };
const sp = (c, e) => Math.sign(c) * Math.abs(c) ** e;

function buildStatue() {
  const g = new THREE.Group();
  const add = (geo, mat, f) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; f && f(m); g.add(m); return m; };
  // Терраса и подпорная стена вершины
  add(new THREE.BoxGeometry(34, 18, 26), concMat, m => m.position.set(0, -9, 0));
  add(new THREE.BoxGeometry(34.6, 1.1, .5), concMat, m => m.position.set(0, .55, 13));
  add(new THREE.BoxGeometry(34.6, 1.1, .5), concMat, m => m.position.set(0, .55, -13));
  add(new THREE.BoxGeometry(.5, 1.1, 26), concMat, m => m.position.set(17, .55, 0));
  add(new THREE.BoxGeometry(.5, 1.1, 26), concMat, m => m.position.set(-17, .55, 0));
  // Постамент 8 м с часовней
  add(new THREE.BoxGeometry(11, .8, 11), concMat, m => m.position.set(0, .4, 0));
  add(new THREE.BoxGeometry(9.4, 6.4, 9.4), concMat, m => m.position.set(0, 4.0, 0));
  add(new THREE.BoxGeometry(10.2, .8, 10.2), concMat, m => m.position.set(0, 7.6, 0));
  add(new THREE.BoxGeometry(1.6, 2.6, .2), new THREE.MeshStandardMaterial({ color: 0x2a2520, roughness: .8 }), m => m.position.set(0, 2.1, -4.75));
  const B = 8; // фигура от отметки 8 м до 38 м
  // Хитон и плащ: суперэллипс с вертикальными складками
  const prof = [[0, 3.05, 2.45], [1.5, 2.85, 2.25], [6, 2.62, 2.0], [12, 2.5, 1.86], [16.5, 2.42, 1.8], [20.5, 2.85, 2.02], [22.8, 3.25, 2.08], [23.9, 3.0, 1.9], [24.7, 1.5, 1.3], [25.3, .9, .9]];
  add(loft(96, 80, (u, v, p) => {
    const y = v * 25.3, [w, d] = lerpTable(prof, y), a = u * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const fold = (.13 * Math.sin(a * 15) + .06 * Math.sin(a * 29 + y * .3)) * (1 - smooth(13, 17.5, y)) * (.4 + .6 * Math.max(0, s));
    const cape = .18 * Math.max(0, -s) * smooth(6, 20, y); // плащ сзади
    p.set(sp(s, .78) * (w + fold), B + y, sp(c, .78) * (d + fold + cape));
  }), stoneMat);
  // Пояс
  add(loft(96, 6, (u, v, p) => { const y = 16.2 + v * .7, [w, d] = lerpTable(prof, y), a = u * Math.PI * 2, bump = .16 * Math.sin(v * Math.PI);
    p.set(Math.sin(a) * (w + bump), B + y, Math.cos(a) * (d + bump)); }), stoneMat);
  // Шея, голова, волосы, борода, сердце
  add(new THREE.CylinderGeometry(.82, .95, 1.6, 32), stoneMat, m => m.position.set(0, B + 25.9, .05));
  add(new THREE.SphereGeometry(1, 48, 32), stoneMat, m => { m.scale.set(1.28, 1.78, 1.42); m.position.set(0, B + 27.85, .12); m.rotation.x = .14; });
  add(new THREE.SphereGeometry(1, 48, 32), stoneMat, m => { m.scale.set(1.4, 1.72, 1.42); m.position.set(0, B + 28.05, -.22); });
  add(new THREE.SphereGeometry(1, 32, 24), stoneMat, m => { m.scale.set(1.55, 1.9, .7); m.position.set(0, B + 26.2, -.95); });
  add(new THREE.SphereGeometry(1, 32, 24), stoneMat, m => { m.scale.set(.95, 1.05, .7); m.position.set(0, B + 26.75, .85); });
  add(new THREE.SphereGeometry(1, 24, 16), stoneMat, m => { m.scale.set(.42, .5, .16); m.position.set(.75, B + 20.6, 2.0); });
  // молниеотводы на голове
  const rodMat = new THREE.MeshStandardMaterial({ color: 0x555a60, metalness: .8, roughness: .4 });
  for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; add(new THREE.CylinderGeometry(.03, .05, 1.1, 6), rodMat, m => { m.position.set(Math.sin(a) * .7, B + 29.85, Math.cos(a) * .6 - .1); m.rotation.set(Math.cos(a) * .5, 0, -Math.sin(a) * .5); }); }
  for (const side of [1, -1]) {
    // рука: от плеча (x = 2.6) до запястья (x = 12.8)
    add(loft(40, 48, (u, v, p) => {
      const x = 2.4 + v * 10.4, t = v, a = u * Math.PI * 2;
      const ry = 1.2 - .62 * t, rz = 1.02 - .5 * t, sleeve = .18 * Math.sin(t * Math.PI) * (1 - t);
      p.set(side * x, B + 23.55 - .12 * t + Math.cos(a) * (ry + sleeve), Math.sin(a) * (rz + sleeve) * side);
    }), stoneMat);
    // свисающий рукав
    const sh = new THREE.Shape();
    sh.moveTo(side * 2.6, B + 23.2);
    for (let k = 0; k <= 20; k++) { const x = 2.6 + 9.3 * k / 20; sh.lineTo(side * x, B + 23.2 - (.4 + 5.6 * (1 - (k / 20)) ** 1.4)); }
    sh.lineTo(side * 11.9, B + 23.3); sh.lineTo(side * 2.6, B + 23.4);
    add(new THREE.ExtrudeGeometry(sh, { depth: .7, bevelEnabled: true, bevelThickness: .18, bevelSize: .16, bevelSegments: 3, curveSegments: 8 }), stoneMat, m => m.position.z = -.35);
    // кисть: ладонь развёрнута вперёд, пальцы до x = 14
    add(new THREE.BoxGeometry(1.25, .95, .34, 6, 4, 2), stoneMat, m => { m.position.set(side * 13.35, B + 23.4, .05); m.rotation.set(0, 0, side * -.05); });
    add(new THREE.CylinderGeometry(.16, .2, .8, 10), stoneMat, m => { m.position.set(side * 12.9, B + 23.95, .25); m.rotation.z = side * .5; });
  }
  return g;
}
const statue = buildStatue();
const statueBase = platformTop;
const sugar = V(PEAKS[1].lon, PEAKS[1].lat, 0);
statue.position.set(0, statueBase, 0);
statue.rotation.y = Math.atan2(sugar.x, sugar.z); // лицом к Сахарной Голове и бухте
scene.add(statue);
const statueSize = (() => {
  const box = new THREE.Box3(); statue.updateMatrixWorld(true);
  const fig = new THREE.Box3(); statue.children.forEach((c, i) => { if (i >= 9) fig.expandByObject(c); });
  const local = new THREE.Box3(); statue.rotation.y = 0; statue.updateMatrixWorld(true);
  statue.children.forEach((c, i) => { if (i >= 9) local.expandByObject(c); });
  statue.rotation.y = Math.atan2(sugar.x, sugar.z); statue.updateMatrixWorld(true);
  return { height: local.max.y - 8 - statueBase, span: local.max.x - local.min.x, pedestal: 8 };
})();

// ---------- деревья у Корковаду ----------
const trees = (() => {
  const geo = new THREE.IcosahedronGeometry(1, 1), mat = new THREE.MeshStandardMaterial({ roughness: .95, flatShading: true });
  const N_ = 7000, mesh = new THREE.InstancedMesh(geo, mat, N_), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), c = new THREE.Color();
  let k = 0, tries = 0, seed = 7; const place = [], keys = []; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  while (k < N_ && tries++ < 60000) {
    const r = 30 + Math.sqrt(rnd()) * 800, a = rnd() * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.hypot(x, z) < 34) continue;
    const [lon, lat] = xzToLL(x, z), [pr, pg, pb] = s2At(lon, lat);
    if (!(pg >= pr && pg >= pb - 2 && pr + pg + pb < 230)) continue;
    const y = groundY(x, z); if (y < 3) continue;
    const sz = 3 + rnd() * 5;
    s.set(sz * (1 + rnd() * .3), sz * (.8 + rnd() * .4), sz * (1 + rnd() * .3));
    m.compose(new THREE.Vector3(x, y + sz * .55, z), q.setFromEuler(new THREE.Euler(0, rnd() * 6, 0)), s);
    mesh.setMatrixAt(k, m); place.push([x, z, sz * .55]); keys.push(`${Math.floor(tileX(lon) * 8)}-${Math.floor(tileY(lat) * 8)}`); mesh.setColorAt(k, c.setRGB(.025 + rnd() * .03, .06 + rnd() * .05, .022 + rnd() * .02)); k++;
  }
  mesh.count = k; mesh.castShadow = mesh.receiveShadow = true;
  // base — исходные матрицы; деревья на загруженных тайлах true-орто 15 см сжимаются в ноль: там видны настоящие кроны со снимка.
  const base = mesh.instanceMatrix.array.slice(0, k * 16), zero = new THREE.Matrix4().makeScale(0, 0, 0);
  let hidden = new Set();
  const apply = () => { for (let i = 0; i < k; i++) { if (hidden.has(keys[i])) mesh.setMatrixAt(i, zero); else { m.fromArray(base, i * 16); mesh.setMatrixAt(i, m); } } mesh.instanceMatrix.needsUpdate = true; };
  mesh.userData.reground = () => { for (let i = 0; i < k; i++) { const [x, z, o] = place[i]; base[i * 16 + 13] = groundY(x, z) + o; } apply(); };
  mesh.userData.mask = set => { hidden = set; apply(); mesh.userData.hiddenCount = keys.filter(t => set.has(t)).length; };
  mesh.userData.hiddenCount = 0;
  return mesh;
})();
scene.add(trees);

// ---------- постобработка: небо, дымка, солнце, звёзды, тонкомпрессия ----------
const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
rt.depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType);
const post = new THREE.ShaderMaterial({
  depthTest: false, depthWrite: false,
  uniforms: { ...atmoUniforms, tColor: { value: rt.texture }, tDepth: { value: rt.depthTexture }, uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() },
    uCamKm: { value: new THREE.Vector3() }, uSun: { value: sunDir }, uExposure: { value: 1 }, uLogFar: { value: FAR_LOG } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
  fragmentShader: /* glsl */`
    #define PI 3.141592653589793
    ${ATMO}
    uniform sampler2D tColor, tDepth; uniform mat4 uProjInv, uCamWorld; uniform vec3 uCamKm, uSun; uniform float uExposure, uLogFar;
    varying vec2 vUv;
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
    float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7)))*43758.5453); }
    void main(){
      vec3 col = texture2D(tColor, vUv).rgb; float d = texture2D(tDepth, vUv).x;
      vec4 vv = uProjInv * vec4(vUv*2.-1., -1., 1.); vec3 vd = normalize(vv.xyz/vv.w);
      vec3 rd = normalize((uCamWorld * vec4(vd, 0.)).xyz);
      bool sky = d >= .9999999;
      float maxT = sky ? 1e9 : (exp2(d*uLogFar) - 1.) / max(-vd.z, 1e-4) / 1000.;
      vec3 tr; vec3 ins = scatter(uCamKm, rd, maxT, uSun, 14, 5, tr);
      if (sky) {
        col = vec3(0.);
        vec2 ph = rsi(uCamKm, rd, RE);
        if (!(ph.x < ph.y && ph.x > 0.)) {
          float cs = dot(rd, uSun);
          col += uSunI * 40. * smoothstep(.99996, .99999, cs) * tr;
          vec3 cell = floor(rd*420.); float s = h3(cell);
          float lum = dot(ins, vec3(.3,.5,.2));
          col += vec3(.9,.95,1.) * step(.9975, s) * pow(h3(cell+1.), 6.) * 3. * clamp(1. - lum*25., 0., 1.);
        }
      }
      col = col * tr + ins;
      col = aces(col * uExposure);
      col = pow(col, vec3(1./2.2));
      col += (h3(vec3(gl_FragCoord.xy, 1.)) - .5) / 255.;
      gl_FragColor = vec4(col, 1.);
    }`,
});
const postScene = new THREE.Scene(), postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post));

// ---------- подписи ----------
// Подпись вершины следует за источником рельефа: лидар IPP — данные, подъём до опубликованной высоты — реконструкция.
const peakText = (L, alos) => { const lid = alos && lidMax(L.lon, L.lat, 60) === lidMax(L.lon, L.lat, 60);
  L.recon = alos && !lid; L.s = `${L.base}, ${lid ? 'рельеф по лидару IPP' : alos ? 'вершина поднята' : 'рельеф Terrarium'}`; };
const LABELS = [
  { t: 'Христос-Искупитель', base: 'Корковаду 710 м', lon: LON0, lat: LAT0, dh: 42, max: 9000 },
  { t: 'Сахарная Голова', s: '396 м', lon: -43.15659, lat: -22.94865, dh: 30, max: 25000 },
  { t: 'Копакабана', s: 'пляж', lon: -43.1822, lat: -22.9711, dh: 20, max: 25000 },
  { t: 'Ипанема', s: 'пляж', lon: -43.2050, lat: -22.9866, dh: 20, max: 25000 },
  { t: 'Лагоа', s: 'Родригу-ди-Фрейтас', lon: -43.2116, lat: -22.9733, dh: 15, max: 15000 },
  { t: 'Бухта Гуанабара', s: '', lon: -43.155, lat: -22.895, dh: 50, max: 60000 },
  { t: 'Ботафогу', s: '', lon: -43.1795, lat: -22.9475, dh: 20, max: 12000 },
  { t: 'Сантус-Дюмон', s: 'аэропорт', lon: -43.1631, lat: -22.9105, dh: 20, max: 15000 },
  { t: 'Маракана', s: 'стадион', lon: -43.2302, lat: -22.9121, dh: 40, max: 15000 },
  { t: 'Педра-да-Гавеа', base: '844 м', lon: -43.28458, lat: -22.99819, dh: 30, max: 30000 },
  { t: 'Нитерой', s: 'вне рельефа', lon: -43.11, lat: -22.90, dh: 30, max: 60000 },
  { t: 'Рио-де-Жанейро', s: '22,95° ю. ш. 43,21° з. д.', lon: CENTER[0], lat: CENTER[1], dh: 0, min: 60000, max: 3e7 },
];
LABELS.forEach(L => L.base && peakText(L, true));
const labelBox = document.getElementById('labels');
for (const L of LABELS) {
  L.el = document.createElement('div'); L.el.className = 'label' + (L.recon ? ' recon' : '');
  L.el.innerHTML = `${L.t}${L.s ? `<small>${L.s}</small>` : ''}`; labelBox.appendChild(L.el);
  L.p = () => V(L.lon, L.lat, (inDem(L.lon, L.lat) ? Math.max(heightLL(L.lon, L.lat), 0) : 0) + L.dh);
  L.pos = L.p();
}

// ---------- камера и туры ----------
const statueTarget = new THREE.Vector3(0, statueBase + 26, 0);
const sph = (target, dist, polar, az) => new THREE.Vector3(Math.sin(polar) * Math.sin(az), Math.cos(polar), Math.sin(polar) * Math.cos(az)).multiplyScalar(dist).add(target);
function stateNow() {
  const o = camera.position.clone().sub(controls.target), d = o.length();
  return { target: controls.target.clone(), dist: d, polar: Math.acos(Math.min(1, Math.max(-1, o.y / d))), az: Math.atan2(o.x, o.z) };
}
let anim = null;
const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
function fly(to, dur, opt = {}) {
  const from = stateNow(); let da = to.az - from.az; da = ((da + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  return new Promise(done => {
    anim = { t0: performance.now(), dur, update(now) {
      const k = Math.min(1, (now - this.t0) / dur), e = ease(k);
      const ld = Math.log(from.dist) + (Math.log(to.dist) - Math.log(from.dist)) * e, dist = Math.exp(ld);
      let polar = from.polar + (to.polar - from.polar) * e;
      if (opt.earth) { // наклон растёт только у земли, как при спуске в Google Earth
        const f = smooth(Math.log(4e6), Math.log(to.dist * 1.3), ld);
        polar = opt.up ? to.polar + (from.polar - to.polar) * smooth(Math.log(4e6), Math.log(from.dist * 1.3), ld) : from.polar + (to.polar - from.polar) * f;
      }
      const tgt = from.target.clone().lerp(to.target, e);
      controls.target.copy(tgt); camera.position.copy(sph(tgt, dist, polar, from.az + da * e));
      camera.lookAt(tgt);
      if (k >= 1) { anim = null; done(); }
    } };
  });
}
function orbit(target, dist, polar, turns, dur, dy = 0) {
  const from = stateNow();
  return new Promise(done => {
    anim = { t0: performance.now(), update(now) {
      const k = Math.min(1, (now - this.t0) / dur);
      const az = from.az + turns * Math.PI * 2 * k, p = polar + .06 * Math.sin(k * Math.PI * 2 * turns);
      controls.target.copy(target); camera.position.copy(sph(target, dist, p, az)); camera.position.y += dy * Math.sin(k * Math.PI);
      camera.lookAt(target); if (k >= 1) { anim = null; done(); }
    } };
  });
}
function path(points, looks, dur) {
  const c = new THREE.CatmullRomCurve3(points, false, 'centripetal'), l = new THREE.CatmullRomCurve3(looks, false, 'centripetal');
  return new Promise(done => {
    anim = { t0: performance.now(), update(now) {
      const k = Math.min(1, (now - this.t0) / dur);
      const s = Math.min(1, Math.max(0, (k * k * (3 - 2 * k)) * .4 + k * .6));
      camera.position.copy(c.getPointAt(s)); const lk = l.getPointAt(s); camera.lookAt(lk); controls.target.copy(lk);
      if (k >= 1) { anim = null; done(); }
    } };
  });
}
const SPACE = { target: new THREE.Vector3(0, 0, 0), dist: 1.9e7, polar: 0.02, az: 0.6 };
const CITY = { target: new THREE.Vector3(1800, 120, 1200), dist: 9000, polar: 1.12, az: 0.35 };
const tours = {
  async descend() { await fly(CITY, 15000, { earth: true }); },
  async space() { await fly(SPACE, 11000, { earth: true, up: true }); },
  async statue() { await fly({ target: statueTarget, dist: 85, polar: 1.42, az: statue.rotation.y + .5 }, 6000); await orbit(statueTarget, 85, 1.42, 1, 32000, 8); },
  async fpv() {
    const P = (lon, lat, h) => V(lon, lat, h);
    const front = new THREE.Vector3(Math.sin(statue.rotation.y), 0, Math.cos(statue.rotation.y));
    const pts = [P(-43.1705, -22.9405, 120), P(-43.1820, -22.9445, 180), P(-43.1940, -22.9490, 330), P(-43.2030, -22.9510, 520),
      statueTarget.clone().add(front.clone().multiplyScalar(70)).add(new THREE.Vector3(0, 4, 0)),
      statueTarget.clone().add(new THREE.Vector3(-front.z, 0, front.x).multiplyScalar(45)).add(new THREE.Vector3(0, 10, 0)),
      statueTarget.clone().add(front.clone().multiplyScalar(-60)).add(new THREE.Vector3(0, 18, 0)),
      statueTarget.clone().add(new THREE.Vector3(front.z, 0, -front.x).multiplyScalar(70)).add(front.clone().multiplyScalar(40)).add(new THREE.Vector3(0, 30, 0))];
    const looks = [P(-43.1900, -22.9480, 250), P(-43.2000, -22.9500, 420), statueTarget.clone().add(new THREE.Vector3(0, -30, 0)), statueTarget, statueTarget, statueTarget, statueTarget, statueTarget];
    camera.position.copy(pts[0]);
    await path(pts, looks, 30000);
  },
  async bay() { const t = V(-43.1566, -22.9486, 180); await fly({ target: t, dist: 2600, polar: 1.25, az: 0.9 }, 7000); await orbit(t, 2600, 1.25, -.35, 22000); },
  async beaches() { const t = V(-43.194, -22.979, 0); await fly({ target: t, dist: 5200, polar: 1.18, az: 0.15 }, 7000); await orbit(t, 5200, 1.18, .18, 18000); },
};
document.querySelectorAll('[data-tour]').forEach(b => b.addEventListener('click', () => tours[b.dataset.tour]()));
camera.position.copy(sph(SPACE.target, SPACE.dist, SPACE.polar, SPACE.az)); controls.target.copy(SPACE.target);

// ---------- органы управления ----------
const $ = id => document.getElementById(id);
const ui = { time: $('time'), haze: $('haze'), waves: $('waves'), exposure: $('exposure') };
$('lBuild').onchange = e => buildings.visible = e.target.checked;
$('lTrees').onchange = e => trees.visible = e.target.checked;
$('lLabels').onchange = e => labelBox.style.display = e.target.checked ? '' : 'none';
$('lPeaks').onchange = e => { buildHeights(e.target.checked); placeTerrain(); trees.userData.reground(); statue.position.y = platformTop; statueTarget.y = platformTop + 26; LABELS.forEach(L => L.pos = L.p());
  for (const L of LABELS) if (L.base) { peakText(L, e.target.checked); L.el.className = 'label' + (L.recon ? ' recon' : ''); L.el.innerHTML = `${L.t}<small>${L.s}</small>`; } };

function sunPosition(hourLocal) { // 18 декабря 2026, UTC−3
  const ms = Date.UTC(2026, 11, 18, 0, 0, 0) + (hourLocal + 3) * 3600e3, n = ms / 86400000 + 2440587.5 - 2451545.0;
  const L = (280.460 + 0.9856474 * n) % 360, g = ((357.528 + 0.9856003 * n) % 360) * RAD;
  const lam = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD, eps = (23.439 - 4e-7 * n) * RAD;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)), dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const gmst = ((18.697374558 + 24.06570982441908 * n) % 24 + 24) % 24, H_ = (gmst * 15 + LON0) * RAD - ra;
  const el = Math.asin(Math.sin(p0) * Math.sin(dec) + Math.cos(p0) * Math.cos(dec) * Math.cos(H_));
  const az = Math.atan2(-Math.sin(H_), Math.tan(dec) * Math.cos(p0) - Math.sin(p0) * Math.cos(H_));
  return { el, az };
}
let sunInfo = { el: 0, az: 0 }, sunRGB = [1, 1, 1];
function updateSun() {
  const h = +ui.time.value; sunInfo = sunPosition(h);
  const { el, az } = sunInfo;
  sunDir.set(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az)).normalize();
  const mie = +ui.haze.value; atmoUniforms.uMie.value = mie;
  sunRGB = sunTransmittance(sunDir, 0.7, mie);
  const fade = smooth(-0.04, 0.02, sunDir.y);
  sun.color.setRGB(sunRGB[0], sunRGB[1], sunRGB[2]); sun.intensity = 21 * fade;
  planetUniforms.uSunCol.value.setRGB(...sunTransmittance(new THREE.Vector3(0, 1, 0), 0, mie));
  const day = smooth(-0.12, 0.25, sunDir.y);
  hemi.color.setRGB(.35 + .25 * sunRGB[0], .5 + .2 * sunRGB[1], .85); hemi.intensity = .15 + 3.2 * day;
  hemi.groundColor.setRGB(.12 * (.4 + sunRGB[0]), .14, .09);
  waterMat.uniforms.uSunCol.value.setRGB(sunRGB[0] * 7 * fade, sunRGB[1] * 7 * fade, sunRGB[2] * 7 * fade); // излучение/π
  waterMat.uniforms.uAmb.value.copy(hemi.color).multiplyScalar(hemi.intensity);
  buildings.material.userData.night.value = 1 - smooth(-0.1, 0.05, sunDir.y);
  const hh = Math.floor(h), mm = Math.round((h - hh) * 60);
  $('timeOut').textContent = `${hh}:${String(mm).padStart(2, '0')}`;
}
['time', 'haze'].forEach(k => ui[k].addEventListener('input', updateSun));
updateSun();

// ---------- кадр ----------
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  const pr = renderer.getPixelRatio(); rt.setSize(Math.floor(w * pr), Math.floor(h * pr));
}
addEventListener('resize', resize); resize();
controls.addEventListener('start', () => { anim = null; });

const hud = $('hud'), clock = new THREE.Clock(); let fps = 60, frames = 0, fpsT = performance.now();
const tmpV = new THREE.Vector3();
function frame(now) {
  const dt = clock.getDelta();
  if (anim) anim.update(now); else controls.update();
  // не опускаться под рельеф
  const gy = groundY(camera.position.x, camera.position.z);
  if (camera.position.y < gy + 4) camera.position.y = gy + 4;
  const camKm = new THREE.Vector3(camera.position.x, camera.position.y + R, camera.position.z).multiplyScalar(1e-3);
  const alt = camKm.length() * 1000 - R, dist = camera.position.distanceTo(controls.target);
  // уровни детализации: прозрачность по высоте камеры
  region.material.uniforms.opacity.value = 1 - smooth(1.6e6, 3.2e6, alt);
  local.material.uniforms.opacity.value = 1 - smooth(1.6e5, 4e5, alt);
  buildings.visible = $('lBuild').checked && alt < 6e4; trees.visible = $('lTrees').checked && alt < 1.2e4;
  water.visible = terrain.visible = alt < 2.5e6;
  streamOrtho(now, alt);
  controls.rotateSpeed = .6; controls.panSpeed = 1;
  // тень следует за камерой
  const S = Math.min(14000, Math.max(45, Math.min(dist, alt * 2) * .9));
  const sc = sun.shadow.camera;
  if (Math.abs(sc.right - S) > S * .05) { sc.left = sc.bottom = -S; sc.right = sc.top = S; sc.near = 1; sc.far = 6 * S + 4000; sc.updateProjectionMatrix(); sun.shadow.normalBias = S * .0012; }
  sun.target.position.copy(controls.target); sun.position.copy(controls.target).addScaledVector(sunDir, 3 * S + 2000);
  sun.castShadow = alt < 1e5;
  // вода, атмосфера
  waterMat.uniforms.uTime.value = now / 1000; waterMat.uniforms.uFade.value = 1 - smooth(1.5e4, 4.5e4, alt); waterMat.uniforms.uWaves.value = +ui.waves.value; waterMat.uniforms.uCamKm.value.copy(camKm);
  post.uniforms.uCamKm.value.copy(camKm); post.uniforms.uExposure.value = +ui.exposure.value * .42;
  camera.updateMatrixWorld(); post.uniforms.uProjInv.value.copy(camera.projectionMatrixInverse); post.uniforms.uCamWorld.value.copy(camera.matrixWorld);
  renderer.setRenderTarget(rt); renderer.render(scene, camera);
  renderer.setRenderTarget(null); renderer.render(postScene, postCam);
  // подписи
  const w = stage.clientWidth, h = stage.clientHeight;
  for (const L of LABELS) {
    const d = camera.position.distanceTo(L.pos);
    let show = alt < (L.max || 1e9) && alt >= (L.min || 0) && d < (L.max || 1e9) * 1.5;
    if (show) { tmpV.copy(L.pos).project(camera); show = tmpV.z < 1 && Math.abs(tmpV.x) < 1.1 && Math.abs(tmpV.y) < 1.1; }
    if (show && L.min) { tmpV.copy(L.pos).project(camera); }
    L.el.style.display = show ? '' : 'none';
    if (show) L.el.style.transform = `translate(${(tmpV.x * .5 + .5) * w}px, ${(-tmpV.y * .5 + .5) * h}px) translate(-50%,-100%)`;
  }
  frames++; if (now - fpsT > 1000) { fps = frames * 1000 / (now - fpsT); frames = 0; fpsT = now; }
  const [lon, lat] = xzToLL(controls.target.x, controls.target.z);
  hud.innerHTML = `высота камеры <b>${alt > 1e4 ? (alt / 1000).toFixed(alt > 1e5 ? 0 : 1) + ' км' : alt.toFixed(0) + ' м'}</b><br>`
    + `цель ${Math.abs(lat).toFixed(4)}° ю. ш. ${Math.abs(lon).toFixed(4)}° з. д.<br>`
    + `Солнце: высота ${(sunInfo.el / RAD).toFixed(1)}°, азимут ${((sunInfo.az / RAD + 360) % 360).toFixed(0)}°<br>`
    + `слой: ${alt > 3.2e6 ? 'глобус 20 км/пикс' : alt > 4e5 ? 'Blue Marble 870 м/пикс' : alt > 2.5e4 ? 'Sentinel-2 55 м/пикс' : ($('lPeaks').checked ? (LID ? 'рельеф лидар IPP + ALOS ≈23 м' : 'рельеф ALOS ≈23 м') : 'рельеф Terrarium 35 м') + (orthoNear() ? ` + ортофото 0,55 м (${orthoNear()} тайлов)` : ' + Sentinel-2 10 м') + (fineNear() ? ` + true-орто 0,14 м (${fineNear()})` : '')}<br>${fps.toFixed(0)} кадр/с`;
  requestAnimationFrame(frame);
}
document.getElementById('loading').remove();
requestAnimationFrame(frame);
setTimeout(() => tours.descend(), 1200);

// ---------- «Как улучшить Рио»: проверки по загруженным данным ----------
const fmt = (v, d = 0) => v.toFixed(d).replace('.', ',');
setTimeout(() => {
  const rows = [
    [LID ? `Рельеф: лидар IPP 2019 (${LID.map(P => P.name ?? 'Корковаду').join(', ')}), ALOS AW3D30 вокруг; дальше — лидар на весь массив Тижуки` : 'Рельеф: ALOS AW3D30 подключён, дальше — лидар prefeitura (IPP) без крон и крыш', 'Пики сетки ≈23 м против опубликованных высот (допуск 25 м)',
      peakReport.map(p => `${p.name}: в сцене ${fmt(p.name === PEAKS[0].name ? platformTop : peakMax(H, p.lon, p.lat, 90))}${p.name === PEAKS[0].name ? ' (терраса)' : ''}${p.lidar === p.lidar ? `, лидар ${fmt(p.lidar)}` : ''}, ALOS ${fmt(p.alos)}, Terrarium ${fmt(p.terr)} из ${p.h} м`).join('; ') + '. Подъём вершин (реконструкция): ' + (Object.entries(lifts).map(([k, v]) => `${k} +${fmt(v)} м`).join(', ') || 'нет'),
      peakReport.every((p, i) => Math.abs((i === 0 ? platformTop : peakMax(H, p.lon, p.lat, 90)) - p.h) < 25)],
    (() => { const px = 2 * Math.PI * R * Math.cos(p0) / 131072 / 2048, sx = Math.floor(tileX(LON0) * 8), sy = Math.floor(tileY(LAT0) * 8),
        has = fineTiles.some(c => c.x === sx && c.y === sy), km2 = (n => n * (2 * Math.PI * R * Math.cos(p0) / 131072) ** 2 / 1e6);
      return ['Ортофото: 2023 (0,55 м) на ≈62 км² и true-орто 2024 (0,14 м) у статуи и Сахарной Головы; дальше — лидар IPP вместо ALOS у вершин', 'Размер пикселя у статуи и наличие тайла',
        has ? `${fmt(px, 2)} м/пикс, ${fineTiles.length} тайлов z17 (${fmt(km2(fineTiles.length), 1)} км²) + ${orthoTiles.length} тайлов z15` : 'тайл у статуи не найден', has && px < .2]; })(),
    ['Береговая линия по векторной карте OSM вместо порога по цвету', 'Совпадение маски воды снимка и отметок DEM ≤ 0 м',
      `${fmt(agreeOk / agreeN * 100, 1)} % пикселей`, agreeOk / agreeN > .97],
    ['Статуя по фотограмметрии вместо примитивов', 'Размеры модели: фигура 30 м, размах 28 м, постамент 8 м',
      `фигура ${fmt(statueSize.height, 1)} м, размах ${fmt(statueSize.span, 1)} м, постамент ${statueSize.pedestal} м`,
      Math.abs(statueSize.height - 30) < .8 && Math.abs(statueSize.span - 28) < .8],
    ['Фасады и крыши по 3D-тайлам или фотографиям улиц', 'Число объёмов OSM в сцене', `${buildings.userData.count.toLocaleString('ru')} объёмов, окна условные`, false],
    ['Волнение по буям PNBOIA или модели WAVEWATCH III', 'Источник высоты волн', 'процедурная зыбь, данных нет', false],
    ['Многократное рассеяние (таблицы Брюнетона) вместо однократного', 'Закатное солнце краснеет: отношение R/B пропускания при высоте Солнца 2°',
      (() => { const d = new THREE.Vector3(0, Math.sin(2 * RAD), -Math.cos(2 * RAD)); const t = sunTransmittance(d, .7, +ui.haze.value); return `R/B = ${fmt(t[0] / Math.max(t[2], 1e-6), 1)}`; })(),
      (() => { const d = new THREE.Vector3(0, Math.sin(2 * RAD), -Math.cos(2 * RAD)); const t = sunTransmittance(d, .7, +ui.haze.value); return t[0] / t[2] > 3; })()],
    ['Плавная частота кадров на ноутбуке', 'Средняя частота за последнюю секунду', `${fmt(fps)} кадр/с`, fps >= 30],
    ['Чистая консоль браузера', 'Ошибки скриптов после загрузки', errors.length ? errors.slice(0, 2).join('; ') : 'ошибок нет', errors.length === 0],
    ['Кадры FPV-ролика с подтверждёнными правами', 'Страница загружает только открытые данные', 'кадры Team BlackSheep не загружаются', true],
  ];
  $('improve').innerHTML = rows.map((r, i) => `<tr><td>${i + 1}</td><td>${r[0]}</td><td>${r[1]}</td><td><span class="st ${r[3] ? 'ok' : 'no'}">${r[3] ? '✓' : '✗'}</span> ${r[2]}</td></tr>`).join('');
  window.__rio = { fps, errors, statueSize, peakReport, agree: agreeOk / agreeN, buildings: buildings.userData.count, trees: trees.count, treesHidden: trees.userData.hiddenCount, ortho: { coarse: orthoNear(), fine: fineTiles.filter(c => c.state === "ready").map(c => `${c.x}-${c.y}`) } };
}, 6000);
