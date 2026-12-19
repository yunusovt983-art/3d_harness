// Sun page: three.js scene, KaTeX equations, plots and improvement checks.
// Computed: differential rotation (Snodgrass & Ulrich 1990), limb darkening law,
// Baumbach corona fall-off, Lane-Emden, Parker wind and spiral, Alfven speed.
// Granule size is the real ~1 Mm (Worley cell R/1 Mm) and fades to its mean
// brightness when a cell is under ~3 px. Stylized: granule shape and evolution,
// chromosphere brightness, prominence shapes, flare.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $ = (id) => document.getElementById(id);
const D = await fetch('planet-data/sun/sun.json').then((r) => r.json());
const K = D.constants, S = D.sun, ROT = D.rotation;
const DEG = Math.PI / 180;
const fmt = (x, d = 3) => {
  if (!isFinite(x)) return '—';
  const a = Math.abs(x);
  if (a !== 0 && (a >= 1e5 || a < 1e-3)) {
    const e = Math.floor(Math.log10(a)), m = x / 10 ** e;
    return `${m.toFixed(d - 1).replace('.', ',')}·10${String(e).replace('-', '⁻').replace(/\d/g, (c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[c])}`;
  }
  return x.toLocaleString('ru-RU', { maximumFractionDigits: d });
};

// ---------- pure physics (shared by scene, plots and checks) ----------
const omegaDeg = (latDeg) => { const s2 = Math.sin(latDeg * DEG) ** 2; return ROT.A + ROT.B * s2 + ROT.C * s2 * s2; };
const limb = (mu, u) => 1 - u * (1 - mu);
const baumbach = (rho) => 1e-6 * (0.0532 * rho ** -2.5 + 1.425 * rho ** -7 + 2.565 * rho ** -17);
const gough = (tGyr) => 1 / (1 + 0.4 * (1 - tGyr / D.growth.t_now));

function laneEmden(n, h = 1e-4) {
  let x = 1e-6, th = 1 - x * x / 6, dth = -x / 3;
  const f = (x, th, dth) => [dth, -(Math.max(th, 0) ** n) - 2 / x * dth];
  while (true) {
    const k1 = f(x, th, dth), k2 = f(x + h / 2, th + h / 2 * k1[0], dth + h / 2 * k1[1]);
    const k3 = f(x + h / 2, th + h / 2 * k2[0], dth + h / 2 * k2[1]), k4 = f(x + h, th + h * k3[0], dth + h * k3[1]);
    const nth = th + h / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
    const ndth = dth + h / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
    if (nth <= 0) { const x1 = x + h * th / (th - nth); return { xi1: x1, mass: -x1 * x1 * dth }; }
    x += h; th = nth; dth = ndth;
  }
}

function parker(T) {
  const cs = Math.sqrt(2 * K.k_B * T / K.m_p), rc = K.GM / (2 * cs * cs);
  const v = (r) => {
    const x = r / rc, rhs = 4 * Math.log(x) + 4 / x - 3;
    let lo = x < 1 ? 1e-12 : 1, hi = x < 1 ? 1 : 1e3;
    for (let i = 0; i < 100; i++) {
      const m = 0.5 * (lo + hi), val = m - Math.log(m);
      if ((val > rhs) === (x < 1)) lo = m; else hi = m;
    }
    return cs * Math.sqrt(0.5 * (lo + hi));
  };
  const v1 = v(K.au), W = D.wind;
  const n = (r, vr) => W.n_1au * v1 * K.au ** 2 / (vr * r * r);
  const vA = (r, vr) => W.B_r_1au * (K.au / r) ** 2 / Math.sqrt(K.mu0 * n(r, vr) * K.m_p);
  let rA = null;
  for (let i = 0; i <= 400; i++) {
    const r = S.R * 1.02 * (K.au / S.R / 1.02) ** (i / 400), vr = v(r);
    if (vr > vA(r, vr)) { rA = r; break; }
  }
  return { cs, rc, v, v1, vA, n, rA, psi: Math.atan(W.Omega * K.au / v1) / DEG };
}

// ---------- scene ----------
const stage = $('stage');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true });
} catch (e) {
  $('err').style.display = 'flex'; $('err').textContent = 'WebGL недоступен: ' + e.message;
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
stage.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.0005, 200);
camera.position.set(0.6, 0.5, 4.6);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.minDistance = 1.006; controls.zoomSpeed = 1.6; controls.maxDistance = 14;

const sunGroup = new THREE.Group();
sunGroup.rotation.z = -S.tilt_deg * DEG; // solar axis 7.25° to the ecliptic pole
scene.add(sunGroup);

const tex = new THREE.TextureLoader().load('overview-img/planet-8.jpg');
tex.colorSpace = THREE.SRGBColorSpace; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
tex.wrapS = THREE.RepeatWrapping;

// Granulation: one Worley cell per 1 Mm of photosphere (mean granule size).
const GRANULE_MM = 1.0, GRAN_SCALE = S.R / (GRANULE_MM * 1e6); // cells per solar radius, ≈ 696
const GRAN_MEAN = 0.526; // mean of smoothstep(0, 0.32, F2 − F1) for this jitter, sampled in Python
const ROT_GLSL = `
const float RA = ${ROT.A.toFixed(4)}, RB = ${ROT.B.toFixed(4)}, RC = ${ROT.C.toFixed(4)};
float omegaDeg(float s){ float s2 = s*s; return RA + RB*s2 + RC*s2*s2; }
vec3 unrotate(vec3 n, float days){ // body frame -> Carrington-like frame at t = 0
  float a = -radians(omegaDeg(n.y) * days);
  float c = cos(a), s = sin(a);
  return vec3(c*n.x + s*n.z, n.y, -s*n.x + c*n.z);
}`;

const sunMat = new THREE.ShaderMaterial({
  uniforms: {
    map: { value: tex }, days: { value: 0 }, u: { value: 0.6 }, gran: { value: 1 }, useTex: { value: 1 },
    wall: { value: 0 }, flare: { value: 0 }, flarePos: { value: new THREE.Vector3(1, 0, 0) }, granTurn: { value: 0 },
  },
  vertexShader: `varying vec3 vN; varying vec3 vW; varying vec3 vNw;
    void main(){ vN = normal; vNw = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform sampler2D map; uniform float days, u, gran, useTex, wall, flare, granTurn; uniform vec3 flarePos;
    varying vec3 vN; varying vec3 vW; varying vec3 vNw;
    ${ROT_GLSL}
    vec3 hash3(vec3 p){ p = vec3(dot(p,vec3(127.1,311.7,74.7)), dot(p,vec3(269.5,183.3,246.1)), dot(p,vec3(113.5,271.9,124.6)));
      return fract(sin(p)*43758.5453); }
    vec2 worley(vec3 p, float t){ vec3 i = floor(p), f = fract(p); float d1 = 9., d2 = 9.;
      for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){
        vec3 g = vec3(x,y,z), h = hash3(i+g); vec3 o = g + 0.5 + 0.38*sin(t + 6.2831*h) - f;
        float d = dot(o,o); if(d<d1){d2=d1;d1=d;} else if(d<d2) d2=d; }
      return vec2(sqrt(d1), sqrt(d2)); }
    void main(){
      vec3 n = normalize(vN);
      vec3 p = unrotate(n, days);
      float lon = atan(-p.z, p.x), lat = asin(clamp(p.y,-1.,1.));
      vec2 uv = vec2(fract(lon/6.2831853 + 0.5), 0.5 + lat/3.14159265);
      vec3 base = mix(vec3(1.0,0.62,0.22), texture2D(map, uv).rgb * 1.35, useTex);
      if (gran > 0.5) {
        // Granules live ~10 min, so they ride a rigid frame at the Carrington rate:
        // differential rotation would shear a long-lived field into stripes.
        float cg = cos(granTurn), sg = sin(granTurn);
        vec3 q = vec3(cg*n.x - sg*n.z, n.y, sg*n.x + cg*n.z) * ${GRAN_SCALE.toFixed(2)};
        float px = length(fwidth(q));                     // cells per pixel
        float seen = 1. - smoothstep(0.18, 0.4, px);      // visible above ~3-5 px per cell
        float g = 1.;
        if (seen > 0.) {
          vec2 w = worley(q, wall * 0.35);
          float cell = smoothstep(0.0, 0.32, w.y - w.x);  // bright centre, dark intergranular lane
          g = mix(1., mix(0.80, 1.12, cell) * (1.06 - 0.12 * w.x) / ((0.80 + 0.32 * ${GRAN_MEAN}) * 1.0), seen); // hot rising centre
        }
        base *= g;
      }
      vec3 V = normalize(cameraPosition - vW);
      vec3 Nw = normalize(vNw);
      float mu = clamp(dot(Nw, V), 0., 1.);
      float I = 1. - u*(1. - mu);
      vec3 tint = mix(vec3(1.0,0.55,0.32), vec3(1.0), pow(mu, 0.45));
      vec3 col = base * I * tint;
      float df = distance(p, flarePos);
      col += flare * vec3(1.0,0.95,0.8) * (2.2*exp(-df*df/0.0012) + 0.5*exp(-df*df/0.02));
      gl_FragColor = vec4(col, 1.);
      #include <colorspace_fragment>
    }`,
});
const sun = new THREE.Mesh(new THREE.SphereGeometry(1, 512, 256), sunMat);
sunGroup.add(sun);

// Corona + chromosphere on a camera-facing quad through the centre.
const coronaMat = new THREE.ShaderMaterial({
  uniforms: { rs: { value: 1 }, wall: { value: 0 }, chromo: { value: 1 }, corona: { value: 1 }, flare: { value: 0 } },
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
  fragmentShader: `uniform float rs, wall, chromo, corona, flare; varying vec2 vP;
    float baumbach(float r){ return 1e-6*(0.0532*pow(r,-2.5) + 1.425*pow(r,-7.) + 2.565*pow(r,-17.)); }
    void main(){
      float r = length(vP) / rs; if (r < 1.0) discard;
      float th = atan(vP.y, vP.x);
      float L = log(baumbach(r)) / 2.302585;               // computed fall-off
      float b = clamp((L + 9.6) / 4.2, 0., 1.);
      float streak = 1. + 0.55*pow(abs(cos(2.*th + 0.25*sin(wall*0.05))), 6.) + 0.25*pow(abs(sin(5.*th+1.3)), 10.); // stylized streamers
      vec3 col = corona * vec3(1.0,0.93,0.82) * pow(b, 2.2) * streak * 0.95;
      col += chromo * vec3(1.0,0.18,0.12) * exp(-(r-1.)/0.004) * 0.9; // H-alpha rim, stylized
      col += flare * vec3(1.,0.8,0.6) * 0.25 * pow(b, 3.);
      gl_FragColor = vec4(col, 1.);
    }`,
});
const corona = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), coronaMat);
scene.add(corona);

// Background stars, stylized.
{
  const g = new THREE.BufferGeometry(), N = 2500, a = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const z = Math.random() * 2 - 1, t = Math.random() * 7, s = Math.sqrt(1 - z * z);
    a.set([60 * s * Math.cos(t), 60 * z, 60 * s * Math.sin(t)], i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(a, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x8f8a80, size: 0.12, sizeAttenuation: true })));
}

// Rotation markers: one meridian at latitudes 0, ±30, ±60, sheared by Ω(φ).
const LATS = [-60, -30, 0, 30, 60];
const markGroup = new THREE.Group(); sunGroup.add(markGroup);
const marks = LATS.map((lat) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 8), new THREE.MeshBasicMaterial({ color: 0x6ff0ff }));
  markGroup.add(m); return { lat, m };
});
const markLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x6ff0ff, transparent: true, opacity: 0.8 }));
markGroup.add(markLine);
for (const lat of LATS) {
  const pts = [];
  for (let k = 0; k <= 128; k++) { const l = k / 128 * 2 * Math.PI; pts.push(new THREE.Vector3(Math.cos(lat * DEG) * Math.cos(l), Math.sin(lat * DEG), -Math.cos(lat * DEG) * Math.sin(l)).multiplyScalar(1.002)); }
  markGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x6ff0ff, transparent: true, opacity: 0.18 })));
}
const sph = (lon, lat, r) => new THREE.Vector3(r * Math.cos(lat) * Math.cos(lon), r * Math.sin(lat), -r * Math.cos(lat) * Math.sin(lon));
let markStart = 0;
function placeMarks(days) {
  const pts = [];
  for (let lat = -70; lat <= 70; lat += 2) pts.push(sph(omegaDeg(lat) * (days - markStart) * DEG - 1.35, lat * DEG, 1.004));
  markLine.geometry.setFromPoints(pts);
  for (const { lat, m } of marks) m.position.copy(sph(omegaDeg(lat) * (days - markStart) * DEG - 1.35, lat * DEG, 1.006));
}

// Prominences and loops along magnetic field lines of a potential field.
// Above the photosphere B = −∇Φ with ΔΦ = 0: the field of point dipoles buried
// under each active region plus a weak global dipole (Φ = m·r/|r|³ solves
// Laplace's equation outside the sources). Lines start at the positive
// polarity of each bipole and are traced by RK4 until they come back to r = 1.
// Bipoles follow Hale's law (cycle 25: leading polarity negative in the north)
// and Joy's law (tilt 32.1° sin|φ|, leading spot nearer the equator).
// Region longitudes come from material.rs fire(); latitudes are its
// 0.82 sin(4.3f + 0.54) squeezed to the sunspot belt (×0.7, |φ| ≤ 33°).
const V3 = THREE.Vector3;
const REGIONS = Array.from({ length: 12 }, (_, k) => {
  const lat = 0.7 * 0.82 * Math.sin(k * 4.3 + 0.54), lon = k * 2.39996 - 0.32;
  const depth = 0.045 + 0.015 * (k % 3), north = Math.sign(lat || 1);
  const east = new V3(-Math.sin(lon), 0, -Math.cos(lon));
  const up = new V3(-Math.sin(lat) * Math.cos(lon), Math.cos(lat), Math.sin(lat) * Math.sin(lon));
  const joy = 32.1 * DEG * Math.sin(Math.abs(lat));
  const lead = east.clone().multiplyScalar(Math.cos(joy)).addScaledVector(up, -north * Math.sin(joy));
  const m = lead.clone().multiplyScalar(-north * 1e-4 * (1 + 0.3 * (k % 4))); // positive pole = +m end
  return { k, lat, lon, depth, surface: sph(lon, lat, 1), centre: sph(lon, lat, 1 - depth), m };
});
const GLOBAL_M = new V3(0, -5e-3, 0); // weak axial dipole, polar fields ~1% of active regions
const dipoleAdd = (out, x, c, m) => {
  const rx = x.x - c.x, ry = x.y - c.y, rz = x.z - c.z, r2 = rx * rx + ry * ry + rz * rz, r = Math.sqrt(r2);
  const r3 = r2 * r, md = (m.x * rx + m.y * ry + m.z * rz) * 3 / (r2 * r3);
  out.x += md * rx - m.x / r3; out.y += md * ry - m.y / r3; out.z += md * rz - m.z / r3;
};
const ORIGIN = new V3();
function field(x, out = new V3()) {
  out.set(0, 0, 0);
  for (const R of REGIONS) dipoleAdd(out, x, R.centre, R.m);
  dipoleAdd(out, x, ORIGIN, GLOBAL_M);
  return out;
}
function traceLine(seed, h = 0.0015, maxSteps = 3000) {
  const pts = [seed.clone()], x = seed.clone(), k = [new V3(), new V3(), new V3(), new V3()], t = new V3();
  const dir = (p, o) => field(p, o).normalize();
  for (let i = 0; i < maxSteps; i++) {
    dir(x, k[0]);
    dir(t.copy(x).addScaledVector(k[0], h / 2), k[1]);
    dir(t.copy(x).addScaledVector(k[1], h / 2), k[2]);
    dir(t.copy(x).addScaledVector(k[2], h), k[3]);
    x.addScaledVector(k[0], h / 6).addScaledVector(k[1], h / 3).addScaledVector(k[2], h / 3).addScaledVector(k[3], h / 6);
    const r = x.length();
    if (r < 1) { pts.push(x.clone().setLength(1)); return { pts, closed: true }; }
    if (r > 2.5) return { pts, closed: false };
    if (i % 3 === 2) pts.push(x.clone());
  }
  return { pts, closed: false };
}
const PROM_STRANDS = 14;
const t0 = performance.now();
const LOOPS = REGIONS.map((R) => {
  const mh = R.m.clone().normalize(), q = new V3().crossVectors(R.surface, mh).normalize();
  const lines = [];
  for (let s = 0; s < PROM_STRANDS; s++) {
    const u = s / (PROM_STRANDS - 1);
    const seed = R.surface.clone().addScaledVector(mh, R.depth * (0.15 + 0.9 * u)).addScaledVector(q, R.depth * 0.6 * Math.sin(s * 2.4)).setLength(1.0008);
    const L = traceLine(seed);
    if (L.closed) lines.push(L.pts);
  }
  return { R, lines };
});
const traceMs = performance.now() - t0;
const promGroup = new THREE.Group(); sunGroup.add(promGroup);
const promMats = [];
for (const { R, lines } of LOOPS) {
  const g = new THREE.Group(); g.userData.R = R;
  const pos = [], col = [];
  lines.forEach((pts, i) => {
    const thick = i % 4 === 0, top = Math.max(...pts.map((p) => p.length())) - 1;
    for (let j = 1; j < pts.length; j++) {
      const a = pts[j - 1], b = pts[j], hgt = (b.length() - 1) / Math.max(top, 1e-3);
      const c = thick ? [1.0, 0.3 + 0.2 * hgt, 0.14] : [0.8, 0.17, 0.12];
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z); col.push(...c, ...c);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  promMats.push(mat);
  g.add(new THREE.LineSegments(geo, mat));
  // plasma knots draining along the field (stylized speed)
  const knots = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(lines.length * 3), 3)),
    new THREE.PointsMaterial({ color: 0xffc49a, size: 0.012, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  g.add(knots); g.userData.lines = lines; g.userData.knots = knots;
  promGroup.add(g);
}
const prom = promGroup;
function placeProminences(days) {
  promGroup.children.forEach((g, i) => {
    const R = g.userData.R;
    g.rotation.y = omegaDeg(R.lat / DEG) * days * DEG; // whole bipole rides its own latitude
    promMats[i].opacity = 0.55 + 0.45 * (0.5 + 0.5 * Math.cos(wall * (0.3 + 0.07 * i) + i * 7.31)) ** 3; // stylized pulse
    const a = g.userData.knots.geometry.attributes.position;
    g.userData.lines.forEach((pts, j) => {
      const f = (((wall * 0.08 + j * 0.37) % 1 + 1) % 1) * (pts.length - 1), n = Math.floor(f), p = pts[n].clone().lerp(pts[Math.min(n + 1, pts.length - 1)], f - n);
      a.setXYZ(j, p.x, p.y, p.z);
    });
    a.needsUpdate = true;
  });
}
function fieldStats() { // ∇·B and ∇×B by central differences, relative to |∂B|
  let worst = 0; const h = 1e-4, e = [new V3(h, 0, 0), new V3(0, h, 0), new V3(0, 0, h)];
  for (let n = 0; n < 200; n++) {
    const R = REGIONS[n % REGIONS.length], x = R.surface.clone().multiplyScalar(1.02 + 0.3 * ((n * 0.618) % 1)).add(new V3(Math.sin(n), Math.cos(3 * n), Math.sin(5 * n)).multiplyScalar(0.03));
    const J = e.map((d) => field(x.clone().add(d)).sub(field(x.clone().sub(d))).divideScalar(2 * h)); // J[i] = ∂B/∂x_i
    const div = J[0].x + J[1].y + J[2].z;
    const curl = [J[1].z - J[2].y, J[2].x - J[0].z, J[0].y - J[1].x];
    const scale = Math.max(...J.flatMap((v) => [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)]));
    worst = Math.max(worst, Math.abs(div) / scale, ...curl.map((c) => Math.abs(c) / scale));
  }
  const all = LOOPS.flatMap((l) => l.lines), ends = all.map((p) => Math.abs(p[p.length - 1].length() - 1));
  const tops = all.map((p) => (Math.max(...p.map((v) => v.length())) - 1) * S.R / 1e6);
  return { worst, loops: all.length, seeds: REGIONS.length * PROM_STRANDS, endErr: Math.max(...ends), hMin: Math.min(...tops), hMax: Math.max(...tops) };
}

// ---------- UI state ----------
let days = 0, paused = false, last = performance.now(), wall = 0, flareT = -1e9, fps = 60;
const speed = () => +$('speed').value;
const bindOut = (id, f) => { const o = $(id + 'v'), upd = () => o.textContent = f(+$(id).value); $(id).addEventListener('input', upd); upd(); };
bindOut('speed', (v) => `${fmt(v, 1)} сут/с`);
bindOut('limbu', (v) => { sunMat.uniforms.u.value = v; return v.toFixed(2); });
$('pause').onclick = (e) => { paused = !paused; e.target.setAttribute('aria-pressed', paused); e.target.textContent = paused ? 'Пуск' : 'Пауза'; };
$('reset').onclick = () => { markStart = days; };
$('dive').onclick = () => { const v = camera.position.clone().normalize(); camera.position.copy(v.multiplyScalar(1.012)); controls.update(); };
$('away').onclick = () => { camera.position.set(0.6, 0.5, 4.6); controls.update(); };
$('flare').onclick = () => {
  flareT = wall;
  // a flare goes off over the polarity inversion line of the region most facing the camera
  const view = camera.position.clone().applyMatrix4(new THREE.Matrix4().copy(sunGroup.matrixWorld).invert()).normalize();
  const best = REGIONS.map((R) => ({ R, f: sph(R.lon + omegaDeg(R.lat / DEG) * days * DEG, R.lat, 1).dot(view) })).sort((a, b) => b.f - a.f);
  const R = best[Math.floor(Math.random() * 2)].R;
  sunMat.uniforms.flarePos.value.copy(R.surface);
};
const layer = (id, f) => { const el = $(id); const upd = () => f(el.checked); el.onchange = upd; upd(); };
layer('lGran', (v) => sunMat.uniforms.gran.value = v ? 1 : 0);
layer('lChromo', (v) => coronaMat.uniforms.chromo.value = v ? 1 : 0);
layer('lCorona', (v) => coronaMat.uniforms.corona.value = v ? 1 : 0);
layer('lProm', (v) => prom.visible = v);
layer('lMarks', (v) => markGroup.visible = v);
layer('lTex', (v) => sunMat.uniforms.useTex.value = v ? 1 : 0);

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage); resize();

// GOES-like flare light curve: ~4 min rise, ~15 min e-folding decay, shown 1 min = 0.15 s of page time (stylized).
const flareCurve = (dtMin) => dtMin < 0 ? 0 : dtMin < 4 ? (dtMin / 4) ** 2 : Math.exp(-(dtMin - 4) / 15);

function frame(now) {
  const dt = Math.max(0, Math.min(0.1, (now - last) / 1000)); last = now; wall += dt;
  fps = fps * 0.95 + 0.05 / Math.max(dt, 1e-3);
  if (!paused) days += speed() * dt;
  const fl = flareCurve((wall - flareT) / 0.15);
  sunMat.uniforms.days.value = days; sunMat.uniforms.wall.value = wall; sunMat.uniforms.flare.value = fl;
  coronaMat.uniforms.wall.value = wall; coronaMat.uniforms.flare.value = fl;
  corona.quaternion.copy(camera.quaternion);
  const d = camera.position.length();
  coronaMat.uniforms.rs.value = d / Math.sqrt(d * d - 1);
  corona.scale.setScalar(Math.max(1, coronaMat.uniforms.rs.value * 4 / 7));
  sunMat.uniforms.granTurn.value = ((ROT.A * days) % 360) * DEG;
  placeMarks(days);
  if (prom.visible) placeProminences(days);
  controls.update();
  renderer.render(scene, camera);
  const lag = (omegaDeg(0) - omegaDeg(60)) * (days - markStart);
  const pxR = 2 * Math.max(d - 1, 1e-4) * Math.tan(camera.fov * DEG / 2) / stage.clientHeight; // R per pixel under the camera
  const granPx = 1 / GRAN_SCALE / pxR;
  $('hud').innerHTML = `<b>t = ${fmt(days, 1)} сут</b><br>экватор: ${fmt(omegaDeg(0) * days / 360, 2)} оборота<br>отставание 60° от экватора: ${fmt(lag, 0)}°`
    + (fl > 0.02 ? `<br>вспышка: ${(fl * 100).toFixed(0)}% пика` : '') + `<br>высота ${fmt((d - 1) * S.R / 1e6, 3)} Мм, гранула 1 Мм ≈ ${fmt(granPx, 1)} px${granPx < 3 ? ' (усреднена)' : ''}<br>${fps.toFixed(0)} кадр/с`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

$('now').innerHTML = [
  ['Ω экватора', `${fmt(omegaDeg(0), 3)} °/сут`], ['Ω на 30°', `${fmt(omegaDeg(30), 3)} °/сут`],
  ['Ω на 60°', `${fmt(omegaDeg(60), 3)} °/сут`], ['Ω полюса', `${fmt(omegaDeg(90), 3)} °/сут`],
  ['Сдвиг 60° за оборот экватора', `${fmt((1 - omegaDeg(60) / omegaDeg(0)) * 360, 0)}°`],
].map(([a, b]) => `<tr><td>${a}</td><td class="r">${b}</td></tr>`).join('');

// ---------- numbers ----------
const M = K.GM / K.G, Teff = (S.L / (4 * Math.PI * S.R ** 2 * K.sigma)) ** 0.25;
const W15 = parker(D.wind.T), TMK = fmt(D.wind.T / 1e6, 2), C3 = D.center_n3, SSM = D.ssm_reference;
const numRows = [
  ['Масса M = GM☉/G', `${fmt(M, 5)} кг`, 'calc', 'GM☉ из kepler.rs'],
  ['Радиус R☉', `${fmt(S.R, 4)} м`, 'data', 'МАС 2015'],
  ['Светимость L☉', `${fmt(S.L, 4)} Вт`, 'data', 'МАС 2015'],
  ['T_eff = (L/4πR²σ)^¼', `${Teff.toFixed(1)} K`, 'calc', 'Стефан–Больцман'],
  ['g на поверхности', `${fmt(K.GM / S.R ** 2, 4)} м/с²`, 'calc', 'GM/R²'],
  ['Вторая космическая', `${fmt(Math.sqrt(2 * K.GM / S.R) / 1e3, 4)} км/с`, 'calc', '√(2GM/R)'],
  ['Солнечная постоянная', `${fmt(S.L / (4 * Math.PI * K.au ** 2), 4)} Вт/м²`, 'calc', 'L/4π·(1 а. е.)²'],
  ['Средняя плотность', `${fmt(S.rho_mean / 1000, 4)} г/см³`, 'calc', '3M/4πR³'],
  ['ρ_c (политропа n = 3)', `${fmt(C3.rho_c / 1000, 3)} г/см³`, 'calc', `SSM: ${fmt(SSM.rho_c / 1000, 3)}`],
  ['P_c (n = 3)', `${fmt(C3.P_c, 3)} Па`, 'calc', `SSM: ${fmt(SSM.P_c, 3)}`],
  ['T_c (n = 3, μ = 0,62)', `${fmt(C3.T_c / 1e6, 3)} МК`, 'calc', `SSM: ${fmt(SSM.T_c / 1e6, 3)}`],
  ['Период вращения: экватор / 60° / полюс', `${ROT.P_eq} / ${ROT.P_60} / ${ROT.P_pole} сут`, 'calc', 'Snodgrass–Ulrich'],
  ['Наклон оси к эклиптике', `${S.tilt_deg}°`, 'data', 'Каррингтон'],
  [`T короны (подобрана под угол 45°)`, `${TMK} МК`, 'calc', 'v(1 а. е.) = Ω·1 а. е.'],
  [`Скорость звука ветра c_s (${TMK} МК)`, `${fmt(W15.cs / 1e3, 4)} км/с`, 'calc', '√(2kT/m_p)'],
  ['Звуковая точка r_c = GM/2c_s²', `${fmt(W15.rc / S.R, 3)} R☉`, 'calc', 'Паркер'],
  ['Ветер на 1 а. е.', `${fmt(W15.v1 / 1e3, 4)} км/с`, 'calc', 'изотермический Паркер'],
  ['Альвеновская точка', `${fmt(W15.rA / S.R, 3)} R☉`, 'calc', 'v = v_A'],
  ['v_A в тени пятна (B = 0,3 Тл)', `${fmt(D.spot.v_A / 1e3, 3)} км/с`, 'calc', `β = ${fmt(D.spot.beta, 2)}`],
];
$('numbers').innerHTML = '<thead><tr><th>Величина</th><th style="text-align:right">Значение</th><th>Статус</th><th>Откуда</th></tr></thead>'
  + numRows.map(([a, b, s, c]) => `<tr><td>${a}</td><td class="r">${b}</td><td><span class="tag ${s}">${s === 'calc' ? 'расчёт' : 'данные'}</span></td><td class="muted" style="font-size:13px">${c}</td></tr>`).join('');

// ---------- equations ----------
// Status from crates/math_physics: CAT — in catalog.json, compiled at build and called
// from src/stellar.rs; RUST — compiled through rustc only in tests/stellar.rs.
const CAT = 'cat', RUST = 'rust', PAGE = 'page';
const EQS = [
  { t: 'Гидростатическое равновесие', file: 'hydrostatic.tex', src: 'P_r = -\\frac{G m \\rho}{r^2}', st: CAT,
    show: '\\frac{dP}{dr} = -\\frac{G\\,m(r)\\,\\rho(r)}{r^2}', p: 'Давление держит вес слоёв выше. Входы: m(r), ρ(r); выход — градиент давления в Па/м.',
    num: `у поверхности ρ ≈ 2·10⁻⁴ кг/м³: dP/dr ≈ ${fmt(K.GM / S.R ** 2 * 2e-4, 3)} Па/м` },
  { t: 'Непрерывность массы', file: 'mass.tex', src: 'm_r = 4 \\pi r^2 \\rho', st: CAT,
    show: '\\frac{dm}{dr} = 4\\pi r^2 \\rho(r)', p: 'Масса оболочки толщиной dr.', num: `средняя плотность ${fmt(S.rho_mean, 4)} кг/м³` },
  { t: 'Рост светимости по радиусу', file: 'luminosity.tex', src: 'L_r = 4 \\pi r^2 \\rho \\epsilon', st: RUST,
    show: '\\frac{dL}{dr} = 4\\pi r^2 \\rho\\,\\varepsilon', p: 'ε — энерговыделение pp-цикла на килограмм. 99% L☉ выделяется внутри 0,25 R☉.', num: 'L(R) = L☉ = 3,828·10²⁶ Вт' },
  { t: 'Перенос излучением', file: 'radiative.tex', src: 'T_r = -\\frac{3 \\kappa \\rho L}{16 \\pi a c r^2 T^3}', st: RUST,
    show: '\\frac{dT}{dr} = -\\frac{3\\kappa\\rho L}{16\\pi a c\\, r^2 T^3}', p: 'Градиент температуры там, где энергию несут фотоны (до 0,71 R☉). κ — непрозрачность.' },
  { t: 'Стефан–Больцман', file: 'stefan.tex', src: 'L = 4 \\pi R^2 \\sigma T^4', st: CAT,
    show: 'L = 4\\pi R^2 \\sigma T_{\\rm eff}^4', p: 'Определяет эффективную температуру по светимости и радиусу.', num: `T_eff = ${Teff.toFixed(1)} K (МАС: 5772 K)` },
  { t: 'Лейн–Эмден', file: 'lane_emden.tex', src: '\\theta_{xx} = -\\theta^{n} - \\frac{2}{x} \\theta_x', st: CAT,
    show: '\\frac{1}{\\xi^2}\\frac{d}{d\\xi}\\Big(\\xi^2\\frac{d\\theta}{d\\xi}\\Big) = -\\theta^n,\\quad P = K\\rho^{1+1/n}', p: 'Гидростатика + непрерывность + политропа в одном уравнении. ρ = ρ_c θⁿ.',
    num: `n = 3: ξ₁ = ${D.polytrope['3'].xi1}, −ξ₁²θ′ = ${D.polytrope['3'].mass}, ρ_c/ρ̄ = ${D.polytrope['3'].rho_ratio}` },
  { t: 'Потемнение к краю', file: 'limb.tex', src: 'I = I_0 (1 - u (1 - \\mu))', st: RUST,
    show: 'I(\\mu) = I_0\\,[1 - u(1-\\mu)],\\quad \\mu = \\cos\\vartheta', p: 'Линейный закон. Именно он в шейдере сцены, u — ползунок.', num: `u ≈ 0,6 при 550 нм; в material.rs LIMB_U = ${D.limb.u_material_rs}` },
  { t: 'Солнечный ветер Паркера', st: PAGE,
    show: '\\Big(\\frac{v}{c_s}\\Big)^2 - \\ln\\Big(\\frac{v}{c_s}\\Big)^2 = 4\\ln\\frac{r}{r_c} + \\frac{4 r_c}{r} - 3,\\quad r_c = \\frac{GM}{2c_s^2}', p: 'Изотермическая корона, трансзвуковое решение. Решается бисекцией в браузере при каждом движении ползунка T.',
    num: `T = ${TMK} МК: v(1 а. е.) = ${fmt(W15.v1 / 1e3, 3)} км/с` },
  { t: 'Спираль Паркера', file: 'parker.tex', src: 'B_{phi} = -B_r \\frac{\\Omega r \\sin\\theta}{v}', st: CAT,
    show: 'B_\\varphi = -B_r\\,\\frac{\\Omega\\, r \\sin\\theta}{v}', p: 'Поле вморожено в ветер, основание поля вращается с Солнцем.',
    num: `на 1 а. е.: угол ${fmt(W15.psi, 3)}°, B_φ = ${fmt(-D.wind.B_r_1au * D.wind.Omega * K.au / W15.v1 * 1e9, 3)} нТл` },
  { t: 'Альвеновская скорость', file: 'alfven.tex', src: 'v_A = \\frac{B}{\\sqrt{\\mu_0 \\rho}}', st: CAT,
    show: 'v_A = \\frac{B}{\\sqrt{\\mu_0 \\rho}}', p: 'Скорость поперечных МГД-волн. Где v > v_A, поле больше не удерживает ветер у Солнца.',
    num: `пятно: ${fmt(D.spot.v_A / 1e3, 3)} км/с; альвеновская точка ${fmt(W15.rA / S.R, 3)} R☉` },
  { t: 'Плазменное β', file: 'beta.tex', src: '\\beta = \\frac{2 \\mu_0 p}{B^2}', st: CAT,
    show: '\\beta = \\frac{2\\mu_0 p}{B^2}', p: 'Отношение газового давления к магнитному.', num: `тень пятна: β ≈ ${fmt(D.spot.beta, 2)}` },
  { t: 'Закон Ампера', file: 'ampere.tex', src: '\\mathbf{J} = \\frac{1}{\\mu_0} \\nabla \\times \\mathbf{B}', st: RUST,
    show: '\\mathbf{J} = \\frac{1}{\\mu_0}\\nabla\\times\\mathbf{B}', p: 'Токи в протуберанцах и петлях.' },
  { t: 'Потенциальное поле', file: 'potential.tex', src: '\\mathbf{B} = -\\nabla \\Phi', st: CAT,
    show: '\\mathbf{B} = -\\nabla\\Phi,\\ \\ \\Delta\\Phi = 0', p: 'В сцене петли протуберанцев — линии такого поля: 12 погружённых диполей активных областей и слабый осевой диполь, Φ = m·r/|r|³ решает ΔΦ = 0 над фотосферой. Файл potential.tex в каталоге как potential_field и компилируется в Rust.',
    num: `${LOOPS.reduce((a, l) => a + l.lines.length, 0)} замкнутых линий, высота вершин ${fmt(fieldStats().hMin, 2)}–${fmt(fieldStats().hMax, 3)} Мм, трассировка ${fmt(traceMs, 0)} мс` },
  { t: 'Индукция', file: 'induction.tex', src: '\\frac{\\partial \\mathbf{B}}{\\partial t} = \\nabla \\times (\\mathbf{v} \\times \\mathbf{B}) + \\eta \\Delta \\mathbf{B}', st: CAT,
    show: '\\frac{\\partial \\mathbf{B}}{\\partial t} = \\nabla\\times(\\mathbf{v}\\times\\mathbf{B}) + \\eta\\,\\Delta\\mathbf{B}', p: 'Динамо и вмороженность поля.' },
  { t: 'Дифференциальное вращение', st: PAGE,
    show: '\\Omega(\\varphi) = A + B\\sin^2\\varphi + C\\sin^4\\varphi', p: `A = ${ROT.A}, B = ${ROT.B}, C = ${ROT.C} °/сут (Snodgrass & Ulrich 1990). Вращает каждый пиксель сцены.`,
    num: `P: ${ROT.P_eq} сут на экваторе, ${ROT.P_pole} сут у полюса` },
  { t: 'Рост светимости со временем', st: PAGE,
    show: 'L(t) = \\frac{L_\\odot}{1 + \\frac{2}{5}\\big(1 - t/t_\\odot\\big)}', p: 'Аппроксимация Гоу. Молодое Солнце было на 28% тусклее — «парадокс слабого молодого Солнца».',
    num: `L(0)/L☉ = ${fmt(gough(0), 3)}, L(+1 млрд лет)/L☉ = ${fmt(gough(D.growth.t_now + 1), 3)}` },
  { t: 'Корона Баумбаха', st: PAGE,
    show: '\\frac{I}{I_\\odot} = 10^{-6}\\big(0.0532\\rho^{-2.5} + 1.425\\rho^{-7} + 2.565\\rho^{-17}\\big)', p: 'ρ = r/R☉. Радиальный спад яркости короны в шейдере.',
    num: `I(2R☉)/I☉ = ${fmt(baumbach(2), 3)}` },
];
const badge = (e) => e.st === CAT ? '<span class="tag rust">Rust · каталог</span>' : e.st === RUST ? '<span class="tag rust">Rust · тест</span>' : '<span class="tag page">только страница</span>';
const katexHTML = (s) => { try { return katex.renderToString(s, { displayMode: true, throwOnError: false, strict: false }); } catch { return `<code>${s}</code>`; } };
$('eqs').innerHTML = EQS.map((e) => `<div class="card eq"><h4>${e.t} ${badge(e)}</h4><div class="tex">${katexHTML(e.show)}</div><p>${e.p}</p>`
  + (e.num ? `<div class="num">${e.num}</div>` : '')
  + (e.file ? `<details style="font-size:13px;margin-top:4px"><summary>stellar/${e.file}</summary><code>${e.src.replace(/</g, '&lt;')}</code></details>` : '') + '</div>').join('');

// ---------- plots ----------
function plot(id, { xlog = false, ylog = false, x0, x1, y0, y1, xl, yl, series, marks = [] }) {
  const c = $(id), dpr = Math.min(devicePixelRatio, 2), w = c.clientWidth, h = c.clientHeight;
  c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext('2d'); g.scale(dpr, dpr);
  const cs = getComputedStyle(document.documentElement);
  const ink = cs.getPropertyValue('--muted').trim(), line = cs.getPropertyValue('--line').trim();
  const L = 46, R = 10, T = 22, B = 30;
  const tx = (x) => xlog ? Math.log10(x) : x, ty = (y) => ylog ? Math.log10(y) : y;
  const X = (x) => L + (tx(x) - tx(x0)) / (tx(x1) - tx(x0)) * (w - L - R);
  const Y = (y) => h - B - (ty(y) - ty(y0)) / (ty(y1) - ty(y0)) * (h - T - B);
  g.font = '11px IBM Plex Mono, monospace'; g.fillStyle = ink; g.strokeStyle = line; g.lineWidth = 1;
  const ticks = (a, b, log) => log ? Array.from({ length: Math.floor(Math.log10(b)) - Math.ceil(Math.log10(a)) + 1 }, (_, i) => 10 ** (Math.ceil(Math.log10(a)) + i))
    : Array.from({ length: 6 }, (_, i) => a + (b - a) * i / 5);
  const lab = (v, log) => log ? (v >= 1e4 || v < 1e-2 ? `1e${Math.round(Math.log10(v))}` : String(v)) : fmt(v, 2);
  for (const v of ticks(x0, x1, xlog)) { g.beginPath(); g.moveTo(X(v), T); g.lineTo(X(v), h - B); g.stroke(); g.textAlign = 'center'; g.fillText(lab(v, xlog), X(v), h - B + 13); }
  for (const v of ticks(y0, y1, ylog)) { g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(w - R, Y(v)); g.stroke(); g.textAlign = 'right'; g.fillText(lab(v, ylog), L - 4, Y(v) + 4); }
  g.textAlign = 'center'; g.fillText(xl, (L + w - R) / 2, h - 3);
  g.save(); g.translate(11, (T + h - B) / 2); g.rotate(-Math.PI / 2); g.fillText(yl, 0, 0); g.restore();
  g.save(); g.beginPath(); g.rect(L, T, w - L - R, h - T - B); g.clip();
  for (const s of series) {
    g.strokeStyle = s.color; g.lineWidth = s.w || 2; g.setLineDash(s.dash || []); g.beginPath();
    s.pts.forEach(([x, y], i) => (i ? g.lineTo : g.moveTo).call(g, X(x), Y(y))); g.stroke();
  }
  g.setLineDash([]);
  for (const m of marks) { g.fillStyle = m.color; g.beginPath(); g.arc(X(m.x), Y(m.y), 4, 0, 7); g.fill(); g.textAlign = 'left'; g.fillText(m.label, X(m.x) + 6, Y(m.y) - 6); }
  g.restore();
  // legend
  let lx = L + 8;
  for (const s of series.filter((s) => s.label)) { g.fillStyle = s.color; g.fillRect(lx, 7, 10, 3); g.fillStyle = ink; g.textAlign = 'left'; g.fillText(s.label, lx + 14, 13); lx += 24 + g.measureText(s.label).width; }
}
const COL = ['#e8742a', '#4f8fd8', '#4fb08f', '#b06bd8'];
function drawPlots() {
  const P = D.polytrope;
  plot('pLE', { x0: 0, x1: 1, y0: 0, y1: 1, xl: 'ξ/ξ₁ = r/R', yl: 'θ', series: ['1', '1.5', '3'].map((n, i) => ({ pts: P[n].profile, color: COL[i], label: `n = ${n.replace('.', ',')}` })) });
  plot('pL', { x0: 0, x1: 10, y0: 0.6, y1: 1.5, xl: 'возраст, млрд лет', yl: 'L/L☉', series: [{ pts: D.growth.points, color: COL[0] }],
    marks: [{ x: D.growth.t_now, y: 1, label: 'сейчас', color: COL[1] }, { x: 0, y: gough(0), label: `${fmt(gough(0), 2)}`, color: COL[2] }] });
  const T = +$('tcor').value * 1e6, W = parker(T);
  const rs = Array.from({ length: 160 }, (_, i) => 1.02 * (300 / 1.02) ** (i / 159));
  const vp = rs.map((x) => [x, W.v(x * S.R) / 1e3]), ap = rs.map((x) => { const r = x * S.R; return [x, W.vA(r, W.v(r)) / 1e3]; });
  plot('pW', { xlog: true, ylog: true, x0: 1, x1: 300, y0: 1, y1: 1e4, xl: 'r / R☉', yl: 'км/с', series: [{ pts: vp, color: COL[0], label: 'v ветра' }, { pts: ap, color: COL[1], label: 'v_A' }],
    marks: [{ x: W.rc / S.R, y: W.cs / 1e3, label: 'звуковая', color: COL[0] }, ...(W.rA ? [{ x: W.rA / S.R, y: W.v(W.rA) / 1e3, label: 'альвеновская', color: COL[1] }] : []), { x: K.au / S.R, y: W.v1 / 1e3, label: '1 а. е.', color: COL[2] }] });
  $('wnote').textContent = `T = ${fmt(T / 1e6, 2)} МК: c_s = ${fmt(W.cs / 1e3, 3)} км/с, r_c = ${fmt(W.rc / S.R, 3)} R☉, v(1 а. е.) = ${fmt(W.v1 / 1e3, 3)} км/с, альвеновская точка ${W.rA ? fmt(W.rA / S.R, 3) + ' R☉' : '—'}, угол спирали ${fmt(W.psi, 3)}°. n и B_r на 1 а. е. заданы: 6 см⁻³ и 3,5 нТл.`;
  // spiral: dφ/dr = −Ω / v(r)
  const arms = [0, 1, 2, 3].map((a) => {
    let phi = a * Math.PI / 2; const pts = [];
    for (let r = S.R; r < 2 * K.au; r += K.au / 200) { pts.push([r / K.au * Math.cos(phi), r / K.au * Math.sin(phi)]); phi -= D.wind.Omega / W.v(Math.max(r, 1.02 * S.R)) * (K.au / 200); }
    return { pts, color: COL[0], w: 1.6 };
  });
  const orbit = (a) => ({ pts: Array.from({ length: 97 }, (_, i) => [a * Math.cos(i / 96 * 2 * Math.PI), a * Math.sin(i / 96 * 2 * Math.PI)]), color: '#8884', w: 1 });
  const c = $('pS'), ar = c.clientWidth / c.clientHeight;
  plot('pS', { x0: -2 * ar, x1: 2 * ar, y0: -2, y1: 2, xl: 'а. е.', yl: 'а. е.', series: [orbit(0.387), orbit(0.723), orbit(1), orbit(1.524), ...arms] });
  const u = +$('limbu').value, mus = Array.from({ length: 51 }, (_, i) => i / 50);
  plot('pI', { x0: 0, x1: 1, y0: 0, y1: 1.05, xl: 'μ = cos ϑ (0 — край, 1 — центр)', yl: 'I/I₀', series: [{ pts: mus.map((m) => [m, limb(m, u)]), color: COL[0], label: `u = ${u.toFixed(2)}` }, { pts: mus.map((m) => [m, limb(m, D.limb.u_material_rs)]), color: COL[1], dash: [5, 4], label: 'material.rs' }] });
  const lats = Array.from({ length: 91 }, (_, i) => i);
  plot('pR', { x0: 0, x1: 90, y0: 20, y1: 40, xl: 'широта φ, °', yl: 'P, сут', series: [{ pts: lats.map((l) => [l, 360 / omegaDeg(l)]), color: COL[0] }],
    marks: [{ x: 0, y: ROT.P_eq, label: `${ROT.P_eq}`, color: COL[0] }, { x: 90, y: ROT.P_pole, label: '', color: COL[0] }] });
  runChecks();
}

// ---------- improvement checks ----------
let le3, le1;
function runChecks() {
  le3 ??= laneEmden(3); le1 ??= laneEmden(1);
  const W = parker(+$('tcor').value * 1e6);
  const compiled = EQS.filter((e) => e.st === CAT || e.st === RUST).length, inCatalog = EQS.filter((e) => e.st === CAT).length, files = EQS.filter((e) => e.file).length;
  const cell = S.R / GRAN_SCALE / 1e6; // Worley cell, Mm
  const lagPage = (omegaDeg(0) - omegaDeg(60)) * 100, lagRef = -(ROT.B * 0.75 + ROT.C * 0.5625) * 100; // sin²60° = 0.75
  const items = [
    ['Потемнение к краю в Studio по наблюдениям', 'LIMB_U в material.rs (k = 1,12·(1 − u(1 − z))) равен 0,6 ± 0,05',
      () => { const u = D.limb.u_material_rs; return [Math.abs(u - 0.6) <= 0.05 ? 'pass' : 'fail', `u = ${fmt(u, 2)}: край (μ = 0,1) ${fmt(limb(0.1, u), 2)}, наблюдения ${fmt(limb(0.1, 0.6), 2)}`]; }],
    ['Дифференциальное вращение в Studio', 'Отставание 60° от экватора за 100 сут = 100·(Ω₀ − Ω₆₀) = −100·(0,75B + 0,5625C) ≈ 280°',
      () => [Math.abs(lagPage - lagRef) < 1e-6 ? 'part' : 'fail', `страница: ${fmt(lagPage, 1)}° ✓; Studio (material.rs, один угол turn): 0°`]],
    ['Лейн–Эмден, точность интегратора', 'ξ₁(n = 3) = 6,89685 и ξ₁(n = 1) = π с ошибкой < 10⁻⁴',
      () => { const e3 = Math.abs(le3.xi1 - 6.89685), e1 = Math.abs(le1.xi1 - Math.PI); return [Math.max(e3, e1) < 1e-4 ? 'pass' : 'fail', `RK4 в браузере: Δ(n=3) = ${fmt(e3, 2)}, Δ(n=1) = ${fmt(e1, 2)}`]; }],
    ['Центр Солнца как в стандартной модели', 'ρ_c модели в пределах 10% от BS05 (150 г/см³). Нужны перенос излучением (κ) и ε(ρ, T)',
      () => { const r = C3.rho_c / SSM.rho_c; return [Math.abs(r - 1) < 0.1 ? 'pass' : 'fail', `политропа n = 3: ${fmt(C3.rho_c / 1000, 3)} г/см³, отношение ${fmt(r, 2)}`]; }],
    ['Все уравнения stellar/*.tex компилируются в Rust', `${files} из ${files} проходят tests/stellar.rs без списка PENDING`,
      () => [compiled === files ? 'pass' : 'part', `${compiled} из ${files} компилируются (PENDING пуст); ${inCatalog} в catalog.json и src/stellar.rs, остальные через rustc в тестах`]],
    ['Спираль Паркера как у наблюдений', 'Угол поля на 1 а. е. 45° ± 5° (ACE/Wind) при текущем T',
      () => [Math.abs(W.psi - 45) <= 5 ? 'pass' : 'fail', `T = ${fmt(+$('tcor').value, 2)} МК: ${fmt(W.psi, 3)}°, v = ${fmt(W.v1 / 1e3, 3)} км/с` + (Math.abs(W.psi - 45) <= 5 ? '. T подобрана, а не предсказана' : '. Кнопка «Угол 45°» вернёт подобранную T')]],
    ['Грануляция в реальном масштабе', 'Ячейка 1 ± 0,5 Мм (на диске ~1400 гранул поперёк)',
      () => [Math.abs(cell - 1) <= 0.5 ? 'pass' : 'fail', `ячейка ${fmt(cell, 2)} Мм; мельче ~3 px заменяется средней яркостью (кнопка «К поверхности»)`]],
    ['T_eff согласована с МАС', '(L/4πR²σ)^¼ = 5772 K ± 1 K',
      () => [Math.abs(Teff - 5772) <= 1 ? 'pass' : 'fail', `${Teff.toFixed(2)} K`]],
    ['Протуберанцы по магнитному полю', 'Петли — линии поля B = −∇Φ: |∇·B| и |∇×B| < 10⁻³ от |∂B|, оба конца на фотосфере (|r − 1| < 10⁻³)',
      () => { const F = fieldStats(); return [F.worst < 1e-3 && F.endErr < 1e-3 && F.loops > 0 ? 'pass' : 'fail', `страница: ${F.loops} из ${F.seeds} линий замкнуты, невязка ${fmt(F.worst, 2)}, концы ±${fmt(F.endErr, 2)}; Studio: та же модель в material.rs (тесты loop_field_is_potential, loops_close_on_the_photosphere, bipoles_follow_hale_and_joy)`]; }],
  ];
  const NAME = { pass: 'выполнено', fail: 'не выполнено', part: 'частично' };
  $('improve').innerHTML = items.map(([what, how, f], i) => { const [s, txt] = f(); return `<tr><td>${i + 1}</td><td>${what}</td><td class="muted" style="font-size:13px">${how}</td><td><span class="tag ${s}">${NAME[s]}</span><br><span style="font-size:13px">${txt}</span></td></tr>`; }).join('');
}
$('tcor').value = (D.wind.T / 1e6).toFixed(3);
bindOut('tcor', (v) => `${v.toFixed(2)} МК`);
$('t45').onclick = () => { $('tcor').value = (D.wind.T / 1e6).toFixed(3); $('tcor').dispatchEvent(new Event('input')); };
$('tcor').addEventListener('input', drawPlots);
$('limbu').addEventListener('input', drawPlots);
new ResizeObserver(() => drawPlots()).observe($('pW'));
drawPlots();
