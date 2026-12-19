// Galaxy → Sgr A* on one page. Layers are drawn in their own units
// (kpc, pc, au, M = GM/c²) and cross-faded by log10 of the camera distance.
// Physics: Galactic potential ported from crates/harness_ide/src/solar/dynamics.rs,
// photon orbits u'' + u = 3Mu² integrated per pixel in the fragment shader.
import * as THREE from 'three';

{
// ---------- constants (SI) ----------
const C = 299792458, GMSUN = 1.32712440018e20, HBAR = 1.054571817e-34, KB = 1.380649e-23, G = 6.67430e-11;
const AU = 1.495978707e11, PC = 648000 / Math.PI * AU, KPC = 1e3 * PC, YR = 365.25 * 86400;
const MBH = 4.297e6, R0BH = 8.277;                     // GRAVITY 2022
const RG = MBH * GMSUN / C / C;                         // GM/c² in metres
const RS = 2 * RG;
const MUAS = 180 / Math.PI * 3600e6;

// ---------- Galactic model, units kpc / Myr / Msun (dynamics.rs) ----------
const KPC_KM = 648000000 / Math.PI * 149597870.7;
const KM_S = 365.25 * 86400 * 1e6 / KPC_KM;            // (km/s) → kpc/Myr
const MU = 132712440041.279419 * KM_S * KM_S / KPC_KM; // G in kpc³/Myr²/Msun
const DISTANCE = 8.122, HEIGHT = 0.0208;
const ARMS = 4, PATTERN = 25, OMEGA = PATTERN * KM_S, PITCH = 15.5 * Math.PI / 180;
const SCALE = 2.6, THICK = 0.3, DENSITY = 3.9e7;
const BAR_SPEED = 40, BAR_R = 5, BAR_OMEGA = BAR_SPEED * KM_S;

const armPhase = (r, t) => Math.PI / 2 + 20 * Math.PI / 180 + OMEGA * t - Math.log(r / 8) / Math.tan(PITCH);
const barAngle = t => -28 * Math.PI / 180 - BAR_OMEGA * t;

function background([x, y, z]) {
  const r = Math.hypot(x, y, z);
  const halo = MU * 5.4e11, rs = 15.62, lg = Math.log1p(r / rs);
  let k = -halo * (lg - r / (r + rs)) / r ** 3;
  for (const [m, c] of [[1.71e9, 0.07], [5e9, 1]]) k -= MU * m / (r * (r + c) ** 2);
  const h = Math.hypot(z, 0.28), a = 3 + h, d = Math.hypot(Math.hypot(x, y), a), f = -MU * 6.8e10 / d ** 3;
  return [x * k + f * x, y * k + f * y, z * k + f * z * a / h];
}
function spiral([x, y, z], t) {
  const r = Math.hypot(x, y), m = ARMS;
  const gamma = m * (Math.atan2(y, x) + armPhase(r, t) - Math.PI / 2);
  const sin = Math.sin(gamma), cos = Math.cos(gamma);
  const k = m / (r * Math.sin(PITCH)), q = k * THICK, b = 1 + 0.4 * q, beta = q * b;
  const num = 1 + q + 0.3 * q * q, d = num / (1 + 0.3 * q), u = z / (THICK * b);
  const ls = -Math.log(Math.cosh(u));
  const amp = 4 * Math.PI * MU * THICK * DENSITY * Math.exp(-r / SCALE + beta * ls) / (k * d);
  const dld = (1 + 0.6 * q) / num - 0.3 / (1 + 0.3 * q);
  const dla = -1 / SCALE + (1 + q * dld - q * (1 + 0.8 * q) * ls - beta * Math.tanh(u) * u * 0.4 * q / b) / r;
  const radial = amp * (cos * dla + sin * m / (Math.tan(PITCH) * r));
  const tangent = -amp * sin * m / r, vertical = -amp * cos * k * Math.tanh(u);
  return [(radial * x - tangent * y) / r, (radial * y + tangent * x) / r, vertical];
}
function bar(p, t) {
  const [x, y] = p, r = Math.hypot(...p), s = Math.sin(barAngle(t)), c = Math.cos(barAngle(t));
  const u = c * x + s * y, v = c * y - s * x, q = (u * u - v * v) / (r * r);
  const dq = [2 * (c * u + s * v), 2 * (s * u - c * v), 0];
  let f, rf;
  if (r >= BAR_R) { const k = (BAR_R / r) ** 3; f = -k; rf = 3 * k; } else { const k = (r / BAR_R) ** 3; f = k - 2; rf = 3 * k; }
  const amp = 0.01 * (230 * KM_S) ** 2 * (DISTANCE / BAR_R) ** 3 / 3;
  return [0, 1, 2].map(i => -amp * (f * dq[i] + (rf - 2 * f) * q * p[i]) / (r * r));
}
const field = (p, t) => { const a = background(p), b = spiral(p, t), c = bar(p, t); return [0, 1, 2].map(i => a[i] + b[i] + c[i]); };

// Kick-drift-kick, same as dynamics.rs::advance. Samples every 1 Myr.
function sunPath(limit = 250, h = 0.05) {
  const out = new Map();
  for (const sign of [1, -1]) {
    let p = [-Math.sqrt(DISTANCE ** 2 - HEIGHT ** 2), 0, HEIGHT], v = [12.9, 245.6, 7.78].map(x => x * KM_S), t = 0;
    const n = Math.round(limit / h), every = Math.round(1 / h), dt = sign * h;
    out.set(0, { p: p.slice(), v: v.slice() });
    for (let i = 1; i <= n; i++) {
      const a0 = field(p, t);
      const half = v.map((x, k) => x + a0[k] * dt / 2);
      p = p.map((x, k) => x + half[k] * dt);
      t += dt;
      const a1 = field(p, t);
      v = half.map((x, k) => x + a1[k] * dt / 2);
      if (i % every === 0) out.set(Math.round(t), { p: p.slice(), v: v.slice() });
    }
  }
  return out;
}

// Circular speed v_c = sqrt(R dΦ/dR) at z = 0, by component (km/s).
function vc(R) {
  const v2 = {
    nucleus: MU * 1.71e9 * R / (R + 0.07) ** 2,
    bulge: MU * 5e9 * R / (R + 1) ** 2,
    disk: MU * 6.8e10 * R * R / (R * R + 3.28 ** 2) ** 1.5,
    halo: MU * 5.4e11 * (Math.log1p(R / 15.62) - R / (R + 15.62)) / R,
  };
  const tot = Object.values(v2).reduce((a, b) => a + b, 0);
  const s = x => Math.sqrt(x) / KM_S;
  return { total: s(tot), nucleus: s(v2.nucleus), bulge: s(v2.bulge), disk: s(v2.disk), halo: s(v2.halo) };
}

// ---------- Sgr A*: Schwarzschild / Kerr closed forms (units M) ----------
function kerr(a, inc) {
  const rPlus = 1 + Math.sqrt(1 - a * a);
  const z1 = 1 + Math.cbrt(1 - a * a) * (Math.cbrt(1 + a) + Math.cbrt(1 - a)), z2 = Math.sqrt(3 * a * a + z1 * z1);
  const iscoPro = 3 + z2 - Math.sqrt((3 - z1) * (3 + z1 + 2 * z2)), iscoRetro = 3 + z2 + Math.sqrt((3 - z1) * (3 + z1 + 2 * z2));
  const rphPro = 2 * (1 + Math.cos(2 / 3 * Math.acos(-a))), rphRetro = 2 * (1 + Math.cos(2 / 3 * Math.acos(a)));
  const th = Math.min(Math.max(inc, 0.02), Math.PI - 0.02), sn = Math.sin(th), ct = Math.cos(th) / sn;
  let up = [];
  if (a < 1e-3) {
    for (let i = 0; i <= 360; i++) { const f = i / 360 * 2 * Math.PI; up.push([Math.sqrt(27) * Math.cos(f), Math.sqrt(27) * Math.sin(f)]); }
  } else {
    const N = 1500, low = [];
    for (let i = 0; i <= N; i++) {
      const r = rphPro + (rphRetro - rphPro) * i / N;
      const xi = (r * r * (3 - r) - a * a * (r + 1)) / (a * (r - 1));
      const eta = r ** 3 * (4 * a * a - r * (r - 3) ** 2) / (a * a * (r - 1) ** 2);
      const b2 = eta + a * a * Math.cos(th) ** 2 - xi * xi * ct * ct;
      if (b2 < 0) continue;
      const al = -xi / sn, be = Math.sqrt(b2);
      up.push([al, be]); low.push([al, -be]);
    }
    up = up.concat(low.reverse());
  }
  const xs = up.map(p => p[0]), ys = up.map(p => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  return { rPlus, iscoPro, iscoRetro, rphPro, rphRetro, curve: up, width: maxX - minX, height: Math.max(...ys) - Math.min(...ys), centre: (maxX + minX) / 2 };
}

// ---------- S2 (GRAVITY 2020, A&A 636, L5) ----------
const S2 = { a: 0.125058, e: 0.884649, i: 134.567, w: 66.263, O: 228.171, P: 16.0455, tp: 2018.379, R0: 8.24871, M: 4.261e6 };
S2.aAU = S2.a * S2.R0 * 1e3;
S2.rg = S2.M * GMSUN / C / C;
S2.dphi = 6 * Math.PI * S2.rg / (S2.aAU * AU * (1 - S2.e ** 2));
S2.vp = Math.sqrt(S2.M * GMSUN * (1 + S2.e) / (S2.aAU * AU * (1 - S2.e))); // m/s
S2.rp = S2.aAU * (1 - S2.e);
function s2Pos(t, k, omegaOverride) {
  const n = 2 * Math.PI / S2.P, Mm = n * (t - S2.tp);
  let E = Mm;
  for (let j = 0; j < 30; j++) E -= (E - S2.e * Math.sin(E) - Mm) / (1 - S2.e * Math.cos(E));
  const nu = 2 * Math.atan2(Math.sqrt(1 + S2.e) * Math.sin(E / 2), Math.sqrt(1 - S2.e) * Math.cos(E / 2));
  const r = S2.aAU * (1 - S2.e * Math.cos(E));
  const w = omegaOverride ?? (S2.w * Math.PI / 180 + k * S2.dphi * (t - S2.tp) / S2.P);
  const O = S2.O * Math.PI / 180, inc = S2.i * Math.PI / 180, u = w + nu;
  const north = r * (Math.cos(O) * Math.cos(u) - Math.sin(O) * Math.sin(u) * Math.cos(inc));
  const east = r * (Math.sin(O) * Math.cos(u) + Math.cos(O) * Math.sin(u) * Math.cos(inc));
  const away = r * Math.sin(u) * Math.sin(inc);
  return new THREE.Vector3(east, north, away); // sky axes: east → +x, north → +y, observer at −z
}

// ---------- helpers ----------
const $ = id => document.getElementById(id);
const smooth = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
const num = (x, d = 3) => x.toLocaleString('ru-RU', { maximumSignificantDigits: d });
function sci(x, d = 3) {
  if (x === 0) return '0';
  const e = Math.floor(Math.log10(Math.abs(x)));
  if (e >= -2 && e < 5) return num(x, d);
  const m = x / 10 ** e;
  return `${m.toLocaleString('ru-RU', { maximumSignificantDigits: d })}·10${String(e).split('').map(c => SUP[c]).join('')}`;
}
function fmtDist(m) {
  if (m >= 0.5 * KPC) return `${num(m / KPC)} кпк`;
  if (m >= 0.05 * PC) return `${num(m / PC)} пк`;
  if (m >= 1000 * RS) return `${sci(m / AU)} а. е.`;
  return `${num(m / RS)} r<sub>s</sub>`;
}
function fmtLight(m) {
  const s = m / C;
  if (s > YR) return `свет идёт ${sci(s / YR)} лет`;
  if (s > 86400) return `свет идёт ${num(s / 86400)} сут`;
  if (s > 3600) return `свет идёт ${num(s / 3600)} ч`;
  return `свет идёт ${num(s / 60)} мин`;
}
let seed = 20221;
const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

// ---------- renderer ----------
const stage = $('stage'), hud = $('hud');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch (e) {
  $('err').style.display = 'flex'; $('err').textContent = 'WebGL недоступен: ' + e.message; throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.autoClear = false;
renderer.setClearColor(0x030306, 1);
stage.prepend(renderer.domElement);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const overlay = $('overlay'), octx = overlay.getContext('2d');

// Point sprites: R, phi0, height, size in layer units; rotation by mode.
const pointVS = `
attribute vec4 aOrb; attribute vec2 aRot; attribute vec3 aCol;
uniform float uT, uMode, uAlpha, uPx, uMax, uDark;
varying vec3 vC; varying float vA;
void main(){
  float w = mix(aRot.y, aRot.x, uMode);
  float ph = aOrb.y - w*uT;
  vec4 mv = modelViewMatrix*vec4(aOrb.x*sin(ph), aOrb.z, aOrb.x*cos(ph), 1.);
  float s = aOrb.w*uPx/max(-mv.z, 1e-6);
  // Stars are point sources: size stops growing at uMax and brightness does not
  // grow either, so the camera inside a cluster sees points, not a haze.
  // Dust keeps its physical size and thins out when it fills the screen.
  float cap = uDark > .5 ? 6. : uMax;
  gl_PointSize = clamp(s, 1.2, cap);
  vA = uAlpha*clamp(s/1.2, .25, 1.)*(uDark > .5 && s > cap ? pow(cap/s, 2.) : 1.);
  vC = aCol;
  gl_Position = projectionMatrix*mv;
}`;
const pointFS = `
uniform float uDark;
varying vec3 vC; varying float vA;
void main(){
  float d = length(gl_PointCoord - .5)*2.;
  float a = exp(-d*d*3.5)*(1. - smoothstep(.85, 1., d));
  if (uDark > .5) gl_FragColor = vec4(0., 0., 0., a*vA);
  else gl_FragColor = vec4(vC*a*vA, 1.);
}`;
function pointMaterial(dark = false) {
  const m = new THREE.ShaderMaterial({
    vertexShader: pointVS, fragmentShader: pointFS, transparent: true, depthWrite: false, depthTest: false,
    uniforms: { uT: { value: 0 }, uMode: { value: 0 }, uAlpha: { value: 1 }, uPx: { value: 500 }, uMax: { value: 4 }, uDark: { value: dark ? 1 : 0 } },
  });
  if (dark) { m.blending = THREE.CustomBlending; m.blendSrc = THREE.ZeroFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; }
  else m.blending = THREE.AdditiveBlending;
  return m;
}
function cloud(rows, dark = false) {
  const n = rows.length, orb = new Float32Array(n * 4), rot = new Float32Array(n * 2), col = new Float32Array(n * 3);
  rows.forEach((r, i) => { orb.set(r.o, i * 4); rot.set(r.w, i * 2); col.set(r.c, i * 3); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('aOrb', new THREE.BufferAttribute(orb, 4));
  g.setAttribute('aRot', new THREE.BufferAttribute(rot, 2));
  g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const p = new THREE.Points(g, pointMaterial(dark));
  p.frustumCulled = false;
  return p;
}
function glowSprite(color, size) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, color); gr.addColorStop(0.25, color.replace(/[\d.]+\)$/, '0.35)')); gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true }));
  s.scale.set(size, size, 1);
  return s;
}

// ---------- layer 0: Galaxy (kpc) ----------
const omegaStar = R => vc(Math.max(R, 0.05)).total * KM_S / Math.max(R, 0.05);
function galaxyRows() {
  const rows = [], dust = [];
  const gammaAt = (R, phi) => ARMS * (phi + armPhase(R, 0) - Math.PI / 2);
  const disk = (count, thick, accept, col, size, out, Rmin = 1.2) => {
    let made = 0;
    while (made < count) {
      const R = -SCALE * Math.log(rnd() * rnd() + 1e-12);
      if (R < Rmin || R > 17) continue;
      const phi = rnd() * 2 * Math.PI;
      if (rnd() > accept((1 + Math.cos(gammaAt(R, phi))) / 2, gammaAt(R, phi), R)) continue;
      const z = thick * Math.atanh(2 * rnd() * 0.999 - 0.999);
      const c = col(R);
      out.push({ o: [R, phi, z, size * (0.6 + 0.8 * rnd())], w: [omegaStar(R), OMEGA], c });
      made++;
    }
  };
  const tint = (c, k) => c.map(v => v * k);
  disk(150000, 0.3, s => 0.5 + 0.5 * s * s, R => tint([1, 0.82, 0.6], 0.22 * (0.7 + 0.6 * rnd())), 0.07, rows);
  disk(110000, 0.1, s => s ** 6, R => tint([0.62, 0.76, 1], 0.32 * (0.6 + 0.8 * rnd())), 0.06, rows, 2.5);
  disk(5000, 0.06, s => s ** 14, R => [0.95, 0.32, 0.45], 0.12, rows, 3);
  disk(55000, 0.07, (s, g) => ((1 + Math.cos(g - 0.5)) / 2) ** 8, R => [0, 0, 0], 0.16, dust, 2.4);
  // Bulge (Hernquist, c = 1 kpc) and bar (5 kpc, −28°) with the bar pattern speed.
  const b0 = barAngle(0);
  for (let i = 0; i < 45000; i++) {
    const s = Math.sqrt(rnd()), r = 0.6 * s / (1 - s);
    if (r > 3.5) { i--; continue; }
    const ct = 2 * rnd() - 1, ph = 2 * Math.PI * rnd(), st = Math.sqrt(1 - ct * ct);
    const x = r * st * Math.cos(ph), y = r * st * Math.sin(ph), z = 0.6 * r * ct;
    const R = Math.hypot(x, y);
    rows.push({ o: [R, Math.atan2(y, x), z, 0.06], w: [omegaStar(R), BAR_OMEGA], c: tint([1, 0.78, 0.5], 0.26 * (0.6 + 0.8 * rnd())) });
  }
  for (let i = 0; i < 50000; i++) {
    const u = (rnd() < 0.5 ? -1 : 1) * Math.min(-1.5 * Math.log(1 - rnd()), BAR_R), v = 0.45 * gauss() * (1 - Math.abs(u) / BAR_R * 0.6), z = 0.28 * gauss() * (1 - Math.abs(u) / BAR_R * 0.5);
    const x = u * Math.cos(b0) - v * Math.sin(b0), y = u * Math.sin(b0) + v * Math.cos(b0), R = Math.hypot(x, y);
    rows.push({ o: [R, Math.atan2(y, x), z, 0.06], w: [omegaStar(R), BAR_OMEGA], c: tint([1, 0.8, 0.55], 0.22 * (0.6 + 0.8 * rnd())) });
  }
  return { rows, dust };
}
const scene0 = new THREE.Scene();
const galaxy = galaxyRows();
const stars0 = cloud(galaxy.rows), dust0 = cloud(galaxy.dust, true);
scene0.add(stars0, dust0);
const core0 = glowSprite('rgba(255,214,150,0.9)', 5.5); core0.userData.size = 5.5; scene0.add(core0);
const path = sunPath();
const toScene = ([x, y, z]) => new THREE.Vector3(y, z, x); // dynamics.rs renderer order (Y, Z, X)
const pathPts = [], pathCol = [];
for (let t = -250; t <= 250; t++) {
  const s = path.get(t); if (!s) continue;
  pathPts.push(toScene(s.p));
  const k = t < 0 ? 0.35 + 0.65 * (1 + t / 250) : 1;
  pathCol.push(...(t < 0 ? [1 * k, 0.85 * k, 0.4 * k] : [0.45, 0.85, 1]));
}
const pathGeo = new THREE.BufferGeometry().setFromPoints(pathPts);
pathGeo.setAttribute('color', new THREE.Float32BufferAttribute(pathCol, 3));
const pathLine = new THREE.Line(pathGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.75, depthTest: false }));
scene0.add(pathLine);
const sun0 = glowSprite('rgba(255,236,170,1)', 0.9); scene0.add(sun0);
function sunAt(t) {
  const a = Math.floor(t), b = Math.min(a + 1, 250), f = t - a, A = path.get(a), B = path.get(b) || A;
  const p = A.p.map((x, k) => x + (B.p[k] - x) * f), v = A.v.map((x, k) => x + (B.v[k] - x) * f);
  return { p, v };
}

// ---------- layer 1: nuclear star cluster (pc) ----------
const scene1 = new THREE.Scene();
{
  const rows = [];
  for (let i = 0; i < 70000; i++) {
    const r = 14 * rnd() ** (1 / 1.2), ct = 2 * rnd() - 1, ph = 2 * Math.PI * rnd(), st = Math.sqrt(1 - ct * ct);
    const x = r * st * Math.cos(ph), y = r * st * Math.sin(ph), z = 0.7 * r * ct, R = Math.hypot(x, y);
    rows.push({ o: [R, Math.atan2(y, x), z, 0.05 + 0.05 * rnd()], w: [0, 0], c: [1, 0.8, 0.55].map(v => v * 0.35 * (0.5 + rnd())) });
  }
  // Circumnuclear disk 1.5–4 pc (gas, drawn tilted by 20° via z ∝ R sin φ).
  for (let i = 0; i < 9000; i++) {
    const R = 1.5 + 2.5 * Math.sqrt(rnd()), ph = 2 * Math.PI * rnd(), z = 0.36 * R * Math.sin(ph) + 0.12 * gauss();
    rows.push({ o: [R, ph, z, 0.12], w: [0, 0], c: [0.9, 0.3, 0.35].map(v => v * 0.25 * (0.6 + rnd())) });
  }
  // Clockwise disk of young stars 0.05–0.5 pc.
  for (let i = 0; i < 260; i++) {
    const R = 0.05 + 0.45 * rnd() ** 1.5, ph = 2 * Math.PI * rnd();
    rows.push({ o: [R, ph, 0.25 * R * Math.sin(ph + 1) + 0.03 * gauss(), 0.06], w: [0, 0], c: [0.6, 0.75, 1].map(v => v * 1.4) });
  }
  scene1.add(cloud(rows));
  const core1 = glowSprite('rgba(255,210,140,0.9)', 0.6); core1.userData.size = 0.6; scene1.add(core1);
}

// ---------- layer 2: S2 (au) ----------
const scene2 = new THREE.Scene();
const s2Lines = new THREE.Group(); scene2.add(s2Lines);
const s2Star = glowSprite('rgba(170,200,255,1)', 90); scene2.add(s2Star);
const s2Hole = glowSprite('rgba(255,200,130,0.9)', 50); scene2.add(s2Hole);
let s2Key = '';
function buildS2(t, k) {
  const j = Math.floor((t - S2.tp) / S2.P + 0.5), key = j + ':' + k;
  if (key === s2Key) return; s2Key = key;
  s2Lines.clear();
  for (let n = j - 7; n <= j; n++) {
    const w = S2.w * Math.PI / 180 + k * S2.dphi * n, pts = [];
    for (let i = 0; i <= 720; i++) pts.push(s2Pos(S2.tp + n * S2.P + (i / 720 - 0.5) * S2.P, k, w));
    const age = j - n, op = n === j ? 0.95 : 0.45 * (1 - age / 8);
    const col = n === j ? 0x9fc4ff : 0x6d7fb8;
    s2Lines.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: op, depthTest: false })));
  }
}

// ---------- layer 3: Sgr A* ray tracing (units M = GM/c²) ----------
const bhFS = `
precision highp float;
uniform vec3 uCam; uniform mat3 uRot;
uniform float uTanY, uAspect, uTime, uAlpha, uRin, uRout, uShift, uDisk, uGrid, uTpk;
varying vec2 vUv;
vec3 h3(vec3 p){ return fract(sin(vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6))))*43758.5453); }
float vnoise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  float n000=h3(i).x, n100=h3(i+vec3(1,0,0)).x, n010=h3(i+vec3(0,1,0)).x, n110=h3(i+vec3(1,1,0)).x;
  float n001=h3(i+vec3(0,0,1)).x, n101=h3(i+vec3(1,0,1)).x, n011=h3(i+vec3(0,1,1)).x, n111=h3(i+vec3(1,1,1)).x;
  return mix(mix(mix(n000,n100,f.x),mix(n010,n110,f.x),f.y),mix(mix(n001,n101,f.x),mix(n011,n111,f.x),f.y),f.z);
}
float fbm(vec3 p){ float s=0., a=.5; for(int i=0;i<4;i++){ s+=a*vnoise(p); p*=2.03; a*=.5; } return s; }
vec3 bb(float T){ // Helland's fit of blackbody chromaticity, T in K
  float t = clamp(T, 1000., 40000.)/100.;
  float r = t <= 66. ? 1. : clamp(1.292936*pow(t-60., -.1332048), 0., 1.);
  float g = t <= 66. ? clamp(.3900816*log(t)-.6318414, 0., 1.) : clamp(1.1298909*pow(t-60., -.0755148), 0., 1.);
  float b = t >= 66. ? 1. : (t <= 19. ? 0. : clamp(.5432068*log(t-10.)-1.1962541, 0., 1.));
  return vec3(r,g,b);
}
float star(vec3 d, float sc, float keep, out vec3 tint){
  vec3 c = floor(d*sc), r = h3(c);
  tint = vec3(0);
  if (r.x > keep) return 0.;
  vec3 sd = normalize(c + .15 + .7*h3(c+7.1));
  float th2 = 2.*(1. - dot(sd, d));
  float s = 0.0011;
  tint = bb(3000. + 9000.*r.y*r.y);
  return exp(-th2/(s*s))*pow(r.z, 3.)*3.;
}
vec3 sky(vec3 d){
  vec3 col = vec3(0), t;
  float s1 = star(d, 140., .22, t); col += s1*t;
  float s2 = star(d, 320., .1, t); col += s2*t*.5;
  float band = exp(-d.y*d.y*18.);
  col += band*(.03 + .05*fbm(d*6.))*vec3(1., .86, .7);
  if (uGrid > .5) {
    float lon = atan(d.x, d.z), lat = asin(clamp(d.y, -1., 1.));
    float gl = max(1. - smoothstep(0., .012, abs(sin(lon*6.))), 1. - smoothstep(0., .012, abs(sin(lat*6.))));
    col += gl*vec3(.25, .7, .8)*.8;
  }
  return col;
}
void main(){
  vec2 ndc = vUv*2. - 1.;
  vec3 dir = normalize(uRot*vec3(ndc.x*uTanY*uAspect, ndc.y*uTanY, -1.));
  float r0 = length(uCam);
  vec3 e1 = uCam/r0;
  float ca = dot(dir, e1);
  vec3 t2 = dir - ca*e1; float sa = length(t2);
  vec3 e2 = sa > 1e-7 ? t2/sa : normalize(cross(e1, vec3(.31, .9, .17)));
  sa = max(sa, 1e-7);
  float u = 1./r0, du = -u*sqrt(1. - 2.*u)*ca/sa, phi = 0.;
  float lam = -cross(uCam, dir).y/sqrt(1. - 2./r0);           // L_z / E of the photon
  float uFar = 1./(uRout*1.05);
  float s0 = e1.y;
  vec3 col = vec3(0);
  int fate = 0;                                                // 0 running, 1 escaped, 2 horizon, 3 disk
  bool far = false;
  for (int i = 0; i < 900; i++) {
    float h = u > .025 ? .02 : .06;
    float uPrev = u;
    // RK4 for u'' = 3u² − u
    float k1u = du,            k1v = 3.*u*u - u;
    float u2 = u + .5*h*k1u,   v2 = du + .5*h*k1v;
    float k2u = v2,            k2v = 3.*u2*u2 - u2;
    float u3 = u + .5*h*k2u,   v3 = du + .5*h*k2v;
    float k3u = v3,            k3v = 3.*u3*u3 - u3;
    float u4 = u + h*k3u,      v4 = du + h*k3v;
    float k4u = v4,            k4v = 3.*u4*u4 - u4;
    u += h/6.*(k1u + 2.*k2u + 2.*k3u + k4u);
    du += h/6.*(k1v + 2.*k2v + 2.*k3v + k4v);
    phi += h;
    if (u > .5) { fate = 2; break; }
    if (u < 1e-4) { fate = 1; break; }
    float s1 = cos(phi)*e1.y + sin(phi)*e2.y;
    if (!far && uDisk > .5 && s0*s1 <= 0.) {
      float f = s0/(s0 - s1);
      float uc = mix(uPrev, u, f), rc = 1./uc, pc = phi - h + f*h;
      if (rc > uRin && rc < uRout) {
        vec3 P = (cos(pc)*e1 + sin(pc)*e2)*rc;
        float Om = pow(rc, -1.5);
        float g = uShift < .5 ? sqrt(1. - 3./rc)/(sqrt(1. - 2./r0)*(1. - Om*lam))
                : (uShift < 1.5 ? sqrt(1. - 2./rc)/sqrt(1. - 2./r0) : 1.);
        float F = (1. - sqrt(uRin/rc))/(rc*rc*rc);
        float rpk = uRin*49./36.;
        float Fmax = (1. - sqrt(uRin/rpk))/(rpk*rpk*rpk);
        float Fr = F/Fmax;
        // Stylised turbulence advected with Keplerian Omega(r), two phases to limit winding.
        float psi = atan(P.x, P.z);
        float Tc = 60., p1 = fract(uTime/Tc), p2 = fract(uTime/Tc + .5);
        float a1 = psi - Om*p1*Tc, a2 = psi - Om*p2*Tc;
        float n1 = fbm(vec3(cos(a1)*rc*.9, sin(a1)*rc*.9, log(rc)*5.));
        float n2 = fbm(vec3(cos(a2)*rc*.9, sin(a2)*rc*.9, log(rc)*5. + 3.7));
        float n = mix(n1, n2, abs(2.*p1 - 1.));
        float edge = smoothstep(uRout, uRout*.7, rc);
        float I = pow(g, 4.)*Fr*(.45 + 1.1*n)*edge;
        col = bb(g*uTpk*pow(Fr, .25))*I*.75;
        fate = 3; break;
      }
    }
    s0 = s1;
    if (du < 0. && u < uFar) far = true;
    if (far && u < .002) { fate = 1; break; }
  }
  if (fate == 1 || fate == 0) {
    vec3 T = (-sin(phi)*e1 + cos(phi)*e2)*u - (cos(phi)*e1 + sin(phi)*e2)*du;
    vec3 d = u < 1e-4 && phi < .1 ? dir : normalize(T);
    col = sky(d);
  }
  float lum = dot(col, vec3(.299, .587, .114));
  if (fate == 3) col = max(mix(vec3(lum), col, 1.7), 0.);     // stylised saturation of the disk colour
  col = 1. - exp(-col*1.1);
  gl_FragColor = vec4(col*uAlpha, 1.);
}`;
const bhMat = new THREE.ShaderMaterial({
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: bhFS, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, transparent: true,
  uniforms: {
    uCam: { value: new THREE.Vector3() }, uRot: { value: new THREE.Matrix3() }, uTanY: { value: 0.4 }, uAspect: { value: 1 },
    uTime: { value: 0 }, uAlpha: { value: 1 }, uRin: { value: 6 }, uRout: { value: 24 }, uShift: { value: 0 }, uDisk: { value: 1 },
    uGrid: { value: 0 }, uTpk: { value: 4300 },
  },
});
const scene3 = new THREE.Scene();
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bhMat); quad.frustumCulled = false; scene3.add(quad);

// ---------- layers ----------
const LAYERS = [
  { scene: scene0, unit: KPC, alpha: L => smooth(17.6, 18.5, L), extent: 60 },
  { scene: scene1, unit: PC, alpha: L => smooth(14.6, 15.3, L) * (1 - smooth(18.4, 19.1, L)), extent: 60 },
  { scene: scene2, unit: AU, alpha: L => smooth(12.4, 13.0, L) * (1 - smooth(15.5, 16.2, L)), extent: 6000 },
  { scene: scene3, unit: RG, alpha: L => 1 - smooth(12.5, 13.1, L) },
];
const LEVELS = [
  { L: 21.0, el: 0.62, az: Math.PI + 0.5 },
  { L: Math.log10(10 * PC), el: 0.42, az: Math.PI + 0.6 },
  { L: Math.log10(7000 * AU), el: 0.0, az: Math.PI },
  { L: Math.log10(30 * RG), el: 0.2, az: Math.PI + 0.35 },
];

// ---------- state & controls ----------
const st = { L: 21, az: Math.PI + 0.5, el: 0.62, t: 0, ts2: 2018.0, tbh: 0, play: true, mode: 0, prec: 20, spin: 0.9, kerr: true, anim: null };
const zoom = $('zoom'), timeIn = $('time');
const press = (b, on) => b.setAttribute('aria-pressed', on);
function goTo(level, seconds) {
  const T = LEVELS[level];
  st.anim = { from: { L: st.L, el: st.el, az: st.az }, to: T, t0: performance.now(), dur: seconds * 1000 };
}
$('dive').onclick = () => goTo(st.L > 13 ? 3 : 0, st.L > 13 ? 16 : 10);
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => goTo(+b.dataset.go, 6));
$('play').onclick = () => { st.play = !st.play; press($('play'), st.play); $('play').textContent = st.play ? '❚❚ Пауза' : '▶ Пуск'; };
zoom.oninput = () => { st.anim = null; st.L = +zoom.value; };
timeIn.oninput = () => { st.t = +timeIn.value; };
$('rotPattern').onclick = () => { st.mode = 0; press($('rotPattern'), true); press($('rotStars'), false); };
$('rotStars').onclick = () => { st.mode = 1; press($('rotPattern'), false); press($('rotStars'), true); };
$('shift').onchange = e => { bhMat.uniforms.uShift.value = +e.target.value; };
const toggle = (id, fn) => { const b = $(id); b.onclick = () => { const on = b.getAttribute('aria-pressed') !== 'true'; press(b, on); fn(on); }; };
toggle('tDisk', on => bhMat.uniforms.uDisk.value = on ? 1 : 0);
toggle('tGrid', on => bhMat.uniforms.uGrid.value = on ? 1 : 0);
toggle('tKerr', on => st.kerr = on);
$('spin').oninput = e => { st.spin = +e.target.value; $('spinOut').textContent = st.spin.toLocaleString('ru-RU', { minimumFractionDigits: 3 }); fillBH(); };
$('prec').oninput = e => { st.prec = +e.target.value; $('precOut').textContent = '×' + st.prec; };

// Drag to orbit, wheel / pinch to zoom on a log scale.
const ptrs = new Map(); let pinch = 0;
stage.addEventListener('pointerdown', e => { stage.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); stage.style.cursor = 'grabbing'; });
stage.addEventListener('pointerup', e => { ptrs.delete(e.pointerId); pinch = 0; stage.style.cursor = 'grab'; });
stage.addEventListener('pointercancel', e => { ptrs.delete(e.pointerId); pinch = 0; });
stage.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId)) return;
  const [x0, y0] = ptrs.get(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (pinch) { st.anim = null; st.L = Math.min(21.1, Math.max(10.95, st.L - Math.log10(d / pinch) * 1.5)); }
    pinch = d; return;
  }
  st.anim = null;
  st.az -= (e.clientX - x0) * 0.006;
  st.el = Math.min(1.5, Math.max(-1.5, st.el + (e.clientY - y0) * 0.005));
});
stage.addEventListener('wheel', e => { e.preventDefault(); st.anim = null; st.L = Math.min(21.1, Math.max(10.95, st.L + e.deltaY * 0.0012)); }, { passive: false });

// ---------- labels ----------
const labels = $('labels');
const mkLabel = (text, cls = '') => { const d = document.createElement('div'); d.className = 'lbl ' + cls; d.innerHTML = text; labels.append(d); return d; };
const lb = { sun: mkLabel('Солнце'), bar: mkLabel('перемычка 5 кпк'), sgr: mkLabel('Sgr A*', 'bh'), cnd: mkLabel('околоядерный диск'), nsc: mkLabel('ядерное скопление'), s2: mkLabel('S2'), peri: mkLabel('перицентр') };
const W = { w: 1, h: 1 };
function place(el, v, alpha) {
  if (alpha < 0.25) { el.style.display = 'none'; return; }
  const p = v.clone().project(camera);
  if (p.z > 1 || Math.abs(p.x) > 1.05 || Math.abs(p.y) > 1.05) { el.style.display = 'none'; return; }
  el.style.display = 'block'; el.style.opacity = alpha;
  el.style.left = (p.x + 1) / 2 * W.w + 'px'; el.style.top = (1 - p.y) / 2 * W.h + 'px';
}

// ---------- tables ----------
const row = (k, v) => `<tr><td>${k}</td><td class="r">${v}</td></tr>`;
const thetaG = RG / (R0BH * KPC) * MUAS;
function fillBH() {
  const k = kerr(st.spin, Math.PI / 2 - st.el);
  const TH = HBAR * C ** 3 / (8 * Math.PI * MBH * GMSUN * KB);
  const Mkg = MBH * GMSUN / G, tev = 5120 * Math.PI * G * G * Mkg ** 3 / (HBAR * C ** 4) / YR;
  $('bhTable').innerHTML = [
    row('r<sub>s</sub> = 2GM/c²', `${sci(RS / 1e3)} км = ${num(RS / AU)} а. е.`),
    row('GM/(c²D), угол', `${num(thetaG)} мкс дуги`),
    row('Тень 2√27 GM/c², диаметр', `<b>${num(2 * Math.sqrt(27) * thetaG)} мкс дуги</b>`),
    row('Фотонная сфера 1,5 r<sub>s</sub>', `${sci(1.5 * RS / 1e3)} км`),
    row('ISCO 3 r<sub>s</sub>, период', `${num(2 * Math.PI * Math.sqrt(216) * RG / C / 60)} мин`),
    row(`Керр a = ${num(st.spin)}: r₊`, `${num(k.rPlus)} M`),
    row('ISCO прямая / обратная', `${num(k.iscoPro)} / ${num(k.iscoRetro)} M`),
    row('Тень Керра: ширина × высота', `${num(k.width)} × ${num(k.height)} M`),
    row('Сдвиг центра тени', `${num(k.centre)} M = ${num(k.centre * thetaG)} мкс`),
    row('Температура Хокинга', `${sci(TH)} K`),
    row('Время испарения', `${sci(tev)} лет`),
  ].join('');
  $('hawkingNote').innerHTML = `Для Sgr A* T<sub>H</sub> = ${sci(TH)} K — в 10¹⁴ раз холоднее реликтового фона 2,7 K, поэтому сейчас дыра поглощает, а не испаряется. Время испарения ~${sci(tev)} лет.`;
  st.kerrCurve = k;
}
fillBH();
$('s2Table').innerHTML = [
  row('Большая полуось', `${num(S2.a * 1e3)} мсд = ${num(S2.aAU, 4)} а. е.`),
  row('Эксцентриситет', num(S2.e, 6)),
  row('Период', `${num(S2.P, 6)} лет`),
  row('Перицентр a(1−e)', `${num(S2.rp, 4)} а. е. = ${num(S2.rp * AU / RS, 4)} r<sub>s</sub>`),
  row('Скорость в перицентре', `${num(S2.vp / 1e3, 4)} км/с = ${num(S2.vp / C * 100, 3)}% c`),
  row('Δφ = 6πGM/(c²a(1−e²))', `<b>${num(S2.dphi * 180 / Math.PI * 60, 3)}′</b> за оборот`),
  row('Красное смещение ОТО + поперечный Доплер', `${num((S2.rg / (S2.rp * AU) + (S2.vp / C) ** 2 / 2) * C / 1e3, 3)} км/с`),
].join('');

// Rotation curve plot.
function drawCurve() {
  const cv = $('curve'), w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(devicePixelRatio, 2);
  if (!w) return;
  cv.width = w * dpr; cv.height = h * dpr;
  const x = cv.getContext('2d'); x.scale(dpr, dpr);
  const css = getComputedStyle(document.documentElement), ink = css.getPropertyValue('--ink').trim(), muted = css.getPropertyValue('--muted').trim(), line = css.getPropertyValue('--line').trim();
  const pad = { l: 40, r: 10, t: 10, b: 26 }, Rm = 20, Vm = 300;
  const X = R => pad.l + R / Rm * (w - pad.l - pad.r), Y = v => h - pad.b - v / Vm * (h - pad.t - pad.b);
  x.font = '11px "IBM Plex Mono", monospace'; x.fillStyle = muted; x.strokeStyle = line; x.lineWidth = 1;
  for (let v = 0; v <= Vm; v += 50) { x.beginPath(); x.moveTo(pad.l, Y(v)); x.lineTo(w - pad.r, Y(v)); x.stroke(); x.fillText(v, 6, Y(v) + 4); }
  for (let R = 0; R <= Rm; R += 5) x.fillText(R + (R === Rm ? ' кпк' : ''), X(R) - (R === Rm ? 40 : 4), h - 8);
  const series = [['halo', '#7a8fc0', 'гало'], ['disk', '#5aa6a0', 'диск'], ['bulge', '#d49a52', 'балдж+ядро'], ['total', ink, 'сумма']];
  for (const [key, col, name] of series) {
    x.strokeStyle = col; x.lineWidth = key === 'total' ? 2.4 : 1.4; x.beginPath();
    for (let i = 1; i <= 200; i++) {
      const R = i / 200 * Rm, v = vc(R), val = key === 'bulge' ? Math.hypot(v.bulge, v.nucleus) : v[key];
      i === 1 ? x.moveTo(X(R), Y(val)) : x.lineTo(X(R), Y(val));
    }
    x.stroke();
    const R = key === 'halo' ? 17 : key === 'disk' ? 13 : key === 'bulge' ? 2.2 : 11;
    const v = vc(R), val = key === 'bulge' ? Math.hypot(v.bulge, v.nucleus) : v[key];
    x.fillStyle = col; x.fillText(name, X(R) + 4, Y(val) - 6);
  }
  x.setLineDash([5, 4]); x.strokeStyle = '#c0607a'; x.lineWidth = 1.6; x.beginPath();
  x.moveTo(X(5), Y(229 - 1.7 * (5 - 8.122))); x.lineTo(X(Rm), Y(229 - 1.7 * (Rm - 8.122))); x.stroke(); x.setLineDash([]);
  const vs = vc(DISTANCE).total;
  x.fillStyle = '#e0a94a'; x.beginPath(); x.arc(X(DISTANCE), Y(vs), 4.5, 0, 7); x.fill();
  x.fillStyle = ink; x.fillText('Солнце', X(DISTANCE) + 6, Y(vs) + 16);
  $('curveNote').textContent = `Модель: v_c(R₀ = 8,122 кпк) = ${num(vs, 4)} км/с, галактический год 2πR₀/v_c = ${num(2 * Math.PI * DISTANCE / (vs * KM_S), 3)} млн лет. Солнце сейчас движется со скоростью 245,6 км/с по азимуту: v_c плюс собственное движение.`;
}
const curveObs = new ResizeObserver(drawCurve); curveObs.observe($('curve'));

// KaTeX.
document.querySelectorAll('.tex').forEach(el => {
  try { katex.render(el.dataset.tex, el, { displayMode: true, throwOnError: false, strict: false }); }
  catch (e) { el.textContent = el.dataset.tex; }
});

// ---------- formula catalogue: black holes, holography, strings, branes ----------
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const STATUS = { observed: 'установлено наблюдениями', theory: 'теоретический результат', hypothesis: 'гипотеза, не проверена экспериментом' };
const GROUPS = { bh: 'Чёрные дыры', holo: 'Голография и горизонт (Саскинд)', string: 'Струны', brane: 'Браны и AdS/CFT' };
const fState = { status: 'all', rust: false, rows: [] };
function texHtml(s) {
  try { return katex.renderToString(s, { displayMode: true, throwOnError: false, strict: false }); }
  catch (e) { return `<pre>${esc(s)}</pre>`; }
}
function drawFormulas() {
  const rows = fState.rows.filter(e => (fState.status === 'all' || e.status === fState.status) && (!fState.rust || e.compile.ok));
  $('fCount').textContent = `${rows.length} из ${fState.rows.length}`;
  $('fList').innerHTML = Object.entries(GROUPS).map(([g, name]) => {
    const part = rows.filter(e => e.group === g);
    if (!part.length) return '';
    return `<h4>${name}</h4>` + part.map(e => `<div class="fitem">
      <div class="head"><b>${esc(e.title)}</b><span class="badge ${esc(e.status)}">${STATUS[e.status]}</span>
      <span class="badge ${e.compile.ok ? 'rust' : 'norust'}">${e.compile.ok ? 'Rust: компилируется' : 'Rust: нужно расширение'}</span>${e.catalog ? '<span class="badge catalog">в каталоге math_physics</span>' : ''}</div>
      <div class="tex">${texHtml(e.display)}</div>
      <p>${esc(e.note)}</p>
      ${e.catalog ? `<p class="muted">Rust: <code>${esc(e.catalog.rust)}</code> · источник в каталоге: ${esc(e.catalog.source)}</p>` : ''}
      <p class="src">${e.sources.map(s => `<a href="${esc(s.url)}" rel="noopener">${esc(s.title)}</a>`).join(' · ')}</p>
      <details><summary>Вход компилятора и результат</summary><pre>${esc(e.source_tex)}</pre>
      <p class="muted">${e.compile.ok ? esc(e.compile.detail) : 'Не компилируется: ' + esc(e.compile.needs) + '. Ошибка парсера: ' + esc(e.compile.detail)}</p></details>
    </div>`).join('');
  }).join('') || '<p class="muted" style="margin-top:8px">Нет формул с таким фильтром.</p>';
}
document.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
  fState.status = b.dataset.f;
  document.querySelectorAll('[data-f]').forEach(x => press(x, x === b));
  drawFormulas();
});
$('fRust').onclick = () => { fState.rust = !fState.rust; press($('fRust'), fState.rust); drawFormulas(); };
fetch('galaxy-data/equations/index.json').then(r => r.json()).then(d => {
  fState.rows = d.equations;
  $('fNote').textContent = d.compile_note;
  drawFormulas();
}).catch(e => { $('fList').innerHTML = `<p class="muted">Не удалось загрузить формулы: ${esc(e.message)}</p>`; });

// ---------- info card ----------
let infoLayer = -1;
const INFO = [
  ['Млечный Путь', 'Звёзды выбраны по плотности экспоненциального диска с 4 логарифмическими рукавами, балджу Хернквиста и перемычке. Жёлтая линия — путь Солнца за прошедшие 250 млн лет, голубая — на 250 млн лет вперёд в потенциале dynamics.rs.'],
  ['Ядро Галактики', 'Ядерное звёздное скопление (~2,5·10⁷ M☉, r_eff ≈ 4 пк), околоядерный диск газа 1,5–4 пк и диск молодых звёзд внутри 0,5 пк. Внутри радиуса влияния r_h = GM/σ² звёзды движутся уже вокруг чёрной дыры.'],
  ['Звезда S2', 'Орбита по элементам GRAVITY 2020, вид как с Земли: север вверх, восток влево. Каждый оборот перицентр поворачивается на Δφ ≈ 12′ (ОТО). Ползунок «Прецессия S2» усиливает поворот, чтобы стала видна розетка.'],
  ['Стрелец A*', 'Каждый пиксель — луч, проинтегрированный назад по уравнению u″ + u = 3Mu². Тёмный круг — тень (b < 3√3 M). Тонкое кольцо по её краю — лучи, сделавшие оборот у фотонной сферы. Над и под тенью видна обратная сторона диска, поднятая линзированием.'],
];
function updateInfo(layer) {
  const s = sunAt(st.t), R = Math.hypot(s.p[0], s.p[1]), sp = Math.hypot(...s.v) / KM_S;
  const rows = [
    [row('Солнце: R', `${num(R, 4)} кпк`), row('Солнце: z', `${num(s.p[2] * 1e3, 3)} пк`), row('Скорость', `${num(sp, 4)} км/с`), row('Поворот рукавов', `${num(((-OMEGA * st.t * 180 / Math.PI) % 360 + 360) % 360, 3)}°`), row('Поворот бара', `${num(((-BAR_OMEGA * st.t * 180 / Math.PI) % 360 + 360) % 360, 3)}°`)],
    [row('Радиус влияния GM/σ², σ = 100 км/с', `${num(4.30091e-3 * MBH / 1e4, 3)} пк`), row('v_c на 1 пк (дыра)', `${num(Math.sqrt(4.30091e-3 * MBH / 1), 3)} км/с`), row('Звёзд в скоплении', '~10⁷')],
    null,
    [row('Камера', `${num(Math.pow(10, st.L) / RG, 3)} M`), row('Тень, радиус b<sub>c</sub>', `${num(Math.sqrt(27), 4)} M`), row('Внутренний край диска', '6 M (ISCO)'), row('Внешний край диска', '24 M')],
  ][layer];
  if (layer === 2) {
    const p = s2Pos(st.ts2, 1), r = p.length();
    $('infoTable').innerHTML = row('Дата', num(st.ts2, 6)) + row('Расстояние до Sgr A*', `${num(r, 4)} а. е.`) + row('Повернуто перицентром', `${num((st.ts2 - S2.tp) / S2.P * S2.dphi * 180 / Math.PI * 60, 3)}′ (без усиления)`);
  } else $('infoTable').innerHTML = rows.join('');
  if (layer !== infoLayer) { infoLayer = layer; $('infoTitle').textContent = INFO[layer][0]; $('infoText').textContent = INFO[layer][1]; }
}

// ---------- frame ----------
const dirOf = () => new THREE.Vector3(Math.cos(st.el) * Math.sin(st.az), Math.sin(st.el), Math.cos(st.el) * Math.cos(st.az));
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (w === W.w && h === W.h) return;
  W.w = w; W.h = h;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  const dpr = Math.min(devicePixelRatio, 2); overlay.width = w * dpr; overlay.height = h * dpr; octx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
function scaleBar(D) {
  const pxPerM = W.h / (2 * D * Math.tan(25 * Math.PI / 180));
  const units = [[KPC, 'кпк'], [PC, 'пк'], [AU, 'а. е.'], [RS, 'r<sub>s</sub>']];
  const [u, name] = D > 0.5 * KPC ? units[0] : D > 0.05 * PC ? units[1] : D > 1000 * RS ? units[2] : units[3];
  const target = W.w * 0.22 / pxPerM / u, p = 10 ** Math.floor(Math.log10(target));
  const nice = [1, 2, 5, 10].map(k => k * p).filter(v => v <= target).pop() || p;
  $('sbText').innerHTML = `${sci(nice)} ${name}`;
  $('sbBar').style.width = nice * u * pxPerM + 'px';
}
function drawOverlay(alpha, r0) {
  octx.clearRect(0, 0, W.w, W.h);
  if (alpha < 0.05) return;
  const tanY = Math.tan(25 * Math.PI / 180), px = b => Math.tan(Math.asin(Math.min(1, b * Math.sqrt(1 - 2 / r0) / r0))) / tanY * W.h / 2;
  const cx = W.w / 2, cy = W.h / 2;
  octx.globalAlpha = alpha;
  octx.setLineDash([4, 5]); octx.strokeStyle = 'rgba(255,255,255,.55)'; octx.lineWidth = 1;
  octx.beginPath(); octx.arc(cx, cy, px(Math.sqrt(27)), 0, 7); octx.stroke(); octx.setLineDash([]);
  octx.font = '11px "IBM Plex Mono", monospace'; octx.fillStyle = 'rgba(255,255,255,.7)';
  octx.fillText('b = 3√3 M (Шварцшильд)', cx + px(Math.sqrt(27)) * 0.72 + 6, cy - px(Math.sqrt(27)) * 0.72 - 4);
  if (st.kerr && st.kerrCurve) {
    octx.strokeStyle = '#ffb347'; octx.lineWidth = 1.6; octx.beginPath();
    st.kerrCurve.curve.forEach(([a, b], i) => {
      const rr = Math.hypot(a, b), k = rr ? px(rr) / rr : 0, X = cx + a * k, Y = cy - b * k;
      i ? octx.lineTo(X, Y) : octx.moveTo(X, Y);
    });
    octx.closePath(); octx.stroke();
    octx.fillStyle = '#ffb347'; octx.fillText(`Керр a = ${num(st.spin)}, θ = ${num(90 - st.el * 180 / Math.PI, 3)}°`, cx - px(Math.sqrt(27)) - 10, cy + px(Math.sqrt(27)) + 18);
  }
  octx.globalAlpha = 1;
}
let last = performance.now(), lastIncl = null;
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1); last = now;
  resize();
  if (st.anim) {
    const a = st.anim, f = Math.min((now - a.t0) / a.dur, 1), e = f * f * (3 - 2 * f);
    st.L = a.from.L + (a.to.L - a.from.L) * e;
    st.el = a.from.el + (a.to.el - a.from.el) * e;
    st.az = a.from.az + (a.to.az - a.from.az) * e;
    if (f >= 1) st.anim = null;
  }
  zoom.value = st.L;
  const D = 10 ** st.L;
  $('zoomOut').innerHTML = fmtDist(D);
  if (st.play) {
    st.t += dt * 4; if (st.t > 250) st.t = -250; timeIn.value = st.t;
    st.ts2 += dt * 1.6;
    st.tbh += dt * 25;
  }
  $('timeOut').textContent = `${st.t >= 0 ? '+' : '−'}${Math.abs(st.t).toFixed(0)} млн лет`;
  const incl = Math.round(st.el * 100);
  if (incl !== lastIncl) { lastIncl = incl; fillBH(); }

  const dir = dirOf(), alphas = LAYERS.map(l => l.alpha(st.L));
  renderer.clear();
  const pxScale = W.h * renderer.getPixelRatio() / (2 * Math.tan(25 * Math.PI / 180));
  LAYERS.forEach((layer, i) => {
    const a = alphas[i];
    if (a < 0.003) return;
    const d = D / layer.unit;
    camera.position.copy(dir).multiplyScalar(d);
    camera.up.set(0, 1, 0); camera.lookAt(0, 0, 0);
    camera.near = Math.max(d * 1e-3, 1e-9); camera.far = d + layer.extent * 3; camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    if (i === 3) {
      const u = bhMat.uniforms;
      u.uCam.value.copy(camera.position); u.uRot.value.setFromMatrix4(camera.matrixWorld);
      u.uTanY.value = Math.tan(25 * Math.PI / 180); u.uAspect.value = camera.aspect; u.uTime.value = st.tbh; u.uAlpha.value = a;
      renderer.render(scene3, ortho);
      drawOverlay(a * smooth(11.9, 11.6, st.L), d);
    } else {
      layer.scene.traverse(o => {
        if (o.material?.uniforms?.uAlpha) { const U = o.material.uniforms; U.uAlpha.value = a; U.uT.value = st.t; U.uMode.value = st.mode; U.uPx.value = pxScale; U.uMax.value = 2.4; }
        // A fixed-size glow fades out before the camera enters it.
        else if (o.material && o.isSprite) o.material.opacity = a * (o.userData.size ? smooth(o.userData.size * 0.7, o.userData.size * 3, d) : 1);
        else if (o.material && o.isLine) o.material.opacity = (o.userData.op ??= o.material.opacity) * a;
      });
      if (i === 0) {
        const s = sunAt(st.t), v = toScene(s.p);
        sun0.position.copy(v); sun0.scale.setScalar(Math.max(0.25, d * 0.018));
        place(lb.sun, v, a); place(lb.bar, toScene([BAR_R * 0.8 * Math.cos(barAngle(st.mode ? 0 : st.t)), BAR_R * 0.8 * Math.sin(barAngle(st.mode ? 0 : st.t)), 0]), a * smooth(1.5, 2.5, Math.log10(d) + 1.5));
      }
      if (i === 1) { place(lb.cnd, new THREE.Vector3(3.2, 0, -1.2), a); place(lb.nsc, new THREE.Vector3(-6, 2.5, 3), a); }
      if (i === 2) {
        buildS2(st.ts2, st.prec);
        const p = s2Pos(st.ts2, st.prec); s2Star.position.copy(p); s2Star.scale.setScalar(d * 0.03); s2Hole.scale.setScalar(d * 0.03);
        place(lb.s2, p, a);
        const n = Math.floor((st.ts2 - S2.tp) / S2.P + 0.5);
        place(lb.peri, s2Pos(S2.tp + n * S2.P, st.prec, S2.w * Math.PI / 180 + st.prec * S2.dphi * n), a);
      }
      renderer.render(layer.scene, camera);
    }
  });
  if (alphas[3] < 0.003) drawOverlay(0, 1);
  [lb.sun, lb.bar].forEach(e => alphas[0] < 0.003 && (e.style.display = 'none'));
  [lb.cnd, lb.nsc].forEach(e => alphas[1] < 0.003 && (e.style.display = 'none'));
  [lb.s2, lb.peri].forEach(e => alphas[2] < 0.003 && (e.style.display = 'none'));
  // Sgr A* label sits at the centre on every level except the ray-traced one.
  camera.position.copy(dir).multiplyScalar(10); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  place(lb.sgr, new THREE.Vector3(), 1 - alphas[3]);

  const top = alphas.indexOf(Math.max(...alphas));
  document.querySelectorAll('#ladder span').forEach((s, i) => s.classList.toggle('on', i === top));
  hud.innerHTML = `<b>${fmtDist(D)}</b> до Sgr A*<br>${fmtLight(D)}`;
  scaleBar(D);
  updateInfo(top);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Report height to the overview iframe.
const reportHeight = () => parent !== window && parent.postMessage({ type: 'harness-galaxy-height', height: Math.ceil(document.querySelector('.wrap').getBoundingClientRect().height) + 10 }, '*');
const heightObs = new ResizeObserver(reportHeight); heightObs.observe(document.body);
}
