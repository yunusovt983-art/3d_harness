// Марс: эфемериды от контрольных точек nbody.rs (Йошида-6), вращение IAU 2009, сезон Ls,
// полярные шапки, небо с однократным рассеянием на пыли, Фобос и Деймос, перелёт Хомана.
// Единицы сцены: радиус Марса = 1; эклиптика J2000 → three (x, z, −y).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as E from './planet-data/ephem.js';

const $ = id => document.getElementById(id);
const H = 1 / 128, EVERY = 8, SAMPLE = H * EVERY;
let A, P;
const toThree = (v, out = new THREE.Vector3()) => out.set(v[0], v[2], -v[1]);
const MARS = 3, EARTH_SYS = 2, PHOBOS = 10, DEIMOS = 11;

// ---------- ephemeris: one integrated year per anchor ----------
// Heliocentric Mars and Earth-system every 1/16 day; Phobos and Deimos (marocentric) every step.
const cache = new Map();
function yearTrack(year) {
  if (cache.has(year)) return cache.get(year);
  const bodies = [{ p: A.pos(year, 8), v: A.vel(year, 8), gm: A.GM[8] }];
  for (const k of [0, 1, 2, 4, 5, 6, 7]) { const s = A.system(year, k); bodies.push({ p: s.p, v: s.v, gm: s.gm }); }
  const iEarth = 3, iM = bodies.length;
  for (const b of [MARS, PHOBOS, DEIMOS]) bodies.push({ p: A.pos(year, b), v: A.vel(year, b), gm: A.GM[b] });
  const axis = marsPole(year * E.YEAR), jr2 = P.j2 * (P.equatorial_km / E.AU) ** 2;
  const steps = Math.round(E.YEAR / H), n = steps / EVERY + 1;
  const helio = new Float64Array(12 * n), moons = new Float64Array(12 * (steps + 1));
  const t0 = performance.now();
  const end = E.integrate(bodies, H, steps, (x, a) => {
    E.j2Pair(x, a, iM, iM + 1, axis, jr2, A.GM[MARS], A.GM[PHOBOS]);
    E.j2Pair(x, a, iM, iM + 2, axis, jr2, A.GM[MARS], A.GM[DEIMOS]);
  }, (s, p, v) => {
    for (let m = 0; m < 2; m++) for (let j = 0; j < 3; j++) {
      moons[12 * s + 6 * m + j] = p[3 * (iM + 1 + m) + j] - p[3 * iM + j];
      moons[12 * s + 6 * m + 3 + j] = v[3 * (iM + 1 + m) + j] - v[3 * iM + j];
    }
    if (s % EVERY) return;
    const k = 12 * (s / EVERY);
    for (let j = 0; j < 3; j++) {
      helio[k + j] = p[3 * iM + j] - p[j]; helio[k + 3 + j] = v[3 * iM + j] - v[j];
      helio[k + 6 + j] = p[3 * iEarth + j] - p[j]; helio[k + 9 + j] = v[3 * iEarth + j] - v[j];
    }
  }, 1);
  const rel = (k, b) => E.len(E.add([0, 1, 2].map(j => end.p[3 * k + j] - end.p[3 * iM + j]), E.add(A.pos(year + 1, b), A.pos(year + 1, MARS), -1), -1)) * E.AU;
  const t = { year, t0: year * E.YEAR, n, helio, moons, steps, ms: performance.now() - t0,
    phobosKm: rel(iM + 1, PHOBOS), deimosKm: rel(iM + 2, DEIMOS),
    marsKm: E.len(E.add([0, 1, 2].map(j => end.p[3 * iM + j]), A.pos(year + 1, MARS), -1)) * E.AU };
  cache.set(year, t);
  return t;
}
const LIMIT = E.YEARS - 1;
const clampYear = d => Math.max(-E.YEARS, Math.min(LIMIT, Math.floor(d / E.YEAR)));
function interp(arr, stride, off, i, u, h) {
  const a = stride * i + off, b = stride * (i + 1) + off;
  return E.hermite([arr[a], arr[a + 1], arr[a + 2]], [arr[a + 3], arr[a + 4], arr[a + 5]], [arr[b], arr[b + 1], arr[b + 2]], [arr[b + 3], arr[b + 4], arr[b + 5]], u, h);
}
// Heliocentric Mars, heliocentric Earth (system barycentre), marocentric Phobos and Deimos (au).
function stateAt(d) {
  const t = yearTrack(clampYear(d));
  const x = Math.max(0, Math.min((d - t.t0) / SAMPLE, t.n - 1.000001)), i = Math.floor(x), u = x - i;
  const y = Math.max(0, Math.min((d - t.t0) / H, t.steps - 0.000001)), k = Math.floor(y), w = y - k;
  return { mars: interp(t.helio, 12, 0, i, u, SAMPLE), earth: interp(t.helio, 12, 6, i, u, SAMPLE),
    phobos: interp(t.moons, 12, 0, k, w, H), deimos: interp(t.moons, 12, 6, k, w, H) };
}

// ---------- rotation ----------
function marsFrame(d) {
  const T = d / 36525, r = P.iau_2009;
  return E.bodyFrame(r.ra0 + r.ra1 * T, r.dec0 + r.dec1 * T, r.w0 + r.w1 * d);
}
function marsPole(d) { return marsFrame(d).Z; }
// Season: Ls from the vernal equinox of Mars (Sun crosses the equator northward).
function season(d, s = stateAt(d)) {
  const F = marsFrame(d), p = F.Z;
  const r = s.mars, sun = E.unit(E.scale(r, -1));
  const t = yearTrack(clampYear(d));
  const x = Math.max(0, Math.min(Math.round((d - t.t0) / SAMPLE), t.n - 1));
  const v = [t.helio[12 * x + 3], t.helio[12 * x + 4], t.helio[12 * x + 5]];
  const h = E.unit(E.cross(r, v));
  const eq = E.unit(E.cross(p, h));
  let Ls = Math.atan2(E.dot(E.cross(eq, sun), h), E.dot(eq, sun)) / E.D2R;
  if (Ls < 0) Ls += 360;
  const obliquity = Math.acos(E.dot(p, h)) / E.D2R;
  return { Ls, decl: Math.asin(E.dot(p, sun)) / E.D2R, obliquity, sunLon: E.lonLat(F, sun)[0], F, sunDir: sun };
}
const SEASONS = ['весна', 'лето', 'осень', 'зима'];
const seasonName = Ls => `север: ${SEASONS[Math.floor(Ls / 90) % 4]}, юг: ${SEASONS[(Math.floor(Ls / 90) + 2) % 4]}`;
// Seasonal CO₂ cap edges (latitude, deg) as smooth functions of Ls: stylization of observed recession.
const capNorth = Ls => 68.5 + 13.5 * Math.cos((Ls - 120) * E.D2R);
const capSouth = Ls => -(68 - 16 * Math.cos((Ls - 150) * E.D2R));

function orient(mesh, F, s) {
  const x = toThree(F.X), y = toThree(F.Z), z = toThree(F.Y).negate();
  mesh.matrix.makeBasis(x, y, z).setPosition(mesh.position).multiply(new THREE.Matrix4().makeScale(...s));
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldNeedsUpdate = true;
}

// ---------- scene ----------
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.001, 1e6);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.minDistance = 1.3; controls.maxDistance = 200;
{
  const g = new THREE.BufferGeometry(), n = 4000, pos = new Float32Array(3 * n);
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const z = 2 * rnd() - 1, f = 2 * Math.PI * rnd(), r = Math.sqrt(1 - z * z);
    pos.set([r * Math.cos(f) * 5e4, z * 5e4, r * Math.sin(f) * 5e4], 3 * i);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xbbbbcc, size: 1.2, sizeAttenuation: false })));
}
const marsMat = new THREE.ShaderMaterial({
  uniforms: { map: { value: null }, sunDir: { value: new THREE.Vector3(1, 0, 0) }, capN: { value: 80 }, capS: { value: -80 }, caps: { value: 1 } },
  vertexShader: `varying vec3 vN; varying vec3 vP; varying vec2 vUv; varying vec3 vL;
    void main(){ vUv = uv; vL = normalize(normal); vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz;
      vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform sampler2D map; uniform vec3 sunDir; uniform float capN, capS, caps;
    varying vec3 vN; varying vec3 vP; varying vec2 vUv; varying vec3 vL;
    void main(){
      vec3 n = normalize(vN), v = normalize(cameraPosition - vP);
      float mu0 = dot(n, sunDir), mu = max(dot(n, v), 1e-3);
      float k = 0.9;                                                   // Minnaert limb darkening
      float lit = mu0 > 0. ? pow(mu0, k) * pow(mu, k - 1.) : 0.;
      vec3 c = texture2D(map, vUv).rgb;
      float lat = degrees(asin(clamp(vL.y, -1., 1.)));
      float lon = atan(-vL.z, vL.x);
      float wob = 1.6 * sin(3. * lon) + 1.1 * sin(7. * lon + 1.3) + 0.7 * sin(13. * lon + 0.4);   // ragged edge (stylization)
      float ice = smoothstep(capN - 1.5, capN + 1.5, lat + wob) + smoothstep(-capS - 1.5, -capS + 1.5, -lat + wob);
      c = mix(c, vec3(0.93, 0.92, 0.9), clamp(ice, 0., 1.) * 0.85 * caps);
      gl_FragColor = vec4(c * (0.015 + 1.05 * lit), 1.);
      #include <colorspace_fragment>
    }`,
});
const mars = new THREE.Mesh(new THREE.SphereGeometry(1, 160, 80), marsMat);
scene.add(mars);
// Limb haze: same HG laws as the sky panel, shell height ×10 (stylization).
const atmMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { sunDir: { value: new THREE.Vector3(1, 0, 0) }, omega: { value: new THREE.Vector3() }, g: { value: new THREE.Vector3() }, tau: { value: 0.5 } },
  vertexShader: `varying vec3 vN; varying vec3 vP;
    void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
      gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform vec3 sunDir, omega, g; uniform float tau;
    varying vec3 vN; varying vec3 vP;
    vec3 hg(float c){ vec3 g2 = g * g; return (1. - g2) / pow(1. + g2 - 2. * g * c, vec3(1.5)); }
    void main(){
      vec3 n = normalize(vN), v = normalize(vP - cameraPosition);
      float mu = abs(dot(n, v));
      float path = min(1. / max(mu, 0.04), 18.) * smoothstep(0.0, 0.35, 1. - mu);   // grazing rays are long
      float day = smoothstep(-0.25, 0.25, dot(n, sunDir));
      float cosT = dot(v, sunDir);
      vec3 col = omega * hg(cosT) * (1. - exp(-tau * 0.06 * path)) * day * 0.6;
      gl_FragColor = vec4(col, 1.);
      #include <colorspace_fragment>
    }`,
});
const atm = new THREE.Mesh(new THREE.SphereGeometry(1.032, 128, 64), atmMat);
scene.add(atm);
// Moons: tri-axial ellipsoids with procedural craters (stylization).
function moonMesh(seed) {
  const geo = new THREE.SphereGeometry(1, 64, 32), p = geo.attributes.position;
  let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const craters = Array.from({ length: 28 }, () => { const z = 2 * rnd() - 1, f = 2 * Math.PI * rnd(), r = Math.sqrt(1 - z * z);
    return [new THREE.Vector3(r * Math.cos(f), z, r * Math.sin(f)), 0.1 + 0.35 * rnd() ** 2]; });
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let h = 0;
    for (const [c, r] of craters) { const d = v.distanceTo(c) / r; if (d < 1.3) h += d < 1 ? -0.12 * r * (1 - d * d) : 0.05 * r * (1.3 - d) / 0.3; }
    v.multiplyScalar(1 + h); p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x5a524b }));
}
const sunLight = new THREE.DirectionalLight(0xffffff, 2.2);
scene.add(sunLight, sunLight.target, new THREE.AmbientLight(0x404050, 0.08));
const moonObjs = [moonMesh(5), moonMesh(9)];
moonObjs.forEach(m => scene.add(m));
const orbitLines = [0, 1].map(() => { const l = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xc9a27a, transparent: true, opacity: 0.55 })); scene.add(l); return l; });
const sunLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffd36a }));
scene.add(sunLine);

// ---------- state ----------
let sim = E.dayOf(Date.now()), playing = false, mode = 'mars', orbitAt = NaN;
const fmt = (x, p = 1) => x.toFixed(p).replace('.', ',');

function update() {
  const s = stateAt(sim), z = season(sim, s), F = z.F;
  const ms = Number($('mscale').value); $('msOut').textContent = ms;
  const sunDir = toThree(z.sunDir);
  marsMat.uniforms.sunDir.value.copy(sunDir);
  marsMat.uniforms.capN.value = capNorth(z.Ls); marsMat.uniforms.capS.value = capSouth(z.Ls);
  marsMat.uniforms.caps.value = $('caps').checked ? 1 : 0;
  atmMat.uniforms.sunDir.value.copy(sunDir);
  atm.visible = $('atm').checked;
  orient(mars, F, [1, 1, 1]);
  sunLight.position.copy(sunDir).multiplyScalar(100); sunLight.target.position.set(0, 0, 0);
  const kmU = 1 / P.radius_km;
  [s.phobos, s.deimos].forEach((r, m) => {
    const o = moonObjs[m], cfg = P.moons[m];
    o.position.copy(toThree(E.scale(r, E.AU * kmU)));
    // Tidal lock: long axis to Mars, short axis along the orbit normal.
    const t = yearTrack(clampYear(sim)), k = Math.max(0, Math.min(Math.round((sim - t.t0) / H), t.steps));
    const vel = [t.moons[12 * k + 6 * m + 3], t.moons[12 * k + 6 * m + 4], t.moons[12 * k + 6 * m + 5]];
    const X = E.unit(E.scale(r, -1)), Zn = E.unit(E.cross(r, vel)), Y = E.cross(Zn, X);
    const [a, b, c] = cfg.radii_km.map(q => q * kmU * ms);
    o.matrix.makeBasis(toThree(X), toThree(Zn), toThree(Y).negate()).setPosition(o.position).multiply(new THREE.Matrix4().makeScale(a, c, b));
    o.matrixAutoUpdate = false; o.matrixWorldNeedsUpdate = true;
  });
  if (!(Math.abs(sim - orbitAt) < 0.05)) {
    orbitAt = sim;
    [[0.33, 'phobos'], [1.27, 'deimos']].forEach(([per, key], m) => {
      const pts = [];
      for (let q = 0; q <= 160; q++) pts.push(toThree(E.scale(stateAt(sim + per * q / 160)[key], E.AU * kmU)));
      orbitLines[m].geometry.dispose(); orbitLines[m].geometry = new THREE.BufferGeometry().setFromPoints(pts);
    });
  }
  orbitLines.forEach(l => l.visible = $('orbits').checked);
  sunLine.geometry.dispose();
  sunLine.geometry = new THREE.BufferGeometry().setFromPoints([sunDir.clone().multiplyScalar(1.1), sunDir.clone().multiplyScalar(9)]);
  if (mode === 'sun') {
    camera.position.copy(sunDir).multiplyScalar(4.2);
    camera.lookAt(0, 0, 0);
  }
  const rS = E.len(s.mars), dE = E.len(E.add(s.mars, s.earth, -1));
  const subLon = ((z.sunLon % 360) + 360) % 360;
  const ph = E.len(s.phobos) * E.AU, de = E.len(s.deimos) * E.AU;
  $('hud').innerHTML =
    `<b>${E.iso(sim)}</b> (TDB)<br>` +
    `Ls = <b>${fmt(z.Ls)}°</b> — ${seasonName(z.Ls)}<br>` +
    `Подсолнечная точка: ${fmt(z.decl)}° ш., ${fmt(subLon)}° в. д.; наклон оси к орбите <b>${fmt(z.obliquity, 2)}°</b><br>` +
    `До Солнца ${fmt(rS, 3)} а. е. · до Земли ${fmt(dE, 3)} а. е. (свет ${fmt(dE * E.AU / 299792.458 / 60)} мин)<br>` +
    `Фобос ${Math.round(ph).toLocaleString('ru-RU')} км · Деймос ${Math.round(de).toLocaleString('ru-RU')} км от центра<br>` +
    `Шапки (стилизация): север от ${fmt(capNorth(z.Ls), 0)}°, юг от ${fmt(-capSouth(z.Ls), 0)}° ю. ш.` +
    (ms > 1 ? `<br><span style="color:#ffd9a0">спутники увеличены ×${ms}</span>` : '');
  return { s, z };
}

function setMode(m) {
  mode = m;
  document.querySelectorAll('#modes button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  controls.enabled = m !== 'sun';
  const z = season(sim);
  const sunDir = toThree(z.sunDir), up = toThree(z.F.Z);
  const side = new THREE.Vector3().crossVectors(up, sunDir).normalize();
  if (m === 'mars') camera.position.copy(sunDir).multiplyScalar(-0.4).addScaledVector(side, 4.4).addScaledVector(up, 1.3);
  if (m === 'moons') camera.position.copy(up).multiplyScalar(13).addScaledVector(sunDir, 5);
  camera.up.set(0, 1, 0);
  controls.target.set(0, 0, 0);
  camera.lookAt(0, 0, 0);
  controls.update();
}

// ---------- UI ----------
const pad = n => String(n).padStart(2, '0');
function syncDate() {
  const t = E.dateOf(sim);
  $('date').value = `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
}
const MIN = -E.YEARS * E.YEAR + 1, MAX = (LIMIT + 1) * E.YEAR - 2;
const setSim = d => { sim = Math.max(MIN, Math.min(MAX, d)); syncDate(); };
const SOL = 88775.244 / 86400;
$('date').onchange = () => { const ms = Date.parse($('date').value + ':00Z'); if (!Number.isNaN(ms)) setSim(E.dayOf(ms)); };
$('now').onclick = () => setSim(E.dayOf(Date.now()));
$('back').onclick = () => setSim(sim - SOL);
$('fwd').onclick = () => setSim(sim + SOL);
$('play').onclick = () => { playing = !playing; $('play').textContent = playing ? '❚❚ Пауза' : '▶ Пуск'; $('play').classList.toggle('on', playing); };
document.querySelectorAll('#modes button').forEach(b => b.onclick = () => setMode(b.dataset.mode));
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe($('stage'));

// ---------- sky ----------
function drawSky() {
  const D = P.dust, el = Number($('sunEl').value), tau = Number($('tau').value);
  $('sunElOut').textContent = fmt(el, 1) + '°'; $('tauOut').textContent = fmt(tau, 2);
  const cv = $('sky'), W = cv.width, Hh = cv.height, g = cv.getContext('2d'), img = g.createImageData(W, Hh);
  const RH = P.radius_km / D.scale_height_km;
  const airmass = cz => Math.sqrt((RH * cz) ** 2 + 2 * RH + 1) - RH * cz;
  const az0 = -110, az1 = 110, el0 = -8, el1 = 60;
  const sz = (90 - el) * E.D2R, sv = [0, Math.cos(el * E.D2R), Math.sin(el * E.D2R)];   // (east, north=toward sun, up)
  const m0 = airmass(Math.cos(sz));
  const tauD = D.tau_ratio.map(r => r * tau), tauR = D.lambda_nm.map(l => D.rayleigh_tau_550 * (550 / l) ** 4);
  const hg = (c, gg) => (1 - gg * gg) / Math.pow(1 + gg * gg - 2 * gg * c, 1.5);
  const buf = new Float32Array(W * Hh * 3);
  const sunUp = el > -0.3;
  for (let y = 0; y < Hh; y++) {
    const e = (el1 - (el1 - el0) * (y + 0.5) / Hh) * E.D2R;
    for (let x = 0; x < W; x++) {
      const a = (az0 + (az1 - az0) * (x + 0.5) / W) * E.D2R;
      const k = 3 * (y * W + x);
      if (e < 0) {   // ground: lit by the attenuated Sun plus diffuse sky (ochre albedo)
        const alb = [0.32, 0.2, 0.12];
        for (let c = 0; c < 3; c++) {
          const t = tauD[c] + tauR[c];
          const direct = sunUp ? Math.max(Math.sin(el * E.D2R), 0) * Math.exp(-t * m0) : 0;
          const diffuse = 0.25 * (1 - Math.exp(-t)) * Math.max(Math.sin((el + 3) * E.D2R), 0) * D.omega[c];
          buf[k + c] = alb[c] * (direct + diffuse) / Math.PI * (0.85 + 0.15 * Math.cos(a)) * (1 - 0.4 * Math.min(1, -e / 0.14));
        }
        continue;
      }
      const vv = [Math.cos(e) * Math.sin(a), Math.cos(e) * Math.cos(a), Math.sin(e)];
      const cosT = vv[0] * sv[0] + vv[1] * sv[1] + vv[2] * sv[2];
      const m = airmass(Math.sin(e));
      for (let c = 0; c < 3; c++) {
        const t = tauD[c] + tauR[c];
        const phase = (D.omega[c] * tauD[c] * hg(cosT, D.g[c]) + tauR[c] * 0.75 * (1 + cosT * cosT)) / t;
        const geom = Math.abs(m - m0) < 1e-6 ? t * m * Math.exp(-t * m) : m * (Math.exp(-t * m0) - Math.exp(-t * m)) / (m - m0);
        let I = phase * geom / (4 * Math.PI);
        // Multiple scattering: crude isotropic term (stylization), fades after sunset.
        I += 0.06 * D.omega[c] ** 4 * (1 - Math.exp(-t)) * Math.max(Math.sin((el + 4) * E.D2R), 0);
        buf[k + c] = I;
      }
      // Sun disc (0.35°): transmitted beam.
      if (Math.acos(Math.min(1, cosT)) < 0.18 * E.D2R && sunUp) for (let c = 0; c < 3; c++) buf[k + c] += 60 * Math.exp(-(tauD[c] + tauR[c]) * m0);
    }
  }
  // Exposure from the bright sky away from the disc (camera auto exposure).
  const lum = [];
  for (let i = 0; i < W * Hh; i += 7) lum.push(0.3 * buf[3 * i] + 0.59 * buf[3 * i + 1] + 0.11 * buf[3 * i + 2]);
  lum.sort((p, q) => p - q);
  // Reinhard on luminance: keeps the colour ratio (blue aureole) where the sky is bright.
  const ex = 1.1 / Math.max(lum[Math.floor(lum.length * 0.97)], 1e-6);
  for (let i = 0; i < W * Hh; i++) {
    const L = 0.3 * buf[3 * i] + 0.59 * buf[3 * i + 1] + 0.11 * buf[3 * i + 2], f = ex / (1 + ex * L);
    for (let c = 0; c < 3; c++) img.data[4 * i + c] = 255 * Math.pow(Math.min(1, buf[3 * i + c] * f), 1 / 2.2);
  }
  for (let i = 0; i < W * Hh; i++) img.data[4 * i + 3] = 255;
  g.putImageData(img, 0, 0);
  g.fillStyle = '#fff'; g.font = '13px IBM Plex Mono, monospace'; g.textAlign = 'center';
  const yH = Hh * el1 / (el1 - el0);
  g.globalAlpha = 0.6; g.fillRect(0, yH, W, 1); g.globalAlpha = 1;
  for (const az of [-90, -45, 0, 45, 90]) g.fillText((az ? (az > 0 ? '+' : '−') + Math.abs(az) + '°' : 'Солнце'), W * (az - az0) / (az1 - az0), Hh - 10);
  g.textAlign = 'left';
  g.fillText(`τ = ${fmt(tau, 2)}, Солнце ${fmt(el, 1)}°, экспозиция авто`, 10, 20);
}

// ---------- Hohmann ----------
function hohmann() {
  const year = clampYear(sim);
  const sE = A.system(year, EARTH_SYS), sM = A.system(year, MARS), sun = { p: A.pos(year, 8), v: A.vel(year, 8) };
  const muE = (A.GM[8] + sE.gm), muM = (A.GM[8] + sM.gm);
  const eE = E.elements(E.add(sE.p, sun.p, -1), E.add(sE.v, sun.v, -1), muE);
  const eM = E.elements(E.add(sM.p, sun.p, -1), E.add(sM.v, sun.v, -1), muM);
  const t0 = year * E.YEAR;
  const posE = d => E.keplerAt(eE, d - t0), posM = d => E.keplerAt(eM, d - t0);
  const lon = v => Math.atan2(v[1], v[0]);
  const muS = A.GMkm[8], AUkm = E.AU;
  // Circular coplanar reference (semi-major axes).
  const r1 = eE.a * AUkm, r2 = eM.a * AUkm;
  const dv1 = Math.sqrt(muS / r1) * (Math.sqrt(2 * r2 / (r1 + r2)) - 1);
  const dv2 = Math.sqrt(muS / r2) * (1 - Math.sqrt(2 * r1 / (r1 + r2)));
  const tH = Math.PI * Math.sqrt((r1 + r2) ** 3 / (8 * muS)) / 86400;
  const TE = 2 * Math.PI / eE.n, TM = 2 * Math.PI / eM.n, syn = 1 / (1 / TE - 1 / TM);
  const phi = Math.PI - eM.n * tH;
  const oberth = (vinf, mu, r) => Math.sqrt(vinf * vinf + 2 * mu / r) - Math.sqrt(mu / r);
  const leo = oberth(dv1, P.gm_earth_km3_s2, P.earth_radius_km + P.leo_km);
  const lmo = oberth(dv2, P.gm_km3_s2, P.radius_km + P.lmo_km);
  $('hohmannKpi').innerHTML = [
    [fmt(tH, 0) + ' сут', 'время перелёта t_H (полуэллипс)'],
    [fmt(dv1, 2) + ' + ' + fmt(dv2, 2) + ' км/с', 'Δv₁ + Δv₂ на гелиоцентрических орбитах'],
    [fmt(leo, 2) + ' км/с', `разгон с круговой орбиты ${P.leo_km} км (v∞ = Δv₁)`],
    [fmt(lmo, 2) + ' км/с', `торможение на орбиту Марса ${P.lmo_km} км (без аэроторможения)`],
    [fmt(phi / E.D2R, 1) + '°', 'на столько Марс должен опережать Землю при старте'],
    [fmt(syn, 1) + ' сут', 'синодический период: окна повторяются'],
  ].map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join('');
  // Windows: phase angle crosses φ (θ decreases with time since Earth is faster).
  const theta = d => { let x = lon(posM(d)) - lon(posE(d)); x = ((x % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI; return x; };
  const wins = [];
  const start = E.dayOf(Date.UTC(2024, 0, 1));
  let prev = theta(start) - phi;
  for (let d = start + 1; d < start + 16 * 365.25 && wins.length < 8; d += 1) {
    const cur = theta(d) - phi;
    if (prev > 0 && cur <= 0 && prev - cur < 1) {
      const dl = d - cur / (cur - prev);
      // Eccentric Hohmann: r1 at launch, r2 where Mars' orbit crosses the opposite longitude.
      const rE = E.len(posE(dl)) * AUkm, target = lon(posE(dl)) + Math.PI;
      let ta = dl + tH, rM = r2;
      for (let it = 0; it < 30; it++) {    // find the time Mars reaches the target longitude near arrival
        const dlon = ((lon(posM(ta)) - target) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
        ta -= dlon / eM.n;
      }
      rM = E.len(posM(ta)) * AUkm;
      const t2 = Math.PI * Math.sqrt((rE + rM) ** 3 / (8 * muS)) / 86400;
      const d1 = Math.sqrt(muS / rE) * (Math.sqrt(2 * rM / (rE + rM)) - 1), d2 = Math.sqrt(muS / rM) * (1 - Math.sqrt(2 * rE / (rE + rM)));
      wins.push({ dl, arrive: dl + t2, rE: rE / AUkm, rM: rM / AUkm, t2, d1, d2, leo: oberth(d1, P.gm_earth_km3_s2, P.earth_radius_km + P.leo_km) });
    }
    prev = cur;
  }
  $('windows').innerHTML = '<tr><th>Старт</th><th>Прибытие</th><th>r₁ → r₂, а. е.</th><th>Δv₁ + Δv₂</th><th>с НОО</th></tr>' +
    wins.map(w => `<tr${w.dl < sim && w.arrive > sim ? ' style="font-weight:600"' : ''}><td>${E.isoDay(w.dl)}</td><td>${E.isoDay(w.arrive)}</td><td>${fmt(w.rE, 3)} → ${fmt(w.rM, 3)}</td><td>${fmt(w.d1, 2)} + ${fmt(w.d2, 2)}</td><td>${fmt(w.leo, 2)}</td></tr>`).join('') +
    `<tr><td colspan="5" class="note">Шаг между окнами в модели: ${wins.length > 1 ? fmt((wins.at(-1).dl - wins[0].dl) / (wins.length - 1), 1) : '—'} сут (синодический период ${fmt(syn, 1)}). Δv в км/с.</td></tr>`;
  // Orbit chart: the next window from today.
  const next = wins.find(w => w.arrive >= sim) ?? wins[0];   // the transfer in flight, or the next one
  const cv = $('orbitChart'), dpr = Math.min(devicePixelRatio, 2), Wd = cv.clientWidth, Hd = cv.clientHeight;
  cv.width = Wd * dpr; cv.height = Hd * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const css = getComputedStyle(document.body), ink = css.getPropertyValue('--ink'), muted = css.getPropertyValue('--muted');
  const S = Math.min(Wd, Hd) / 2 / 1.75, cx = Wd / 2, cy = Hd / 2;
  const P2 = v => [cx + v[0] * S, cy - v[1] * S];
  const ring = (f, T, col, dash) => { g.strokeStyle = col; g.setLineDash(dash || []); g.beginPath();
    for (let q = 0; q <= 240; q++) { const [x, y] = P2(f(t0 + T * q / 240)); q ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); g.setLineDash([]); };
  g.lineWidth = 1.3;
  ring(posE, TE, '#4f8fd8'); ring(posM, TM, '#d8734f');
  // Transfer half-ellipse in the direction of Earth's motion.
  const L1 = lon(posE(next.dl)), a = (next.rE + next.rM) / 2, e = (next.rM - next.rE) / (next.rM + next.rE);
  g.strokeStyle = '#b497e6'; g.lineWidth = 2; g.beginPath();
  for (let q = 0; q <= 120; q++) { const nu = Math.PI * q / 120, r = a * (1 - e * e) / (1 + e * Math.cos(nu)); const [x, y] = P2([r * Math.cos(L1 + nu), r * Math.sin(L1 + nu)]); q ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke();
  const dot = (v, col, label, r = 5) => { const [x, y] = P2(v); g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.fillStyle = ink; g.font = '12px IBM Plex Sans, sans-serif'; g.fillText(label, x + 8, y - 6); };
  dot([0, 0], '#f2b632', 'Солнце', 7);
  dot(posE(sim), '#4f8fd8', 'Земля сейчас'); dot(posM(sim), '#d8734f', 'Марс сейчас');
  g.globalAlpha = 0.65;
  dot(posE(next.dl), '#4f8fd8', 'старт ' + E.isoDay(next.dl), 4); dot(posM(next.dl), '#d8734f', '', 4);
  dot(posM(next.arrive), '#d8734f', 'прибытие ' + E.isoDay(next.arrive), 4);
  g.globalAlpha = 1;
  g.fillStyle = muted; g.font = '11px IBM Plex Mono, monospace';
  g.fillText('вид с северного полюса эклиптики, ось x — точка весны J2000', 10, Hd - 10);
  return { tH, dv1, dv2, phi, syn, leo, wins, TM, eM };
}

// ---------- Lambert's problem: porkchop ----------
// Ephemeris: Kepler on osculating elements of the year's anchor (heliocentric system barycentres).
const KMS = E.AU / 86400;
const oscCache = new Map();
function helioState(k, d) {
  const y = clampYear(d), key = k * 1000 + y;
  if (!oscCache.has(key)) {
    const s = A.system(y, k), sun = { p: A.pos(y, 8), v: A.vel(y, 8) };
    oscCache.set(key, { el: E.elements(E.add(s.p, sun.p, -1), E.add(s.v, sun.v, -1), A.GM[8] + s.gm), t0: y * E.YEAR });
  }
  const o = oscCache.get(key);
  return E.keplerState(o.el, d - o.t0);
}
const oberthKm = (vinf, mu, r) => Math.sqrt(vinf * vinf + 2 * mu / r) - Math.sqrt(mu / r);
// Equatorial declination of a heliocentric-ecliptic direction (declination of the launch asymptote).
const declination = v => { const u = E.unit(v); return Math.asin(u[1] * Math.sin(E.EPS) + u[2] * Math.cos(E.EPS)) / E.D2R; };
const PC = { dStep: 2, tStep: 2, tMin: 110, tMax: 430, span: 120 };
function transfer(dd, tof) {
  const e = helioState(EARTH_SYS, dd), m = helioState(MARS, dd + tof);
  const L = E.lambert(e.r, m.r, tof, A.GM[8], E.cross(e.r, e.v));
  if (!L) return null;
  const vd = E.scale(E.add(L.v1, e.v, -1), KMS), va = E.scale(E.add(L.v2, m.v, -1), KMS);
  const vi = E.len(vd), vo = E.len(va);
  const leo = oberthKm(vi, P.gm_earth_km3_s2, P.earth_radius_km + P.leo_km), lmo = oberthKm(vo, P.gm_km3_s2, P.radius_km + P.lmo_km);
  return { dd, tof, c3: vi * vi, vi, vo, dla: declination(vd), leo, lmo, total: leo + lmo, type: L.dtheta < Math.PI ? 'I' : 'II', e, m, v1: L.v1, v2: L.v2 };
}
// Grid over departure (centre ± span) and time of flight; Earth and Mars states cached along each axis.
function porkchopGrid(center) {
  const d0 = Math.round(center) - PC.span, nd = Math.floor(2 * PC.span / PC.dStep) + 1, nt = Math.floor((PC.tMax - PC.tMin) / PC.tStep) + 1;
  const c3 = new Float32Array(nd * nt), arr = new Float32Array(nd * nt), tot = new Float32Array(nd * nt);
  const earth = Array.from({ length: nd }, (_, i) => helioState(EARTH_SYS, d0 + i * PC.dStep));
  const mars = new Map();
  const marsAt = d => { if (!mars.has(d)) mars.set(d, helioState(MARS, d)); return mars.get(d); };
  let best = { c3: Infinity }, bestTot = { total: Infinity };
  for (let i = 0; i < nd; i++) {
    const dd = d0 + i * PC.dStep, e = earth[i], h = E.cross(e.r, e.v);
    for (let j = 0; j < nt; j++) {
      const tof = PC.tMin + j * PC.tStep, m = marsAt(dd + tof), k = j * nd + i;
      const L = E.lambert(e.r, m.r, tof, A.GM[8], h);
      if (!L) { c3[k] = arr[k] = tot[k] = NaN; continue; }
      const vi = E.len(E.add(L.v1, e.v, -1)) * KMS, vo = E.len(E.add(L.v2, m.v, -1)) * KMS;
      c3[k] = vi * vi; arr[k] = vo;
      tot[k] = oberthKm(vi, P.gm_earth_km3_s2, P.earth_radius_km + P.leo_km) + oberthKm(vo, P.gm_km3_s2, P.radius_km + P.lmo_km);
      if (c3[k] < best.c3) best = { c3: c3[k], dd, tof };
      if (tot[k] < bestTot.total) bestTot = { total: tot[k], dd, tof };
    }
  }
  return { d0, nd, nt, c3, arr, tot, best: transfer(best.dd, best.tof), bestTot: transfer(bestTot.dd, bestTot.tof) };
}
const MODES = {
  c3: { key: 'c3', label: 'C3 при старте, км²/с²', levels: [8, 9, 10, 12, 14, 16, 20, 25, 30, 40] },
  total: { key: 'tot', label: 'Δv с НОО 300 км до орбиты Марса 300 км, км/с', levels: [5.6, 5.8, 6, 6.3, 6.6, 7, 7.5, 8, 9, 10] },
  arr: { key: 'arr', label: 'v∞ у Марса, км/с', levels: [2.5, 2.75, 3, 3.5, 4, 4.5, 5, 6, 7, 8] },
};
// Sequential palette (dark = cheap); beyond the last level the cell stays blank.
const PAL = ['#1d0f4a', '#2f2a83', '#2f53a8', '#2b7bb6', '#2ea3b4', '#4cc4a2', '#8fdb7f', '#d1e862', '#f5d556', '#f3a64f'];
const pc = { grid: null, sel: null, hm: null, win: null };
function drawPorkchop() {
  const { grid } = pc, mode = MODES[$('pcMode').value], vals = grid[mode.key];
  const cv = $('porkchop'), dpr = Math.min(devicePixelRatio, 2), W = cv.clientWidth, Hh = cv.clientHeight;
  cv.width = W * dpr; cv.height = Hh * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const css = getComputedStyle(document.body), ink = css.getPropertyValue('--ink'), muted = css.getPropertyValue('--muted');
  const L = 58, R = 12, T = 44, B = 44, pw = W - L - R, ph = Hh - T - B;
  const cw = pw / grid.nd, ch = ph / grid.nt;
  const band = v => { if (!(v === v)) return -1; for (let b = 0; b < mode.levels.length; b++) if (v < mode.levels[b]) return b; return -1; };
  const X = dd => L + (dd - grid.d0) / PC.dStep * cw + cw / 2, Y = tof => T + ph - ((tof - PC.tMin) / PC.tStep * ch + ch / 2);
  const bands = new Int8Array(grid.nd * grid.nt);
  for (let k = 0; k < bands.length; k++) bands[k] = band(vals[k]);
  for (let j = 0; j < grid.nt; j++) for (let i = 0; i < grid.nd; i++) {
    const b = bands[j * grid.nd + i]; if (b < 0) continue;
    g.fillStyle = PAL[b]; g.fillRect(L + i * cw, T + ph - (j + 1) * ch, cw + 0.6, ch + 0.6);
  }
  // Contours: edges between cells of different bands.
  g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 0.8; g.beginPath();
  for (let j = 0; j < grid.nt; j++) for (let i = 0; i < grid.nd; i++) {
    const b = bands[j * grid.nd + i];
    if (i + 1 < grid.nd && bands[j * grid.nd + i + 1] !== b) { const x = L + (i + 1) * cw; g.moveTo(x, T + ph - (j + 1) * ch); g.lineTo(x, T + ph - j * ch); }
    if (j + 1 < grid.nt && bands[(j + 1) * grid.nd + i] !== b) { const y = T + ph - (j + 1) * ch; g.moveTo(L + i * cw, y); g.lineTo(L + (i + 1) * cw, y); }
  }
  g.stroke();
  // Axes.
  g.strokeStyle = muted; g.fillStyle = muted; g.font = '11px IBM Plex Mono, monospace'; g.lineWidth = 1;
  g.strokeRect(L, T, pw, ph);
  for (let tof = 150; tof <= PC.tMax; tof += 50) { const y = Y(tof); g.fillText(String(tof), L - 30, y + 4); g.beginPath(); g.moveTo(L - 4, y); g.lineTo(L, y); g.stroke(); }
  const first = E.dateOf(grid.d0);
  for (let m = 0; m < 12; m++) {
    const t = Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + m, 1), dd = E.dayOf(t);
    if (dd < grid.d0 || dd > grid.d0 + 2 * PC.span) continue;
    const x = X(dd) - cw / 2, dt = new Date(t);
    g.beginPath(); g.moveTo(x, T + ph); g.lineTo(x, T + ph + 4); g.stroke();
    g.fillText(`${String(dt.getUTCMonth() + 1).padStart(2, '0')}.${String(dt.getUTCFullYear()).slice(2)}`, x - 16, T + ph + 16);
  }
  g.fillStyle = ink; g.font = '12px IBM Plex Sans, sans-serif';
  g.fillText('дата старта', L + pw / 2 - 30, Hh - 8);
  g.save(); g.translate(14, T + ph / 2 + 50); g.rotate(-Math.PI / 2); g.fillText('время перелёта, сут', 0, 0); g.restore();
  g.fillText(mode.label, L, 16);
  // Markers.
  const mark = (dd, tof, draw, label) => { const x = X(dd), y = Y(tof); g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineWidth = 2; draw(x, y); g.font = '11px IBM Plex Sans, sans-serif'; g.fillText(label, x + 9, y - 7); };
  mark(grid.best.dd, grid.best.tof, (x, y) => { g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }, 'min C3');
  mark(grid.bestTot.dd, grid.bestTot.tof, (x, y) => { g.beginPath(); g.arc(x, y, 6, 0, 7); g.stroke(); }, 'min Δv');
  if (pc.win) mark(pc.win.dl, pc.hm.tH, (x, y) => { g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6, y); g.lineTo(x, y + 6); g.lineTo(x - 6, y); g.closePath(); g.stroke(); }, 'Хоман');
  if (pc.sel) { const x = X(pc.sel.dd), y = Y(pc.sel.tof); g.strokeStyle = '#ff3b6b'; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 9, y); g.lineTo(x + 9, y); g.moveTo(x, y - 9); g.lineTo(x, y + 9); g.stroke(); }
  // Legend.
  const lx = L + 26;
  mode.levels.forEach((v, b) => { g.fillStyle = PAL[b]; g.fillRect(lx + b * 26, 24, 26, 10); });
  g.fillStyle = muted; g.font = '10px IBM Plex Mono, monospace';
  g.fillText('<' + String(mode.levels[0]).replace('.', ','), lx - 26, 33); g.fillText(String(mode.levels.at(-1)).replace('.', ',') + ' и выше — без цвета', lx + 10 * 26 + 4, 33);
  pc.geom = { L, T, pw, ph, cw, ch };
}
function selectTransfer(t) {
  pc.sel = t;
  if (!t) return;
  $('pcKpi').innerHTML = [
    [`${E.isoDay(t.dd)} → ${E.isoDay(t.dd + t.tof)}`, `старт и прибытие, ${fmt(t.tof, 0)} сут, тип ${t.type} (угол переноса ${t.type === 'I' ? '< 180°' : '> 180°'})`],
    [fmt(t.c3, 2) + ' км²/с²', `C3 = v∞² при старте (v∞ = ${fmt(t.vi, 2)} км/с)`],
    [fmt(t.dla, 1) + '°', 'склонение асимптоты старта (DLA): достижимо с широты космодрома не ниже |DLA|, иначе нужен поворот плоскости'],
    [fmt(t.vo, 2) + ' км/с', 'v∞ у Марса при подлёте'],
    [`${fmt(t.leo, 2)} + ${fmt(t.lmo, 2)} = ${fmt(t.total, 2)} км/с`, `разгон с НОО ${P.leo_km} км + торможение на орбиту Марса ${P.lmo_km} км (эффект Оберта, импульсы мгновенные)`],
  ].map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join('');
  // Top view of the selected arc.
  const cv = $('pcOrbit'), dpr = Math.min(devicePixelRatio, 2), W = cv.clientWidth, Hh = cv.clientHeight;
  cv.width = W * dpr; cv.height = Hh * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const css = getComputedStyle(document.body), ink = css.getPropertyValue('--ink'), muted = css.getPropertyValue('--muted');
  const S = Math.min(W, Hh) / 2 / 1.75, cx = W / 2, cy = Hh / 2, P2 = v => [cx + v[0] * S, cy - v[1] * S];
  const path = (f, n, col, w) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); for (let q = 0; q <= n; q++) { const [x, y] = P2(f(q / n)); q ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); };
  path(u => helioState(EARTH_SYS, t.dd + 365.26 * u).r, 200, '#4f8fd8', 1.2);
  path(u => helioState(MARS, t.dd + 687 * u).r, 260, '#d8734f', 1.2);
  const el = E.elements(t.e.r, t.v1, A.GM[8]);
  path(u => E.keplerAt(el, t.tof * u), 160, '#ff3b6b', 2.2);
  const dot = (v, col, label, r = 5) => { const [x, y] = P2(v); g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.fillStyle = ink; g.font = '12px IBM Plex Sans, sans-serif'; g.fillText(label, x + 8, y - 6); };
  dot([0, 0], '#f2b632', 'Солнце', 7);
  dot(t.e.r, '#4f8fd8', 'Земля, старт'); dot(helioState(MARS, t.dd).r, '#d8734f', 'Марс при старте', 4);
  dot(t.m.r, '#d8734f', 'Марс, прибытие');
  g.fillStyle = muted; g.font = '11px IBM Plex Mono, monospace';
  g.fillText('проекция на эклиптику; дуга — Кеплер от r₁, v₁ решения Ламберта', 10, Hh - 10);
}
function porkchop(hm) {
  pc.hm = hm;
  const wins = hm.wins.filter(w => w.dl > E.dayOf(Date.UTC(2025, 0, 1))).slice(0, 6);
  $('pcWin').innerHTML = wins.map((w, i) => `<option value="${i}">${E.dateOf(w.dl).getUTCFullYear()}–${E.dateOf(w.dl + 300).getUTCFullYear()}</option>`).join('');
  const pick = Math.max(0, wins.findIndex(w => w.dl + 60 >= sim));
  $('pcWin').value = pick;
  const run = () => {
    const t0 = performance.now();
    pc.win = wins[Number($('pcWin').value)];
    pc.grid = porkchopGrid(pc.win.dl - 30);   // the optimum lies a few weeks before the Hohmann date
    pc.ms = performance.now() - t0;
    selectTransfer(pc.grid.bestTot);
    drawPorkchop();
    $('pcHover').textContent = `Сетка ${pc.grid.nd} × ${pc.grid.nt} решений за ${fmt(pc.ms, 0)} мс. Нажмите на диаграмму, чтобы выбрать траекторию.`;
  };
  $('pcWin').onchange = run;
  $('pcMode').onchange = drawPorkchop;
  const cell = ev => {
    const r = $('porkchop').getBoundingClientRect(), { L, T, pw, ph, cw, ch } = pc.geom;
    const x = ev.clientX - r.left - L, y = T + ph - (ev.clientY - r.top);
    if (x < 0 || x > pw || y < 0 || y > ph) return null;
    const i = Math.min(pc.grid.nd - 1, Math.floor(x / cw)), j = Math.min(pc.grid.nt - 1, Math.floor(y / ch));
    return { dd: pc.grid.d0 + i * PC.dStep, tof: PC.tMin + j * PC.tStep, k: j * pc.grid.nd + i };
  };
  $('porkchop').onmousemove = ev => {
    const c = cell(ev); if (!c) return;
    const G = pc.grid;
    $('pcHover').textContent = `старт ${E.isoDay(c.dd)}, ${c.tof} сут → ${E.isoDay(c.dd + c.tof)}: C3 ${fmt(G.c3[c.k], 1)} км²/с², v∞ у Марса ${fmt(G.arr[c.k], 2)} км/с, Δv ${fmt(G.tot[c.k], 2)} км/с`;
  };
  $('porkchop').onclick = ev => { const c = cell(ev); if (!c) return; const t = transfer(c.dd, c.tof); if (t) { selectTransfer(t); drawPorkchop(); } };
  run();
  // Minimum C3 and Δv of every opportunity in the list.
  const rows = wins.map(w => { const G = w === pc.win ? pc.grid : porkchopGrid(w.dl - 30); return { w, G }; });
  $('lambertWins').innerHTML = '<tr><th>Окно</th><th>min C3: старт, сут</th><th>C3</th><th>min Δv: старт, сут</th><th>Δv</th></tr>' +
    rows.map(({ w, G }) => `<tr><td>${E.dateOf(w.dl).getUTCFullYear()}</td><td>${E.isoDay(G.best.dd)}, ${G.best.tof}</td><td>${fmt(G.best.c3, 2)}</td><td>${E.isoDay(G.bestTot.dd)}, ${G.bestTot.tof}</td><td>${fmt(G.bestTot.total, 2)}</td></tr>`).join('');
  pc.rows = rows;
  addEventListener('resize', () => { drawPorkchop(); selectTransfer(pc.sel); });
}

// ---------- moons table and checks ----------
function moonPeriods(t) {
  // Least-squares slope of the unwrapped angle in Mars' equatorial plane over the year.
  const F = marsFrame(t.t0), out = [];
  for (let m = 0; m < 2; m++) {
    let last = null, turns = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, n = 0;
    for (let s = 0; s <= t.steps; s += 4) {
      const k = 12 * s + 6 * m, r = [t.moons[k], t.moons[k + 1], t.moons[k + 2]];
      const ang = Math.atan2(E.dot(r, F.Y), E.dot(r, F.X)) + 0;   // inertial frame frozen at t0 (no spin)
      if (last !== null && ang < last - Math.PI) turns++;
      last = ang;
      const x = s * H, y = ang + 2 * Math.PI * turns;
      sx += x; sy += y; sxx += x * x; sxy += x * y; n++;
    }
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    out.push(2 * Math.PI / slope);
  }
  return out;
}
function checks(hm) {
  const rows = [];
  const row = (ok, what, got) => rows.push(`<tr><td class="st ${ok === null ? 'wait' : ok ? 'ok' : 'no'}">${ok === null ? 'инфо' : ok ? 'да' : 'нет'}</td><td>${what}</td><td>${got}</td></tr>`);
  const year = clampYear(sim), t = yearTrack(year);
  row(t.phobosKm < 5 && t.deimosKm < 5, `Фобос и Деймос через год против контрольной точки <code>nbody.rs</code> (${2000 + year}→${2001 + year})`, `${fmt(t.phobosKm, 2)} и ${fmt(t.deimosKm, 2)} км; Марс ${fmt(t.marsKm, 0)} км (нет 1PN и спутников других планет); счёт ${fmt(t.ms, 0)} мс`);
  const per = moonPeriods(t);
  P.moons.forEach((m, i) => row(Math.abs(per[i] - m.jpl_period_d) < 0.001, `Период ${m.name === 'Фобос' ? 'Фобоса' : 'Деймоса'} из интегрирования (МНК за год)`, `${per[i].toFixed(5)} сут; <code>satellites.rs</code>: ${m.satellites_rs_period_d}; JPL: ${m.jpl_period_d}`));
  const sid = 360 / P.iau_2009.w1, sol = 1 / (1 / sid - 1 / hm.TM);
  const hms = d => { const s = d * 86400, h = Math.floor(s / 3600), mi = Math.floor((s - 3600 * h) / 60); return `${h} ч ${mi} мин ${fmt(s - 3600 * h - 60 * mi, 1)} с`; };
  row(Math.abs(sid * 86400 - 88642.66) < 1, 'Звёздные сутки из скорости вращения IAU', `${hms(sid)} (справочно 24 ч 37 мин 22,7 с)`);
  row(Math.abs(sol * 86400 - P.sol_s) < 5, 'Солнечные сутки (сол) из звёздных и периода орбиты', `${hms(sol)}; орбита ${fmt(hm.TM, 2)} сут (справочно сол 88 775,2 с, год 686,98 сут)`);
  const z = season(sim);
  row(Math.abs(z.obliquity - P.obliquity_deg) < 0.1, 'Наклон оси к орбите (ось IAU и момент орбиты)', `${fmt(z.obliquity, 2)}° (справочно 25,19°)`);
  const my38 = E.dayOf(Date.UTC(2024, 10, 12, 12));
  const ls = season(my38).Ls, dls = ((ls + 180) % 360) - 180;
  row(Math.abs(dls) < 1.5, 'Начало марсианского года 38 (Ls = 0) 12.11.2024, календарь Пике и др. 2015', `Ls = ${fmt(dls, 2)}° на эту дату`);
  // Opposition 2027: heliocentric longitudes equal.
  let opp = null, prevD = null;
  for (let d = E.dayOf(Date.UTC(2027, 0, 1)); d < E.dayOf(Date.UTC(2027, 3, 1)); d += 0.25) {
    const s = stateAt(d), x = ((Math.atan2(s.mars[1], s.mars[0]) - Math.atan2(s.earth[1], s.earth[0])) / E.D2R + 540) % 360 - 180;
    if (prevD !== null && prevD > 0 && x <= 0) { opp = d - 0.25 * x / (x - prevD); break; }   // Earth overtakes Mars
    prevD = x;
  }
  const oppRef = E.dayOf(Date.UTC(2027, 1, 19));
  row(opp !== null && Math.abs(opp - oppRef) < 1.5, 'Противостояние Марса 19.02.2027', opp === null ? 'не найдено' : `${E.iso(opp)} (по гелиоцентрической долготе системы Земля–Луна)`);
  row(Math.abs(hm.tH - 259) < 3 && Math.abs(hm.dv1 - 2.94) < 0.05 && Math.abs(hm.dv2 - 2.65) < 0.05, 'Хоман по средним орбитам против учебных 259 сут, 2,94 и 2,65 км/с', `${fmt(hm.tH, 1)} сут, ${fmt(hm.dv1, 3)} и ${fmt(hm.dv2, 3)} км/с, φ = ${fmt(hm.phi / E.D2R, 1)}°`);
  row(Math.abs(hm.syn - 779.9) < 2, 'Синодический период Земля–Марс', `${fmt(hm.syn, 1)} сут (справочно 779,9)`);
  const w26 = hm.wins.find(w => w.dl > E.dayOf(Date.UTC(2026, 5, 1)) && w.dl < E.dayOf(Date.UTC(2027, 5, 1)));
  row(w26 && w26.dl > E.dayOf(Date.UTC(2026, 8, 1)) && w26.dl < E.dayOf(Date.UTC(2027, 0, 31)), 'Окно 2026 года попадает в сентябрь 2026 – январь 2027 (реальное окно: октябрь–декабрь 2026)', w26 ? E.isoDay(w26.dl) : 'нет');
  // Lambert solver and its ephemeris.
  const cu = E.lambert([5000, 10000, 2100], [-14600, 2500, 7000], 3600, 398600);
  const cuRef = [-5.9925, 1.9254, 3.2456], cuErr = Math.max(...cu.v1.map((x, i) => Math.abs(x - cuRef[i])));
  row(cuErr < 1e-3, 'Ламберт: пример Кёртиса 5.2 (r₁, r₂ у Земли, Δt = 1 ч)', `v₁ = (${cu.v1.map(x => fmt(x, 4)).join('; ')}) км/с, отклонение ${cuErr.toExponential(1)}`);
  if (pc.sel) {
    const t = pc.sel, back = E.keplerAt(E.elements(t.e.r, t.v1, A.GM[8]), t.tof), miss = E.len(E.add(back, t.m.r, -1)) * E.AU;
    row(miss < 10, 'Ламберт: облёт найденной траектории Кеплером приводит к Марсу', `промах ${fmt(miss, 3)} км за ${fmt(t.tof, 0)} сут`);
  }
  const mid = clampYear(sim) * E.YEAR + 182.6, kM = helioState(MARS, mid).r, kE = helioState(EARTH_SYS, mid).r, iS = stateAt(mid);
  row(null, 'Эфемерида для Ламберта: Кеплер по оскулирующим элементам против интегратора через полгода', `Марс ${Math.round(E.len(E.add(kM, iS.mars, -1)) * E.AU).toLocaleString('ru-RU')} км, Земля ${Math.round(E.len(E.add(kE, iS.earth, -1)) * E.AU).toLocaleString('ru-RU')} км (возмущения планет; для C3 это сотые доли)`);
  const r26 = (pc.rows || []).find(r => E.dateOf(r.w.dl).getUTCFullYear() === 2026);
  if (r26) row(r26.G.best.c3 > 8 && r26.G.best.c3 < 12 && r26.G.best.dd > E.dayOf(Date.UTC(2026, 9, 1)) && r26.G.best.dd < E.dayOf(Date.UTC(2026, 11, 15)),
    'Окно 2026: минимум C3 8–12 км²/с² со стартом в октябре – середине декабря 2026 (ориентир по справочникам NASA)', `C3 ${fmt(r26.G.best.c3, 2)} км²/с², старт ${E.isoDay(r26.G.best.dd)}, перелёт ${r26.G.best.tof} сут`);
  const rsync = Math.cbrt(P.gm_km3_s2 * (sid * 86400) ** 2 / (4 * Math.PI ** 2));
  row(null, 'Синхронная орбита Марса', `${Math.round(rsync).toLocaleString('ru-RU')} км: Фобос ниже (${P.moons[0].a_km.toLocaleString('ru-RU')} км), Деймос выше (${P.moons[1].a_km.toLocaleString('ru-RU')} км)`);
  $('checks').innerHTML = '<tr><th></th><th>Проверка</th><th>Результат</th></tr>' + rows.join('');
  $('moonsTable').innerHTML = '<tr><th>Спутник</th><th>Полуоси, км</th><th>a, км</th><th>Период <code>satellites.rs</code></th><th>Период из интегрирования</th><th>Относительно синхронной</th></tr>' +
    P.moons.map((m, i) => `<tr><td>${m.name}</td><td>${m.radii_km.map(x => fmt(x, 1)).join(' × ')}</td><td>${m.a_km.toLocaleString('ru-RU')}</td><td>${m.satellites_rs_period_d} сут = ${fmt(m.satellites_rs_period_d * 24, 2)} ч</td><td>${per[i].toFixed(5)} сут</td><td>${m.a_km < rsync ? 'ниже → падает' : 'выше → удаляется'}</td></tr>`).join('');
}

// ---------- start ----------
async function start() {
  const [anch, params, mt] = await Promise.all([
    E.loadAnchors('solar-data/anchors.json'), fetch('planet-data/mars/mars.json').then(r => r.json()),
    new Promise((ok, no) => new THREE.TextureLoader().load('planet-data/mars/mars-2k.jpg', t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; ok(t); }, undefined, no))]);
  A = anch; P = params;
  marsMat.uniforms.map.value = mt;
  atmMat.uniforms.omega.value.fromArray(P.dust.omega);
  atmMat.uniforms.g.value.fromArray(P.dust.g);
  $('tau').value = P.dust.tau;
  setSim(sim);
  resize();
  update();
  setMode('mars');
  $('loading').remove();
  drawSky();
  $('sunEl').oninput = drawSky; $('tau').oninput = () => { atmMat.uniforms.tau.value = Number($('tau').value); drawSky(); };
  $('skyNoon').onclick = () => { $('sunEl').value = 55; drawSky(); };
  $('skySet').onclick = () => { $('sunEl').value = 2; drawSky(); };
  const hm = hohmann();
  porkchop(hm);
  E.renderMath();
  setTimeout(() => checks(hm), 50);
  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (playing) setSim(sim + Number($('speed').value) / 24 * dt);
    update();
    if (mode !== 'sun') controls.update();
    renderer.render(scene, camera);
  });
}
addEventListener('load', () => E.renderMath());
start().catch(e => { $('loading').textContent = 'Ошибка загрузки: ' + e.message; console.error(e); });
