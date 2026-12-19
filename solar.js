// Solar System viewer for the Harness 3D overview.
// Physics core (pure functions): Newtonian N-body with Yoshida-6 composition
// started from anchors.bin, Kepler's equation for satellites, osculating
// ellipses with both foci. Rendering shell: three.js shaders.
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {CSS2DRenderer, CSS2DObject} from 'three/addons/renderers/CSS2DRenderer.js';

// ---------- constants (same values as crates/harness_ide/src/solar) ----------
const AU = 149597870.7;                  // km
const UNIT = 86400 * 86400 / AU ** 3;    // km³/s² → au³/day²
const YEAR = 365.25, YEARS = 180, DAYS = YEAR * YEARS;
const SUN = 8, NB = 25;
const LIGHT = 299792.458 * 86400 / AU;     // c in au/day
const J2000_MS = Date.UTC(2000, 0, 1, 12);
const PLANET = ['Меркурий', 'Венера', 'Земля', 'Марс', 'Юпитер', 'Сатурн', 'Уран', 'Нептун'];
const RADIUS_KM = [2439.7, 6051.8, 6378.137, 3396.19, 71492, 60268, 25559, 24764];
const FLAT = [0, 0, 0.00335, 0.00589, 0.06487, 0.09796, 0.02293, 0.01708];
const SUN_KM = 695700;
// Pole RA/Dec (deg, ICRF). Earth..Neptune as SHAPE in nbody.rs; Mercury, Venus, Sun from IAU WGCCRE.
const POLE = [[281.0103, 61.4155], [272.76, 67.16], [0, 90], [317.681, 52.887], [268.056595, 64.495303],
  [40.589, 83.537], [257.311, -15.175], [299.36, 43.46], [286.13, 63.87]];
// Sidereal rotation, days (negative = retrograde). Index 8 is the Sun (Carrington).
const SPIN = [58.646, -243.018, 0.99727, 1.02596, 0.41354, 0.44401, -0.71833, 0.67125, 25.38];
const ORBIT_COLOR = [0x9a948c, 0xd9b77a, 0x5f9be0, 0xd0714a, 0xd8a86c, 0xe3cf9a, 0x8fd6db, 0x6d86e6];
const ATMO = [null, [138, 84, 41], [44, 131, 216], [138, 84, 41], [138, 84, 41], [138, 84, 41], [44, 131, 216], [44, 131, 216]];
// Bodies 9..24 in horizons.rs order; periods from satellites.rs (JPL mean elements).
const MOONS = [
  ['Луна', 2, 27.322, 1737.4, 0xbebbb8], ['Фобос', 3, 0.3187, 11.27, 0xb59f88], ['Деймос', 3, 1.2625, 6.2, 0xb8ada1],
  ['Ио', 4, 1.769138, 1821.6, 0xf8cc67], ['Европа', 4, 3.551181, 1560.8, 0xe1c7a1], ['Ганимед', 4, 7.154553, 2634.1, 0xb0a699],
  ['Каллисто', 4, 16.69044, 2410.3, 0x967f72], ['Энцелад', 5, 1.370218, 252.1, 0xdce8f3], ['Рея', 5, 4.517503, 763.8, 0xb5b1ac],
  ['Титан', 5, 15.945448, 2574.7, 0xffad42], ['Миранда', 6, 1.413479, 235.8, 0xafacb5], ['Ариэль', 6, 2.520379, 578.9, 0xd3cec2],
  ['Умбриэль', 6, 4.144177, 584.7, 0x877e77], ['Титания', 6, 8.705869, 788.4, 0xbaafa5], ['Оберон', 6, 13.463237, 761.4, 0xbfa996],
  ['Тритон', 7, -5.8792, 1353.4, 0xe0caca],
].map(([name, parent, period, radius, color], k) => ({name, parent, period, radius, color, body: 9 + k}));

// ---------- small vector helpers (pure) ----------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const addv = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => scale(a, 1 / norm(a));

// Equatorial (ICRF) unit vector → ecliptic J2000, same rotation as nbody.rs SHAPE.
function poleEcliptic([ra, dec]) {
  const eps = 23.4392911 * Math.PI / 180, a = ra * Math.PI / 180, d = dec * Math.PI / 180;
  const v = Math.cos(d), u = Math.sin(d), s = Math.sin(a), c = Math.cos(a);
  return [v * c, v * s * Math.cos(eps) + u * Math.sin(eps), u * Math.cos(eps) - v * s * Math.sin(eps)];
}
// Ecliptic (x, y, z north) → three.js (x, y up, z).
const toThree = (v, out = new THREE.Vector3()) => out.set(v[0], v[2], -v[1]);

// ---------- data ----------
let ANCH = null, GM = null, SYS_M = null, MEMBERS = null;
function record(year) { return (year + YEARS) * 150; }
function bodyPos(year, i) { const o = record(year) + 3 * i; return [ANCH[o], ANCH[o + 1], ANCH[o + 2]]; }
function bodyVel(year, i) { const o = record(year) + 75 + 3 * i; return [ANCH[o], ANCH[o + 1], ANCH[o + 2]]; }

// Nine-body state: systems 0..7 (planet + its satellites, at their barycentre), 8 = Sun.
function anchorState(year) {
  const p = new Float64Array(27), v = new Float64Array(27);
  for (let k = 0; k < 9; k++) {
    let m = 0;
    for (const i of MEMBERS[k]) {
      const x = bodyPos(year, i), u = bodyVel(year, i);
      for (let j = 0; j < 3; j++) { p[3 * k + j] += GM[i] * x[j]; v[3 * k + j] += GM[i] * u[j]; }
      m += GM[i];
    }
    for (let j = 0; j < 3; j++) { p[3 * k + j] /= m; v[3 * k + j] /= m; }
  }
  return {t: year * YEAR, p, v};
}
const cloneState = s => ({t: s.t, p: Float64Array.from(s.p), v: Float64Array.from(s.v)});

// ---------- Yoshida 1990, sixth order, solution A (as nbody.rs::step) ----------
const W = (() => { const a = 0.7845136104775573, b = 0.23557321335935813, c = -1.177679984178871; return [a, b, c, 1 - 2 * (a + b + c), c, b, a]; })();
const ACC = new Float64Array(27), GR = new Float64Array(27), VM = new Float64Array(27);
function accel(p, a) {
  a.fill(0);
  for (let i = 0; i < 9; i++) for (let j = i + 1; j < 9; j++) {
    const dx = p[3 * j] - p[3 * i], dy = p[3 * j + 1] - p[3 * i + 1], dz = p[3 * j + 2] - p[3 * i + 2];
    const r2 = dx * dx + dy * dy + dz * dz, k = 1 / (r2 * Math.sqrt(r2));
    const mi = SYS_M[i] * k, mj = SYS_M[j] * k;
    a[3 * i] += dx * mj; a[3 * i + 1] += dy * mj; a[3 * i + 2] += dz * mj;
    a[3 * j] -= dx * mi; a[3 * j + 1] -= dy * mi; a[3 * j + 2] -= dz * mi;
  }
}
// Solar 1PN (Schwarzschild, harmonic gauge) as in nbody.rs::schwarzschild:
// a = GM/(c²r³)[(4GM/r − v²) r + 4(r·v) v], on each planetary system barycentre.
function relativity(p, v, a) {
  const mu = SYS_M[SUN];
  for (let i = 0; i < 8; i++) {
    const x = p[3 * i] - p[24], y = p[3 * i + 1] - p[25], z = p[3 * i + 2] - p[26];
    const u = v[3 * i] - v[24], w = v[3 * i + 1] - v[25], q = v[3 * i + 2] - v[26];
    const r = Math.hypot(x, y, z), k = mu / (LIGHT * LIGHT * r * r * r);
    const radial = k * (4 * mu / r - (u * u + w * w + q * q)), along = 4 * k * (x * u + y * w + z * q);
    const gx = radial * x + along * u, gy = radial * y + along * w, gz = radial * z + along * q, m = SYS_M[i] / mu;
    a[3 * i] += gx; a[3 * i + 1] += gy; a[3 * i + 2] += gz;
    a[24] -= m * gx; a[25] -= m * gy; a[26] -= m * gz;
  }
}
function step(s, h) {
  const {p, v} = s;
  for (const w of W) {
    const t = h * w;
    for (let i = 0; i < 27; i++) p[i] += v[i] * t / 2;
    accel(p, ACC);
    // Velocity-dependent 1PN term at the kick midpoint (one implicit-midpoint
    // iteration) keeps the kick time-symmetric, so the scheme stays high order.
    GR.fill(0); relativity(p, v, GR);
    for (let i = 0; i < 27; i++) VM[i] = v[i] + (ACC[i] + GR[i]) * t / 2;
    GR.fill(0); relativity(p, VM, GR);
    for (let i = 0; i < 27; i++) v[i] += (ACC[i] + GR[i]) * t;
    for (let i = 0; i < 27; i++) p[i] += v[i] * t / 2;
  }
  s.t += h;
}
function advance(s, t, hmax = 0.5) {
  const dt = t - s.t;
  if (dt === 0) return s;
  const n = Math.ceil(Math.abs(dt) / hmax), h = dt / n;
  for (let k = 0; k < n; k++) step(s, h);
  s.t = t;
  return s;
}
// Energy in units of G (GM instead of m): E/G = Σ ½ m v² − Σ m_i m_j / r_ij.
function energy(s) {
  let e = 0;
  for (let i = 0; i < 9; i++) {
    const v2 = s.v[3 * i] ** 2 + s.v[3 * i + 1] ** 2 + s.v[3 * i + 2] ** 2;
    e += 0.5 * SYS_M[i] * v2;
    for (let j = i + 1; j < 9; j++) {
      const r = Math.hypot(s.p[3 * j] - s.p[3 * i], s.p[3 * j + 1] - s.p[3 * i + 1], s.p[3 * j + 2] - s.p[3 * i + 2]);
      e -= SYS_M[i] * SYS_M[j] / r;
    }
    if (i < 8) {
      // 1PN test-body energy m/c² (3v⁴/8 + 3μv²/(2r) + μ²/(2r²)), conserved by relativity().
      const mu = SYS_M[SUN], c2 = LIGHT * LIGHT;
      const r = Math.hypot(s.p[3 * i] - s.p[24], s.p[3 * i + 1] - s.p[25], s.p[3 * i + 2] - s.p[26]);
      const u2 = (s.v[3 * i] - s.v[24]) ** 2 + (s.v[3 * i + 1] - s.v[25]) ** 2 + (s.v[3 * i + 2] - s.v[26]) ** 2;
      e += SYS_M[i] / c2 * (0.375 * u2 * u2 + 1.5 * mu * u2 / r + 0.5 * mu * mu / (r * r));
    }
  }
  return e;
}
const sysPos = (s, k) => [s.p[3 * k], s.p[3 * k + 1], s.p[3 * k + 2]];
const sysVel = (s, k) => [s.v[3 * k], s.v[3 * k + 1], s.v[3 * k + 2]];

// ---------- two-body conic (as System::ellipse) and Kepler's equation ----------
function conic(r, v, mu) {
  const h = cross(r, v), rn = norm(r);
  const ev = sub(scale(cross(v, h), 1 / mu), scale(r, 1 / rn));
  const e = norm(ev), a = 1 / (2 / rn - dot(v, v) / mu);
  const P = e > 1e-10 ? scale(ev, 1 / e) : scale(r, 1 / rn);
  const Q = unit(cross(h, P));
  const nu = Math.atan2(dot(r, Q), dot(r, P));
  const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
  return {a, e, P, Q, nu, M0: E - e * Math.sin(E), period: 2 * Math.PI * Math.sqrt(a ** 3 / mu), mu};
}
// Newton iteration as kepler.rs::eccentric_anomaly (e < 0.23 here).
function eccentricAnomaly(M, e) { let x = M; for (let k = 0; k < 8; k++) x -= (x - e * Math.sin(x) - M) / (1 - e * Math.cos(x)); return x; }
function conicAt(c, M) {
  const E = eccentricAnomaly(M, c.e);
  return addv(scale(c.P, c.a * (Math.cos(E) - c.e)), c.Q, c.a * Math.sqrt(1 - c.e * c.e) * Math.sin(E));
}
// Satellite relative to its planet: conic from the nearest anchor, mean motion from JPL mean period.
const moonCache = new Map();
function moonRel(m, t) {
  const year = Math.max(-YEARS, Math.min(YEARS, Math.round(t / YEAR)));
  const key = year * 32 + m.body;
  let c = moonCache.get(key);
  if (!c) {
    c = conic(sub(bodyPos(year, m.body), bodyPos(year, m.parent)), sub(bodyVel(year, m.body), bodyVel(year, m.parent)), (GM[m.parent] + GM[m.body]));
    c.t0 = year * YEAR;
    moonCache.set(key, c);
  }
  return conicAt(c, c.M0 + 2 * Math.PI * (t - c.t0) / Math.abs(m.period));
}

// ---------- integrator self-check against the next anchor ----------
function yearCheck(year) {
  year = Math.max(-YEARS, Math.min(YEARS - 1, year));
  const ref = anchorState(year + 1), rows = [];
  for (const n of [731, 1461]) {
    const s = anchorState(year), e0 = energy(s);
    let drift = 0;
    for (let k = 0; k < n; k++) { step(s, YEAR / n); drift = Math.max(drift, Math.abs((energy(s) - e0) / e0)); }
    let worst = 0, who = 0;
    for (let k = 0; k < 8; k++) {
      const d = norm(sub(sub(sysPos(s, k), sysPos(s, SUN)), sub(sysPos(ref, k), sysPos(ref, SUN)))) * AU;
      if (d > worst) { worst = d; who = k; }
    }
    rows.push({h: YEAR / n, drift, worst, who});
  }
  return {year, rows};
}

// ---------- rendering shell ----------
const $ = id => document.getElementById(id);
const stage = $('stage');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({antialias: true});
} catch (e) {
  $('err').style.display = 'flex';
  $('err').textContent = 'WebGL недоступен в этом браузере.';
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.prepend(renderer.domElement);
const labelRenderer = new CSS2DRenderer({element: $('labels')});
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.02, 40000);
camera.position.set(0, 60, 80);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
// Explicit camera uniform shared by all custom shaders.
const CAM = {value: camera.position};

const loader = new THREE.TextureLoader();
const tex = (url) => { const t = loader.load(url); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };

// Stars: fixed seeded sky.
{
  let seed = 7; const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const n = 3000, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const z = 2 * rnd() - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z), R = 15000;
    pos.set([R * r * Math.cos(a), R * z, R * r * Math.sin(a)], 3 * i);
    const b = 0.35 + 0.65 * rnd() ** 3, w = rnd();
    col.set([b * (0.85 + 0.15 * w), b * 0.9, b * (1.05 - 0.2 * w)], 3 * i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({size: 1.6, sizeAttenuation: false, vertexColors: true, depthWrite: false})));
}

// ---------- Saturn ring optical depth (GLSL), radii in km ----------
// Boundaries: Cuzzi et al. / NASA Saturn fact sheet. τ levels are representative mean values.
const RING_GLSL = /* glsl */`
float ringTau(float r){
  float t = 0.0;
  if (r > 66900.0 && r < 74490.0) t = 0.002;                                   // D
  if (r >= 74490.0 && r < 91980.0) {                                           // C
    t = 0.09 + 0.04 * sin(r * 0.0021) + 0.03 * sin(r * 0.0113);
    if (r > 77800.0 && r < 77950.0) t = 0.0;                                   // Colombo gap
    if (r > 87340.0 && r < 87610.0) t = 0.0;                                   // Maxwell gap
  }
  if (r >= 91980.0 && r < 117580.0) {                                          // B
    float core = smoothstep(95000.0, 100000.0, r) * (1.0 - smoothstep(110000.0, 116000.0, r));
    t = (1.6 + 3.0 * core) * (1.0 + 0.22 * sin(r * 0.0027) + 0.12 * sin(r * 0.0091));
  }
  if (r >= 117580.0 && r < 122170.0) {                                         // Cassini division
    t = 0.12 + 0.05 * sin(r * 0.006);
    if (r > 117680.0 && r < 118000.0) t = 0.0;                                 // Huygens gap
  }
  if (r >= 122170.0 && r < 136775.0) {                                         // A
    t = mix(0.62, 0.42, (r - 122170.0) / 14605.0) * (1.0 + 0.08 * sin(r * 0.004));
    if (r > 133409.0 && r < 133745.0) t = 0.0;                                 // Encke gap
    if (r > 136485.0 && r < 136527.0) t = 0.0;                                 // Keeler gap
  }
  if (abs(r - 140180.0) < 150.0) t = 0.25;                                      // F (width exaggerated)
  return t;
}
// Hue times single-scattering albedo ϖ (C and Cassini division darker, B brightest).
vec3 ringColor(float r){
  if (r < 91980.0) return vec3(0.55, 0.50, 0.45) * 0.45;
  if (r < 117580.0) return vec3(1.0, 0.91, 0.75) * 0.62;
  if (r < 122170.0) return vec3(0.62, 0.58, 0.53) * 0.5;
  return vec3(0.95, 0.90, 0.82) * 0.55;
}`;
const SATURN_KM = 60268;

// Planet shader: Lambert from the Sun at the origin, rim atmosphere, optional ring shadow.
const planetVert = /* glsl */`
varying vec2 vUv; varying vec3 vN; varying vec3 vP;
void main(){
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const planetFrag = /* glsl */`
uniform vec3 uCam; uniform sampler2D uTex; uniform bool uUseTex; uniform vec3 uColor; uniform vec3 uAtmo;
uniform bool uRings; uniform vec3 uCenter; uniform vec3 uPole; uniform float uR;
varying vec2 vUv; varying vec3 vN; varying vec3 vP;
${RING_GLSL}
void main(){
  vec3 N = normalize(vN), L = normalize(-vP), V = normalize(uCam - vP);
  vec3 base = uUseTex ? texture2D(uTex, vUv).rgb : uColor;
  float diff = max(dot(N, L), 0.0);
  float light = diff;
  if (uRings && diff > 0.0) {                       // shadow of the rings on the globe
    float d = dot(L, uPole);
    if (abs(d) > 1e-4) {
      float t = dot(uCenter - vP, uPole) / d;
      if (t > 0.0) {
        float r = length(vP + L * t - uCenter) / uR * ${SATURN_KM.toFixed(1)};
        light *= exp(-ringTau(r) / abs(d));
      }
    }
  }
  vec3 col = base * (0.012 + 1.05 * light);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  col += uAtmo * rim * (0.25 + diff);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

// Ring shader: Beer–Lambert opacity, single scattering in a plane-parallel slab,
// shadow of the oblate planet. Premultiplied output.
const ringVert = /* glsl */`
varying vec3 vP; varying float vR;
void main(){
  vR = length(position.xy);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const ringFrag = /* glsl */`
uniform vec3 uCam; uniform vec3 uCenter; uniform vec3 uPole; uniform float uR; uniform float uFlat;
varying vec3 vP; varying float vR;
${RING_GLSL}
float hg(float c, float g){ return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }
void main(){
  float r = vR * ${SATURN_KM.toFixed(1)};
  float tau = ringTau(r);
  if (tau <= 0.0) discard;
  vec3 L = normalize(-vP), V = normalize(uCam - vP), n = uPole;
  float ms = dot(L, n), mv = dot(V, n);
  float mus = max(abs(ms), 0.02), muv = max(abs(mv), 0.02);
  float alpha = 1.0 - exp(-tau / muv);
  // Planet shadow: stretch the pole axis so the oblate planet becomes a sphere.
  vec3 d = vP - uCenter;
  float k = 1.0 / (1.0 - uFlat) - 1.0;
  vec3 x = d + n * dot(d, n) * k, l = L + n * dot(L, n) * k;
  float b = dot(x, l), A = dot(l, l);
  float shadow = 1.0;
  if (b < 0.0) shadow = smoothstep(uR * 0.985, uR * 1.015, sqrt(max(dot(x, x) - b * b / A, 0.0)));
  float c = dot(-L, V);                             // cosine of the scattering angle
  float phase = 0.8 * hg(c, -0.3) + 0.2 * hg(c, 0.55);
  float I;
  if (ms * mv > 0.0) {                              // lit face: diffuse reflection of a slab
    I = mus / (mus + muv) * (1.0 - exp(-tau * (1.0 / mus + 1.0 / muv)));
  } else {                                          // unlit face: diffuse transmission
    I = abs(mus - muv) < 1e-3 ? tau / mus * exp(-tau / mus)
      : mus / (mus - muv) * (exp(-tau / mus) - exp(-tau / muv));
    phase = 0.5 * hg(c, -0.3) + 0.5 * hg(c, 0.55);
  }
  vec3 col = ringColor(r) * (2.2 * I * phase * shadow) + ringColor(r) * 0.015 * alpha;
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`;

// Sun: texture × procedural granulation × linear limb darkening I(μ) = 1 − u(1 − μ), u = 0.6.
const sunFrag = /* glsl */`
uniform vec3 uCam; uniform sampler2D uTex; uniform float uTime;
varying vec2 vUv; varying vec3 vN; varying vec3 vP; varying vec3 vL;
float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float s = 0.0, a = 0.5; for (int k = 0; k < 5; k++){ s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
void main(){
  vec3 N = normalize(vN), V = normalize(uCam - vP);
  float mu = max(dot(N, V), 0.0);
  float limb = 1.0 - 0.6 * (1.0 - mu);
  float g = fbm(vL * 26.0 + vec3(0.0, uTime * 0.05, uTime * 0.03));
  float cells = smoothstep(0.25, 0.75, fbm(vL * 60.0 - uTime * 0.04));
  vec3 base = texture2D(uTex, vUv).rgb;
  // Studio shading: map · (0.84 + 0.28 z) plus a warm rim, then linear limb darkening
  // and a faint granulation modulation.
  float rim = pow(1.0 - mu, 3.0);
  vec3 col = base * (0.84 + 0.28 * mu) * (0.9 + 0.18 * g + 0.06 * cells) * (0.55 + 0.45 * limb) * 1.35
           + vec3(40.0, 20.0 * rim, 0.0) / 255.0;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;
const sunVert = /* glsl */`
varying vec2 vUv; varying vec3 vN; varying vec3 vP; varying vec3 vL;
void main(){
  vUv = uv; vL = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

// ---------- scene objects ----------
const sphere = new THREE.SphereGeometry(1, 64, 48);
const yAxis = new THREE.Vector3(0, 1, 0), zAxis = new THREE.Vector3(0, 0, 1);
function alignQuat(from, pole) { return new THREE.Quaternion().setFromUnitVectors(from, toThree(pole).normalize()); }

const view = {honest: false, orbits: true, moons: true, belt: true, labels: true, focus: 'all', selected: 5};
const sunGroup = new THREE.Group();
scene.add(sunGroup);
const sunPole = poleEcliptic(POLE[8]);
const sunMat = new THREE.ShaderMaterial({uniforms: {uCam: CAM, uTex: {value: tex('overview-img/planet-8.jpg')}, uTime: {value: 0}}, vertexShader: sunVert, fragmentShader: sunFrag});
const sunMesh = new THREE.Mesh(sphere, sunMat);
sunMesh.userData.body = 8;
sunGroup.add(sunMesh);
const sunQuat = alignQuat(yAxis, sunPole);

// Sun layers drawn exactly like crates/harness_ide/src/solar/material.rs (paint, fire):
// 36 glow discs, four wavy chromosphere rims, 12 prominence loops of 14 strands
// with sparks and flaring footpoints. The arcs are projected with the camera basis
// onto two camera-facing canvases: the back one sits behind the photosphere and is
// hidden by it, the front one is drawn over it. Stylization, not MHD.
const SUN_PX = 768, SUN_SPAN = 4;            // canvas covers ±4 R
function sunLayer(front) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SUN_PX;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({map: texture, transparent: true, depthWrite: false,
    depthTest: !front, blending: THREE.AdditiveBlending}));
  sprite.renderOrder = front ? 6 : -1;
  sprite.frustumCulled = false;
  scene.add(sprite);
  return {canvas, g: canvas.getContext('2d'), texture, sprite};
}
const sunBack = sunLayer(false), sunFront = sunLayer(true);
const sunC = sunPole, sunA = unit(cross([0, 0, 1], sunC)), sunB = cross(sunC, sunA);
const rgba = (hex, a) => `rgba(${hex >> 16 & 255},${hex >> 8 & 255},${hex & 255},${a})`;
const viewRot = new THREE.Matrix3();
function updateSun(turn, R) {
  // Sun axes in camera space: x right, y up, z towards the viewer.
  viewRot.setFromMatrix4(camera.matrixWorldInverse);
  const axis = v => toThree(v).applyMatrix3(viewRot);
  const [a, b, c] = [axis(sunA), axis(sunB), axis(sunC)];
  const k = SUN_PX / (2 * SUN_SPAN), o = SUN_PX / 2;          // pixels per solar radius
  const spin = turn * 2;
  const project = (lon, lat, h) => {
    const sl = Math.sin(lon + spin), cl = Math.cos(lon + spin), st = Math.sin(lat), ct = Math.cos(lat);
    const q = v => h * (ct * (cl * a[v] + sl * b[v]) + st * c[v]);
    return [o + k * q('x'), o - k * q('y'), q('z')];
  };
  for (const layer of [sunBack, sunFront]) layer.g.clearRect(0, 0, SUN_PX, SUN_PX);
  const back = sunBack.g, front = sunFront.g;
  // Glow discs: radius r(1 + 2.7f²), alpha 35(1 − f)³/255.
  for (let n = 36; n >= 1; n--) {
    const f = n / 36;
    back.fillStyle = rgba(0xff5900, 35 * (1 - f) ** 3 / 255);
    back.beginPath(); back.arc(o, o, k * (1 + 2.7 * f * f), 0, 2 * Math.PI); back.fill();
  }
  // Wavy chromosphere rim, four layers.
  back.lineWidth = Math.max(0.7, 0.022 * k);
  back.strokeStyle = rgba(0xff6413, 0x48 / 255);
  for (let layer = 1; layer <= 4; layer++) {
    back.beginPath();
    for (let j = 0; j <= 720; j++) {
      const t = j * 2 * Math.PI / 720;
      const wave = Math.sin(19 * t + turn * 5) + Math.cos(39 * t - turn * 6 + layer) + Math.sin(97 * t + turn * 12) + 0.7 * Math.cos(211 * t + layer * 7 - turn * 9);
      const r = k * (1 + (0.009 + 0.0025 * wave * wave) * layer);
      const x = o + r * Math.cos(t), y = o + r * Math.sin(t);
      j ? back.lineTo(x, y) : back.moveTo(x, y);
    }
    back.stroke();
  }
  back.lineCap = front.lineCap = 'round';
  for (let n = 0; n < 12; n++) {
    const f = n, lon = f * 2.39996 - 0.32, lat = 0.82 * Math.sin(f * 4.3 + 0.54);
    const cycle = (4 + f % 5) * turn + f * 7.31, pulse = (0.5 + 0.5 * Math.cos(cycle)) ** 3;
    const height = (0.35 + 0.13 * Math.cos(f * 3.1)) * (0.4 + 0.6 * pulse);
    const sa = Math.sin(f * 1.73 + 0.8), ca = Math.cos(f * 1.73 + 0.8);
    for (let strand = 0; strand < 14; strand++) {
      const u = strand / 14;
      const arc = t => {
        const v = Math.sin(Math.PI * t);
        const x = -(0.16 + 0.045 * Math.sin(u * 18 + f)) * Math.cos(Math.PI * t) + v * 0.055 * Math.sin(cycle + u);
        const y = (u - 0.5) * 0.09 + v * 0.035 * Math.sin(t * 5 + u * 7 + cycle);
        return project(lon + (x * ca - y * sa) / Math.cos(lat), lat + x * sa + y * ca, 1 + v * height * (1 - 0.53 * u));
      };
      const thick = strand % 4 === 0;
      for (const g of [back, front]) {
        g.lineWidth = Math.max(0.65, k * (thick ? 0.017 : 0.005));
        g.strokeStyle = thick ? rgba(0xff4107, 0x3d / 255) : rgba(0xffac42, 0x88 / 255);
        g.beginPath();
      }
      let prev = arc(0);
      for (let j = 1; j <= 36; j++) {
        const next = arc(j / 36), g = prev[2] + next[2] >= 0 ? front : back;
        g.moveTo(prev[0], prev[1]); g.lineTo(next[0], next[1]);
        prev = next;
      }
      back.stroke(); front.stroke();
      const spark = arc((u * 8.65 + turn * 0.75) % 1);
      const sg = spark[2] >= 0 ? front : back;
      sg.fillStyle = rgba(0xffff99, 0xdd / 255);
      sg.beginPath(); sg.arc(spark[0], spark[1], Math.max(0.5, k * 0.005), 0, 2 * Math.PI); sg.fill();
      if (strand === 0) {
        for (const p of [arc(0), arc(1)]) {
          const g = p[2] >= 0 ? front : back;
          for (let m = 12; m >= 1; m--) {
            const t = m / 12;
            g.fillStyle = m < 5 ? rgba(0xffffb8, 0x9a / 255) : rgba(0xff9b24, 0x26 / 255);
            g.beginPath(); g.arc(p[0], p[1], k * t * t * (0.08 + 0.21 * pulse), 0, 2 * Math.PI); g.fill();
          }
        }
      }
    }
  }
  // Place the layers: same screen size, back one pushed behind the photosphere.
  const toCam = camera.position.clone().normalize();
  const d = camera.position.length();
  sunFront.sprite.position.set(0, 0, 0);
  sunFront.sprite.scale.setScalar(2 * SUN_SPAN * R);
  const behind = 1.2 * R;
  sunBack.sprite.position.copy(toCam).multiplyScalar(-behind);
  sunBack.sprite.scale.setScalar(2 * SUN_SPAN * R * (d + behind) / d);
  sunBack.texture.needsUpdate = sunFront.texture.needsUpdate = true;
}

const planets = PLANET.map((name, i) => {
  const group = new THREE.Group();
  scene.add(group);
  const pole = poleEcliptic(POLE[i]);
  const uniforms = {
    uCam: CAM, uTex: {value: tex(`overview-img/planet-${i}.jpg`)}, uUseTex: {value: true}, uColor: {value: new THREE.Color()},
    uAtmo: {value: new THREE.Vector3(...(ATMO[i] || [0, 0, 0]).map(c => c / 255 * 0.8))},
    uRings: {value: i === 5}, uCenter: {value: new THREE.Vector3()}, uPole: {value: toThree(pole).normalize()}, uR: {value: 1},
  };
  const mesh = new THREE.Mesh(sphere, new THREE.ShaderMaterial({uniforms, vertexShader: planetVert, fragmentShader: planetFrag}));
  mesh.userData.body = i;
  group.add(mesh);
  const label = new CSS2DObject(Object.assign(document.createElement('div'), {className: 'lbl', textContent: name}));
  group.add(label);
  const p = {name, i, group, mesh, uniforms, pole, align: alignQuat(yAxis, pole), label, R: 1};
  if (i === 5) {
    const geo = new THREE.RingGeometry(66900 / SATURN_KM, 140400 / SATURN_KM, 512, 1);
    p.ring = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: {uCam: CAM, uCenter: uniforms.uCenter, uPole: uniforms.uPole, uR: uniforms.uR, uFlat: {value: FLAT[5]}},
      vertexShader: ringVert, fragmentShader: ringFrag, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    p.ring.quaternion.copy(alignQuat(zAxis, pole));
    p.ring.renderOrder = 2;
    group.add(p.ring);
  }
  return p;
});

const moonTex = tex('solar-data/moon.jpg');
const moons = MOONS.map(m => {
  const uniforms = {
    uCam: CAM, uTex: {value: moonTex}, uUseTex: {value: m.body === 9}, uColor: {value: new THREE.Color(m.color).convertSRGBToLinear()},
    uAtmo: {value: new THREE.Vector3()}, uRings: {value: false}, uCenter: {value: new THREE.Vector3()}, uPole: {value: new THREE.Vector3(0, 1, 0)}, uR: {value: 1},
  };
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.ShaderMaterial({uniforms, vertexShader: planetVert, fragmentShader: planetFrag}));
  const label = new CSS2DObject(Object.assign(document.createElement('div'), {className: 'lbl moon', textContent: m.name}));
  mesh.add(label);
  scene.add(mesh);
  return {...m, mesh, label};
});

// Orbits: osculating ellipse r = a(1−e²)/(1+e cos ν) per planet, plus foci.
const ORBIT_N = 512;
const orbits = PLANET.map((_, i) => {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((ORBIT_N + 1) * 3), 3));
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({color: ORBIT_COLOR[i], transparent: true, opacity: 0.55}));
  line.frustumCulled = false;
  scene.add(line);
  const f2 = new THREE.Mesh(new THREE.RingGeometry(0.7, 1, 24), new THREE.MeshBasicMaterial({color: 0xffd27a, side: THREE.DoubleSide, depthTest: false, transparent: true}));
  f2.renderOrder = 5;
  scene.add(f2);
  return {line, f2};
});
// Major axis and focal radii for the selected planet.
const axisGeo = new THREE.BufferGeometry();
axisGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(2 * 3 * 64), 3));
const axisLine = new THREE.Line(axisGeo, new THREE.LineDashedMaterial({color: 0xffd27a, dashSize: 0.6, gapSize: 0.4, transparent: true, opacity: 0.8, depthTest: false}));
axisLine.frustumCulled = false; axisLine.renderOrder = 4;
scene.add(axisLine);
const radiiGeo = new THREE.BufferGeometry();
radiiGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
const radii = new THREE.Line(radiiGeo, new THREE.LineBasicMaterial({color: 0xffffff, transparent: true, opacity: 0.45}));
radii.frustumCulled = false; radii.renderOrder = 4;
scene.add(radii);
const f2Label = new CSS2DObject(Object.assign(document.createElement('div'), {className: 'lbl focus', textContent: 'F₂ (пустой фокус)'}));
scene.add(f2Label);

// Asteroid belt: seeded generator and circular Kepler tracks as satellites.rs::belt.
const belt = (() => {
  let seed = 32176;
  const sample = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let k = 0; k < 420 * 3; k++) sample();
  return Array.from({length: 430}, () => {
    const angle = sample() * Math.PI * 2, radius = 2.1 + 1.2 * sample();
    const height = (sample() - 0.5) * (0.12 + sample() * 0.28);
    return {angle, radius, height, size: 0.65 + 1.6 * sample() ** 4};
  });
})();
const beltGeo = new THREE.BufferGeometry();
beltGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(belt.length * 3), 3));
const beltPts = new THREE.Points(beltGeo, new THREE.PointsMaterial({color: 0x9b9184, size: 2, sizeAttenuation: false, transparent: true, opacity: 0.7}));
beltPts.frustumCulled = false;
scene.add(beltPts);

// ---------- distance mapping (au → scene) ----------
const S = 10;
const radial = r => view.honest ? S * r : S * Math.sqrt(r);
function map(v) { const r = norm(v); return r === 0 ? [0, 0, 0] : scale(v, radial(r) / r); }
const sizeK = () => view.honest ? 0.5 : 1;
const sunR = () => view.honest ? 0.9 : 1.6;
const planetR = i => sizeK() * 0.32 * (RADIUS_KM[i] / 6378.137) ** 0.45;
const moonOffset = (Rp, rkm, RpKm) => Rp * (1.3 + 0.55 * Math.sqrt(rkm / RpKm));

// ---------- simulation state ----------
let sim = 0, cur = null, playing = false, startE = null, startT = 0;
function stateAt(t) {
  const year = Math.max(-YEARS, Math.min(YEARS, Math.round(t / YEAR)));
  if (!cur || Math.abs(t - cur.t) > Math.abs(t - year * YEAR)) {
    cur = anchorState(year);
    startE = energy(cur); startT = cur.t;
  }
  return advance(cur, t);
}

const tmp = new THREE.Vector3();
const live = {pos: [], conic: []};
function update(t) {
  const s = stateAt(t);
  const sun = sysPos(s, SUN), sunV = sysVel(s, SUN);
  const Rs = sunR();
  sunGroup.position.set(0, 0, 0);
  sunMesh.scale.setScalar(Rs);
  sunMesh.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(toThree(sunPole).normalize(), 2 * Math.PI * t / SPIN[8]).multiply(sunQuat));

  for (const p of planets) {
    const i = p.i;
    const rel = sub(sysPos(s, i), sun), vel = sub(sysVel(s, i), sunV);
    // Planet = system barycentre minus the satellites' weighted offsets.
    let planetHelio = rel;
    const mine = moons.filter(m => m.parent === i);
    const msum = SYS_M[i];
    const offsets = mine.map(m => moonRel(m, t));
    offsets.forEach((o, k) => { planetHelio = addv(planetHelio, o, -GM[mine[k].body] / msum); });
    const c = conic(rel, vel, GM[SUN] + SYS_M[i]);
    live.pos[i] = planetHelio; live.conic[i] = c;

    const R = planetR(i);
    p.R = R;
    toThree(map(planetHelio), p.group.position);
    p.mesh.scale.set(R, R * (1 - FLAT[i]), R);
    p.mesh.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(toThree(p.pole).normalize(), 2 * Math.PI * t / SPIN[i]).multiply(p.align));
    p.uniforms.uCenter.value.copy(p.group.position);
    p.uniforms.uR.value = R;
    if (p.ring) p.ring.scale.setScalar(R);
    p.label.visible = view.labels;

    mine.forEach((m, k) => {
      const o = offsets[k], rkm = norm(o) * AU;
      const d = moonOffset(R, rkm, RADIUS_KM[i]);
      toThree(scale(o, d / norm(o)), m.mesh.position).add(p.group.position);
      m.mesh.scale.setScalar(Math.max(sizeK() * 0.03, R * (m.radius / RADIUS_KM[i]) ** 0.6));
      m.mesh.visible = view.moons;
      m.label.visible = view.labels && view.moons && camera.position.distanceTo(p.group.position) < R * 14;
      m.mesh.material.uniforms.uCenter.value.copy(m.mesh.position);
    });

    // Ellipse with the Sun in focus F₁ (origin) and the empty focus F₂ at −2ae·P.
    const arr = orbits[i].line.geometry.attributes.position.array;
    const l = c.a * (1 - c.e * c.e);
    for (let k = 0; k <= ORBIT_N; k++) {
      const nu = 2 * Math.PI * k / ORBIT_N, r = l / (1 + c.e * Math.cos(nu));
      const q = toThree(map(addv(scale(c.P, r * Math.cos(nu)), c.Q, r * Math.sin(nu))), tmp);
      arr[3 * k] = q.x; arr[3 * k + 1] = q.y; arr[3 * k + 2] = q.z;
    }
    orbits[i].line.geometry.attributes.position.needsUpdate = true;
    orbits[i].line.visible = view.orbits;
    orbits[i].line.material.opacity = i === view.selected ? 0.95 : 0.45;
    const F2 = scale(c.P, -2 * c.a * c.e);
    const f2 = orbits[i].f2;
    toThree(map(F2), f2.position);
    f2.quaternion.copy(camera.quaternion);
    f2.scale.setScalar(Math.max(0.06, camera.position.distanceTo(f2.position) * 0.006));
    f2.visible = view.orbits;
  }

  // Selected planet: major axis from perihelion to aphelion, focal radii r₁, r₂.
  const sel = view.selected;
  const showAxis = view.orbits && sel >= 0 && sel < 8;
  axisLine.visible = radii.visible = f2Label.visible = showAxis;
  if (showAxis) {
    const c = live.conic[sel], arr = axisGeo.attributes.position.array;
    const peri = scale(c.P, c.a * (1 - c.e)), apo = scale(c.P, -c.a * (1 + c.e));
    for (let k = 0; k < 64; k++) {
      const q = toThree(map(addv(peri, sub(apo, peri), k / 63)), tmp);
      arr.set([q.x, q.y, q.z], 3 * k);
    }
    axisGeo.attributes.position.needsUpdate = true;
    axisGeo.setDrawRange(0, 64);
    axisLine.computeLineDistances();
    const F2 = toThree(map(scale(c.P, -2 * c.a * c.e)));
    const P = planets[sel].group.position;
    radiiGeo.attributes.position.array.set([0, 0, 0, P.x, P.y, P.z, F2.x, F2.y, F2.z]);
    radiiGeo.attributes.position.needsUpdate = true;
    f2Label.position.copy(F2);
    f2Label.visible = view.labels;
  }

  // Belt (illustrative, Earth–Moon period × r^1.5 as in satellites.rs).
  const yr = 2 * Math.PI * Math.sqrt(1.00000261 ** 3 / ((GM[SUN] + GM[2] + GM[9])));
  const ba = beltGeo.attributes.position.array;
  belt.forEach((b, k) => {
    const ang = b.angle + 2 * Math.PI * t / (yr * b.radius ** 1.5);
    const q = toThree(map([b.radius * Math.cos(ang), b.radius * Math.sin(ang), b.height * Math.sin(ang)]), tmp);
    ba[3 * k] = q.x; ba[3 * k + 1] = q.y; ba[3 * k + 2] = q.z;
  });
  beltGeo.attributes.position.needsUpdate = true;
  beltPts.visible = view.belt;
  return s;
}

// ---------- UI ----------
const fmt = (x, d = 3) => x.toLocaleString('ru-RU', {minimumFractionDigits: d, maximumFractionDigits: d});
const dateOf = t => new Date(J2000_MS + t * 86400000);
const iso = t => dateOf(t).toISOString().slice(0, 10);
function setInfo() {
  const i = view.selected, el = $('info');
  if (i === 8) {
    el.innerHTML = `<h3>Солнце</h3>
      <p>Радиус 695 700 км. На экране увеличено, иначе в честном масштабе это точка в 0,005 а.е.</p>
      <div class="eq">I(μ) = I₀ · (1 − 0,6 · (1 − μ))</div>
      <p>Потемнение к краю: μ — косинус угла между нормалью и лучом зрения. Коэффициент 0,6 соответствует видимому свету.</p>
      <p class="muted">Грануляция, протуберанцы и вспышки у оснований петель — стилизация. Формы дуг перенесены из <code>material.rs</code> (12 петель, золотой угол по долготе). Это не решение уравнений МГД.</p>`;
    return;
  }
  const c = live.conic[i];
  if (!c) return;
  const r1 = norm(live.pos[i]);
  const r2 = norm(sub(live.pos[i], scale(c.P, -2 * c.a * c.e)));
  const realR = RADIUS_KM[i] / AU, k = planetR(i) / (S * realR);
  el.innerHTML = `<h3>${PLANET[i]}</h3>
    <table>
      <tr><td>Большая полуось a</td><td class="r">${fmt(c.a, 4)} а.е.</td></tr>
      <tr><td>Эксцентриситет e</td><td class="r">${fmt(c.e, 5)}</td></tr>
      <tr><td>Между фокусами 2ae</td><td class="r">${fmt(2 * c.a * c.e, 4)} а.е. = ${fmt(2 * c.a * c.e * AU / 1e6, 1)} млн км</td></tr>
      <tr><td>Истинная аномалия ν</td><td class="r">${fmt(((c.nu * 180 / Math.PI) + 360) % 360, 1)}°</td></tr>
      <tr><td>r₁ до Солнца</td><td class="r">${fmt(r1, 4)} а.е.</td></tr>
      <tr><td>r₁ + r₂ и 2a</td><td class="r">${fmt(r1 + r2, 4)} / ${fmt(2 * c.a, 4)}</td></tr>
      <tr><td>Период 2π√(a³/μ)</td><td class="r">${fmt(c.period / YEAR, 3)} лет</td></tr>
    </table>
    <div class="eq" style="margin-top:8px">r = a(1 − e²) / (1 + e·cos ν)</div>
    <p>Солнце стоит в фокусе F₁. Второй фокус F₂ лежит на большой оси в 2ae от Солнца. Это геометрическая точка эллипса, в ней нет тела. Для любой точки орбиты r₁ + r₂ = 2a.</p>
    <p class="muted">Эллипс оскулирующий: его дают текущие r и v при μ = G(M☉ + m). Другие планеты его медленно поворачивают. Размер на экране увеличен в ~${Math.round(k).toLocaleString('ru-RU')} раз относительно ${view.honest ? 'честного' : 'сжатого'} масштаба расстояний.</p>`;
}
function setLegend() {
  $('legend').innerHTML = (view.honest
    ? 'Расстояния: честный масштаб, 1 а.е. = 10 ед.'
    : 'Расстояния: сжатый масштаб r → √r. Эллипсы искажены, геометрию фокусов честно показывает честный масштаб.')
    + '<br>Размеры тел увеличены. Спутники: расстояния сжаты по √. ● F₂ — пустой фокус';
}
function press(id, on) { $(id).setAttribute('aria-pressed', String(on)); }

const slider = $('slider'), dateEl = $('date');
function setSim(t, fromSlider = false) {
  sim = Math.max(-DAYS, Math.min(DAYS, t));
  if (!fromSlider) slider.value = String(Math.round(sim));
  dateEl.textContent = iso(sim);
}
slider.addEventListener('input', () => setSim(Number(slider.value), true));
$('pick').addEventListener('change', e => {
  const ms = Date.parse(e.target.value + 'T12:00:00Z');
  if (!Number.isNaN(ms)) setSim((ms - J2000_MS) / 86400000);
});
$('today').onclick = () => setSim((Date.now() - J2000_MS) / 86400000);
$('play').onclick = () => { playing = !playing; press('play', playing); $('play').textContent = playing ? '⏸ Пауза' : '▶ Пуск'; };
const toggles = {tOrbits: 'orbits', tMoons: 'moons', tBelt: 'belt', tLabels: 'labels'};
for (const [id, key] of Object.entries(toggles)) $(id).onclick = () => { view[key] = !view[key]; press(id, view[key]); };
function setScale(honest) {
  view.honest = honest; press('scaleTrue', honest); press('scaleSqrt', !honest);
  update(sim);
  frame();   // keeps the viewing direction, resets distance for the new scale
  setLegend(); setInfo();
}
$('scaleTrue').onclick = () => view.honest || setScale(true);
$('scaleSqrt').onclick = () => view.honest && setScale(false);
function focusPoint() {
  const f = view.focus;
  if (f === 'all' || f === 'inner' || f === '8') return new THREE.Vector3();
  return planets[Number(f)].group.position.clone();
}
function frame() {
  const f = view.focus, target = focusPoint();
  let d;
  if (f === 'all') d = view.honest ? 520 : 105;
  else if (f === 'inner') d = view.honest ? 34 : 30;
  else if (f === '8') d = sunR() * 9;
  else d = planets[Number(f)].R * (Number(f) === 5 ? 9 : Number(f) === 4 ? 12 : 8);
  const dir = camera.position.clone().sub(controls.target).normalize();
  if (dir.lengthSq() < 0.5 || f === 'all' || f === 'inner') dir.set(0, 0.55, 0.84).normalize();
  const n = Number(f);
  if (n >= 0 && n < 8) {
    // From the lit side, above the planet's equator, slightly off the Sun line.
    const toSun = target.clone().negate().normalize(), pole = toThree(planets[n].pole).normalize();
    const side = new THREE.Vector3().crossVectors(pole, toSun).normalize();
    dir.copy(toSun).multiplyScalar(0.8).addScaledVector(pole, 0.5).addScaledVector(side, 0.45).normalize();
  }
  controls.target.copy(target);
  camera.position.copy(target).add(dir.multiplyScalar(d));
}
$('focus').onchange = e => {
  view.focus = e.target.value;
  const n = Number(view.focus);
  if (!Number.isNaN(n)) { view.selected = n; setInfo(); }
  frame();
};
// Click to select a body.
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let downAt = null;
renderer.domElement.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', e => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) return;
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(ndc, camera);
  // Generous pick: nearest body whose screen distance is small.
  let best = null, bestD = 1e9;
  for (const b of [...planets.map(p => [p.i, p.group.position, p.R]), [8, new THREE.Vector3(), sunR()]]) {
    const d = ray.ray.distanceToPoint(b[1]) / Math.max(b[2], camera.position.distanceTo(b[1]) * 0.02);
    if (d < 1.5 && d < bestD) { bestD = d; best = b[0]; }
  }
  if (best !== null) { view.selected = best; $('focus').value = String(best); view.focus = String(best); setInfo(); frame(); }
});

function runCheck(year) {
  const res = yearCheck(year);
  const rows = res.rows.map(r => `<tr><td>шаг ${fmt(r.h, 3)} сут</td><td class="r">|ΔE/E| ≤ ${r.drift.toExponential(1)}</td><td class="r">${PLANET[r.who]}: ${fmt(r.worst, 0)} км</td></tr>`).join('');
  $('checkTable').innerHTML = `<tr><td colspan="3" class="muted">Год ${res.year} → ${res.year + 1} (${iso(res.year * YEAR)} → ${iso((res.year + 1) * YEAR)})</td></tr>
    <tr><td></td><td class="r">дрейф энергии</td><td class="r">худшее отклонение от anchors.bin</td></tr>${rows}
    <tr><td colspan="3" class="muted" style="font-size:13px">Если отклонение почти не меняется при вдвое меньшем шаге, то это не ошибка шага. Это разница моделей: здесь спутники слиты с планетой в точку, а в Rust они отдельные тела с J2 и галактическим приливом.</td></tr>`;
}
$('recheck').onclick = () => runCheck(Math.floor(sim / YEAR));

// Report page height to the parent overview so the iframe can fit it.
const reportHeight = () => parent !== window && parent.postMessage({type: 'harness-solar-height', height: document.documentElement.scrollHeight}, '*');
new ResizeObserver(reportHeight).observe(document.body);

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false);
  labelRenderer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);

// ---------- start ----------
async function start() {
  const json = await (await fetch('solar-data/anchors.json')).json();
  const bin = Uint8Array.from(atob(json.data), c => c.charCodeAt(0));
  ANCH = new Float64Array(bin.buffer);
  GM = json.gm_km3_s2.map(g => g * UNIT);
  MEMBERS = Array.from({length: 9}, (_, k) => [k, ...MOONS.filter(m => m.parent === k).map(m => m.body)]);
  SYS_M = MEMBERS.map(list => list.reduce((s, i) => s + GM[i], 0));
  resize();
  setSim((Date.now() - J2000_MS) / 86400000);
  update(sim);
  view.focus = 'all';
  frame();
  setInfo(); setLegend();
  runCheck(Math.floor(sim / YEAR));
  let last = performance.now(), infoTick = 0;
  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (playing) {
      setSim(sim + Number($('speed').value) * dt);
      if (Math.abs(sim) >= DAYS) { playing = false; press('play', false); $('play').textContent = '▶ Пуск'; }
    }
    const before = focusPoint();
    const s = update(sim);
    // Follow the focused body.
    const after = focusPoint();
    const shift = after.sub(before);
    camera.position.add(shift); controls.target.add(shift);
    const turn = clock.getElapsedTime() * 0.23;   // as Studio: turn += dt · 0.23
    sunMat.uniforms.uTime.value = clock.getElapsedTime();
    updateSun(turn, sunR());
    controls.update();
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
    if ((infoTick = (infoTick + 1) % 10) === 0) {
      const dE = Math.abs((energy(s) - startE) / startE);
      $('hud').textContent = `${iso(sim)}  ·  Ньютон + 1PN Солнца, 9 тел, Йошида-6, h ≤ 0,5 сут  ·  |ΔE/E| от точки ${iso(startT)}: ${dE.toExponential(1)}`;
      setInfo();
    }
  });
}
start().catch(e => { $('err').style.display = 'flex'; $('err').textContent = 'Не удалось загрузить данные: ' + e.message; console.error(e); });
