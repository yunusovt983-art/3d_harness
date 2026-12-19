// Магнитосфера Земли: солнечный ветер, ударная волна, магнитопауза, диполь, хвост, сияния,
// полёт вспышки и CME от Солнца к Земле.
// Реальные данные: только снимок NOAA SWPC в magnetosphere-data/snapshot.json (дата внутри файла).
// Расчёт: Шуэ 1998 (магнитопауза), Фаррис–Рассел 1994 (отход ударной волны), DBM Вршнака 2013 (CME),
//   функция связи Ньюэлла 2007 (оценка Kp) — всё это ядро Rust в magnetosphere-core.js. Стилизация: форма силовых линий хвоста, частицы, сжатие расстояний.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as core from './magnetosphere-core.js';

const $ = id => document.getElementById(id);
const D2R = Math.PI / 180;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------- физика: ядро Rust math_physics::magnetosphere в WebAssembly ----------
// magnetosphere-core.js собирает scripts/build_magnetosphere_wasm.py из crates/magnetosphere_web.
// Здесь только перевод массивов ядра в объекты сцены, формул в этом файле нет.
const [AU, RE, SHEATH] = core.constants();
const AU_RE = AU / RE;

// Состояние ветра → давление (нПа), магнитопауза Шуэ, число Маха, ударная волна, Kp. Бросает текст ошибки Wind::check.
function respond(w) {
  const r = core.respond(w.n, w.v, w.bt, w.by, w.bz, w.T);
  return { P: r[0], s: { r0: r[1], alpha: r[2] }, M: r[3], R: r[4], kp: r[5] };
}
const rMp = (th, s) => core.magnetopause_radius(s.r0, s.alpha, th);
const rBs = (th, R) => core.bow_radius(th, R);
const bowStandoff = (r0, M) => core.bow_standoff(r0, M);
const auroraLat = kp => core.aurora_boundary(kp);
const dbm = (t, v0, w) => { const f = core.front(t, v0, w); return { r: f[0], v: f[1] }; };
const arrivalHours = (v0, w) => { const h = core.arrival(v0, w); return Number.isNaN(h) ? Infinity : h; };
// Плазма на расстоянии d (км) от Земли к Солнцу через t ч после выброса; region: 0 ветер, 1 оболочка, 2 облако, 3 хвост выброса
function plasmaAt(amb, cme, t, d) {
  const on = cme && t != null;
  const p = core.plasma(amb.n, amb.v, amb.bt, amb.by, amb.bz, amb.T, on ? cme.v0 : NaN, on ? cme.bc : 0, on ? t : -1, d);
  return { n: p[0], v: p[1], bt: p[2], by: p[3], bz: p[4], T: p[5], region: p[6] };
}
const flareName = c => {
  const L = 'BCMX'[Math.min(3, Math.floor(c))], m = 10 ** (c - Math.min(3, Math.floor(c)));
  return L + m.toFixed(1);
};

// Сжатие шкалы: до 40 R⊕ линейно, дальше логарифмически
const SC = 40, SL = 17;
const toScene = dRE => { const a = Math.abs(dRE); return Math.sign(dRE) * (a < SC ? a : SC + SL * Math.log(a / SC)); };
const fromScene = x => { const a = Math.abs(x); return Math.sign(x) * (a < SC ? a : SC * Math.exp((a - SC) / SL)); };
const SUN_X = toScene(AU_RE);

// ---------- состояние ----------
let SNAP = null;
const PRESETS = {
  quiet: { amb: { n: 5, v: 400, bt: 5, by: 4, bz: 2, T: 1e5 }, v0: 900, bc: -12, fl: 2.5 },
  moderate: { amb: { n: 5, v: 400, bt: 5, by: 4, bz: 1, T: 1e5 }, v0: 900, bc: -12, fl: 2.5, go: true },
  strong: { amb: { n: 6, v: 420, bt: 6, by: 5, bz: 0, T: 1e5 }, v0: 1800, bc: -30, fl: 3.3, go: true },
  extreme: { amb: { n: 6, v: 450, bt: 6, by: 5, bz: 0, T: 1.2e5 }, v0: 2800, bc: -50, fl: 3.8, go: true },
};
const st = { amb: { ...PRESETS.quiet.amb }, cme: null, t: null, paused: false, kp: 1, s: { r0: 11, alpha: 0.58 }, R: 14, up: null };

// ---------- рендер ----------
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.localClippingEnabled = true;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 3000);
camera.position.set(20, 70, 330);
const controls = new OrbitControls(camera, canvas);
controls.target.set(17, 0, 0);
controls.enableDamping = true;
controls.minDistance = 3; controls.maxDistance = 900;
const cut = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0); // убирает половину z > 0
const clipOn = () => $('sCut').checked ? [cut] : [];

scene.add(new THREE.AmbientLight(0x404050, 0.6));
const sunLight = new THREE.DirectionalLight(0xffffff, 2.2);
sunLight.position.set(1, 0, 0);
scene.add(sunLight);

// звёзды
{
  const n = 3000, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = 1500, c = Math.sqrt(1 - u * u);
    p.set([r * c * Math.cos(a), r * u, r * c * Math.sin(a)], i * 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x8890a0, size: 1.2, sizeAttenuation: false })));
}

// Земля
const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 48),
  new THREE.MeshStandardMaterial({ color: 0x3a5d8a, roughness: 0.9, metalness: 0 }));
scene.add(earth);
new THREE.TextureLoader().load('earth-data/day.jpg', t => {
  t.colorSpace = THREE.SRGBColorSpace; earth.material.map = t; earth.material.color.set(0xffffff); earth.material.needsUpdate = true;
}, undefined, () => {});
{ // поворот: подсолнечная точка на +x (Солнце в этой сцене всегда по оси x)
  const n = Date.now() / 864e5 - 10957.5, L = 280.460 + 0.9856474 * n, g = (357.528 + 0.9856003 * n) * D2R;
  const lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D2R, eps = 23.439 * D2R;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)) / D2R;
  const lon = ((ra - (280.46061837 + 360.98564736629 * n)) % 360 + 540) % 360 - 180;
  earth.rotation.y = -lon * D2R;
}

// Сияния, рентгеновское свечение дневной стороны и поглощение в полярной шапке (шейдер на оболочке)
const auroraMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  uniforms: { lam0: { value: 64 }, wid: { value: 4 }, gain: { value: 0.2 }, time: { value: 0 }, xr: { value: 0 }, pca: { value: 0 } },
  vertexShader: `varying vec3 vP; varying vec3 vN; varying vec3 vV;
    void main(){ vP = position; vec4 w = modelViewMatrix * vec4(position,1.0);
      vN = normalize(normalMatrix * normal); vV = normalize(-w.xyz); gl_Position = projectionMatrix * w; }`,
  fragmentShader: `uniform float lam0, wid, gain, time, xr, pca; varying vec3 vP; varying vec3 vN; varying vec3 vV;
    void main(){
      vec3 p = normalize(vP);
      float lat = degrees(asin(abs(p.y)));
      float phi = atan(p.z, p.x);
      float eq = lam0 + 3.5 * (1.0 + cos(phi));
      float w = wid * (1.0 - 0.35 * cos(phi));
      float x = (lat - eq) / w;
      float band = smoothstep(-0.15, 0.15, x) * (1.0 - smoothstep(0.55, 1.1, x));
      float cur = 0.6 + 0.4 * sin(phi * 23.0 + time * 0.7 + 2.5 * sin(phi * 5.0 - time * 0.3)) * (0.7 + 0.3 * sin(phi * 61.0 - time));
      vec3 col = mix(vec3(0.25, 1.0, 0.45), vec3(1.0, 0.3, 0.45), smoothstep(0.35, 1.0, x));
      float rim = pow(1.0 - abs(dot(vN, vV)), 0.6);
      vec3 c = col * band * cur * gain * (0.6 + 1.6 * rim);
      c += vec3(0.6, 0.75, 1.0) * xr * max(p.x, 0.0) * 0.5;
      c += vec3(1.0, 0.25, 0.2) * pca * smoothstep(eq + w * 0.6, eq + w * 1.4, lat) * 0.35;
      gl_FragColor = vec4(c, 1.0);
    }`,
});
const aurora = new THREE.Mesh(new THREE.SphereGeometry(1.02, 160, 80), auroraMat);
scene.add(aurora);

// Солнце (размер стилизован) и свечение
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(0.25, 'rgba(255,190,90,.6)'); gr.addColorStop(1, 'rgba(255,120,40,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
})();
const sun = new THREE.Mesh(new THREE.SphereGeometry(9, 48, 24), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
sun.position.x = SUN_X; scene.add(sun);
const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false }));
sunGlow.position.copy(sun.position); sunGlow.scale.setScalar(50); scene.add(sunGlow);

// Оболочки: магнитопауза и ударная волна, сетка (θ, φ) пересчитывается при изменении параметров
const shellMat = (color, a) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, clipping: true,
  uniforms: { color: { value: new THREE.Color(color) }, a: { value: a } },
  vertexShader: `#include <clipping_planes_pars_vertex>
    varying vec3 vN; varying vec3 vV;
    void main(){ vec4 mvPosition = modelViewMatrix * vec4(position,1.0);
      vN = normalize(normalMatrix * normal); vV = normalize(-mvPosition.xyz);
      gl_Position = projectionMatrix * mvPosition;
      #include <clipping_planes_vertex>
    }`,
  fragmentShader: `#include <clipping_planes_pars_fragment>
    uniform vec3 color; uniform float a; varying vec3 vN; varying vec3 vV;
    void main(){
      #include <clipping_planes_fragment>
      float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
      gl_FragColor = vec4(color, a * (0.25 + 1.6 * f)); }`,
});
const NT = 72, NPH = 64;
function shellGeo() {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(NT * (NPH + 1) * 3), idx = [];
  for (let i = 0; i < NT - 1; i++) for (let j = 0; j < NPH; j++) {
    const a = i * (NPH + 1) + j, b = a + NPH + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  g.setIndex(idx); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return g;
}
function fillShell(g, rOf, thMax, xMin) {
  const pos = g.attributes.position.array;
  for (let i = 0; i < NT; i++) {
    const th = thMax * i / (NT - 1);
    let r = rOf(th), x = r * Math.cos(th), rho = r * Math.sin(th);
    if (x < xMin) { rho *= xMin / x; x = xMin; } // обрезка хвоста на x = xMin
    for (let j = 0; j <= NPH; j++) {
      const ph = 2 * Math.PI * j / NPH, k = (i * (NPH + 1) + j) * 3;
      pos[k] = x; pos[k + 1] = rho * Math.cos(ph); pos[k + 2] = rho * Math.sin(ph);
    }
  }
  g.attributes.position.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere();
}
const mpGeo = shellGeo(), bsGeo = shellGeo();
const mpMesh = new THREE.Mesh(mpGeo, shellMat(0x7fd0ff, 0.12));
const bsMesh = new THREE.Mesh(bsGeo, shellMat(0xffb35c, 0.07));
scene.add(mpMesh, bsMesh);

// CME: фронт ударной волны и магнитное облако как сферические сегменты с центром в Солнце
const capGeo = new THREE.SphereGeometry(1, 64, 24, 0, Math.PI * 2, 0, 0.62);
const cmeMat = (c, a) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  uniforms: { color: { value: new THREE.Color(c) }, a: { value: a } },
  vertexShader: `varying float vE; void main(){ vE = 1.0 - position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `uniform vec3 color; uniform float a; varying float vE;
    void main(){ gl_FragColor = vec4(color, a * (1.0 - smoothstep(0.08, 0.19, vE))); }`,
});
const cmeFront = new THREE.Mesh(capGeo, cmeMat(0xe58cff, 0.35));
const cmeCloud = new THREE.Mesh(capGeo, cmeMat(0x8c6bff, 0.25));
for (const m of [cmeFront, cmeCloud]) { m.position.copy(sun.position); m.rotation.z = Math.PI / 2; m.visible = false; scene.add(m); }

// Силовые линии
const fieldGroup = new THREE.Group(); scene.add(fieldGroup);
const closedMat = new THREE.LineBasicMaterial({ color: 0x6fc3ff, transparent: true, opacity: 0.55 });
const nightMat = new THREE.LineBasicMaterial({ color: 0x5fa0e6, transparent: true, opacity: 0.45 });
const openMat = new THREE.LineBasicMaterial({ color: 0xc08cff, transparent: true, opacity: 0.5 });
const LINES = [];
const addLine = (mat, n) => {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const l = new THREE.Line(g, mat); l.frustumCulled = false; fieldGroup.add(l); LINES.push(l); return l;
};
const PLANES = 12, FRAC = [0.28, 0.42, 0.56, 0.7, 0.84, 0.94], NPT = 90;
for (let p = 0; p < PLANES; p++) for (const f of FRAC) addLine(Math.cos(p * 2 * Math.PI / PLANES) < -0.2 ? nightMat : closedMat, NPT);
const OPEN_PH = [-150, -110, -70, 0, 70, 110, 150, 180].map(a => a * D2R), OPEN_LAT = [76, 80, 84];
const NOPEN = 70;
for (let h = 0; h < 2; h++) for (const ph of OPEN_PH) for (const la of OPEN_LAT) addLine(openMat, NOPEN);

// Радиус хвоста ρ(x) на текущей магнитопаузе
function tailRho(s, x) {
  let prev = null;
  for (let i = 1; i <= 200; i++) {
    const th = i / 200 * 170 * D2R, r = rMp(th, s), px = r * Math.cos(th), rho = r * Math.sin(th);
    if (px <= x) return prev ? lerp(prev[1], rho, (prev[0] - x) / (prev[0] - px)) : rho;
    prev = [px, rho];
  }
  return prev[1];
}

function buildField(s) {
  let k = 0;
  const v = new THREE.Vector3();
  for (let p = 0; p < PLANES; p++) {
    const ph = p * 2 * Math.PI / PLANES, cx = Math.cos(ph), sz = Math.sin(ph);
    const lmax = rMp(Math.min(Math.abs(ph > Math.PI ? 2 * Math.PI - ph : ph), Math.PI / 2), s);
    const night = Math.max(0, -cx);
    for (const f of FRAC) {
      const L = Math.max(1.5, f * lmax * (cx < 0 ? 0.85 : 1));
      const lf = Math.acos(Math.sqrt(1 / L)), arr = LINES[k++].geometry.attributes.position;
      for (let i = 0; i < NPT; i++) {
        const lam = -lf + 2 * lf * i / (NPT - 1), c = Math.cos(lam), r = L * c * c;
        let hz = r * c, y = r * Math.sin(lam);
        // хвостовое вытягивание ночных линий (стилизация вместо модели Цыганенко)
        hz *= 1 + night * 0.9 * (L / 8) ** 2 * Math.pow(c, 6);
        arr.setXYZ(i, hz * cx, y, hz * sz);
      }
      arr.needsUpdate = true;
    }
  }
  const x1 = -14, x2 = -70, r1 = tailRho(s, x1), r2 = tailRho(s, x2);
  for (let h = 0; h < 2; h++) for (const ph of OPEN_PH) for (const la of OPEN_LAT) {
    const sg = h ? -1 : 1, arr = LINES[k++].geometry.attributes.position;
    const cl = Math.cos(la * D2R), sl = Math.sin(la * D2R) * sg;
    const F = new THREE.Vector3(cl * Math.cos(ph), sl, cl * Math.sin(ph));
    const fr = 0.3 + 0.55 * (la - 76) / 8, lat = 0.75 * Math.sin(ph);
    const yA = sg * fr * Math.sqrt(1 - lat * lat * 0.5);
    const A = new THREE.Vector3(x1, yA * r1, lat * r1 * fr);
    const day = Math.max(0, Math.cos(ph));
    const P1 = F.clone().multiplyScalar(4 + 5 * day);
    P1.y += sg * 3 * day;
    const P2 = A.clone().add(new THREE.Vector3(9, 0, 0));
    const nb = 52;
    for (let i = 0; i < nb; i++) {
      const t = i / (nb - 1), u = 1 - t;
      v.set(0, 0, 0).addScaledVector(F, u * u * u).addScaledVector(P1, 3 * u * u * t).addScaledVector(P2, 3 * u * t * t).addScaledVector(A, t * t * t);
      arr.setXYZ(i, v.x, v.y, v.z);
    }
    for (let i = 1; i <= NOPEN - nb; i++) {
      const t = i / (NOPEN - nb), sc = lerp(1, r2 / r1 * 0.92, t);
      arr.setXYZ(nb - 1 + i, lerp(x1, x2, t), A.y * sc, A.z * sc);
    }
    arr.needsUpdate = true;
  }
}

// Частицы солнечного ветра (направление и обтекание стилизованы, скорость не в масштабе)
const NW = 3500, wpos = new Float32Array(NW * 3), wcol = new Float32Array(NW * 3);
const X_IN = 140, X_OUT = -75, YZ = 48, Z0 = -12, Z1 = 1;
const spawn = (i, x) => { wpos[i * 3] = x; wpos[i * 3 + 1] = (Math.random() * 2 - 1) * YZ; wpos[i * 3 + 2] = lerp(Z0, Z1, Math.random()); };
for (let i = 0; i < NW; i++) spawn(i, X_OUT + Math.random() * (X_IN - X_OUT));
const windGeo = new THREE.BufferGeometry();
windGeo.setAttribute('position', new THREE.BufferAttribute(wpos, 3));
windGeo.setAttribute('color', new THREE.BufferAttribute(wcol, 3));
const wind = new THREE.Points(windGeo, new THREE.PointsMaterial({ size: 0.7, vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
wind.frustumCulled = false; scene.add(wind);
const REG_COL = [[1, 0.85, 0.5], [1, 0.45, 0.85], [0.6, 0.45, 1], [0.9, 0.7, 0.8]];

function stepWind(dt, s, R) {
  // регион плазмы по x считается раз на кадр по 64 слоям
  const NB = 64, bins = [];
  for (let b = 0; b < NB; b++) {
    const x = lerp(X_OUT, X_IN, (b + 0.5) / NB);
    bins.push(plasmaAt(st.amb, st.cme, st.t, fromScene(x) * RE));
  }
  for (let i = 0; i < NW; i++) {
    const k = i * 3;
    let x = wpos[k], y = wpos[k + 1], z = wpos[k + 2];
    const b = bins[clamp(Math.floor((x - X_OUT) / (X_IN - X_OUT) * NB), 0, NB - 1)];
    const sp = 9 * b.v / 400 * dt;
    const rho = Math.hypot(y, z), r = Math.hypot(x, rho), th = Math.atan2(rho, x);
    const rb = rBs(th, R), rm = rMp(th, s);
    let c = REG_COL[b.region], heat = 0;
    if (th < 2.6 && r < rb && r > rm * 0.98) {
      // магнитослой: поток тормозится и обтекает магнитопаузу вдоль касательной
      const m = clamp((rb - r) / Math.max(rb - rm, 0.1), 0, 1);
      const ux = -1, nx = Math.cos(th), nr = Math.sin(th);
      const dot = ux * nx, tx = ux - dot * nx, tr = -dot * nr;
      const tl = Math.hypot(tx, tr) || 1, slow = lerp(0.8, 0.35, m);
      const vx = lerp(ux, tx / tl, m) * sp * slow, vr = lerp(0, tr / tl, m) * sp * slow;
      x += vx;
      if (rho > 1e-6) { const g = (rho + vr) / rho; y *= g; z *= g; } else { y += vr * 0.01; }
      heat = 0.5 + 0.5 * m;
    } else x -= sp;
    const r2 = Math.hypot(x, Math.hypot(y, z)), th2 = Math.atan2(Math.hypot(y, z), x), rm2 = rMp(th2, s);
    if (r2 < rm2) { const g = rm2 * 1.01 / r2; x *= g; y *= g; z *= g; }
    if (x < X_OUT || Math.abs(y) > YZ * 1.6 || Math.abs(z) > YZ * 1.6) { spawn(i, X_IN); x = wpos[k]; y = wpos[k + 1]; z = wpos[k + 2]; }
    wpos[k] = x; wpos[k + 1] = y; wpos[k + 2] = z;
    wcol[k] = lerp(c[0], 1, heat * 0.4); wcol[k + 1] = lerp(c[1], 0.55, heat * 0.6); wcol[k + 2] = lerp(c[2], 0.3, heat * 0.6);
  }
  windGeo.attributes.position.needsUpdate = true; windGeo.attributes.color.needsUpdate = true;
}

// ---------- подписи ----------
const LBL = {};
for (const [k, t] of Object.entries({ sun: 'Солнце', bs: 'Ударная волна', mp: 'Магнитопауза', tail: 'Хвост', earth: 'Земля', cme: 'CME', aur: 'Сияния' })) {
  const d = document.createElement('div'); d.className = 'lbl'; d.innerHTML = t + '<small></small>'; $('labels').append(d); LBL[k] = d;
}
const tmpV = new THREE.Vector3();
function place(k, p, sub) {
  const d = LBL[k];
  tmpV.copy(p).project(camera);
  const vis = $('sLbl').checked && tmpV.z < 1 && Math.abs(tmpV.x) < 1.1 && Math.abs(tmpV.y) < 1.1;
  d.hidden = !vis; if (!vis) return;
  d.style.left = ((tmpV.x + 1) / 2 * innerWidth) + 'px'; d.style.top = ((1 - tmpV.y) / 2 * innerHeight) + 'px';
  if (sub != null) d.lastChild.textContent = sub;
}

// ---------- шкала времени ----------
const TL_MIN = 1 / 60, TL_MAX = 120; // от 1 минуты до 5 суток
const tlPos = h => clamp(Math.log(h / TL_MIN) / Math.log(TL_MAX / TL_MIN), 0, 1) * 100;
{
  const ticks = [[1 / 60, '1 мин'], [10 / 60, '10 мин'], [1, '1 ч'], [6, '6 ч'], [24, '1 сут'], [48, '2 сут'], [120, '5 сут']];
  $('tlTicks').innerHTML = ticks.map(([h, t]) => `<span style="left:${tlPos(h)}%">${t}</span>`).join('');
}
function drawMarks() {
  document.querySelectorAll('#tlBar .mk').forEach(e => e.remove());
  const eta = arrivalHours(+$('v0').value, st.amb.v), fl = +$('fl').value;
  const marks = [[8.3 / 60, 'x', 'рентген 8,3 мин'], [eta, 'c', `CME ${isFinite(eta) ? eta.toFixed(0) + ' ч' : 'не долетит'}`]];
  if (fl >= 2.5) marks.push([0.5, 'p', 'протоны ~30 мин']);
  for (const [h, c, t] of marks) {
    if (!isFinite(h)) continue;
    const d = document.createElement('div'); d.className = 'mk ' + c; d.style.left = tlPos(h) + '%';
    d.innerHTML = `<span>${t}</span>`; $('tlBar').append(d);
  }
}

// ---------- UI ----------
const fmtH = h => h < 1 ? `${(h * 60).toFixed(0)} мин` : h < 48 ? `${h.toFixed(1)} ч` : `${(h / 24).toFixed(1)} сут`;
const spd = () => 10 ** +$('spd').value; // модельных часов в секунду
function syncLabels() {
  $('v0v').textContent = $('v0').value + ' км/с';
  $('bcv').textContent = (+$('bc').value > 0 ? '+' : '') + $('bc').value + ' нТл';
  $('flv').textContent = flareName(+$('fl').value);
  const s = spd(); $('spdv').textContent = s < 1 ? `${(s * 60).toFixed(0)} мин/с` : `${s.toFixed(1)} ч/с`;
  drawMarks();
}
for (const id of ['v0', 'bc', 'fl', 'spd']) $(id).addEventListener('input', syncLabels);

function setPreset(name) {
  document.querySelectorAll('#presets button').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === name));
  const p = name === 'snapshot' ? snapPreset() : PRESETS[name];
  if (!p) return;
  st.amb = { ...p.amb };
  $('v0').value = p.v0; $('bc').value = p.bc; $('fl').value = p.fl;
  st.cme = null; st.t = null; st.kp = respond(st.amb).kp;
  syncLabels();
  if (p.go) launch();
}
function launch() {
  st.cme = { v0: +$('v0').value, bc: +$('bc').value, fl: +$('fl').value };
  st.t = 0; st.paused = false; $('pause').setAttribute('aria-pressed', 'false');
  drawMarks();
}
$('presets').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setPreset(b.dataset.p); });
$('launch').onclick = launch;
$('pause').onclick = () => { st.paused = !st.paused; $('pause').setAttribute('aria-pressed', st.paused); };
$('jump').onclick = () => {
  if (!st.cme) launch();
  const eta = arrivalHours(st.cme.v0, st.amb.v);
  if (isFinite(eta)) { st.t = Math.max(st.t, eta - 1.5); if (spd() > 1) $('spd').value = 0; syncLabels(); }
};
const VIEWS = { line: [[20, 70, 330], [17, 0, 0]], mag: [[14, 26, 70], [-4, 0, 0]] };
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { const v = VIEWS[b.dataset.view]; camera.position.set(...v[0]); controls.target.set(...v[1]); });
$('reset').onclick = () => { st.cme = null; st.t = null; };
$('toggle').onclick = () => { const p = $('panel'); p.classList.toggle('hide'); $('toggle').setAttribute('aria-expanded', !p.classList.contains('hide')); };
$('sFl').onchange = () => fieldGroup.visible = $('sFl').checked;
$('sMp').onchange = () => mpMesh.visible = bsMesh.visible = $('sMp').checked;
$('sWind').onchange = () => wind.visible = $('sWind').checked;
$('sCut').onchange = () => { mpMesh.material.clippingPlanes = bsMesh.material.clippingPlanes = clipOn(); };
mpMesh.material.clippingPlanes = bsMesh.material.clippingPlanes = clipOn();

// ---------- снимок NOAA ----------
function lastValid(a, f) { for (let i = a.length - 1; i >= 0; i--) if (a[i][f] != null) return a[i]; return null; }
function snapPreset() {
  if (!SNAP) return PRESETS.quiet;
  const w = lastValid(SNAP.wind, 'proton_speed'), m = lastValid(SNAP.mag, 'bt');
  const bt = m ? m.bt : 5, bz = m ? m.bz_gsm : 0;
  return { amb: { n: w ? Math.max(w.proton_density, 0.5) : 5, v: w ? w.proton_speed : 400, bt, by: Math.sqrt(Math.max(bt * bt - bz * bz, 0)), bz, T: 1e5 },
    v0: 1000, bc: -15, fl: 2.7 };
}
function spark(cv, series, opt) {
  const dpr = Math.min(devicePixelRatio, 2), W = cv.clientWidth * dpr, H = cv.clientHeight * dpr;
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d'); g.clearRect(0, 0, W, H);
  const t0 = opt.t0, t1 = opt.t1, X = t => (t - t0) / (t1 - t0) * W;
  g.font = `${10 * dpr}px IBM Plex Mono, monospace`;
  for (const [y, t] of opt.grid || []) {
    const py = H - (y - opt.lo) / (opt.hi - opt.lo) * H;
    g.strokeStyle = '#2b2933'; g.beginPath(); g.moveTo(0, py); g.lineTo(W, py); g.stroke();
    g.fillStyle = '#6f6c7b'; g.fillText(t, 3 * dpr, py - 2 * dpr);
  }
  for (const s of series) {
    g.strokeStyle = s.color; g.lineWidth = 1.5 * dpr; g.beginPath(); let on = false;
    for (const [t, y] of s.pts) {
      if (y == null) { on = false; continue; }
      const py = H - (s.map(y) - s.lo) / (s.hi - s.lo) * H;
      on ? g.lineTo(X(t), py) : g.moveTo(X(t), py); on = true;
    }
    g.stroke();
  }
}
function drawSnap() {
  if (!SNAP) return;
  const T = s => Date.parse(s.replace(/Z?$/, 'Z'));
  const xr = SNAP.xray.map(r => [T(r.t), r.flux > 0 ? r.flux : null]);
  const t0 = xr[0][0], t1 = xr[xr.length - 1][0];
  const lg = y => Math.log10(y);
  spark($('spX'), [{ pts: xr, color: '#ffb35c', map: lg, lo: -8.5, hi: -3.5 }],
    { t0, t1, lo: -8.5, hi: -3.5, grid: [[-8, 'A'], [-7, 'B'], [-6, 'C'], [-5, 'M'], [-4, 'X']] });
  const wv = SNAP.wind.map(r => [T(r.t), r.proton_speed]), bz = SNAP.mag.map(r => [T(r.t), r.bz_gsm]);
  const w0 = Math.min(wv[0][0], bz[0][0]), w1 = Math.max(wv[wv.length - 1][0], bz[bz.length - 1][0]);
  spark($('spV'), [
    { pts: wv, color: '#7fd0ff', map: y => y, lo: 200, hi: 900 },
    { pts: bz, color: '#ffb35c', map: y => y, lo: -20, hi: 20 },
  ], { t0: w0, t1: w1, lo: -20, hi: 20, grid: [[0, 'Bz 0 · 550 км/с']] });
  const w = lastValid(SNAP.wind, 'proton_speed'), m = lastValid(SNAP.mag, 'bt'), kp = SNAP.kp[SNAP.kp.length - 1];
  const order = c => 'ABCMX'.indexOf(c[0]) * 10 + parseFloat(c.slice(1));
  const top = SNAP.flares.reduce((a, f) => !a || order(f.max_class) > order(a.max_class) ? f : a, null);
  const kv = [
    ['Ветер у L1', w ? `${w.proton_speed.toFixed(0)} км/с · ${w.proton_density.toFixed(1)} см⁻³` : '—'],
    ['ММП Bt / Bz', m ? `${m.bt.toFixed(1)} / ${m.bz_gsm.toFixed(1)} нТл` : '—'],
    ['Kp (последний)', kp ? `${kp.kp.toFixed(2)} · ${kp.t.slice(5, 16).replace('T', ' ')} UTC` : '—'],
    ['Сильнейшая вспышка 7 сут', top ? `${top.max_class} · ${top.max_time.slice(5, 16).replace('T', ' ')}` : '—'],
    ['Вспышек ≥ M за 7 сут', String(SNAP.flares.filter(f => 'MX'.includes(f.max_class[0])).length)],
  ];
  $('snapKv').innerHTML = kv.map(([a, b]) => `<span>${a}</span><span>${b}</span>`).join('');
  $('snapDate').textContent = `Загружено ${SNAP.fetched.replace('T', ' ').replace('Z', ' UTC')}. Источник: ${SNAP.source}. Это снимок: страница не обновляет данные сама.`;
}

// ---------- кадр ----------
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', () => { resize(); drawSnap(); });
resize();

let last = performance.now(), hudT = 0, sig = '';
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1); last = now;
  if (st.t != null && !st.paused) st.t += dt * spd();
  if (st.t != null && st.t > 240) { st.t = null; st.cme = null; }

  // условия у Земли (на расстоянии ~15 R⊕, перед ударной волной)
  const up = plasmaAt(st.amb, st.cme, st.t, 15 * RE); st.up = up;
  const res = respond(up), P = res.P, target = res.s;
  const kRate = 1 - Math.exp(-dt * spd() / 0.05); // отклик магнитопаузы ~3 мин модельного времени
  st.s = { r0: lerp(st.s.r0, target.r0, st.t == null ? 1 : kRate), alpha: lerp(st.s.alpha, target.alpha, st.t == null ? 1 : kRate) };
  const M = res.M;
  st.R = bowStandoff(st.s.r0, M);
  const kpI = res.kp;
  st.kp = lerp(st.kp, kpI, st.t == null ? 1 : 1 - Math.exp(-dt * spd() / 1.5)); // запаздывание ~1,5 ч (стилизация)

  const key = st.s.r0.toFixed(3) + st.s.alpha.toFixed(3) + st.R.toFixed(2);
  if (key !== sig) {
    sig = key;
    fillShell(mpGeo, th => rMp(th, st.s), 165 * D2R, -80);
    fillShell(bsGeo, th => rBs(th, st.R), 148 * D2R, -80);
    buildField(st.s);
  }
  if (wind.visible) stepWind(dt, st.s, st.R);

  // вспышка, рентген и протоны
  const t = st.t, fl = st.cme ? st.cme.fl : 0;
  const flash = t != null ? Math.exp(-t / (0.3 + 0.1 * fl)) * (t >= 0 ? 1 : 0) : 0;
  sunGlow.scale.setScalar(50 + 110 * flash * (fl / 4));
  sun.material.color.setRGB(1, 0.82 + 0.18 * flash, 0.48 + 0.5 * flash);
  const xr = t != null && t > 8.3 / 60 ? Math.exp(-(t - 8.3 / 60) / (0.4 + 0.1 * fl)) * sstep(1.5, 3.5, fl) : 0;
  const pca = t != null && fl >= 2.5 ? sstep(0.4, 1.2, t) * Math.exp(-Math.max(t - 1.2, 0) / 30) * sstep(2.5, 3.5, fl) : 0;
  const u = auroraMat.uniforms;
  u.lam0.value = auroraLat(st.kp); u.wid.value = 3 + 0.9 * st.kp; u.gain.value = 0.08 + 0.92 * sstep(0.5, 8, st.kp);
  u.time.value = now / 1000; u.xr.value = xr; u.pca.value = pca;

  // CME
  let frontX = null;
  if (st.cme && t != null) {
    const f = dbm(t * 3600, st.cme.v0, st.amb.v);
    const dF = (AU - f.r) / RE, dC = (AU - f.r + SHEATH) / RE;
    frontX = toScene(dF);
    const rf = SUN_X - frontX, rc = SUN_X - toScene(dC);
    cmeFront.visible = rf > 15; cmeCloud.visible = rc > 15 && rc < SUN_X + 170;
    cmeFront.scale.setScalar(Math.max(rf, 1)); cmeCloud.scale.setScalar(Math.max(rc, 1));
    const fade = 1 - sstep(SUN_X + 40, SUN_X + 170, rf);
    cmeFront.material.uniforms.a.value = 0.35 * fade; cmeFront.visible &&= fade > 0.01;
    cmeCloud.material.uniforms.a.value = 0.25 * (1 - sstep(SUN_X + 40, SUN_X + 170, rc));
  } else cmeFront.visible = cmeCloud.visible = false;

  controls.update();
  renderer.render(scene, camera);

  // подписи
  place('sun', sun.position.clone().add(new THREE.Vector3(0, 16, 0)), '1 а.е., расстояние сжато');
  place('earth', new THREE.Vector3(0, -2.2, 0));
  place('mp', new THREE.Vector3(st.s.r0 * 0.94, st.s.r0 * 0.36, 0), `${st.s.r0.toFixed(1)} R⊕`);
  place('bs', new THREE.Vector3(st.R * 0.9, st.R * 0.6, 0), `${st.R.toFixed(1)} R⊕`);
  place('tail', new THREE.Vector3(-45, tailRho(st.s, -45) + 2, 0), 'обрезан на 80 R⊕');
  place('aur', new THREE.Vector3(0, 1.55, 0), `≥ ${auroraLat(st.kp).toFixed(0)}° маг. шир.`);
  if (frontX != null && cmeFront.visible) place('cme', new THREE.Vector3(frontX, 10, 0), `${dbm(t * 3600, st.cme.v0, st.amb.v).v.toFixed(0)} км/с`);
  else LBL.cme.hidden = true;

  if (now - hudT > 120) { hudT = now; hud(up, P, M); }
  requestAnimationFrame(frame);
}

function hud(up, P, M) {
  const reg = ['обычный ветер', 'оболочка CME (за ударом)', 'магнитное облако', 'хвост выброса'][up.region];
  const rows = [
    ['Плазма', reg],
    ['Скорость / n', `${up.v.toFixed(0)} км/с · ${up.n.toFixed(1)} см⁻³`],
    ['Bz / Bt', `${up.bz.toFixed(1)} / ${up.bt.toFixed(1)} нТл`],
    ['Давление', `${P.toFixed(2)} нПа`],
    ['Магнитопауза r₀', `${st.s.r0.toFixed(1)} R⊕`],
    ['Ударная волна', `${st.R.toFixed(1)} R⊕ · M=${M.toFixed(1)}`],
    ['Kp (оценка)', st.kp.toFixed(1)],
    ['Сияния до', `${auroraLat(st.kp).toFixed(0)}° маг. шир.`],
  ];
  const geo = st.s.r0 < 6.6 ? '<div class="note" style="color:#ff9b9b">Магнитопауза внутри геостационарной орбиты (6,6 R⊕): спутники GEO оказались в солнечном ветре.</div>' : '';
  let head = 'Сейчас у Земли';
  if (st.cme && st.t != null) {
    const eta = arrivalHours(st.cme.v0, st.amb.v);
    head = `Вспышка ${flareName(st.cme.fl)} + CME · T+${fmtH(st.t)}`;
    rows.unshift(['Прибытие CME', isFinite(eta) ? (st.t < eta ? `через ${fmtH(eta - st.t)}` : `${fmtH(st.t - eta)} назад`) : 'не долетит']);
    $('tlNow').style.left = tlPos(Math.max(st.t, TL_MIN)) + '%'; $('tlNow').hidden = false;
  } else $('tlNow').hidden = true;
  $('hudT').textContent = head;
  $('hudKv').innerHTML = rows.map(([a, b]) => `<span>${a}</span><span>${b}</span>`).join('');
  const old = $('hud').querySelector('.note'); if (old) old.remove();
  if (geo) $('hud').insertAdjacentHTML('beforeend', geo);
}

// ---------- старт ----------
fetch('magnetosphere-data/snapshot.json').then(r => r.ok ? r.json() : null).catch(() => null).then(s => {
  SNAP = s;
  if (!s) $('snapDate').textContent = 'Снимок не загрузился: показан тихий ветер.';
  drawSnap();
  setPreset(s ? 'snapshot' : 'quiet');
  $('msg').hidden = true;
  requestAnimationFrame(frame);
});
syncLabels();

// для проверки в консоли
window.__mag = { core, respond, plasmaAt, arrivalHours, dbm, st, camera, controls, wind };
