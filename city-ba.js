// Буэнос-Айрес: зум с орбиты до Обелиска, облёт и пролёт к пентхаусу Torres El Faro.
// Данные: city-data/ba/ (собраны prep.py из crates/harness_ide/assets/globe). Всё процедурное помечено в UI как реконструкция.
import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const R = 6371000, D = Math.PI / 180, N14 = 2 ** 14;
const O = {lat: -34.60374, lon: -58.38156}; // places.rs OBELISCO, начало локальной системы: x восток, y вверх, z юг
const stage = document.getElementById('stage'), canvas = document.getElementById('view');
const say = t => { const s = document.getElementById('status'); if (s) s.textContent = t; };
const embed = location.hash === '#embed';
if (embed) document.documentElement.classList.add('embed');

// ---------- геодезия: сфера R, ENU в точке O ----------
const s0 = Math.sin(O.lat * D), c0 = Math.cos(O.lat * D), sl = Math.sin(O.lon * D), cl = Math.cos(O.lon * D);
const ecef = (lat, lon, h) => { const r = R + h, a = lat * D, b = lon * D; return [r * Math.cos(a) * Math.cos(b), r * Math.cos(a) * Math.sin(b), r * Math.sin(a)]; };
const P0 = ecef(O.lat, O.lon, 0);
function geo(lat, lon, h = 0, v = new THREE.Vector3()) {
  const p = ecef(lat, lon, h), dx = p[0] - P0[0], dy = p[1] - P0[1], dz = p[2] - P0[2];
  const e = -sl * dx + cl * dy, n = -s0 * cl * dx - s0 * sl * dy + c0 * dz, u = c0 * cl * dx + c0 * sl * dy + s0 * dz;
  return v.set(e, u, -n);
}
const CENTER = new THREE.Vector3(0, -R, 0);
const tLon = X => X / N14 * 360 - 180;
const tLat = Y => Math.atan(Math.sinh(Math.PI * (1 - 2 * Y / N14))) / D;
const lonT = lon => (lon + 180) / 360 * N14;
const latT = lat => (1 - Math.asinh(Math.tan(lat * D)) / Math.PI) / 2 * N14;

async function unz(b64) {
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

// ---------- рендерер ----------
const renderer = new THREE.WebGLRenderer({canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio, embed ? 1.25 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.62;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 2e8);

// ---------- общие uniforms и атмосфера (однократное рассеяние Рэлея и Ми) ----------
const U = {
  uSun: {value: new THREE.Vector3(0, 1, 0)}, uSunI: {value: 22}, uHaze: {value: 1.0},
  uTime: {value: 0}, uNight: {value: 0}, uData: {value: 0}, uDawn: {value: 0}, uSunC: {value: new THREE.Color(1, .8, .6)},
};
const ATMO = `
uniform vec3 uSun, uSunC; uniform float uSunI, uHaze, uTime, uNight, uData, uDawn;
const float Rg = 6371., Ra = 6471.;
const vec3 bR = vec3(5.8e-3, 13.5e-3, 33.1e-3);
const float bM = 21e-3;
vec2 rsph(vec3 ro, vec3 rd, float r) { float b = dot(ro, rd), c = dot(ro, ro) - r * r, d = b * b - c; if (d < 0.) return vec2(1e9, -1e9); d = sqrt(d); return vec2(-b - d, -b + d); }
void atmo(vec3 ro, vec3 rd, float tmax, int N, int M, out vec3 L, out vec3 T) {
  L = vec3(0.); T = vec3(1.);
  vec2 a = rsph(ro, rd, Ra); float t0 = max(a.x, 0.), t1 = min(a.y, tmax);
  if (t1 <= t0) return;
  vec2 g = rsph(ro, rd, Rg - 0.08); if (g.x > 0.) t1 = min(t1, g.x);
  float ds = (t1 - t0) / float(N), oR = 0., oM = 0.; vec3 sR = vec3(0.), sM = vec3(0.);
  for (int i = 0; i < 24; i++) { if (i >= N) break;
    vec3 p = ro + rd * (t0 + ds * (float(i) + .5)); float h = max(length(p) - Rg, 0.);
    float dr = exp(-h / 8.) * ds, dm = exp(-h / 1.2) * ds * uHaze; oR += dr; oM += dm;
    vec2 ls = rsph(p, uSun, Ra); float dl = ls.y / float(M), lR = 0., lM = 0.;
    for (int j = 0; j < 12; j++) { if (j >= M) break; vec3 q = p + uSun * dl * (float(j) + .5); float hq = max(length(q) - Rg, 0.); lR += exp(-hq / 8.) * dl; lM += exp(-hq / 1.2) * dl * uHaze; }
    float sh = smoothstep(-0.02, 0.02, dot(normalize(p), uSun) + 0.12 * (1. - clamp(h / 30., 0., 1.)) * 0.);
    vec3 att = exp(-(bR * (oR + lR) + bM * 1.1 * (oM + lM)));
    float lit = rsph(p, uSun, Rg).x > 0. ? 0. : 1.;
    sR += dr * att * lit; sM += dm * att * lit;
  }
  float mu = dot(rd, uSun), g2 = 0.76 * 0.76;
  float pR = 3. / (16. * 3.14159) * (1. + mu * mu);
  float pM = 3. / (8. * 3.14159) * ((1. - g2) * (1. + mu * mu)) / ((2. + g2) * pow(1. + g2 - 2. * 0.76 * mu, 1.5));
  L = sR * bR * pR + sM * bM * pM; T = exp(-(bR * oR + bM * 1.1 * oM));
}
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + 1.), f.x), f.y); }
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
`;
const AERIAL = `
  { vec3 ro = (cameraPosition + vec3(0., 6371000., 0.)) * 1e-3; vec3 dv = vW - cameraPosition; float dl = length(dv);
    vec3 Li, Ti; atmo(ro, dv / max(dl, 1e-3), dl * 1e-3, 12, 6, Li, Ti);
    float far = smoothstep(8., 90., dl * 1e-3) * .75; Li = mix(Li, vec3(dot(Li, vec3(.3, .45, .25))) * vec3(.92, .97, 1.08), far);
    gl_FragColor.rgb = gl_FragColor.rgb * Ti + Li * uSunI; }`;

// Добавляет к стандартному материалу атмосферу и свои фрагменты шейдера.
function air(mat, key, {head = '', vert = '', fhead = '', albedo = '', rough = '', metal = '', normal = '', uniforms = {}} = {}) {
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, U, uniforms);
    s.vertexShader = 'varying vec3 vW;\n' + head + '\n' + s.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\n{ vec4 wp = vec4(transformed, 1.);\n#ifdef USE_INSTANCING\nwp = instanceMatrix * wp;\n#endif\nvW = (modelMatrix * wp).xyz; }\n' + vert);
    let f = 'varying vec3 vW;\n' + ATMO + fhead + '\n' + s.fragmentShader;
    if (albedo) f = f.replace('#include <map_fragment>', '#include <map_fragment>\n' + albedo);
    if (rough) f = f.replace('#include <roughnessmap_fragment>', rough);
    if (metal) f = f.replace('#include <metalnessmap_fragment>', metal);
    if (normal) f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + normal);
    s.fragmentShader = f.replace('#include <fog_fragment>', AERIAL);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

// ---------- небо ----------
const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), new THREE.ShaderMaterial({
  uniforms: U, side: THREE.BackSide, depthWrite: false, depthTest: false,
  vertexShader: 'varying vec3 vD; void main(){ vD = (modelMatrix * vec4(position, 1.)).xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.); }',
  fragmentShader: ATMO + `varying vec3 vD;
  void main(){ vec3 rd = normalize(vD), ro = (cameraPosition + vec3(0., 6371000., 0.)) * 1e-3; vec3 L, T;
    atmo(ro, rd, 1e9, 16, 8, L, T);
    float hz = (1. - smoothstep(0., .14, abs(dot(rd, normalize(ro))))) * (1. - smoothstep(20., 80., length(ro) - Rg)) * .75;
    L = mix(L, vec3(dot(L, vec3(.3, .45, .25))) * vec3(.92, .97, 1.08), hz); vec3 c = L * uSunI;
    bool ground = rsph(ro, rd, Rg).x > 0.;
    float sd = dot(rd, uSun); if (!ground) c += T * smoothstep(.99994, .99998, sd) * uSunI * 60.;
    gl_FragColor = vec4(c, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`,
}));
sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
const starG = new THREE.BufferGeometry(), sp = [];
for (let i = 0; i < 4000; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(900); sp.push(v.x, v.y, v.z); }
starG.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
const stars = new THREE.Points(starG, new THREE.PointsMaterial({size: 1.4, sizeAttenuation: false, color: 0xffffff, depthTest: false, depthWrite: false}));
stars.renderOrder = -9; stars.frustumCulled = false; scene.add(stars);

// ---------- свет ----------
const sun = new THREE.DirectionalLight(0xffffff, 3);
sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0x9cc2ff, 0x5a5048, 0.9); scene.add(hemi);
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene(); const envSky = new THREE.Mesh(sky.geometry, sky.material); envSky.scale.setScalar(50); envScene.add(envSky);

// Время суток 18 декабря, UTC−3: положение Солнца по склонению и часовому углу.
function sunDir(hour) {
  const doy = 352, dec = -23.44 * Math.cos(2 * Math.PI / 365 * (doy + 10)) * D;
  const B = 2 * Math.PI * (doy - 81) / 364, eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const solar = hour + (O.lon + 45) / 15 + eot / 60, H = (solar - 12) * 15 * D, f = O.lat * D;
  const alt = Math.asin(Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(f) - Math.sin(f) * Math.cos(H));
  return {v: new THREE.Vector3(Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt)), alt: alt / D, az: (az / D + 360) % 360};
}
function sunTransmit(up, haze) { // прозрачность атмосферы к Солнцу с уровня земли
  if (up < -0.1) return [0, 0, 0];
  let oR = 0, oM = 0; const n = 48, Rk = 6371, top = 100;
  const b = Rk * up, len = -b + Math.sqrt(b * b + top * (2 * Rk + top)), ds = len / n;
  for (let i = 0; i < n; i++) { const t = (i + .5) * ds, h = Math.sqrt(Rk * Rk + t * t + 2 * Rk * t * up) - Rk; oR += Math.exp(-h / 8) * ds; oM += Math.exp(-h / 1.2) * ds * haze; }
  return [5.8e-3, 13.5e-3, 33.1e-3].map(b => Math.exp(-(b * oR + 21e-3 * 1.1 * oM)));
}
let envTimer = 0;
function setSun(hour) {
  const s = sunDir(hour); U.uSun.value.copy(s.v);
  const T = sunTransmit(s.v.y, U.uHaze.value), day = THREE.MathUtils.smoothstep(s.v.y, -0.06, 0.12);
  sun.color.setRGB(T[0], T[1], T[2]); sun.intensity = 3.4 * day;
  hemi.intensity = 0.15 + 0.75 * day; hemi.color.setRGB(0.45 + 0.35 * T[0], 0.6 + 0.2 * T[1], 0.95);
  U.uNight.value = 1 - THREE.MathUtils.smoothstep(s.v.y, -0.1, 0.07);
  U.uDawn.value = THREE.MathUtils.smoothstep(s.v.y, -0.07, 0.0) * (1 - THREE.MathUtils.smoothstep(s.v.y, 0.12, 0.3)) * (hour < 12 ? 1 : .45); // утренний туман и золото в окнах
  U.uSunC.value.setRGB(T[0], T[1], T[2]);
  clearTimeout(envTimer); envTimer = setTimeout(() => {
    const old = scene.environment; scene.environment = pmrem.fromScene(envScene, 0, 0.1, 1e5).texture; old?.dispose();
  }, 60);
  return s;
}

// ---------- загрузка ----------
const loader = new THREE.TextureLoader();
const tex = (f, srgb = true) => new Promise((ok, no) => loader.load('city-data/ba/' + f + '?v=25', t => {
  t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); ok(t);
}, undefined, () => no(new Error(f))));

say('Загрузка данных…');
const [meta, T] = await Promise.all([
  fetch('city-data/ba/ba.json?v=25').then(r => { if (!r.ok) throw new Error('ba.json'); return r.json(); }),
  Promise.all(['earth.jpg', 'region.jpg', 'local.jpg', 'plan.jpg'].map(f => tex(f)).concat(['water-region.png', 'water-local.png', 'water-plan.png'].map(f => tex(f, false))))
    .then(([earth, region, local, plan, wReg, wLoc, wPlan]) => ({earth, region, local, plan, wReg, wLoc, wPlan})),
]);
const [tx, ty, tw, th] = meta.tiles;
const [demB, bldB, rimB, roadB, treeB] = await Promise.all([meta.dem, meta.bld, meta.rim, meta.roads, meta.trees].map(unz));
const dem = new Int16Array(demB);
const cx = tx + tw / 2, cy = ty + th / 2, DN = meta.demN;
// Вода по маске плана: в DEM над доками и рекой — шум и крыши до 30 м. Отсчёты DEM, попавшие на воду плана, выравниваем:
// доки Пуэрто-Мадеро — на 1,5 м ниже медианы набережных, прочая вода — на 0.
const waterLevel = (() => {
  const img = T.wPlan.image, W = img.width, H = img.height, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d', {willReadFrequently: true}); g.drawImage(img, 0, 0); const px = g.getImageData(0, 0, W, H).data;
  const wat = (i, j) => i >= 0 && j >= 0 && i < W && j < H && px[(j * W + i) * 4] > 127;
  const im2 = T.wLoc.image, W2 = im2.width, H2 = im2.height, cv2 = document.createElement('canvas'); cv2.width = W2; cv2.height = H2; // вне плана — маска local (линейная по широте/долготе)
  const g2 = cv2.getContext('2d', {willReadFrequently: true}); g2.drawImage(im2, 0, 0); const px2 = g2.getImageData(0, 0, W2, H2).data;
  const watL = (lat, lon) => { const i = Math.round((lon - O.lon + .4) / .8 * W2), j = Math.round((.3 - (lat - O.lat)) / .6 * H2); return i >= 0 && j >= 0 && i < W2 && j < H2 && px2[(j * W2 + i) * 4] > 127; };
  const I0 = W * 800 / 1024, I1 = W * 950 / 1024, J0 = H * 540 / 1024, at = [], land = [];
  for (let b = 0; b < DN; b++) for (let a = 0; a < DN; a++) {
    const i = Math.round(((cx - 4 + a / 64) - tx) / tw * W), j = Math.round(((cy - 4 + b / 64) - ty) / th * H);
    if (i < 0 || j < 0 || i >= W || j >= H) { const X = cx - 4 + a / 64, Y = cy - 4 + b / 64, lat = tLat(Y), lon = tLon(X), ii = (X - tx) / tw * W;
      if (watL(lat, lon)) at.push([b * DN + a, ii > I0 && ii < I1 && j >= H && lat > -34.635]); continue; }
    const dock = i > I0 && i < I1 && j > J0;
    if (wat(i, j)) at.push([b * DN + a, dock]);
    else if (dock && [[-12, 0], [12, 0], [0, -12], [0, 12]].some(([di, dj]) => wat(i + di, j + dj))) land.push(dem[b * DN + a]); }
  land.sort((x, y) => x - y); const quay = land.length ? land[land.length >> 1] * meta.demUnit : 4, lw = Math.max(quay - 1.5, .5);
  for (const [k, dock] of at) dem[k] = Math.round((dock ? lw : 0) / meta.demUnit);
  // насыпной Пуэрто-Мадеро плоский (4–8 м), а в Terrarium к югу от дока 1 — горб до 22 м (крыши): срезаем сушу восточнее Уэрго до уровня набережных + 1 м.
  // С рельефом по изолиниям GCBA (meta.demSrc) горба нет, срез не нужен и только подрезал бы подножие барранки.
  let clamped = 0; const cap = Math.round((quay + 1) / meta.demUnit);
  if (!meta.demSrc) for (let b = 0; b < DN; b++) for (let a = 0; a < DN; a++) { const lat = tLat(cy - 4 + b / 64), lon = tLon(cx - 4 + a / 64), k = b * DN + a;
    if (lon > -58.3685 && lon < -58.352 && lat > -34.632 && lat < -34.590 && dem[k] > cap) { dem[k] = cap; clamped++; } }
  return {dock: lw, quay, n: at.length, clamped};
})();
// Высота рельефа по координатам z14, метры, шаг 0,25 м. В пределах города — изолинии GCBA через 1 м (интерполяция наша, contours.py), дальше — Terrarium.
function heightT(X, Y) {
  const fx = (X - cx + 4) * 64, fy = (Y - cy + 4) * 64;
  if (fx < 0 || fy < 0 || fx > DN - 1.001 || fy > DN - 1.001) return 0;
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, g = (a, b) => dem[b * DN + a] * meta.demUnit;
  // те же треугольники, что у сетки рельефа (диагональ b–c), чтобы улицы и здания лежали ровно на ней
  return u + v <= 1 ? g(i, j) + u * (g(i + 1, j) - g(i, j)) + v * (g(i, j + 1) - g(i, j)) : g(i + 1, j + 1) + (1 - u) * (g(i, j + 1) - g(i + 1, j + 1)) + (1 - v) * (g(i + 1, j) - g(i + 1, j + 1));
}
const heightLL = (lat, lon) => heightT(lonT(lon), latT(lat));
// Точка в единицах 1/4096 тайла от северо-западного угла .bin -> мир
const unitWorld = (ux, uy, h, v) => { const X = tx + ux / 4096, Y = ty + uy / 4096; return geo(tLat(Y), tLon(X), h, v); };
const unitGround = (ux, uy) => heightT(tx + ux / 4096, ty + uy / 4096);
const worldLL = v => { const p = v.clone().sub(CENTER).normalize(); // мир -> широта/долгота
  const X = [-sl, -s0 * cl, c0 * cl], Y = [cl, -s0 * sl, c0 * sl], Z = [0, c0, s0]; // столбцы ENU в ECEF
  const e = p.x, u = p.y, n = -p.z, ex = X[0] * e + X[1] * n + X[2] * u, ey = Y[0] * e + Y[1] * n + Y[2] * u, ez = Z[0] * e + Z[1] * n + Z[2] * u;
  return {lat: Math.asin(ez) / D, lon: Math.atan2(ey, ex) / D};
};

// ---------- земля: глобус, регион, окрестности, рельеф города ----------
function grid(nx, ny, f) { // f(i/nx, j/ny) -> {p, ll:[dlon,dlat], tm:[X-tx,Y-ty], uv}
  const pos = [], ll = [], tm = [], uv = [], idx = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const r = f(i / nx, j / ny); pos.push(r.p.x, r.p.y, r.p.z); ll.push(...r.ll); tm.push(...r.tm); uv.push(i / nx, j / ny); }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('ll', new THREE.Float32BufferAttribute(ll, 2)); g.setAttribute('tm', new THREE.Float32BufferAttribute(tm, 2));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const vv = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0);
const llAt = (lat, lon, h) => ({p: geo(lat, lon, h, new THREE.Vector3()), ll: [lon - O.lon, lat - O.lat], tm: [lonT(lon) - tx, latT(lat) - ty]});

const globe = new THREE.Mesh(grid(512, 256, (u, v) => { const lat = 90 - 180 * v, lon = -180 + 360 * u; return llAt(lat, lon, -1500); }),
  air(new THREE.MeshStandardMaterial({map: T.earth, roughness: 0.9}), 'globe'));
globe.renderOrder = 0; scene.add(globe);

const GROUND_F = `
uniform sampler2D tPlan, tLocal, tRegion, tWPlan, tWLocal, tWRegion; uniform vec2 uTiles;
varying vec2 vLL, vTM;
float gWater;
vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
vec3 planMat(vec3 c, vec2 w) {
  float lum = dot(c, vec3(.333));
  float n = fbm(w * .35), n2 = vnoise(w * 3.1);
  if (c.g - max(c.r, c.b) > .03) return mix(vec3(.045, .085, .02), vec3(.10, .15, .05), n) * (.8 + .4 * n2); // газон, парк
  vec2 tl = fract(w / .6); float joint = step(.94, max(tl.x, tl.y));
  return vec3(.2, .192, .18) * (.82 + .3 * n) * (1. - .2 * joint); // тротуар, площадь
}`;
const GROUND_A = `
{
  vec2 ul = vec2((vLL.x + .4) / .8, (.3 - vLL.y) / .6), ur = vec2((vLL.x + 4.) / 8., (3. - vLL.y) / 6.);
  vec3 cr = texture2D(tRegion, ur).rgb * 1.1; float wr = texture2D(tWRegion, ur).r;
  vec3 cl = texture2D(tLocal, ul).rgb; float wl = texture2D(tWLocal, ul).r;
  float hasL = step(.004, dot(cl, vec3(1.))) * step(0., ul.x) * step(ul.x, 1.) * step(0., ul.y) * step(ul.y, 1.);
  vec3 sat = mix(cr, cl * 1.15, hasL); gWater = mix(wr, wl, hasL);
  float a = 1., dock = 0.;
  #if KIND == 2
    sat = cr; gWater = wr; vec2 e = min(ur, 1. - ur); a = smoothstep(0., .12, min(e.x, e.y));
  #elif KIND == 1
    vec2 e = min(ul, 1. - ul); a = smoothstep(0., .1, min(e.x, e.y)) * hasL; if (a < .01) discard;
  #endif
  sat *= .85 + .3 * fbm(vW.xz * .004);
  vec3 col = sat;
  #if KIND == 0
    vec2 up = vTM / uTiles; vec2 eu = min(up, 1. - up); float inP = step(0., min(eu.x, eu.y));
    if (inP > 0.) {
      vec3 pc = pow(texture2D(tPlan, up).rgb, vec3(1. / 2.2)); float wp = texture2D(tWPlan, up).r;
      float k = smoothstep(0., .06, min(eu.x, eu.y)) * (1. - uData * .0);
      col = mix(sat, planMat(pc, vW.xz), k); gWater = mix(gWater, wp, k); dock = step(.5, k * wp);
    }
  #endif
  if (gWater > .5) {
    col = mix(lin(vec3(.61, .5, .33)) * .55, vec3(.025, .04, .035), dock);
    totalEmissiveRadiance += uNight * mix(.25, 1., dock) * vec3(.016, .02, .03) * (.3 + 1.6 * pow(fbm(vW.xz * .09 + uTime * vec2(.05, .03)), 2.)); // ночью вода отражает зарево города
  }
  diffuseColor = vec4(col, a);
}`;
function groundMat(kind) {
  const m = new THREE.MeshStandardMaterial({roughness: 0.95, transparent: kind > 0, depthWrite: true});
  m.defines = {KIND: kind};
  return air(m, 'ground' + kind, {
    head: 'attribute vec2 ll; attribute vec2 tm; varying vec2 vLL, vTM;\n', vert: 'vLL = ll; vTM = tm;\n',
    fhead: GROUND_F, albedo: GROUND_A,
    uniforms: {tPlan: {value: T.plan}, tLocal: {value: T.local}, tRegion: {value: T.region}, tWPlan: {value: T.wPlan}, tWLocal: {value: T.wLoc}, tWRegion: {value: T.wReg}, uTiles: {value: new THREE.Vector2(tw, th)}},
    rough: 'float roughnessFactor = mix(roughness, mix(.05, .28, smoothstep(300., 4000., length(vW - cameraPosition))), step(.5, gWater));',
    normal: `if (gWater > .5) { vec3 up = normalize(vW + vec3(0., 6371000., 0.)); vec2 q = vW.xz;
      float t = uTime; float e = .6, h0 = fbm(q * .05 + t * vec2(.04, .03)) + .4 * fbm(q * .31 - t * vec2(.1, .07));
      float hx = fbm((q + vec2(e, 0.)) * .05 + t * vec2(.04, .03)) + .4 * fbm((q + vec2(e, 0.)) * .31 - t * vec2(.1, .07));
      float hz = fbm((q + vec2(0., e)) * .05 + t * vec2(.04, .03)) + .4 * fbm((q + vec2(0., e)) * .31 - t * vec2(.1, .07));
      float fade = 1. - smoothstep(250., 2500., length(vW - cameraPosition));
      vec3 wn = normalize(up + vec3(h0 - hx, 0., h0 - hz) * 1.6 * fade); normal = normalize((viewMatrix * vec4(wn, 0.)).xyz); }`,
  });
}
const region = new THREE.Mesh(grid(160, 120, (u, v) => llAt(O.lat + 3 - 6 * v, O.lon - 4 + 8 * u, -60)), groundMat(2));
region.renderOrder = 1; scene.add(region);
const local = new THREE.Mesh(grid(192, 144, (u, v) => llAt(O.lat + .3 - .6 * v, O.lon - .4 + .8 * u, -4)), groundMat(1));
local.renderOrder = 2; scene.add(local);
const terrain = new THREE.Mesh(grid(DN - 1, DN - 1, (u, v) => {
  const X = cx - 4 + 8 * u * (DN - 1) / DN, Y = cy - 4 + 8 * v * (DN - 1) / DN, lat = tLat(Y), lon = tLon(X);
  const edge = Math.min(u, 1 - u, v, 1 - v), fade = THREE.MathUtils.smoothstep(edge, 0, 0.08);
  return {p: geo(lat, lon, heightT(X, Y) * fade - 0.2, new THREE.Vector3()), ll: [lon - O.lon, lat - O.lat], tm: [X - tx, Y - ty]};
}), groundMat(0));
terrain.receiveShadow = true; scene.add(terrain);

// ---------- строитель сеток ----------
class Builder {
  constructor() { this.p = []; this.n = []; this.f = []; this.t = []; }
  tri(a, b, c, n, fa, fb, fc, top) {
    const e1 = vv.copy(b).sub(a), e2 = new THREE.Vector3().copy(c).sub(a), cr = e1.cross(e2);
    if (cr.dot(n) < 0) { [b, c] = [c, b]; [fb, fc] = [fc, fb]; }
    for (const [p, f] of [[a, fa], [b, fb], [c, fc]]) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.f.push(...f); this.t.push(top); }
  }
  quad(a, b, c, d, n, fa, fb, fc, fd, top) { this.tri(a, b, c, n, fa, fb, fc, top); this.tri(a, c, d, n, fa, fc, fd, top); }
  // Стена от a до b (мировые точки на уровне base), высоты bottom..topH относительно base
  wall(a, b, y0, y1, along0, seed, style, top, out) {
    const d = new THREE.Vector3().subVectors(b, a); d.y = 0; const len = d.length(); if (len < 0.05) return 0;
    const n = out || new THREE.Vector3(d.z, 0, -d.x).normalize();
    const A0 = a.clone(), B0 = b.clone(); A0.y += y0; B0.y += y0; const A1 = a.clone(), B1 = b.clone(); A1.y += y1; B1.y += y1;
    this.quad(A0, B0, B1, A1, n, [along0, y0, seed, style], [along0 + len, y0, seed, style], [along0 + len, y1, seed, style], [along0, y1, seed, style], top);
    return len;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aF', new THREE.Float32BufferAttribute(this.f, 4)); g.setAttribute('aTop', new THREE.Float32BufferAttribute(this.t, 1));
    return g;
  }
}
const UP = new THREE.Vector3(0, 1, 0);

// ---------- материал зданий: окна, карнизы, крыши «Cubiertas», стекло, дерево, камень Обелиска ----------
const BUILD_F = `
varying vec4 vF; varying float vTop;
vec3 pick4(float s, vec3 a, vec3 b, vec3 c, vec3 d) { return s < .25 ? a : s < .5 ? b : s < .75 ? c : d; }`;
const BUILD_A = `
vec3 alb = vec3(.5); float gR = .85, gM = 0.; vec3 emis = vec3(0.);
{
  float a = vF.x, h = vF.y, sd = vF.z, top = vTop; int st = int(vF.w + .5);
  float n = fbm(vec2(a * .35, h * .35) + sd * 91.);
  if (st == 0) { // крыши
    float s2 = fract(sd * 7.13);
    alb = pick4(fract(sd * 3.7), vec3(.045, .043, .04), vec3(.21, .2, .18), vec3(.30, .11, .06), vec3(.42, .41, .38));
    if (s2 > .93) alb = vec3(.07, .12, .04);
    float g = fbm(vW.xz * 1.3 + sd * 40.); alb *= .75 + .5 * g;
    if (alb.r > alb.g * 2.) alb *= .8 + .25 * step(.5, fract(vW.x * 3.3 + vW.z * .4)); // черепица
    gR = .9;
  } else if (st == 11) { // кирпичные доки Пуэрто-Мадеро: кладка, высокие окна с арками и белым обрамлением, витрины ресторанов
    float fh = 4.1, cw = 3.4, gf = 4.6, fy = (h - gf) / fh, fl = floor(fy); vec2 c = vec2(fract(a / cw), fract(fy));
    float course = floor(h / .075), bx2 = fract(a / .24 + .5 * mod(course, 2.)), mortar = max(step(fract(h / .075), .14), step(bx2, .06));
    vec3 brick = mix(vec3(.34, .13, .075), vec3(.42, .18, .1), hash12(vec2(floor(a / .24), course) + sd)) * (.85 + .3 * n);
    vec3 wall = mix(brick, vec3(.55, .52, .47), mortar * .8);
    float upper = step(gf, h) * step(h, top - 1.4), dx = (c.x - .5) / .2, arch = c.y > .74 ? step(dx * dx + pow((c.y - .74) / .12, 2.), 1.) : 1.;
    float win = upper * step(abs(dx), 1.) * step(.18, c.y) * step(c.y, .86) * arch;
    float trim = upper * step(abs(dx), 1.25) * step(.14, c.y) * step(c.y, .9) * (1. - win) * (c.y > .74 ? step(dx * dx * .64 + pow((c.y - .74) / .16, 2.), 1.) : 1.);
    float shop = step(.4, h) * step(h, gf - .6) * step(.08, fract(a / 5.2)) * step(fract(a / 5.2), .92) * step(.07, fract(a / 1.3)) * step(abs(h - 2.6), 1.9) * (1. - step(abs(h - 3.1), .05));
    float awn = step(gf - .6, h) * step(h, gf - .1) * step(.05, fract(a / 5.2)) * step(fract(a / 5.2), .95);
    float r = hash12(vec2(floor(a / cw), fl) + sd * 17.), w = max(win, shop);
    vec3 glass = mix(vec3(.02, .025, .03), vec3(.1, .09, .08), r * r);
    alb = mix(mix(wall, vec3(.78, .76, .7), trim), glass, w); alb = mix(alb, pick4(fract(sd * 9.1), vec3(.12, .2, .12), vec3(.35, .08, .06), vec3(.1, .1, .12), vec3(.5, .42, .25)), awn);
    alb *= 1. - .35 * step(top - 1.4, h) * step(h, top - 1.1);
    float fw = max(fwidth(a) / cw, fwidth(h) / fh), far = smoothstep(.18, .6, fw); alb = mix(alb, mix(brick, glass, .25), far); w = mix(w, .25, far);
    gR = mix(.9, .1, w); emis = (shop * uNight * vec3(1., .66, .36) * .8 + win * step(.5, r) * uNight * vec3(1., .72, .42) * 1.4) * (1. - far * .5);
    emis += uNight * vec3(1., .6, .3) * brick * 1.5 * exp(-h / 6.5) * (1. - w); // прожекторы снизу по кирпичу
    emis += uNight * vec3(1., .75, .45) * .45 * trim * exp(-max(h - gf, 0.) / 9.);
    if (uData > .5) { alb = vec3(.55, .53, .5) * (.9 + .1 * n); gR = .9; emis = vec3(0.); }
  } else if (st == 1 || st == 2) {
    bool glassy = st == 2;
    float gf = 4.2, fh = glassy ? 3.4 : 3.15, cw = glassy ? 1.5 : 2.7;
    vec3 wall = glassy ? pick4(fract(sd * 5.1), vec3(.55, .55, .53), vec3(.08, .09, .1), vec3(.32, .33, .33), vec3(.5, .47, .42))
                       : pick4(fract(sd * 5.1), vec3(.56, .48, .36), vec3(.66, .62, .55), vec3(.45, .43, .41), vec3(.62, .58, .5));
    if (!glassy && fract(sd * 13.7) > .9) wall = vec3(.36, .14, .08);
    wall *= .85 + .3 * n;
    float fy = (h - gf) / fh, fl = floor(fy); vec2 c = vec2(fract(a / cw), fract(fy));
    float r = hash12(vec2(floor(a / cw), fl) + sd * 31.), r2 = hash12(vec2(fl, floor(a / cw)) + sd * 7.);
    float upper = step(gf, h) * step(h, top - 1.);
    float win, frame;
    if (glassy) { win = upper * step(.06, c.x) * step(.22, c.y); frame = upper * (1. - win); }
    else { win = upper * step(.22, c.x) * step(c.x, .78) * step(.26, c.y) * step(c.y, .86);
           frame = upper * step(.17, c.x) * step(c.x, .83) * step(.2, c.y) * step(c.y, .9) * (1. - win); }
    float shop = step(.4, h) * step(h, gf - .7) * step(.07, fract(a / 4.6)) * step(fract(a / 4.6), .93);
    float w = max(win, shop);
    vec3 glass = glassy ? mix(vec3(.03, .045, .06), vec3(.07, .08, .09), r) : mix(vec3(.018, .02, .024), vec3(.09, .085, .075), r * r);
    alb = mix(wall * (1. - .35 * frame), glass, w);
    float fw = max(fwidth(a) / cw, fwidth(h) / fh), far = smoothstep(.18, .6, fw); // окна мельче пикселя -> средний цвет
    vec3 avg = glassy ? mix(wall, glass, .7) : mix(wall, glass, .28) * .92;
    alb = mix(alb, avg, far); w = mix(w, glassy ? .7 : .28, far);
    float cornice = upper * (1. - step(.06, c.y)) * (glassy ? 0. : 1.); alb *= 1. - .3 * cornice;
    alb *= mix(.55, 1., smoothstep(0., 2.5, h)) * mix(1., .9, smoothstep(top - 2., top, h));
    gR = mix(.88, glassy ? .04 : .12, w); gM = glassy ? .55 * w : 0.;
    emis = w * step(.62, r2) * uNight * vec3(1., .72, .42) * 1.6;
    if (uData > .5) { alb = mix(vec3(.55, .53, .5), vec3(.4), float(glassy)) * (.9 + .1 * n); gR = .9; gM = 0.; emis = vec3(0.); }
  } else if (st == 10) { // белый жилой фасад El Faro: ленточные окна, балконы со стеклом
    float fh = 2.95, cw = 1.35, fy = h / fh, fl = floor(fy); vec2 c = vec2(fract(a / cw), fract(fy));
    float r = hash12(vec2(floor(a / cw), fl) + sd * 31.), rb = hash12(vec2(floor(a / (cw * 4.)), fl) + 3.7);
    float mull = 1. - step(.05, c.x) * step(c.x, .95), band = step(.3, c.y) * step(c.y, .93) * step(3., h) * step(h, top - .8);
    float balc = step(.55, rb) * step(.3, c.y) * step(c.y, .56) * (1. - mull) * band;
    vec3 white = vec3(.8, .8, .78) * (.95 + .07 * n), glass = mix(vec3(.04, .06, .08), vec3(.12, .14, .15), r);
    float w = band * (1. - mull);
    alb = mix(white, glass, w); alb = mix(alb, vec3(.32, .4, .42), balc * .55); alb *= 1. - .28 * step(c.y, .07) * step(3., h);
    float fw = max(fwidth(a) / cw, fwidth(h) / fh), far = smoothstep(.18, .6, fw); alb = mix(alb, mix(white, glass, .45), far); w = mix(w, .45, far);
    gR = mix(.55, .05, w); gM = .45 * w;
    // ночь: квартиры по 4 окна; горит ~45 %, тёплый свет, холодный отсвет телевизора, задёрнутые шторы тусклее
    float apt = hash12(vec2(floor(a / (cw * 4.)), fl) + sd * 13.), lit = step(.55, apt), tv = step(.93, apt), curtain = step(.7, hash12(vec2(floor(a / cw), fl) + 9.1));
    vec3 lc = mix(vec3(1., .74, .44), vec3(.55, .7, 1.), tv) * mix(1.35, .55, curtain) * (.8 + .4 * r);
    emis = w * lit * uNight * lc * (1. - far * .45);
    emis += uNight * (1. - w) * alb * (vec3(1., .95, .86) * 1.15 * exp(-h / 9.) + vec3(.85, .9, 1.) * 1.35 * exp(-(top - h) / 5.)); // прожекторы у основания и подсветка короны
    if (uData > .5) { alb = vec3(.55, .53, .5); gR = .9; gM = 0.; emis = vec3(0.); }
  } else if (st == 3) { alb = vec3(.72, .72, .7) * (.9 + .2 * n); gR = .6; // гладкий бетон
  } else if (st == 4) { // деревянная обшивка
    float k = fract(h * 6.5); alb = mix(vec3(.23, .11, .05), vec3(.34, .18, .08), fbm(vec2(a * 4., h * 40.))) * (.8 + .2 * step(.08, k)); gR = .6;
  } else if (st == 5) { // камень Обелиска
    float w = mix(6.8, 3.5, clamp(h / 63.5, 0., 1.)), x = a * w;
    float jy = step(fract(h / 1.25), .014), course = floor(h / 1.25), jx = step(fract(x / 1.7 + .5 * mod(course, 2.)), .012);
    float streak = fbm(vec2(x * 1.7, h * .06)); float grime = smoothstep(.45, .8, streak) * .18;
    alb = vec3(.74, .73, .7) * (.93 + .1 * fbm(vec2(x * 4., h * 4.))) * (1. - .22 * max(jy, jx)) * (1. - grime);
    float win = step(abs(a), .055) * step(60.6, h) * step(h, 61.9);
    float door = step(sd, .5) * step(abs(a), .1) * step(h, 2.7);
    alb = mix(alb, vec3(.03, .03, .035), max(win, door)); gR = .55;
    float lobe = .7 + .6 * exp(-pow((abs(a) - .33) / .17, 2.)) * exp(-h / 40.); // ярче там, куда бьют прожекторы у углов
    emis = uNight * vec3(1., .93, .82) * (.13 + .95 * exp(-h / 15.)) * lobe * (1. - max(win, door)) * alb * 1.7; // прожекторы у основания (условно)
  } else if (st == 6) { // гранитная плитка террасы
    vec2 q = fract(vW.xz / .6); float j = step(.96, max(q.x, q.y));
    alb = vec3(.42, .41, .39) * (.85 + .25 * hash12(floor(vW.xz / .6))) * (1. - .4 * j); gR = .45;
  } else if (st == 7) { // белый сайдинг пентхауса
    alb = vec3(.78, .78, .76) * (1. - .25 * step(fract(h * 2.2), .05)); gR = .5;
  } else if (st == 8) { // белый акрил джакузи
    alb = vec3(.85, .86, .86); gR = .25;
  } else if (st == 9) { // мебель: тёмный ротанг
    alb = vec3(.035, .03, .028) * (.8 + .4 * vnoise(vW.xz * 40. + h * 30.)); gR = .8;
  }
  { // отражение низкого солнца в стёклах: окна вспыхивают золотом на рассвете и закате
    vec3 gn = normalize(cross(dFdx(vW), dFdy(vW))), V = normalize(cameraPosition - vW); if (dot(gn, V) < 0.) gn = -gn;
    float glassAmt = clamp(gM * 2. + (1. - gR) * 1.1 - .1, 0., 1.), sr = max(dot(reflect(-V, gn), normalize(uSun)), 0.);
    emis += glassAmt * uSunC * (pow(sr, 500.) * 7. + pow(sr, 14.) * .55 * uDawn) * step(-.01, uSun.y) * (1. - uData); }
  diffuseColor.rgb = alb; totalEmissiveRadiance += emis;
}`;
const buildMat = air(new THREE.MeshStandardMaterial({side: THREE.DoubleSide, roughness: .85}), 'build', {
  head: 'attribute vec4 aF; attribute float aTop; varying vec4 vF; varying float vTop;\n', vert: 'vF = aF; vTop = aTop;\n',
  fhead: BUILD_F, albedo: BUILD_A, rough: 'float roughnessFactor = gR;', metal: 'float metalnessFactor = gM;',
});

// ---------- доки Пуэрто-Мадеро по маске воды плана (water-plan.png): строки пикселей -> причалы, понтоны ----------
const docks = (() => {
  const img = T.wPlan.image, W = img.width, H = img.height, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'); g.drawImage(img, 0, 0); const px = g.getImageData(0, 0, W, H).data;
  const wat = (i, j) => i >= 0 && j >= 0 && i < W && j < H && px[(j * W + i) * 4] > 127;
  const I0 = Math.round(W * 830 / 1024), I1 = Math.round(W * 935 / 1024), J0 = Math.round(H * 560 / 1024), mpp = tw * 2446 * c0 / W;
  const pix = (i, j, h = 0, v = new THREE.Vector3()) => { const X = tx + i / W * tw, Y = ty + j / H * th; return geo(tLat(Y), tLon(X), heightT(X, Y) + h, v); };
  const toPix = (lat, lon) => [(lonT(lon) - tx) / tw * W, (latT(lat) - ty) / th * H];
  const rows = [];
  for (let j = J0; j < H; j++) { const runs = []; let s = -1;
    for (let i = I0; i <= I1 + 1; i++) { const w = i <= I1 && wat(i, j); if (w && s < 0) s = i; if (!w && s >= 0) { if (i - s >= 2) runs.push([s, i - 1]); s = -1; } }
    const wide = runs.filter(r => r[1] - r[0] >= 6); if (!wide.length) { rows.push(null); continue; }
    const w0 = Math.min(...wide.map(r => r[0])), e0 = Math.max(...wide.map(r => r[1]));
    if ((e0 - w0) * mpp < 70) { rows.push(null); continue; }
    const piers = []; for (let k = 1; k < runs.length; k++) { const a = runs[k - 1][1] + 1, b = runs[k][0] - 1; if (a > w0 && b < e0 && b - a <= 4) piers.push((a + b) / 2); }
    rows.push({j, w: w0, e: e0, piers}); }
  const segs = []; let cur = null;
  for (const r of rows) { if (r) { (cur = cur || []).push(r); } else if (cur) { if (cur.length * mpp > 120) segs.push(cur); cur = null; } }
  if (cur && cur.length * mpp > 120) segs.push(cur);
  // кирпичные доки: западнее воды на 3–22 пикселя, в коридоре доков
  const westOfDock = (lat, lon) => { const [i, j] = toPix(lat, lon).map(Math.round); if (i < I0 - 40 || i > I1 || j < J0) return false;
    for (let k = 3; k <= 22; k++) if (wat(i + k, j)) { for (let q = 1; q < k; q++) if (wat(i + q, j)) return false; return true; } return false; };
  const onWater = (lat, lon) => { const [i, j] = toPix(lat, lon).map(Math.round); return i >= I0 && i <= I1 && j >= J0 && wat(i - 5, j) && wat(i + 5, j) && wat(i, j - 5) && wat(i, j + 5); };
  return {segs, pix, toPix, wat, mpp, westOfDock, onWater, ships: [], beacons: []};
})();

// ---------- здания OSM (.bin + кольцо .rim) ----------
const ob = {lat: 0, lon: 0}; // уточнённый центр Обелиска по контуру OSM
const stats = {records: 0, placeholder: 0, inferred: 0, rim: 0, maxH: 0, replaced: 0};
const B = new Builder(), Bdata = new Builder(), roofs = []; // Bdata: исходные объёмы OSM, заменённые реконструкцией
const faroLL = {lat: meta.faro[0], lon: meta.faro[1]}, faroW = geo(faroLL.lat, faroLL.lon, 0), obW0 = geo(O.lat, O.lon, 0);
const faroPts = [], obPts = [];
{
  const dv = new DataView(bldB); let o = 0; const A = new THREE.Vector3(), Bv = new THREE.Vector3();
  while (o < dv.byteLength) {
    const lo = dv.getUint16(o, true), hi = dv.getUint16(o + 2, true), ne = dv.getUint16(o + 4, true), nt = dv.getUint16(o + 6, true); o += 8;
    const e = [], t = [];
    for (let i = 0; i < ne * 2; i++) e.push([dv.getUint16(o + i * 4, true), dv.getUint16(o + i * 4 + 2, true)]); o += ne * 8;
    for (let i = 0; i < nt * 3; i++) t.push([dv.getUint16(o + i * 4, true), dv.getUint16(o + i * 4 + 2, true)]); o += nt * 12;
    stats.records++;
    let sx = 0, sy = 0; for (const p of e) { sx += p[0]; sy += p[1]; } sx /= e.length || 1; sy /= e.length || 1;
    const C = unitWorld(sx, sy, 0, new THREE.Vector3());
    const ground = unitGround(sx, sy);
    // Обелиск и башни El Faro заменяются моделями; их исходные объёмы идут в слой «только данные».
    const nearOb = C.distanceTo(obW0) < 16, nearFaro = C.distanceTo(faroW) < 45; // обе башни El Faro и подиум под площадью; соседние высотки остаются
    if (nearOb && hi >= 50) obPts.push(C.clone());
    if (nearFaro && hi >= 100) for (const p of e) faroPts.push(unitWorld(p[0], p[1], 0, new THREE.Vector3()));
    let H = hi;
    if (lo === 0 && hi === 5) { stats.placeholder++;
      const broad = e.some(p => Math.hypot((p[0] - sx), (p[1] - sy)) * (2446 * c0 / 4096) > 16);
      if (broad) { H = 3 * (3 + Math.floor(Math.abs((C.x * .123 + C.z * .317) % 1) * 10)); stats.inferred++; }
    }
    stats.maxH = Math.max(stats.maxH, hi);
    const seed = Math.abs(Math.sin(C.x * 12.9898 + C.z * 78.233) * 43758.5453) % 1;
    const Cll = worldLL(C), brick = H <= 34 && docks.westOfDock(Cll.lat, Cll.lon), ship = H <= 40 && docks.onWater(Cll.lat, Cll.lon);
    if (H >= 70 && !ship) docks.beacons.push(unitWorld(sx, sy, ground + H + 1.2, new THREE.Vector3()));
    if (ship) docks.ships.push(e.map(p => unitWorld(p[0], p[1], 0, new THREE.Vector3())));
    const style = brick ? 11 : H >= 60 && seed > .3 ? 2 : 1;
    const cornice = !nearOb && !nearFaro && !ship && H >= 9 && (C.distanceTo(obW0) < 900 || brick);
    const out = (nearOb || nearFaro || ship) ? Bdata : B; if (nearOb || nearFaro || ship) stats.replaced++;
    const base = ground - (lo === 0 ? 1.5 : -lo), y0 = 0, y1 = H - lo + (lo === 0 ? 1.5 : 0), topH = y1;
    // ориентация контура
    let area = 0; for (let i = 0; i < e.length; i += 2) area += e[i][0] * e[i + 1][1] - e[i + 1][0] * e[i][1];
    for (let i = 0; i < e.length; i += 2) {
      unitWorld(e[i][0], e[i][1], base, A); unitWorld(e[i + 1][0], e[i + 1][1], base, Bv);
      const d = new THREE.Vector3().subVectors(Bv, A); const n = new THREE.Vector3(d.z, 0, -d.x).normalize();
      if (area < 0) n.negate(); // y в данных направлена на юг, как z
      out.wall(A, Bv, y0, y1, 0, seed, style, topH, n);
      if (cornice) { // карниз под крышей и пояс над первым этажом (реконструкция, только в центре)
        const dd = d.clone().setY(0).normalize(), a2 = A.clone().addScaledVector(n, .45).addScaledVector(dd, -.45), b2 = Bv.clone().addScaledVector(n, .45).addScaledVector(dd, .45);
        out.wall(a2, b2, y1 - .8, y1 - .15, 0, seed, 3, topH, n);
        const f = [0, y1, seed, 3], up = (p, y) => p.clone().setY(p.y + y);
        out.quad(up(a2, y1 - .15), up(b2, y1 - .15), up(Bv, y1 - .15), up(A, y1 - .15), UP, f, f, f, f, topH);
        out.quad(up(a2, y1 - .8), up(b2, y1 - .8), up(Bv, y1 - .8), up(A, y1 - .8), DOWN, f, f, f, f, topH);
        if (y1 > 12) { const a3 = A.clone().addScaledVector(n, .22), b3 = Bv.clone().addScaledVector(n, .22); out.wall(a3, b3, 4.1, 4.4, 0, seed, 3, topH, n); }
      }
    }
    for (let i = 0; i < t.length; i += 3) {
      const [a, b, c] = t.slice(i, i + 3).map(p => unitWorld(p[0], p[1], base + y1, new THREE.Vector3()));
      out.tri(a, b, c, UP, [0, y1, seed, 0], [0, y1, seed, 0], [0, y1, seed, 0], topH);
    }
    if (!nearOb && !nearFaro && !ship && H >= 12 && e.length >= 6) roofs.push({c: unitWorld(sx, sy, base + y1, new THREE.Vector3()), h: H, seed, r: Math.sqrt(Math.abs(area) / 2) * (2446 * c0 / 4096)});
  }
  // кольцо .rim: прямоугольники i16 (x0, y0, x1, y1, высота)
  const rv = new DataView(rimB), A2 = new THREE.Vector3(), B2 = new THREE.Vector3();
  for (let o = 0; o + 10 <= rv.byteLength; o += 10) {
    const x0 = rv.getInt16(o, true), y0 = rv.getInt16(o + 2, true), x1 = rv.getInt16(o + 4, true), y1 = rv.getInt16(o + 6, true); let h = rv.getInt16(o + 8, true);
    stats.rim++;
    const C = unitWorld((x0 + x1) / 2, (y0 + y1) / 2, 0, new THREE.Vector3());
    const nearFaro = C.distanceTo(faroW) < 45; if (nearFaro && h >= 100) { faroPts.push(unitWorld(x0, y0, 0, new THREE.Vector3()), unitWorld(x1, y1, 0, new THREE.Vector3()), unitWorld(x0, y1, 0, new THREE.Vector3()), unitWorld(x1, y0, 0, new THREE.Vector3())); }
    if (h === 5 && (x1 - x0) * (2446 * c0 / 4096) > 32) h = 3 * (3 + Math.floor(Math.abs((C.x * .123 + C.z * .317) % 1) * 10));
    const base = unitGround((x0 + x1) / 2, (y0 + y1) / 2) - 1.5, seed = Math.abs(Math.sin(C.x * 4.1 + C.z * 7.7) * 9631.7) % 1;
    const out = nearFaro ? Bdata : B, style = h >= 60 && seed > .3 ? 2 : 1;
    const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(p => unitWorld(p[0], p[1], base, new THREE.Vector3()));
    for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4], d = new THREE.Vector3().subVectors(b, a); out.wall(a, b, 0, h + 1.5, 0, seed, style, h + 1.5, new THREE.Vector3(-d.z, 0, d.x).normalize()); }
    const t = c.map(p => p.clone().setY(p.y + h + 1.5)), f = [0, h + 1.5, seed, 0];
    out.quad(t[0], t[1], t[2], t[3], UP, f, f, f, f, h + 1.5);
  }
}
const city = new THREE.Mesh(B.geometry(), buildMat); city.castShadow = city.receiveShadow = true; scene.add(city);
const osmReplaced = new THREE.Mesh(Bdata.geometry(), buildMat); osmReplaced.castShadow = true; osmReplaced.visible = false; scene.add(osmReplaced);

// ---------- улицы (.roads): ось 9 де Хулио и полосы ----------
const roads = [];
{
  const dv = new DataView(roadB); let o = 0;
  while (o + 4 <= dv.byteLength) {
    const n = dv.getUint16(o, true), w = dv.getUint8(o + 2), bridge = dv.getUint8(o + 3); o += 4;
    const pts = []; for (let i = 0; i < n; i++) pts.push([dv.getInt16(o + i * 4, true), dv.getInt16(o + i * 4 + 2, true)]); o += n * 4;
    roads.push({w: Math.max(w, 3), bridge, pts: pts.map(p => { const h = unitGround(p[0], p[1]); return unitWorld(p[0], p[1], h + 0.12, new THREE.Vector3()); })});
  }
}
// Направление 9 де Хулио: преобладающее направление широких улиц у Обелиска.
let avenue = 0;
{
  const hist = new Float64Array(180);
  for (const r of roads) if (r.w >= 10) for (let i = 1; i < r.pts.length; i++) {
    const a = r.pts[i - 1], b = r.pts[i]; if (a.distanceTo(obW0) > 260) continue;
    const ang = ((Math.atan2(b.x - a.x, -(b.z - a.z)) / D) % 180 + 180) % 180; hist[Math.floor(ang)] += a.distanceTo(b) * r.w;
  }
  let best = 0; for (let i = 0; i < 180; i++) { let s = 0; for (let k = -3; k <= 3; k++) s += hist[(i + k + 180) % 180]; if (s > best) { best = s; avenue = i; } }
}
const avDir = new THREE.Vector3(Math.sin(avenue * D), 0, -Math.cos(avenue * D)); // азимут от севера
{
  const p = [], ff = [], idx = []; let vi = 0;
  for (const r of roads) {
    if (r.pts.length < 2) continue;
    let s = 0;
    for (let i = 0; i < r.pts.length; i++) {
      const a = r.pts[Math.max(i - 1, 0)], b = r.pts[Math.min(i + 1, r.pts.length - 1)], d = new THREE.Vector3().subVectors(b, a).setY(0).normalize();
      const side = new THREE.Vector3(-d.z, 0, d.x).multiplyScalar(r.w / 2);
      if (i > 0) s += r.pts[i].distanceTo(r.pts[i - 1]);
      const c = r.pts[i]; p.push(c.x - side.x, c.y, c.z - side.z, c.x + side.x, c.y, c.z + side.z); ff.push(s, -1, r.w, 0, s, 1, r.w, 0);
      if (i > 0) idx.push(vi - 2, vi - 1, vi, vi - 1, vi + 1, vi); // нормаль вверх
      vi += 2;
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aR', new THREE.Float32BufferAttribute(ff, 4)); g.setIndex(idx);
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(p.length).map((_, i) => i % 3 === 1 ? 1 : 0), 3));
  const m = air(new THREE.MeshStandardMaterial({roughness: .9, polygonOffset: true, polygonOffsetFactor: -2}), 'road', {
    head: 'attribute vec4 aR; varying vec4 vR;\n', vert: 'vR = aR;\n', fhead: 'varying vec4 vR;\n',
    albedo: `{ float s = vR.x, t = vR.y, w = vR.z; float n = fbm(vW.xz * .6), n2 = vnoise(vW.xz * 6.);
      vec3 c = vec3(.05, .05, .053) * (.75 + .45 * n) * (.9 + .2 * n2);
      float lanes = max(1., floor(w / 3.3)), x = (t * .5 + .5) * lanes, f = abs(fract(x) - .0) ;
      float lw = .12 / 3.3 * lanes * .5;
      float lane = (lanes > 1.5 ? step(fract(x + lw) , 2. * lw) : 0.) * step(.5, fract(s / 9.)) * step(.5, x) * step(x, lanes - .5);
      float edge = step(7., w) * step(1. - .2 / w * 2., abs(t));
      float mark = max(lane, edge);
      c = mix(c, vec3(.55, .55, .5), mark * (1. - uData));
      diffuseColor.rgb = c; }`,
  });
  const roadMesh = new THREE.Mesh(g, m); roadMesh.receiveShadow = true; roadMesh.renderOrder = 4; scene.add(roadMesh);
}

// ---------- Обелиск: 67,5 м, основание 6,8 м (buenosaires.gob.ar); сужение и вершина условны ----------
const obelisk = new THREE.Group();
{
  if (obPts.length) { const c = obPts.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(1 / obPts.length); Object.assign(ob, worldLL(c)); }
  else Object.assign(ob, O);
  const base = geo(ob.lat, ob.lon, heightLL(ob.lat, ob.lon));
  const b = new Builder(), h1 = 63.5, H = 67.5, w0 = 6.8, w1 = 3.5;
  const ax = avDir.clone(), ay = new THREE.Vector3(-ax.z, 0, ax.x);
  const corner = (w, h, i) => { const sx = [1, -1, -1, 1][i], sy = [1, 1, -1, -1][i]; return new THREE.Vector3().addScaledVector(ax, sx * w / 2).addScaledVector(ay, sy * w / 2).setY(h); };
  for (let i = 0; i < 4; i++) {
    const a0 = corner(w0, -1, i), b0 = corner(w0, -1, (i + 1) % 4), a1 = corner(w1, h1, i), b1 = corner(w1, h1, (i + 1) % 4);
    const mid = a0.clone().add(b0).add(a1).add(b1).multiplyScalar(.25).setY(0), n = new THREE.Vector3().subVectors(b0, a0).cross(new THREE.Vector3().subVectors(a1, a0)).normalize();
    if (n.dot(mid) < 0) n.negate();
    const seed = i === 1 ? 0 : 1; // дверь на одной грани (условно)
    b.quad(a0, b0, b1, a1, n, [-.5, -1, seed, 5], [.5, -1, seed, 5], [.5, h1, seed, 5], [-.5, h1, seed, 5], H);
    const apex = new THREE.Vector3(0, H, 0), n2 = new THREE.Vector3().subVectors(b1, a1).cross(new THREE.Vector3().subVectors(apex, a1)).normalize();
    if (n2.dot(mid) < 0) n2.negate();
    b.tri(a1, b1, apex, n2, [-.5, h1, seed, 5], [.5, h1, seed, 5], [0, H, seed, 5], H);
  }
  const m = new THREE.Mesh(b.geometry(), buildMat); m.castShadow = m.receiveShadow = true;
  obelisk.add(m); obelisk.position.copy(base); scene.add(obelisk);
  ob.top = base.clone().setY(base.y + H); ob.base = base;
}

// ---------- Torres El Faro: две башни по контурам OSM (160 м), фасады, мосты и пентхаус — реконструкция ----------
const faro = new THREE.Group(), recon = [faro]; // recon: всё, что скрывается в режиме «только данные»
const penthouse = {};
{
  // главная ось по рёбрам контуров
  const hist = new Float64Array(90);
  const pts = faroPts.length ? faroPts : [faroW.clone()];
  // кластеризация на две башни по проекции на главную ось ищется перебором угла: минимальная площадь охватывающих прямоугольников
  let best = null;
  for (let a = 0; a < 90; a += 1) {
    const u = new THREE.Vector3(Math.cos(a * D), 0, Math.sin(a * D)), v = new THREE.Vector3(-u.z, 0, u.x);
    let mu = 1e9, Mu = -1e9, mv = 1e9, Mv = -1e9; for (const p of pts) { const x = p.dot(u), y = p.dot(v); mu = Math.min(mu, x); Mu = Math.max(Mu, x); mv = Math.min(mv, y); Mv = Math.max(Mv, y); }
    const area = (Mu - mu) * (Mv - mv); if (!best || area < best.area) best = {area, u, v, mu, Mu, mv, Mv};
  }
  let {u, v, mu, Mu, mv, Mv} = best; if (Mu - mu < Mv - mv) { [u, v] = [v, u.clone().negate()]; [mu, Mu, mv, Mv] = [mv, Mv, -Mu, -mu]; }
  const L = Math.max(Mu - mu, 60), W = Math.max(Mv - mv, 18), gap = 11, len = (L - gap) / 2, H = 160;
  const center = u.clone().multiplyScalar((mu + Mu) / 2).add(v.clone().multiplyScalar((mv + Mv) / 2));
  const ground = heightLL(...Object.values(worldLL(center)));
  faro.position.set(center.x, ground - 1, center.z);
  penthouse.raw = {L: Mu - mu, W: Mv - mv, n: pts.length, faro: [faroW.clone().sub(center).dot(u), faroW.clone().sub(center).dot(v)], pts: pts.map(p => [p.clone().sub(center).dot(u), p.clone().sub(center).dot(v)])};
  penthouse.u = u; penthouse.v = v; penthouse.center = faro.position.clone(); penthouse.L = L; penthouse.W = W;
  const b = new Builder(), rr = 5;
  const outline = (cu, l, w) => { // скруглённый прямоугольник, центр cu вдоль u
    const o = [];
    for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]]) for (let k = 0; k <= 6; k++) {
      const a = (a0 + k * 15) * D; o.push([cu + sx * (l / 2 - rr) + Math.cos(a) * rr, sy * (w / 2 - rr) + Math.sin(a) * rr]);
    }
    return o.map(([x, y]) => u.clone().multiplyScalar(x).add(v.clone().multiplyScalar(y)));
  };
  const prism = (ol, y0, y1, style, seed, roofStyle = 0) => {
    let s = 0;
    for (let i = 0; i < ol.length; i++) { const a = ol[i], c = ol[(i + 1) % ol.length]; const d = new THREE.Vector3().subVectors(c, a); const n = new THREE.Vector3(d.z, 0, -d.x).normalize();
      const mid = a.clone().add(c).multiplyScalar(.5).sub(ol.reduce((p, q) => p.add(q), new THREE.Vector3()).multiplyScalar(1 / ol.length)); if (n.dot(mid) < 0) n.negate();
      s += b.wall(a, c, y0, y1, s, seed, style, y1, n); }
    const cen = ol.reduce((p, q) => p.add(q), new THREE.Vector3()).multiplyScalar(1 / ol.length).setY(y1);
    for (let i = 0; i < ol.length; i++) { const a = ol[i].clone().setY(y1), c = ol[(i + 1) % ol.length].clone().setY(y1); b.tri(cen, a, c, UP, [0, y1, seed, roofStyle], [0, y1, seed, roofStyle], [0, y1, seed, roofStyle], y1); }
  };
  const box = (cu, cv, l, w, y0, y1, style, seed = .2, roofStyle = 3) => prism([[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([sx, sy]) => u.clone().multiplyScalar(cu + sx * l / 2).add(v.clone().multiplyScalar(cv + sy * w / 2))), y0, y1, style, seed, roofStyle);
  const cN = (gap + len) / 2, cS = -cN, tw = 4.4, py0 = 153.4, zi = W / 2 - tw; // zi: фасад пентхауса со стороны террасы
  // ствол башен: белый жилой фасад с ленточными окнами и балконами (стиль 10)
  prism(outline(cS, len, W), 0, 154, 10, .17, 3); prism(outline(cN, len, W), 0, py0, 10, .27, 6);
  for (const y of [38, 76, 114, 146]) box(0, 0, gap + 4, 7, y, y + 3.6, 10, .61, 3); // переходы
  box(0, 0, gap + 2, 5, 0, 8, 2, .6, 3); // лобби
  // открытая рама-корона южной башни: колонны и кольцевые балки по контуру
  const beam = (a, c, y0, y1, t, style) => {
    const d = new THREE.Vector3().subVectors(c, a).setY(0).normalize(), n = new THREE.Vector3(d.z, 0, -d.x).multiplyScalar(t / 2), e = d.clone().multiplyScalar(t / 2);
    const p = [a.clone().sub(e).add(n), c.clone().add(e).add(n), c.clone().add(e).sub(n), a.clone().sub(e).sub(n)];
    prism(p, y0, y1, style, .3, 3);
  };
  { const ring = outline(cS, len - 1, W - 1);
    for (let i = 0; i < ring.length; i += 2) beam(ring[i], ring[i].clone().addScaledVector(u, .01), 154, 161.5, .6, 3);
    for (let i = 0; i < ring.length; i++) { const a = ring[i], c = ring[(i + 1) % ring.length]; beam(a, c, 160.6, 161.5, .5, 3); beam(a, c, 157.2, 157.6, .25, 3); }
    box(cS, 0, 6, 4, 154, 157, 3, .5, 3); } // техблок лифтов

  // ---------- пентхаус: местная система x вдоль u, y — абсолютная высота, z вдоль v ----------
  const ph = new THREE.Group(); ph.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, UP, v)); faro.add(ph);
  const canvasTex = (w, h, draw, rep = 1) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
  const rnd = (() => { let s = 99; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  const grain = (g, w, h, base, n = 900) => { g.fillStyle = base; g.fillRect(0, 0, w, h); for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${rnd() < .5 ? '0,0,0' : '255,255,255'},${rnd() * .06})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 40, 1 + rnd() * 2); } };
  const T = { // плитка 1,2 м, доски 1,2 м, сайдинг 1 м, ткань 0,5 м
    stone: canvasTex(256, 256, (g, w, h) => { for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const k = 200 + rnd() * 22; g.fillStyle = `rgb(${k},${k - 2},${k - 6})`; g.fillRect(i * 128, j * 128, 128, 128);
      for (let q = 0; q < 300; q++) { g.fillStyle = `rgba(90,85,80,${rnd() * .12})`; g.fillRect(i * 128 + rnd() * 128, j * 128 + rnd() * 128, 2, 2); } }
      g.strokeStyle = '#8d8a85'; g.lineWidth = 2; for (const p of [0, 128, 256]) { g.beginPath(); g.moveTo(p, 0); g.lineTo(p, h); g.moveTo(0, p); g.lineTo(w, p); g.stroke(); } }),
    wood: canvasTex(256, 256, (g, w, h) => { grain(g, w, h, '#8a5a36', 1600); for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(${rnd() * 40},${rnd() * 20},0,${.08 + rnd() * .1})`; g.fillRect(0, i * h / 6, w, h / 6); g.fillStyle = '#3b2414'; g.fillRect(0, i * h / 6, w, 2); } }),
    siding: canvasTex(64, 256, (g, w, h) => { g.fillStyle = '#efeeea'; g.fillRect(0, 0, w, h); for (let i = 0; i < 5; i++) { const y = i * h / 5; const gr = g.createLinearGradient(0, y, 0, y + h / 5); gr.addColorStop(0, '#c9c8c3'); gr.addColorStop(.12, '#f3f2ee'); gr.addColorStop(1, '#e4e3de'); g.fillStyle = gr; g.fillRect(0, y, w, h / 5); } }),
    clad: canvasTex(256, 64, (g, w, h) => { grain(g, w, h, '#6b3f22', 700); for (let i = 0; i < 8; i++) { g.fillStyle = '#2c180c'; g.fillRect(i * w / 8, 0, 2, h); } }),
    fabric: canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#d9d5cc'; g.fillRect(0, 0, w, h); for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * .07})`; g.fillRect(rnd() * w, rnd() * h, 1, 1); } }),
    gravel: canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#a8a59d'; g.fillRect(0, 0, w, h); for (let i = 0; i < 2500; i++) { const k = 120 + rnd() * 110; g.fillStyle = `rgb(${k},${k - 3},${k - 8})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); } }),
    solar: canvasTex(128, 80, (g, w, h) => { g.fillStyle = '#0e1d33'; g.fillRect(0, 0, w, h); g.strokeStyle = '#8d9aaa'; g.lineWidth = 1; for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(i * w / 8, 0); g.lineTo(i * w / 8, h); g.stroke(); } for (let j = 0; j <= 5; j++) { g.beginPath(); g.moveTo(0, j * h / 5); g.lineTo(w, j * h / 5); g.stroke(); } }),
    rug: canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#7e8b8f'; g.fillRect(0, 0, w, h); g.strokeStyle = '#c9cfcf'; g.lineWidth = 4; g.strokeRect(10, 10, w - 20, h - 20); }),
  };
  // коробка с UV в метрах: текстура тайлится по размеру грани
  const uvBox = (w, h, d, tile = 1) => { const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, s = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * s[f][0] / tile, uv.getY(i) * s[f][1] / tile); } return g; };
  const M = {
    stone: new THREE.MeshStandardMaterial({map: T.stone, roughness: .55}), wood: new THREE.MeshStandardMaterial({map: T.wood, roughness: .7}),
    siding: new THREE.MeshStandardMaterial({map: T.siding, roughness: .55}), clad: new THREE.MeshStandardMaterial({map: T.clad, roughness: .65}),
    white: new THREE.MeshStandardMaterial({color: 0xecebe6, roughness: .5}), alu: new THREE.MeshStandardMaterial({color: 0xc3c6c8, metalness: .85, roughness: .28}),
    dark: new THREE.MeshStandardMaterial({color: 0x26282b, metalness: .6, roughness: .4}), chrome: new THREE.MeshStandardMaterial({color: 0xffffff, metalness: 1, roughness: .08}),
    glass: new THREE.MeshPhysicalMaterial({color: 0xcfe3df, roughness: .02, metalness: 0, transparent: true, opacity: .2, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1}),
    fabric: new THREE.MeshStandardMaterial({map: T.fabric, roughness: .95}), cushion: new THREE.MeshStandardMaterial({color: 0x3c4b52, roughness: .9}),
    acryl: new THREE.MeshPhysicalMaterial({color: 0xf6f7f7, roughness: .15, clearcoat: 1, clearcoatRoughness: .1}),
    pot: new THREE.MeshStandardMaterial({color: 0x1b1b1c, roughness: .45}), soil: new THREE.MeshStandardMaterial({color: 0x2b2018, roughness: 1}),
    interior: new THREE.MeshStandardMaterial({color: 0xe9e2d6, roughness: .8, emissive: 0xffd9a8, emissiveIntensity: .05}),
    sofa: new THREE.MeshStandardMaterial({color: 0xbab3a6, roughness: .95}), gravel: new THREE.MeshStandardMaterial({map: T.gravel, roughness: 1}), solar: new THREE.MeshStandardMaterial({map: T.solar, roughness: .2, metalness: .5}), rug: new THREE.MeshStandardMaterial({map: T.rug, roughness: 1}),
    art: new THREE.MeshStandardMaterial({color: 0x2f5d7a, roughness: .6}), lamp: new THREE.MeshStandardMaterial({color: 0x9a9a96, metalness: .6, roughness: .35, emissive: 0xffc27a, emissiveIntensity: 0}),
    leaf: new THREE.MeshStandardMaterial({color: 0x3f5a2a, roughness: .85, side: THREE.DoubleSide}), olive: new THREE.MeshStandardMaterial({color: 0x6f7d5c, roughness: .9}),
    bark: new THREE.MeshStandardMaterial({color: 0x4a3d32, roughness: 1}), grass: new THREE.MeshStandardMaterial({color: 0x8b8a4e, roughness: .9, side: THREE.DoubleSide}),
  };
  const add = (geo, mat, x, y, z, ry = 0, rx = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz, 'YXZ'); m.castShadow = mat !== M.glass; m.receiveShadow = true; ph.add(m); return m; };
  const bx = (w, h, d, mat, x, y, z, tile = 1, ry = 0) => add(uvBox(w, h, d, tile), mat, x, y + h / 2, z, ry);
  const pw = len - 8, x0 = cN - pw / 2, x1 = cN + pw / 2, f0 = py0, f1 = py0 + 3.3, f2 = py0 + 6.6, back = -W / 2 + 1.5, room = 5.2;

  // терраса: каменная плитка, деревянный настил у джакузи
  bx(len - 1, .06, tw, M.stone, cN, f0, zi + tw / 2, 1.2);
  // корпус пентхауса: верхний этаж в белом сайдинге, нижний — комната за стеклом
  bx(pw, f2 - f1, zi - back, M.siding, cN, f1, (back + zi) / 2, 1);
  bx(pw, f1 - f0, zi - room - back, M.interior, cN, f0, (back + zi - room) / 2, 1);
  bx(pw + .6, .28, 1.4, M.white, cN, f1 - .05, zi + .6); // навес над дверями
  // кровля: гравий, парапет по периметру, солнечные панели, зенитный фонарь
  bx(pw, .08, zi - back, M.gravel, cN, f2, (back + zi) / 2, 1.5);
  for (const [w, d, x, z] of [[pw + .4, .3, cN, zi + .05], [pw + .4, .3, cN, back - .05], [.3, zi - back, x0 - .05, (back + zi) / 2], [.3, zi - back, x1 + .05, (back + zi) / 2]]) bx(w, .75, d, M.white, x, f2, z);
  for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) { const p = add(uvBox(1.7, .04, 1.05), M.solar, x0 + 2 + i * 1.9, f2 + .55, zi - .95 - j * 1.1, 0, -.32); bx(.05, .45, .05, M.alu, x0 + 2 + i * 1.9, f2 + .08, zi - .7 - j * 1.1); }
  add(new RoundedBoxGeometry(3.2, .5, 2, 2, .05), M.glass, x1 - 3, f2 + .33, zi - 2); bx(3.3, .12, 2.1, M.dark, x1 - 3, f2 + .08, zi - 2);
  bx(6, 2.6, 4.2, M.siding, cN - 4, f2 + .08, back + 2.6, 1); bx(6.4, .15, 4.6, M.white, cN - 4, f2 + 2.68, back + 2.6); // выход на кровлю и лифт
  for (const [x, z] of [[cN + 2, back + 1.5], [cN + 4, back + 1.5], [cN + 2, back + 3], [cN + 4, back + 3]]) { bx(1.3, 1.1, .8, M.alu, x, f2 + .08, z); add(new THREE.CylinderGeometry(.33, .33, .05, 20), M.dark, x, f2 + 1.2, z); }
  add(new THREE.CylinderGeometry(.05, .05, 7, 8), M.alu, cN - 9, f2 + 4, -3);
  // комната: пол, потолок, задняя и торцевые стены, мебель и свет
  bx(pw, .04, room, M.wood, cN, f0 + .06, zi - room / 2, 1.2);
  bx(pw, .02, room, M.interior, cN, f1 - .3, zi - room / 2);
  for (const x of [x0 + .1, x1 - .1]) bx(.2, f1 - f0, room, M.interior, x, f0, zi - room / 2);
  for (let k = 0; k < 3; k++) {
    const cx = x0 + pw * (k + .5) / 3;
    bx(3.4, .45, 1, M.sofa, cx, f0 + .1, zi - room + .7); bx(3.4, .5, .25, M.sofa, cx, f0 + .55, zi - room + .3);
    bx(2.6, .02, 1.8, M.rug, cx, f0 + .1, zi - room + 2.3); bx(1.1, .38, .7, M.dark, cx, f0 + .12, zi - room + 2.2);
    add(new THREE.PlaneGeometry(1.6, 1), M.art, cx, f0 + 1.9, zi - room + .02);
    add(new THREE.SphereGeometry(.28, 16, 10), M.lamp, cx, f1 - .75, zi - room / 2);
  }
  // фасад террасы: деревянные пилоны и раздвижные стеклянные двери в алюминиевых рамах
  const bays = Math.round(pw / 3.6), bw = pw / bays;
  for (let i = 0; i <= bays; i++) bx(.5, f1 - f0 - .3, .3, M.clad, x0 + i * bw, f0 + .06, zi - .1, 1);
  for (let i = 0; i < bays; i++) {
    const cx = x0 + (i + .5) * bw, gw = bw - .5, open = i % 3 === 1 ? .9 : 0;
    for (const [dx, dz] of [[-gw / 4 + open, -.04], [gw / 4, .04]]) {
      add(new THREE.PlaneGeometry(gw / 2, f1 - f0 - .45), M.glass, cx + dx, f0 + .06 + (f1 - f0 - .3) / 2, zi + dz);
      for (const s of [-1, 1]) bx(.05, f1 - f0 - .36, .07, M.dark, cx + dx + s * gw / 4, f0 + .06, zi + dz);
    }
    bx(gw, .06, .12, M.dark, cx, f1 - .34, zi); bx(gw, .04, .14, M.dark, cx, f0 + .06, zi);
  }
  // светильники на сайдинге, наклонённые вниз, как на кадрах
  const lampG = new THREE.CylinderGeometry(.08, .12, .38, 16);
  for (let i = 0; i <= bays; i++) { const l = add(lampG, M.lamp, x0 + i * bw, f1 + .55, zi + .16, 0, .55); l.castShadow = false; }

  // ограждение по краю террасы: бортик, стеклянные панели, стойки, круглый поручень; повторяет скругление башни
  const edge = []; const cxE = cN + len / 2 - rr, cxW = cN - len / 2 + rr, zc = W / 2 - rr, ri = rr - .18;
  for (let a = 90; a >= 0; a -= 10) { const z = zc + Math.sin(a * D) * ri; if (z >= zi - .1) edge.unshift([cxW - Math.cos(a * D) * ri, z]); }
  edge.push([cxE + .01, W / 2 - .18]);
  for (let a = 90; a >= 0; a -= 10) { const z = zc + Math.sin(a * D) * ri; if (z >= zi - .1) edge.push([cxE + Math.cos(a * D) * ri, z]); }
  const ep = edge.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const run = (a, c, h, y, t, mat, round) => { const d = new THREE.Vector3().subVectors(c, a), l = d.length(), m = a.clone().add(c).multiplyScalar(.5), ry = Math.atan2(-d.z, d.x);
    if (round) add(new THREE.CylinderGeometry(t, t, l, 10).rotateZ(Math.PI / 2), mat, m.x, y, m.z, ry); else add(uvBox(l, h, t), mat, m.x, y + h / 2, m.z, ry); return l; };
  let acc = 0;
  for (let i = 1; i < ep.length; i++) {
    const a = ep[i - 1], c = ep[i]; run(a, c, .22, f0 + .06, .26, M.white);
    const l = a.distanceTo(c), n = Math.max(1, Math.round(l / 1.5));
    for (let k = 0; k < n; k++) { const p = a.clone().lerp(c, (k + .5) / n), q = a.clone().lerp(c, (k + .05) / n), r = a.clone().lerp(c, (k + .95) / n), d = new THREE.Vector3().subVectors(r, q);
      add(new THREE.PlaneGeometry(d.length(), .84), M.glass, p.x, f0 + .28 + .45, p.z, Math.atan2(-d.z, d.x));
      const s = a.clone().lerp(c, k / n); bx(.05, .9, .05, M.alu, s.x, f0 + .28, s.z); }
    run(a, c, 0, f0 + 1.22, .035, M.alu, true); acc += l;
  }
  // джакузи: акриловая ванна со скруглением, вода с пузырями и подсветкой, деревянный подиум со ступенью, хромированный душ и стеклянная перегородка
  const jx = cN + len * .16, jz = zi + tw / 2 + .2;
  bx(3.6, .2, 3.4, M.wood, jx, f0 + .06, jz - .1, 1.2); bx(1.4, .1, .5, M.wood, jx, f0 + .06, jz - 1.95, 1.2);
  add(new RoundedBoxGeometry(2.3, .62, 2.3, 4, .12), M.acryl, jx, f0 + .26 + .31, jz);
  const tubWater = add(new THREE.PlaneGeometry(1.95, 1.95).rotateX(-Math.PI / 2), air(new THREE.MeshStandardMaterial({color: 0x2c9fb0, roughness: .03, metalness: .1, emissive: 0x0c4c56, emissiveIntensity: .5}), 'tub2', {
    albedo: `{ vec2 q = vW.xz * 2.2; float t = uTime; float b = 0.; for (int i = 0; i < 3; i++) { vec2 g = q * (1.6 + float(i)) + vec2(t * .7, -t * .5) * float(i + 1); b += smoothstep(.82, .95, vnoise(g)) * .6; }
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.92), clamp(b, 0., 1.)); totalEmissiveRadiance += vec3(.2, .9, 1.) * uNight * .8; }`,
    normal: `{ vec2 q = vW.xz * 3.; float t = uTime * 2.; vec3 wn = normalize(vec3(sin(q.x + t) * .1 + sin(q.y * 1.7 - t) * .07, 1., cos(q.y + t * .8) * .1 + cos(q.x * 2.3 + t) * .05)); normal = normalize((viewMatrix * vec4(wn, 0.)).xyz); }`,
  }), jx, f0 + .885, jz); tubWater.castShadow = false;
  for (const s of [-1, 1]) add(new RoundedBoxGeometry(.5, .14, .22, 3, .06), M.cushion, jx + s * .6, f0 + .93, jz - 1.02); // подголовники
  add(new THREE.CylinderGeometry(.035, .035, 2.3, 10), M.chrome, jx - 2.3, f0 + 1.2, jz + .6); add(new THREE.CylinderGeometry(.15, .15, .02, 20), M.chrome, jx - 2.3, f0 + 2.33, jz + .45);
  add(new THREE.PlaneGeometry(1.2, 2), M.glass, jx - 2.3, f0 + 1.06, jz - .1, Math.PI / 2); bx(.03, .02, 1.2, M.chrome, jx - 2.3, f0 + 2.06, jz - .1);
  // шезлонги: алюминиевая рама, подушка, наклонная спинка, полотенце
  const lounger = (x, z, ry) => { const g = new THREE.Group(); g.position.set(x, f0 + .06, z); g.rotation.y = ry; ph.add(g);
    const part = (geo, mat, px, py, pz, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.rotation.z = rz; m.castShadow = m.receiveShadow = true; g.add(m); };
    for (const s of [-.3, .3]) { part(uvBox(1.9, .05, .05), M.dark, 0, .28, s); for (const e of [-.85, .85]) part(uvBox(.05, .28, .05), M.dark, e, .14, s); }
    part(new RoundedBoxGeometry(1.3, .1, .66, 3, .04), M.fabric, .3, .36, 0); part(new RoundedBoxGeometry(.75, .1, .66, 3, .04), M.fabric, -.6, .58, 0, -.6);
    part(new RoundedBoxGeometry(.5, .03, .4, 2, .015), M.cushion, .4, .43, 0); };
  lounger(cN - len * .22, zi + 1.6, .05); lounger(cN - len * .32, zi + 1.6, -.04);
  bx(.45, .42, .45, M.dark, cN - len * .27, f0 + .06, zi + 1.4); add(new THREE.CylinderGeometry(.09, .07, .22, 12), M.glass, cN - len * .27, f0 + .6, zi + 1.4);
  // обеденная группа под зонтом
  const dx0 = cN + len * .28, dz0 = zi + 2.1;
  add(new THREE.CylinderGeometry(.55, .55, .04, 28), M.glass, dx0, f0 + .78, dz0); add(new THREE.CylinderGeometry(.05, .05, .72, 10), M.dark, dx0, f0 + .42, dz0);
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + .4, x = dx0 + Math.cos(a) * .9, z = dz0 + Math.sin(a) * .75;
    bx(.45, .05, .45, M.dark, x, f0 + .45, z, 1, -a); bx(.45, .45, .05, M.dark, x + Math.cos(a) * .22, f0 + .5, z + Math.sin(a) * .22, 1, -a + Math.PI / 2); for (const s of [-1, 1]) bx(.04, .45, .04, M.dark, x + s * .18, f0 + .06, z, 1, -a); }
  add(new THREE.CylinderGeometry(.03, .03, 2.5, 8), M.alu, dx0, f0 + 1.3, dz0); add(new THREE.ConeGeometry(1.5, .45, 8, 1, true), M.fabric, dx0, f0 + 2.45, dz0).material.side = THREE.DoubleSide;
  // растения: олива в большом кашпо, самшитовые шары, злаки в длинных ящиках вдоль ограждения
  const plant = (x, z, kind) => {
    if (kind === 'olive') { add(new THREE.CylinderGeometry(.45, .38, .8, 20), M.pot, x, f0 + .46, z); add(new THREE.CylinderGeometry(.42, .42, .02, 20), M.soil, x, f0 + .85, z);
      add(new THREE.CylinderGeometry(.04, .08, 1.5, 7), M.bark, x, f0 + 1.6, z, 0, .1);
      for (let i = 0; i < 9; i++) { const a = i * 2.4, r = .25 + rnd() * .35; const s = add(new THREE.IcosahedronGeometry(.32 + rnd() * .12, 1), M.olive, x + Math.cos(a) * r, f0 + 2.3 + rnd() * .5, z + Math.sin(a) * r); s.scale.set(1, .7, 1); } }
    else if (kind === 'box') { add(new THREE.CylinderGeometry(.3, .25, .55, 18), M.pot, x, f0 + .34, z); const s = add(new THREE.IcosahedronGeometry(.36, 2), M.leaf, x, f0 + .9, z); s.scale.set(1, .9, 1); }
    else { bx(2.2, .5, .45, M.pot, x, f0 + .06, z); const blades = new THREE.PlaneGeometry(.03, .7).translate(0, .35, 0), n = 70, inst = new THREE.InstancedMesh(blades, M.grass, n), o = new THREE.Object3D();
      for (let i = 0; i < n; i++) { o.position.set(x + (rnd() - .5) * 2, f0 + .55, z + (rnd() - .5) * .3); o.rotation.set((rnd() - .5) * .7, rnd() * 6.28, (rnd() - .5) * .7); o.scale.setScalar(.6 + rnd() * .7); o.updateMatrix(); inst.setMatrixAt(i, o.matrix); }
      inst.castShadow = true; ph.add(inst); }
  };
  plant(cN + len * .42, zi + 1.3, 'olive'); plant(cN - len * .42, zi + 1.0, 'olive');
  for (const k of [-.12, .02, .2]) plant(cN + len * k, zi + .55, 'box');
  for (const k of [-.36, -.08, .26]) plant(cN + len * k, W / 2 - .65, 'grass');
  // свет на ночь: тёплый внутри, холодный в джакузи
  const warm = new THREE.PointLight(0xffc68a, 0, 14, 2); warm.position.set(cN, f1 - .6, zi - 2); ph.add(warm);
  const cool = new THREE.PointLight(0x6fe2ff, 0, 6, 2); cool.position.set(jx, f0 + 1.2, jz); ph.add(cool);
  penthouse.lampM = M.lamp; penthouse.night = v => { warm.intensity = 40 * v; cool.intensity = 8 * v; M.interior.emissiveIntensity = .05 + .5 * v; };
  const geo2 = b.geometry(); const m = new THREE.Mesh(geo2, buildMat); m.castShadow = m.receiveShadow = true; faro.add(m);
  const jU = jx, jV = jz;
  // ---------- рельеф фасада: выступы перекрытий и стеклянные ограждения балконов (реконструкция по кадрам Penthouse) ----------
  { const fh = 2.95, glassP = [], gI = [];
    const gl = (a, c, y0, y1) => { const k = glassP.length / 3; glassP.push(a.x, y0, a.z, c.x, y0, c.z, c.x, y1, c.z, a.x, y1, a.z); gI.push(k, k + 1, k + 2, k, k + 2, k + 3); };
    for (const [c, top] of [[cS, 154], [cN, py0]]) {
      const ring = outline(c, len + .7, W + .7);
      for (let y = fh; y < top - 2; y += fh) {
        prism(ring, y + .5, y + .82, 3, .4, 3);
        for (const s of [-1, 1]) { const a = u.clone().multiplyScalar(c - len / 2 + rr).add(v.clone().multiplyScalar(s * (W / 2 + .3))), e = u.clone().multiplyScalar(c + len / 2 - rr).add(v.clone().multiplyScalar(s * (W / 2 + .3))); gl(a, e, y + .82, y + 1.9); }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(glassP, 3)); g.setIndex(gI); g.computeVertexNormals();
    const balc = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({color: 0xb9d4d6, roughness: .05, metalness: .2, transparent: true, opacity: .32, side: THREE.DoubleSide, depthWrite: false}));
    balc.renderOrder = 5; faro.add(balc); }

  // ---------- земля у башен: площадь, навесы входов, бассейн-зеркало, деревья, фонари, скамейки, прохожие ----------
  const fg = new THREE.Group(); fg.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, UP, v)); faro.add(fg);
  const gy = 1.18; // уровень площади в системе faro (faro.position = земля − 1)
  const add2 = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; fg.add(m); return m; };
  const plazaT = canvasTex(512, 512, (g, w, h) => { const n = 4, s = w / n; g.fillStyle = '#9d9a93'; g.fillRect(0, 0, w, h); for (let i = 0; i < n; i++) for (let j = 0; j < n * 2; j++) { const k = 150 + rnd() * 30; g.fillStyle = `rgb(${k},${k - 3},${k - 8})`; g.fillRect(i * s + (j % 2) * s / 2, j * s / 2, s, s / 2); }
    for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * .08})`; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
    g.strokeStyle = 'rgba(40,38,34,.6)'; g.lineWidth = 2; for (let j = 0; j <= n * 2; j++) { g.beginPath(); g.moveTo(0, j * s / 2); g.lineTo(w, j * s / 2); g.stroke(); for (let i = 0; i <= n; i++) { const x = i * s + (j % 2) * s / 2; g.beginPath(); g.moveTo(x, j * s / 2); g.lineTo(x, j * s / 2 + s / 2); g.stroke(); } } });
  const PL = L + 46, PW = W + 44;
  add2(uvBox(PL, .3, PW, 2.4), new THREE.MeshStandardMaterial({map: plazaT, roughness: .75}), 0, gy - .3 + .15, 0).castShadow = false;
  // навесы над входами и стеклянные тамбуры
  const canopyM = new THREE.MeshStandardMaterial({color: 0xeeeeea, roughness: .45}), steel = new THREE.MeshStandardMaterial({color: 0x9da2a6, metalness: .85, roughness: .3});
  for (const c of [cS, cN]) for (const s of [-1, 1]) { const z = s * (W / 2 + 3);
    add2(new RoundedBoxGeometry(16, .45, 6.5, 2, .15), canopyM, c, gy + 5.6, z);
    for (const dx of [-7, 7]) add2(new THREE.CylinderGeometry(.16, .16, 5.4, 12), steel, c + dx, gy + 2.7, s * (W / 2 + 5.6));
    add2(new THREE.BoxGeometry(6, 3.2, 2.2), M.glass, c, gy + 1.6, s * (W / 2 + 1.1)); bx(6.1, .12, 2.3, M.dark, c, gy + 3.2, s * (W / 2 + 1.1)); }
  // бассейн-зеркало вдоль фасада с внешней стороны (по v+)
  const poolZ = W / 2 + 13;
  bx(L - 6, .45, 4.4, new THREE.MeshStandardMaterial({color: 0x8d8a84, roughness: .6}), 0, gy, poolZ);
  const mirror = add2(new THREE.PlaneGeometry(L - 6.6, 3.8).rotateX(-Math.PI / 2), air(new THREE.MeshStandardMaterial({color: 0x0f2228, roughness: .02, metalness: .3}), 'faroPool', {
    normal: `{ vec2 q = vW.xz * 1.3; float t = uTime; vec3 wn = normalize(vec3(sin(q.x * 1.3 + t) * .02 + sin(q.y * 2.1 - t * .7) * .015, 1., cos(q.y * 1.7 + t * .8) * .02)); normal = normalize((viewMatrix * vec4(wn, 0.)).xyz); }`,
  }), 0, gy + .43, poolZ); mirror.castShadow = false;
  // деревья в кадках: два ряда вдоль длинных сторон площади
  const crownM = new THREE.MeshStandardMaterial({color: 0x47603a, roughness: .9}), trunkM = new THREE.MeshStandardMaterial({color: 0x4a3d32, roughness: 1});
  for (const s of [-1, 1]) for (let x = -PL / 2 + 6; x <= PL / 2 - 6; x += 9) { const z = s * (PW / 2 - 4); if (s > 0 && Math.abs(z - poolZ) < 4) continue;
    add2(uvBox(2.2, .7, 2.2, 1), new THREE.MeshStandardMaterial({color: 0x6f6d68, roughness: .7}), x, gy + .35, z); add2(new THREE.CylinderGeometry(.12, .18, 3.2, 8), trunkM, x, gy + 2.2, z);
    for (let k = 0; k < 6; k++) { const a = k * 1.05 + rnd(), r = .6 + rnd() * .6; const c = add2(new THREE.IcosahedronGeometry(1 + rnd() * .5, 1), crownM, x + Math.cos(a) * r, gy + 4.2 + rnd() * 1.2, z + Math.sin(a) * r); c.scale.set(1, .8, 1); } }
  // фонари и скамейки по периметру
  const lampM2 = new THREE.MeshStandardMaterial({color: 0xdddddd, emissive: 0xffd7a0, emissiveIntensity: 0});
  for (const s of [-1, 1]) for (let x = -PL / 2 + 10.5; x <= PL / 2 - 6; x += 18) { const z = s * (PW / 2 - 1.2);
    add2(new THREE.CylinderGeometry(.06, .09, 5.5, 8), steel, x, gy + 2.75, z); add2(new THREE.CylinderGeometry(.28, .2, .35, 14), lampM2, x, gy + 5.6, z).castShadow = false;
    bx(2, .08, .55, M.wood, x + 4.5, gy + .42, s * (PW / 2 - 6), 1.2); for (const dx of [-.8, .8]) bx(.08, .42, .5, M.dark, x + 4.5 + dx, gy, s * (PW / 2 - 6)); }
  // прохожие по периметру площади
  const NPF = 70, pBody = mergeGeometries([new THREE.CapsuleGeometry(.16, .42, 3, 10).scale(1, 1, 1.45).translate(0, 1.17, 0), ...[-1, 1].map(k => new THREE.CapsuleGeometry(.05, .55, 2, 6).translate(0, 1.12, k * .25))]);
  const pHead = new THREE.SphereGeometry(.11, 12, 10).scale(.9, 1.1, .9).translate(0, 1.7, 0), pLeg = mergeGeometries([-1, 1].map(k => new THREE.CylinderGeometry(.075, .06, .86, 8).translate(0, .43, k * .1)));
  const fb = new THREE.InstancedMesh(pBody, new THREE.MeshStandardMaterial({roughness: .9}), NPF), fhd = new THREE.InstancedMesh(pHead, new THREE.MeshStandardMaterial({roughness: .7}), NPF), fl = new THREE.InstancedMesh(pLeg, new THREE.MeshStandardMaterial({color: 0x23262d, roughness: .9}), NPF);
  const shirts = [0xe8e6e0, 0x2b2f3a, 0x8b2f2f, 0x75aadb, 0x3d5a3f, 0xc9a46a, 0x1c1c1c, 0x9aa3ad], skins = [0xc89f7d, 0x8d5e3c, 0xe0b899, 0x6b4630], pc = new THREE.Color(), fw = [];
  for (let i = 0; i < NPF; i++) { fw.push({p: rnd(), v: (rnd() < .5 ? -1 : 1) * (1 + rnd() * .5), off: (rnd() - .5) * 5, stand: rnd() < .2}); fb.setColorAt(i, pc.setHex(shirts[i % 8])); fhd.setColorAt(i, pc.setHex(skins[(i * 3) % 4])); }
  fb.castShadow = fl.castShadow = true; fg.add(fb, fhd, fl);
  const per = 2 * (PL - 10 + PW - 10), om = new THREE.Matrix4(), oq = new THREE.Quaternion(), op = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const ringAt = (d, off) => { d = ((d % per) + per) % per; const a = PL - 10, bb = PW - 10, hx = a / 2 - 2.5 - off, hz = bb / 2 - 2.5 - off;
    if (d < a) return [-a / 2 + d, -hz, 0]; d -= a; if (d < bb) return [hx, -bb / 2 + d, Math.PI / 2]; d -= bb; if (d < a) return [a / 2 - d, hz, Math.PI]; d -= a; return [-hx, bb / 2 - d, -Math.PI / 2]; };
  penthouse.life = (dt, t) => { for (let i = 0; i < NPF; i++) { const w = fw[i]; if (!w.stand) w.p += w.v * dt / per; const [x, z, ry] = ringAt(w.p * per, w.off);
      op.set(x, gy + (w.stand ? 0 : Math.abs(Math.sin(t * 7 + i)) * .03), z); oq.setFromAxisAngle(UP, -ry + (w.v < 0 ? Math.PI : 0)); om.compose(op, oq, one); fb.setMatrixAt(i, om); fhd.setMatrixAt(i, om); fl.setMatrixAt(i, om); }
    fb.instanceMatrix.needsUpdate = fhd.instanceMatrix.needsUpdate = fl.instanceMatrix.needsUpdate = true; };
  penthouse.life(0, 0);
  const night0 = penthouse.night; penthouse.night = n => { night0(n); lampM2.emissiveIntensity = n * 4; };
  penthouse.orbitTarget = faro.position.clone().setY(faro.position.y + 85);
  // ---------- ночь El Faro: списки огней и пятен в мировых координатах (строятся помощниками ночи ниже по файлу) ----------
  { faro.updateMatrixWorld(true); const V3 = THREE.Vector3, F = (x, y, z) => fg.localToWorld(new V3(x, y, z)), glow = [], pools = [];
    for (const s of [-1, 1]) for (let x = -PL / 2 + 10.5; x <= PL / 2 - 6; x += 18) { const z = s * (PW / 2 - 1.2); glow.push({p: F(x, gy + 5.65, z), c: 0xffd7a0, s: 1}); pools.push({p: F(x, gy + .1, z), r: 9, h: 5.5, c: 0xffbf7a, s: .45}); }
    for (const c of [cS, cN]) for (const s of [-1, 1]) { const z = s * (W / 2 + 3);
      for (const dx of [-5.5, -1.8, 1.8, 5.5]) for (const dz of [-1.6, 1.6]) glow.push({p: F(c + dx, gy + 5.32, z + dz), c: 0xfff4e2, s: .32});
      pools.push({p: F(c, gy + .1, z), r: 9, h: 5, c: 0xfff0dc, s: .55, sx: 1.6}); pools.push({p: F(c, gy + .1, s * (W / 2 + 1.1)), r: 5, h: 2, c: 0xffd9a8, s: .5}); }
    for (let x = -(L - 8) / 2; x <= (L - 8) / 2; x += 4) glow.push({p: F(x, gy + .5, poolZ + (x % 8 ? 1.7 : -1.7)), c: 0x6fe8ff, s: .35});
    pools.push({p: F(0, gy + .1, poolZ), r: 7, h: 3, c: 0x3fc8ff, s: .35, sx: (L - 6) / 14});
    for (const s of [-1, 1]) for (let x = -PL / 2 + 6; x <= PL / 2 - 6; x += 9) { const z = s * (PW / 2 - 4); if (s > 0 && Math.abs(z - poolZ) < 4) continue;
      glow.push({p: F(x + .9, gy + .8, z), c: 0xfff0c0, s: .35}); pools.push({p: F(x, gy + .1, z), r: 3.5, h: 1, c: 0xffe2a8, s: .5}); }
    // подсветка основания башен и светодиодная лента по кромке короны; авиаогни на углах
    for (const [c, top] of [[cS, 154], [cN, py0]]) { const ol = outline(c, len + 1.6, W + 1.6), olT = outline(c, len + .9, W + .9);
      for (let i = 0; i < ol.length; i++) { const a = ol[i], b2 = ol[(i + 1) % ol.length], n = Math.max(1, Math.round(a.distanceTo(b2) / 7));
        for (let k = 0; k < n; k++) { const p = a.clone().lerp(b2, k / n); glow.push({p: faro.localToWorld(p.clone().setY(gy + .35)), c: 0xfff6ea, s: .5}); }
        const t0 = olT[i], t1 = olT[(i + 1) % olT.length], m = Math.max(1, Math.round(t0.distanceTo(t1) / 2));
        for (let k = 0; k < m; k++) glow.push({p: faro.localToWorld(t0.clone().lerp(t1, k / m).setY(top + .9)), c: 0xdfeaff, s: .38}); }
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) glow.push({p: faro.localToWorld(u.clone().multiplyScalar(c + sx * (len / 2 - 3)).add(v.clone().multiplyScalar(sz * (W / 2 - 3))).setY(top + 6.5)), c: 0xff2a14, s: .9, k: 1}); }
    const jw = new V3(); cool.getWorldPosition(jw); glow.push({p: jw.clone().setY(jw.y - .6), c: 0x7fe9ff, s: 1.1}); const ww = new V3(); warm.getWorldPosition(ww); glow.push({p: ww, c: 0xffcf8f, s: 1.6});
    penthouse.nl = {glow, pools};
    const mm = mirror.material; mm.emissive = new THREE.Color(0x0d5a6a); mm.emissiveIntensity = 0;
    const night1 = penthouse.night; penthouse.night = n => { night1(n); mm.emissiveIntensity = n * .7; }; }
  // мировые точки для пролёта
  const W2 = p => p.clone().add(faro.position);
  penthouse.terrace = W2(u.clone().multiplyScalar(cN).add(v.clone().multiplyScalar(W / 2 - tw / 2)).setY(py0));
  penthouse.tub = W2(u.clone().multiplyScalar(jU).add(v.clone().multiplyScalar(jV)).setY(py0 + .7));
  penthouse.ends = [W2(u.clone().multiplyScalar(cN + len / 2).add(v.clone().multiplyScalar(W / 2 - tw / 2)).setY(py0)), W2(u.clone().multiplyScalar(cN - len / 2).add(v.clone().multiplyScalar(W / 2 - tw / 2)).setY(py0))];
  penthouse.top = W2(new THREE.Vector3(0, 160, 0)); penthouse.len = len; penthouse.out = v.clone();
  scene.add(faro);
}

// ---------- деревья (парки плана), баки на крышах, машины — реконструкция ----------
{
  const tr = new Uint16Array(treeB), n = tr.length / 2;
  const crownG = new THREE.IcosahedronGeometry(1, 2); { const p = crownG.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = .78 + .35 * Math.abs(Math.sin(x * 5.1 + y * 3.7) * Math.cos(z * 4.3 + x)); p.setXYZ(i, x * k, y * k * .8, z * k); } crownG.computeVertexNormals(); }
  const trunkG = new THREE.CylinderGeometry(.14, .24, 1, 6).translate(0, .5, 0);
  const leaf = air(new THREE.MeshStandardMaterial({roughness: .95}), 'leaf', {albedo: '{ diffuseColor.rgb *= .75 + .5 * vnoise(vW.xz * 1.7 + vW.y * 2.); }'});
  const crowns = new THREE.InstancedMesh(crownG, leaf, n), trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({color: 0x3a2f27, roughness: 1}), n);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color(); let k = 0;
  const greens = [0x2b3f17, 0x34481d, 0x253a16, 0x3d4f22, 0x2f4419];
  for (let i = 0; i < n; i++) {
    const ux = tr[2 * i] / 65535 * tw * 4096, uy = tr[2 * i + 1] / 65535 * th * 4096;
    const g = unitGround(ux, uy), p = unitWorld(ux, uy, g, new THREE.Vector3()); if (p.distanceTo(ob.base) < 12) continue;
    const r = Math.sin(i * 12.9898) * 43758.5453 % 1, s = 2.2 + 2.6 * Math.abs(r), hgt = s * 1.7 + 1.5;
    q.setFromAxisAngle(UP, i * 2.4);
    M.compose(new THREE.Vector3(p.x, p.y + hgt, p.z), q, new THREE.Vector3(s, s, s)); crowns.setMatrixAt(k, M);
    M.compose(p, q, new THREE.Vector3(s * .6, hgt, s * .6)); trunks.setMatrixAt(k, M);
    // жакаранды цветут в ноябре–декабре
    crowns.setColorAt(k, Math.abs(r) > .94 ? col.setHex(0x6a5a8e) : col.setHex(greens[i % 5])); k++;
  }
  crowns.count = trunks.count = k; crowns.castShadow = trunks.castShadow = true; crowns.receiveShadow = true;
  scene.add(crowns, trunks); recon.push(crowns, trunks); stats.trees = k;

  // чёрные баки для воды (типичны для крыш Буэнос-Айреса) и блоки кондиционеров
  const tankG = new THREE.CylinderGeometry(.8, .8, 1.6, 12).translate(0, .8, 0), acG = new THREE.BoxGeometry(1.2, .9, .8).translate(0, .45, 0);
  const tanks = new THREE.InstancedMesh(tankG, new THREE.MeshStandardMaterial({color: 0x161616, roughness: .55}), roofs.length * 2);
  const acs = new THREE.InstancedMesh(acG, new THREE.MeshStandardMaterial({color: 0xb8b8b2, roughness: .5}), roofs.length * 3);
  let nt = 0, na = 0;
  for (const r of roofs) {
    const m = Math.min(r.r * .35, 6);
    for (let j = 0; j < (r.seed > .5 ? 2 : 1); j++) { M.makeTranslation(r.c.x + (r.seed - .5) * m + j * 1.9, r.c.y, r.c.z + (fract(r.seed * 7) - .5) * m); tanks.setMatrixAt(nt++, M); }
    for (let j = 0; j < 3; j++) { if (fract(r.seed * (j + 3) * 5.3) < .4) continue; q.setFromAxisAngle(UP, r.seed * 6); M.compose(new THREE.Vector3(r.c.x + (fract(r.seed * (j + 11)) - .5) * m * 1.6, r.c.y, r.c.z + (fract(r.seed * (j + 17)) - .5) * m * 1.6), q, new THREE.Vector3(1, 1, 1)); acs.setMatrixAt(na++, M); }
  }
  tanks.count = nt; acs.count = na; tanks.castShadow = acs.castShadow = true; scene.add(tanks, acs); recon.push(tanks, acs); stats.tanks = nt;
}
function fract(x) { return x - Math.floor(x); }

// машины: движение по правой стороне широких улиц; такси Буэнос-Айреса — чёрные с жёлтой крышей
const traffic = [];
// кузов со скруглением, покатая кабина, колёса, фары и стоп-сигналы — отдельные инстансы
const bodyG = new RoundedBoxGeometry(4.3, .8, 1.8, 2, .22).translate(0, .62, 0), cabG = (() => { const g = new THREE.BoxGeometry(2.3, .6, 1.64), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setXYZ(i, p.getX(i) * .74 - .1, p.getY(i), p.getZ(i) * .9); g.computeVertexNormals(); return g.translate(-.25, 1.31, 0); })();
const wheelG = mergeGeometries([[1.35, .82], [1.35, -.82], [-1.35, .82], [-1.35, -.82]].map(([x, z]) => new THREE.CylinderGeometry(.34, .34, .24, 14).rotateX(Math.PI / 2).translate(x, .34, z)));
const headLG = mergeGeometries([-.6, .6].map(z => new THREE.BoxGeometry(.06, .14, .32).translate(2.14, .78, z))), tailLG = mergeGeometries([-.65, .65].map(z => new THREE.BoxGeometry(.06, .12, .28).translate(-2.14, .8, z)));
const headM = new THREE.MeshStandardMaterial({color: 0xeeeeee, emissive: 0xfff1d0, emissiveIntensity: 0}), tailM = new THREE.MeshStandardMaterial({color: 0x550000, emissive: 0xff1a0a, emissiveIntensity: .3});
const NC = 1100, bodies = new THREE.InstancedMesh(bodyG, new THREE.MeshStandardMaterial({roughness: .35, metalness: .4}), NC), cabs = new THREE.InstancedMesh(cabG, new THREE.MeshStandardMaterial({roughness: .2, metalness: .3}), NC);
const wheels = new THREE.InstancedMesh(wheelG, new THREE.MeshStandardMaterial({color: 0x111111, roughness: .8}), NC), heads = new THREE.InstancedMesh(headLG, headM, NC), tails = new THREE.InstancedMesh(tailLG, tailM, NC);
{
  const lines = roads.filter(r => r.w >= 7 && r.pts.length > 1 && r.pts[0].distanceTo(obW0) < 1800).map(r => { const cum = [0]; for (let i = 1; i < r.pts.length; i++) cum.push(cum[i - 1] + r.pts[i].distanceTo(r.pts[i - 1])); return {...r, cum, L: cum.at(-1)}; }).filter(r => r.L > 40);
  const total = lines.reduce((s, r) => s + r.L, 0), col = new THREE.Color();
  const paints = [0xe9e9e6, 0xb9bcbf, 0x2a2c30, 0x8c1d1d, 0x24406b, 0x6d6f72, 0xf2f2ef];
  for (let i = 0; i < NC; i++) {
    let x = Math.random() * total, li = 0; while (x > lines[li].L) { x -= lines[li].L; li++; }
    const taxi = Math.random() < .3, dir = Math.random() < .5 ? 1 : -1;
    traffic.push({l: lines[li], s: x, v: (7 + Math.random() * 7) * dir, lane: .3 + Math.random() * .3});
    bodies.setColorAt(i, taxi ? col.setHex(0x111111) : col.setHex(paints[i % paints.length])); cabs.setColorAt(i, taxi ? col.setHex(0xe7b416) : col.setHex(0x0c0f12));
  }
  bodies.castShadow = true; scene.add(bodies, cabs, wheels, heads, tails); recon.push(bodies, cabs, wheels, heads, tails); stats.cars = NC;
}
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpP = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);
function moveCars(dt) {
  for (let i = 0; i < traffic.length; i++) {
    const c = traffic[i], l = c.l; c.s += c.v * dt; if (c.s > l.L) c.s -= l.L; if (c.s < 0) c.s += l.L;
    let j = 1; while (j < l.cum.length - 1 && l.cum[j] < c.s) j++;
    const a = l.pts[j - 1], b = l.pts[j], f = (c.s - l.cum[j - 1]) / Math.max(l.cum[j] - l.cum[j - 1], 1e-3);
    const dx = (b.x - a.x) * Math.sign(c.v), dz = (b.z - a.z) * Math.sign(c.v), dl = Math.hypot(dx, dz) || 1;
    tmpP.lerpVectors(a, b, f); tmpP.x += -dz / dl * l.w * c.lane; tmpP.z += dx / dl * l.w * c.lane;
    tmpQ.setFromAxisAngle(UP, Math.atan2(-dz, dx)); tmpM.compose(tmpP, tmpQ, ONE);
    obNight.cars?.(i, tmpP, dx / dl, dz / dl);
    bodies.setMatrixAt(i, tmpM); cabs.setMatrixAt(i, tmpM); wheels.setMatrixAt(i, tmpM); heads.setMatrixAt(i, tmpM); tails.setMatrixAt(i, tmpM);
  }
  obNight.carsDone?.();
  bodies.instanceMatrix.needsUpdate = cabs.instanceMatrix.needsUpdate = wheels.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = tails.instanceMatrix.needsUpdate = true;
}

// ---------- ночные огни: ореолы (точки, размер в метрах) и световые пятна на земле (аддитивные квады) ----------
// kind: 0 ровный, 1 мигающий авиаогонь, 2 мерцающая гирлянда, 3 красный светофора, 4 зелёный светофора (фаза uCyc по циклу 40 с)
const glowU = {uScale: {value: 600}, uCyc: {value: 0}};
function makeGlow(list, dynamic = false) {
  const n = list.length, P = new Float32Array(n * 3), C = new Float32Array(n * 3), S = new Float32Array(n), K = new Float32Array(n);
  list.forEach((g, i) => { P.set([g.p.x, g.p.y, g.p.z], i * 3); const c = new THREE.Color(g.c); C.set([c.r, c.g, c.b], i * 3); S[i] = g.s; K[i] = g.k || 0; });
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(P, 3)); pg.setAttribute('color', new THREE.BufferAttribute(C, 3)); pg.setAttribute('size', new THREE.BufferAttribute(S, 1)); pg.setAttribute('kind', new THREE.BufferAttribute(K, 1));
  if (dynamic) pg.attributes.position.setUsage(THREE.DynamicDrawUsage);
  const pts = new THREE.Points(pg, new THREE.ShaderMaterial({uniforms: {uNight: U.uNight, uTime: U.uTime, ...glowU}, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 color; attribute float size; attribute float kind; uniform float uNight, uTime, uScale, uCyc; varying vec3 vC; varying float vA;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv;
  float bl = (kind > .5 && kind < 1.5) ? step(.8, fract(uTime * .75 + position.x * .0131)) : 1.;
  float tw = (kind > 1.5 && kind < 2.5) ? .7 + .3 * sin(uTime * 2.3 + position.x * 1.7 + position.z * .9) : 1.;
  float tl = kind > 3.5 ? 1. - step(22., uCyc) : kind > 2.5 ? step(22., uCyc) : 1.;
  vA = (kind > 2.5 ? max(uNight, .35) : uNight) * bl * tw * tl; vC = color; gl_PointSize = vA < .01 ? 0. : clamp(size * 2.6 * uScale / -mv.z, 2., 110.);
#include <logdepthbuf_vertex>
}`,
    fragmentShader: `varying vec3 vC; varying float vA;
#include <logdepthbuf_pars_fragment>
void main() {
#include <logdepthbuf_fragment>
  vec2 q = gl_PointCoord * 2. - 1.; float r2 = dot(q, q); if (r2 > 1.) discard;
  float a = exp(-r2 * 16.) * 2.2 + exp(-r2 * 4.) * .55 + exp(-r2 * 1.3) * .14; gl_FragColor = vec4(vC * a * vA, 1.); }`}));
  pts.frustumCulled = false; pts.renderOrder = 5; return pts;
}
// световые пятна: квад на земле, яркость как от точечного источника на высоте h (r — радиус квада, м)
const poolMat = new THREE.ShaderMaterial({uniforms: {uNight: U.uNight}, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute vec4 aPool; varying vec2 vQ; varying vec4 vP;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() { vQ = position.xz * 2.; vP = aPool; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
#include <logdepthbuf_vertex>
}`,
  fragmentShader: `uniform float uNight; varying vec2 vQ; varying vec4 vP;
#include <logdepthbuf_pars_fragment>
void main() {
#include <logdepthbuf_fragment>
  float r = length(vQ), k = vP.w; // vP.rgb — цвет×сила, w — отношение высоты источника к радиусу
  float a = pow(1. / (1. + r * r / (k * k)), 1.5) * (1. - smoothstep(.75, 1., r)); gl_FragColor = vec4(vP.rgb * a * uNight, 1.); }`});
function makePools(list) { // list: {p, r, c, s, h, sx?} — sx растягивает пятно вдоль направления d
  const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), A = new Float32Array(list.length * 4), im = new THREE.InstancedMesh(g, poolMat, Math.max(list.length, 1)), o = new THREE.Object3D();
  list.forEach((q, i) => { const c = new THREE.Color(q.c).multiplyScalar(q.s); A.set([c.r, c.g, c.b, q.h / q.r], i * 4); o.position.copy(q.p); o.rotation.set(0, q.ry || 0, 0); o.scale.set(2 * q.r * (q.sx || 1), 1, 2 * q.r); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
  g.setAttribute('aPool', new THREE.InstancedBufferAttribute(A, 4)); im.count = list.length; im.frustumCulled = false; im.renderOrder = 3; return im;
}

// ---------- окружение Обелиска: постамент, ограда, громоотвод, площадь, фонари, люди (реконструкция) ----------
const obLife = {t: 0};
{
  const base = ob.base, ax = avDir.clone(), ay = new THREE.Vector3(-ax.z, 0, ax.x);
  const og = new THREE.Group(); og.position.copy(base); og.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(ax, UP, ay)); scene.add(og); recon.push(og);
  const toWorld = (x, z) => base.clone().addScaledVector(ax, x).addScaledVector(ay, z);
  const gy = (x, z) => { const p = toWorld(x, z), ll = worldLL(p); return geo(ll.lat, ll.lon, heightLL(ll.lat, ll.lon)).y - base.y; };
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const tex = (w, h, draw, rep) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (rep) t.repeat.set(rep, rep); return t; };
  const speck = (g, w, h, n, a) => { for (let i = 0; i < n; i++) { const k = rnd() < .5 ? 0 : 255; g.fillStyle = `rgba(${k},${k},${k},${rnd() * a})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); } };
  // светлая плитка площади (как на кадрах Obelisco-4K): плиты 0,6×0,6 м со швами и пятнами
  const paveT = tex(512, 512, (g, w, h) => { const n = 8, s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const k = 178 + rnd() * 26; g.fillStyle = `rgb(${k},${k - 8},${k - 22})`; g.fillRect(i * s, j * s, s, s); }
    speck(g, w, h, 5000, .1); g.strokeStyle = 'rgba(70,62,52,.55)'; g.lineWidth = 2;
    for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, h); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke(); }
    for (let i = 0; i < 14; i++) { const r = 10 + rnd() * 40; const gr = g.createRadialGradient(0, 0, 0, 0, 0, r); gr.addColorStop(0, 'rgba(60,50,40,.12)'); gr.addColorStop(1, 'rgba(60,50,40,0)'); g.save(); g.translate(rnd() * w, rnd() * h); g.fillStyle = gr; g.fillRect(-r, -r, 2 * r, 2 * r); g.restore(); } });
  const graniteT = tex(256, 256, (g, w, h) => { g.fillStyle = '#9c968c'; g.fillRect(0, 0, w, h); speck(g, w, h, 9000, .25); g.strokeStyle = 'rgba(40,38,34,.5)'; g.lineWidth = 2; for (const p of [0, 128]) { g.beginPath(); g.moveTo(p, 0); g.lineTo(p, h); g.moveTo(0, p); g.lineTo(w, p); g.stroke(); } });
  const pave = new THREE.MeshStandardMaterial({map: paveT, roughness: .82}), granite = new THREE.MeshStandardMaterial({map: graniteT, roughness: .6});
  const iron = new THREE.MeshStandardMaterial({color: 0x15171a, metalness: .7, roughness: .45}), bronze = new THREE.MeshStandardMaterial({color: 0x5b4a33, metalness: .8, roughness: .4});
  const add = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; og.add(m); return m; };
  const uvB = (w, h, d, t) => { const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, s = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * s[f][0] / t, uv.getY(i) * s[f][1] / t); } return g; };
  // площадь: эллипс 30×19 м по оси проспекта, повторяет рельеф, на 0,22 м выше асфальта
  { const g = new THREE.CircleGeometry(1, 96, 0, Math.PI * 2), p = g.attributes.position, uv = g.attributes.uv;
    g.rotateX(-Math.PI / 2);
    for (let i = 0; i < p.count; i++) { const x = p.getX(i) * 30, z = p.getZ(i) * 19; p.setXYZ(i, x, gy(x, z) + .22, z); uv.setXY(i, x / 4.8, z / 4.8); }
    g.computeVertexNormals(); const m = add(g, pave, 0, 0, 0); m.castShadow = false;
    // бордюр
    const k = new THREE.TorusGeometry(1, .12, 6, 96); k.rotateX(Math.PI / 2); const kp = k.attributes.position;
    for (let i = 0; i < kp.count; i++) { const x = kp.getX(i), z = kp.getZ(i), r = Math.hypot(x, z), ux = x / r, uz = z / r, ex = ux * 30 + (x - ux), ez = uz * 19 + (z - uz); kp.setXYZ(i, ex, gy(ex, ez) + .12 + kp.getY(i), ez); }
    k.computeVertexNormals(); add(k, granite, 0, 0, 0).castShadow = false; }
  // постамент в две ступени из гранита; дверь с наличником и бронзовой доской на западной грани
  add(uvB(10.6, .55, 10.6, 1.2), granite, 0, .22 + .27, 0); add(uvB(8.6, .45, 8.6, 1.2), granite, 0, .77 + .22, 0);
  const sl = (6.8 - 3.5) / 2 / 63.5, faceX = y => -(3.4 - sl * (y + 1));
  add(uvB(.25, 3.2, 1.9, 1), granite, faceX(2) - .1, 1.2 + 1.6, 0); add(uvB(.06, 2.6, 1.3, 1), new THREE.MeshStandardMaterial({color: 0x2a221b, roughness: .7}), faceX(2) - .24, 1.2 + 1.3, 0);
  add(uvB(.05, .5, .9, 1), bronze, faceX(4.4) - .05, 4.4, 0);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(.6, .9, .05), bronze, 0, 2.6, s * (3.4 - sl * 3.6) * 1.0 + s * .04); // памятные доски по бокам
  // громоотвод и сигнальный огонь на вершине
  add(new THREE.CylinderGeometry(.03, .05, 2.4, 8), iron, 0, 67.5 + 1.1, 0);
  const beacon = new THREE.MeshStandardMaterial({color: 0x330000, emissive: 0xff2010, emissiveIntensity: 0}); add(new THREE.SphereGeometry(.12, 12, 8), beacon, 0, 66.2, 3.5 / 2 * .35 + .02).castShadow = false;
  // невысокая чугунная ограда вокруг постамента
  { const r = 9, n = 72, post = new THREE.InstancedMesh(new THREE.BoxGeometry(.06, 1.1, .06), iron, n * 4), o = new THREE.Object3D(); let k = 0;
    for (let i = 0; i < n * 4; i++) { const a = i / (n * 4) * Math.PI * 2; o.position.set(Math.cos(a) * r, gy(Math.cos(a) * r, Math.sin(a) * r) + .22 + .55, Math.sin(a) * r); o.updateMatrix(); post.setMatrixAt(k++, o.matrix); }
    post.castShadow = true; og.add(post);
    for (const y of [.35, 1.05]) { const t = new THREE.TorusGeometry(r, .03, 5, 128); t.rotateX(Math.PI / 2); add(t, iron, 0, y + .22, 0).castShadow = false; } }
  // скамейки по эллипсу
  for (let i = 0; i < 8; i++) { const a = (i + .5) / 8 * Math.PI * 2, x = Math.cos(a) * 20, z = Math.sin(a) * 12.5, ry = -a + Math.PI / 2, y = gy(x, z) + .22;
    add(uvB(1.9, .08, .5, 1), new THREE.MeshStandardMaterial({color: 0x6b4a2e, roughness: .8}), x, y + .45, z, ry);
    for (const s of [-.8, .8]) add(new THREE.BoxGeometry(.08, .45, .45), iron, x + Math.cos(ry) * s, y + .22, z - Math.sin(ry) * s, ry); }
  // фонари вдоль широких улиц в 700 м от Обелиска: опора 9 м, консоль, светильник
  const lamps = [];
  for (const r of roads) if (r.w >= 10) { let acc = 17;
    for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], b = r.pts[i], L = a.distanceTo(b); if (a.distanceTo(base) > 700) { acc = 17; continue; }
      const d = new THREE.Vector3().subVectors(b, a).setY(0).normalize(), side = new THREE.Vector3(-d.z, 0, d.x);
      while (acc < L) { const p = a.clone().lerp(b, acc / L); for (const s of [-1, 1]) { const q = p.clone().addScaledVector(side, s * (r.w / 2 + .8)); if (q.distanceTo(base) > 32) lamps.push([q, Math.atan2(side.z * s, -side.x * s) ]); } acc += 34; }
      acc -= L; } }
  const NL = Math.min(lamps.length, 1600), lampMat = new THREE.MeshStandardMaterial({color: 0xdddddd, emissive: 0xffd7a0, emissiveIntensity: 0});
  const poleG = new THREE.CylinderGeometry(.07, .12, 9, 8).translate(0, 4.5, 0), armG = new THREE.BoxGeometry(1.8, .08, .08).translate(.9, 8.9, 0), headG = new THREE.BoxGeometry(.7, .14, .32).translate(1.75, 8.85, 0);
  const poles = new THREE.InstancedMesh(poleG, iron, NL), arms = new THREE.InstancedMesh(armG, iron, NL), heads = new THREE.InstancedMesh(headG, lampMat, NL), o = new THREE.Object3D();
  for (let i = 0; i < NL; i++) { const [q, ry] = lamps[i]; o.position.copy(q); o.position.y -= .1; o.quaternion.setFromAxisAngle(UP, ry); o.updateMatrix(); poles.setMatrixAt(i, o.matrix); arms.setMatrixAt(i, o.matrix); heads.setMatrixAt(i, o.matrix); }
  poles.castShadow = arms.castShadow = true; scene.add(poles, arms, heads); recon.push(poles, arms, heads); stats.lamps = NL; obLife.lamps = lamps.slice(0, NL);
  // прохожие: одежда, голова, тень; ходят по кольцам вокруг Обелиска
  const NP = 90, bodyG = mergeGeometries([new THREE.CapsuleGeometry(.16, .42, 3, 10).scale(1, 1, 1.45).translate(0, 1.17, 0), ...[-1, 1].map(k => new THREE.CapsuleGeometry(.05, .55, 2, 6).translate(0, 1.12, k * .25))]), headG2 = new THREE.SphereGeometry(.11, 12, 10).scale(.9, 1.1, .9).translate(0, 1.7, 0), legG = mergeGeometries([-1, 1].map(k => new THREE.CylinderGeometry(.075, .06, .86, 8).translate(0, .43, k * .1)));
  const people = new THREE.InstancedMesh(bodyG, new THREE.MeshStandardMaterial({roughness: .9}), NP), headsP = new THREE.InstancedMesh(headG2, new THREE.MeshStandardMaterial({roughness: .7}), NP), legs = new THREE.InstancedMesh(legG, new THREE.MeshStandardMaterial({color: 0x23262d, roughness: .9}), NP);
  const shirts = [0xe8e6e0, 0x2b2f3a, 0x8b2f2f, 0x75aadb, 0x3d5a3f, 0xc9a46a, 0x1c1c1c, 0x9aa3ad], skins = [0xc89f7d, 0x8d5e3c, 0xe0b899, 0x6b4630], col = new THREE.Color();
  const walkers = [];
  for (let i = 0; i < NP; i++) { const ring = 11 + rnd() * 8; walkers.push({r: ring, a: rnd() * 6.283, w: (rnd() < .5 ? -1 : 1) * (1.1 + rnd() * .5) / ring, stand: rnd() < .25, ph: rnd() * 6});
    people.setColorAt(i, col.setHex(shirts[i % shirts.length])); headsP.setColorAt(i, col.setHex(skins[(i * 7) % skins.length])); }
  people.castShadow = legs.castShadow = true; og.add(people, headsP, legs);
  const pm = new THREE.Matrix4(), pq = new THREE.Quaternion(), pp = new THREE.Vector3(), ps = new THREE.Vector3(1, 1, 1);
  obLife.move = dt => {
    for (let i = 0; i < NP; i++) { const w = walkers[i]; if (!w.stand) w.a += w.w * dt;
      const x = Math.cos(w.a) * w.r * 1.45, z = Math.sin(w.a) * w.r * .92, bob = w.stand ? 0 : Math.abs(Math.sin(obLife.t * 7 + w.ph)) * .03;
      pp.set(x, gy0(x, z) + .22 + bob, z); pq.setFromAxisAngle(UP, -w.a - Math.sign(w.w) * Math.PI / 2); pm.compose(pp, pq, ps);
      people.setMatrixAt(i, pm); headsP.setMatrixAt(i, pm); legs.setMatrixAt(i, pm); }
    people.instanceMatrix.needsUpdate = headsP.instanceMatrix.needsUpdate = legs.instanceMatrix.needsUpdate = true; };
  // высоты для прохожих считаем один раз по сетке 1 м
  const hc = new Map(), gy0 = (x, z) => { const k = Math.round(x) * 1000 + Math.round(z); let v = hc.get(k); if (v === undefined) { v = gy(Math.round(x), Math.round(z)); hc.set(k, v); } return v; };
  obLife.night = v => { lampMat.emissiveIntensity = v * 4; beacon.emissiveIntensity = v * (Math.sin(obLife.t * 3) > 0 ? 6 : .4) + .3; };
  obLife.move(0);
}

// ---------- Авенида 9 де Хулио: ось по боковым улицам OSM, Metrobus, переходы, светофоры (реконструкция) ----------
const avenueFx = {buses: null, lights: null, t: 0};
{
  const o = obW0, ax = avDir.clone(), ay = new THREE.Vector3(-ax.z, 0, ax.x), A0 = -1250, A1 = 1550;
  const rel = p => { const x = p.x - o.x, z = p.z - o.z; return [x * ax.x + z * ax.z, x * ay.x + z * ay.z]; };
  // ось: середина между боковыми улицами (ширина 7–8 м) в окнах по 250 м, затем прямая МНК
  const bins = new Map();
  for (const r of roads) if (r.w === 7 || r.w === 8) for (let i = 1; i < r.pts.length; i++) {
    const a = r.pts[i - 1], c = r.pts[i], L = a.distanceTo(c); if (L < 1) continue;
    if (Math.abs(((c.x - a.x) * ax.x + (c.z - a.z) * ax.z) / L) < .96) continue;
    const [al, pe] = rel(a.clone().add(c).multiplyScalar(.5)); if (al < A0 || al > A1 || Math.abs(pe) > 90) continue;
    const k = Math.round(al / 250); const v = bins.get(k) || [1e9, -1e9]; v[0] = Math.min(v[0], pe); v[1] = Math.max(v[1], pe); bins.set(k, v);
  }
  let sx = 0, sy = 0, sxx = 0, sxy = 0, n = 0;
  for (const [k, [lo, hi]] of bins) if (lo < -30 && hi > 30 && hi - lo < 140) { const x = k * 250, y = (lo + hi) / 2; sx += x; sy += y; sxx += x * x; sxy += x * y; n++; }
  const slope = n > 2 ? (n * sxy - sx * sy) / (n * sxx - sx * sx) : 0, icpt = n > 2 ? (sy - slope * sx) / n : 0;
  const cen = al => icpt + slope * al; avenueFx.axis = {n, slope, icpt};
  const P = (al, pe, h = 0, v = new THREE.Vector3()) => { const w = o.clone().addScaledVector(ax, al).addScaledVector(ay, pe + cen(al)), ll = worldLL(w); return geo(ll.lat, ll.lon, heightLL(ll.lat, ll.lon) + h, v); };
  avenueFx.P = P; avenueFx.range = [A0, A1];
  const dirA = new THREE.Vector3().subVectors(P(100, 0), P(-100, 0)).setY(0).normalize(), sideA = new THREE.Vector3(-dirA.z, 0, dirA.x);
  const basisQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(dirA, UP, sideA));
  const grp = new THREE.Group(); scene.add(grp); recon.push(grp);
  const conc = new THREE.MeshStandardMaterial({color: 0x9c9a94, roughness: .8}), white = new THREE.MeshStandardMaterial({color: 0xf1f1ee, roughness: .45});
  const steel = new THREE.MeshStandardMaterial({color: 0x8f969b, metalness: .8, roughness: .3}), dark = new THREE.MeshStandardMaterial({color: 0x1d2024, metalness: .5, roughness: .45});
  const glassA = new THREE.MeshPhysicalMaterial({color: 0xc5dbe0, roughness: .05, transparent: true, opacity: .3, side: THREE.DoubleSide, depthWrite: false});
  // коридор Metrobus по оси: две полосы по 3,6 м с жёлтыми краями и островок 3,2 м между ними
  const gap = 60, strip = (pe0, pe1, h, matFn) => { const p = [], f = [], idx = []; let vi = 0, s = 0;
    for (let al = A0; al <= A1; al += 10) { if (Math.abs(al) < gap) { vi = 0; continue; }
      const a = P(al, pe0, h), b = P(al, pe1, h); p.push(a.x, a.y, a.z, b.x, b.y, b.z); f.push(al, 0, al, 1);
      if (vi > 0 && Math.abs(al - 10) >= gap) idx.push(p.length / 3 - 4, p.length / 3 - 3, p.length / 3 - 2, p.length / 3 - 3, p.length / 3 - 1, p.length / 3 - 2); vi++; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aS', new THREE.Float32BufferAttribute(f, 2)); g.setIndex(idx); g.computeVertexNormals();
    for (let i = 0; i < g.attributes.normal.count; i++) if (g.attributes.normal.getY(i) < 0) g.attributes.normal.setXYZ(i, 0, 1, 0);
    const m = new THREE.Mesh(g, matFn); m.receiveShadow = true; grp.add(m); return m; };
  const busLane = air(new THREE.MeshStandardMaterial({roughness: .85, side: THREE.DoubleSide}), 'metrobus', {
    head: 'attribute vec2 aS; varying vec2 vS;\n', vert: 'vS = aS;\n', fhead: 'varying vec2 vS;\n',
    albedo: `{ float n = fbm(vW.xz * .7), t = vS.y, s = vS.x; vec3 c = vec3(.085, .045, .042) * (.8 + .35 * n);
      float edge = step(t, .03) + step(.97, t); float dash = step(.49, t) * step(t, .51) * step(.5, fract(s / 6.));
      float word = step(.3, t) * step(t, .7) * step(.94, fract(s / 60.)); c = mix(c, vec3(.75, .6, .12), max(edge, dash) * (1. - uData)); c = mix(c, vec3(.8), word * .8 * (1. - uData));
      diffuseColor.rgb = c; }`,
  });
  strip(-5.2, -1.6, .2, busLane); strip(1.6, 5.2, .2, busLane);
  strip(-1.6, 1.6, .38, conc).castShadow = true;
  // станции: островные платформы 48 м с навесом и стеклом, через ~ 330 м
  const stations = [];
  for (let al = A0 + 150; al < A1 - 100; al += 330) { if (Math.abs(al) < 150) continue; stations.push(al);
    const g = new THREE.Group(); g.position.copy(P(al, 0, 0)); g.quaternion.copy(basisQ); grp.add(g);
    const put = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
    put(new THREE.BoxGeometry(48, .55, 3.2), conc, 0, .27, 0);
    put(new RoundedBoxGeometry(48, .22, 4.6, 2, .08), white, 0, 3.55, 0);
    for (let x = -22; x <= 22; x += 7.3) { put(new THREE.CylinderGeometry(.09, .09, 3, 10), steel, x, 2.05, 0); }
    put(new THREE.PlaneGeometry(40, 2.4), glassA, 0, 1.85, 0).castShadow = false;
    for (const s of [-1, 1]) put(new THREE.BoxGeometry(48, .08, .14), new THREE.MeshStandardMaterial({color: 0xe8b40e, roughness: .5}), 0, .56, s * 1.53);
    put(new THREE.BoxGeometry(3, 1.6, .25), new THREE.MeshStandardMaterial({color: 0x3a6fb0, emissive: 0x16365e, emissiveIntensity: .6}), 0, 2.5, 0); // табло
    for (const x of [-14, 10]) { put(new THREE.BoxGeometry(1.8, .45, .5), new THREE.MeshStandardMaterial({color: 0x6b4a2e, roughness: .8}), x, .78, -.6); } }
  avenueFx.stations = stations;
  // автобусы Metrobus: 12 м, разные цвета линий, тормозят у станций
  const NB = 36, busG = new RoundedBoxGeometry(12, 2.6, 2.5, 2, .25).translate(0, 1.75, 0), winG = new THREE.BoxGeometry(11.2, .85, 2.56).translate(.2, 2.35, 0);
  const wheelB = mergeGeometries([[-4, 1.05], [-4, -1.05], [3.6, 1.05], [3.6, -1.05]].map(([x, z]) => new THREE.CylinderGeometry(.5, .5, .3, 14).rotateX(Math.PI / 2).translate(x, .5, z)));
  const bodies = new THREE.InstancedMesh(busG, new THREE.MeshStandardMaterial({roughness: .4, metalness: .3}), NB), wins = new THREE.InstancedMesh(winG, new THREE.MeshStandardMaterial({color: 0x0f1416, roughness: .1, metalness: .6, emissive: 0xffe6b0, emissiveIntensity: 0}), NB), whl = new THREE.InstancedMesh(wheelB, new THREE.MeshStandardMaterial({color: 0x111111, roughness: .8}), NB);
  const busCols = [0xd23b2e, 0x1f5fa8, 0xf0b419, 0x2e8b57, 0xe6e6e0, 0x7d3c98, 0xe67e22], cc = new THREE.Color(), buses = [];
  for (let i = 0; i < NB; i++) { const dir = i % 2 ? 1 : -1; buses.push({al: A0 + Math.random() * (A1 - A0), dir, v: 11 + Math.random() * 3, dwell: 0}); bodies.setColorAt(i, cc.setHex(busCols[i % busCols.length])); }
  bodies.castShadow = true; scene.add(bodies, wins, whl); recon.push(bodies, wins, whl);
  const bm = new THREE.Matrix4(), bq = new THREE.Quaternion(), bp = new THREE.Vector3(), b1 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  avenueFx.move = dt => { for (let i = 0; i < NB; i++) { const b = buses[i];
      if (b.dwell > 0) b.dwell -= dt; else { let near = 1e9, ns = 0; for (const s of stations) { const d = (s - b.al) * b.dir; if (d > -1 && d < near) { near = d; ns = s; } }
        let ahead = 1e9; for (const o2 of buses) if (o2 !== b && o2.dir === b.dir) { const g = (o2.al - b.al) * b.dir; if (g > 0 && g < ahead) ahead = g; }
        const k = THREE.MathUtils.smoothstep(near, 2, 60), q = THREE.MathUtils.smoothstep(ahead, 15, 32); b.al += b.dir * dt * (2 + b.v * k) * q; if (near < 2.5 && !b.stopped) { b.dwell = 9 + Math.random() * 6; b.stopped = ns; } if (b.stopped !== undefined && b.stopped !== ns) b.stopped = undefined; }
      if (b.al > A1) b.al = A0; if (b.al < A0) b.al = A1; if (Math.abs(b.al) < gap) b.al += b.dir * gap * 2;
      P(b.al, b.dir * 3.4, .2, bp); P(b.al + b.dir, b.dir * 3.4, .2, b1); const d = b1.sub(bp); bq.setFromAxisAngle(UP, Math.atan2(-d.z, d.x)); bm.compose(bp, bq, one);
      d.setY(0).normalize(); avenueFx.busLight?.(i, bp, d.x, d.z);
      bodies.setMatrixAt(i, bm); wins.setMatrixAt(i, bm); whl.setMatrixAt(i, bm); }
    avenueFx.busDone?.(); bodies.instanceMatrix.needsUpdate = wins.instanceMatrix.needsUpdate = whl.instanceMatrix.needsUpdate = true; };
  avenueFx.busN = NB;
  avenueFx.winM = wins.material;
  // перекрёстки: поперечные улицы OSM пересекают ось; на продольных проезжих частях — «зебры» и светофоры
  const cross = [];
  for (const r of roads) for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], c = r.pts[i], L = a.distanceTo(c); if (L < 1) continue;
    if (Math.abs(((c.x - a.x) * ax.x + (c.z - a.z) * ax.z) / L) > .4) continue;
    const [al1, p1] = rel(a), [al2, p2] = rel(c); const q1 = p1 - cen(al1), q2 = p2 - cen(al2); if (q1 * q2 > 0 || Math.max(Math.abs(q1), Math.abs(q2)) > 200) continue;
    const al = al1 + (al2 - al1) * (q1 / (q1 - q2)); if (al < A0 + 20 || al > A1 - 20 || Math.abs(al) < 90) continue; if (!cross.some(x => Math.abs(x - al) < 30)) cross.push(al); }
  avenueFx.cross = cross;
  const zebra = [], poles = [];
  for (const r of roads) { if (r.w < 7) continue; for (let i = 1; i < r.pts.length; i++) { const a = r.pts[i - 1], c = r.pts[i], L = a.distanceTo(c); if (L < 1) continue;
      const d = new THREE.Vector3().subVectors(c, a).setY(0).normalize(); if (Math.abs(d.dot(ax)) < .96) continue;
      const [al1, p1] = rel(a), [al2] = rel(c); if (Math.abs(p1 - cen(al1)) > 75) continue;
      for (const x of cross) for (const off of [-9, 9]) { const t = (x + off - al1) / (al2 - al1); if (t < 0 || t > 1) continue;
        const q = a.clone().lerp(c, t); zebra.push([q, d, r.w]); const side = new THREE.Vector3(-d.z, 0, d.x); poles.push([q.clone().addScaledVector(side, r.w / 2 + .6).addScaledVector(d, -off * .2), d]); } } }
  let nz = 0; for (const z of zebra) nz += Math.floor(z[2] / 1.1);
  const zm = new THREE.InstancedMesh(new THREE.PlaneGeometry(4, .55).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({color: 0xe9e9e4, roughness: .6, polygonOffset: true, polygonOffsetFactor: -4}), Math.max(nz, 1)), zo = new THREE.Object3D(); let zi = 0;
  for (const [q, d, w] of zebra) { const side = new THREE.Vector3(-d.z, 0, d.x), k = Math.floor(w / 1.1);
    for (let j = 0; j < k; j++) { zo.position.copy(q).addScaledVector(side, (j - (k - 1) / 2) * 1.1); zo.position.y += .08; zo.quaternion.setFromAxisAngle(UP, Math.atan2(-d.z, d.x)); zo.updateMatrix(); zm.setMatrixAt(zi++, zo.matrix); } }
  zm.count = zi; zm.receiveShadow = true; scene.add(zm); recon.push(zm); avenueFx.zebras = zi;
  const NPo = poles.length, poleG = new THREE.CylinderGeometry(.08, .1, 3.2, 8).translate(0, 1.6, 0), headG = new THREE.BoxGeometry(.32, 1, .32).translate(0, 3.5, 0);
  const red = new THREE.MeshStandardMaterial({color: 0x300000, emissive: 0xff1c0c, emissiveIntensity: 2}), green = new THREE.MeshStandardMaterial({color: 0x003010, emissive: 0x18ff6a, emissiveIntensity: 0});
  const lr = new THREE.SphereGeometry(.11, 10, 8).translate(.17, 3.78, 0), lg = new THREE.SphereGeometry(.11, 10, 8).translate(.17, 3.22, 0);
  const ims = [[poleG, dark], [headG, dark], [lr, red], [lg, green]].map(([g, m]) => new THREE.InstancedMesh(g, m, Math.max(NPo, 1))), po = new THREE.Object3D();
  avenueFx.tl = []; poles.forEach(([q, d], i) => { po.position.copy(q); po.quaternion.setFromAxisAngle(UP, Math.atan2(-d.z, d.x) + Math.PI); po.updateMatrix(); for (const im of ims) im.setMatrixAt(i, po.matrix);
    avenueFx.tl.push({r: new THREE.Vector3(.17 + .12, 3.78, 0).applyMatrix4(po.matrix), g: new THREE.Vector3(.17 + .12, 3.22, 0).applyMatrix4(po.matrix)}); });
  for (const im of ims) { im.count = NPo; im.castShadow = im.geometry === poleG; scene.add(im); recon.push(im); } avenueFx.lights = NPo;
  avenueFx.tick = (dt, t) => { const g = (t % 40) < 22; red.emissiveIntensity = g ? .08 : 3; green.emissiveIntensity = g ? 3 : .08; avenueFx.winM.emissiveIntensity = U.uNight.value * .4; };
  avenueFx.move(0);
}

// ---------- Обелиск ночью: прожекторы и лучи, пятна света фонарей, огни светофоров, станций и машин (реконструкция) ----------
const obNight = {};
{
  const V3 = THREE.Vector3, G = new THREE.Group(); scene.add(G); recon.push(G);
  const gnd = (p, dy) => { const l = worldLL(p); return p.clone().setY(geo(l.lat, l.lon, heightLL(l.lat, l.lon)).y + dy); };
  const glow = [], pools = [];
  // фонари: светильник на конце консоли 1,75 м, пятно радиусом 13 м
  for (const [q, ry] of obLife.lamps) { const h = q.clone().addScaledVector(new V3(Math.cos(ry), 0, -Math.sin(ry)), 1.75); h.y += 8.7;
    glow.push({p: h, c: 0xffd39a, s: 1.6}); pools.push({p: gnd(h, .3), r: 12, h: 6, c: 0xffb768, s: .38}); }
  // светофоры по фазе цикла
  for (const t of avenueFx.tl) { glow.push({p: t.r, c: 0xff2a14, s: .55, k: 3}, {p: t.g, c: 0x2bff7a, s: .55, k: 4}); }
  // станции Metrobus: лента светильников под навесом и пятно на платформе
  for (const al of avenueFx.stations) { for (let x = -22; x <= 22; x += 2.5) for (const pe of [-1.1, 1.1]) glow.push({p: avenueFx.P(al + x, pe, 3.12), c: 0xeef4ff, s: .26});
    for (let x = -18; x <= 18; x += 12) pools.push({p: avenueFx.P(al + x, 0, .75), r: 9, h: 3.4, c: 0xdfe9ff, s: .5}); }
  // прожекторы Обелиска: по два у каждого угла постамента, лучи вверх вдоль граней
  const base = ob.base, ax = avDir.clone(), ay = new V3(-ax.z, 0, ax.x), toW = (x, z, y) => base.clone().addScaledVector(ax, x).addScaledVector(ay, z).setY(base.y + y);
  const fixM = new THREE.MeshStandardMaterial({color: 0x202224, metalness: .6, roughness: .4}), beamG = new THREE.CylinderGeometry(4.2, .22, 1, 28, 1, true).translate(0, .5, 0);
  const beamM = new THREE.ShaderMaterial({uniforms: {uNight: U.uNight, uTime: U.uTime}, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `varying float vY; varying vec3 vN, vV;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() { vY = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv;
#include <logdepthbuf_vertex>
}`,
    fragmentShader: `uniform float uNight, uTime; varying float vY; varying vec3 vN, vV;
#include <logdepthbuf_pars_fragment>
void main() {
#include <logdepthbuf_fragment>
  float edge = pow(1. - abs(dot(vN, vV)), 1.5), fall = pow(1. - vY, 2.2) * smoothstep(0., .04, vY);
  float dust = .8 + .2 * sin(vY * 40. + uTime * .7);
  gl_FragColor = vec4(vec3(1., .96, .88) * (.1 + .9 * (1. - edge)) * fall * dust * uNight * .11, 1.); }`});
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) for (const k of [0, 1]) {
    const x = sx * (k ? 6.2 : 4.6), z = sz * (k ? 4.6 : 6.2), p = toW(x, z, 1.25);
    const fx = new THREE.Mesh(new THREE.BoxGeometry(.5, .35, .45), fixM); fx.position.copy(p); G.add(fx);
    glow.push({p: p.clone().setY(p.y + .3), c: 0xfff6e8, s: 1.1});
    // луч: от фонаря вверх и чуть к грани, длина 60 м
    const tgt = toW(k ? sx * 3 : sx * .9, k ? sz * .9 : sz * 3, 34), dir = tgt.clone().sub(p), L = dir.length(); dir.normalize();
    const b = new THREE.Mesh(beamG, beamM); b.position.copy(p); b.quaternion.setFromUnitVectors(UP, dir); b.scale.set(1, L, 1); b.renderOrder = 6; G.add(b);
    pools.push({p: gnd(p, .45), r: 7, h: 1.5, c: 0xfff0dc, s: .7}); }
  glow.push({p: toW(0, .6, 66.2), c: 0xff2a14, s: 1.2, k: 1});
  pools.push({p: gnd(base, .5), r: 26, h: 16, c: 0xffe8c8, s: .22}); // отсвет освещённого Обелиска на площади
  const gp = makeGlow(glow), pl = makePools(pools); G.add(gp, pl, makeGlow(penthouse.nl.glow), makePools(penthouse.nl.pools)); obNight.faro = penthouse.nl.glow.length;
  // фары и стоп-сигналы машин: точки, координаты обновляются вместе с машинами; пятна фар — квады перед машиной
  const NC2 = traffic.length, cg = []; for (let i = 0; i < NC2; i++) cg.push({p: new V3(), c: 0xfff1d6, s: .32}, {p: new V3(), c: 0xfff1d6, s: .32}, {p: new V3(), c: 0xff2010, s: .22}, {p: new V3(), c: 0xff2010, s: .22});
  const carPts = makeGlow(cg, true); G.add(carPts);
  const beams = makePools(Array.from({length: NC2}, () => ({p: new V3(), r: 6, h: 7, c: 0xfff0d8, s: .28, sx: 1.4}))); G.add(beams);
  const pos = carPts.geometry.attributes.position.array, bo = new THREE.Object3D();
  obNight.cars = (i, P, dx, dz, ground) => { const f = 2.18, sx = -dz, sz = dx, k = i * 12;
    for (const [j, a, s, y] of [[0, f, .6, .78], [1, f, -.6, .78], [2, -f, .65, .8], [3, -f, -.65, .8]]) { pos[k + j * 3] = P.x + dx * a + sx * s; pos[k + j * 3 + 1] = P.y + y; pos[k + j * 3 + 2] = P.z + dz * a + sz * s; }
    bo.position.set(P.x + dx * 8, P.y + .14, P.z + dz * 8); bo.rotation.set(0, Math.atan2(-dz, dx), 0); bo.scale.set(16.8, 1, 10); bo.updateMatrix(); beams.setMatrixAt(i, bo.matrix); };
  obNight.carsDone = () => { carPts.geometry.attributes.position.needsUpdate = true; beams.instanceMatrix.needsUpdate = true; };
  obNight.update = v => { G.visible = v > .02; glowU.uScale.value = renderer.domElement.height / (2 * Math.tan(camera.fov * D / 2)); glowU.uCyc.value = avenueFx.t % 40; };
  obNight.counts = {glow: glow.length, pools: pools.length, cars: NC2};
  // ---------- 9 де Хулио ночью: фонари на разделительных полосах по всей длине, огни автобусов, люди на станциях (реконструкция) ----------
  { const F = avenueFx, [A0, A1] = F.range, lamps9 = [], g9 = [], p9 = [];
    for (let al = A0 + 20; al <= A1 - 20; al += 36) { if (Math.abs(al) < 70 || F.stations.some(s => Math.abs(s - al) < 30)) continue;
      for (const s of [-1, 1]) { const p = F.P(al, s * 6.6, 0), d = F.P(al + 1, s * 6.6, 0).sub(p).setY(0).normalize(); lamps9.push([p, d]);
        for (const k of [-1, 1]) { const hd = p.clone().addScaledVector(new V3(-d.z, 0, d.x), k * 2.1).setY(p.y + 10.6); g9.push({p: hd, c: 0xffcf8e, s: 1.1}); p9.push({p: F.P(al, s * 6.6 + k * 2.1, .35), r: 13, h: 7, c: 0xffb768, s: .36}); } } }
    G.add(makeGlow(g9), makePools(p9));
    const iron9 = new THREE.MeshStandardMaterial({color: 0x2a2d31, metalness: .6, roughness: .45}), lamp9 = new THREE.MeshStandardMaterial({color: 0xdddddd, emissive: 0xffd7a0, emissiveIntensity: 0});
    const poleG9 = new THREE.CylinderGeometry(.1, .17, 11, 10).translate(0, 5.5, 0), armG9 = new THREE.BoxGeometry(.08, .08, 4.4).translate(0, 10.85, 0), headG9 = mergeGeometries([-2.1, 2.1].map(z => new THREE.BoxGeometry(.36, .14, .8).translate(0, 10.72, z)));
    const o9 = new THREE.Object3D(), ims9 = [[poleG9, iron9], [armG9, iron9], [headG9, lamp9]].map(([g, m]) => new THREE.InstancedMesh(g, m, Math.max(lamps9.length, 1)));
    lamps9.forEach(([p, d], i) => { o9.position.copy(p); o9.quaternion.setFromAxisAngle(UP, Math.atan2(-d.z, d.x)); o9.updateMatrix(); for (const im of ims9) im.setMatrixAt(i, o9.matrix); });
    for (const im of ims9) { im.count = lamps9.length; im.castShadow = im.geometry === poleG9; scene.add(im); recon.push(im); }
    obNight.lamps9 = lamps9.length; const night9 = v => { lamp9.emissiveIntensity = v * 4; };
    // люди на платформах станций: стоят группами, смотрят в сторону подхода автобуса
    const ppl = []; let sd = 3; const rr = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    for (const al of F.stations) for (let i = 0; i < 12; i++) { const x = (rr() - .5) * 40, pe = (rr() - .5) * 1.8; ppl.push([F.P(al + x, pe, .62), rr()]); }
    const pbG = mergeGeometries([new THREE.CapsuleGeometry(.17, .5, 3, 8).scale(1, 1, 1.4).translate(0, 1.15, 0), new THREE.SphereGeometry(.11, 8, 6).translate(0, 1.72, 0), ...[-1, 1].map(k => new THREE.CylinderGeometry(.07, .06, .86, 6).translate(0, .43, k * .1))]);
    const pim = new THREE.InstancedMesh(pbG, new THREE.MeshStandardMaterial({roughness: .85}), Math.max(ppl.length, 1)), pc9 = new THREE.Color(), cols9 = [0xe8e6e0, 0x2b2f3a, 0x8b2f2f, 0x75aadb, 0x3d5a3f, 0xc9a46a, 0x1c1c1c, 0x9aa3ad];
    ppl.forEach(([p, r], i) => { o9.position.copy(p); o9.quaternion.setFromAxisAngle(UP, r * 6.28); o9.scale.setScalar(.92 + r * .16); o9.updateMatrix(); pim.setMatrixAt(i, o9.matrix); pim.setColorAt(i, pc9.setHex(cols9[i % 8])); });
    o9.scale.setScalar(1); pim.count = ppl.length; pim.castShadow = true; scene.add(pim); recon.push(pim); obNight.waiting = ppl.length;
    // огни автобусов: фары, стоп-сигналы, янтарное табло маршрута; пятно фар на асфальте
    const NB = F.busN, bl = []; for (let i = 0; i < NB; i++) bl.push({p: new V3(), c: 0xfff1d6, s: .5}, {p: new V3(), c: 0xfff1d6, s: .5}, {p: new V3(), c: 0xff2010, s: .35}, {p: new V3(), c: 0xff2010, s: .35}, {p: new V3(), c: 0xffa320, s: .7});
    const busPts = makeGlow(bl, true), busPools = makePools(Array.from({length: NB}, () => ({p: new V3(), r: 7, h: 8, c: 0xfff0d8, s: .35, sx: 1.4}))); G.add(busPts, busPools);
    const ba = busPts.geometry.attributes.position.array, bo9 = new THREE.Object3D();
    F.busLight = (i, P, dx, dz) => { const sx = -dz, sz = dx, k = i * 15;
      for (const [j, a, s, y] of [[0, 6.02, .85, 1.05], [1, 6.02, -.85, 1.05], [2, -6.02, .9, 1.2], [3, -6.02, -.9, 1.2], [4, 6.05, 0, 2.75]]) { ba[k + j * 3] = P.x + dx * a + sx * s; ba[k + j * 3 + 1] = P.y + y; ba[k + j * 3 + 2] = P.z + dz * a + sz * s; }
      bo9.position.set(P.x + dx * 13, P.y + .1, P.z + dz * 13); bo9.rotation.set(0, Math.atan2(-dz, dx), 0); bo9.scale.set(19.6, 1, 14); bo9.updateMatrix(); busPools.setMatrixAt(i, bo9.matrix); };
    F.busDone = () => { busPts.geometry.attributes.position.needsUpdate = true; busPools.instanceMatrix.needsUpdate = true; };
    const upd0 = obNight.update; obNight.update = v => { upd0(v); night9(v); }; }
}

// ---------- Пуэрто-Мадеро: причалы, краны, яхты, корабли, Puente de la Mujer (реконструкция на основе маски воды и OSM) ----------
const madero = {t: 0};
{
  const G = new THREE.Group(); scene.add(G); recon.push(G); const D2 = docks, mpp = D2.mpp;
  const stone = new THREE.MeshStandardMaterial({color: 0xb3ada2, roughness: .75}), iron = new THREE.MeshStandardMaterial({color: 0x17191c, metalness: .6, roughness: .45});
  const craneM = new THREE.MeshStandardMaterial({color: 0x6e2a1f, metalness: .5, roughness: .55, emissive: 0x5a1a10, emissiveIntensity: 0}), craneD = new THREE.MeshStandardMaterial({color: 0x2a2b2d, metalness: .5, roughness: .5});
  const whiteS = new THREE.MeshStandardMaterial({color: 0xf2f2ef, metalness: .3, roughness: .35});
  const whiteB = new THREE.MeshStandardMaterial({color: 0xf2f2ef, metalness: .3, roughness: .35, emissive: 0xdde8ff, emissiveIntensity: 0}); // мост: ночью залит белым
  const hullL = new THREE.MeshStandardMaterial({color: 0x121314, roughness: .5, emissive: 0x6a5a44, emissiveIntensity: 0}); // борт парусника в прожекторах
  const glow = [], refl = [], V3 = THREE.Vector3; const gl = (p, hex, s, k = 0) => glow.push({p, c: new THREE.Color(hex), s, k}); const rf = (p, h, hex, w) => refl.push({p, h, c: new THREE.Color(hex), w});
  const lampM = new THREE.MeshStandardMaterial({color: 0xeeeeee, emissive: 0xffd49a, emissiveIntensity: 0});
  const lines = []; // причальные линии: {pts: [Vector3], land: [Vector3], west}
  const smooth = (arr, k) => arr.map((_, i) => { let s = 0, n = 0; for (let q = -k; q <= k; q++) { const v = arr[i + q]; if (v !== undefined) { s += v; n++; } } return s / n; });
  for (const seg of D2.segs) {
    const W = smooth(seg.map(r => r.w - .5), 4), E = smooth(seg.map(r => r.e + 1.5), 4);
    for (const [arr, west] of [[W, true], [E, false]]) { const pts = [], land = [];
      for (let k = 2; k < seg.length - 2; k += 2) { const p = D2.pix(arr[k], seg[k].j + .5, .25), q = D2.pix(arr[k] + (west ? -2 : 2), seg[k].j + .5, .25); pts.push(p); land.push(q.sub(p).setY(0).normalize()); }
      lines.push({pts, land, west}); }
  }
  madero.lines = lines;
  // гранитный бордюр причала, кнехты, фонари, деревья
  const curbP = [], curbI = [], bol = [], lam = [], trees = [], cranes = [], walk = [];
  for (const L of lines) { let acc = 0, accL = 7, accT = 3, accC = 40;
    for (let i = 0; i < L.pts.length; i++) { const p = L.pts[i], n = L.land[i], k = curbP.length / 3;
      const a = p.clone(), b = p.clone().addScaledVector(n, 1.4); curbP.push(a.x, a.y, a.z, b.x, b.y, b.z); if (i > 0) curbI.push(k - 2, k - 1, k, k - 1, k + 1, k);
      if (i === 0) continue; const d = p.distanceTo(L.pts[i - 1]); acc += d; accL += d; accT += d; accC += d;
      if (acc > 14) { acc = 0; bol.push(p.clone().addScaledVector(n, .55)); }
      if (accL > 28) { accL = 0; lam.push(p.clone().addScaledVector(n, 3.2)); }
      if (accT > 15) { accT = 0; trees.push(p.clone().addScaledVector(n, 7.5)); }
      if (L.west && accC > 95 && i > 3 && i < L.pts.length - 3) { accC = 0; cranes.push([p.clone().addScaledVector(n, 4.5), n.clone().negate()]); }
      walk.push([p.clone().addScaledVector(n, 2 + Math.random() * 3), L.pts[Math.min(i + 1, L.pts.length - 1)].clone().sub(L.pts[i - 1]).setY(0).normalize()]); } }
  { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(curbP, 3)); g.setIndex(curbI); const nn = new Float32Array(curbP.length); for (let i = 1; i < nn.length; i += 3) nn[i] = 1; g.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({color: 0xc9c3b6, roughness: .7, side: THREE.DoubleSide})); m.receiveShadow = true; G.add(m); }
  const inst = (geo, mat, list, f, shadow = true) => { const im = new THREE.InstancedMesh(geo, mat, Math.max(list.length, 1)), o = new THREE.Object3D(); list.forEach((x, i) => { f(o, x, i); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }); im.count = list.length; im.castShadow = shadow; im.receiveShadow = true; G.add(im); return im; };
  inst(new THREE.CylinderGeometry(.18, .24, .6, 10).translate(0, .3, 0), iron, bol, (o, p) => o.position.copy(p));
  inst(new THREE.CylinderGeometry(.06, .09, 4.4, 8).translate(0, 2.2, 0), iron, lam, (o, p) => o.position.copy(p));
  inst(new THREE.CylinderGeometry(.22, .16, .55, 6).translate(0, 4.65, 0), lampM, lam, (o, p) => o.position.copy(p), false);
  inst(new THREE.CylinderGeometry(.13, .2, 3.2, 7).translate(0, 1.6, 0), new THREE.MeshStandardMaterial({color: 0x4a3d32, roughness: 1}), trees, (o, p) => o.position.copy(p));
  inst(new THREE.IcosahedronGeometry(2.4, 1).scale(1, .85, 1).translate(0, 4.6, 0), new THREE.MeshStandardMaterial({color: 0x3f5a2e, roughness: .9}), trees, (o, p, i) => { o.position.copy(p); o.rotation.y = i; o.scale.setScalar(.8 + (i * .37 % .4)); });
  // портовые краны: портал на четырёх ногах, машинное отделение, наклонная стрела над водой
  const cr = new THREE.Group(); G.add(cr);
  for (const [p, toWater] of cranes) { const g = new THREE.Group(); g.position.copy(p); g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(toWater, UP, new THREE.Vector3().crossVectors(toWater, UP))); cr.add(g);
    const put = (geo, mat, x, y, z, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.z = rz; m.castShadow = true; g.add(m); return m; };
    for (const [x, z] of [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]]) put(new THREE.BoxGeometry(.5, 8, .5), craneM, x * .8, 4, z * .8).rotation.set(z * .03, 0, -x * .03);
    put(new THREE.BoxGeometry(6, .8, 6), craneM, 0, 8.2, 0);
    put(new THREE.CylinderGeometry(1.4, 1.6, 1, 16), craneD, 0, 9, 0);
    put(new THREE.BoxGeometry(6.5, 4, 3.8), craneM, -1, 11.4, 0); put(new THREE.BoxGeometry(6.7, .3, 4), craneD, -1, 13.5, 0);
    put(new THREE.BoxGeometry(2.4, 3, 3.4), craneD, -4.6, 10.8, 0); // противовес
    put(new THREE.BoxGeometry(1.6, 2, 2), new THREE.MeshStandardMaterial({color: 0x8a8f94, roughness: .3, metalness: .2}), 2.6, 12, 0); // кабина
    const jib = new THREE.Group(); jib.position.set(1.8, 11, 0); jib.rotation.z = .78; g.add(jib);
    for (const z of [-.7, .7]) { const m = new THREE.Mesh(new THREE.BoxGeometry(26, .35, .35).translate(13, 0, 0), craneM); m.position.z = z; m.castShadow = true; jib.add(m); }
    for (let k = 0; k < 13; k++) { const m = new THREE.Mesh(new THREE.BoxGeometry(.15, .15, 1.5), craneM); m.position.set(1 + k * 2, 0, 0); jib.add(m); const m2 = new THREE.Mesh(new THREE.BoxGeometry(2.3, .12, .12), craneM); m2.position.set(2 + k * 2, 0, 0); m2.rotation.y = k % 2 ? .6 : -.6; jib.add(m2); }
    put(new THREE.BoxGeometry(.25, 9, .25), craneD, 1.2, 17, 0, .35); // A-рама
    const tip = new THREE.Vector3(1.8 + Math.cos(.78) * 26, 11 + Math.sin(.78) * 26, 0); g.updateMatrixWorld(true); gl(g.localToWorld(tip.clone().setY(tip.y + .5)), 0xff3020, 1.8, 1); gl(g.localToWorld(new V3(2.6, 13.4, 0)), 0xfff3d8, 1.2, 0); put(new THREE.CylinderGeometry(.03, .03, tip.y - 6, 4), iron, tip.x, (tip.y + 6) / 2, 0); put(new THREE.BoxGeometry(.6, .9, .6), craneD, tip.x, 5.5, 0); }
  // яхты у понтонов марины: по строкам, где в доке есть узкая полоса суши
  const yachts = []; const yG = mergeGeometries([new RoundedBoxGeometry(9, 1.3, 3, 2, .5).translate(0, .4, 0), new RoundedBoxGeometry(3.6, 1, 2.2, 2, .3).translate(-.8, 1.4, 0)]), mastG = new THREE.CylinderGeometry(.06, .08, 13, 6).translate(0, 7.3, 0);
  // марина дока 4 (северный док): понтон на 62 % ширины воды, яхты по обе стороны; в маске 1024 px понтон тоньше пикселя, поэтому положение — по плану OSM, длина — до корвета
  const shipPx = D2.ships.map(fp => { const c = fp.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / fp.length), l = worldLL(c); return D2.toPix(l.lat, l.lon); });
  const seg0 = D2.segs[0] || [], jEnd = Math.min(...shipPx.filter(q => seg0.length && q[1] > seg0[0].j && q[1] < seg0[seg0.length - 1].j).map(q => q[1] - 10), seg0.length ? seg0[seg0.length - 1].j - 8 : 0);
  const pont = []; let accY = 0;
  for (let k = 12; k < seg0.length; k++) { const r = seg0[k]; if (r.j > jEnd) break; const pi = r.w + .62 * (r.e - r.w); pont.push(D2.pix(pi, r.j + .5, .12));
    accY += mpp; if (accY < 5.2) continue; accY = 0;
    for (const sgn of [-1, 1]) { const c = D2.pix(pi + sgn * 2.3, r.j + .5, 0), p0 = D2.pix(pi, r.j + .5, 0); yachts.push([c, p0.sub(c).setY(0).normalize()]); } }
  const yM = [0xf4f4f1, 0xe9edf2, 0x1d2a44, 0xf4f4f1, 0xd9d2c3];
  const ym = inst(yG, whiteS, yachts, (o, [p, d], i) => { o.position.copy(p); o.quaternion.setFromAxisAngle(UP, Math.atan2(-d.z, d.x) + (i % 7 === 3 ? Math.PI : 0)); o.scale.setScalar(.75 + (i * .618 % 1) * .6); });
  yachts.forEach((_, i) => ym.setColorAt(i, new THREE.Color(yM[i % 5])));
  inst(mastG, new THREE.MeshStandardMaterial({color: 0xd8d8d8, metalness: .7, roughness: .3}), yachts.filter((_, i) => i % 3 === 0), (o, [p]) => o.position.copy(p));
  for (let i = 2; i < pont.length; i += 2) { const a = pont[i - 2], b = pont[i], m = new THREE.Mesh(new THREE.BoxGeometry(a.distanceTo(b) + .3, .3, 2.4), new THREE.MeshStandardMaterial({color: 0x8d7a64, roughness: .85})); m.position.copy(a).add(b).multiplyScalar(.5); const d = b.clone().sub(a); m.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.normalize()); m.receiveShadow = true; G.add(m); }
  madero.yachts = yachts.length; madero.cranes = cranes.length;
  // парусники на месте контуров OSM на воде: корпус, палуба, три мачты с реями и такелаж
  madero.shipList = [];
  for (const fp of D2.ships) { let best = [0, null, null]; for (const a of fp) for (const b of fp) { const d = a.distanceTo(b); if (d > best[0]) best = [d, a, b]; }
    const [Lf, a, b] = best; if (!a || Lf < 15) continue; const ax2 = b.clone().sub(a).setY(0).normalize(), sd = new THREE.Vector3(-ax2.z, 0, ax2.x);
    let B2 = 0; const cen = a.clone().add(b).multiplyScalar(.5); for (const p of fp) B2 = Math.max(B2, Math.abs(p.clone().sub(cen).dot(sd)));
    const Ls = Lf, Bs = Math.max(2 * B2, Ls * .13), ll = worldLL(cen), base = geo(ll.lat, ll.lon, heightLL(ll.lat, ll.lon)), sh = new THREE.Group(); sh.position.copy(base);
    sh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(ax2, UP, new THREE.Vector3().crossVectors(ax2, UP))); G.add(sh);
    const hullS = new THREE.Shape(); const hl = Ls / 2, hb = Bs / 2; hullS.moveTo(-hl, -hb * .7); hullS.quadraticCurveTo(-hl - 1, 0, -hl, hb * .7); hullS.lineTo(hl * .55, hb); hullS.quadraticCurveTo(hl * .95, hb * .6, hl, 0); hullS.quadraticCurveTo(hl * .95, -hb * .6, hl * .55, -hb); hullS.closePath();
    const ex = (hgt, mat, y0, sc = 1) => { const g = new THREE.ExtrudeGeometry(hullS, {depth: hgt, bevelEnabled: false, curveSegments: 10}).rotateX(-Math.PI / 2); g.scale(sc, 1, sc); const m = new THREE.Mesh(g, mat); m.position.y = y0; m.castShadow = m.receiveShadow = true; sh.add(m); return m; };
    ex(.6, new THREE.MeshStandardMaterial({color: 0x7a1c14, roughness: .7}), -.1); ex(3.2, hullL, .5); ex(.55, new THREE.MeshStandardMaterial({color: 0xe9e6dc, roughness: .5}), 3.7, 1.005);
    ex(.1, new THREE.MeshStandardMaterial({color: 0x9a7650, roughness: .8}), 4.2, .97);
    const spar = new THREE.MeshStandardMaterial({color: 0x5a4030, roughness: .7}), sail = new THREE.MeshStandardMaterial({color: 0xe8e2d2, roughness: .95}), rig = [];
    const mh = [.5, .56, .45].map(k => Ls * k), mx = [.28, 0, -.26].map(k => k * Ls);
    for (let m = 0; m < 3; m++) { const x = mx[m], h = Math.min(mh[m], 48), mast = new THREE.Mesh(new THREE.CylinderGeometry(.18, .38, h, 10), spar); mast.position.set(x, 4.3 + h / 2, 0); mast.castShadow = true; sh.add(mast);
      for (let y = 0; y < 4; y++) { const yy = 4.3 + h * (.38 + y * .17), yl = Bs * (1.6 - y * .28), yard = new THREE.Mesh(new THREE.CylinderGeometry(.1, .1, yl, 6).rotateX(Math.PI / 2), spar); yard.position.set(x, yy, 0); yard.castShadow = true; sh.add(yard);
        const fur = new THREE.Mesh(new THREE.CylinderGeometry(.28, .28, yl * .9, 8).rotateX(Math.PI / 2), sail); fur.position.set(x + .15, yy - .25, 0); fur.castShadow = true; sh.add(fur);
        rig.push(x, yy, -yl / 2, x - 2, 4.3, -hb, x, yy, yl / 2, x - 2, 4.3, hb); }
      rig.push(x, 4.3 + h, 0, x + (m === 0 ? hl * .9 - x : 6), 4.3 + (m === 0 ? 2 : h * .55), 0); }
    const bs = new THREE.Mesh(new THREE.CylinderGeometry(.12, .2, Ls * .22, 8).rotateZ(Math.PI / 2 - .2), spar); bs.position.set(hl + Ls * .09, 5.4, 0); sh.add(bs);
    rig.push(hl + Ls * .19, 6.3, 0, mx[0], 4.3 + mh[0] * .9, 0);
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rig, 3)); sh.add(new THREE.LineSegments(rg, new THREE.LineBasicMaterial({color: 0x1a1612})));
    const deckH = new THREE.Mesh(new THREE.BoxGeometry(Ls * .14, 2, Bs * .5), new THREE.MeshStandardMaterial({color: 0xe9e6dc, roughness: .5})); deckH.position.set(-hl * .6, 5.2, 0); deckH.castShadow = true; sh.add(deckH);
    sh.updateMatrixWorld(true); for (let i = 0; i < rig.length; i += 6) { const a = new V3(rig[i], rig[i + 1], rig[i + 2]), b = new V3(rig[i + 3], rig[i + 4], rig[i + 5]), nb = Math.max(2, Math.round(a.distanceTo(b) / 1.6));
      for (let k = 0; k <= nb; k++) gl(sh.localToWorld(a.clone().lerp(b, k / nb)), 0xffe6b0, .42, 2); }
    for (let x = -hl * .8; x <= hl * .8; x += 6) for (const z of [-hb * .95, hb * .95]) { gl(sh.localToWorld(new V3(x, 4.9, z)), 0xffd9a0, .7, 0); rf(sh.localToWorld(new V3(x, -.1, z * 1.15)), 5, 0xffcf8a, 1.1); }
    madero.shipList.push({c: base, L: Ls, ll}); }
  // Puente de la Mujer: настил по OSM-мосту через дик 3, наклонная мачта и ванты (форма по фотографиям, размеры приблизительные)
  { let best = null; const [, jb] = D2.toPix(-34.6079, -58.3651); // Puente de la Mujer: координаты моста, пролёт — по краям воды маски в этой строке
    for (const seg of D2.segs) for (const r of seg) if (r.j === Math.round(jb)) best = {a: D2.pix(r.w - 3, r.j + .5, 0), b: D2.pix(r.e + 4, r.j + .5, 0)};
    madero.bridge = !!best;
    if (best) { const a = best.a.clone(), b = best.b.clone(); a.y = b.y = Math.max(a.y, b.y); const dir = b.clone().sub(a).setY(0), len = dir.length(); dir.normalize(); const mid = a.clone().add(b).multiplyScalar(.5);
      const bg = new THREE.Group(); bg.position.copy(mid); bg.position.y = Math.min(a.y, b.y); bg.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(dir, UP, new THREE.Vector3().crossVectors(dir, UP))); G.add(bg);
      const put = (geo, mat, x, y, z, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.z = rz; m.castShadow = m.receiveShadow = true; bg.add(m); return m; };
      put(new THREE.BoxGeometry(len, .5, 6.4), whiteB, 0, 1.6, 0); put(new THREE.BoxGeometry(len, .9, 1.2), whiteB, 0, 1.1, 0);
      for (const z of [-3.1, 3.1]) { put(new THREE.BoxGeometry(len, .05, .05), new THREE.MeshStandardMaterial({color: 0xcfd3d6, metalness: .8, roughness: .2}), 0, 2.9, z); put(new THREE.PlaneGeometry(len, 1.1).rotateY(0), new THREE.MeshPhysicalMaterial({color: 0xcfe3e6, transparent: true, opacity: .25, roughness: .05, side: THREE.DoubleSide, depthWrite: false}), 0, 2.35, z).castShadow = false; }
      const px0 = -len * .08, ang = 39 * D, ML = 39 / Math.sin(ang) * .95, tip = new THREE.Vector3(px0 - Math.cos(ang) * ML, 1.8 + Math.sin(ang) * ML, 0);
      put(new THREE.CylinderGeometry(.35, 1.1, ML, 16), whiteB, (px0 + tip.x) / 2, (1.8 + tip.y) / 2, 0, -Math.atan2(tip.x - px0, tip.y - 1.8)); // мачта наклонена назад на 39°
      const cab = []; for (let k = 1; k <= 10; k++) { const x = px0 + k * (len * .5 - px0 - 4) / 10; cab.push(tip.x, tip.y - k * .4, 0, x, 1.85, 0); }
      const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cab, 3)); bg.add(new THREE.LineSegments(cg, new THREE.LineBasicMaterial({color: 0xe8e8e8})));
      put(new THREE.CylinderGeometry(3.2, 3.6, 1.2, 24), whiteS, px0, .6, 0); // опора поворота
      bg.updateMatrixWorld(true); // ночная подсветка: светодиоды под перилами, прожекторы мачты, огонь на вершине
      for (let x = -len / 2 + 1; x <= len / 2 - 1; x += 2.2) for (const z of [-3.3, 3.3]) { gl(bg.localToWorld(new V3(x, 1.3, z)), 0x9fd0ff, .55, 0); if (Math.round(x / 2.2) % 3 === 0) rf(bg.localToWorld(new V3(x, -1.2, z * 1.3)), 2.5, 0x8fc4ff, .8); }
      for (let k = 0; k <= 14; k++) gl(bg.localToWorld(new V3(px0, 1.8, 0).lerp(tip, k / 14)), 0xf4f8ff, .8, 0);
      gl(bg.localToWorld(tip.clone().setY(tip.y + .6)), 0xff3020, 2.2, 1);
      madero.bridgeTop = bg.localToWorld(tip.clone()); madero.bridgeMid = mid.clone(); } }
  // прохожие на набережных
  const NPw = Math.min(160, walk.length), pB = mergeGeometries([new THREE.CapsuleGeometry(.16, .42, 3, 8).scale(1, 1, 1.45).translate(0, 1.17, 0), new THREE.SphereGeometry(.11, 8, 6).translate(0, 1.7, 0)]), pL = mergeGeometries([-1, 1].map(k => new THREE.CylinderGeometry(.07, .06, .86, 6).translate(0, .43, k * .1)));
  const pm = new THREE.InstancedMesh(pB, new THREE.MeshStandardMaterial({roughness: .85}), NPw), plg = new THREE.InstancedMesh(pL, new THREE.MeshStandardMaterial({color: 0x24272e, roughness: .9}), NPw), cc = new THREE.Color(), cols = [0xe8e6e0, 0x2b2f3a, 0x8b2f2f, 0x75aadb, 0x3d5a3f, 0xc9a46a, 0x1c1c1c, 0x9aa3ad];
  const ws = []; for (let i = 0; i < NPw; i++) { const [p, d] = walk[Math.floor(i * walk.length / NPw)]; ws.push({p: p.clone(), d: d.clone().multiplyScalar(Math.random() < .5 ? 1 : -1), s: 0, max: 20 + Math.random() * 40, v: .9 + Math.random() * .6}); pm.setColorAt(i, cc.setHex(cols[i % 8])); }
  pm.castShadow = plg.castShadow = true; G.add(pm, plg);
  const om = new THREE.Matrix4(), oq = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), tp = new THREE.Vector3();
  madero.move = dt => { for (let i = 0; i < NPw; i++) { const w = ws[i]; w.s += w.v * dt; if (w.s > w.max) { w.p.addScaledVector(w.d, w.max); w.s = 0; w.d.negate(); } tp.copy(w.p).addScaledVector(w.d, w.s); oq.setFromAxisAngle(UP, Math.atan2(-w.d.z, w.d.x)); om.compose(tp, oq, one); pm.setMatrixAt(i, om); plg.setMatrixAt(i, om); }
    pm.instanceMatrix.needsUpdate = plg.instanceMatrix.needsUpdate = true; };
  madero.move(0);
  // ---------- ночь: ореолы огней (точки с аддитивным смешением) и дорожки отражений на воде доков ----------
  {
    const wl = (p, back) => { const q = p.clone(); if (back) q.addScaledVector(back, .8); const l = worldLL(q); q.y = geo(l.lat, l.lon, heightLL(l.lat, l.lon)).y - .1; return q; };
    // гирлянды между фонарями западной набережной (рестораны в кирпичных доках)
    for (const L of lines) if (L.west) { let prev = null, acc = 0;
      for (let i = 1; i < L.pts.length; i++) { acc += L.pts[i].distanceTo(L.pts[i - 1]); if (acc < 28) continue; acc = 0; const lp = L.pts[i].clone().addScaledVector(L.land[i], 9).setY(L.pts[i].y + 4.3);
        if (prev && prev.distanceTo(lp) < 45) for (let k = 1; k < 18; k++) { const u = k / 18, b = prev.clone().lerp(lp, u); b.y -= Math.sin(Math.PI * u) * 1.1; gl(b, k % 3 ? 0xffc977 : 0xfff0c8, .55, 2); }
        prev = lp; } }
    for (const p of lam) gl(p.clone().setY(p.y + 4.75), 0xffd39a, 3.2, 0);
    for (const L of lines) { let acc = 0; for (let i = 1; i < L.pts.length; i++) { acc += L.pts[i].distanceTo(L.pts[i - 1]); if (acc < 28) continue; acc = 0;
      rf(wl(L.pts[i], L.land[i].clone().negate()), 4.75, 0xffc98a, 2.4); } }
    yachts.forEach(([p], i) => { if (i % 5 < 3) { const c = [0xffe2b0, 0xd8ecff, 0xffd08a][i % 3]; gl(p.clone().setY(p.y + 1.7), c, .9, 0); if (i % 4 === 0) rf(wl(p), 1.7, c, .9); }
      if (i % 3 === 0) gl(p.clone().setY(p.y + 13.9), 0xffffff, .5, 0); });
    for (const b of docks.beacons) if (b.distanceTo(penthouse.center) < 3500) gl(b, 0xff2a1a, 2.6, 1);
    madero.glows = glow.length; madero.refl = refl.length;
    // точки-ореолы
    const n = glow.length, P = new Float32Array(n * 3), C = new Float32Array(n * 3), S = new Float32Array(n), K = new Float32Array(n);
    glow.forEach((g, i) => { P.set([g.p.x, g.p.y, g.p.z], i * 3); C.set([g.c.r, g.c.g, g.c.b], i * 3); S[i] = g.s; K[i] = g.k; });
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(P, 3)); pg.setAttribute('color', new THREE.BufferAttribute(C, 3)); pg.setAttribute('size', new THREE.BufferAttribute(S, 1)); pg.setAttribute('kind', new THREE.BufferAttribute(K, 1));
    const uScale = {value: 600};
    const pts = new THREE.Points(pg, new THREE.ShaderMaterial({uniforms: {uNight: U.uNight, uTime: U.uTime, uScale}, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec3 color; attribute float size; attribute float kind; uniform float uNight, uTime, uScale; varying vec3 vC; varying float vA;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv;
  float bl = (kind > .5 && kind < 1.5) ? step(.8, fract(uTime * .75 + position.x * .0131)) : 1.;
  float tw = kind > 1.5 ? .7 + .3 * sin(uTime * 2.3 + position.x * 1.7 + position.z * .9) : 1.;
  vA = uNight * bl * tw; vC = color; gl_PointSize = vA < .01 ? 0. : clamp(size * 2.6 * uScale / -mv.z, 2., 110.);
#include <logdepthbuf_vertex>
}`,
      fragmentShader: `varying vec3 vC; varying float vA;
#include <logdepthbuf_pars_fragment>
void main() {
#include <logdepthbuf_fragment>
  vec2 q = gl_PointCoord * 2. - 1.; float r2 = dot(q, q); if (r2 > 1.) discard;
  float a = exp(-r2 * 16.) * 2.2 + exp(-r2 * 4.) * .55 + exp(-r2 * 1.3) * .14; gl_FragColor = vec4(vC * a * vA, 1.); }`}));
    pts.frustumCulled = false; pts.renderOrder = 5; G.add(pts);
    // отражения: полоса на воде от точки под огнём к камере, рябь бежит по ней
    const m = refl.length, sg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(.5, 0, 0);
    const im = new THREE.InstancedMesh(sg, new THREE.ShaderMaterial({uniforms: {uNight: U.uNight, uTime: U.uTime}, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec3 aCol; attribute float aSeed; varying vec3 vC; varying vec2 vU; varying float vS;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() { vC = aCol; vU = uv; vS = aSeed; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
#include <logdepthbuf_vertex>
}`,
      fragmentShader: `uniform float uNight, uTime; varying vec3 vC; varying vec2 vU; varying float vS;
#include <logdepthbuf_pars_fragment>
void main() {
#include <logdepthbuf_fragment>
  float u = vU.x, v = (vU.y - .5) * 2., wob = .5 + .5 * sin(u * 47. - uTime * 2.1 + vS * 6.), w = (.3 + .7 * (1. - u)) * (.55 + .45 * wob);
  float side = exp(-v * v / (w * w) * 3.), bands = .35 + .65 * smoothstep(.25, .75, .5 + .5 * sin(u * 85. + uTime * 1.6 + vS * 11.));
  float a = pow(1. - u, 1.4) * side * bands * uNight * 1.3; gl_FragColor = vec4(vC * a, 1.); }`}), Math.max(m, 1));
    const aC = new Float32Array(m * 3), aS = new Float32Array(m); refl.forEach((r, i) => { aC.set([r.c.r, r.c.g, r.c.b], i * 3); aS[i] = Math.random(); });
    sg.setAttribute('aCol', new THREE.InstancedBufferAttribute(aC, 3)); sg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aS, 1));
    im.count = m; im.frustumCulled = false; im.renderOrder = 4; G.add(im);
    const glowL = new THREE.HemisphereLight(0xffb27a, 0x101820, 0); G.add(glowL); // городское зарево над доками ночью
    const last = new THREE.Vector3(1e9, 0, 0), mt = new THREE.Matrix4(), dx = new THREE.Vector3(), dz = new THREE.Vector3(), sc = new THREE.Vector3(), qq = new THREE.Quaternion();
    madero.night = v => { lampM.emissiveIntensity = v * 4; whiteB.emissiveIntensity = v * .55; craneM.emissiveIntensity = v * .5; hullL.emissiveIntensity = v * .35;
      const near = 1 - THREE.MathUtils.smoothstep(camera.position.distanceTo(penthouse.center), 2500, 6000); glowL.intensity = v * .2 * near;
      pts.visible = im.visible = v > .02; if (!pts.visible) return;
      uScale.value = renderer.domElement.height / (2 * Math.tan(camera.fov * D / 2));
      if (camera.position.distanceTo(last) < .5 || camera.position.distanceTo(penthouse.center) > 6000) return; last.copy(camera.position);
      refl.forEach((r, i) => { dx.copy(camera.position).sub(r.p).setY(0); const dist = dx.length(); dx.normalize(); dz.crossVectors(dx, UP);
        const L = Math.min(r.h * 7 + 14, dist * .85); sc.set(L, 1, r.w * (1 + dist / 900)); mt.makeBasis(dx, UP, dz); qq.setFromRotationMatrix(mt); mt.compose(r.p, qq, sc); im.setMatrixAt(i, mt); });
      im.instanceMatrix.needsUpdate = true; };
  }
  // ---------- рассвет: утренний туман над доками, чайки, академические лодки (реконструкция) ----------
  {
    const c0 = penthouse.center.clone().lerp(madero.bridgeMid || penthouse.center, .5), wy = waterLevel.dock + (D2.pix(0, 0, 0).y - D2.pix(0, 0, 0).y); // мировой y ≈ высота над эллипсоидом в локальной рамке
    const l0 = worldLL(c0), y0 = geo(l0.lat, l0.lon, waterLevel.dock).y;
    const mistM = new THREE.ShaderMaterial({uniforms: {uTime: U.uTime, uSun: U.uSun, uDawn: U.uDawn, uSunC: U.uSunC, uC: {value: c0}, uK: {value: 0}}, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `varying vec3 vW;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() { vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
#include <logdepthbuf_vertex>
}`,
      fragmentShader: `uniform float uTime, uDawn, uK; uniform vec3 uSun, uSunC, uC; varying vec3 vW;
#include <logdepthbuf_pars_fragment>
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
float fb(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * n2(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
void main() {
#include <logdepthbuf_fragment>
  vec2 q = vW.xz * .006 + vec2(uTime * .004, uTime * .0025) + uK * 3.1;
  float d = smoothstep(.42, .78, fb(q)) * (1. - smoothstep(1400., 2600., length(vW.xz - uC.xz)));
  vec3 V = normalize(vW - cameraPosition); float fwd = pow(max(dot(V, normalize(uSun)), 0.), 6.);
  float amb = .18 + .82 * smoothstep(-.04, .16, uSun.y);
  vec3 col = (mix(vec3(.62, .66, .74), uSunC * 1.3, .2 + .8 * fwd) * amb + uSunC * fwd * .9) ;
  float a = d * uDawn * (.2 - uK * .025) * smoothstep(0., 60., length(vW - cameraPosition));
  gl_FragColor = vec4(col, a); }`});
    const mist = new THREE.Group(); G.add(mist);
    for (let k = 0; k < 6; k++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(5200, 5200).rotateX(-Math.PI / 2), mistM.clone()); m.material.uniforms = {...mistM.uniforms, uK: {value: k}};
      m.position.set(c0.x, y0 + 1.2 + k * 2.4, c0.z); m.renderOrder = 7; m.frustumCulled = false; mist.add(m); }
    // чайки: три стаи кружат над доками, крылья — плоская «галочка», взмахи масштабом по вертикали
    const gullG = new THREE.BufferGeometry(); gullG.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -.25, .1, -.9, .15, 0, 0, 0, 0, 0, .15, 0, 0, -.25, .1, .9, -.3, 0, 0, .35, 0, 0, 0, .04, 0], 3)); gullG.computeVertexNormals();
    const NG = 54, gulls = new THREE.InstancedMesh(gullG, new THREE.MeshStandardMaterial({color: 0xf1f1ee, roughness: .8, side: THREE.DoubleSide}), NG), gs = [];
    for (let i = 0; i < NG; i++) { const f = i % 3, seg = D2.segs[f] || D2.segs[0], r = seg[(i * 7) % seg.length]; gs.push({c: D2.pix((r.w + r.e) / 2, r.j, 0), R: 25 + (i * 13) % 50, a: i * .7, w: (.25 + (i % 5) * .05) * (i % 2 ? 1 : -1), h: 14 + (i * 7) % 30, ph: i * 1.3, s: 1 + (i % 4) * .08}); }
    gulls.castShadow = true; gulls.frustumCulled = false; G.add(gulls);
    // гребные лодки: длинный корпус, четыре гребца, вёсла; ходят по оси дока, за кормой пенный след
    const boats = [], hullG = new RoundedBoxGeometry(11, .35, .55, 2, .12).translate(0, .15, 0), rowerG = mergeGeometries([0, 1, 2, 3].map(k => new THREE.CapsuleGeometry(.17, .35, 3, 6).translate(-3 + k * 2, .75, 0)));
    const oarG = mergeGeometries([0, 1, 2, 3].map(k => new THREE.BoxGeometry(.05, .03, 3.6).translate(-3 + k * 2 + .2, .45, 0)));
    const hullI = new THREE.InstancedMesh(hullG, new THREE.MeshStandardMaterial({color: 0xf3f0e6, roughness: .4}), 4), rowI = new THREE.InstancedMesh(rowerG, new THREE.MeshStandardMaterial({color: 0x1f4f8f, roughness: .8}), 4), oarI = new THREE.InstancedMesh(oarG, new THREE.MeshStandardMaterial({color: 0xe8c418, roughness: .6}), 4);
    const wakeM = new THREE.ShaderMaterial({uniforms: {uTime: U.uTime}, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `varying vec2 vU;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() { vU = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
#include <logdepthbuf_vertex>
}`,
      fragmentShader: `uniform float uTime; varying vec2 vU;
#include <logdepthbuf_pars_fragment>
void main() {
#include <logdepthbuf_fragment>
  float u = vU.x, v = abs(vU.y - .5) * 2., arm = abs(v - u * .9), f = exp(-arm * arm * 90.) * (1. - u) * (.6 + .4 * sin(u * 60. - uTime * 4.));
  gl_FragColor = vec4(vec3(.85, .9, .95) * f * .55, 1.); }`});
    const wake = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(-.5, 0, 0), wakeM, 4); wake.frustumCulled = false;
    const rowSegs = D2.segs.length > 1 ? D2.segs.slice(1) : D2.segs; // не в доке 4: там марина
    for (let i = 0; i < 4; i++) { const seg = rowSegs[i % rowSegs.length]; boats.push({seg, s: (i * .37) % 1, v: (i % 2 ? 1 : -1) * (.018 + i * .003)}); }
    hullI.castShadow = rowI.castShadow = true; hullI.frustumCulled = rowI.frustumCulled = oarI.frustumCulled = false; G.add(hullI, rowI, oarI, wake);
    const om = new THREE.Matrix4(), oq = new THREE.Quaternion(), op = new THREE.Vector3(), osc = new THREE.Vector3(), o2 = new THREE.Vector3(), e1 = new THREE.Euler();
    madero.dawnMove = (dt, t) => {
      for (let i = 0; i < NG; i++) { const g = gs[i]; g.a += g.w * dt; const fl = Math.sin(t * 7 + g.ph);
        op.set(g.c.x + Math.cos(g.a) * g.R, g.c.y + g.h + Math.sin(t * .5 + g.ph) * 2, g.c.z + Math.sin(g.a) * g.R);
        e1.set(Math.sin(g.a) * .25 * Math.sign(g.w), -g.a - Math.sign(g.w) * Math.PI / 2 + Math.PI / 2, 0, 'YXZ'); oq.setFromEuler(e1); osc.set(g.s, fl * 1.4, g.s); om.compose(op, oq, osc); gulls.setMatrixAt(i, om); }
      gulls.instanceMatrix.needsUpdate = true;
      boats.forEach((b, i) => { b.s += b.v * dt * .1; if (b.s > .97 || b.s < .03) b.v = -b.v; const sg = b.seg, k = Math.floor(b.s * (sg.length - 1)), r = sg[k], r2 = sg[Math.min(k + 2, sg.length - 1)];
        const off = (i % 2 ? .42 : .58); D2.pix(r.w + (r.e - r.w) * off, r.j, .05, op); D2.pix(r2.w + (r2.e - r2.w) * off, r2.j, .05, o2); o2.sub(op).setY(0).normalize(); if (b.v < 0) o2.negate();
        oq.setFromAxisAngle(UP, Math.atan2(-o2.z, o2.x)); osc.set(1, 1, 1); om.compose(op, oq, osc); hullI.setMatrixAt(i, om); rowI.setMatrixAt(i, om);
        const sw = Math.sin(t * 2.4 + i) * .45; e1.set(0, Math.atan2(-o2.z, o2.x) + sw, 0); oq.setFromEuler(e1); om.compose(op, oq, osc); oarI.setMatrixAt(i, om);
        oq.setFromAxisAngle(UP, Math.atan2(-o2.z, o2.x)); osc.set(36, 1, 7); om.compose(op.clone().addScaledVector(o2, -5.4).setY(op.y + .02), oq, osc); wake.setMatrixAt(i, om); });
      hullI.instanceMatrix.needsUpdate = rowI.instanceMatrix.needsUpdate = oarI.instanceMatrix.needsUpdate = wake.instanceMatrix.needsUpdate = true;
      mist.visible = U.uDawn.value > .01; };
    madero.dawnMove(0, 0);
  }
}

// ---------- подписи ----------
const along = (p, d, m) => worldLL(p.clone().addScaledVector(d, m));
const avPt = along(obW0, avDir, -420), coPt = along(obW0, new THREE.Vector3(-avDir.z, 0, avDir.x), 300);
const LABELS = [
  ['Южная Америка', -18, -60, 0, 4e6, 4e7, 'big'], ['Атлантический океан', -38, -48, 0, 1.6e6, 3e7, 'sea'],
  ['Аргентина', -36.5, -63.5, 0, 6e5, 1.2e7], ['Уругвай', -32.6, -55.9, 0, 5e5, 8e6], ['Бразилия', -11, -51, 0, 4e6, 3e7],
  ['Ла-Плата · устье', -35.05, -57.1, 0, 5e4, 3e6, 'sea'], ['Буэнос-Айрес', -34.62, -58.45, 0, 1.2e4, 4e6, 'city'],
  ['Монтевидео', -34.9011, -56.1645, 0, 8e4, 2.5e6], ['Колония-дель-Сакраменто', -34.4714, -57.8442, 0, 3e4, 6e5], ['Дельта Параны', -34.2, -58.75, 0, 4e4, 1.2e6],
  ['Ла-Плата (город)', -34.9214, -57.9545, 0, 4e4, 9e5],
  ['Обелиск · 67,5 м', () => ob.lat, () => ob.lon, 72, 0, 1.4e4, 'key'],
  ['Авенида 9 де Хулио', avPt.lat, avPt.lon, 6, 0, 7e3], ['Авенида Корриентес', coPt.lat, coPt.lon, 6, 0, 4e3],
  ['Театр Колон', -34.60108, -58.38326, 30, 0, 4e3], ['Каса Росада', -34.60806, -58.37028, 25, 0, 6e3], ['Конгресс', -34.60972, -58.39250, 80, 0, 6e3],
  ['Пуэрто-Мадеро', -34.6110, -58.3632, 10, 0, 9e3], ['Torres El Faro · 160 м (OSM)', faroLL.lat, faroLL.lon, 170, 0, 1.2e4, 'key'], ['Резерват Костанера-Сур', -34.6150, -58.3520, 5, 0, 9e3],
].map(([t, lat, lon, h, dmin, dmax, cls]) => { const e = document.createElement('div'); e.className = 'lbl ' + (cls || ''); e.textContent = t; document.getElementById('labels').append(e);
  return {e, lat, lon, h, dmin, dmax, p: null}; });
const proj = new THREE.Vector3();
function placeLabels(alt) {
  const w = stage.clientWidth, hgt = stage.clientHeight, cp = camera.position;
  for (const L of LABELS) {
    if (!L.p) { const lat = typeof L.lat === 'function' ? L.lat() : L.lat, lon = typeof L.lon === 'function' ? L.lon() : L.lon; L.p = geo(lat, lon, L.h + (L.h > 0 ? heightLL(lat, lon) : 0)); L.up = L.p.clone().sub(CENTER).normalize(); }
    const dist = cp.distanceTo(L.p), show = dist > L.dmin && dist < L.dmax && L.up.dot(proj.copy(cp).sub(L.p).normalize()) > -0.02;
    proj.copy(L.p).project(camera);
    const vis = show && proj.z < 1 && Math.abs(proj.x) < 1.1 && Math.abs(proj.y) < 1.1;
    L.e.style.opacity = vis ? 1 : 0;
    if (vis) L.e.style.transform = `translate(${(proj.x * .5 + .5) * w}px,${(-proj.y * .5 + .5) * hgt}px)`;
  }
}

// ---------- камера: цель на земле, дальность, курс, наклон ----------
const st = {lat: O.lat, lon: O.lon, h: 0, d: 2.4e7, hd: 0, pt: 89.9};
const ptMin = d => d < 2.5e4 ? 3 : Math.min(89.9, 3 + 86.9 * THREE.MathUtils.smoothstep(Math.log(d), Math.log(2.5e4), Math.log(2e6)));
const basis = (lat, lon) => { const p = geo(lat, lon, 0), up = p.clone().sub(CENTER).normalize(), n = geo(lat + 1e-3, lon, 0).sub(p); n.addScaledVector(up, -n.dot(up)).normalize(); return {p, up, n, e: new THREE.Vector3().crossVectors(n, up).normalize()}; };
let path = null, mode = 'free';
function applyCamera() {
  const {up, n, e} = basis(st.lat, st.lon), Tg = geo(st.lat, st.lon, st.h);
  const hd = st.hd * D, pt = st.pt * D, fwd = n.clone().multiplyScalar(Math.cos(hd)).addScaledVector(e, Math.sin(hd));
  camera.position.copy(Tg).addScaledVector(up, st.d * Math.sin(pt)).addScaledVector(fwd, -st.d * Math.cos(pt));
  // не уходить под землю
  const c = worldLL(camera.position), g = heightLL(c.lat, c.lon) + 2, alt = camera.position.distanceTo(CENTER) - R;
  if (alt < g) camera.position.addScaledVector(up, g - alt);
  camera.up.copy(fwd).multiplyScalar(Math.sin(pt)).addScaledVector(up, Math.cos(pt)).normalize();
  camera.lookAt(Tg);
}

// пролёты: функция времени -> позиция и точка взгляда
let tween = null;
const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
function flyTo(to, dur = 6) {
  path = null; const from = {...st}, dist = geo(from.lat, from.lon).distanceTo(geo(to.lat ?? from.lat, to.lon ?? from.lon));
  let dh = ((to.hd ?? from.hd) - from.hd) % 360; if (dh > 180) dh -= 360; if (dh < -180) dh += 360;
  const bump = Math.max(0, Math.log(dist * 1.6 + 1) - Math.max(Math.log(from.d), Math.log(to.d ?? from.d)));
  tween = {t: 0, dur, f: k => { const e = ease(k);
    st.lat = from.lat + ((to.lat ?? from.lat) - from.lat) * e; st.lon = from.lon + ((to.lon ?? from.lon) - from.lon) * e; st.h = from.h + ((to.h ?? from.h) - from.h) * e;
    st.d = Math.exp(Math.log(from.d) + (Math.log(to.d ?? from.d) - Math.log(from.d)) * e + bump * Math.sin(Math.PI * e));
    st.hd = from.hd + dh * e; st.pt = from.pt + ((to.pt ?? from.pt) - from.pt) * ease(Math.min(1, Math.max(0, k * 1.25 - .25))); }};
}
const obHere = () => ({lat: ob.lat, lon: ob.lon, h: heightLL(ob.lat, ob.lon) + 30});
const ACTIONS = {
  space() { mode = 'free'; flyTo({lat: O.lat, lon: O.lon, h: 0, d: 2.4e7, hd: 0, pt: 89.9}, 7); },
  zoom() { mode = 'free'; if (st.d < 1e6) { st.d = 2.4e7; st.pt = 89.9; st.hd = 0; st.lat = O.lat; st.lon = O.lon; }
    flyTo({...obHere(), d: 900, hd: 205, pt: 32}, 11); },
  faroNight() { pinHour(21.75); if (mode !== 'orbitF' && mode !== 'path') flyFaro(); },
  obeliskNight() { pinHour(21.5); if (mode !== 'orbit') ACTIONS.obelisk(); },
  obelisk() { if (mode === 'orbit') { mode = 'free'; return; } const go = () => { mode = 'orbit'; orbitT = 0; }; if (st.d > 3000) { flyTo({...obHere(), d: 160, hd: st.hd, pt: 18}, 6); tween.done = go; } else go(); },
  madero() { if (mode === 'path') { mode = 'free'; path = null; return; } flyMadero(); },
  maderoDawn() { if (mode === 'path') { mode = 'free'; path = null; return; } pinHour(6.1); flyMadero(false, true); },
  maderoNight() { if (mode === 'path') { mode = 'free'; path = null; return; } pinHour(21.25); flyMadero(true); },
  avenueNight() { if (mode === 'path') { mode = 'free'; path = null; return; } pinHour(21); flyAvenue(true); },
  avenue() { if (mode === 'path') { mode = 'free'; path = null; return; } flyAvenue(); },
  faro() { if (mode === 'orbitF' || mode === 'path') { mode = 'free'; path = null; return; } flyFaro(); },
};
let orbitT = 0, faroOrbit = null;
// пролёт вдоль 9 де Хулио: с юга на север на 25–45 м, у Обелиска — дуга в стороне от оси
function flyAvenue(night = false) {
  mode = 'free'; const F = avenueFx, [A0, A1] = F.range, a0 = A0 + 190;
  const tg = F.P(a0, 0, 10), c = worldLL(tg), {n, e} = basis(c.lat, c.lon), dir = new THREE.Vector3().subVectors(F.P(a0 + 100, 0), F.P(a0, 0)).setY(0).normalize();
  flyTo({lat: c.lat, lon: c.lon, h: heightLL(c.lat, c.lon) + 10, d: 170, pt: 12, hd: Math.atan2(dir.dot(e), dir.dot(n)) / D}, st.d > 5000 ? 8 : 4);
  tween.done = () => {
    mode = 'path'; const pos = [camera.position.clone()], look = [tg.clone()];
    for (let al = A0 + 170; al <= A1 - 60; al += 110) {
      const k = Math.exp(-((al / 170) ** 2)), side = 48 * k, h = night ? 15 + 5 * Math.sin(al / 260) + 26 * k : 26 + 9 * Math.sin(al / 260) + 22 * k;
      pos.push(F.P(al, side, h)); look.push(k > .25 ? ob.base.clone().setY(ob.base.y + 30 + 10 * (1 - k)) : F.P(al + 150, 0, night ? 3 : 6));
    }
    const cp = new THREE.CatmullRomCurve3(pos, false, 'centripetal'), cl = new THREE.CatmullRomCurve3(look, false, 'centripetal'), dur = pos.length * (night ? 4.4 : 3.4);
    path = {t: 0, dur, avenue: true, focus: () => camera.position, f: k => { const e2 = k < .04 ? k * k / .08 : k > .96 ? 1 - (1 - k) ** 2 / .08 : k - .02; const u = THREE.MathUtils.clamp(e2, 0, 1);
      camera.position.copy(cp.getPoint(u)); camera.up.copy(camera.position).sub(CENTER).normalize(); camera.lookAt(cl.getPoint(u)); },
      done() { const L = cl.getPoint(1), c2 = worldLL(L); mode = 'free'; Object.assign(st, {lat: c2.lat, lon: c2.lon, h: heightLL(c2.lat, c2.lon) + 6, d: camera.position.distanceTo(L), pt: 12}); applyCamera(); } };
  };
}
// пролёт над Пуэрто-Мадеро: над водой доков с севера на юг, мимо Puente de la Mujer и фрегата, в конце — на El Faro
function flyMadero(night = false, dawn = false) {
  mode = 'free'; const D2 = docks, mid = [];
  for (const seg of D2.segs) for (let k = 0; k < seg.length; k += 6) mid.push(D2.pix((seg[k].w + seg[k].e) / 2, seg[k].j + .5, 0));
  if (mid.length < 4) return;
  const pts = [mid[0]]; for (const p of mid) if (p.distanceTo(pts[pts.length - 1]) > 120) pts.push(p);
  const first = pts[0], dir0 = pts[1].clone().sub(first).setY(0).normalize(), c = worldLL(first), {n, e} = basis(c.lat, c.lon);
  flyTo({lat: c.lat, lon: c.lon, h: heightLL(c.lat, c.lon) + 15, d: 260, pt: 18, hd: Math.atan2(dir0.dot(e), dir0.dot(n)) / D}, st.d > 5000 ? 8 : 4);
  tween.done = () => {
    mode = 'path'; const pos = [camera.position.clone()], look = [first.clone().setY(first.y + 10)];
    const shipC = madero.shipList.map(s => s.c), bt = madero.bridgeTop;
    pts.forEach((p, i) => { const side = (i % 2 ? 1 : -1) * 25, d = (pts[i + 1] || p.clone().add(dir0)).clone().sub(pts[i - 1] || p).setY(0).normalize(), sd = new THREE.Vector3(-d.z, 0, d.x);
      pos.push(p.clone().addScaledVector(sd, night ? side * .8 : side).setY(p.y + (night ? 17 + 7 * Math.sin(i * .9) : dawn ? 20 + 8 * Math.sin(i * .9) : 32 + 14 * Math.sin(i * .9))));
      let L = (pts[i + 2] || pts[i + 1] || p).clone().setY(p.y + 6); for (const q of [...shipC, bt].filter(Boolean)) if (q.distanceTo(p) < 140) L = q.clone().setY(q.y + 12); look.push(L); });
    if (dawn) { // на рассвете: разворот на восток, подъём над Костанерой — солнце встаёт над Ла-Платой
      const sh = U.uSun.value.clone().setY(0).normalize(), last = pts[pts.length - 1], sunFar = s0 => s0.clone().addScaledVector(sh, 4000).setY(s0.y + 4000 * Math.max(U.uSun.value.y, .01) / Math.hypot(U.uSun.value.x, U.uSun.value.z) - 15);
      for (const [dd, hh] of [[260, 45], [620, 80], [980, 120]]) { const q = last.clone().lerp(penthouse.center, .3).addScaledVector(sh, dd); pos.push(q.setY(last.y + hh)); look.push(sunFar(q)); }
    } else { const fc = penthouse.center.clone(); pos.push(pts[pts.length - 1].clone().lerp(fc, .45).setY(fc.y + 110)); look.push(fc.clone().setY(fc.y + 90)); }
    const cp = new THREE.CatmullRomCurve3(pos, false, 'centripetal'), cl = new THREE.CatmullRomCurve3(look, false, 'centripetal'), dur = pos.length * (night ? 5.4 : dawn ? 5 : 4.2);
    path = {t: 0, dur, avenue: true, focus: () => camera.position, f: k => { const u = THREE.MathUtils.clamp(k < .05 ? k * k / .1 : k > .95 ? 1 - (1 - k) ** 2 / .1 : k - .025, 0, 1);
      camera.position.copy(cp.getPoint(u)); camera.up.copy(camera.position).sub(CENTER).normalize(); camera.lookAt(cl.getPoint(u)); },
      done() { path = {avenue: true}; stop(); } };
  };
}
function flyFaro() {
  mode = 'path'; tween = null;
  const P = penthouse, out = P.out, u = P.u, start = camera.position.clone(), look0 = geo(st.lat, st.lon, st.h);
  const T0 = P.terrace, tub = P.tub, top = P.top;
  const off = (base, a, b, h) => base.clone().addScaledVector(u, a).addScaledVector(out, b).setY(base.y + h);
  const pos = [start, ob.top.clone().setY(ob.top.y + 140).addScaledVector(avDir, -60), off(P.center, -120, 330, 230), off(P.center, -60, 140, 190),
    off(T0, -P.len * .62, 20, 7), off(T0, -P.len * .42, 3.6, 2.2), off(T0, -P.len * .12, .9, 3.3), off(T0, P.len * .1, 1.6, 2.3), off(T0, P.len * .36, 3.2, 2.4),
        off(P.center, P.len * 1.2, 40, 205), off(P.center, 30, -160, 260), off(P.center, -200, -120, 200), off(P.center, -260, 160, 150), off(P.center, -60, 320, 120)];
  const look = [look0, P.top.clone(), P.top.clone(), off(T0, 0, 0, 0), tub, off(T0, -P.len * .27, -.8, .4), off(T0, -P.len * .02, -4, 1.1), tub, off(T0, -P.len * .15, -1.5, 1.2), top.clone().setY(top.y - 30), top.clone().setY(top.y - 60), top.clone().setY(top.y - 60), top.clone().setY(top.y - 80), top.clone().setY(top.y - 80)];
  const cp = new THREE.CatmullRomCurve3(pos, false, 'centripetal'), cl = new THREE.CatmullRomCurve3(look, false, 'centripetal');
  // длительность каждого участка, с: над Обелиском, к Пуэрто-Мадеро, к башням, к террасе, вдоль террасы, подъём и облёт
  const segs = [4, 7, 5, 5, 5, 6, 6, 5, 5, 5, 5, 5, 6], cum = [0]; for (const d of segs) cum.push(cum.at(-1) + d);
  const dur = cum.at(-1), n = pos.length - 1;
  path = {t: 0, f: k => { const tt = k * dur; let i = 0; while (i < n - 1 && cum[i + 1] < tt) i++;
    let f = (tt - cum[i]) / segs[i]; if (i === 0) f = f * f; if (i === n - 1) f = 1 - (1 - f) ** 2;
    const e = Math.min((i + f) / n, 1); camera.position.copy(cp.getPoint(e)); const L = cl.getPoint(e);
    camera.up.copy(camera.position).sub(CENTER).normalize(); camera.lookAt(L); }, dur, done() { // дальше непрерывный облёт башен, продолжая с той же точки
      const Tg = P.orbitTarget, c = worldLL(Tg), {up, n, e} = basis(c.lat, c.lon), rel = camera.position.clone().sub(Tg), d = rel.length(), fwd = rel.clone().addScaledVector(up, -rel.dot(up)).negate().normalize();
      Object.assign(st, {lat: c.lat, lon: c.lon, h: Tg.distanceTo(CENTER) - R, d, pt: Math.asin(rel.dot(up) / d) / D, hd: Math.atan2(fwd.dot(e), fwd.dot(n)) / D}); faroOrbit = {t: 0, d0: d, pt0: st.pt}; mode = 'orbitF'; } };
}

// ---------- ввод ----------
const pointers = new Map(); let lastPinch = 0;
canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, {x: e.clientX, y: e.clientY, b: e.button, s: e.shiftKey || e.ctrlKey || e.metaKey}); stop(); });
canvas.addEventListener('pointerup', e => { pointers.delete(e.pointerId); lastPinch = 0; });
canvas.addEventListener('pointercancel', e => { pointers.delete(e.pointerId); lastPinch = 0; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
function stop() { if (mode === 'path' && path?.avenue) { // остаться там, куда смотрела камера
    const f = new THREE.Vector3(); camera.getWorldDirection(f); const T = camera.position.clone().addScaledVector(f, 120), c = worldLL(T), {up, n, e} = basis(c.lat, c.lon), fh = f.clone().addScaledVector(up, -f.dot(up)).normalize();
    mode = 'free'; path = null; Object.assign(st, {lat: c.lat, lon: c.lon, h: T.distanceTo(CENTER) - R, d: 120, pt: Math.asin(THREE.MathUtils.clamp(-f.dot(up), -1, 1)) / D, hd: Math.atan2(fh.dot(e), fh.dot(n)) / D}); }
  else if (mode === 'path') { const c = worldLL(camera.position); mode = 'free'; path = null; const f = worldLL(penthouse.center); Object.assign(st, {lat: f.lat, lon: f.lon, h: 120, d: camera.position.distanceTo(penthouse.center), pt: 15}); } tween = null; if (mode === 'orbit' || mode === 'orbitF') mode = 'free'; }
canvas.addEventListener('pointermove', e => {
  const p = pointers.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (pointers.size === 2) { const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (lastPinch) zoom(lastPinch / d); lastPinch = d; st.pt = THREE.MathUtils.clamp(st.pt + dy * .1, ptMin(st.d), 89.9); return; }
  if (p.b === 2 || p.s) { st.hd = (st.hd - dx * .25) % 360; st.pt = THREE.MathUtils.clamp(st.pt + dy * .2, ptMin(st.d), 89.9); return; }
  const mpp = 2 * st.d * Math.tan(camera.fov * D / 2) / stage.clientHeight, h = st.hd * D;
  const de = -dx * mpp, dn = dy * mpp / Math.max(Math.sin(st.pt * D), .35);
  const E = de * Math.cos(h) - dn * Math.sin(h) * -1, Nn = dn * Math.cos(h) - de * Math.sin(h);
  st.lat = THREE.MathUtils.clamp(st.lat + Nn / 111195, -85, 85); st.lon += E / (111195 * Math.cos(st.lat * D));
  st.h = st.d < 2e4 ? heightLL(st.lat, st.lon) : 0;
});
function zoom(k) { st.d = THREE.MathUtils.clamp(st.d * k, 12, 3e7); st.pt = Math.max(st.pt, ptMin(st.d)); }
canvas.addEventListener('wheel', e => { e.preventDefault(); stop(); zoom(Math.exp(e.deltaY * .0012)); }, {passive: false});
for (const b of document.querySelectorAll('[data-act]')) b.addEventListener('click', () => ACTIONS[b.dataset.act]());
const hour = document.getElementById('hour'), haze = document.getElementById('haze'), dataOnly = document.getElementById('dataonly');
function readSun() { const s = setSun(+hour.value); document.getElementById('hourOut').textContent = `${Math.floor(hour.value)}:${String(Math.round(hour.value % 1 * 60)).padStart(2, '0')} · Солнце ${s.alt.toFixed(0)}°`; }
// Сцены «ночью» и «на рассвете» закрепляют время: общие солнечные часы (sun-clock.js) двигают ползунок каждые 20 с и иначе вернули бы текущее время.
// Закрепление снимает движение ползунка рукой или кнопка «Синхронно» на плашке часов.
let pinned = null;
function pinHour(v) { pinned = v; hour.value = v; readSun(); }
hour.addEventListener('input', e => { if (e.isTrusted) pinned = null; else if (pinned != null && hour.dataset.sunClock === '1') hour.value = pinned; readSun(); });
addEventListener('click', e => { if (e.isTrusted && e.target.tagName === 'BUTTON' && /Синхрон/.test(e.target.textContent)) pinned = null; }, true); haze.addEventListener('input', () => { U.uHaze.value = +haze.value; readSun(); });
dataOnly.addEventListener('change', () => { const on = dataOnly.checked; U.uData.value = on ? 1 : 0; for (const o of recon) o.visible = !on; obelisk.visible = !on; osmReplaced.visible = on; });
readSun();

// ---------- кадр ----------
function resize() { const w = stage.clientWidth, h = stage.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
new ResizeObserver(resize).observe(stage); resize();
const clock = new THREE.Clock(), alt = document.getElementById('alt');
let frames = 0;
function frame() { step(Math.min(clock.getDelta(), .1)); requestAnimationFrame(frame); }
function step(dt, frozen) {
  U.uTime.value += dt;
  if (tween) { tween.t += dt / tween.dur; tween.f(Math.min(tween.t, 1)); if (tween.t >= 1) { const d = tween.done; tween = null; d?.(); } }
  if (mode === 'orbit') { orbitT += dt; Object.assign(st, obHere()); st.d = 100 + 50 * Math.sin(orbitT * .19); st.pt = 5 + 27 * (.5 + .5 * Math.sin(orbitT * .11 + 1.2)); st.h -= 8 * (1 - (st.pt - 5) / 27); st.hd = (st.hd + dt * 7) % 360; }
  if (mode === 'orbitF') { const o = faroOrbit, k = Math.min(o.t / 6, 1), s = k * k * (3 - 2 * k); o.t += dt;
    const d1 = 210 + 35 * Math.sin(o.t * .12), p1 = 30 + 12 * (.5 + .5 * Math.sin(o.t * .09 + 2)); /* выше соседних высоток Пуэрто-Мадеро */ st.d = o.d0 + (d1 - o.d0) * s; st.pt = o.pt0 + (p1 - o.pt0) * s; st.hd = (st.hd + dt * 6 * s) % 360; }
  if (frozen) {} else if (mode === 'path' && path) { path.t += dt / path.dur; path.f(Math.min(path.t, 1)); if (path.t >= 1) { const d = path.done; path = null; d(); } }
  else applyCamera();
  if (embed && mode === 'free' && !tween && !pointers.size) st.hd = (st.hd + dt * 4) % 360;
  const a = camera.position.distanceTo(CENTER) - R;
  camera.near = Math.max(.3, a * .002); camera.far = 2e8; camera.updateProjectionMatrix();
  sky.position.copy(camera.position); stars.position.copy(camera.position); sky.scale.setScalar(Math.max(1, camera.near * .05)); stars.scale.setScalar(Math.max(1, camera.near * .05));
  stars.visible = U.uNight.value > .3 || a > 6e4; stars.material.color.setScalar(THREE.MathUtils.smoothstep(a, 3e4, 1.2e5) * .9 + U.uNight.value * .6);
  // тени вокруг точки интереса
  const focus = mode === 'path' ? (path?.focus ? path.focus() : penthouse.center) : geo(st.lat, st.lon, st.h), S = THREE.MathUtils.clamp((mode === 'path' ? 260 : st.d) * 1.1, 120, 2600);
  sun.castShadow = a < 3e4 && U.uSun.value.y > 0;
  sun.position.copy(focus).addScaledVector(U.uSun.value, S * 2); sun.target.position.copy(focus);
  Object.assign(sun.shadow.camera, {left: -S, right: S, top: S, bottom: -S, near: 1, far: S * 4}); sun.shadow.camera.updateProjectionMatrix();
  penthouse.lampM.emissiveIntensity = U.uNight.value * 3; penthouse.night(U.uNight.value); if (a < 3000 && !frozen) penthouse.life(dt, U.uTime.value);
  if (a < 4e4 && bodies.visible) moveCars(dt);
  madero.night(U.uNight.value); if (a < 4000 && !frozen) { madero.move(dt); madero.dawnMove(dt, U.uTime.value); }
  avenueFx.t += dt; avenueFx.tick(dt, avenueFx.t); if (a < 6000 && !frozen) avenueFx.move(dt);
  obNight.update(U.uNight.value); obLife.t += dt; obLife.night(U.uNight.value); headM.emissiveIntensity = U.uNight.value * 5; tailM.emissiveIntensity = .3 + U.uNight.value * 3; if (a < 3000 && !frozen) obLife.move(dt);
  renderer.render(scene, camera);
  placeLabels(a);
  if (++frames % 6 === 0) { const c = worldLL(camera.position); alt.textContent = `высота ${a > 1e4 ? (a / 1000).toFixed(a > 1e5 ? 0 : 1) + ' км' : Math.round(a) + ' м'} · ${Math.abs(c.lat).toFixed(3)}° ю. ш. ${Math.abs(c.lon).toFixed(3)}° з. д.`; }
}
say('');
window.__ba = {roads, avDir, obW0, ob, penthouse, scene, st, ACTIONS, U, camera, renderer, sun, hemi, get mode() { return mode; },
  // отладка: один кадр по состоянию камеры (или по t пролёта к El Faro) -> JPEG
  async shot(name, s, faroT) { tween = null; if (faroT != null) { flyFaro(); path.f(faroT); mode = 'free'; path = null; } else { mode = 'free'; Object.assign(st, s); applyCamera(); }
    step(0.016, true); const url = canvas.toDataURL('image/jpeg', .85);
    await fetch('http://127.0.0.1:8799/' + name, {method: 'POST', body: url}); return name; }};
// отладка: кадр пролёта по 9 де Хулио в доле k
window.__ba.avShot = async (name, k, night) => { flyAvenue(night); const d = tween.done; tween = null; d(); path.f(k); const p = path; path = null; mode = 'free';
  step(0.016, true); await fetch('http://127.0.0.1:8799/' + name, {method: 'POST', body: canvas.toDataURL('image/jpeg', .85)}); return p.dur; };
window.__ba.mdShot = async (name, k, night, dawn) => { flyMadero(night, dawn); const d = tween.done; tween = null; d(); path.f(k); const p = path; path = null; mode = 'free'; step(0.016, true); await fetch('http://127.0.0.1:8799/' + name, {method: 'POST', body: canvas.toDataURL('image/jpeg', .85)}); return p.dur; };
window.__ba.av = avenueFx; window.__ba.madero = madero; window.__ba.obNight = obNight; window.__ba.waterLevel = waterLevel; window.__ba.heightLL = heightLL; window.__ba.docks = docks;
// отладка: то же в системе El Faro (x вдоль башен u, y — высота над основанием, z наружу v)
window.__ba.lookF = async (name, f, t) => { const P = ([x, y, z]) => faro.position.clone().addScaledVector(penthouse.u, x).addScaledVector(penthouse.v, z).setY(faro.position.y + y);
  tween = null; mode = 'free'; path = null; camera.position.copy(P(f)); camera.up.set(0, 1, 0); camera.lookAt(P(t)); camera.near = .2; camera.updateProjectionMatrix();
  step(0.016, true); await fetch('http://127.0.0.1:8799/' + name, {method: 'POST', body: canvas.toDataURL('image/jpeg', .85)}); return name; };
// отладка: кадр из точки (x вдоль проспекта, y вверх, z поперёк, метры от основания Обелиска) на точку
window.__ba.look = async (name, f, t) => { const ax = avDir, ay = new THREE.Vector3(-ax.z, 0, ax.x), P = ([x, y, z]) => ob.base.clone().addScaledVector(ax, x).addScaledVector(ay, z).setY(ob.base.y + y);
  tween = null; mode = 'free'; path = null; camera.position.copy(P(f)); camera.up.set(0, 1, 0); camera.lookAt(P(t)); camera.near = .2; camera.updateProjectionMatrix();
  const r = applyCamera; applyCamera = () => {}; step(0.016, true); applyCamera = r; const url = canvas.toDataURL('image/jpeg', .85); await fetch('http://127.0.0.1:8799/' + name, {method: 'POST', body: url}); return name; };
document.documentElement.classList.add('ready');
if (embed) { flyTo({...obHere(), d: 900, hd: 205, pt: 32}, 12); } else ACTIONS.zoom();
requestAnimationFrame(frame);

// ---------- «Как улучшить Буэнос-Айрес»: проверки по загруженным данным ----------
{
  const mpp = (tw * 2446 * c0 / 1024).toFixed(1), obH = ob.top.y - ob.base.y, waterAtOb = (() => { const u = (lonT(ob.lon) - tx) / tw, v = (latT(ob.lat) - ty) / th; return {u, v}; })();
  const demVals = []; for (let i = 0; i < dem.length; i += 97) demVals.push(dem[i] * .25); demVals.sort((a, b) => a - b);
  const items = [
    ['ok', 'Обелиск: высота модели 67,5 м', `в модели ${obH.toFixed(2)} м, основание 6,8 м по справочнику города; в OSM ${obPts.length ? 'есть контур 7×7 м до 63 м и вершина до 68 м' : 'контура нет'}. Сужение до 3,5 м, вершина, окна и дверь — условны.`, Math.abs(obH - 67.5) < .01],
    ['ok', 'Ось 9 де Хулио взята из данных', `азимут ${avenue}° по широким улицам OSM в радиусе 260 м; по нему ориентированы Обелиск и подписи.`, avenue > 0],
    ['warn', 'Высоты зданий', `${stats.placeholder} из ${stats.records} контуров имеют заглушку 5 м; для ${stats.inferred} широких высота оценена 9–36 м по правилу из mesh.rs. Нужен слой высот GCBA или LiDAR.`, stats.placeholder / stats.records < .3],
    ['warn', 'Нет ортофото высокого разрешения', `город — план OpenFreeMap ${mpp} м/пкс, окрестности — Sentinel-2 (≈48 м/пкс в этой мозаике). Заменить на ортофото GCBA при совместимой лицензии.`, false],
    ['ok', 'Вода Ла-Платы по маскам', `доля воды: план ${(meta.stats.waterPlan * 100).toFixed(1)} %, Sentinel ${(meta.stats.waterLocal * 100).toFixed(1)} %, регион ${(meta.stats.waterRegion * 100).toFixed(1)} %. Цвет воды — бурый, как на снимке (взвесь Параны).`, meta.stats.waterLocal > .1],
    ['ok', 'Рельеф Terrarium', `медиана ${demVals[demVals.length >> 1].toFixed(1)} м, 95-й перцентиль ${demVals[Math.floor(demVals.length * .95)].toFixed(1)} м; у Обелиска ${heightLL(ob.lat, ob.lon).toFixed(1)} м.`, true],
    ['warn', 'Пропуски Sentinel-2', `${(meta.stats.localEmpty * 100).toFixed(1)} % пустых пикселей в мозаике (по README — 5,18 % в исходной оценке); там показан Blue Marble.`, meta.stats.localEmpty < .02],
    ['warn', 'Torres El Faro и пентхаус', `${faroPts.length ? 'две башни по контурам OSM, 160 м' : 'контуров OSM не найдено — размеры условные'}; белый фасад, корона, пентхаус с комнатой, террасой, джакузи, мебелью и кровлей — реконструкция по кадрам из папки Penthouse, без фототекстур.`, faroPts.length > 0],
    ['warn', 'Фототекстуры фасадов', 'в Studio 30 участков стен взяты из кадров чужих видео. Здесь они не публикуются; фасады процедурные.', false],
    ['warn', 'Деревья, машины, баки на крышах', `${stats.trees} деревьев в зелёных зонах плана, ${stats.cars} машин на ${traffic.length ? 'широких' : ''} улицах, ${stats.tanks} баков — всё процедурное. Переключатель «только данные» их скрывает.`, false],
  ];
  document.getElementById('checks').innerHTML = items.map(([kind, t, d, pass]) =>
    `<li class="${pass ? 'pass' : kind}"><b>${pass ? '✓' : kind === 'warn' ? '△' : '✗'} ${t}</b><span>${d}</span></li>`).join('');
  document.getElementById('nums').textContent = `${stats.records} контуров и ${stats.rim} объёмов кольца OSM · ${roads.length} линий улиц · ${stats.trees} деревьев`;
}
