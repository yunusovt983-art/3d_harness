// Луна: орбита от контрольных точек nbody.rs (Йошида-6), вращение IAU, фазы, либрации,
// равновесный прилив на Земле, удаление Луны. Единицы сцены: 1000 км; эклиптика J2000.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as E from './planet-data/ephem.js';

const $ = id => document.getElementById(id);
const KU = 1000;                     // km per scene unit
const H = 1 / 128, EVERY = 8;         // step and sample stride (1/16 day), as nbody.rs step
const SAMPLE = H * EVERY;
let A, P;                             // anchors, moon.json
const toThree = (v, out = new THREE.Vector3()) => out.set(v[0], v[2], -v[1]);

// ---------- ephemeris: one integrated year per anchor ----------
const cache = new Map();
function yearTrack(year) {
  if (cache.has(year)) return cache.get(year);
  const bodies = [{ p: A.pos(year, 8), v: A.vel(year, 8), gm: A.GM[8] }];
  for (const k of [0, 1, 3, 4, 5, 6, 7]) { const s = A.system(year, k); bodies.push({ p: s.p, v: s.v, gm: s.gm }); }
  const iE = bodies.length; bodies.push({ p: A.pos(year, 2), v: A.vel(year, 2), gm: A.GM[2] });
  const iM = bodies.length; bodies.push({ p: A.pos(year, 9), v: A.vel(year, 9), gm: A.GM[9] });
  const axis = E.eqToEcl([0, 0, 1]), jr2 = P.earth_j2 * (P.earth_equatorial_km / E.AU) ** 2;
  const steps = Math.round(E.YEAR / H), n = steps / EVERY + 1;
  const moon = new Float64Array(6 * n), sun = new Float64Array(6 * n);   // geocentric pos+vel
  const t0 = performance.now();
  const end = E.integrate(bodies, H, steps, (x, a) => E.j2Pair(x, a, iE, iM, axis, jr2, A.GM[2], A.GM[9]), (s, p, v) => {
    const k = 6 * (s / EVERY);
    for (let j = 0; j < 3; j++) {
      moon[k + j] = p[3 * iM + j] - p[3 * iE + j]; moon[k + 3 + j] = v[3 * iM + j] - v[3 * iE + j];
      sun[k + j] = p[j] - p[3 * iE + j]; sun[k + 3 + j] = v[j] - v[3 * iE + j];
    }
  }, EVERY);
  const geo = [0, 1, 2].map(j => end.p[3 * iM + j] - end.p[3 * iE + j]);
  const ref = E.add(A.pos(year + 1, 9), A.pos(year + 1, 2), -1);
  const t = { year, t0: year * E.YEAR, n, moon, sun, ms: performance.now() - t0,
    endKm: E.len(E.add(geo, ref, -1)) * E.AU,
    earthKm: E.len(E.add([0, 1, 2].map(j => end.p[3 * iE + j]), A.pos(year + 1, 2), -1)) * E.AU };
  cache.set(year, t);
  return t;
}
const LIMIT = E.YEARS - 1;
function geoAt(d) {
  let year = Math.floor(d / E.YEAR);
  year = Math.max(-E.YEARS, Math.min(LIMIT, year));
  const t = yearTrack(year);
  const x = Math.max(0, Math.min((d - t.t0) / SAMPLE, t.n - 1.000001));
  const i = Math.floor(x), u = x - i;
  const pick = (arr, k) => [arr[6 * k], arr[6 * k + 1], arr[6 * k + 2]];
  const vel = (arr, k) => [arr[6 * k + 3], arr[6 * k + 4], arr[6 * k + 5]];
  return {
    moon: E.hermite(pick(t.moon, i), vel(t.moon, i), pick(t.moon, i + 1), vel(t.moon, i + 1), u, SAMPLE),
    sun: E.hermite(pick(t.sun, i), vel(t.sun, i), pick(t.sun, i + 1), vel(t.sun, i + 1), u, SAMPLE),
  };
}

// ---------- rotation models ----------
// IAU WGCCRE 2015 Moon (Archinal et al. 2018), d days and T centuries from J2000 TDB.
function moonFrame(d) {
  const T = d / 36525, s = x => Math.sin(x * E.D2R), c = x => Math.cos(x * E.D2R);
  const e = [0, 125.045 - 0.0529921 * d, 250.089 - 0.1059842 * d, 260.008 + 13.0120009 * d, 176.625 + 13.3407154 * d,
    357.529 + 0.9856003 * d, 311.589 + 26.4057084 * d, 134.963 + 13.0649930 * d, 276.617 + 0.3287146 * d,
    34.226 + 1.7484877 * d, 15.134 - 0.1589763 * d, 119.743 + 0.0036096 * d, 239.961 + 0.1643573 * d, 25.053 + 12.9590088 * d];
  const ra = 269.9949 + 0.0031 * T - 3.8787 * s(e[1]) - 0.1204 * s(e[2]) + 0.0700 * s(e[3]) - 0.0172 * s(e[4])
    + 0.0072 * s(e[6]) - 0.0052 * s(e[10]) + 0.0043 * s(e[13]);
  const dec = 66.5392 + 0.0130 * T + 1.5419 * c(e[1]) + 0.0239 * c(e[2]) - 0.0278 * c(e[3]) + 0.0068 * c(e[4])
    - 0.0029 * c(e[6]) + 0.0009 * c(e[7]) + 0.0008 * c(e[10]) - 0.0009 * c(e[13]);
  const W = 38.3213 + 13.17635815 * d - 1.4e-12 * d * d + 3.5610 * s(e[1]) + 0.1208 * s(e[2]) - 0.0642 * s(e[3])
    + 0.0158 * s(e[4]) + 0.0252 * s(e[5]) - 0.0066 * s(e[6]) - 0.0047 * s(e[7]) - 0.0046 * s(e[8]) + 0.0028 * s(e[9])
    + 0.0052 * s(e[10]) + 0.0040 * s(e[11]) + 0.0019 * s(e[12]) - 0.0044 * s(e[13]);
  return E.bodyFrame(ra, dec, W);
}
// Earth: fixed J2000 pole (as nbody.rs SHAPE), GMST for the prime meridian (UT ≈ TDB here).
// bodyFrame counts W from the node at α0 + 90°, so for α0 = 0 the meridian is at RA = W + 90°.
const earthFrameFixed = d => E.bodyFrame(0, 90, 280.46061837 + 360.98564736629 * d - 90);

// Body frame → three.js basis. Sphere UV: u = 0.5 at +x (lon 0), north +y, lon 90°E at −z.
function orient(mesh, F) {
  const x = toThree(F.X), y = toThree(F.Z), z = toThree(F.Y).negate();
  mesh.matrix.makeBasis(x, y, z).setPosition(mesh.position);
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldNeedsUpdate = true;
}

// ---------- scene ----------
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1e7);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;

// Stars: random but fixed (stylization).
{
  const g = new THREE.BufferGeometry(), n = 4000, pos = new Float32Array(3 * n);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const z = 2 * rnd() - 1, f = 2 * Math.PI * rnd(), r = Math.sqrt(1 - z * z);
    pos.set([r * Math.cos(f) * 5e6, z * 5e6, r * Math.sin(f) * 5e6], 3 * i);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xbbbbcc, size: 1.2, sizeAttenuation: false })));
}

const loader = new THREE.TextureLoader();
const tex = url => new Promise((ok, no) => loader.load(url, t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; ok(t); }, undefined, no));

const moonMat = new THREE.ShaderMaterial({
  uniforms: { map: { value: null }, sunDir: { value: new THREE.Vector3(1, 0, 0) }, earthPos: { value: new THREE.Vector3() }, earthLight: { value: 0 } },
  vertexShader: `varying vec3 vN; varying vec3 vP; varying vec2 vUv;
    void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.); vP = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
      gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform sampler2D map; uniform vec3 sunDir; uniform vec3 earthPos; uniform float earthLight;
    varying vec3 vN; varying vec3 vP; varying vec2 vUv;
    void main(){
      vec3 n = normalize(vN), v = normalize(cameraPosition - vP);
      float mu0 = dot(n, sunDir), mu = max(dot(n, v), 1e-3);
      float ls = mu0 > 0. ? 2.0 * mu0 / (mu0 + mu) : 0.;          // Lommel–Seeliger
      float es = max(dot(n, normalize(earthPos - vP)), 0.) * earthLight; // earthshine (approx.)
      vec3 c = texture2D(map, vUv).rgb;
      gl_FragColor = vec4(c * (ls * 0.95 + es), 1.);
      #include <colorspace_fragment>
    }`,
});
const earthMat = new THREE.ShaderMaterial({
  uniforms: { map: { value: null }, sunDir: { value: new THREE.Vector3(1, 0, 0) }, mDir: { value: new THREE.Vector3(1, 0, 0) },
    sDir: { value: new THREE.Vector3(1, 0, 0) }, am: { value: 0.36 }, as: { value: 0.16 }, exag: { value: 3e5 }, tide: { value: 1 } },
  vertexShader: `uniform vec3 mDir, sDir; uniform float am, as, exag;
    varying vec3 vN; varying vec2 vUv; varying float vZ;
    float P2(float x){ return 0.5 * (3. * x * x - 1.); }
    void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal);
      vZ = am * P2(dot(vN, mDir)) + as * P2(dot(vN, sDir));          // equilibrium tide, m
      vec3 p = position * (1. + exag * vZ / 6371000.);
      gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.); }`,
  fragmentShader: `uniform sampler2D map; uniform vec3 sunDir; uniform float tide;
    varying vec3 vN; varying vec2 vUv; varying float vZ;
    void main(){
      vec3 n = normalize(vN);
      float l = max(dot(n, sunDir), 0.);
      vec3 c = texture2D(map, vUv).rgb * (0.025 + 1.1 * l);
      float z = clamp(vZ / 0.5, -1., 1.);
      vec3 tc = z > 0. ? mix(vec3(0.91), vec3(1., .23, .17), z) : mix(vec3(0.91), vec3(.17, .36, 1.), -z);
      c = mix(c, tc * (0.05 + 0.95 * l), 0.42 * tide * (0.35 + 0.65 * abs(z)));
      gl_FragColor = vec4(c, 1.);
      #include <colorspace_fragment>
    }`,
});
const moon = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 64), moonMat);
const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 160, 80), earthMat);
scene.add(moon, earth);
const orbitLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x8f86b8, transparent: true, opacity: 0.7 }));
const sunLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffd36a }));
const nodeLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0x5a7fbf, dashSize: 8, gapSize: 6 }));
scene.add(orbitLine, sunLine, nodeLine);

// ---------- state ----------
let sim = E.dayOf(Date.now()), playing = false, mode = 'earth', orbitAt = NaN;
const view = { earthAim: new THREE.Vector3() };
const fmtDeg = (x, p = 2) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(p) + '°';
const wrap180 = x => ((x + 540) % 360) - 180;

function phaseName(elong, k) {
  if (k < 0.02) return 'новолуние';
  if (k > 0.98) return 'полнолуние';
  const wax = elong < 180;
  if (Math.abs(k - 0.5) < 0.04) return wax ? 'первая четверть' : 'последняя четверть';
  return (wax ? 'растущая ' : 'убывающая ') + (k < 0.5 ? 'серп' : 'горбатая');
}

function observe(d) {
  const g = geoAt(d);
  const F = moonFrame(d), EF = earthFrameFixed(d);
  const toMoon = g.moon, toSun = g.sun;
  const mSun = E.add(toSun, toMoon, -1), mEarth = E.scale(toMoon, -1);
  const cosi = E.dot(mSun, mEarth) / (E.len(mSun) * E.len(mEarth));
  const k = (1 + cosi) / 2;
  const elong = (((Math.atan2(toMoon[1], toMoon[0]) - Math.atan2(toSun[1], toSun[0])) / E.D2R) % 360 + 360) % 360;
  const [l, b] = E.lonLat(F, mEarth);
  const [sl, sb] = E.lonLat(F, mSun);
  const dist = E.len(toMoon) * E.AU;
  return { g, F, EF, k, i: Math.acos(cosi) / E.D2R, elong, l, b, sl, sb, dist, sunDist: E.len(toSun) * E.AU };
}

function update() {
  const o = observe(sim);
  const ms = Number($('mscale').value);
  $('msOut').textContent = ms;
  const moonPos = toThree(E.scale(o.g.moon, E.AU / KU));
  const sunDir = toThree(E.unit(E.add(o.g.sun, o.g.moon, -1)));
  const sunDirE = toThree(E.unit(o.g.sun));
  moon.position.copy(moonPos);
  orient(moon, o.F);
  moon.matrix.multiply(new THREE.Matrix4().makeScale(P.radius_km / KU * ms, P.radius_km / KU * ms, P.radius_km / KU * ms));
  earth.position.set(0, 0, 0);
  orient(earth, o.EF);
  earth.matrix.multiply(new THREE.Matrix4().makeScale(P.earth_radius_km / KU, P.earth_radius_km / KU, P.earth_radius_km / KU));
  moonMat.uniforms.sunDir.value.copy(sunDir);
  moonMat.uniforms.earthPos.value.set(0, 0, 0);
  moonMat.uniforms.earthLight.value = 0.012 * (1 - o.k);          // Earth is "full" when the Moon is new
  earthMat.uniforms.sunDir.value.copy(sunDirE);
  earthMat.uniforms.mDir.value.copy(toThree(E.unit(o.g.moon)));
  earthMat.uniforms.sDir.value.copy(sunDirE);
  const R = P.earth_radius_km * 1000, mRatio = P.gm_moon_km3_s2 / P.gm_earth_km3_s2, sRatio = A.GMkm[8] / P.gm_earth_km3_s2;
  earthMat.uniforms.am.value = mRatio * R * (P.earth_radius_km / o.dist) ** 3;
  earthMat.uniforms.as.value = sRatio * R * (P.earth_radius_km / o.sunDist) ** 3;
  earthMat.uniforms.exag.value = Number($('exag').value) * 1e5;
  earthMat.uniforms.tide.value = $('tideColor').checked ? 1 : 0;
  // Orbit trace ±15 days, refreshed when the time moves far enough.
  if (!(Math.abs(sim - orbitAt) < 0.5)) {
    orbitAt = sim;
    const pts = [];
    for (let t = -15; t <= 15; t += 0.125) pts.push(toThree(E.scale(geoAt(sim + t).moon, E.AU / KU)));
    orbitLine.geometry.dispose(); orbitLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
  }
  sunLine.geometry.dispose();
  sunLine.geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), sunDirE.clone().multiplyScalar(250)]);
  const vis = mode === 'system';
  orbitLine.visible = sunLine.visible = vis;
  earth.visible = mode !== 'earth';
  $('legend').style.display = vis && $('tideColor').checked ? 'block' : 'none';

  if (mode === 'earth') {
    // Geocentric telescope: field 1.25°, celestial north up.
    camera.position.set(0, 0, 0);
    camera.up.copy(toThree(E.eqToEcl([0, 0, 1])));
    camera.fov = 1.25 * Math.max(1, ms * 0.7); camera.near = 1; camera.far = 1e7;
    camera.lookAt(moonPos);
    camera.updateProjectionMatrix();
  } else if (mode === 'far') {
    const back = toThree(E.scale(o.F.X, -1)).multiplyScalar(60);
    camera.position.copy(moonPos).add(back);
    camera.up.copy(toThree(o.F.Z));
    camera.fov = 4; camera.near = 1; camera.far = 1e7;
    camera.lookAt(moonPos);
    camera.updateProjectionMatrix();
  }
  const ang = 2 * Math.asin(P.radius_km / o.dist) / E.D2R * 60;
  $('hud').innerHTML =
    `<b>${E.iso(sim)}</b> (TDB)<br>` +
    `Фаза: <b>${phaseName(o.elong, o.k)}</b>, освещено <b>${(o.k * 100).toFixed(1)} %</b>, фазовый угол ${o.i.toFixed(1)}°<br>` +
    `Элонгация ${o.elong.toFixed(1)}° · расстояние <b>${Math.round(o.dist).toLocaleString('ru-RU')} км</b> · диаметр ${ang.toFixed(2)}′<br>` +
    `Либрация: по долготе <b>${fmtDeg(o.l)}</b>, по широте <b>${fmtDeg(o.b)}</b><br>` +
    `Подсолнечная точка: ${fmtDeg(o.sl, 1)} д., ${fmtDeg(o.sb, 1)} ш.<br>` +
    `Прилив (равновесный): Луна ${earthMat.uniforms.am.value.toFixed(3)} м, Солнце ${earthMat.uniforms.as.value.toFixed(3)} м` +
    (ms > 1 ? `<br><span style="color:#ffd9a0">размер Луны ×${ms} для наглядности</span>` : '') +
    (mode === 'system' && Number($('exag').value) > 0 ? `<br><span style="color:#ffd9a0">горб прилива ×${$('exag').value}·10⁵</span>` : '');
  return o;
}

function setMode(m) {
  mode = m;
  document.querySelectorAll('#modes button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  controls.enabled = m === 'system';
  if (m === 'system') {
    camera.fov = 40; camera.near = 0.5; camera.far = 1e7; camera.up.set(0, 1, 0);
    const o = observe(sim);
    const mp = toThree(E.scale(o.g.moon, E.AU / KU));
    // Behind the Earth, off to the side: the tidal bulge in front, the Moon beyond it.
    const dir = mp.clone().normalize(), side = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    camera.position.copy(dir.multiplyScalar(-52)).addScaledVector(side, 34).add(new THREE.Vector3(0, 16, 0));
    controls.target.set(0, 0, 0);
    camera.updateProjectionMatrix();
    controls.update();
  }
}

// ---------- UI ----------
const pad = n => String(n).padStart(2, '0');
function syncDate() {
  const t = E.dateOf(sim);
  $('date').value = `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
}
const MIN = -E.YEARS * E.YEAR + 1, MAX = (LIMIT + 1) * E.YEAR - 1;
const setSim = d => { sim = Math.max(MIN, Math.min(MAX, d)); syncDate(); };
$('date').onchange = () => { const ms = Date.parse($('date').value + ':00Z'); if (!Number.isNaN(ms)) setSim(E.dayOf(ms)); };
$('now').onclick = () => setSim(E.dayOf(Date.now()));
$('back').onclick = () => setSim(sim - 1);
$('fwd').onclick = () => setSim(sim + 1);
$('play').onclick = () => { playing = !playing; $('play').textContent = playing ? '❚❚ Пауза' : '▶ Пуск'; $('play').classList.toggle('on', playing); };
document.querySelectorAll('#modes button').forEach(b => b.onclick = () => setMode(b.dataset.mode));

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe($('stage'));

// ---------- charts ----------
function chartBase(cv) {
  const dpr = Math.min(devicePixelRatio, 2), w = cv.clientWidth, h = cv.clientHeight;
  cv.width = w * dpr; cv.height = h * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const css = getComputedStyle(document.body);
  return { g, w, h, ink: css.getPropertyValue('--ink'), muted: css.getPropertyValue('--muted'), line: css.getPropertyValue('--line'),
    accent: css.getPropertyValue('--accent'), info: css.getPropertyValue('--info'), warn: css.getPropertyValue('--warn') };
}
function tideAt(d, lat, lon) {
  const g = geoAt(d), EF = earthFrameFixed(d);
  const la = lat * E.D2R, lo = lon * E.D2R;
  const n = E.add(E.add(E.scale(EF.X, Math.cos(la) * Math.cos(lo)), EF.Y, Math.cos(la) * Math.sin(lo)), EF.Z, Math.sin(la));
  const P2 = x => 0.5 * (3 * x * x - 1);
  const R = P.earth_radius_km, dm = E.len(g.moon) * E.AU, ds = E.len(g.sun) * E.AU;
  const zm = P.gm_moon_km3_s2 / P.gm_earth_km3_s2 * R * 1000 * (R / dm) ** 3 * P2(E.dot(n, E.unit(g.moon)));
  const zs = A.GMkm[8] / P.gm_earth_km3_s2 * R * 1000 * (R / ds) ** 3 * P2(E.dot(n, E.unit(g.sun)));
  return zm + zs;
}
let tideCenter = NaN;
function drawTide() {
  tideCenter = sim;
  const [lat, lon] = $('city').value.split(',').map(Number);
  const c = chartBase($('tideChart')), { g, w, h } = c;
  const L = 46, Rm = 12, T = 14, B = 26;
  const N = 30 * 24, ys = [];
  for (let i = 0; i <= N; i++) ys.push(tideAt(sim - 15 + i / 24, lat, lon));
  const f = 1 + P.love_k2 - P.love_h2;
  const ymax = 0.6, X = i => L + (w - L - Rm) * i / N, Y = z => T + (h - T - B) * (0.5 - z / (2 * ymax));
  g.strokeStyle = c.line; g.fillStyle = c.muted; g.font = '11px IBM Plex Mono, monospace'; g.lineWidth = 1;
  for (const z of [-0.6, -0.3, 0, 0.3, 0.6]) { g.beginPath(); g.moveTo(L, Y(z)); g.lineTo(w - Rm, Y(z)); g.stroke(); g.fillText(z.toFixed(1) + ' м', 4, Y(z) + 4); }
  for (let dd = -15; dd <= 15; dd += 5) { const x = X((dd + 15) * 24); g.fillText((dd > 0 ? '+' : '') + dd + ' сут', x - 18, h - 8); }
  g.strokeStyle = c.accent; g.globalAlpha = 0.35; g.beginPath(); g.moveTo(X(N / 2), T); g.lineTo(X(N / 2), h - B); g.stroke(); g.globalAlpha = 1;
  const plot = (k, col, width) => { g.strokeStyle = col; g.lineWidth = width; g.beginPath(); ys.forEach((z, i) => i ? g.lineTo(X(i), Y(k * z)) : g.moveTo(X(i), Y(k * z))); g.stroke(); };
  plot(1, c.info, 1.2); plot(f, c.warn, 1.2);
  g.fillStyle = c.info; g.fillText('ζ равновесный (относительно центра Земли)', L + 6, T + 10);
  g.fillStyle = c.warn; g.fillText('× (1 + k₂ − h₂) = ' + f.toFixed(2) + ': относительно дна', L + 6, T + 24);
  const range = Math.max(...ys) - Math.min(...ys);
  $('tideNote').textContent = `размах за 30 сут: ${range.toFixed(2)} м (равновесный), ${(range * f).toFixed(2)} м относительно дна`;
}
function recession() {
  const G = 6.674e-11, M = P.earth_mass_kg, m = P.moon_mass_kg, R = P.earth_radius_km * 1e3;
  const a = 384399e3, e = 0.0549, n = 2 * Math.PI / (P.sidereal_month_d * 86400);
  const adot = P.llr_recession_mm_yr * 1e-3 / (365.25 * 86400);                 // m/s
  const k2Q = adot / (3 * (m / M) * (R / a) ** 5 * n * a);
  const mu = M * m / (M + m), Lorb = mu * Math.sqrt(G * (M + m) * a * (1 - e * e));
  const torque = Lorb / (2 * a) * adot;                                           // N·m
  const omega = 7.2921159e-5, lod = 2 * Math.PI / omega;
  const dlod = lod / (omega * P.earth_moment_c_kg_m2) * torque * 36525 * 86400 * 1e3;   // ms per century
  const tc = a / (6.5 * P.llr_recession_mm_yr * 1e-3) / 1e9;                     // Gyr, constant k2/Q
  const power = torque * (omega - n);                                             // W dissipated (Moon only)
  $('kpi').innerHTML = [
    [P.llr_recession_mm_yr.toFixed(1) + ' мм/год', 'измерено LLR (Williams & Boggs 2016)'],
    [k2Q.toFixed(4), 'k₂/Q Земли, подогнано к LLR'],
    [(torque / 1e16).toFixed(2) + '·10¹⁶ Н·м', 'приливный момент сил на Луну'],
    [dlod.toFixed(2) + ' мс/век', 'удлинение суток от Луны (расчёт); по затмениям — 1,78 мс/век с учётом отскока коры'],
    [(power / 1e12).toFixed(1) + ' ТВт', 'диссипация (момент × (ω − n)); оценки по альтиметрии ~3,7 ТВт с учётом Солнца'],
    [tc.toFixed(2) + ' млрд лет', 'назад Луна «касалась» бы Земли при постоянном k₂/Q'],
  ].map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join('');
  // a(t) backward with constant k2/Q.
  const c = chartBase($('recChart')), { g, w, h } = c;
  const L = 52, Rm = 14, T = 14, B = 28, tMax = 5;
  const X = t => L + (w - L - Rm) * t / tMax, Y = r => T + (h - T - B) * (1 - r / 65);
  g.strokeStyle = c.line; g.fillStyle = c.muted; g.font = '11px IBM Plex Mono, monospace'; g.lineWidth = 1;
  for (const r of [0, 20, 40, 60]) { g.beginPath(); g.moveTo(L, Y(r)); g.lineTo(w - Rm, Y(r)); g.stroke(); g.fillText(r + ' R⊕', 6, Y(r) + 4); }
  for (let t = 0; t <= tMax; t++) g.fillText(t + ' млрд лет назад', X(t) - (t ? 40 : 0), h - 8);
  g.strokeStyle = c.info; g.lineWidth = 2; g.beginPath();
  for (let s = 0; s <= 1.0001; s += 1 / 600) {
    const t = tc * (1 - (1 - Math.min(s, 1)) ** 8);   // dense near the end, where a(t) collapses
    const r = a * Math.max(0, 1 - 6.5 * P.llr_recession_mm_yr * 1e-3 * t * 1e9 / a) ** (2 / 13) / R;
    t ? g.lineTo(X(t), Y(r)) : g.moveTo(X(t), Y(r));
  }
  g.stroke();
  g.strokeStyle = c.warn; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(X(P.age_gyr), T); g.lineTo(X(P.age_gyr), h - B); g.stroke(); g.setLineDash([]);
  g.fillStyle = c.warn; g.fillText('возраст Луны', X(P.age_gyr) - 84, T + 12);
  g.fillStyle = c.muted; g.fillText('предел Роша ≈ 2,9 R⊕', L + 6, Y(2.9) - 4);
  return { k2Q, dlod, tc };
}

// ---------- checks ----------
function checks(rec) {
  const rows = [];
  const row = (ok, what, got) => rows.push(`<tr><td class="st ${ok === null ? 'wait' : ok ? 'ok' : 'no'}">${ok === null ? 'инфо' : ok ? 'да' : 'нет'}</td><td>${what}</td><td>${got}</td></tr>`);
  const year = Math.max(-E.YEARS, Math.min(LIMIT, Math.floor(sim / E.YEAR)));
  const t = yearTrack(year);
  row(t.endKm < 5, `Луна через год против контрольной точки <code>nbody.rs</code> (год ${2000 + year}→${2001 + year})`, `${t.endKm.toFixed(2)} км; Земля ${t.earthKm.toFixed(0)} км (нет 1PN и спутников других планет как отдельных тел); счёт ${t.ms.toFixed(0)} мс`);
  // Phases in the current year: new/full moons and mean synodic month.
  const news = [], fulls = [];
  let prev = null;
  for (let d = t.t0; d < t.t0 + E.YEAR - SAMPLE; d += SAMPLE) {
    const g = geoAt(d);
    const el = (((Math.atan2(g.moon[1], g.moon[0]) - Math.atan2(g.sun[1], g.sun[0])) / E.D2R) % 360 + 360) % 360;
    if (prev !== null) {
      if (prev > 300 && el < 60) news.push(d - SAMPLE * el / (el + 360 - prev));
      if (prev < 180 && el >= 180) fulls.push(d - SAMPLE * (el - 180) / (el - prev));
    }
    prev = el;
  }
  // Least-squares slope: endpoints alone carry the ±0.3-day anomaly of single lunations.
  const slope = (xs, ys) => { const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
    return xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0); };
  const syn = slope(news.map((_, i) => i), news);
  row(null, 'Синодический месяц года (МНК по новолуниям)', `${syn.toFixed(3)} сут; многолетнее среднее ${P.synodic_month_d}: за один год отличается на сотые доли суток из-за эксцентриситета и Солнца`);
  // Syzygies of the 2026 eclipses (UTC): annular 17 Feb, total lunar 3 Mar, total solar 12 Aug; full moon 24 Dec.
  const REF = [['новолуние', 2026, 1, 17, 12, 1], ['полнолуние', 2026, 2, 3, 11, 38], ['новолуние', 2026, 7, 12, 17, 36], ['полнолуние', 2026, 11, 24, 1, 28]];
  if (year === 26) {
    const diffs = REF.map(([kind, y, mo, da, h, mi]) => {
      const ref = Date.UTC(y, mo, da, h, mi) / 864e5 - E.J2000_MS / 864e5, list = kind === 'новолуние' ? news : fulls;
      const near = list.reduce((b, f) => Math.abs(f - ref) < Math.abs(b - ref) ? f : b, Infinity);
      return (near - ref) * 1440;
    });
    const worst = Math.max(...diffs.map(Math.abs));
    row(worst < 15, 'Сизигии 2026 (затмения 17.02, 03.03, 12.08 и полнолуние 24.12) против таблиц фаз', `отклонения ${diffs.map(x => x.toFixed(0)).join(', ')} мин (TDB против UTC, без светового запаздывания)`);
  } else row(null, 'Ближайшее полнолуние модели', E.iso(fulls.find(f => f > sim) ?? fulls.at(-1)));
  // Sidereal period: least-squares slope of the unwrapped ecliptic longitude over the year.
  const ts = [], ls = [];
  let lastLon = null, turns = 0;
  for (let d = t.t0; d < t.t0 + E.YEAR - 1; d += 0.25) {
    const g = geoAt(d), lo = Math.atan2(g.moon[1], g.moon[0]);
    if (lastLon !== null && lo < lastLon - Math.PI) turns++;
    lastLon = lo; ts.push(d); ls.push(lo + 2 * Math.PI * turns);
  }
  const sid = 2 * Math.PI / slope(ts, ls);
  row(Math.abs(sid - P.sidereal_month_d) < 0.02, 'Сидерический месяц: МНК-наклон долготы Луны за год', `${sid.toFixed(3)} сут; <code>satellites.rs</code>: ${P.satellites_rs_period_d}; справочно ${P.sidereal_month_d} (относительно эклиптики J2000)`);
  // Libration extrema over the year.
  let lmax = 0, bmax = 0, dmin = 1e9, dmax = 0;
  for (let d = t.t0; d < t.t0 + E.YEAR - 1; d += 0.25) {
    const o = observe(d); lmax = Math.max(lmax, Math.abs(o.l)); bmax = Math.max(bmax, Math.abs(o.b)); dmin = Math.min(dmin, o.dist); dmax = Math.max(dmax, o.dist);
  }
  row(lmax > 6.5 && lmax < 8.2 && bmax > 6.3 && bmax < 7.0, 'Оптическая либрация за год: |ℓ| до 7,9°, |b| до 6,9°', `|ℓ|max ${lmax.toFixed(2)}°, |b|max ${bmax.toFixed(2)}°`);
  row(dmin > 356000 && dmax < 407000, 'Перигей и апогей года в пределах 356 400–406 700 км', `${Math.round(dmin).toLocaleString('ru-RU')} – ${Math.round(dmax).toLocaleString('ru-RU')} км`);
  const am = P.gm_moon_km3_s2 / P.gm_earth_km3_s2 * P.earth_radius_km * 1000 * (P.earth_radius_km / 384400) ** 3;
  row(Math.abs(am - 0.357) < 0.01, 'Амплитуда лунного равновесного прилива на среднем расстоянии', `${am.toFixed(3)} м (учебник: 0,36 м)`);
  row(Math.abs(rec.k2Q - 0.025) < 0.004, 'k₂/Q из 38,3 мм/год в пределах литературных 0,02–0,03', rec.k2Q.toFixed(4));
  $('checks').innerHTML = '<tr><th></th><th>Проверка</th><th>Результат</th></tr>' + rows.join('');
}

// ---------- start ----------
async function start() {
  const [anch, params, mt, et] = await Promise.all([
    E.loadAnchors('solar-data/anchors.json'), fetch('planet-data/moon/moon.json').then(r => r.json()),
    tex('solar-data/moon.jpg'), tex('planet-data/moon/earth-1k.jpg')]);
  A = anch; P = params;
  moonMat.uniforms.map.value = mt; earthMat.uniforms.map.value = et;
  setSim(sim);
  resize();
  update();
  setMode('earth');
  $('loading').remove();
  const rec = recession();
  drawTide();
  $('city').onchange = drawTide;
  E.renderMath();
  setTimeout(() => checks(rec), 50);
  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (playing) setSim(sim + Number($('speed').value) * dt);
    update();
    if (mode === 'system') controls.update();
    renderer.render(scene, camera);
    if (Math.abs(sim - tideCenter) > 1) drawTide();
  });
}
addEventListener('load', () => E.renderMath());
start().catch(e => { $('loading').textContent = 'Ошибка загрузки: ' + e.message; console.error(e); });
