// Планета Земля: навигационный центр для городов и атмосферы.
// Реальные данные: облачность, ветер 10 м и давление NOAA GFS по часам f000…f024 (atmosphere-data/surface-hours.json),
// береговая линия (atmosphere-data/coast.json), дневная карта и ночные огни (earth-data/*.jpg).
// Вычислено здесь: положение Солнца на дату, перенос частиц RK2, центры циклонов по давлению.
import * as THREE from 'three';

const $ = id => document.getElementById(id);
const D2R = Math.PI / 180, RE_KM = 6371, RE_M = 6.371e6;

// ---------- города: единый массив в earth-data/cities.json ----------
// Поле page обновляет earth-data/build_cities.py по наличию docs/city-<id>.html на диске.
let CITIES = [];
const pageOf = c => `city-${c.id}.html`;

// ---------- утилиты ----------
const vec = (lon, lat, r = 1) => {
  const lo = lon * D2R, la = lat * D2R, c = Math.cos(la);
  return new THREE.Vector3(r * c * Math.cos(lo), r * Math.sin(la), -r * c * Math.sin(lo));
};
const toLL = v => { const n = v.clone().normalize(); return [Math.atan2(-n.z, n.x) / D2R, Math.asin(n.y) / D2R]; };
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const i16 = s => new Int16Array(bytes(s).buffer);
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const smooth = t => t * t * t * (t * (t * 6 - 15) + 10);
const wrap180 = x => ((((x + 180) % 360) + 360) % 360) - 180;

// Подсолнечная точка (упрощённый алгоритм Астрономического альманаха, точность ~0,01°)
function subsolar(date) {
  const n = date.getTime() / 864e5 - 10957.5; // сутки от J2000.0
  const L = 280.460 + 0.9856474 * n, g = (357.528 + 0.9856003 * n) * D2R;
  const lam = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * D2R, eps = (23.439 - 4e-7 * n) * D2R;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)) / D2R;
  const gmst = 280.46061837 + 360.98564736629 * n;
  return [wrap180(ra - gmst), dec / D2R];
}

// ---------- рендер ----------
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({canvas, antialias: true, logarithmicDepthBuffer: true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // шейдеры работают прямо в sRGB-значениях
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 1e-4, 100);
const sunDir = new THREE.Vector3(1, 0, 0);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  // глобус в центре свободной области справа от панели
  const pw = w > 720 ? 312 : 0;
  camera.aspect = (w + pw) / h;
  if (pw) camera.setViewOffset(w + pw, h, 0, 0, w, h); else camera.clearViewOffset();
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// звёзды
{
  const N = 6000, p = new Float32Array(N * 3), c = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const v = new THREE.Vector3().randomDirection().multiplyScalar(60);
    p.set([v.x, v.y, v.z], i * 3);
    const b = Math.pow(Math.random(), 3) * 0.9 + 0.1, t = Math.random();
    c.set([b * (0.8 + 0.2 * t), b * 0.88, b * (1.05 - 0.25 * t)], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  var starMat = new THREE.PointsMaterial({size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false});
  scene.add(new THREE.Points(g, starMat));
}

const loadTex = url => new Promise((res, rej) => new THREE.TextureLoader().load(url, t => { t.anisotropy = 8; res(t); }, undefined, () => rej(new Error(url))));

const earthMat = new THREE.ShaderMaterial({
  uniforms: {
    day: {value: null}, night: {value: null}, clouds: {value: null}, sun: {value: sunDir},
    cloudOn: {value: 1}, lightsOn: {value: 1}
  },
  vertexShader: `
    varying vec3 vN; varying vec3 vP; varying vec2 vUv;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main(){ vUv = uv; vN = normalize(position); vP = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader: `
    uniform sampler2D day, night, clouds; uniform vec3 sun; uniform float cloudOn, lightsOn;
    varying vec3 vN; varying vec3 vP; varying vec2 vUv;
    #include <logdepthbuf_pars_fragment>
    float cloudAt(vec3 n){ float lat = asin(clamp(n.y,-1.,1.)); float lon = atan(-n.z, n.x);
      return texture2D(clouds, vec2(fract(lon/6.2831853), .5 - lat/3.14159265)).r; }
    void main(){
      #include <logdepthbuf_fragment>
      vec3 n = normalize(vN), v = normalize(cameraPosition - vP);
      float mu = dot(n, sun);
      vec3 dc = texture2D(day, vUv).rgb;
      float water = smoothstep(.04, .16, dc.b - max(dc.r, dc.g));
      // тень облаков: смещение к Солнцу
      float sh = cloudOn * smoothstep(.3, 1., cloudAt(normalize(n + sun * .006))) * .45;
      float lit = smoothstep(-.035, .3, mu) * (.35 + .65 * clamp(mu * 1.6, 0., 1.)) + .15 * smoothstep(-.035, .05, mu) * (1. - smoothstep(.05, .3, mu));
      vec3 col = dc * (.025 + 1.05 * lit) * (1. - sh);
      // блик океана
      vec3 h = normalize(sun + v);
      col += vec3(1., .93, .8) * pow(max(dot(n, h), 0.), 70.) * water * .75 * (1. - sh) * step(0., mu);
      // ночные огни за терминатором
      float nightK = smoothstep(-.02, -.12, mu); // огни после захода Солнца (−1…−7°)
      vec3 nl = texture2D(night, vUv).rgb;
      vec3 lights = pow(max(nl - .06, 0.), vec3(1.4)) * vec3(1.9, 1.5, 1.05) * 2.4;
      col += lights * nightK * lightsOn * (1. - cloudOn * cloudAt(n) * .7);
      // сумерки: тёплая полоса у терминатора
      col += vec3(.5, .22, .06) * exp(-pow((mu + .02) / .06, 2.)) * .2;
      // воздушная перспектива и голубой край
      float fr = pow(1. - max(dot(n, v), 0.), 3.);
      vec3 air = mix(vec3(.9, .45, .2), vec3(.35, .62, 1.), smoothstep(-.1, .35, mu));
      col = mix(col, air * smoothstep(-.25, .25, mu), fr * .75);
      gl_FragColor = vec4(col, 1.);
    }`
});
const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 384, 192), earthMat);
scene.add(earth);

const cloudMat = new THREE.ShaderMaterial({
  uniforms: {clouds: {value: null}, sun: {value: sunDir}, fade: {value: 1}},
  transparent: true, depthWrite: false,
  vertexShader: `varying vec3 vN; varying vec3 vP;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main(){ vN = normalize(position); vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
    #include <logdepthbuf_vertex>
    }`,
  fragmentShader: `uniform sampler2D clouds; uniform vec3 sun; uniform float fade; varying vec3 vN; varying vec3 vP;
    #include <logdepthbuf_pars_fragment>
    void main(){
      #include <logdepthbuf_fragment>
      vec3 n = normalize(vN);
      float lat = asin(clamp(n.y,-1.,1.)), lon = atan(-n.z, n.x);
      float c = texture2D(clouds, vec2(fract(lon/6.2831853), .5 - lat/3.14159265)).r;
      float a = pow(smoothstep(.3, 1., c), 1.4) * .85 * fade;
      float mu = dot(n, sun);
      float lit = smoothstep(-.06, .2, mu);
      vec3 col = mix(vec3(.03,.035,.06), mix(vec3(1., .62, .42), vec3(1.), smoothstep(.0, .3, mu)), lit);
      vec3 v = normalize(cameraPosition - vP);
      a *= mix(1., .55, pow(1. - max(dot(n, v), 0.), 4.));
      gl_FragColor = vec4(col, a);
    }`
});
const cloudShell = new THREE.Mesh(new THREE.SphereGeometry(1.006, 256, 128), cloudMat);
scene.add(cloudShell);

// атмосфера: свечение у края по прицельному расстоянию луча
const atmoMat = new THREE.ShaderMaterial({
  uniforms: {sun: {value: sunDir}},
  side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `varying vec3 vP;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
    #include <logdepthbuf_vertex>
    }`,
  fragmentShader: `uniform vec3 sun; varying vec3 vP;
    #include <logdepthbuf_pars_fragment>
    void main(){
      #include <logdepthbuf_fragment>
      vec3 d = normalize(vP - cameraPosition);
      float t = -dot(cameraPosition, d);
      vec3 cp = cameraPosition + d * max(t, 0.);
      float p = length(cp);
      float hgt = max(p - 1., 0.);
      float dens = exp(-hgt / .0075) * smoothstep(1.03, 1.0, p);
      float mu = dot(normalize(cp), sun);
      float lit = smoothstep(-.3, .2, mu);
      vec3 col = mix(vec3(1., .45, .18), vec3(.32, .58, 1.), smoothstep(-.05, .35, mu));
      float forward = pow(max(dot(d, sun), 0.), 8.) * .6;
      gl_FragColor = vec4(col * dens * (lit * 1.25 + forward), 1.);
    }`
});
scene.add(new THREE.Mesh(new THREE.SphereGeometry(1.03, 192, 96), atmoMat));

// ---------- управление камерой: долгота/широта цели, высота, наклон ----------
const cam = {lon: -50, lat: 5, alt: 2.4, tilt: 0};
let flight = null, idle = 0;

function placeCamera() {
  const T = vec(cam.lon, cam.lat);
  const up = T.clone().normalize();
  const north = new THREE.Vector3(0, 1, 0).sub(up.clone().multiplyScalar(up.y)).normalize();
  const tilt = cam.tilt * D2R;
  const dir = up.clone().multiplyScalar(Math.cos(tilt)).add(north.clone().multiplyScalar(-Math.sin(tilt)));
  camera.position.copy(T).add(dir.multiplyScalar(cam.alt));
  camera.up.copy(cam.tilt > 0.5 ? up : north);
  camera.lookAt(T);
  camera.near = Math.max(cam.alt * 0.05, 1e-4); camera.far = 100; camera.updateProjectionMatrix();
}

{
  let drag = null;
  canvas.addEventListener('pointerdown', e => { drag = {x: e.clientX, y: e.clientY, b: e.button || (e.shiftKey ? 2 : 0)}; canvas.setPointerCapture(e.pointerId); canvas.classList.add('drag'); flight = null; idle = 0; });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    if (drag.b === 2) { cam.tilt = clamp(cam.tilt + dy * 0.3, 0, maxTilt()); return; }
    const k = Math.min(cam.alt, 2) * 45 / Math.max(innerHeight, 400); // градусов на пиксель
    cam.lon = wrap180(cam.lon - dx * k / Math.max(Math.cos(cam.lat * D2R), 0.2));
    cam.lat = clamp(cam.lat + dy * k, -85, 85);
  });
  const end = () => { drag = null; canvas.classList.remove('drag'); };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => { e.preventDefault(); flight = null; idle = 0; cam.alt = clamp(cam.alt * Math.exp(e.deltaY * 0.0012), 0.012, 8); cam.tilt = Math.min(cam.tilt, maxTilt()); }, {passive: false});
}
const maxTilt = () => clamp(70 - (cam.alt - 0.02) * 120, 0, 70);

// полёт: слерп по большому кругу, высота по дуге (подъём в космос пропорционален расстоянию), наклон в конце
function flyTo(lon, lat, alt, tilt, then) {
  const a = vec(cam.lon, cam.lat), b = vec(lon, lat);
  const ang = a.angleTo(b);
  const peak = Math.max(cam.alt, alt, 0.25 + ang * 0.9);
  flight = {a, b, ang, alt0: cam.alt, alt1: alt, peak, tilt0: cam.tilt, tilt1: tilt, t: 0,
    dur: 2.2 + ang * 1.2 + Math.abs(Math.log(cam.alt / alt)) * 0.35, then};
}
function stepFlight(dt) {
  const f = flight; f.t = Math.min(1, f.t + dt / f.dur);
  const s = smooth(f.t);
  const p = f.ang < 1e-6 ? f.b.clone() : f.a.clone().multiplyScalar(Math.sin((1 - s) * f.ang)).add(f.b.clone().multiplyScalar(Math.sin(s * f.ang))).divideScalar(Math.sin(f.ang));
  [cam.lon, cam.lat] = toLL(p);
  // высота: логарифмическая интерполяция + горб к peak
  const la = Math.log(f.alt0), lb = Math.log(f.alt1), lp = Math.log(f.peak);
  const base = la + (lb - la) * s, hump = Math.max(0, lp - Math.max(la, lb) * 0.5 - Math.min(la, lb) * 0.5);
  cam.alt = Math.exp(base + hump * Math.sin(Math.PI * s));
  const tt = clamp((f.t - 0.55) / 0.45, 0, 1);
  cam.tilt = f.tilt0 * (1 - smooth(clamp(f.t / 0.3, 0, 1))) + f.tilt1 * smooth(tt);
  if (f.t >= 1) { flight = null; f.then?.(); }
}

// ---------- береговая линия ----------
const coastGroup = new THREE.Group(); scene.add(coastGroup);
function buildCoast(rings) {
  const pts = [];
  for (const r of rings) for (let i = 1; i < r.length; i++) {
    const a = vec(r[i - 1][0], r[i - 1][1], 1.0012), b = vec(r[i][0], r[i][1], 1.0012);
    pts.push(a.x, a.y, a.z, b.x, b.y, b.z);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  coastGroup.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({color: 0x9fd8ff, transparent: true, opacity: 0.35, depthWrite: false})));
}

// ---------- поле GFS ----------
let F = null; // {w,h,u,v,p,c}
function sampleUV(lon, lat) {
  const gx = (((lon % 360) + 360) % 360) / F.step, gy = clamp((90 - lat) / F.step, 0, F.h - 1.001);
  let x0 = Math.floor(gx); const fx = gx - x0, y0 = Math.floor(gy), fy = gy - y0;
  x0 %= F.w; const x1 = x0 + 1 === F.w ? 0 : x0 + 1, r0 = y0 * F.w, r1 = r0 + F.w;
  const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
  return [
    (F.u[r0 + x0] * w00 + F.u[r0 + x1] * w10 + F.u[r1 + x0] * w01 + F.u[r1 + x1] * w11) * 0.1,
    (F.v[r0 + x0] * w00 + F.v[r0 + x1] * w10 + F.v[r1 + x0] * w01 + F.v[r1 + x1] * w11) * 0.1];
}
function cloudTexture(c, w, h, t) {
  const o = t ? t.image.data : new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { // мягкость: пирамидальное ядро 5×5
    let s = 0, k = 0;
    for (let dy = -2; dy <= 2; dy++) { const yy = y + dy; if (yy < 0 || yy >= h) continue;
      for (let dx = -2; dx <= 2; dx++) { const q = 3 - Math.max(Math.abs(dx), Math.abs(dy)); s += q * c[yy * w + (x + dx + w) % w]; k += q; } }
    o[y * w + x] = Math.round(s / k * 2.55);
  }
  if (t) { t.needsUpdate = true; return t; }
  t = new THREE.DataTexture(o, w, h, THREE.RedFormat, THREE.UnsignedByteType);
  t.wrapS = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

// ---------- частицы ветра: кольцевой буфер сегментов, RK2 ----------
const K = 10; // длина хвоста в кадрах
const windMat = new THREE.ShaderMaterial({
  uniforms: {head: {value: 0}, K: {value: K}, sun: {value: sunDir}, gain: {value: .85}},
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute float spd; attribute float slot; uniform float head, K; uniform vec3 sun;
    varying float vA; varying vec3 vC;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    vec3 ramp(float s){ s = clamp(s / 25., 0., 1.);
      return s < .33 ? mix(vec3(.16,.32,1.), vec3(.1,.85,.95), s/.33) : s < .66 ? mix(vec3(.1,.85,.95), vec3(.95,.9,.35), (s-.33)/.33) : mix(vec3(.95,.9,.35), vec3(1.,.55,.45), (s-.66)/.34); }
    void main(){ float age = mod(head - slot + K, K); vA = (1. - age / K); vA *= vA;
      vC = ramp(spd) * (.55 + .45 * smoothstep(-.2, .2, dot(normalize(position), sun)));
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader: `varying float vA; varying vec3 vC; uniform float gain;
    #include <logdepthbuf_pars_fragment>
    void main(){
      #include <logdepthbuf_fragment>
      gl_FragColor = vec4(vC * vA * gain, 1.); }`
});
const wind = {n: 0, mesh: null, lon: null, lat: null, age: null, head: 0, acc: 0};
function buildWind(n) {
  if (wind.mesh) { scene.remove(wind.mesh); wind.mesh.geometry.dispose(); }
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(n * K * 6), spd = new Float32Array(n * K * 2), slot = new Float32Array(n * K * 2);
  for (let s = 0; s < K; s++) slot.fill(s, s * n * 2, (s + 1) * n * 2);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('spd', new THREE.BufferAttribute(spd, 1).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('slot', new THREE.BufferAttribute(slot, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.1);
  wind.mesh = new THREE.LineSegments(g, windMat); wind.mesh.frustumCulled = false; wind.mesh.renderOrder = 3;
  wind.mesh.visible = $('t-wind').checked;
  scene.add(wind.mesh);
  wind.n = n; wind.lon = new Float32Array(n); wind.lat = new Float32Array(n); wind.age = new Float32Array(n);
  for (let i = 0; i < n; i++) spawn(i, true);
}
function spawn(i, init) {
  wind.lon[i] = Math.random() * 360 - 180; wind.lat[i] = Math.asin(Math.random() * 2 - 1) / D2R;
  wind.age[i] = init ? Math.random() * 90 : 40 + Math.random() * 70;
}
const R_WIND = 1.0085;
function stepWind() {
  const n = wind.n, h = wind.head = (wind.head + 1) % K, pos = wind.mesh.geometry.attributes.position, sp = wind.mesh.geometry.attributes.spd;
  const P = pos.array, S = sp.array, dt = 1500; // секунд модели за кадр
  const k = dt / RE_M / D2R;
  for (let i = 0; i < n; i++) {
    let lo = wind.lon[i], la = wind.lat[i];
    const o = (h * n + i) * 6;
    if (--wind.age[i] <= 0 || la > 84 || la < -84) {
      spawn(i, false); lo = wind.lon[i]; la = wind.lat[i];
      const a = sphXYZ(lo, la, R_WIND); P[o] = P[o + 3] = a[0]; P[o + 1] = P[o + 4] = a[1]; P[o + 2] = P[o + 5] = a[2];
      S[(h * n + i) * 2] = S[(h * n + i) * 2 + 1] = 0; continue;
    }
    const [u1, v1] = sampleUV(lo, la), c1 = Math.max(Math.cos(la * D2R), 0.05);
    const ml = lo + u1 * k / c1 * 0.5, ma = la + v1 * k * 0.5;
    const [u2, v2] = sampleUV(ml, ma), c2 = Math.max(Math.cos(ma * D2R), 0.05);
    const nlo = wrap180(lo + u2 * k / c2), nla = la + v2 * k;
    const a = sphXYZ(lo, la, R_WIND), b = sphXYZ(nlo, nla, R_WIND);
    P[o] = a[0]; P[o + 1] = a[1]; P[o + 2] = a[2]; P[o + 3] = b[0]; P[o + 4] = b[1]; P[o + 5] = b[2];
    const s = Math.hypot(u2, v2); S[(h * n + i) * 2] = S[(h * n + i) * 2 + 1] = s;
    wind.lon[i] = nlo; wind.lat[i] = nla;
  }
  const upd = (attr, off, cnt) => { if (attr.addUpdateRange) { attr.clearUpdateRanges?.(); attr.addUpdateRange(off, cnt); } else attr.updateRange = {offset: off, count: cnt}; attr.needsUpdate = true; };
  upd(pos, h * n * 6, n * 6); upd(sp, h * n * 2, n * 2);
  windMat.uniforms.head.value = h;
}
function sphXYZ(lon, lat, r) {
  const lo = lon * D2R, la = lat * D2R, c = Math.cos(la);
  return [r * c * Math.cos(lo), r * Math.sin(la), -r * c * Math.sin(lo)];
}

// ---------- циклоны и антициклоны: экстремумы сглаженного давления на сетке 1° ----------
// Центр — локальный экстремум PRMSL в окне ±6° с глубиной: среднее давление на кольце 8° отличается
// от центра не меньше чем на 3 гПа (циклон) или 2 гПа (антициклон). Абсолютных порогов нет: летом
// в Южном полушарии субтропические антициклоны ~1020 гПа, а термические депрессии ~1005 гПа.
const systems = []; // {lon, lat, p, low, depth, spin, mesh, el}
function findSystems(p, w, h) { // p — давление ×10 гПа на сетке 1°
  const q = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { // среднее 3×3 узла
    let s = 0, k = 0;
    for (let j = -1; j <= 1; j++) { const yy = clamp(y + j, 0, h - 1); for (let i = -1; i <= 1; i++) { s += p[yy * w + ((x + i + w) % w)]; k++; } }
    q[y * w + x] = s / k * 0.1;
  }
  const R = 6, RING = 8, out = [];
  for (let y = 10; y < h - 10; y++) {
    const lat = 90 - y; if (Math.abs(lat) < 10 || Math.abs(lat) > 78) continue; // у экватора поле давления плоское
    const cl = Math.max(Math.cos(lat * D2R), 0.3);
    for (let x = 0; x < w; x++) {
      const i = y * w + x, v = q[i];
      let mn = true, mx = true; // при равенстве побеждает первый узел: плато даёт один центр
      for (let j = -R; j <= R && (mn || mx); j++) for (let k = -R; k <= R; k++) {
        if (!j && !k) continue;
        const o = (y + j) * w + (x + k + w) % w, u = q[o];
        if (u < v || (u === v && o < i)) mn = false;
        if (u > v || (u === v && o < i)) mx = false;
      }
      if (!mn && !mx) continue;
      let s = 0;
      for (let a = 0; a < 24; a++) {
        const t = a / 24 * 2 * Math.PI, yy = clamp(Math.round(y + RING * Math.sin(t)), 0, h - 1);
        s += q[yy * w + ((Math.round(x + RING * Math.cos(t) / cl) % w) + w) % w];
      }
      const depth = (s / 24 - v) * (mn ? 1 : -1);
      if (depth >= (mn ? 3 : 2)) out.push({lon: wrap180(x), lat, p: v, low: mn, depth});
    }
  }
  out.sort((a, b) => b.depth - a.depth); // соседние центры одного знака ближе 10° — оставляем глубже
  const kept = [];
  for (const s of out) if (!kept.some(o => o.low === s.low && Math.hypot(wrap180(o.lon - s.lon) * Math.cos(s.lat * D2R), o.lat - s.lat) < 10)) kept.push(s);
  return kept;
}
const sysGroup = new THREE.Group(); scene.add(sysGroup);
// Вихрь рисуется не лентами, а одним диском: фрагментный шейдер считает рисунок в полярных координатах.
// Рукава — логарифмическая спираль θ = θ0 − spin·pitch·ln ρ (угол закрутки постоянен, как у настоящих
// облачных полос), сужаются к концу; диск изогнут по сфере (вершинный шейдер), чтобы у края не «висел».
// Смешивание премультиплицированное: часть цвета ложится обычным слоем, часть добавляется как свечение,
// а лёгкая тень под рукавами (альфа без цвета) отделяет их от белых облаков.
const SYS_R = 0.075, SYS_LIFT = 1.009;
const sysGeo = new THREE.PlaneGeometry(2, 2, 16, 16);
const SYS_VERT = `uniform float size; varying vec2 vP;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main(){ vP = position.xy; vec2 q = position.xy * size;
    vec3 p = vec3(q, sqrt(max(${SYS_LIFT * SYS_LIFT} - dot(q, q), 0.)) - ${SYS_LIFT});
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
    #include <logdepthbuf_vertex>
  }`;
const SYS_FRAG = `uniform vec3 inner; uniform vec3 mid; uniform vec3 outer; uniform float op; uniform float time;
  uniform float flow; uniform float spin; uniform float arms; uniform float pitch; uniform float strength; uniform float eye; uniform float shadow;
  varying vec2 vP;
  #include <logdepthbuf_pars_fragment>
  void main(){
    #include <logdepthbuf_fragment>
    float rho = length(vP); if (rho > 1.) discard;
    float lr = log(max(rho, .015)), th = atan(vP.y, vP.x);
    float a = .5 + .5 * cos(arms * (th + spin * pitch * lr));          // 1 — ось рукава
    float sharp = mix(1.8, 11., smoothstep(.08, 1., rho));                 // рукав сужается к концу
    float arm = pow(a, sharp);
    float halo = pow(a, 1.4);                                            // широкое мягкое свечение вокруг рукава
    float env = smoothstep(1., .62, rho) * smoothstep(.03, .16, rho);     // рукава гаснут к краю и у центра
    float beads = .55 + .45 * smoothstep(.2, 1., .5 + .5 * sin(6.2831853 * (lr * 1.4 + time * .28 * flow)));
    float core = exp(-rho * rho / (.018 + .02 * strength));              // горячее ядро
    float eyeHole = mix(1., smoothstep(.35 * eye, eye, rho), step(.001, eye));
    float wall = eye > 0. ? exp(-pow((rho - eye * 1.25) / (eye * .4), 2.)) : 0.;
    vec3 col = mix(inner, mid, smoothstep(.05, .45, rho)); col = mix(col, outer, smoothstep(.45, .95, rho));
    float k = op * (.55 + .45 * strength);
    float body = clamp(arm * beads * env * 1.1 + core * .75 + wall * .9, 0., 1.) * eyeHole;
    float glow = (halo * env * .32 + core * .35 + wall * .5) * eyeHole;
    float shade = halo * env * .18 * shadow;                             // тень: затемняет фон, не добавляя цвета; гаснет быстрее спирали
    gl_FragColor = vec4(col * k * (body + glow), k * clamp(body + shade, 0., 1.));
  }`;
const SYS_COL = {true: [0xfff1b8, 0xff8c3a, 0xff2a3c], false: [0xe4f3ff, 0x6fa8ff, 0x3a4dff]};
function sysMaterial(s, strength) {
  const [i, m, o] = SYS_COL[s.low].map(c => new THREE.Color(c));
  return new THREE.ShaderMaterial({
    uniforms: {inner: {value: i}, mid: {value: m}, outer: {value: o}, op: {value: 1}, shadow: {value: 1}, time: {value: 0},
      flow: {value: s.low ? 1 : -1}, spin: {value: s.spin}, size: {value: SYS_R},
      arms: {value: s.low ? 3 : 4}, pitch: {value: s.low ? 2.8 + 0.9 * strength : 2.2}, strength: {value: strength},
      eye: {value: s.low && strength > 0.55 ? 0.05 + 0.04 * strength : 0}},
    vertexShader: SYS_VERT, fragmentShader: SYS_FRAG,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor});
}
function buildSystems(list) {
  for (const s of systems) { sysGroup.remove(s.mesh); s.mesh.material.dispose(); s.el.remove(); }
  systems.length = 0;
  for (const s of list) {
    // в Северном полушарии циклон вращается против часовой стрелки (вид сверху), в Южном — по часовой; антициклон — наоборот
    s.spin = (s.low ? 1 : -1) * (s.lat >= 0 ? 1 : -1);
    // сила вихря — глубина центра относительно кольца 8°: от порога отбора до ~20 гПа (циклон) / ~12 гПа (антициклон)
    s.strength = clamp((s.depth - (s.low ? 3 : 2)) / (s.low ? 17 : 10), 0, 1);
    s.n = vec(s.lon, s.lat).normalize();
    const m = new THREE.Mesh(sysGeo, sysMaterial(s, s.strength));
    m.position.copy(s.n).multiplyScalar(SYS_LIFT);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), s.n);
    m.rotateZ((s.lon * 7.3 + s.lat * 3.1) % 6.283); // разные фазы рукавов у соседних вихрей
    m.renderOrder = 4; // поверх частиц ветра (renderOrder 3)
    sysGroup.add(m); s.mesh = m;
    const el = document.createElement('div'); el.className = 'sys ' + (s.low ? 'lo' : 'hi');
    const b = document.createElement('b'), sp = document.createElement('span');
    b.textContent = s.low ? 'Н' : 'В'; sp.textContent = Math.round(s.p);
    el.append(b, sp);
    el.title = (s.low ? 'Циклон' : 'Антициклон') + `, центр ${Math.round(s.p)} гПа, глубина ${s.depth.toFixed(1)} гПа (сглажено, GFS PRMSL)`;
    el.hidden = !$('t-sys').checked;
    $('labels').appendChild(el); s.el = el;
    systems.push(s);
  }
}

// ---------- города: маркеры и карточка ----------
let selected = null;
function buildCities() {
  const list = $('cities');
  for (const c of CITIES) {
    c.v = vec(c.lon, c.lat, 1.001); c.ready = !!c.page;
    const el = document.createElement('div'); el.className = 'city' + (c.ready ? '' : ' soon') + (c.side === 'left' ? ' left' : '');
    const dot = document.createElement('i'), sp = document.createElement('span'); sp.textContent = c.name;
    el.append(dot, sp); el.addEventListener('click', () => selectCity(c));
    $('labels').appendChild(el); c.el = el;
    const b = document.createElement('button'); b.className = c.ready ? '' : 'soon';
    const nm = document.createElement('span'); nm.textContent = c.name;
    const sm = document.createElement('small');
    sm.textContent = c.ready ? `${Math.abs(c.lat).toFixed(1)}° ${c.lat < 0 ? 'ю' : 'с'}` : 'страница готовится';
    b.append(nm, sm); b.addEventListener('click', () => selectCity(c)); list.appendChild(b); c.btn = b; c.tag = sm;
  }
  const k = CITIES.filter(c => c.ready).length;
  $('citynote').textContent = `Страниц городов: ${k} из ${CITIES.length}. Серые — полёт есть, страница ещё не готова.`;
}
function sunLine(c, t) {
  if (!SC) return;
  const s = SC.sunAt(c.lat, c.lon, t), h = SC.solarTime(c.lon, t);
  const f = x => String(Math.floor(x)).padStart(2, '0');
  $('c-sun').textContent = `Солнечное время ${f(h)}:${f(h % 1 * 60)} · Солнце ${s.elev.toFixed(1)}° над горизонтом, азимут ${Math.round(s.az)}°` + (s.elev < -6 ? ' · ночь' : s.elev < 0 ? ' · сумерки' : '');
}
function fillCard(c) {
  sunLine(c, curTime());
  const img = $('c-img');
  img.hidden = false; img.onerror = () => { img.hidden = true; }; img.src = c.img; img.alt = c.name;
  $('c-name').textContent = c.name;
  $('c-desc').textContent = `${c.desc} ${Math.abs(c.lat).toFixed(2)}° ${c.lat < 0 ? 'ю. ш.' : 'с. ш.'}, ${Math.abs(c.lon).toFixed(2)}° ${c.lon < 0 ? 'з. д.' : 'в. д.'}`;
  const a = $('c-open');
  if (c.ready) { a.removeAttribute('aria-disabled'); a.style.opacity = ''; a.textContent = 'Открыть город'; }
  else { a.setAttribute('aria-disabled', 'true'); a.style.opacity = '.5'; a.textContent = 'Страница готовится'; }
}
function selectCity(c) {
  selected = c;
  for (const x of CITIES) { x.el.classList.toggle('sel', x === c); x.btn.setAttribute('aria-pressed', x === c); }
  $('card').hidden = true;
  idle = 0;
  flyTo(c.lon, c.lat, 0.22, 56, () => { fillCard(c); $('card').hidden = false; });
}
$('c-open').addEventListener('click', e => { e.preventDefault(); if (selected?.ready) openPage(pageOf(selected), selected.name); });
$('c-back').addEventListener('click', () => { $('card').hidden = true; flyTo(cam.lon, cam.lat, 2.4, 0); });
$('b-space').addEventListener('click', () => { $('card').hidden = true; flyTo(cam.lon, clamp(cam.lat, -30, 30), 2.4, 0); });

// встроенная страница раздела (остаёмся в пределах артефакта)
function openPage(url, title) {
  publish(); // страница в отдельной вкладке прочтёт время из localStorage
  $('o-title').textContent = title; $('o-tab').href = url; $('o-frame').src = url; $('overlay').hidden = false;
  $('o-frame').onload = publish;
}
$('o-close').addEventListener('click', () => { $('overlay').hidden = true; $('o-frame').src = 'about:blank'; });
for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => openPage(b.dataset.open, b.dataset.title));
$('b-research').addEventListener('click', () => { $('research').hidden = false; });
$('r-close').addEventListener('click', () => { $('research').hidden = true; });
addEventListener('keydown', e => { if (e.key === 'Escape') { $('research').hidden = true; if (!$('overlay').hidden) $('o-close').click(); } });
$('toggle').addEventListener('click', () => { const p = $('panel'); p.classList.toggle('hide'); $('toggle').setAttribute('aria-pressed', !p.classList.contains('hide')); });
if (location.hash === '#research') $('research').hidden = false;

// ---------- время и Солнце ----------
const GFS_TIME = Date.UTC(2026, 11, 16, 15), RUN_TIME = Date.UTC(2026, 11, 16, 12);
let SURF = null, hourIdx = -1;
// поле GFS ближайшего часа f000…f024 к выбранному времени; вне прогона — крайний срок
function applyHour(t) {
  const k = clamp(Math.round((t - RUN_TIME) / 36e5), 0, SURF.hours - 1);
  if (k === hourIdx) { gfsLabel = gfsLabel.split(' — ')[0] + (Math.abs((t - RUN_TIME) / 36e5 - k) > 0.5 ? ' — облака и ветер не на эту дату' : ''); return; }
  hourIdx = k;
  const {w, h} = SURF;
  F = {w, h, step: SURF.dlon, u: i16(SURF.u[k]), v: i16(SURF.v[k])};
  const ct = cloudTexture(bytes(SURF.c[k]), w, h, earthMat.uniforms.clouds.value);
  earthMat.uniforms.clouds.value = ct; cloudMat.uniforms.clouds.value = ct;
  buildSystems(findSystems(i16(SURF.p[k]), w, h));
  const off = (t - RUN_TIME) / 36e5 < -0.5 || (t - RUN_TIME) / 36e5 > SURF.hours - 0.5;
  gfsLabel = `GFS 16.12 12Z +${k} ч` + (off ? ' — облака и ветер не на эту дату' : '');
}
let gfsLabel = '';
// Солнечные часы (sun-clock.js): глобус задаёт время UTC, страницы городов ставят по нему своё Солнце.
// live — часы идут в реальном времени («Сейчас»); иначе время зафиксировано датой или сроком GFS.
const SC = window.HarnessSunClock;
let baseTime = Date.now(), live = true, playing = false, lastPub = 0, lastMin = -1;
const fmtLocal = t => new Date(t).toISOString().slice(0, 16);
const curTime = () => (live ? Date.now() : baseTime) + (+$('s-hour').value) * 36e5;
function publish() {
  const t = curTime(), lv = live && !playing;
  SC?.set(t, lv);
  if (!$('overlay').hidden) $('o-frame').contentWindow?.postMessage({type: 'harness-sun-time', t, live: lv}, '*');
}
function setBase(t, isLive) { live = !!isLive; baseTime = t; $('date').value = fmtLocal(t); $('s-hour').value = 0; publish(); }
$('date').addEventListener('change', () => { const t = Date.parse($('date').value + 'Z'); if (!isNaN(t)) setBase(t, false); });
$('s-hour').addEventListener('input', publish);
$('b-gfs').addEventListener('click', () => setBase(GFS_TIME, false));
$('b-now').addEventListener('click', () => setBase(Date.now(), true));
$('b-play').addEventListener('click', () => { playing = !playing; $('b-play').setAttribute('aria-pressed', playing); $('b-play').textContent = playing ? '❚❚ Пауза' : '▶ Сутки'; publish(); });
setBase(Date.now(), true); // по умолчанию — текущее время, часы идут

// ---------- слои ----------
const bindChk = (id, f) => { $(id).addEventListener('change', () => f($(id).checked)); };
bindChk('t-cloud', v => { cloudShell.visible = v; earthMat.uniforms.cloudOn.value = v ? 1 : 0; });
bindChk('t-wind', v => { if (wind.mesh) wind.mesh.visible = v; });
bindChk('t-sys', v => { sysGroup.visible = v; for (const s of systems) s.el.hidden = !v; });
bindChk('t-lights', v => { earthMat.uniforms.lightsOn.value = v ? 1 : 0; });
bindChk('t-coast', v => { coastGroup.visible = v; });
const vCount = () => { $('v-count').textContent = (+$('s-count').value / 1000) + ' тыс.'; };
$('s-count').addEventListener('input', vCount);
$('s-count').addEventListener('change', () => F && buildWind(+$('s-count').value));
vCount();

// ---------- проекция HTML-меток ----------
const tmp = new THREE.Vector3();
function placeLabel(el, v) {
  // точка на сфере видна, если n·C > 1/|C| (выше горизонта камеры)
  const C = camera.position, vis = v.clone().normalize().dot(C) > 1.002;
  tmp.copy(v).project(camera);
  if (!vis || tmp.z > 1 || Math.abs(tmp.x) > 1.1 || Math.abs(tmp.y) > 1.1) { el.style.display = 'none'; return; }
  el.style.display = '';
  el.style.left = ((tmp.x + 1) / 2 * innerWidth) + 'px'; el.style.top = ((1 - tmp.y) / 2 * innerHeight) + 'px';
}

// ---------- цикл ----------
let last = performance.now(), fpsT = 0, fpsN = 0, fps = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!$('overlay').hidden || document.hidden) { requestAnimationFrame(frame); return; } // страница раздела открыта: GPU отдаём ей
  if (playing) { let h = +$('s-hour').value + dt * 0.8; if (h > 12) h -= 24; $('s-hour').value = h; if (now - lastPub > 500) { lastPub = now; publish(); } }
  const t = curTime();
  const mn = Math.floor(t / 6e4);
  if (mn !== lastMin) { lastMin = mn; if (live && document.activeElement !== $('date')) $('date').value = fmtLocal(live ? Date.now() : baseTime); if (!$('card').hidden && selected) sunLine(selected, t); }
  $('v-hour').textContent = (+$('s-hour').value >= 0 ? '+' : '') + (+$('s-hour').value).toFixed(2).replace(/\.?0+$/, '') + ' ч';
  const [sl, sb] = subsolar(new Date(t)); sunDir.copy(vec(sl, sb)).normalize();
  if (SURF) applyHour(t);

  if (flight) stepFlight(dt);
  else if ((idle += dt) > 4 && cam.alt > 1 && !selected) cam.lon = wrap180(cam.lon + dt * 2.5);
  placeCamera();

  // затухание: ниже ~250 км облака редеют, небо светлеет, звёзды гаснут
  const camUp = camera.position.clone().normalize();
  const dayAtCam = clamp(camUp.dot(sunDir) * 3 + 0.3, 0, 1);
  const low = clamp((0.6 - cam.alt) / 0.45, 0, 1);
  cloudMat.uniforms.fade.value = 1 - smooth(low) * 0.5;
  const sky = smooth(low) * dayAtCam * 0.4;
  windMat.uniforms.gain.value = 0.85 * (1 - 0.55 * smooth(low));
  // спираль держит примерно постоянный размер на экране: 0,8× у земли … 2,2× (до ~1050 км радиусом) из дальнего космоса
  const sysK = clamp(0.7 + 0.45 * cam.alt, 0.8, 2.2);
  // при приближении спираль шире кадра: ниже ~950 км (low = 1) она и её тень гаснут полностью, тень — быстрее (квадрат)
  const sysOp = 1 - smooth(low), sysShadow = sysOp * sysOp, sysT = now / 1000;
  scene.background = new THREE.Color(0.18 * sky, 0.36 * sky, 0.7 * sky);
  starMat.opacity = 1 - sky * 1.6;

  if (wind.mesh && wind.mesh.visible && F) stepWind();
  for (const s of systems) {
    const u = s.mesh.material.uniforms;
    // у лимба диск виден ребром — гасим его по косинусу угла между нормалью и направлением на камеру
    tmp.copy(camera.position).addScaledVector(s.n, -SYS_LIFT).normalize();
    const mu = s.n.dot(tmp);
    u.op.value = sysOp * clamp((mu - 0.03) / 0.3, 0, 1); u.time.value = sysT; u.shadow.value = sysShadow;
    u.size.value = SYS_R * sysK * (0.8 + 0.35 * s.strength);
    s.mesh.visible = u.op.value > 0.003;
    s.mesh.rotateZ(dt * (0.18 + 0.22 * s.strength) * s.spin); // плавное вращение, глубже — быстрее
    if (sysGroup.visible) placeLabel(s.el, vec(s.lon, s.lat, 1.01));
  }
  for (const c of CITIES) placeLabel(c.el, c.v);

  renderer.render(scene, camera);
  fpsN++; if ((fpsT += dt) > 0.5) { fps = fpsN / fpsT; fpsN = 0; fpsT = 0; }
  $('status').textContent = `высота ${Math.round(cam.alt * RE_KM).toLocaleString('ru-RU')} км · ${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC · ${gfsLabel} · ${fps.toFixed(0)} к/с`;
  requestAnimationFrame(frame);
}

// ---------- загрузка ----------
async function main() {
  CITIES = await fetch('earth-data/cities.json').then(r => r.json());
  window.__earth.CITIES = CITIES;
  buildCities();
  const [day, night, surf, coast] = await Promise.all([
    loadTex('earth-data/day.jpg'), loadTex('earth-data/night.jpg'),
    fetch('atmosphere-data/surface-hours.json').then(r => { if (!r.ok) throw new Error('surface-hours.json ' + r.status); return r.json(); }),
    fetch('atmosphere-data/coast.json').then(r => r.json())
  ]);
  earthMat.uniforms.day.value = day; earthMat.uniforms.night.value = night;
  SURF = surf; applyHour(curTime());
  buildCoast(coast);
  buildWind(+$('s-count').value);
  $('msg').hidden = true;
}
requestAnimationFrame(frame);
main().catch(e => { $('msg').textContent = 'Ошибка загрузки: ' + e.message; console.error(e); });
// для проверки из консоли
window.__earth = {CITIES, selectCity, cam, get flying() { return !!flight; }, systems};
