// Ветер GFS в 3D: частицы летят по полю ветра на GPU (RK2, среднеточечный метод), цвет по скорости, изобары и центры циклонов.
// Источники: crates/harness_ide/assets/globe/gfs.bin (10 м, 0,25°, один срок) и crates/math_physics/assets/gfs700.bin (700 гПа, 1°).
import * as THREE from 'three';

const R = 6.371; // единицы сцены: 1 = 1000 км
async function unz(b64) {
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
const half = (arr, ch, scale) => { // N значений i16 (каналы подряд) -> RG half float
  const n = arr[0].length, out = new Uint16Array(n * 2);
  for (let i = 0; i < n; i++) for (let k = 0; k < ch; k++) out[i * 2 + k] = THREE.DataUtils.toHalfFloat(arr[k][i] * scale);
  return out;
};
const dataTex = (data, w, h, fmt, type = THREE.HalfFloatType) => {
  const t = new THREE.DataTexture(data, w, h, fmt, type); t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t;
};

const COMMON = /* glsl */`
const float PI = 3.14159265359;
const float RE = 6371000.;
uniform sampler2D surf, upper;
uniform float useUpper;
vec2 windAt(float lon, float lat, float h) {
  vec2 a = texture2D(surf, vec2(lon / (2. * PI) + .5 / 1440., ((PI / 2. - lat) / PI * 720. + .5) / 721.)).rg;
  vec2 b = texture2D(upper, vec2(lon / (2. * PI) + .5 / 360., ((PI / 2. - lat) / PI * 180. + .5) / 181.)).rg;
  return mix(a, b, h * useUpper);
}
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float heightOf(vec2 uv) { return hash12(uv * 1217.3 + 7.1); }
vec2 rate(vec2 p, float h) { // рад/с
  vec2 w = windAt(p.x, p.y, h);
  return vec2(w.x / (RE * max(cos(p.y), .05)), w.y / RE);
}
`;
const SIM = /* glsl */`
uniform sampler2D state;
uniform vec4 box;      // центр lon, lat, полуразмеры lon, lat (рад)
uniform float dt, life, frame, step;
varying vec2 vUv;
${COMMON}
void main() {
  vec4 s = texture2D(state, vUv);
  float h = heightOf(vUv);
  vec2 p = s.xy;
  // RK2 (средняя точка): k1 в начале, k2 в середине шага
  vec2 k1 = rate(p, h), k2 = rate(p + .5 * step * k1, h);
  p += step * k2;
  float age = s.w - dt / life;
  vec2 d = vec2(p.x - box.x, p.y - box.y);
  d.x = mod(d.x + PI, 2. * PI) - PI;
  bool out_ = age <= 0. || abs(d.x) > box.z * 1.02 || abs(d.y) > box.w * 1.02 || abs(p.y) > 1.5;
  if (out_) {
    vec2 r = vec2(hash12(vUv * 913. + frame * .37), hash12(vUv * 571. + frame * .91 + 3.));
    float lat0 = max(box.y - box.w, -1.5), lat1 = min(box.y + box.w, 1.5);
    p = vec2(box.x + (r.x * 2. - 1.) * box.z, asin(mix(sin(lat0), sin(lat1), r.y)));
    age = .6 + .4 * hash12(vUv * 77. + frame);
  }
  float sp = length(windAt(p.x, p.y, h));
  gl_FragColor = vec4(p, sp, age);
}`;
const VERT = /* glsl */`
uniform sampler2D cur, prev;
uniform float size, tail, shell, base, dt, bright;
varying vec4 vCol;
${COMMON}
vec3 ramp(float v) {
  vec3 c0 = vec3(.17, .23, .62), c1 = vec3(.16, .66, .84), c2 = vec3(.37, .89, .63), c3 = vec3(.95, .92, .29), c4 = vec3(1., .48, .18), c5 = vec3(1., .18, .43);
  float t = clamp(v / 40., 0., 1.) * 5.;
  return t < 1. ? mix(c0, c1, t) : t < 2. ? mix(c1, c2, t - 1.) : t < 3. ? mix(c2, c3, t - 2.) : t < 4. ? mix(c3, c4, t - 3.) : mix(c4, c5, t - 4.);
}
vec3 toXyz(vec2 p, float h) { float r = ${R.toFixed(3)} + base + shell * h; return r * vec3(-cos(p.x) * cos(p.y), sin(p.y), sin(p.x) * cos(p.y)); }
void main() {
  int id = gl_VertexID >> 1; bool head = (gl_VertexID & 1) == 1;
  vec2 uv = (vec2(float(id % int(size)), float(id / int(size))) + .5) / size;
  vec4 c = texture2D(cur, uv), q = texture2D(prev, uv);
  float h = heightOf(uv);
  bool fresh = c.w > q.w + .01; // перерождение: хвост не тянем через полглобуса
  vec2 p = head ? c.xy : (fresh ? c.xy : c.xy - (c.xy - q.xy) * tail);
  // lon хранится в долготе GFS: u = lon/360, x = -cos(lon+pi)... совпадает с SphereGeometry при сдвиге на pi
  vec2 pp = vec2(p.x + PI, p.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(toXyz(pp, h), 1.);
  float fade = smoothstep(0., .12, c.w) * smoothstep(1.02, .85, c.w);
  float a = fade * (head ? 1. : .0) + fade * (head ? 0. : .25);
  vCol = vec4(ramp(c.z), a * bright * .035);
}`;
const FRAG = /* glsl */`varying vec4 vCol; void main() { gl_FragColor = vCol; }`;

const EARTH_V = `varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const EARTH_F = /* glsl */`
uniform sampler2D map, pTex, cTex; uniform float showP, showC, showI, dim;
varying vec2 vUv; varying vec3 vN;
void main() {
  vec3 col = texture2D(map, vUv).rgb * (.55 + .5 * max(dot(normalize(vN), normalize(vec3(.45, .55, .7))), 0.));
  float p = texture2D(pTex, vec2(vUv.x + .5 + .5 / 720., 1. - vUv.y)).r; // hPa, сетка GFS начинается с lon = 0, u = (lon + 180) / 360
  col = mix(col, vec3(.85), showC * texture2D(cTex, vec2(vUv.x + .5 + .5 / 720., 1. - vUv.y)).r * .55);
  float lowK = smoothstep(1012., 985., p), highK = smoothstep(1018., 1040., p);
  col = mix(col, vec3(.35, .4, 1.), showP * lowK * .55); col = mix(col, vec3(1., .65, .2), showP * highK * .5);
  float f = abs(fract(p / 4. + .5) - .5) / (fwidth(p / 4.) + 1e-5);
  col = mix(col, vec3(1.), showI * (1. - smoothstep(.0, 1.3, f)) * .55);
  gl_FragColor = vec4(col * dim, 1.);
}`;

function label(text, color) {
  const cv = document.createElement('canvas'); cv.width = 320; cv.height = 96; const x = cv.getContext('2d');
  x.strokeStyle = color; x.lineWidth = 6; x.beginPath(); x.arc(160, 26, 17, 0, 7); x.stroke();
  x.font = '600 24px system-ui,sans-serif'; x.textAlign = 'center'; x.lineWidth = 6; x.lineJoin = 'round'; x.strokeStyle = '#05060c'; x.strokeText(text, 160, 80); x.fillStyle = '#fff'; x.fillText(text, 160, 80);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({map: t, depthTest: true, depthWrite: false, transparent: true, fog: false})); s.center.set(.5, .72); return s;
}

// Центры циклонов и антициклонов: экстремумы давления на уровне моря, сглаженного боксом ±2° (1° сетка), с подавлением соседей.
function findCentres(p, w, h) { // p в гПа, 0,5° сетка: w=720, h=361
  const k = 4, g = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let s = 0, n = 0; for (let dj = -k; dj <= k; dj++) { const jj = j + dj; if (jj < 0 || jj >= h) continue; for (let di = -k; di <= k; di++) { s += p[jj * w + (i + di + w) % w]; n++; } }
    g[j * w + i] = s / n;
  }
  const items = []; for (let j = 0; j < h; j++) { const lat = 90 - j / 2; if (Math.abs(lat) > 75 || Math.abs(lat) < 12) continue; for (let i = 0; i < w; i++) items.push([j, i, g[j * w + i]]); }
  const pick = (cmp, n) => {
    const s = items.slice().sort(cmp), out = [];
    for (const it of s) { if (out.every(o => Math.abs(o[0] - it[0]) > 24 || Math.min(Math.abs(o[1] - it[1]), w - Math.abs(o[1] - it[1])) > 44)) out.push(it); if (out.length >= n) break; }
    return out.map(([j, i, v]) => ({lat: 90 - j / 2, lon: i / 2, hpa: v}));
  };
  return {lows: pick((a, b) => a[2] - b[2], 3), highs: pick((a, b) => b[2] - a[2], 2)};
}

export async function buildWind(ctx) {
  const {renderer, camera, controls, scene, texLoader} = ctx;
  if (!renderer.capabilities.isWebGL2 || !renderer.extensions.has('EXT_color_buffer_float')) throw new Error('нужен WebGL2 с float-текстурами (EXT_color_buffer_float)');
  const json = await fetch('overview-models/wind-gfs.json').then(r => r.json());
  const i16 = async b => new Int16Array(await unz(b));
  const [u, v, p, u7, v7] = await Promise.all([i16(json.u), i16(json.v), i16(json.p), i16(json.u7), i16(json.v7)]);
  const cloud = new Uint8Array(await unz(json.c));
  const surfTex = dataTex(half([u, v], 2, .1), json.sw, json.sh, THREE.RGFormat), upperTex = dataTex(half([u7, v7], 2, .01), json.uw, json.uh, THREE.RGFormat);
  const pHpa = Float32Array.from(p, x => x / 10), pTex = dataTex(Uint16Array.from(pHpa, x => THREE.DataUtils.toHalfFloat(x)), json.pw, json.ph, THREE.RedFormat);
  const cTex = dataTex(Uint16Array.from(cloud, x => THREE.DataUtils.toHalfFloat(x / 100)), json.pw, json.ph, THREE.RedFormat);
  pTex.wrapS = cTex.wrapS = THREE.RepeatWrapping;
  const centres = findCentres(pHpa, json.pw, json.ph);

  const map = await texLoader.loadAsync('overview-img/planet-2.jpg'); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const root = new THREE.Group();
  const earth = new THREE.Mesh(new THREE.SphereGeometry(R, 128, 64), new THREE.ShaderMaterial({
    uniforms: {map: {value: map}, pTex: {value: pTex}, cTex: {value: cTex}, showP: {value: 1}, showC: {value: 1}, showI: {value: 1}, dim: {value: 1}},
    vertexShader: EARTH_V, fragmentShader: EARTH_F, extensions: {derivatives: true}}));
  const glow = new THREE.Mesh(new THREE.SphereGeometry(R * 1.035, 96, 48), new THREE.ShaderMaterial({transparent: true, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec3 n; varying vec3 v; void main(){ n=normalize(normalMatrix*normal); vec4 p=modelViewMatrix*vec4(position,1.); v=normalize(-p.xyz); gl_Position=projectionMatrix*p; }',
    fragmentShader: 'varying vec3 n; varying vec3 v; void main(){ float f=pow(clamp(-dot(n,v),0.,1.),2.2); gl_FragColor=vec4(.35,.62,1.,1.)*f*1.3; }'}));
  root.add(earth, glow);
  const ll = (lat, lon) => { const p_ = (lon + 180) * Math.PI / 180, f = lat * Math.PI / 180; return new THREE.Vector3(-Math.cos(p_) * Math.cos(f), Math.sin(f), Math.sin(p_) * Math.cos(f)); };

  // GPGPU: два float-текстуры состояния (lon, lat, скорость, возраст), по одной ячейке на частицу.
  const quadScene = new THREE.Scene(), quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const common = {surf: {value: surfTex}, upper: {value: upperTex}, useUpper: {value: 1}};
  const simMat = new THREE.ShaderMaterial({uniforms: {...common, state: {value: null}, box: {value: new THREE.Vector4()}, dt: {value: 0}, life: {value: 10}, frame: {value: 0}, step: {value: 0}},
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: SIM, depthTest: false, depthWrite: false});
  quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), simMat));
  const lineMat = new THREE.ShaderMaterial({uniforms: {...common, cur: {value: null}, prev: {value: null}, size: {value: 1}, tail: {value: 1}, shell: {value: .12}, base: {value: .01}, dt: {value: 1}, bright: {value: 1}},
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending});
  let S = 0, rts = [], lines = null, cur = 0, frame = 0;
  const box = {lon: 0, lat: 0, dlon: Math.PI, dlat: Math.PI / 2};
  const rtOpts = {type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false};
  function alloc(count) {
    S = Math.ceil(Math.sqrt(count)); rts.forEach(r => r.dispose()); rts = [new THREE.WebGLRenderTarget(S, S, rtOpts), new THREE.WebGLRenderTarget(S, S, rtOpts)];
    if (lines) { root.remove(lines); lines.geometry.dispose(); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Int8Array(S * S * 2), 1)); g.setDrawRange(0, S * S * 2); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 20);
    lines = new THREE.LineSegments(g, lineMat); lines.frustumCulled = false; lines.renderOrder = 2; root.add(lines);
    lineMat.uniforms.size.value = S; seed();
  }
  function seed() { // начальное заполнение случайными точками региона
    const d = new Float32Array(S * S * 4);
    for (let i = 0; i < S * S; i++) {
      const lat0 = Math.max(box.lat - box.dlat, -1.5), lat1 = Math.min(box.lat + box.dlat, 1.5), r = Math.random;
      d.set([box.lon + (r() * 2 - 1) * box.dlon, Math.asin(Math.sin(lat0) + (Math.sin(lat1) - Math.sin(lat0)) * r()), 0, r()], i * 4);
    }
    const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true;
    simMat.uniforms.state.value = t; simMat.uniforms.step.value = 0; simMat.uniforms.dt.value = 0;
    renderer.setRenderTarget(rts[0]); renderer.render(quadScene, quadCam); renderer.setRenderTarget(null); cur = 0; t.dispose();
    renderer.setRenderTarget(rts[1]); renderer.render(quadScene, quadCam); renderer.setRenderTarget(null);
  }

  // Панель управления
  const st = {count: 500000, timeScale: 10000, tail: .2, bright: 1, shell: .12, paused: false};
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt) e.textContent = txt; return e; };
  const row1 = mk('div', 'ctl'), row2 = mk('div', 'ctl'), fps = mk('span', 'chip');
  row1.style.margin = row2.style.margin = 0;
  const targets = [{name: 'Весь глобус', lat: 20, lon: 10, global: true}, ...centres.lows.map((c, i) => ({...c, name: `Циклон ${i + 1}: ${Math.round(c.hpa)} гПа`, kind: 'low'})), ...centres.highs.map((c, i) => ({...c, name: `Антициклон ${i + 1}: ${Math.round(c.hpa)} гПа`, kind: 'high'}))];
  const tb = targets.map(t => { const b = mk('button', 'btn', t.name); b.type = 'button'; b.setAttribute('aria-pressed', 'false'); b.addEventListener('click', () => focus(t)); row1.appendChild(b); return b; });
  for (const t of targets.filter(t => t.kind)) { const s = label(`${t.kind === 'low' ? 'Ц' : 'А'} ${Math.round(t.hpa)} гПа · ${Math.abs(Math.round(t.lat))}°${t.lat >= 0 ? 'с' : 'ю'}.ш.`, t.kind === 'low' ? '#7f8cff' : '#ffb34a'); s.position.copy(ll(t.lat, t.lon > 180 ? t.lon - 360 : t.lon).multiplyScalar(R + .22)); s.renderOrder = 5; root.add(s); t.sprite = s; }
  const slider = (name, min, max, step, val, fmt, on, ev = 'input') => {
    const l = mk('label', 'chip'); l.style.cssText = 'display:inline-flex;gap:6px;align-items:center;font-size:12px'; const i = mk('input'); i.type = 'range'; i.min = min; i.max = max; i.step = step; i.value = val; i.style.width = '110px';
    const o = mk('span', '', fmt(val)); i.addEventListener(ev, () => { o.textContent = fmt(+i.value); on(+i.value); }); l.append(name + ' ', i, o); row2.appendChild(l); return i;
  };
  const toggle = (name, on, f) => { const b = mk('button', 'btn', name); b.type = 'button'; b.setAttribute('aria-pressed', on); b.addEventListener('click', () => { const v = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', v); f(v); }); row2.appendChild(b); };
  const fmtN = n => n >= 1e6 ? (n / 1e6).toFixed(1) + ' млн' : Math.round(n / 1e3) + ' тыс.';
  slider('Частиц', 100000, 2000000, 100000, st.count, fmtN, v => { st.count = v; alloc(v); }, 'change');
  slider('Время ×', 1000, 40000, 1000, st.timeScale, v => v / 1000 + 'k', v => st.timeScale = v);
  slider('Хвост', .02, .8, .02, st.tail, v => v.toFixed(2) + ' с', v => st.tail = v);
  slider('Яркость', .2, 3, .1, st.bright, v => v.toFixed(1), v => st.bright = v);
  slider('Слой', .02, .4, .02, st.shell, v => (v * 1000 | 0) + ' км', v => st.shell = v);
  toggle('700 гПа', true, v => common.useUpper.value = +v);
  toggle('Изобары', true, v => earth.material.uniforms.showI.value = +v);
  toggle('Давление', true, v => earth.material.uniforms.showP.value = +v);
  toggle('Облака', true, v => earth.material.uniforms.showC.value = +v);
  toggle('Пауза', false, v => st.paused = v);
  row2.appendChild(fps);

  // Камера летит к цели по дуге: направление slerp, расстояние линейно.
  let flight = null;
  function focus(t) {
    tb.forEach((b, i) => b.setAttribute('aria-pressed', targets[i] === t));
    const lon = t.lon * Math.PI / 180, lat = t.lat * Math.PI / 180;
    // долгота в состоянии = долгота GFS (0..2π), см. сдвиг PI в вершинном шейдере
    Object.assign(box, t.global ? {lon: 0, lat: 0, dlon: Math.PI, dlat: Math.PI / 2} : {lon, lat, dlon: Math.min(Math.PI, .34 / Math.max(Math.cos(lat), .35)), dlat: .24});
    simMat.uniforms.box.value.set(box.lon, box.lat, box.dlon, box.dlat); earth.material.uniforms.dim.value = t.global ? .5 : 1; seed();
    const dir = ll(t.lat, t.lon > 180 ? t.lon - 360 : t.lon), q0 = camera.position.clone().normalize(), q = new THREE.Quaternion().setFromUnitVectors(q0, dir);
    const d0 = camera.position.length(), d1 = t.global ? 19 : R + 5.2, t0 = performance.now();
    flight = () => { const e = Math.min(1, (performance.now() - t0) / 1800), s = e * e * (3 - 2 * e); camera.position.copy(q0).applyQuaternion(new THREE.Quaternion().slerp(q, s)).multiplyScalar(d0 + (d1 - d0) * s); if (e >= 1) flight = null; };
  }

  const out = {group: root, stage: 'custom', noShadow: true, units: 'тыс. км', ui: [row1, row2], actions: []};
  const hintP = mk('p', 'hint'); hintP.style.margin = '4px 0 0'; out.ui.push(hintP);
  let acc = 0, nf = 0, last = performance.now();
  out.setup = () => {
    controls.autoRotate = false; controls.screenSpacePanning = true; controls.minDistance = R + .35; controls.maxDistance = 40; controls.enablePan = false;
    camera.near = .05; camera.far = 200; camera.updateProjectionMatrix(); controls.maxPolarAngle = Math.PI;
    scene.background = new THREE.Color(0x03040a); camera.position.set(0, 4, 18); controls.target.set(0, 0, 0); controls.update();
    if (!rts.length) { alloc(st.count); focus(targets[1]); }
  };
  out.tick = dt => {
    flight?.();
    const d = camera.position.length();
    for (const t of targets) if (t.sprite) { const k = Math.max(.08, (d - R) * .07); t.sprite.scale.set(k * 3.2, k * 1.0, 1); }
    // шаг интегрирования: реальные секунды × ускорение; кадр дробим, чтобы за шаг не уходить дальше ~0.15°
    const sim = st.paused ? 0 : dt * st.timeScale;
    simMat.uniforms.dt.value = dt; simMat.uniforms.step.value = sim; simMat.uniforms.frame.value = ++frame; simMat.uniforms.life.value = 9;
    const src = rts[cur], dst = rts[1 - cur];
    simMat.uniforms.state.value = src.texture; renderer.setRenderTarget(dst); renderer.render(quadScene, quadCam); renderer.setRenderTarget(null);
    cur = 1 - cur;
    lineMat.uniforms.cur.value = dst.texture; lineMat.uniforms.prev.value = src.texture;
    lineMat.uniforms.tail.value = st.paused || dt <= 0 ? 0 : st.tail * (box.dlon > 3 ? 7 : 1) / dt; lineMat.uniforms.shell.value = st.shell; lineMat.uniforms.bright.value = st.bright * Math.min(1.8, 600000 / st.count + .4) * (box.dlon > 3 ? 9 : 1);
    acc += dt; nf++; if (acc > .5) { fps.textContent = `${(nf / acc).toFixed(0)} кадр/с · ${(S * S).toLocaleString('ru')} частиц`; acc = 0; nf = 0; }
  };
  hintP.textContent = 'Слои: 10 м — GFS 16.12.2026 12 UTC +3 ч (0,25°); 700 гПа — GFS 15.12.2026 00 UTC (1°), срок на 39 ч раньше. Ветер заморожен, время ускорено.';
  out.text = ['Ветер и циклоны в 3D', 'Частицы GPU идут по полю ветра GFS методом Рунге — Кутты 2-го порядка (в Studio сейчас шаг Эйлера). Высота частицы выбирает между ветром 10 м и 700 гПа. Белые линии — изобары через 4 гПа, синий оттенок — низкое давление, оранжевый — высокое, белая дымка — облачность GFS. Метки показывают центры циклонов и антициклонов, найденные по давлению на уровне моря.', 'реальные данные GFS · 200 тыс.–2 млн частиц (в Studio их больше)'];
  return out;
}
