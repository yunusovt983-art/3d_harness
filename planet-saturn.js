// Saturn page. Pure core first (ring profile, resonances, season, size
// distribution, checks), then the rendering shell (three.js shaders).
// Units: km, s, days; one scene unit = Saturn's equatorial radius.
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {CSS2DRenderer, CSS2DObject} from 'three/addons/renderers/CSS2DRenderer.js';

const $ = id => document.getElementById(id);
const D = await (await fetch('planet-data/saturn/saturn.json')).json();
const P = D.planet, RS = P.R_eq, rad = Math.PI / 180, DAY = 86400, TAU2 = 2 * Math.PI;
const J2000_MS = Date.UTC(2000, 0, 1, 12);

// ======================= pure core =======================

// Orbital and epicyclic frequencies of a ring particle with J2, J4 (rad/s).
const xR = r => (P.R_ref / r) ** 2;
const Omega = r => Math.sqrt(P.GM / r ** 3 * (1 + 1.5 * P.J2 * xR(r) - 15 / 8 * P.J4 * xR(r) ** 2));
const Kappa = r => Math.sqrt(P.GM / r ** 3 * (1 - 1.5 * P.J2 * xR(r) + 45 / 8 * P.J4 * xR(r) ** 2));
const bisect = (f, lo, hi) => {
  for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if ((f(lo) > 0) === (f(m) > 0)) lo = m; else hi = m; }
  return (lo + hi) / 2;
};
// Inner Lindblad resonance m:(m−1) with a moon of mean motion n: m(Ω − n) = κ.
const lindblad = (m, n) => bisect(r => Omega(r) - Kappa(r) / m - n, 60000, 200000);
const moon = name => D.moons.find(m => m.name === name);
const meanMotion = m => TAU2 / (m.P * DAY);
const R_MIMAS21 = lindblad(2, meanMotion(moon('Мимас')));
const R_JANUS76 = lindblad(7, meanMotion(moon('Янус')));
const R_SYNC = Math.cbrt(P.GM * (P.rotation_h * 3600 / TAU2) ** 2);
const R_ROCHE = 2.456 * RS * Math.cbrt(P.density / 900);
const F_STEP = 3 * Math.PI * (D.observed.F_ring - moon('Прометей').a) / D.observed.F_ring; // rad
const R_MIMAS_KEPLER = moon('Мимас').a * 0.5 ** (2 / 3);

// Ring optical depth τ(r): mean values per ring from data, fine structure stylized.
const TR0 = 66000, TR1 = 142000, TN = 8192;
const hash1 = i => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const vnoise = x => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash1(i) * (1 - u) + hash1(i + 1) * u; };
const fbm = x => { let s = 0, a = 0.5; for (let k = 0; k < 5; k++) { s += a * (2 * vnoise(x) - 1); x *= 2.03; a *= 0.5; } return s; };
const interp = (prof, r) => {
  for (let i = 1; i < prof.length; i++) if (r <= prof[i][0]) {
    const [r0, t0] = prof[i - 1], [r1, t1] = prof[i];
    return t0 + (t1 - t0) * (r - r0) / (r1 - r0);
  }
  return prof.at(-1)[1];
};
const C_PLATEAUS = [[84750, 220], [85600, 180], [86450, 260], [88650, 190], [89250, 240], [89800, 160], [90200, 130], [90600, 180]];
function ringAt(r, stylize = true) {
  let tau = 0, alb = 0, hue = [0, 0, 0], name = '';
  for (const g of D.rings) if (r >= g.r0 && r < g.r1) {
    let t = g.profile ? interp(g.profile, r) : g.tau;
    if (stylize) {
      if (g.structure === 'irregular') t *= Math.max(0.15, 1 + 0.5 * fbm(r / 160));
      else if (g.name === 'A') t *= 1 + 0.1 * fbm(r / 80);
      else if (g.structure === 'plateaus') {
        t *= 1 + 0.35 * fbm(r / 260);
        for (const [c, w] of C_PLATEAUS) if (Math.abs(r - c) < w / 2) t = 0.35;
      }
    }
    tau += t; alb = g.albedo; hue = g.hue; name = name || g.name;
  }
  for (const g of D.gaps) if (Math.abs(r - g.r) < g.w / 2) {
    tau = 0; name = g.name;
    if (g.name === 'щель Максвелла' && Math.abs(r - g.r) < 32) { tau = 1.0; name = 'колечко Максвелла'; }
  }
  return {tau, alb, hue, name};
}
const PROFILE = Array.from({length: TN}, (_, i) => ringAt(TR0 + (TR1 - TR0) * (i + 0.5) / TN));

// Saturn's heliocentric position from JPL mean elements; Sun direction and
// ring opening angle B in the frame of Saturn's orbit.
function heliocentric(T) {
  const o = P.orbit;
  const a = o.a + o.da * T, e = o.e + o.de * T, I = (o.I + o.dI * T) * rad, L = o.L + o.dL * T;
  const w = o.varpi + o.dvarpi * T, Om = (o.Omega + o.dOmega * T) * rad;
  const M = (((L - w) % 360) + 360) % 360 * rad;
  let E = M; for (let i = 0; i < 30; i++) E = M + e * Math.sin(E);
  const x = a * (Math.cos(E) - e), y = a * Math.sqrt(1 - e * e) * Math.sin(E), om = w * rad - Om;
  const co = Math.cos(om), so = Math.sin(om), cO = Math.cos(Om), sO = Math.sin(Om), cI = Math.cos(I), sI = Math.sin(I);
  return [(co * cO - so * sO * cI) * x + (-so * cO - co * sO * cI) * y,
          (co * sO + so * cO * cI) * x + (-so * sO + co * cO * cI) * y,
          so * sI * x + co * sI * y];
}
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm3 = a => { const l = Math.hypot(...a); return a.map(x => x / l); };
const POLE = (() => {                                   // spin axis, ecliptic J2000 (NAIF, as nbody.rs)
  const ra = P.pole_ra * rad, de = P.pole_dec * rad, eps = 23.4392911 * rad;
  const x = Math.cos(de) * Math.cos(ra), y = Math.cos(de) * Math.sin(ra), z = Math.sin(de);
  return [x, y * Math.cos(eps) + z * Math.sin(eps), -y * Math.sin(eps) + z * Math.cos(eps)];
})();
const ORBIT_N = (() => { const I = P.orbit.I * rad, O = P.orbit.Omega * rad; return [Math.sin(I) * Math.sin(O), -Math.sin(I) * Math.cos(O), Math.cos(I)]; })();
// World basis: Y = orbit normal, X along the node of the equator on the orbit.
const WX = norm3(cross3(ORBIT_N, POLE)), WY = ORBIT_N, WZ = cross3(WX, WY);
const toWorld = v => [dot3(v, WX), dot3(v, WY), dot3(v, WZ)];
const sunDir = tDays => toWorld(norm3(heliocentric(tDays / 36525).map(x => -x)));
const openingB = tDays => Math.asin(dot3(norm3(heliocentric(tDays / 36525).map(x => -x)), POLE)) / rad;
const OBLIQUITY = Math.acos(dot3(POLE, ORBIT_N)) / rad;
const dateOf = t => new Date(J2000_MS + t * DAY * 1000);
const daysOf = ms => (ms - J2000_MS) / (DAY * 1000);
function equinoxes(y0, y1) {
  const out = []; let t = daysOf(Date.UTC(y0, 0, 1)), b = openingB(t);
  for (const end = daysOf(Date.UTC(y1, 0, 1)); t < end; t += 10) {
    const b2 = openingB(t + 10);
    if ((b > 0) !== (b2 > 0)) out.push(bisect(openingB, t, t + 10));
    b = b2;
  }
  return out;
}

// Power-law size distribution n(a) ∝ a^−q, inverse CDF.
const sampleSize = (u, a0, a1, q) => { const k = 1 - q; return (a0 ** k + u * (a1 ** k - a0 ** k)) ** (1 / k); };
const mulberry = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// Close-up patch: sizes from a_draw to a_max; area chosen so that Σπa²/A equals
// the share of τ carried by particles larger than a_draw (q = 3: τ per decade is constant).
const PT = D.particles, A_DRAW = 0.15, PATCH_R = 128000;
const PATCH = (() => {
  const rnd = mulberry(11), W = 80, area = (2 * W) ** 2;
  const share = Math.log(PT.a_max / A_DRAW) / Math.log(PT.a_max / PT.a_min);
  const target = PT.tau * share * area;
  const list = []; let cover = 0;
  while (cover < target) {
    const a = sampleSize(rnd(), A_DRAW, PT.a_max, PT.q);
    cover += Math.PI * a * a;
    list.push({a, x0: (2 * rnd() - 1) * W, y0: (2 * rnd() - 1) * W, h: PT.thickness_m * 0.5 * (0.3 + rnd()) * (2 * rnd() - 1),
               phi: rnd() * TAU2, e: 0.4 * rnd(), psi: rnd() * TAU2, tint: rnd()});
  }
  return {W, list, share, tauDrawn: cover / area};
})();

// ======================= checks (computed vs observed) =======================
const fmtKm = x => Math.round(x).toLocaleString('ru-RU') + ' км';
const EQX = equinoxes(2000, 2030);
const CHECKS = [
  ['Резонанс 2:1 Мимаса (J₂, J₄) ↔ внешний край B', fmtKm(R_MIMAS21), fmtKm(D.observed.B_outer_edge), Math.abs(R_MIMAS21 / D.observed.B_outer_edge - 1), 0.002],
  ['Тот же резонанс по Кеплеру, без J₂ (отрицательный пример)', fmtKm(R_MIMAS_KEPLER), fmtKm(D.observed.B_outer_edge), Math.abs(R_MIMAS_KEPLER / D.observed.B_outer_edge - 1), 0.002, null, true],
  ['Резонанс 7:6 Януса ↔ внешний край A', fmtKm(R_JANUS76), fmtKm(D.observed.A_outer_edge), Math.abs(R_JANUS76 / D.observed.A_outer_edge - 1), 0.002],
  ['Период Мимаса из a и GM, J₂ ↔ JPL', (TAU2 / Omega(moon('Мимас').a) / DAY).toFixed(5) + ' сут', moon('Мимас').P.toFixed(5) + ' сут', Math.abs(TAU2 / Omega(moon('Мимас').a) / DAY / moon('Мимас').P - 1), 0.001],
  ['Шаг каналов F: 3π·Δa/a ↔ Cassini', (F_STEP / rad).toFixed(2) + '°', D.observed.F_channel_deg + '°', Math.abs(F_STEP / rad / D.observed.F_channel_deg - 1), 0.02],
  ['Равноденствие на кольцах (элементы JPL)', EQX.map(t => dateOf(t).toISOString().slice(0, 10)).join(', '), D.observed.equinox.join(', '),
   Math.max(...EQX.map((t, i) => Math.abs(t - daysOf(Date.parse(D.observed.equinox[i]))))) / 365.25, 0.02,
   Math.max(...EQX.map((t, i) => Math.abs(t - daysOf(Date.parse(D.observed.equinox[i]))))).toFixed(1) + ' сут'],
  ['Наклон оси: угол между полюсом NAIF и нормалью орбиты', OBLIQUITY.toFixed(2) + '°', P.obliquity + '°', Math.abs(OBLIQUITY / P.obliquity - 1), 0.005],
  ['Сплюснутость (R_экв − R_пол)/R_экв', ((P.R_eq - P.R_pol) / P.R_eq).toFixed(4), P.flattening.toFixed(4), Math.abs((P.R_eq - P.R_pol) / P.R_eq / P.flattening - 1), 0.01],
  ['Синхронная орбита ↔ середина зоны спиц B (~100–117 тыс. км)', fmtKm(R_SYNC), '≈ 112 000 км', Math.abs(R_SYNC / 112000 - 1), 0.03],
  ['Предел Роша для льда ρ = 900 кг/м³ ↔ край A', fmtKm(R_ROCHE), fmtKm(D.observed.A_outer_edge), Math.abs(R_ROCHE / D.observed.A_outer_edge - 1), 0.03],
  ['τ частиц крупным планом: Σπa²/A ↔ доля τ = 0,5 для a > 15 см', PATCH.tauDrawn.toFixed(3), (PT.tau * PATCH.share).toFixed(3), Math.abs(PATCH.tauDrawn / (PT.tau * PATCH.share) - 1), 0.01],
];

// ======================= rendering shell =======================
const stage = $('stage');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({antialias: true});
} catch (e) {
  $('err').style.display = 'flex'; $('err').textContent = 'WebGL недоступен в этом браузере.'; throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
stage.prepend(renderer.domElement);
const labelRenderer = new CSS2DRenderer({element: $('labels')});
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, 1, 0.001, 3000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.minDistance = 0.002;
const loader = new THREE.TextureLoader();

// τ(r) and albedo·hue as a half-float texture shared by every shader.
const tauTex = (() => {
  const data = new Uint16Array(TN * 4);
  PROFILE.forEach((s, i) => {
    data[4 * i] = THREE.DataUtils.toHalfFloat(s.tau);
    for (let k = 0; k < 3; k++) data[4 * i + 1 + k] = THREE.DataUtils.toHalfFloat(s.alb * s.hue[k]);
  });
  // Mip levels average transmittance, not τ: τ_eff = −ln⟨e^−τ⟩ (unresolved structure seen face-on).
  const mips = [{data, width: TN, height: 1}];
  let lv = PROFILE.map(s => [Math.exp(-s.tau), s.alb * s.hue[0], s.alb * s.hue[1], s.alb * s.hue[2]]);
  while (lv.length > 1) {
    lv = Array.from({length: lv.length / 2}, (_, i) => lv[2 * i].map((v, k) => (v + lv[2 * i + 1][k]) / 2));
    const d = new Uint16Array(lv.length * 4);
    lv.forEach((v, i) => { d[4 * i] = THREE.DataUtils.toHalfFloat(Math.min(-Math.log(Math.max(v[0], 1e-4)), 9)); for (let k = 1; k < 4; k++) d[4 * i + k] = THREE.DataUtils.toHalfFloat(v[k]); });
    mips.push({data: d, width: lv.length, height: 1});
  }
  const t = new THREE.DataTexture(data, TN, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mipmaps = mips; t.generateMipmaps = false;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
})();

const COMMON = /* glsl */`
uniform vec3 uSun, uPole, uCenter, uCam; uniform float uR, uFlat, uExposure; uniform sampler2D uTau;
vec4 ringSample(float r){ float u = (r - ${TR0.toFixed(1)}) / ${(TR1 - TR0).toFixed(1)}; if (u <= 0.0 || u >= 1.0) return vec4(0.0); return texture2D(uTau, vec2(u, 0.5)); }
// Shadow of the oblate planet: stretch the pole axis so the planet becomes a sphere.
float planetShadow(vec3 P, vec3 L){
  vec3 n = uPole, d = P - uCenter; float k = 1.0 / (1.0 - uFlat) - 1.0;
  vec3 x = (d + n * dot(d, n) * k) / uR, l = L + n * dot(L, n) * k;
  float b = dot(x, l); if (b >= 0.0) return 1.0;
  float m = sqrt(max(dot(x, x) - b * b / dot(l, l), 0.0));
  return smoothstep(0.992, 1.008, m);
}
float hg(float c, float g){ return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }`;
const shared = () => ({
  uSun: {value: new THREE.Vector3(1, 0, 0)}, uPole: {value: new THREE.Vector3(0, 1, 0)}, uCenter: {value: new THREE.Vector3()},
  uCam: {value: new THREE.Vector3()}, uR: {value: 1}, uFlat: {value: P.flattening}, uExposure: {value: 1.6}, uTau: {value: tauTex},
});

// ---- Planet: texture, Minnaert law, shadow of the rings e^(−τ/μ☉), hexagon (stylized).
const planetVert = /* glsl */`
varying vec2 vUv; varying vec3 vN, vP, vLoc;
void main(){
  vUv = uv; vLoc = position;
  vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz;
  vN = normalize(transpose(inverse(mat3(modelMatrix))) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const planetFrag = /* glsl */`
${COMMON}
uniform sampler2D uMap; uniform float uHexLat, uHex;
varying vec2 vUv; varying vec3 vN, vP, vLoc;
void main(){
  vec3 N = normalize(vN), L = uSun, V = normalize(uCam - vP);
  vec3 alb = texture2D(uMap, vUv).rgb;
  vec3 q = normalize(vLoc);
  float lat = degrees(asin(clamp(q.y, -1.0, 1.0)));
  if (uHex > 0.5 && lat > 64.0) {                     // north polar hexagon: stylized
    float rho = 90.0 - lat, phi = atan(q.z, q.x);
    float sec = mod(phi, 1.0471976) - 0.5235988;
    float hexR = (90.0 - uHexLat) * 0.8660254 / cos(sec);
    float inside = 1.0 - smoothstep(hexR - 0.5, hexR + 0.5, rho);
    float edge = exp(-pow((rho - hexR) / 0.8, 2.0));
    alb = mix(alb, alb * vec3(0.72, 0.84, 1.05), 0.7 * inside);
    alb *= 1.0 - 0.3 * edge;
    alb += vec3(0.06, 0.05, 0.035) * exp(-pow((rho - hexR - 1.6) / 0.7, 2.0));
    alb *= 1.0 - 0.45 * exp(-rho * rho / 5.0);         // polar vortex
  }
  float mu0 = dot(N, L), mu = max(dot(N, V), 0.04);
  float light = 0.0;
  if (mu0 > 0.0) {
    light = pow(mu0, 0.85) * pow(mu, -0.15);          // Minnaert, k = 0.85
    float d = dot(L, uPole);
    if (abs(d) > 1e-4) {
      float t = dot(uCenter - vP, uPole) / d;
      if (t > 0.0) light *= exp(-ringSample(length(vP + L * t - uCenter) / uR * ${RS.toFixed(1)}).x / abs(d));
    }
  }
  vec3 col = alb * light * uExposure;
  col += vec3(0.45, 0.38, 0.28) * pow(1.0 - mu, 5.0) * max(mu0 + 0.15, 0.0) * 0.25;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ---- Rings: Bouguer opacity, single scattering (reflection / transmission),
// planet shadow, m = 2 edge locked to Mimas, F-ring channels behind Prometheus, spokes.
const ringVert = /* glsl */`
varying vec3 vP, vL;
void main(){
  vL = position;
  vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const ringFrag = /* glsl */`
${COMMON}
uniform float uMimas, uProm, uRot, uTime, uSpokes, uEdgeA, uFStep, uHole, uGain;
varying vec3 vP, vL;
float spokes(float r, float th){
  float band = smoothstep(98000.0, 103000.0, r) * (1.0 - smoothstep(112000.0, 117000.0, r));
  if (band <= 0.0) return 0.0;
  float ph = th - uRot, s = 0.0;
  for (int i = 0; i < 7; i++){
    float fi = float(i);
    float c = fi * 1.83 + 0.6 * sin(uTime * 3e-5 * (fi + 1.0));
    float dd = mod(ph - c + 3.14159265, 6.2831853) - 3.14159265;
    float wid = 0.035 + 0.025 * sin(fi * 3.1 + uTime * 1e-5);
    s += exp(-dd * dd / (wid * wid)) * max(0.0, sin(uTime * 4e-5 + fi * 2.3));
  }
  return clamp(s, 0.0, 1.0) * band;
}
void main(){
  float r0 = length(vL.xz) * ${RS.toFixed(1)}, th = atan(-vL.z, vL.x);
  float r = r0 + uEdgeA * cos(2.0 * (th - uMimas)) * exp(-pow((r0 - 117570.0) / 700.0, 2.0));
  vec4 s = ringSample(r);
  float tau = s.x;
  if (abs(r0 - 140220.0) < 400.0) {                   // channels: spacing Δλ = 3πΔa/a, sheared
    float d = mod(uProm - th, 6.2831853);
    float step = uFStep * (1.0 + (r0 - 140220.0) / 840.0);
    float ph = fract(d / step) - 0.5;
    tau *= 1.0 - 0.85 * exp(-d / 2.5) * exp(-pow(ph * step * 140220.0 / 1200.0, 2.0));
  }
  if (tau <= 1e-5) discard;
  vec3 L = uSun, V = normalize(uCam - vP), n = uPole;
  float ms = dot(L, n), mv = dot(V, n);
  float mus = max(abs(ms), 0.004), muv = max(abs(mv), 0.02);
  float alpha = 1.0 - exp(-tau / muv);
  float c = dot(-L, V);
  bool dusty = r0 < 74510.0 || r0 > 139000.0;
  float phase = dusty ? 0.3 * hg(c, -0.35) + 0.7 * hg(c, 0.7) : 0.88 * hg(c, -0.35) + 0.12 * hg(c, 0.6);
  float I;
  if (ms * mv > 0.0) I = mus / (mus + muv) * (1.0 - exp(-tau * (1.0 / mus + 1.0 / muv)));
  else I = abs(mus - muv) < 1e-3 ? tau / mus * exp(-tau / mus)
         : mus / (mus - muv) * (exp(-tau / mus) - exp(-tau / muv));
  vec3 albhue = s.yzw;
  vec3 col = albhue * phase * 0.25 * I * uGain * uExposure;
  float sp = spokes(r0, th) * uSpokes, fwd = smoothstep(0.2, 0.9, c);
  col *= 1.0 - 0.5 * sp * (1.0 - fwd);
  col += vec3(0.5, 0.46, 0.42) * sp * fwd * 0.25 * uExposure;
  col *= planetShadow(vP, L);
  col += albhue * 0.004 * alpha;
  if (uHole > 0.0) { float h = smoothstep(uHole, uHole * 1.5, length(vP.xz)); alpha *= h; col *= h; }
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const makePlanetMat = map => new THREE.ShaderMaterial({
  uniforms: {...shared(), uMap: {value: map}, uHexLat: {value: P.hexagon_lat}, uHex: {value: 1}},
  vertexShader: planetVert, fragmentShader: planetFrag,
});
const makeRingMat = () => new THREE.ShaderMaterial({
  uniforms: {...shared(), uMimas: {value: 0}, uProm: {value: 0}, uRot: {value: 0}, uTime: {value: 0}, uSpokes: {value: 1},
    uEdgeA: {value: D.edge_m2.amplitude}, uFStep: {value: F_STEP}, uHole: {value: 0}, uGain: {value: 2.0}},
  vertexShader: ringVert, fragmentShader: ringFrag, transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide,
});
const ringGeometry = () => {
  const g = new THREE.RingGeometry(66900 / RS, 140700 / RS, 1024, 24);
  g.rotateX(-Math.PI / 2);
  return g;
};

const saturnMap = loader.load('planet-data/saturn/saturn.jpg');
saturnMap.colorSpace = THREE.SRGBColorSpace; saturnMap.anisotropy = 8;

// Stars: seeded sky that follows the camera.
const stars = (() => {
  const rnd = mulberry(7), n = 4000, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const z = 2 * rnd() - 1, a = rnd() * TAU2, r = Math.sqrt(1 - z * z), R = 1500;
    pos.set([R * r * Math.cos(a), R * z, R * r * Math.sin(a)], 3 * i);
    const b = 0.3 + 0.7 * rnd() ** 3, w = rnd();
    col.set([b * (0.85 + 0.15 * w), b * 0.9, b * (1.05 - 0.2 * w)], 3 * i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({size: 1.5, sizeAttenuation: false, vertexColors: true, depthWrite: false, toneMapped: false}));
})();
scene.add(stars);

// Saturn frame: Y = spin axis, ring plane XZ, angle θ counter-clockwise seen from north.
const sat = new THREE.Group();
sat.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...toWorld(POLE)));
scene.add(sat);
const POLE_W = new THREE.Vector3(...toWorld(POLE));
const spin = new THREE.Group(); sat.add(spin);
const planetMat = makePlanetMat(saturnMap);
const planet = new THREE.Mesh(new THREE.SphereGeometry(1, 160, 120), planetMat);
planet.scale.set(1, 1 - P.flattening, 1);
spin.add(planet);
const ringMat = makeRingMat();
const ring = new THREE.Mesh(ringGeometry(), ringMat);
ring.renderOrder = 2;
sat.add(ring);
for (const m of [planetMat, ringMat]) m.uniforms.uPole.value = POLE_W;

// GPU tracers: each point is a parcel of ring on a circular orbit with Ω(r) from J2, J4.
const tracers = (() => {
  const rnd = mulberry(3), n = 160000, aR = new Float32Array(n), aTh = new Float32Array(n), pos = new Float32Array(n * 3);
  for (let i = 0; i < n;) {
    const r = Math.sqrt(TR0 ** 2 + rnd() * (TR1 ** 2 - TR0 ** 2));
    const s = PROFILE[Math.min(TN - 1, Math.floor((r - TR0) / (TR1 - TR0) * TN))];
    if (rnd() > 1 - Math.exp(-s.tau * 1.5)) continue;
    aR[i] = r; aTh[i] = rnd() * TAU2; pos[3 * i + 1] = (rnd() - 0.5) * 2e-5; i++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aR', new THREE.BufferAttribute(aR, 1));
  g.setAttribute('aTh', new THREE.BufferAttribute(aTh, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3);
  const mat = new THREE.ShaderMaterial({
    uniforms: {...shared(), uT: {value: 0}, uFade: {value: 1}},
    vertexShader: /* glsl */`
      ${COMMON}
      attribute float aR, aTh; uniform float uT, uFade; varying vec3 vC;
      float Om(float r){ float x = ${P.R_ref.toFixed(1)} / r; x *= x;
        return sqrt(${P.GM.toFixed(2)} / (r * r * r) * (1.0 + ${(1.5 * P.J2).toExponential(8)} * x - ${(15 / 8 * P.J4).toExponential(8)} * x * x)); }
      void main(){
        float th = aTh + mod(Om(aR) * uT, 6.2831853);
        vec3 p = vec3(cos(th), 0.0, -sin(th)) * aR / ${RS.toFixed(1)} + vec3(0.0, position.y, 0.0);
        vec4 w = modelMatrix * vec4(p, 1.0);
        vec4 s = ringSample(aR);
        float lit = pow(abs(dot(uSun, uPole)), 0.35) * planetShadow(w.xyz, uSun);
        vC = s.yzw * (0.25 + 1.2 * lit) * uFade;
        vec4 mv = viewMatrix * w;
        gl_PointSize = clamp(2.0 / -mv.z, 1.0, 2.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vC;
      void main(){ vec2 d = gl_PointCoord - 0.5; if (dot(d, d) > 0.25) discard; gl_FragColor = vec4(vC * 0.18, 1.0); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  mat.uniforms.uPole.value = POLE_W;
  const pts = new THREE.Points(g, mat); pts.renderOrder = 3; pts.frustumCulled = false;
  return pts;
})();
sat.add(tracers);

// ---- Moons.
const moonVert = planetVert;
const moonFrag = /* glsl */`
${COMMON}
uniform vec3 uColor, uLead; uniform float uDark, uRough;
varying vec2 vUv; varying vec3 vN, vP, vLoc;
void main(){
  vec3 N = normalize(vN), L = uSun;
  vec3 a = uColor * (1.0 - uRough + uRough * sin(vLoc.x * 23.0) * sin(vLoc.y * 19.0 + vLoc.z * 7.0));
  if (uDark > 0.0) a = mix(a, vec3(0.05, 0.04, 0.03), smoothstep(-0.15, 0.35, dot(N, uLead)));  // Iapetus: dark leading side
  float mu0 = max(dot(N, L), 0.0);
  vec3 col = a * mu0 * planetShadow(vP, L) * uExposure + a * 0.006;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const hazeFrag = /* glsl */`
uniform vec3 uSun, uCam; varying vec3 vN, vP;
float hg(float c, float g){ return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }
void main(){
  vec3 N = normalize(vN), V = normalize(uCam - vP);
  float mu = max(dot(N, V), 0.0), mu0 = dot(N, uSun);
  float lit = smoothstep(-0.35, 0.25, mu0);
  float path = min(1.0 / max(mu, 0.04), 12.0);
  float c = dot(-uSun, V);
  vec3 orange = vec3(0.95, 0.58, 0.22), blue = vec3(0.35, 0.55, 1.0);
  vec3 col = orange * 0.05 * path * lit * (0.6 + 0.4 * hg(c, 0.6)) + blue * pow(1.0 - mu, 8.0) * smoothstep(0.0, 0.25, mu) * lit * 1.6;
  gl_FragColor = vec4(col * smoothstep(0.0, 0.2, mu), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const moonsState = [];
const labelsAll = [];
const mkLabel = (text, cls = 'lbl') => { const el = document.createElement('div'); el.className = cls; el.textContent = text; const o = new CSS2DObject(el); labelsAll.push(o); return o; };
D.moons.forEach((m, i) => {
  const orbit = new THREE.Group();
  if (m.incl) orbit.rotation.x = m.incl * rad;
  sat.add(orbit);
  const g = new THREE.Group(); orbit.add(g);
  const mat = new THREE.ShaderMaterial({
    uniforms: {...shared(), uColor: {value: new THREE.Color(m.color)}, uLead: {value: new THREE.Vector3()}, uDark: {value: m.name === 'Япет' ? 1 : 0}, uRough: {value: m.name === 'Титан' ? 0 : 0.05}},
    vertexShader: moonVert, fragmentShader: moonFrag,
  });
  mat.uniforms.uPole.value = POLE_W;
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat);
  if (m.kind !== 'moon') body.scale.set(1.25, 0.8, 0.9);  // small moons are irregular
  g.add(body);
  const dot = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)),
    new THREE.PointsMaterial({size: m.kind === 'moon' ? 0 : 3, sizeAttenuation: false, color: 0xd8d2c8, toneMapped: false}));
  g.add(dot);
  const label = mkLabel(m.name, m.kind === 'moon' ? 'lbl' : 'lbl small');
  g.add(label);
  // Orbit line.
  const pts = []; for (let k = 0; k <= 256; k++) { const t = k / 256 * TAU2; pts.push(new THREE.Vector3(Math.cos(t), 0, -Math.sin(t)).multiplyScalar(m.a / RS)); }
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({color: m.kind === 'moon' ? 0x8f8aa8 : 0x6f7f9f, transparent: true, opacity: m.kind === 'moon' ? 0.35 : 0.5, toneMapped: false}));
  orbit.add(line);
  const st = {m, i, g, body, mat, orbit, line, haze: null, plume: null, lambda0: 2.4 * i + 0.3};
  if (m.name === 'Титан') {
    const hm = new THREE.ShaderMaterial({uniforms: {uSun: {value: new THREE.Vector3()}, uCam: {value: new THREE.Vector3()}},
      vertexShader: planetVert, fragmentShader: hazeFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending});
    st.haze = new THREE.Mesh(new THREE.SphereGeometry(1.2, 64, 48), hm);
    g.add(st.haze);
  }
  if (m.name === 'Энцелад') st.plume = makePlume(m), g.add(st.plume);
  moonsState.push(st);
});

// Enceladus plumes (stylized): ballistic jets from four tiger stripes, units of the moon radius.
function makePlume(m) {
  const rnd = mulberry(5), n = 6000, src = new Float32Array(n * 3), vel = new Float32Array(n * 3), t0 = new Float32Array(n);
  const R = m.R, g = m.GM / (R * R);                   // km/s²
  for (let i = 0; i < n; i++) {
    const s = Math.floor(rnd() * 4), u = 2 * rnd() - 1;
    const x = (s - 1.5) * 35 / R, z = u * 65 / R, y = -Math.sqrt(Math.max(0, 1 - x * x - z * z));
    src.set([x, y, z], 3 * i);
    const sp = (0.08 + 0.55 * rnd() ** 1.5) / R;      // km/s → radii/s
    const dir = new THREE.Vector3(x + (rnd() - 0.5) * 0.5, y, z + (rnd() - 0.5) * 0.5).normalize();
    vel.set([dir.x * sp, dir.y * sp, dir.z * sp], 3 * i);
    t0[i] = rnd();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(src, 3));
  geo.setAttribute('aV', new THREE.BufferAttribute(vel, 3));
  geo.setAttribute('aT0', new THREE.BufferAttribute(t0, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {uT: {value: 0}, uG: {value: g / R}, uLife: {value: 4000}},
    vertexShader: /* glsl */`
      attribute vec3 aV; attribute float aT0; uniform float uT, uG, uLife; varying float vA;
      void main(){
        float t = fract(uT / uLife + aT0) * uLife;
        vec3 p = position + aV * t;
        float r = length(p); p -= normalize(p) * 0.5 * uG * t * t;
        vA = (1.0 - t / uLife) * smoothstep(0.98, 1.05, length(p));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = 2.0;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`varying float vA; void main(){ gl_FragColor = vec4(vec3(0.75, 0.85, 1.0) * vA * 0.5, 1.0); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  const p = new THREE.Points(geo, mat); p.frustumCulled = false;
  return p;
}

// Resonance overlay: computed ILR circles, Mimas-locked m = 2 edge (amplitude ×15).
const overlay = new THREE.Group(); overlay.visible = false; sat.add(overlay);
const circle = (r, color, dashed = false) => {
  const pts = []; for (let k = 0; k <= 512; k++) { const t = k / 512 * TAU2; pts.push(new THREE.Vector3(Math.cos(t), 0, -Math.sin(t)).multiplyScalar(r / RS)); }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const l = new THREE.Line(geo, dashed ? new THREE.LineDashedMaterial({color, dashSize: 0.03, gapSize: 0.02, toneMapped: false})
    : new THREE.LineBasicMaterial({color, toneMapped: false}));
  if (dashed) l.computeLineDistances();
  return l;
};
overlay.add(circle(R_MIMAS21, 0xffd27a, true), circle(R_JANUS76, 0x9fd3ff, true), circle(R_SYNC, 0xc59cff, true));
const edgeLine = (() => {
  const pts = Array.from({length: 513}, () => new THREE.Vector3());
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({color: 0xff9a4a, toneMapped: false}));
  overlay.add(l); return l;
})();
const resLabels = [
  [R_MIMAS21, `2:1 Мимас — ${fmtKm(R_MIMAS21)} (расчёт)`, -0.25],
  [R_JANUS76, `7:6 Янус — ${fmtKm(R_JANUS76)}`, -0.45],
  [R_SYNC, `синхронная орбита — ${fmtKm(R_SYNC)}`, -0.05],
].map(([r, t, a]) => { const o = mkLabel(t, 'lbl res'); o.position.set(Math.cos(a) * r / RS, 0, -Math.sin(a) * r / RS); overlay.add(o); return o; });

// Ring name labels.
const ringNames = [['D', 70500], ['C', 83000], ['B', 105000], ['Кассини', 119800], ['A', 129000], ['Энке', 133589], ['F', 140220]];
const ringLabelGroup = new THREE.Group(); sat.add(ringLabelGroup);
for (const [n, r] of ringNames) { const o = mkLabel(n, 'lbl small'); o.position.set(Math.cos(-2.2) * r / RS, 0, -Math.sin(-2.2) * r / RS); ringLabelGroup.add(o); }

// ======================= close-up: shearing sheet of ice particles =======================
const close = (() => {
  const sc = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(50, 1, 0.05, 3e5);
  cam.position.set(30, 22, 42);
  const ctl = new OrbitControls(cam, renderer.domElement);
  ctl.enableDamping = true; ctl.target.set(0, 0, 0); ctl.maxDistance = 400; ctl.enabled = false;
  const list = PATCH.list;
  const n = list.length;
  const base = new THREE.IcosahedronGeometry(1, 2);
  const geo = new THREE.InstancedBufferGeometry().copy(base);
  geo.instanceCount = n;
  const i0 = new Float32Array(n * 4), i1 = new Float32Array(n * 4);
  list.forEach((p, k) => { i0.set([p.x0, p.y0, p.h, p.phi], 4 * k); i1.set([p.e, p.psi, p.a, p.tint], 4 * k); });
  geo.setAttribute('aI0', new THREE.InstancedBufferAttribute(i0, 4));
  geo.setAttribute('aI1', new THREE.InstancedBufferAttribute(i1, 4));
  const om = Omega(PATCH_R);
  const DIST = 40000, S = DIST / (PATCH_R / RS);        // backdrop: Saturn scaled so angles match from the patch
  const mat = new THREE.ShaderMaterial({
    uniforms: {...shared(), uT: {value: 0}, uOm: {value: om}, uW: {value: PATCH.W}},
    vertexShader: /* glsl */`
      attribute vec4 aI0, aI1; uniform float uT, uOm, uW; varying vec3 vN, vP; varying float vTint;
      void main(){
        float ph = uOm * uT + aI1.y;
        float x = aI0.x + aI1.x * cos(ph);
        float y = aI0.y - 1.5 * uOm * aI0.x * uT - 2.0 * aI1.x * sin(ph);
        y = mod(y + uW, 2.0 * uW) - uW;
        float z = aI0.z * sin(uOm * uT + aI0.w);
        float fade = 1.0 - smoothstep(0.88 * uW, uW, abs(y));
        float lump = 1.0 + 0.16 * sin(position.x * 3.1 + aI1.w * 40.0) * sin(position.y * 2.7 + aI1.w * 17.0) + 0.08 * sin(position.z * 5.0 + aI1.w * 9.0);
        vec3 p = position * lump * aI1.z * fade + vec3(x, z, -y);
        vN = normalize(position + 0.25 * vec3(sin(position.y * 6.0 + aI1.w * 5.0), sin(position.z * 6.0), sin(position.x * 6.0)));
        vec4 w = modelMatrix * vec4(p, 1.0); vP = w.xyz; vTint = aI1.w;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      ${COMMON}
      varying vec3 vN, vP; varying float vTint;
      void main(){
        vec3 N = normalize(vN), L = uSun, V = normalize(uCam - vP);
        vec3 a = mix(vec3(0.82, 0.80, 0.76), vec3(0.95, 0.93, 0.90), vTint) * ${PT.albedo.toFixed(2)};
        float mu0 = max(dot(N, L), 0.0);
        float spec = pow(max(dot(reflect(-L, N), V), 0.0), 24.0) * 0.15;
        float sh = planetShadow(vP, L);
        float layer = exp(-${PT.tau.toFixed(2)} * 0.5 / max(abs(L.y), 0.05) * (0.5 - 0.5 * sign(L.y) * clamp(vP.y / 6.0, -1.0, 1.0)));
        vec3 col = (a * mu0 + spec) * sh * layer * uExposure + a * vec3(0.05, 0.04, 0.03) * max(-N.x, 0.0) + a * 0.006;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; sc.add(mesh);
  const back = new THREE.Group(); back.position.set(-DIST, 0, 0); back.scale.setScalar(S); sc.add(back);
  const pMat = makePlanetMat(saturnMap), rMat = makeRingMat();
  const bspin = new THREE.Group(); back.add(bspin);
  const bp = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), pMat); bp.scale.set(1, 1 - P.flattening, 1); bspin.add(bp);
  const br = new THREE.Mesh(ringGeometry(), rMat); br.renderOrder = 2; back.add(br);
  for (const m of [pMat, rMat, mat]) { m.uniforms.uCenter.value.set(-DIST, 0, 0); m.uniforms.uR.value = S; }
  rMat.uniforms.uHole.value = PATCH.W * 0.9;
  const sk = stars.clone(); sc.add(sk);
  return {sc, cam, ctl, mat, pMat, rMat, back, bspin, sk, om, n, t: 0};
})();

// ======================= state, UI =======================
const view = {t: daysOf(Date.now()), playing: true, speed: 0.25, tour: 'overview', follow: null, close: false, big: true, fly: null};
const sunW = new THREE.Vector3();
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
const satLocal = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(sat.quaternion);
const moonAngle = st => st.lambda0 + TAU2 * (view.t / st.m.P);

function setBig(on) {
  view.big = on;
  for (const st of moonsState) st.g.scale.setScalar(st.m.R / RS * (on && st.m.kind === 'moon' ? 8 : 1));  // small moons always true size
  $('tBig').setAttribute('aria-pressed', String(on));
}
setBig(true);

const INFO = {
  overview: ['Сатурн', `Сплюснутость ${P.flattening} видна глазом: полярный радиус ${P.R_pol.toLocaleString('ru-RU')} км против ${P.R_eq.toLocaleString('ru-RU')} км. Ось наклонена на ${OBLIQUITY.toFixed(2)}° к орбите (рассчитано по полюсу NAIF), поэтому за 29,5 года Солнце проходит над кольцами от +26,7° до −26,7°. Шестиугольник на 78° с. ш. — стилизация по снимкам Cassini.`],
  cassini: ['Мимас открывает деление Кассини', `Частица на ${fmtKm(R_MIMAS21)} делает два оборота за один оборот Мимаса (резонанс Линдблада 2:1, рассчитан с J₂ и J₄). Край кольца B наблюдается на ${fmtKm(D.observed.B_outer_edge)}. Край вытянут в двухлепестковую фигуру (m = 2, амплитуда ${D.edge_m2.amplitude} км), которая вращается вместе с Мимасом. Оранжевая линия — та же фигура с амплитудой ×15.`],
  fring: ['Кольцо F и пастухи', `Прометей (${fmtKm(moon('Прометей').a)}) и Пандора (${fmtKm(moon('Пандора').a)}) держат узкое кольцо F (${fmtKm(D.observed.F_ring)}). Прометей при каждом сближении вырывает канал; соседние каналы разносит кеплеровский сдвиг на Δλ = 3π·Δa/a = ${(F_STEP / rad).toFixed(2)}° (Cassini: ${D.observed.F_channel_deg}°). Каналы наклоняются по тому же сдвигу. Глубина и длина каналов — стилизация.`],
  encke: ['Щели Энке и Килера', 'Щель Энке (325 км) расчищает спутник Пан, щель Килера (35 км) — Дафнис; оба ходят внутри своих щелей. Радиусы щелей — данные NASA, ширина Килера на текстуре ≈ 4 точки по 9 км.'],
  shadow: ['Тени', 'Тень планеты на кольцах: луч к Солнцу пересекает сплюснутый эллипсоид (сжатие оси превращает его в сферу). Тень колец на облаках: свет проходит слой с толщиной τ под углом μ☉ = sin B и ослабляется как e^(−τ/μ☉). Близко к равноденствию μ☉ → 0, и даже прозрачное кольцо C отбрасывает плотную тень.'],
  particles: ['Частицы льда, кольцо A', `Участок ${2 * PATCH.W}×${2 * PATCH.W} м на ${fmtKm(PATCH_R)}. ${close.n.toLocaleString('ru-RU')} частиц от ${A_DRAW * 100} см до ${PT.a_max} м по закону n(a) ∝ a^−${PT.q}; площадь подобрана так, что они дают свою долю τ = ${PT.tau} (мелочь до 15 см не рисуется — это ${Math.round((1 - PATCH.share) * 100)}% τ). Движение — точное решение уравнений Хилла: сдвиг −3/2·Ωx, эпициклы и вертикальные колебания с Ω = ${(Omega(PATCH_R) * 3600).toFixed(3)} рад/ч. Время ×600, столкновения не считаются. Сатурн и кольца на фоне в правильных угловых размерах.`],
  titan: ['Титан', `Период ${moon('Титан').P} сут (satellites.rs), GM = ${moon('Титан').GM} км³/с² (nbody.rs). Атмосфера 1,5 бар непрозрачна в видимом свете — мы видим дымку, а не поверхность. Цвет, яркость края и голубой верхний слой — стилизация.`],
  enceladus: ['Энцелад', `Период ${moon('Энцелад').P} сут. Струи из «тигровых полос» южного полюса: скорости 80–630 м/с против второй космической ${Math.round(Math.sqrt(2 * moon('Энцелад').GM / moon('Энцелад').R) * 1000)} м/с — медленные частицы падают обратно по баллистике g = GM/R², быстрые уходят и кормят кольцо E. Плотность струй и время ×300 — стилизация.`],
  system: ['Система спутников', `Расстояния в истинном масштабе (радиусы спутников ×8 по кнопке). Япет на ${fmtKm(moon('Япет').a)} с наклоном орбиты ${moon('Япет').incl}°; ведущее полушарие тёмное (альбедо 0,05), ведомое светлое — это реальная асимметрия. Фазы спутников условные, периоды реальные.`],
};

function setInfo(key) {
  const [h, p] = INFO[key];
  $('info').innerHTML = `<h3>${h}</h3><p style="margin-top:8px">${p}</p>`;
}

const ease = x => x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
function flyTo(target, camPos, follow = null) {
  view.fly = {t: 0, fromT: controls.target.clone(), fromC: camera.position.clone(), toT: target.clone(), toC: camPos.clone()};
  view.follow = follow;
}
const moonWorld = name => moonsState.find(s => s.m.name === name).g.getWorldPosition(new THREE.Vector3());
function tour(key) {
  view.tour = key;
  document.querySelectorAll('[data-tour]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tour === key)));
  setInfo(key);
  const wasClose = view.close;
  view.close = key === 'particles';
  controls.enabled = !view.close; close.ctl.enabled = view.close;
  $('labels').style.visibility = view.close ? 'hidden' : '';
  if (view.close) {                                   // look inward: Saturn and the rings fill the background
    const sB = Math.sign(openingB(view.t)) || 1;
    close.cam.position.set(48, 9 * sB, 14); close.ctl.target.set(0, 2 * sB, 0);
    return;
  }
  if (wasClose) view.fly = null;
  updateScene(0);
  const sB = Math.sign(sunW.dot(POLE_W)) || 1, side = new THREE.Vector3().crossVectors(POLE_W, sunW).normalize();
  overlay.visible = key === 'cassini' || key === 'fring' || $('tRes').getAttribute('aria-pressed') === 'true';
  const ringPoint = (r, th) => satLocal(Math.cos(th) * r / RS, 0, -Math.sin(th) * r / RS);
  if (key === 'overview') flyTo(new THREE.Vector3(), sunW.clone().multiplyScalar(4.2).addScaledVector(side, 3.4).addScaledVector(POLE_W, 1.9 * sB));
  if (key === 'cassini') {
    const th = moonAngle(moonsState.find(s => s.m.name === 'Мимас')) + Math.PI / 2;
    const tg = ringPoint(117800, th), out = tg.clone().normalize();
    flyTo(tg, tg.clone().addScaledVector(POLE_W, 1.1 * sB).addScaledVector(out, 0.9).addScaledVector(sunW, 0.4));
  }
  if (key === 'fring') {
    const pm = moonWorld('Прометей'), out = pm.clone().normalize(), tg = pm.clone().addScaledVector(out, 600 / RS);
    flyTo(tg, tg.clone().addScaledVector(POLE_W, 0.05 * sB).addScaledVector(side, -0.03), 'Прометей');
  }
  if (key === 'encke') {
    const th = Math.atan2(-tmp.copy(sunW).applyQuaternion(sat.quaternion.clone().invert()).z, tmp.x) + 0.6;
    const tg = ringPoint(134500, th), out = tg.clone().normalize();
    flyTo(tg, tg.clone().addScaledVector(POLE_W, 0.11 * sB).addScaledVector(out, 0.16));
  }
  if (key === 'shadow') flyTo(new THREE.Vector3(), sunW.clone().multiplyScalar(-1.2).addScaledVector(side, 3.6).addScaledVector(POLE_W, 1.6 * sB));
  if (key === 'titan' || key === 'enceladus') {
    const name = key === 'titan' ? 'Титан' : 'Энцелад', st = moonsState.find(s => s.m.name === name);
    const tg = moonWorld(name), k = st.g.scale.x;
    flyTo(tg, tg.clone().addScaledVector(sunW, 3.2 * k).addScaledVector(side, 3.5 * k).addScaledVector(POLE_W, (key === 'enceladus' ? -2.5 : 1.2) * k), name);
  }
  if (key === 'system') flyTo(new THREE.Vector3(), sunW.clone().multiplyScalar(45).addScaledVector(side, 35).addScaledVector(POLE_W, 38 * sB));
}

// Main update: time → Sun, rotations, moons, uniforms.
function updateScene(dt) {
  const t = view.t, sec = t * DAY;
  sunW.set(...sunDir(t));
  spin.rotation.y = ((t * 24 / P.rotation_h) % 1) * TAU2;
  const sunLocal = sunW.clone().applyQuaternion(sat.quaternion.clone().invert());
  for (const st of moonsState) {
    const l = moonAngle(st), r = st.m.a / RS;
    st.g.position.set(Math.cos(l) * r, 0, -Math.sin(l) * r);
    st.g.rotation.y = l;                               // tidally locked
    st.mat.uniforms.uLead.value.set(-Math.sin(l), 0, -Math.cos(l)).applyQuaternion(st.orbit.getWorldQuaternion(new THREE.Quaternion()));
    st.angle = l;
  }
  const th = name => moonsState.find(s => s.m.name === name).angle;
  const thM = th('Мимас');
  const pos = edgeLine.geometry.attributes.position;
  for (let k = 0; k <= 512; k++) {
    const a = k / 512 * TAU2, r = (D.edge_m2.r - 15 * D.edge_m2.amplitude * Math.cos(2 * (a - thM))) / RS;
    pos.setXYZ(k, Math.cos(a) * r, 0, -Math.sin(a) * r);
  }
  pos.needsUpdate = true;
  const all = [planetMat, ringMat, tracers.material, ...moonsState.map(s => s.mat)];
  for (const m of all) { m.uniforms.uSun.value.copy(sunW); m.uniforms.uCam.value.copy(camera.position); }
  ringMat.uniforms.uMimas.value = thM;
  ringMat.uniforms.uProm.value = th('Прометей');
  ringMat.uniforms.uRot.value = spin.rotation.y;
  ringMat.uniforms.uTime.value = sec % 1e6;
  tracers.material.uniforms.uT.value = sec % 864000;
  for (const st of moonsState) {
    if (st.haze) { st.haze.material.uniforms.uSun.value.copy(sunW); st.haze.material.uniforms.uCam.value.copy(camera.position); }
    if (st.plume) st.plume.material.uniforms.uT.value += dt * 300;
  }
  // Close-up: sun in the frame of the patch (x radial, y normal, z = −azimuth).
  if (view.close) {
    const thP = Math.atan2(-sunLocal.z, sunLocal.x) + 0.9;
    const rh = new THREE.Vector3(Math.cos(thP), 0, -Math.sin(thP)), az = new THREE.Vector3(-Math.sin(thP), 0, -Math.cos(thP));
    const L = new THREE.Vector3(sunLocal.dot(rh), sunLocal.y, -sunLocal.dot(az));
    close.back.rotation.y = -thP;
    close.bspin.rotation.y = spin.rotation.y;
    for (const m of [close.mat, close.pMat, close.rMat]) { m.uniforms.uSun.value.copy(L); m.uniforms.uCam.value.copy(close.cam.position); }
    close.rMat.uniforms.uMimas.value = thM; close.rMat.uniforms.uProm.value = th('Прометей');
    close.rMat.uniforms.uRot.value = spin.rotation.y; close.rMat.uniforms.uTime.value = sec % 1e6;
    close.t += dt * Math.min(view.speed * DAY, 600) * (view.playing ? 1 : 0);
    close.mat.uniforms.uT.value = close.t;
    close.sk.position.copy(close.cam.position);
    close.view = {L};
  }
  for (const o of resLabels) o.visible = overlay.visible;
  {                                                   // ring names on the side facing the camera
    const c = camera.position.clone().applyQuaternion(sat.quaternion.clone().invert());
    const a = Math.atan2(-c.z, c.x) - 0.5;
    ringNames.forEach(([, r], k) => ringLabelGroup.children[k].position.set(Math.cos(a) * r / RS, 0, -Math.sin(a) * r / RS));
  }
  // Tracer visibility: they matter only near the rings.
  const dPlane = Math.abs(camera.position.dot(POLE_W));
  tracers.material.uniforms.uFade.value = $('tTracers').getAttribute('aria-pressed') === 'true' ? THREE.MathUtils.clamp(1.2 - 2.0 * dPlane, 0, 1) : 0;
  tracers.visible = tracers.material.uniforms.uFade.value > 0;
  ringMat.uniforms.uSpokes.value = $('tSpokes').getAttribute('aria-pressed') === 'true' ? 1 : 0;
  close.rMat.uniforms.uSpokes.value = ringMat.uniforms.uSpokes.value;
}

function hud() {
  const B = openingB(view.t);
  const d = dateOf(view.t).toISOString();
  $('date').textContent = d.slice(0, 10);
  const sp = $('speed').selectedOptions[0].textContent;
  $('hud').innerHTML = `${d.slice(0, 16).replace('T', ' ')} UTC · ${view.playing ? sp : 'пауза'}<br>Солнце над кольцами B = ${B >= 0 ? '+' : ''}${B.toFixed(2)}° (${B >= 0 ? 'освещена северная сторона' : 'освещена южная сторона'})`
    + (view.close ? `<br>кольцо A, ${fmtKm(PATCH_R)} · частиц ${close.n.toLocaleString('ru-RU')}` : '');
  $('legend').textContent = view.close
    ? 'Частицы: уравнения Хилла и n(a) ∝ a^−3 — рассчитано · форма комков — стилизация'
    : 'τ(r), Бугер, однократное рассеяние, тени, Ω(r), резонансы — рассчитано · рябь B/C, спицы, шестиугольник, дымка, гейзеры — стилизация';
}

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false); labelRenderer.setSize(w, h);
  camera.aspect = close.cam.aspect = w / h; camera.updateProjectionMatrix(); close.cam.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);
resize();

let last = performance.now(), hudTick = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (view.playing) view.t += dt * view.speed;
  const prevFollow = view.follow ? moonWorld(view.follow) : null;
  updateScene(dt);
  if (view.follow && prevFollow && !view.fly) {
    const d = moonWorld(view.follow).sub(prevFollow);
    camera.position.add(d); controls.target.add(d);
  }
  if (view.fly) {
    view.fly.t = Math.min(1, view.fly.t + dt / 1.6);
    const k = ease(view.fly.t);
    if (view.follow) { const d = moonWorld(view.follow).sub(view.fly.toT); view.fly.toT.add(d); view.fly.toC.add(d); }
    controls.target.lerpVectors(view.fly.fromT, view.fly.toT, k);
    camera.position.lerpVectors(view.fly.fromC, view.fly.toC, k);
    if (view.fly.t >= 1) view.fly = null;
  }
  if (view.close) {
    close.ctl.update();
    renderer.render(close.sc, close.cam);
  } else {
    controls.update();
    const dist = camera.position.distanceTo(controls.target);
    camera.near = THREE.MathUtils.clamp(dist * 0.01, 2e-5, 0.5); camera.updateProjectionMatrix();
    stars.position.copy(camera.position);
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
  }
  if ((hudTick += dt) > 0.15) { hudTick = 0; hud(); $('slider').value = String(2000 + view.t / 365.25); }
  requestAnimationFrame(frame);
}

// Controls.
document.querySelectorAll('[data-tour]').forEach(b => b.addEventListener('click', () => tour(b.dataset.tour)));
$('play').addEventListener('click', () => {
  view.playing = !view.playing;
  $('play').textContent = view.playing ? '❚❚ Пауза' : '▶ Пуск';
  $('play').setAttribute('aria-pressed', String(view.playing));
});
$('speed').addEventListener('change', e => { view.speed = parseFloat(e.target.value); });
$('slider').addEventListener('input', e => { view.t = (parseFloat(e.target.value) - 2000) * 365.25; hud(); });
$('today').addEventListener('click', () => { view.t = daysOf(Date.now()); hud(); });
const toggle = (id, fn) => $(id).addEventListener('click', () => {
  const on = $(id).getAttribute('aria-pressed') !== 'true';
  $(id).setAttribute('aria-pressed', String(on)); fn && fn(on);
});
toggle('tTracers'); toggle('tSpokes');
toggle('tRes', on => { overlay.visible = on; for (const st of moonsState) st.line.visible = true; });
toggle('tBig', on => setBig(on));
toggle('tLabels', on => { for (const o of labelsAll) o.element.style.display = on ? '' : 'none'; });

// Camera start.
updateScene(0);
{
  const side = new THREE.Vector3().crossVectors(POLE_W, sunW).normalize(), sB = Math.sign(sunW.dot(POLE_W)) || 1;
  camera.position.copy(sunW).multiplyScalar(4.2).addScaledVector(side, 3.4).addScaledVector(POLE_W, 1.9 * sB);
  controls.target.set(0, 0, 0);
}
setInfo('overview');
hud();
window.saturnPage = {camera, controls, view, ring, planet, tracers, sat, sunW, tour};  // for inspection from the console
requestAnimationFrame(frame);

// ======================= chart τ(r) =======================
const chart = $('chart'), tip = $('tip');
const marks = [
  [R_SYNC, 'синхр. орбита', '#9b6fd6'], [R_MIMAS21, '2:1 Мимас', '#d9a520'], [R_ROCHE, 'предел Роша', '#c0563c'],
  [R_JANUS76, '7:6 Янус', '#4f8fc9'], [moon('Прометей').a, 'Прометей', '#888'], [moon('Пандора').a, 'Пандора', '#888'],
];
function drawChart() {
  const dpr = Math.min(devicePixelRatio, 2), w = chart.clientWidth, h = chart.clientHeight;
  chart.width = w * dpr; chart.height = h * dpr;
  const c = chart.getContext('2d'); c.scale(dpr, dpr);
  const css = getComputedStyle(document.documentElement), ink = css.getPropertyValue('--ink'), muted = css.getPropertyValue('--muted'), line = css.getPropertyValue('--line');
  const L = 44, Rm = 8, T = 48, Bm = 26, X = r => L + (r - TR0) / (TR1 - TR0) * (w - L - Rm);
  const Y = tau => T + (1 - (Math.log10(Math.max(tau, 1e-3)) + 3) / 4) * (h - T - Bm);
  c.font = '11px IBM Plex Mono, monospace'; c.fillStyle = muted; c.strokeStyle = line; c.lineWidth = 1;
  for (const e of [-3, -2, -1, 0, 1]) { const y = Y(10 ** e); c.beginPath(); c.moveTo(L, y); c.lineTo(w - Rm, y); c.stroke(); c.fillText(`10${['⁻³', '⁻²', '⁻¹', '⁰', '¹'][e + 3]}`, 6, y + 4); }
  for (let r = 70000; r <= 140000; r += 10000) { const x = X(r); c.fillText(`${r / 1000}`, x - 10, h - 8); }
  c.textAlign = 'left';
  c.fillText('r, тыс. км', 6, h - 8);
  c.fillText('τ', 6, 13);
  for (let i = 0; i < TN; i += 2) {
    const s = PROFILE[i]; if (s.tau <= 0) continue;
    const x = X(TR0 + (TR1 - TR0) * i / TN), y = Y(s.tau);
    c.fillStyle = `rgb(${s.hue.map(v => Math.round(v * 200)).join(',')})`;
    c.fillRect(x, y, Math.max(1, (w - L - Rm) / TN * 2), h - Bm - y);
  }
  c.strokeStyle = ink; c.beginPath();
  for (const g of D.rings) { const ys = Y(g.profile ? null : g.tau); if (!g.profile) { c.moveTo(X(g.r0), ys); c.lineTo(X(g.r1), ys); } else g.profile.forEach(([r, t], k) => k ? c.lineTo(X(r), Y(t)) : c.moveTo(X(r), Y(t))); }
  c.stroke();
  c.setLineDash([4, 3]);
  marks.forEach(([r, n, col], k) => {
    const x = X(r); c.strokeStyle = col; c.beginPath(); c.moveTo(x, T - 6); c.lineTo(x, h - Bm); c.stroke();
    c.fillStyle = col; const right = x > w - 150;
    c.textAlign = right ? 'right' : 'left'; c.fillText(n, right ? x - 3 : x + 3, 11 + (k % 4) * 11); c.textAlign = 'left';
  });
  c.setLineDash([]);
}
chart.addEventListener('mousemove', e => {
  const b = chart.getBoundingClientRect(), L = 44, Rm = 8;
  const r = TR0 + (e.clientX - b.left - L) / (b.width - L - Rm) * (TR1 - TR0);
  if (r < TR0 || r > TR1) { tip.style.display = 'none'; return; }
  const s = ringAt(r), m = ringAt(r, false);
  tip.style.display = 'block';
  tip.style.left = Math.min(e.clientX - b.left + 12, b.width - 260) + 'px'; tip.style.top = (e.clientY - b.top - 30) + 'px';
  tip.textContent = `${fmtKm(r)} · ${s.name || '—'} · τ = ${s.tau.toFixed(3)} (среднее ${m.tau.toFixed(3)})`;
});
chart.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
new ResizeObserver(drawChart).observe(chart);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawChart);

// ======================= checks table =======================
// Negative examples are expected to fail; they show why J2 matters.
const ru = x => String(x).replace(/(\d)\.(\d)/g, '$1,$2');
$('checks').innerHTML = '<tr><th>Величина</th><th>Расчёт</th><th>Наблюдение</th><th>Δ</th></tr>' + CHECKS.map(([n, a, b, err, tol, label, negative]) => {
  const ok = err <= tol, cls = negative ? (ok ? 'bad' : 'warn') : (ok ? 'ok' : 'bad');
  const mark = negative ? (ok ? '✗' : '✓ ожидаемо мимо') : (ok ? '✓' : '✗');
  return `<tr><td>${n}</td><td class="r">${ru(a)}</td><td class="r">${ru(b)}</td><td class="r ${cls}">${mark} ${ru(label || (err * 100).toFixed(2) + '%')}</td></tr>`;
}).join('');

// ======================= equations =======================
const EQS = [
  ['Частоты в поле сплюснутой планеты', String.raw`\Omega^2=\frac{GM}{r^3}\Big[1+\tfrac32J_2\big(\tfrac Rr\big)^2-\tfrac{15}{8}J_4\big(\tfrac Rr\big)^4\Big],\quad \kappa^2=\frac{GM}{r^3}\Big[1-\tfrac32J_2\big(\tfrac Rr\big)^2+\tfrac{45}{8}J_4\big(\tfrac Rr\big)^4\Big]`,
   `GM, J₂, J₄ и R = 60 330 км — те же, что в <code>nbody.rs</code>. Из Ω(r) идут трассеры колец на GPU.`],
  ['Резонанс Линдблада m : (m − 1)', String.raw`m\,\big(\Omega(r)-n_s\big)=\kappa(r)\ \Rightarrow\ \Omega-\tfrac12\kappa=n_{\rm Mimas},\qquad r_{\rm Kepler}=a_{\rm M}\,2^{-2/3}`,
   `Корень находит бисекция: ${fmtKm(R_MIMAS21)} (по Кеплеру ${fmtKm(R_MIMAS_KEPLER)}). Для Януса m = 7: ${fmtKm(R_JANUS76)}.`],
  ['Закон Бугера и непрозрачность', String.raw`I=I_0\,e^{-\tau/\mu},\qquad \alpha=1-e^{-\tau/\mu},\qquad \mu=|\hat v\cdot\hat n|`,
   'Наклонный луч проходит путь 1/μ через слой: при взгляде вдоль колец даже кольцо C становится непрозрачным.'],
  ['Однократное рассеяние в плоском слое', String.raw`\frac{I_r}{F}=\frac{\varpi_0P(\theta)}{4}\,\frac{\mu_0}{\mu_0+\mu}\Big(1-e^{-\tau\left(\frac1{\mu_0}+\frac1\mu\right)}\Big),\qquad \frac{I_t}{F}=\frac{\varpi_0P(\theta)}{4}\,\frac{\mu_0}{\mu_0-\mu}\Big(e^{-\tau/\mu_0}-e^{-\tau/\mu}\Big)`,
   'Первая — освещённая сторона, вторая — свет, прошедший на тёмную сторону. Многократное рассеяние не считается (калибровка ×2).'],
  ['Фазовая функция Хеньи — Гринстейна', String.raw`P(\theta)=\sum_i w_i\,\frac{1-g_i^2}{\big(1+g_i^2-2g_i\cos\theta\big)^{3/2}},\quad g_{\text{лёд}}=-0.35,\ g_{\text{пыль}}=0.7`,
   'Крупные частицы рассеивают назад; пылевые кольца D и F и спицы ярче на просвет.'],
  ['Тень колец на облаках и тень планеты', String.raw`L_\odot\to L_\odot\,e^{-\tau(r_\ast)/\mu_\odot},\quad \mu_\odot=\sin B;\qquad \mathbf x'=\mathbf x+\hat n(\hat n\cdot\mathbf x)\Big(\tfrac1{1-f}-1\Big)`,
   `r* — где луч к Солнцу пересекает плоскость колец. Сжатие оси на 1/(1 − f) превращает сплюснутый Сатурн (f = ${P.flattening}) в шар для теста тени.`],
  ['Уравнения Хилла (кольцо крупным планом)', String.raw`\ddot x-2\Omega\dot y-3\Omega^2x=0,\ \ \ddot y+2\Omega\dot x=0,\ \ \ddot z+\Omega^2z=0`,
   'Решение на GPU: x = x₀ + e cos(Ωt + ψ), y = y₀ − (3/2)Ωx₀t − 2e sin(Ωt + ψ), z = h sin(Ωt + φ). Подстановка обращает уравнения в ноль.'],
  ['Распределение размеров', String.raw`n(a)\,da=Ca^{-q}da,\quad \tau=\int_{a_{\min}}^{a_{\max}}\pi a^2n\,da\overset{q=3}{=}\pi C\ln\frac{a_{\max}}{a_{\min}},\quad a=\big[a_{\min}^{1-q}+u\,(a_{\max}^{1-q}-a_{\min}^{1-q})\big]^{\frac1{1-q}}`,
   `При q = 3 каждый десяток размеров даёт равную долю τ. Частицы от 15 см до 5 м несут ${Math.round(PATCH.share * 100)}% τ.`],
  ['Каналы в кольце F', String.raw`\Delta\lambda=T_{\rm syn}\,\Delta n=2\pi\cdot\tfrac32\frac{\Delta a}{a}=3\pi\frac{\Delta a}{a}`,
   `Δa = ${fmtKm(D.observed.F_ring - moon('Прометей').a)} между кольцом F и Прометеем → ${(F_STEP / rad).toFixed(2)}°.`],
  ['Сезон: угол Солнца над кольцами', String.raw`M=E-e\sin E,\qquad \sin B=\hat n_{\rm pole}\cdot\hat s_\odot`,
   'Средние элементы орбиты JPL на столетие, полюс NAIF. Максимум |B| равен наклону оси 26,7°.'],
  ['Синхронная орбита и предел Роша', String.raw`r_s=\Big(\frac{GM\,P_{\rm rot}^2}{4\pi^2}\Big)^{1/3},\qquad r_R=2.456\,R\Big(\frac{\rho_S}{\rho}\Big)^{1/3}`,
   `Спицы держатся около ${fmtKm(R_SYNC)} и вращаются с магнитным полем; внутри ${fmtKm(R_ROCHE)} лёд не собирается в спутник.`],
];
$('eqs').innerHTML = EQS.map(([h, , p], i) => `<div class="eq"><b>${h}</b><div class="tex" id="tex${i}"></div><p class="muted">${p}</p></div>`).join('');
EQS.forEach(([, tex], i) => {
  try { katex.render(tex, $('tex' + i), {displayMode: true, throwOnError: false}); }
  catch { $('tex' + i).textContent = tex; }
});
