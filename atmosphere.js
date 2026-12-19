// Интерактивная атмосфера: настоящие поля NOAA GFS из репозитория (docs/atmosphere-data/*.json).
// Настоящее: прогноз GFS цикла 16.12.2026 12Z, сроки f000…f024 каждый час (ветер, давление/высота, облачность), береговая линия.
// Вычислено в браузере: вихрь, изолинии, линии тока, поиск центров, линейная интерполяция между часами.
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';

const $ = id => document.getElementById(id);
const RE = 6.371e6, D2R = Math.PI / 180;
const HOURS = 24;
const msg = $('msg');

// ---------- данные ----------
const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const i16 = s => new Int16Array(bytes(s).buffer);
const f32 = (a, k) => Float32Array.from(a, x => x * k);
async function getJson(name) {
  const r = await fetch('atmosphere-data/' + name);
  if (!r.ok) throw new Error(name + ': ' + r.status);
  return r.json();
}

const LAYERS = {
  surf: {
    id: 'surf', file: 'surface-hours.json', step: 1, speedMax: 25, vortMax: 5e-5, isoStep: 4, sk: .1, label: '10 м',
    vmaxTxt: '25 м/с', lowLimit: 1006, highLimit: 1026,
    stamp: () => 'GFS 16.12.2026 12Z · f000…f024, 10 м', base: new Date(Date.UTC(2026, 11, 16, 12)),
    note: 'Ветер на 10 м, давление на уровне моря и облачность. Настоящий прогноз GFS, каждый час, сетка 1° (каждая 4-я ячейка 0,25°).',
    parse: d => ({w: d.w, h: d.h, frames: d.p.map((_, i) => ({s: i16(d.p[i]), u: i16(d.u[i]), v: i16(d.v[i]), c: bytes(d.c[i])}))})
  },
  p700: {
    id: 'p700', file: 'p700-hours.json', step: 1, speedMax: 45, vortMax: 8e-5, isoStep: 40, sk: 1, label: '700 гПа',
    vmaxTxt: '45 м/с', lowLimit: 0, highLimit: 0,
    stamp: () => 'GFS 16.12.2026 12Z · f000…f024, 700 гПа', base: new Date(Date.UTC(2026, 11, 16, 12)),
    note: 'Ветер на ≈3 км и геопотенциальная высота (изолинии каждые 40 м). Тот же цикл и те же часы, что у поверхности. Центры ищем по вихрю.',
    parse: d => ({w: d.w, h: d.h, frames: d.u.map((_, i) => ({s: i16(d.z[i]), u: i16(d.u[i]), v: i16(d.v[i]), c: new Uint8Array(d.w * d.h)}))})
  }
};

// ---------- сетка ----------
function bil(a, w, h, gx, gy) {
  gy = gy < 0 ? 0 : gy > h - 1.001 ? h - 1.001 : gy;
  let x0 = Math.floor(gx); const fx = gx - x0, y0 = Math.floor(gy), fy = gy - y0;
  x0 = ((x0 % w) + w) % w; const x1 = x0 + 1 === w ? 0 : x0 + 1, r0 = y0 * w, r1 = r0 + w;
  return (a[r0 + x0] * (1 - fx) + a[r0 + x1] * fx) * (1 - fy) + (a[r1 + x0] * (1 - fx) + a[r1 + x1] * fx) * fy;
}
function box(a, w, h, r) { // ящичное сглаживание, по x периодично
  const t = new Float32Array(a.length), o = new Float32Array(a.length), k = 2 * r + 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let j = -r; j <= r; j++) s += a[y * w + ((x + j + w) % w)]; t[y * w + x] = s / k; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let j = -r; j <= r; j++) s += t[Math.min(h - 1, Math.max(0, y + j)) * w + x]; o[y * w + x] = s / k; }
  return o;
}
const sphere = (lon, lat, r = 1, o = [0, 0, 0], k = 0) => {
  const lo = lon * D2R, la = lat * D2R, c = Math.cos(la);
  o[k] = r * c * Math.cos(lo); o[k + 1] = r * Math.sin(la); o[k + 2] = -r * c * Math.sin(lo); return o;
};
const wrap180 = x => ((x + 540) % 360) - 180;
const gcDeg = (a, b, c, d) => { // угловое расстояние, градусы
  const x = Math.sin((d - b) * D2R / 2) ** 2 + Math.cos(b * D2R) * Math.cos(d * D2R) * Math.sin((c - a) * D2R / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(x))) / D2R;
};

// ---------- кадры: настоящие часы GFS ----------
function blend(L, t) {
  const n = L.w * L.h, W = L.work || (L.work = {u: new Float32Array(n), v: new Float32Array(n), s: new Float32Array(n), c: new Float32Array(n)});
  const h0 = Math.min(Math.floor(t), L.frames.length - 1), h1 = Math.min(h0 + 1, L.frames.length - 1), f = h1 > h0 ? t - h0 : 0;
  const A = L.frames[h0], B = L.frames[h1];
  for (let i = 0; i < n; i++) {
    W.u[i] = (A.u[i] + (B.u[i] - A.u[i]) * f) * .1; W.v[i] = (A.v[i] + (B.v[i] - A.v[i]) * f) * .1;
    W.s[i] = (A.s[i] + (B.s[i] - A.s[i]) * f) * L.sk; W.c[i] = A.c[i] + (B.c[i] - A.c[i]) * f;
  }
  return W;
}
function vorticity(L, f) { // ζ·знак полушария: >0 циклон, <0 антициклон; 1/с
  const {w, h, step} = L, sr = step * D2R, z = new Float32Array(w * h), lat0 = L.lat0 ?? 90, wrapX = L.wrap !== false;
  for (let y = 1; y < h - 1; y++) {
    const lat = lat0 - y * step; if (Math.abs(lat) > 86) continue;
    const cl = Math.cos(lat * D2R), cn = Math.cos((lat + step) * D2R), cs = Math.cos((lat - step) * D2R), sg = lat >= 0 ? 1 : -1;
    for (let x = wrapX ? 0 : 1; x < (wrapX ? w : w - 1); x++) {
      const i = y * w + x, e = y * w + (x + 1) % w, q = y * w + (x - 1 + w) % w;
      const dv = (f.v[e] - f.v[q]) / (2 * sr), du = (f.u[i - w] * cn - f.u[i + w] * cs) / (2 * sr);
      z[i] = sg * (dv - du) / (RE * cl);
    }
  }
  return box(z, w, h, L.vsmooth ?? 1);
}

// ---------- сцена ----------
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.setClearColor(0x07060b, 1);
const hasFloatRT = renderer.extensions.has('EXT_color_buffer_float');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, .01, 40);
camera.position.set(2.2, 1.1, 2.6).setLength(3.2);
const controls = new OrbitControls(camera, canvas);
Object.assign(controls, {enableDamping: true, dampingFactor: .07, minDistance: 1.04, maxDistance: 7, zoomSpeed: .9, enablePan: false});
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(2, 2, {type: THREE.HalfFloatType, samples: 4}));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .7, .5, .9);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// звёзды
{
  const p = new Float32Array(3000 * 3);
  for (let i = 0; i < 3000; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(18); p.set([v.x, v.y, v.z], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({color: 0x8a8aa0, size: .04, sizeAttenuation: true, transparent: true, opacity: .6})));
}

// поверхность: холст = суша + вихрь
const TW = 1440, TH = 720;
const baseCanvas = document.createElement('canvas'); baseCanvas.width = TW; baseCanvas.height = TH;
const texCanvas = document.createElement('canvas'); texCanvas.width = TW; texCanvas.height = TH;
const globeTex = new THREE.CanvasTexture(texCanvas); globeTex.colorSpace = THREE.SRGBColorSpace; globeTex.anisotropy = 8;
const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 160, 80), new THREE.MeshBasicMaterial({map: globeTex}));
scene.add(globe);

// ---------- Солнце и терминатор по настоящему времени ----------
const sunUniform = {value: new THREE.Vector3(1, 0, 0)};
function sunVec(ms) { // подсолнечная точка; уравнение времени (≈ −3 мин в декабре) не учтено
  const d = new Date(ms), doy = (ms - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5;
  const dec = -23.44 * Math.cos(2 * Math.PI * (doy + 10) / 365), utc = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  return new THREE.Vector3(...sphere(-(utc - 12) * 15, dec));
}
const night = new THREE.Mesh(new THREE.SphereGeometry(1.0008, 128, 64), new THREE.ShaderMaterial({
  uniforms: {uSun: sunUniform}, transparent: true, depthWrite: false,
  vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: 'uniform vec3 uSun; varying vec3 vP; void main(){ float s=dot(normalize(vP),uSun); gl_FragColor=vec4(.01,.02,.06,.6*smoothstep(.1,-.2,s)); }'
}));
night.renderOrder = 1; scene.add(night);

// ---------- объёмные облака: TCDC GFS на 9 изобарических уровнях, рейкастинг по 3D-текстуре ----------
const CL = {tex: [], levels: 0, hours: 0, ready: false};
const cloudMat = new THREE.ShaderMaterial({
  uniforms: {uA: {value: null}, uB: {value: null}, uMix: {value: 0}, uSun: sunUniform, uK: {value: 110}},
  side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `precision highp sampler3D;
uniform sampler3D uA; uniform sampler3D uB; uniform float uMix; uniform vec3 uSun; uniform float uK; varying vec3 vP;
const float R0=1.0, R1=1.04;
float dens(vec3 p){
  float r=length(p); vec3 n=p/r; float lat=degrees(asin(clamp(n.y,-1.,1.))); float lon=degrees(atan(-n.z,n.x)); if(lon<0.) lon+=360.;
  float h=clamp((r-R0)/(R1-R0),0.,1.);
  vec3 uvw=vec3((lon+.5)/360., (90.-lat+.5)/181., (h*8.+.5)/9.);
  float d=mix(texture(uA,uvw).r, texture(uB,uvw).r, uMix)*(1./1.);
  return pow(d,1.6);
}
void main(){
  vec3 ro=cameraPosition, rd=normalize(vP-ro);
  float b=dot(ro,rd), c=dot(ro,ro)-R1*R1, h=b*b-c; if(h<0.) discard;
  float t0=max(-b-sqrt(h),0.), t1=-b+sqrt(h);
  float c0=dot(ro,ro)-R0*R0, h0=b*b-c0; if(h0>0.){ float tin=-b-sqrt(h0); if(tin>0.) t1=min(t1,tin); }
  if(t1<=t0) discard;
  const int N=48; float dt=(t1-t0)/float(N);
  float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
  float T=1.; vec3 col=vec3(0.);
  for(int i=0;i<N;i++){
    vec3 p=ro+rd*(t0+(float(i)+j)*dt); float d=dens(p); if(d<.003) continue;
    float a=1.-exp(-d*uK*dt); vec3 n=normalize(p);
    float day=smoothstep(-.12,.3,dot(n,uSun));
    float sh=exp(-dens(p+uSun*.01)*uK*.012*.8);
    vec3 lit=vec3(.34,.42,.6)*(.2+.3*day)+vec3(1.,.97,.92)*day*sh*1.35;
    col+=T*a*lit; T*=1.-a; if(T<.02) break;
  }
  gl_FragColor=vec4(col,1.-T);
}`
});
const cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(1.04, 96, 48), cloudMat);
cloudMesh.renderOrder = 2; cloudMesh.frustumCulled = false; cloudMesh.visible = false; scene.add(cloudMesh);
async function loadClouds() {
  const d = await getJson('clouds-hours.json'), n = d.w * d.h * d.levels.length;
  CL.tex = d.vol.map(v => { const t = new THREE.Data3DTexture(bytes(v), d.w, d.h, d.levels.length);
    Object.assign(t, {format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping, wrapR: THREE.ClampToEdgeWrapping, unpackAlignment: 1});
    t.needsUpdate = true; return t; });
  CL.ready = true; dirty = true;
}
function updateClouds() {
  if (!CL.ready) return;
  const t = hour / 3, ia = Math.min(Math.floor(t), CL.tex.length - 2), u = cloudMat.uniforms;
  u.uA.value = CL.tex[ia]; u.uB.value = CL.tex[ia + 1]; u.uMix.value = Math.min(1, t - ia);
  // ползунок задаёт плотность; рядом с циклоном облака дополнительно редеют, чтобы был виден вихрь
  const near = ui.mode === 1 ? Math.min(1, Math.max(.3, (camera.position.length() - 1.1) / 1.6)) : 1;
  u.uK.value = 110 * ui.cloud * near;
  cloudMesh.visible = $('t-cloud').checked;
}

// атмосферное свечение по краю (приближение рассеяния, не расчёт Рэлея)
scene.add(new THREE.Mesh(new THREE.SphereGeometry(1.07, 96, 48), new THREE.ShaderMaterial({
  transparent: true, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false,
  vertexShader: 'varying vec3 n; void main(){ n=normalize(normalMatrix*normal); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: 'varying vec3 n; void main(){ float i=pow(max(0.,.78-dot(n,vec3(0.,0.,1.))),3.2); gl_FragColor=vec4(.25,.5,1.,1.)*i*1.3; }'
})));

// береговая линия и сетка 3D
async function buildCoast(rings) {
  const pos = [];
  for (const ring of rings) for (let i = 0; i < ring.length - 1; i++) {
    if (Math.abs(ring[i + 1][0] - ring[i][0]) > 180) continue;
    sphere(ring[i][0], ring[i][1], 1.0015, pos, pos.length); sphere(ring[i + 1][0], ring[i + 1][1], 1.0015, pos, pos.length);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({color: 0x6f7c92, transparent: true, opacity: .75})));
  const gr = [];
  for (let lat = -60; lat <= 60; lat += 30) for (let lon = -180; lon < 180; lon += 4) { sphere(lon, lat, 1.001, gr, gr.length); sphere(lon + 4, lat, 1.001, gr, gr.length); }
  for (let lon = -180; lon < 180; lon += 30) for (let lat = -88; lat < 88; lat += 4) { sphere(lon, lat, 1.001, gr, gr.length); sphere(lon, lat + 4, 1.001, gr, gr.length); }
  const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(gr, 3));
  scene.add(new THREE.LineSegments(g2, new THREE.LineBasicMaterial({color: 0x39404f, transparent: true, opacity: .45})));
  // суша: заливка по береговым контурам
  const ctx = baseCanvas.getContext('2d');
  const og = ctx.createLinearGradient(0, 0, 0, TH); og.addColorStop(0, '#0f2236'); og.addColorStop(.5, '#0b2a42'); og.addColorStop(1, '#0f2236');
  ctx.fillStyle = og; ctx.fillRect(0, 0, TW, TH);
  ctx.fillStyle = '#2b3946';
  const X = lon => (lon + 180) / 360 * TW, Y = lat => (90 - lat) / 180 * TH;
  for (const ring of rings) {
    const pts = []; let off = 0;
    ring.forEach(([lo, la], i) => { if (i) { const d = lo + off - pts[i - 1][0]; if (d > 180) off -= 360; else if (d < -180) off += 360; } pts.push([lo + off, la]); });
    const span = pts[pts.length - 1][0] - pts[0][0];
    if (Math.abs(span) > 180) { const pole = ring.reduce((s, p) => s + p[1], 0) < 0 ? -90 : 90; pts.push([pts[pts.length - 1][0], pole], [pts[0][0], pole]); }
    for (const s of [-360, 0, 360]) {
      ctx.beginPath(); pts.forEach(([lo, la], i) => i ? ctx.lineTo(X(lo + s), Y(la)) : ctx.moveTo(X(lo + s), Y(la))); ctx.closePath(); ctx.fill();
    }
  }
}

// ---------- динамические линии ----------
const MAXSEG = 160000;
function lineSet(color, opacity, vertexColors = true) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXSEG * 6), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAXSEG * 6), 3));
  g.setDrawRange(0, 0);
  const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({vertexColors, transparent: true, opacity, depthWrite: false}));
  m.frustumCulled = false; scene.add(m);
  const o = {mesh: m, n: 0, reset() { this.n = 0; },
    seg(a, b, c0, c1 = c0) {
      if (this.n >= MAXSEG) return;
      const P = g.attributes.position.array, C = g.attributes.color.array, k = this.n * 6;
      P[k] = a[0]; P[k + 1] = a[1]; P[k + 2] = a[2]; P[k + 3] = b[0]; P[k + 4] = b[1]; P[k + 5] = b[2];
      C[k] = c0[0]; C[k + 1] = c0[1]; C[k + 2] = c0[2]; C[k + 3] = c1[0]; C[k + 4] = c1[1]; C[k + 5] = c1[2]; this.n++;
    },
    done() { g.setDrawRange(0, this.n * 2); g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; }};
  return o;
}
const isoLines = lineSet(0, .85), streamLines = lineSet(0, .8), arrowLines = lineSet(0, .9), markLines = lineSet(0, 1);

const WARM = [1, .62, .26], COOL = [.35, .66, 1];
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const scale3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

// marching squares
const MS = [[], [[3, 0]], [[0, 1]], [[3, 1]], [[1, 2]], [[3, 0], [1, 2]], [[0, 2]], [[3, 2]], [[2, 3]], [[0, 2]], [[0, 1], [2, 3]], [[1, 2]], [[1, 3]], [[0, 1]], [[3, 0]], []];
function contours(G, s, lev, col, skip) { // G: {w, h, step, lat0, lon0, wrap, pad}
  const {w, h, step, lat0, lon0, pad} = G, P = a => sphere(a[0], a[1], 1.003);
  for (let y = pad; y < h - 1 - pad; y++) for (let x = 0; x < (G.wrap ? w : w - 1); x++) {
    const x1 = (x + 1) % w, a = s[y * w + x], b = s[y * w + x1], c = s[(y + 1) * w + x1], d = s[(y + 1) * w + x];
    const idx = (a >= lev ? 1 : 0) | (b >= lev ? 2 : 0) | (c >= lev ? 4 : 0) | (d >= lev ? 8 : 0);
    const t = MS[idx]; if (!t.length) continue;
    if (skip && skip(lon0 + (x + .5) * step, lat0 - (y + .5) * step)) continue;
    const pt = e => {
      let px, py;
      if (e === 0) { px = x + (lev - a) / (b - a); py = y; } else if (e === 1) { px = x + 1; py = y + (lev - b) / (c - b); }
      else if (e === 2) { px = x + (lev - d) / (c - d); py = y + 1; } else { px = x; py = y + (lev - a) / (d - a); }
      return [lon0 + px * step, lat0 - py * step];
    };
    for (const [e0, e1] of t) isoLines.seg(P(pt(e0)), P(pt(e1)), col);
  }
}
const inPatch = (lon, lat) => PW && ((lon % 360) + 360) % 360 >= PW.lon0 && ((lon % 360) + 360) % 360 <= PW.lon0 + (PW.w - 1) * PW.step && lat <= PW.lat0 && lat >= PW.lat0 - (PW.h - 1) * PW.step;
function buildIso(L, f) {
  const G = {w: L.w, h: L.h, step: L.step, lat0: 90, lon0: 0, wrap: true, pad: Math.round(6 / L.step)}, iso = L.isoStep;
  isoLines.reset();
  const range = a => { let mn = 1e9, mx = -1e9; for (let i = 0; i < a.length; i++) { if (a[i] < mn) mn = a[i]; if (a[i] > mx) mx = a[i]; } return [mn, mx]; };
  const color = lev => L.id === 'surf' ? (lev < 1013 ? scale3(WARM, lev % 20 === 0 ? 1 : .75) : scale3(COOL, lev % 20 === 0 ? 1 : .75)) : mix3(COOL, WARM, Math.min(1, Math.max(0, (lev - 2700) / 700)));
  const [mn, mx] = range(f.s);
  for (let lev = Math.ceil(mn / iso) * iso; lev <= mx; lev += iso) contours(G, f.s, lev, color(lev), PW ? inPatch : null);
  if (PW) {
    const Gp = {w: PW.w, h: PW.h, step: PW.step, lat0: PW.lat0, lon0: PW.lon0, wrap: false, pad: 0}, [pn, px] = range(PW.s);
    for (let lev = Math.ceil(pn / iso) * iso; lev <= px; lev += iso) contours(Gp, PW.s, lev, color(lev), null);
  }
  isoLines.done();
}
function windAt(L, f, lon, lat) {
  if (PW) {
    const ln = ((lon % 360) + 360) % 360, gx = (ln - PW.lon0) / PW.step, gy = (PW.lat0 - lat) / PW.step;
    if (gx >= 0 && gy >= 0 && gx < PW.w - 1.001 && gy < PW.h - 1.001) return [bil(PW.u, PW.w, PW.h, gx, gy), bil(PW.v, PW.w, PW.h, gx, gy)];
  }
  const gx = ((lon % 360) + 360) % 360 / L.step, gy = (90 - lat) / L.step; return [bil(f.u, L.w, L.h, gx, gy), bil(f.v, L.w, L.h, gx, gy)];
}
const speedCol = (sp, max) => { const t = Math.min(1, sp / max); return [.15 + .85 * t, .35 + .6 * t, 1 - .35 * t]; };
function buildStreams(L, f) {
  streamLines.reset();
  const sd = L.id === 'surf' ? 5 : 6, ds = .32, N = 30;
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let lat = -80; lat <= 80; lat += sd) {
    const lonStep = sd / Math.max(.25, Math.cos(lat * D2R));
    for (let lon = 0; lon < 360; lon += lonStep) {
      let lo = lon + rnd() * lonStep * .6, la = lat + rnd() * sd * .6, prev = null;
      for (let k = 0; k < N; k++) {
        const [u1, v1] = windAt(L, f, lo, la), s1 = Math.hypot(u1, v1); if (s1 < 1) break;
        const c = Math.max(.15, Math.cos(la * D2R));
        const mlo = lo + ds * .5 * u1 / s1 / c, mla = la + ds * .5 * v1 / s1;
        const [u2, v2] = windAt(L, f, mlo, mla), s2 = Math.hypot(u2, v2) || 1;
        lo += ds * u2 / s2 / c; la += ds * v2 / s2; if (Math.abs(la) > 84) break;
        const p = sphere(lo, la, 1.0045);
        if (prev) { const k0 = 1 - k / N; streamLines.seg(prev.p, p, scale3(speedCol(prev.s, L.speedMax), .35 + .65 * k0 * k0), scale3(speedCol(s2, L.speedMax), .35 + .65 * (1 - (k + 1) / N) ** 2)); }
        prev = {p, s: s2};
      }
    }
  }
  streamLines.done();
}
let arrowKey = '';
function buildArrows(L, f, force) {
  const dist = camera.position.length(), dir = camera.position.clone().normalize();
  const clon = Math.atan2(-dir.z, dir.x) / D2R, clat = Math.asin(dir.y) / D2R;
  const near = dist < 1.7, mid = dist < 2.6, stepD = near ? 2.2 : mid ? 3.5 : 6, rad = near ? 32 : mid ? 70 : 180;
  const key = [L.id, stepD, Math.round(clon / 8), Math.round(clat / 8), Math.round(hour * 4)].join();
  if (!force && key === arrowKey) return; arrowKey = key;
  arrowLines.reset();
  const hs = stepD * .0175;
  for (let lat = -80; lat <= 80; lat += stepD) {
    const lonStep = stepD / Math.max(.3, Math.cos(lat * D2R));
    for (let lon = -180; lon < 180; lon += lonStep) {
      if (gcDeg(lon, lat, clon, clat) > rad) continue;
      const [u, v] = windAt(L, f, lon, lat), sp = Math.hypot(u, v); if (sp < .8) continue;
      const lo = lon * D2R, la = lat * D2R;
      const e = [-Math.sin(lo), 0, -Math.cos(lo)], n = [-Math.sin(la) * Math.cos(lo), Math.cos(la), Math.sin(la) * Math.sin(lo)];
      const d = [(u * e[0] + v * n[0]) / sp, (u * e[1] + v * n[1]) / sp, (u * e[2] + v * n[2]) / sp];
      const len = hs * Math.min(1.6, .35 + sp / L.speedMax * 1.4), o = sphere(lon, lat, 1.006);
      const b = [o[0] + d[0] * len, o[1] + d[1] * len, o[2] + d[2] * len], side = [d[1] * o[2] - d[2] * o[1], d[2] * o[0] - d[0] * o[2], d[0] * o[1] - d[1] * o[0]];
      const hl = len * .32, col = scale3(speedCol(sp, L.speedMax), .6);
      const mk = sg => [b[0] - d[0] * hl + sg * side[0] * hl * .5, b[1] - d[1] * hl + sg * side[1] * hl * .5, b[2] - d[2] * hl + sg * side[2] * hl * .5];
      arrowLines.seg(o, b, scale3(col, .5), col); arrowLines.seg(b, mk(1), col); arrowLines.seg(b, mk(-1), col);
    }
  }
  arrowLines.done();
}

// ---------- центры циклонов ----------
function detect(L, f, z) {
  const {w, h, step} = L, win = Math.round((L.id === 'surf' ? 4 : 5) / step), out = {lows: [], highs: []};
  const isMax = (a, i, x, y, sg) => {
    const v = a[i] * sg;
    for (let j = -win; j <= win; j++) { const yy = y + j; if (yy < 0 || yy >= h) continue;
      for (let k = -win; k <= win; k++) { const o = yy * w + (x + k + w) % w; if (o === i) continue; const q = a[o] * sg; if (q > v || (q === v && o > i)) return false; } }
    return true;
  };
  const cands = {lows: [], highs: []};
  for (let y = 0; y < h; y++) {
    const lat = 90 - y * step; if (Math.abs(lat) < 10 || Math.abs(lat) > 80) continue;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (L.id === 'surf') {
        if (f.s[i] < L.lowLimit && isMax(f.s, i, x, y, -1)) cands.lows.push([i, -f.s[i]]);
        else if (f.s[i] > L.highLimit && isMax(f.s, i, x, y, 1)) cands.highs.push([i, f.s[i]]);
      } else {
        if (z[i] > 5e-5 && isMax(z, i, x, y, 1)) cands.lows.push([i, z[i]]);
        else if (z[i] < -4e-5 && isMax(z, i, x, y, -1)) cands.highs.push([i, -z[i]]);
      }
    }
  }
  for (const kind of ['lows', 'highs']) {
    cands[kind].sort((a, b) => b[1] - a[1]);
    for (const [i] of cands[kind]) {
      const x = i % w, y = (i / w) | 0, lon = wrap180(x * step), lat = 90 - y * step;
      if (out[kind].some(o => gcDeg(o.lon, o.lat, lon, lat) < 8)) continue;
      let wm = 0; const r = Math.round(6 / step);
      for (let j = -r; j <= r; j++) for (let k = -r; k <= r; k++) { const yy = Math.min(h - 1, Math.max(0, y + j)), o = yy * w + (x + k + w) % w; wm = Math.max(wm, Math.hypot(f.u[o], f.v[o])); }
      out[kind].push({lon, lat, val: f.s[i], zeta: z[i], wind: wm});
      if (out[kind].length >= (kind === 'lows' ? 8 : 4)) break;
    }
  }
  return out;
}

// ---------- частицы на GPU ----------
const WIND_GLSL = `
uniform sampler2D uA; uniform sampler2D uB; uniform vec2 uGrid; uniform float uStepDeg; uniform float uMix;
uniform sampler2D uPA; uniform sampler2D uPB; uniform vec4 uPBox; uniform float uPOn; uniform float uPStep;
vec2 cellP(ivec2 q){ q=clamp(q,ivec2(0),ivec2(int(uPBox.z)-1,int(uPBox.w)-1)); return mix(texelFetch(uPA,q,0).xy,texelFetch(uPB,q,0).xy,uMix); }
vec2 cellW(ivec2 q){ int W=int(uGrid.x); q.x=((q.x%W)+W)%W; q.y=clamp(q.y,0,int(uGrid.y)-1); return mix(texelFetch(uA,q,0).xy,texelFetch(uB,q,0).xy,uMix); }
vec2 wind(vec2 ll){
  if(uPOn>.5){
    float lon=mod(ll.x+360.,360.), px=(lon-uPBox.x)/uPStep, py=(uPBox.y-ll.y)/uPStep;
    if(px>=0.&&py>=0.&&px<uPBox.z-1.001&&py<uPBox.w-1.001){
      ivec2 i=ivec2(floor(px),floor(py)); vec2 f=vec2(px,py)-vec2(i);
      return mix(mix(cellP(i),cellP(i+ivec2(1,0)),f.x),mix(cellP(i+ivec2(0,1)),cellP(i+ivec2(1,1)),f.x),f.y);
    }
  }
  float gx=mod(ll.x+360.,360.)/uStepDeg, gy=clamp((90.-ll.y)/uStepDeg,0.,uGrid.y-1.001);
  ivec2 i=ivec2(floor(gx),floor(gy)); vec2 f=vec2(gx,gy)-vec2(i);
  return mix(mix(cellW(i),cellW(i+ivec2(1,0)),f.x),mix(cellW(i+ivec2(0,1)),cellW(i+ivec2(1,1)),f.x),f.y);
}
vec2 adv(vec2 ll, vec2 w, float dt){ float c=max(cos(radians(ll.y)),.08); return ll+degrees(vec2(w.x*dt/(6.371e6*c), w.y*dt/6.371e6)); }
uint pcg(uint v){ uint s=v*747796405u+2891336037u; uint q=((s>>((s>>28u)+4u))^s)*277803737u; return (q>>22u)^q; }
float rnd(uint s){ return float(pcg(s))/4294967295.; }
`;
const SIM_FRAG = WIND_GLSL + `
uniform sampler2D uState; uniform float uS; uniform float uDt; uniform float uSeed; uniform float uMode; uniform vec3 uCenter;
vec4 spawn(uint id){
  uint s=id*1973u+uint(uSeed)*9277u+1u; float a=rnd(s), b=rnd(s+1u), l=rnd(s+3u); vec2 ll;
  if(uMode<.5){ ll=vec2(a*360.-180., degrees(asin(clamp(2.*b-1.,-.97,.97)))); }
  else { float d=uCenter.z*sqrt(a), th=6.2831853*b; ll=vec2(uCenter.x+d*sin(th)/max(cos(radians(uCenter.y)),.2), uCenter.y+d*cos(th)); }
  return vec4(ll,0.,40.+l*60.); // жизнь 40–100 модельных часов: при ×1 это 4–10 с реального времени, без мерцания
}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy); uint id=uint(p.y*int(uS)+p.x); vec4 s=texelFetch(uState,p,0);
  bool dead = s.w<=0. || s.z>=s.w; bool outside=false;
  if(!dead && uMode>.5){ vec2 d=vec2(wrapLon(s.x-uCenter.x)*cos(radians(s.y)), s.y-uCenter.y); outside = length(d)>uCenter.z*1.12; dead = outside; }
  if(dead){ vec4 n=spawn(id); if(s.w<=0.) n.z=rnd(id*31u+7u)*n.w; else if(outside) n.z=.15*n.w; gl_FragColor=n; return; } // вышедшая из региона частица сразу видна, без «вспышки» появления
  vec2 ll=s.xy; vec2 w1=wind(ll); vec2 w2=wind(adv(ll,w1,uDt*.5)); ll=adv(ll,w2,uDt);
  ll.x=mod(ll.x+180.,360.)-180.;
  if(abs(ll.y)>84.){ gl_FragColor=vec4(ll,s.w,s.w); return; }
  gl_FragColor=vec4(ll,s.z+uDt/3600.,s.w);
}`.replace('uniform sampler2D uState;', 'float wrapLon(float x){ return mod(x+540.,360.)-180.; }\nuniform sampler2D uState;');
const PART_VERT = WIND_GLSL + `
uniform vec3 uCenter; uniform float uMode;
uniform sampler2D uState;
uniform float uS; uniform float uAlpha; uniform float uSpeedMax; uniform float uHeight; uniform float uTailS;
varying vec4 vCol;
vec3 ramp(float t){ t=clamp(t,0.,1.); vec3 a=vec3(.16,.32,1.), b=vec3(.1,.85,.95), c=vec3(.95,.9,.35), d=vec3(1.,.9,.85);
  return t<.33?mix(a,b,t/.33):t<.66?mix(b,c,(t-.33)/.33):mix(c,d,(t-.66)/.34); }
// Хвост — линия тока назад по времени (6 отрезков, Рунге–Кутта 2): гладкий, не мерцает и не зависит от кадров.
void main(){
  int vid=gl_VertexID; int id=vid/12; int rem=vid-id*12; int k=rem/2; int j=k+(rem-k*2); int S=int(uS);
  vec4 st=texelFetch(uState,ivec2(id%S,id/S),0);
  vec2 ll=st.xy; float dtb=uTailS/6.;
  for(int m=0;m<6;m++){
    if(m>=j) break;
    vec2 w1=wind(ll); vec2 mid=adv(ll,w1,-dtb*.5); ll=adv(ll,wind(mid),-dtb);
  }
  float sp=length(wind(st.xy));
  float hr=float(pcg(uint(id)*2654435761u))/4294967295.;
  float r=1.+uHeight*(.12+.88*hr), la=radians(clamp(ll.y,-85.,85.)), lo=radians(ll.x);
  vec3 P=r*vec3(cos(la)*cos(lo), sin(la), -cos(la)*sin(lo));
  float fade = st.w<=0. ? 0. : clamp(min(st.z, st.w-st.z)/(.12*st.w),0.,1.);
  fade*=fade*(3.-2.*fade);
  if(uMode>.5){ vec2 dd=vec2((mod(st.x-uCenter.x+540.,360.)-180.)*cos(radians(st.y)), st.y-uCenter.y); fade*=smoothstep(uCenter.z*1.05, uCenter.z*.7, length(dd)); }
  float taper = max(1.-float(j)/6., 0.); taper*=taper;
  vCol=vec4(ramp(sp/uSpeedMax), uAlpha*fade*taper);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(P,1.);
}`;
const PART_FRAG = 'varying vec4 vCol; void main(){ gl_FragColor=vCol; }';

const P = {
  S: 0, n: 0, rt: [null, null], cur: 0, lines: null, mode: 1, seed: 1,
  sim: null, simScene: new THREE.Scene(), simCam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), mat: null,
  shared: {uA: {value: null}, uB: {value: null}, uGrid: {value: new THREE.Vector2(1, 1)}, uStepDeg: {value: .5}, uMix: {value: 0},
    uPA: {value: null}, uPB: {value: null}, uPBox: {value: new THREE.Vector4(0, 0, 1, 1)}, uPOn: {value: 0}, uPStep: {value: .25},
    uCenter: {value: new THREE.Vector3(0, 0, 9)}, uMode: {value: 1}}
};
function initParticles() {
  if (!hasFloatRT) return false;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), P.sim = new THREE.ShaderMaterial({
    uniforms: {...P.shared, uState: {value: null}, uS: {value: 1}, uDt: {value: 600}, uSeed: {value: 1}},
    vertexShader: 'void main(){ gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: SIM_FRAG, depthTest: false, depthWrite: false
  }));
  P.simScene.add(quad);
  P.mat = new THREE.ShaderMaterial({
    uniforms: {...P.shared, uState: {value: null}, uS: {value: 1}, uTailS: {value: 9000}, uAlpha: {value: .55}, uSpeedMax: {value: 25}, uHeight: {value: .02}},
    vertexShader: PART_VERT, fragmentShader: PART_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
  });
  return true;
}
function setParticleCount(n) {
  if (!P.mat) return;
  const S = Math.ceil(Math.sqrt(n));
  if (S !== P.S) {
    P.rt.forEach(t => t && t.dispose());
    const mk = () => new THREE.WebGLRenderTarget(S, S, {type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false});
    P.rt = [mk(), mk()];
    // чистое состояние: life=0 означает «ещё не посеяна»
    renderer.setRenderTarget(P.rt[0]); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.setRenderTarget(P.rt[1]); renderer.clear(); renderer.setRenderTarget(null); renderer.setClearColor(0x07060b, 1);
    P.S = S;
  }
  const max = n * 12;
  if (!P.lines) {
    const g = new THREE.BufferGeometry();
    P.lines = new THREE.LineSegments(g, P.mat); P.lines.frustumCulled = false; P.lines.renderOrder = 5; scene.add(P.lines);
  }
  P.lines.geometry.setDrawRange(0, max); P.n = n; setAlpha(); P.mat.uniforms.uS.value = S; P.sim.uniforms.uS.value = S;
}
function setAlpha() { // яркость одной частицы подбирается по числу наложений линий на пиксель
  if (!P.mat) return;
  const H = innerHeight, d = camera.position.length(), t20 = Math.tan(20 * D2R);
  const pxRad = H / (2 * t20 * Math.max(d - 1, .03)); // пикселей на радиан у поверхности
  const tailPx = Math.max(2, 20 * ui.tail * 3600 / RE * pxRad * .5);
  let area, n = P.n;
  if (ui.mode === 1) area = Math.PI * (ui.rad * D2R * pxRad) ** 2;
  else { const r = Math.tan(Math.asin(Math.min(.99, 1 / d))) * H / (2 * t20); area = Math.PI * r * r; n *= .5; }
  const overlaps = Math.max(1, n * tailPx / Math.max(area, 1));
  P.mat.uniforms.uAlpha.value = Math.min(.6, Math.max(.002, .38 / overlaps));
}
function stepParticles(dt) {
  if (!P.lines || !P.lines.visible) return;
  setAlpha();
  const U = P.sim.uniforms; U.uState.value = P.rt[P.cur].texture; U.uSeed.value = (P.seed = (P.seed + 1) % 100000);
  U.uDt.value = 600 * ui.speed; // фиксированный шаг: скорость вращения не прыгает вместе с кадровой частотой
  renderer.setRenderTarget(P.rt[1 - P.cur]); renderer.render(P.simScene, P.simCam); renderer.setRenderTarget(null);
  P.cur = 1 - P.cur; P.mat.uniforms.uState.value = P.rt[P.cur].texture;
  P.mat.uniforms.uTailS.value = ui.tail * 3600;
}

// ---------- состояние ----------
const ui = {surf: true, level: 'surf', speed: 1, hour: 0, mode: 1, rad: 9, tail: 2.5, glow: .45, count: 600000, cloud: .6};
let hour = 0, playing = false, L = null, dirty = true, lastRefresh = 0, sel = null, lastDetect = null;
const texCache = new Map();
function frameTex(L, h) {
  const key = L.id + h; if (texCache.has(key)) return texCache.get(key);
  const fr = L.frames[h], n = L.w * L.h, d = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { d[i * 4] = fr.u[i] * .1; d[i * 4 + 1] = fr.v[i] * .1; d[i * 4 + 2] = fr.s[i] * L.sk; d[i * 4 + 3] = fr.c[i]; }
  const t = new THREE.DataTexture(d, L.w, L.h, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
  texCache.set(key, t);
  if (texCache.size > 16) { const k = texCache.keys().next().value; texCache.get(k).dispose(); texCache.delete(k); }
  return t;
}
function patchTex(h) {
  const key = 'patch' + h; if (texCache.has(key)) return texCache.get(key);
  const pt = L.patch, fr = pt.frames[h], n = pt.w * pt.h, d = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { d[i * 4] = fr.u[i] * .1; d[i * 4 + 1] = fr.v[i] * .1; d[i * 4 + 2] = fr.s[i] * .1; d[i * 4 + 3] = fr.c[i]; }
  const t = new THREE.DataTexture(d, pt.w, pt.h, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
  texCache.set(key, t);
  if (texCache.size > 16) { const k = texCache.keys().next().value; texCache.get(k).dispose(); texCache.delete(k); }
  return t;
}
async function loadPatch() {
  const d = await getJson('patch-hours.json'), S = LAYERS.surf;
  S.patch = {w: d.w, h: d.h, lon0: d.lon0, lat0: d.lat0, step: d.step, lat0g: d.lat0, wrap: false, vsmooth: 2, sk: .1, vortMax: 1.3e-4,
    frames: d.p.map((_, i) => ({s: i16(d.p[i]), u: i16(d.u[i]), v: i16(d.v[i]), c: bytes(d.c[i])}))};
  if (L && L.id === 'surf') { syncWind(); dirty = true; }
}
function syncWind() {
  if (!L || !L.frames) return;
  const h0 = Math.min(Math.floor(hour), L.frames.length - 1), h1 = Math.min(h0 + 1, L.frames.length - 1);
  P.shared.uA.value = frameTex(L, h0); P.shared.uB.value = frameTex(L, h1); P.shared.uMix.value = h1 > h0 ? hour - h0 : 0;
  P.shared.uGrid.value.set(L.w, L.h); P.shared.uStepDeg.value = L.step;
  const sh = P.shared;
  if (L.patch) {
    const pt = L.patch, p0 = Math.min(Math.floor(hour), pt.frames.length - 1), p1 = Math.min(p0 + 1, pt.frames.length - 1);
    sh.uPA.value = patchTex(p0); sh.uPB.value = patchTex(p1); sh.uPBox.value.set(pt.lon0, pt.lat0, pt.w, pt.h); sh.uPStep.value = pt.step; sh.uPOn.value = 1;
  } else sh.uPOn.value = 0;
}

// ---------- перерисовка ----------
const small = document.createElement('canvas'), patchCanvas = document.createElement('canvas');
let PW = null; // активный региональный патч (кадр текущего времени)
function paintOverlay(z, f, zp) {
  const {w, h} = L; small.width = w; small.height = h;
  const ctx = small.getContext('2d'), img = ctx.createImageData(w, h), D = img.data;
  const showC = $('t-vort').checked, showA = $('t-anti').checked;
  for (let y = 0; y < h; y++) for (let px = 0; px < w; px++) {
    const x = (px + w / 2) % w, v = z[y * w + x], a = Math.min(1, Math.abs(v) / L.vortMax), lat = Math.abs(90 - y * L.step), fade = Math.min(1, Math.max(0, (lat - 6) / 8));
    const o = (y * w + px) * 4;
    if (v > 0 && showC) { D[o] = 255; D[o + 1] = 159; D[o + 2] = 67; D[o + 3] = 175 * Math.pow(a, .85) * fade; }
    else if (v < 0 && showA) { D[o] = 90; D[o + 1] = 169; D[o + 2] = 255; D[o + 3] = 175 * Math.pow(a, .85) * fade; }
  }
  ctx.putImageData(img, 0, 0);
  const g = texCanvas.getContext('2d'); g.imageSmoothingQuality = 'high';
  g.drawImage(baseCanvas, 0, 0); g.drawImage(small, 0, 0, TW, TH);
  if (PW && zp) { // региональный патч 0,25°: один пиксель холста на ячейку, поверх очищенной глобальной картинки
    const pc = patchCanvas; pc.width = PW.w; pc.height = PW.h;
    const pctx = pc.getContext('2d'), pimg = pctx.createImageData(PW.w, PW.h), Q = pimg.data;
    for (let y = 0; y < PW.h; y++) for (let x = 0; x < PW.w; x++) {
      const v = zp[y * PW.w + x], a = Math.min(1, Math.abs(v) / L.patch.vortMax), o = (y * PW.w + x) * 4;
      if (v > 0 && showC) { Q[o] = 255; Q[o + 1] = 159; Q[o + 2] = 67; Q[o + 3] = 175 * Math.pow(a, .85); }
      else if (v < 0 && showA) { Q[o] = 90; Q[o + 1] = 169; Q[o + 2] = 255; Q[o + 3] = 175 * Math.pow(a, .85); }
    }
    pctx.putImageData(pimg, 0, 0);
    const x0 = Math.round((PW.lon0 + 180) / 360 * TW), y0 = Math.round((90 - PW.lat0) / 180 * TH);
    for (const dx of [0, -TW]) { g.drawImage(baseCanvas, x0, y0, PW.w, PW.h, x0 + dx, y0, PW.w, PW.h); g.drawImage(pc, x0 + dx, y0); }
  }
  globeTex.needsUpdate = true;
}
const marker = (lon, lat, rad, col, segs = 48) => {
  const lo = lon * D2R, la = lat * D2R, e = [-Math.sin(lo), 0, -Math.cos(lo)], n = [-Math.sin(la) * Math.cos(lo), Math.cos(la), Math.sin(la) * Math.sin(lo)], c = sphere(lon, lat, 1.008);
  const rr = Math.sin(rad * D2R), pts = [];
  for (let i = 0; i <= segs; i++) { const t = i / segs * 2 * Math.PI, cs = Math.cos(t) * rr, sn = Math.sin(t) * rr; pts.push([c[0] + e[0] * cs + n[0] * sn, c[1] + e[1] * cs + n[1] * sn, c[2] + e[2] * cs + n[2] * sn]); }
  for (let i = 0; i < segs; i++) markLines.seg(pts[i], pts[i + 1], col);
};
function refresh(force) {
  if (!L || !L.frames) return;
  const f = blend(L, hour), z = vorticity(L, f);
  let zp = null;
  if (L.patch) { PW = Object.assign(blend(L.patch, hour), {w: L.patch.w, h: L.patch.h, lon0: L.patch.lon0, lat0: L.patch.lat0, step: L.patch.step}); zp = vorticity(L.patch, PW); } else PW = null;
  paintOverlay(z, f, zp);
  buildIso(L, f); buildStreams(L, f); buildArrows(L, f, true);
  const det = lastDetect = detect(L, f, z);
  if (sel) { let best = null, bd = 14; for (const c of det.lows) { const d = gcDeg(c.lon, c.lat, sel.lon, sel.lat); if (d < bd) { bd = d; best = c; } } if (best) { sel.lon = best.lon; sel.lat = best.lat; sel.val = best.val; sel.wind = best.wind; } }
  else if (det.lows.length) { sel = {...det.lows[0]}; }
  markLines.reset();
  for (const c of det.lows) marker(c.lon, c.lat, 2.4, [1, .62, .26]);
  for (const c of det.highs) marker(c.lon, c.lat, 2.4, [.35, .66, 1]);
  if (sel && ui.mode === 1) marker(sel.lon, sel.lat, ui.rad, [1, 1, 1], 72);
  markLines.done();
  updateList(det); updateCenter();
  isoLines.mesh.visible = $('t-iso').checked; streamLines.mesh.visible = $('t-stream').checked; arrowLines.mesh.visible = $('t-arrow').checked;
  dirty = false; lastRefresh = performance.now();
}
function updateCenter() { if (P.sim && sel) P.sim.uniforms.uCenter.value.set(sel.lon, sel.lat, ui.rad); }
const lowsEl = $('lows'), items = [];
function updateList(det) {
  const all = [...det.lows.map(c => ({...c, t: 'low'})), ...det.highs.map(c => ({...c, t: 'high'}))];
  while (items.length < 12) { const b = document.createElement('button'); b.addEventListener('click', () => pick(items.indexOf(b))); lowsEl.appendChild(b); items.push(b); }
  items.forEach((b, i) => {
    const c = all[i]; b.hidden = !c; if (!c) return; b.__c = c;
    const dir = (c.lat >= 0 ? c.lat.toFixed(0) + '°N' : -c.lat.toFixed(0) + '°S') + ' ' + (c.lon >= 0 ? c.lon.toFixed(0) + '°E' : -c.lon.toFixed(0) + '°W');
    const v = L.id === 'surf' ? c.val.toFixed(0) + ' гПа' : 'ζ ' + (Math.abs(c.zeta) * 1e5).toFixed(0) + '·10⁻⁵';
    b.innerHTML = `<i class="sw" style="background:${c.t === 'low' ? '#ff9f43' : '#5aa9ff'}"></i>${c.t === 'low' ? 'Циклон' : 'Антициклон'} · ${dir} · ${v} · ${c.wind.toFixed(0)} м/с`;
    b.setAttribute('aria-pressed', String(sel && c.t === 'low' && gcDeg(c.lon, c.lat, sel.lon, sel.lat) < .01));
  });
}
function pick(i) {
  const c = items[i] && items[i].__c; if (!c) return;
  sel = {...c}; if (c.t === 'low') setMode(1); flyTo(c.lon, c.lat, c.t === 'low' ? Math.max(1.25, 1 + ui.rad * .075) : 1.8); dirty = true;
}

// ---------- камера ----------
let fly = null;
function flyTo(lon, lat, dist) {
  const to = new THREE.Vector3(...sphere(lon, lat)), from = camera.position.clone().normalize();
  fly = {t: 0, from, q: new THREE.Quaternion().setFromUnitVectors(from, to), fd: camera.position.length(), td: dist};
}
controls.addEventListener('start', () => { fly = null; });
const ident = new THREE.Quaternion();
function stepCamera(dt) {
  if (fly) {
    fly.t = Math.min(1, fly.t + dt / 1.6); const e = fly.t * fly.t * (3 - 2 * fly.t);
    const d = fly.from.clone().applyQuaternion(ident.clone().slerp(fly.q, e)); camera.position.copy(d.multiplyScalar(fly.fd + (fly.td - fly.fd) * e));
    if (fly.t >= 1) fly = null;
  }
  const dist = camera.position.length();
  controls.rotateSpeed = Math.min(1, Math.max(.07, (dist - 1) * .55));
  controls.zoomSpeed = .5 + Math.min(1, dist - 1) * .6;
  controls.update();
}

// ---------- интерфейс ----------
const fmtDate = (t) => { const d = new Date(t); return d.toISOString().slice(8, 10) + '.' + d.toISOString().slice(5, 7) + ' ' + d.toISOString().slice(11, 16) + ' UTC'; };
function syncTime() {
  $('hour').value = hour;
  $('hlab').innerHTML = `+${hour.toFixed(1).replace('.', ',')} ч <small>· ${fmtDate(L.base.getTime() + hour * 3600e3)} · прогноз GFS f${String(Math.round(hour)).padStart(3, '0')}</small>`;
}
function setMode(m) { ui.mode = m; $('m-glob').setAttribute('aria-pressed', String(m === 0)); $('m-cyc').setAttribute('aria-pressed', String(m === 1)); if (P.sim) P.sim.uniforms.uMode.value = m; setAlpha(); dirty = true; }
async function setLevel(id) {
  ui.level = id; ['surf', 'p700'].forEach(k => $('lv-' + k).setAttribute('aria-pressed', String(k === id)));
  const Ld = LAYERS[id];
  if (!Ld.w) { msg.style.opacity = 1; msg.textContent = 'Загружаю прогноз GFS: ' + Ld.label + '…'; Object.assign(Ld, Ld.parse(await getJson(Ld.file))); Ld.n = Ld.w * Ld.h; }
  L = Ld; sel = null; arrowKey = ''; texCache.clear();
  $('stamp').textContent = L.stamp(); $('lvnote').textContent = L.note; $('fprog').textContent = '';
  $('vmax').textContent = L.vmaxTxt; $('vmax2').textContent = (L.speedMax / 2) + ' м/с';
  P.mat && (P.mat.uniforms.uSpeedMax.value = L.speedMax);
  syncWind(); syncTime(); dirty = true; msg.style.opacity = 0; refresh();
  if (sel) { /* центр для частиц */ }
}
const bindRange = (id, key, fmt, fn) => {
  const el = $(id), out = $('v-' + id.slice(2)), upd = () => { ui[key] = +el.value; out.textContent = fmt(ui[key]); };
  el.addEventListener('input', () => { upd(); fn && fn(ui[key]); }); upd(); return upd;
};
function wire() {
  bindRange('s-count', 'count', v => (v / 1e6).toFixed(1).replace('.', ',') + ' млн');
  $('s-count').addEventListener('change', () => setParticleCount(ui.count));
  bindRange('s-cloud', 'cloud', v => Math.round(v * 100) + '%');
  bindRange('s-speed', 'speed', v => '×' + v.toFixed(1));
  bindRange('s-tail', 'tail', v => v.toFixed(1) + ' ч');
  bindRange('s-rad', 'rad', v => v + '°', () => { updateCenter(); dirty = true; });
  bindRange('s-glow', 'glow', v => v.toFixed(2), v => (bloom.strength = v));
  bloom.strength = ui.glow;
  ['vort', 'anti', 'iso', 'stream', 'arrow', 'cloud'].forEach(k => $('t-' + k).addEventListener('change', () => { dirty = true; }));
  $('t-part').addEventListener('change', e => { P.lines && (P.lines.visible = e.target.checked); });
  $('m-glob').onclick = () => setMode(0); $('m-cyc').onclick = () => { setMode(1); sel && flyTo(sel.lon, sel.lat, Math.max(1.25, 1 + ui.rad * .075)); };
  $('lv-surf').onclick = () => setLevel('surf'); $('lv-p700').onclick = () => setLevel('p700');
  $('go-planet').onclick = () => flyTo(Math.atan2(-camera.position.z, camera.position.x) / D2R, Math.asin(camera.position.y / camera.position.length()) / D2R, 3.2);
  $('go-region').onclick = () => flyTo(Math.atan2(-camera.position.z, camera.position.x) / D2R, Math.asin(camera.position.y / camera.position.length()) / D2R, 1.5);
  $('go-cyc').onclick = () => { if (sel) { setMode(1); flyTo(sel.lon, sel.lat, Math.max(1.25, 1 + ui.rad * .075)); } };
  $('hour').addEventListener('input', e => { hour = +e.target.value; syncTime(); syncWind(); dirty = true; });
  $('play').onclick = () => { playing = !playing; $('play').setAttribute('aria-pressed', String(playing)); $('play').textContent = playing ? '❚❚ Пауза' : '▶ Ход'; };
  const q = $('quick'); [0, 6, 12, 18, 24].forEach(h => { const b = document.createElement('button'); b.textContent = '+' + h; b.onclick = () => { hour = h; syncTime(); syncWind(); dirty = true; }; q.insertBefore(b, $('fprog')); });
  $('toggle').onclick = () => { const p = $('panel'); p.classList.toggle('hide'); $('toggle').setAttribute('aria-pressed', String(!p.classList.contains('hide'))); };
  if (innerWidth < 700) $('panel').classList.add('hide');
}

// ---------- запуск ----------
function resize() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h;
  const sh = w > 700 ? -150 : 0; camera.setViewOffset(w, h, sh, -34, w, h); camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
let last = performance.now(), fps = 0, acc = 0, cnt = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  acc += dt; cnt++; if (acc > .6) { fps = cnt / acc; acc = cnt = 0; $('status').textContent = `${fps.toFixed(0)} кадр/с · ${P.lines && P.lines.visible ? (P.n / 1e6).toFixed(1) + ' млн частиц' : 'частицы выкл.'} · dist ${camera.position.length().toFixed(2)}`; }
  if (!L || !L.frames) { composer.render(); return; }
  if (playing) { hour += dt * .5; if (hour > HOURS) hour = 0; syncTime(); syncWind(); dirty = true; }
  if (dirty && now - lastRefresh > (playing ? 160 : 40)) refresh();
  else if ($('t-arrow').checked) buildArrows(L, blend(L, hour), false);
  sunUniform.value.copy(sunVec(LAYERS.surf.base.getTime() + hour * 3600e3)); updateClouds();
  stepCamera(dt); stepParticles(dt);
  composer.render();
}
async function start() {
  resize();
  try {
    const coast = await getJson('coast.json'); await buildCoast(coast);
    const ok = initParticles(); wire();
    if (!ok) { $('t-part').checked = false; $('t-part').disabled = true; $('v-count').textContent = 'нет float RT'; }
    else { setParticleCount(ui.count); P.sim.uniforms.uMode.value = ui.mode; }
    requestAnimationFrame(frame);
    loadClouds().catch(e => console.warn('облака не загружены', e));
    loadPatch().catch(e => console.warn('патч 0,25° не загружен', e));
    await setLevel('surf');
    if (sel) flyTo(sel.lon, sel.lat, Math.max(1.35, 1 + ui.rad * .075));
    window.__atm = {composer, bloom, renderer, ui, P, camera, scene, setLevel, setParticleCount, get hour() { return hour; }, set hour(v) { hour = v; syncTime(); syncWind(); dirty = true; }, get L() { return L; }, get sel() { return sel; }, flyTo, setMode, get det() { return lastDetect; }};
  } catch (e) { console.error(e); msg.style.opacity = 1; msg.textContent = 'Ошибка: ' + e.message; }
}
start();
