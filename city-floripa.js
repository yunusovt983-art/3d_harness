// Florianópolis: zoom from orbit to the blocks of Santa Catarina island.
// Units: metres in a local ENU frame at the Hercílio Luz bridge (x east, y up, z south);
// the planet centre is (0, -R, 0). Shaders use planet-centred kilometres for the sky.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const R = 6371000, D2R = Math.PI / 180, R2D = 180 / Math.PI;
const DATA = 'city-data/floripa/';
const C = { lon: -48.56511, lat: -27.59381 };
const $ = (id) => document.getElementById(id);
const status = $('status');

// ---------- Geodesy (pure) ----------
const sl0 = Math.sin(C.lat * D2R), cl0 = Math.cos(C.lat * D2R), so0 = Math.sin(C.lon * D2R), co0 = Math.cos(C.lon * D2R);
function enu(lon, lat, h = 0, out = new THREE.Vector3()) {
  const la = lat * D2R, lo = lon * D2R, r = R + h;
  const X = r * Math.cos(la) * Math.cos(lo), Y = r * Math.cos(la) * Math.sin(lo), Z = r * Math.sin(la);
  const e = -so0 * X + co0 * Y;
  const n = -sl0 * co0 * X - sl0 * so0 * Y + cl0 * Z;
  const u = cl0 * co0 * X + cl0 * so0 * Y + sl0 * Z - R;
  return out.set(e, u, -n);
}
function geo(p) { // ENU (three) -> {lon, lat, h}
  const e = p.x, n = -p.z, u = p.y + R;
  const X = -so0 * e - sl0 * co0 * n + cl0 * co0 * u;
  const Y = co0 * e - sl0 * so0 * n + cl0 * so0 * u;
  const Z = cl0 * n + sl0 * u;
  return { lon: Math.atan2(Y, X) * R2D, lat: Math.atan2(Z, Math.hypot(X, Y)) * R2D, h: Math.hypot(X, Y, Z) - R };
}
const AXIS = new THREE.Vector3(0, sl0, -cl0); // planet rotation axis in ENU
function frameAt(p) { // local up / east / north at a point
  const up = new THREE.Vector3(p.x, p.y + R, p.z).normalize();
  const east = new THREE.Vector3().crossVectors(AXIS, up).normalize();
  const north = new THREE.Vector3().crossVectors(up, east);
  return { up, east, north };
}
const mercY = (lat) => (1 - Math.asinh(Math.tan(lat * D2R)) / Math.PI) / 2; // 0..1
const tileLon = (x) => x / 16384 * 360 - 180;
const tileLat = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 16384))) * R2D;

// ---------- Renderer ----------
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.62;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 1e9);

// Shared uniforms for sky, haze, terrain, water.
const U = {
  uSun: { value: new THREE.Vector3(0, 1, 0) },
  uCamPc: { value: new THREE.Vector3() },
  uHaze: { value: 2.4 },
  uSunE: { value: 20.0 },
  uTime: { value: 0 },
  uWaves: { value: 1 },
  uPlan: { value: 0 },
  uGain: { value: 1.35 },
  uSunT: { value: new THREE.Vector3(1, 1, 1) },
  uSkyL: { value: new THREE.Vector3(0.2, 0.3, 0.5) },
};

// ---------- GLSL ----------
const ATMO = /* glsl */`
uniform vec3 uSun; uniform vec3 uCamPc; uniform float uHaze; uniform float uSunE;
const float Rg = 6371.0; const float Rt = 6451.0;
const vec3 bR = vec3(5.802e-3, 13.558e-3, 33.1e-3);
const float HR = 8.0; const float HM = 1.2;
vec2 rsph(vec3 o, vec3 d, float r){ float b = dot(o,d); float c = dot(o,o) - r*r; float h = b*b - c; if (h < 0.0) return vec2(1e9, -1e9); h = sqrt(h); return vec2(-b - h, -b + h); }
vec3 sunTrans(vec3 p){
  if (rsph(p, uSun, Rg).x > 0.0) return vec3(0.0);
  float L = max(rsph(p, uSun, Rt).y, 0.0); float ds = L / 4.0; float lr = 0.0, lm = 0.0;
  for (int j = 0; j < 4; j++){ float h = max(length(p + uSun * ds * (float(j) + 0.5)) - Rg, 0.0); lr += exp(-h / HR) * ds; lm += exp(-h / HM) * ds; }
  return exp(-(bR * lr + vec3(4.44e-3) * uHaze * lm));
}
void atmo(vec3 o, vec3 d, float maxT, int N, out vec3 inS, out vec3 T){
  inS = vec3(0.0); T = vec3(1.0);
  vec2 a = rsph(o, d, Rt); float t0 = max(a.x, 0.0); float t1 = min(a.y, maxT);
  vec2 g = rsph(o, d, Rg); if (g.x > 0.0) t1 = min(t1, g.x);
  if (t1 <= t0) return;
  vec3 bM = vec3(3.996e-3) * uHaze; vec3 eM = vec3(4.44e-3) * uHaze;
  float ds = (t1 - t0) / float(N); float odR = 0.0, odM = 0.0; vec3 sR = vec3(0.0), sM = vec3(0.0);
  for (int i = 0; i < 16; i++){
    if (i >= N) break;
    vec3 p = o + d * (t0 + ds * (float(i) + 0.5));
    float h = max(length(p) - Rg, 0.0);
    float hr = exp(-h / HR) * ds, hm = exp(-h / HM) * ds; odR += hr; odM += hm;
    vec3 att = sunTrans(p) * exp(-(bR * odR + eM * odM));
    sR += att * hr; sM += att * hm;
  }
  float mu = dot(d, uSun); float pR = 0.0596831 * (1.0 + mu * mu);
  float gg = 0.76; float g2 = gg * gg;
  float pM = 0.1193662 * (1.0 - g2) * (1.0 + mu * mu) / ((2.0 + g2) * pow(max(1.0 + g2 - 2.0 * gg * mu, 1e-4), 1.5));
  inS = uSunE * (sR * bR * pR + sM * bM * pM);
  T = exp(-(bR * odR + eM * odM));
}
vec3 finite(vec3 c){ return (any(isnan(c)) || any(isinf(c))) ? vec3(0.0) : min(c, vec3(1e4)); }
vec3 applyHaze(vec3 c, vec3 wp){
  vec3 v = wp - cameraPosition; float dist = max(length(v), 1e-3);
  vec3 inS, T; atmo(uCamPc, v / dist, dist / 1000.0, 6, inS, T);
  return finite(finite(c) * T + inS);
}
`;

const SURF = /* glsl */`
uniform sampler2D tS2, tLocal, tRegion, tEarth, tPlan, tMS2, tMLocal, tMRegion, tDepth;
uniform vec4 bS2, bLocal, bRegion, bPlanX, bPlanY; uniform float uPlan, uGain;
vec2 uvB(vec2 g, vec4 b){ return vec2((g.x - b.x) / (b.y - b.x), (g.y - b.w) / (b.z - b.w)); }
float inB(vec2 u){ return step(0.0, u.x) * step(u.x, 1.0) * step(0.0, u.y) * step(u.y, 1.0); }
float edgeW(vec2 u, float e){ vec2 d = min(u, 1.0 - u); return clamp(min(d.x, d.y) / e, 0.0, 1.0) * inB(u); }
vec3 surfC(vec2 g){
  vec3 c = texture(tEarth, vec2((g.x + 180.0) / 360.0, (g.y + 90.0) / 180.0)).rgb;
  vec2 u = uvB(g, bRegion); c = mix(c, texture(tRegion, clamp(u, 0.0, 1.0)).rgb, edgeW(u, 0.05));
  u = uvB(g, bLocal); c = mix(c, texture(tLocal, clamp(u, 0.0, 1.0)).rgb, edgeW(u, 0.04));
  u = uvB(g, bS2); c = mix(c, texture(tS2, clamp(u, 0.0, 1.0)).rgb, edgeW(u, 0.03));
  if (uPlan > 0.5){
    float dl = g.y - bPlanY.x;
    vec2 pu = vec2((g.x - bPlanX.x) / (bPlanX.y - bPlanX.x), bPlanY.y + bPlanY.z * dl + bPlanY.w * dl * dl);
    c = mix(c, texture(tPlan, clamp(pu, 0.0, 1.0)).rgb, inB(pu));
  }
  return c * uGain;
}
// r: water, g: distance into water / 255 m, b: exposure to Atlantic swell; a < 0 outside the region
vec4 maskAt(vec2 g){
  vec2 u = uvB(g, bS2); vec2 v = uvB(g, bLocal); vec2 w = uvB(g, bRegion);
  vec4 m2 = texture(tMS2, clamp(u, 0.0, 1.0)), ml = texture(tMLocal, clamp(v, 0.0, 1.0)), mr = texture(tMRegion, clamp(w, 0.0, 1.0));
  if (inB(u) > 0.0) return m2; if (inB(v) > 0.0) return ml; if (inB(w) > 0.0) return mr;
  return vec4(0.0, 1.0, 1.0, -1.0);
}
`;

// ---------- Loading helpers ----------
const texLoader = new THREE.TextureLoader();
function tex(name, srgb = true) {
  return new Promise((res, rej) => texLoader.load(DATA + name, (t) => {
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    res(t);
  }, undefined, rej));
}
const b64 = (s) => { const bin = atob(s); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a.buffer; };

function gridSampler(box, w, h, arr, unit) {
  return (lon, lat) => {
    let x = (lon - box.west) / (box.east - box.west) * w - 0.5, y = (lat - box.north) / (box.south - box.north) * h - 0.5;
    x = Math.min(Math.max(x, 0), w - 1.001); y = Math.min(Math.max(y, 0), h - 1.001);
    const i = x | 0, j = y | 0, fx = x - i, fy = y - j, k = j * w + i;
    return unit * ((arr[k] * (1 - fx) + arr[k + 1] * fx) * (1 - fy) + (arr[k + w] * (1 - fx) + arr[k + w + 1] * fx) * fy);
  };
}
const inside = (b, lon, lat) => lon >= b.west && lon <= b.east && lat <= b.north && lat >= b.south;

// ---------- Scene state ----------
let T, G; // terrain.json, geo.json
let heightAt; // (lon, lat) -> metres, land surface (water handled by masks)
let cityH;
const checks = {};

async function load() {
  const [terrain, geoData] = await Promise.all([
    fetch(DATA + 'terrain.json').then((r) => r.json()),
    fetch(DATA + 'geo.json').then((r) => r.json()),
  ]);
  T = terrain; G = geoData;
  status.textContent = 'Снимки и маски воды…';
  const [tEarth, tRegion, tLocal, tS2, tPlan, tMS2, tMLocal] = await Promise.all([
    tex('earth.jpg'), tex('region.jpg'), tex('local.jpg'), tex('s2.jpg'), tex('plan.jpg'), tex('water-s2.png', false), tex('water-local.png', false),
  ]);
  tEarth.wrapS = THREE.RepeatWrapping;
  return { tEarth, tRegion, tLocal, tS2, tPlan, tMS2, tMLocal };
}

function buildHeights() {
  const L = T.local, Rg = T.region, Cd = T.city;
  const lArr = new Int16Array(b64(L.data)), rArr = new Int16Array(b64(Rg.data)), cArr = new Int16Array(b64(Cd.data));
  const localH = gridSampler(L, L.w, L.h, lArr, L.unit);
  const regionH = gridSampler(Rg, Rg.w, Rg.h, rArr, Rg.unit);
  const [x0, y0, x1, y1] = Cd.z14;
  cityH = (lon, lat) => {
    const tx = (lon + 180) / 360 * 16384, ty = mercY(lat) * 16384;
    let x = (tx - x0) / (x1 - x0) * Cd.w - 0.5, y = (ty - y0) / (y1 - y0) * Cd.h - 0.5;
    if (x < 0 || y < 0 || x > Cd.w - 1.001 || y > Cd.h - 1.001) return null;
    const i = x | 0, j = y | 0, fx = x - i, fy = y - j, k = j * Cd.w + i;
    const v = 0.25 * ((cArr[k] * (1 - fx) + cArr[k + 1] * fx) * (1 - fy) + (cArr[k + Cd.w] * (1 - fx) + cArr[k + Cd.w + 1] * fx) * fy);
    const edge = Math.min(x, y, Cd.w - 1 - x, Cd.h - 1 - y);
    return { v, w: Math.min(edge / 24, 1) };
  };
  const box = { west: L.west, east: L.east, north: L.north, south: L.south };
  heightAt = (lon, lat) => {
    let h;
    if (inside(box, lon, lat)) {
      h = localH(lon, lat);
      const c = cityH(lon, lat);
      if (c) h = h * (1 - c.w) + c.v * c.w;
    } else if (inside(Rg, lon, lat)) h = regionH(lon, lat);
    else h = 0;
    return Math.max(h, 0.3);
  };
  // measured facts for the checks
  let islandMax = 0, bayDepth = [];
  for (let j = 0; j < L.h; j++) for (let i = 0; i < L.w; i++) {
    const lon = L.west + (i + 0.5) / L.w * (L.east - L.west), lat = L.north + (j + 0.5) / L.h * (L.south - L.north);
    const v = lArr[j * L.w + i] * L.unit;
    if (lon > -48.56 && lon < -48.35 && lat < -27.38 && lat > -27.84 && v > islandMax) islandMax = v;
    if (lon > -48.60 && lon < -48.57 && lat < -27.53 && lat > -27.57) bayDepth.push(v);
  }
  bayDepth.sort((a, b) => a - b);
  checks.islandMax = islandMax;
  checks.bayMedian = bayDepth[bayDepth.length >> 1];
  // depth texture (0.25 m steps) for the water colour, and region water mask
  const dep = new Uint8Array(L.w * L.h * 4);
  for (let k = 0; k < L.w * L.h; k++) { dep[4 * k] = Math.min(255, Math.max(0, -lArr[k] * L.unit * 4)); dep[4 * k + 3] = 255; }
  const tDepth = new THREE.DataTexture(dep, L.w, L.h); tDepth.flipY = true; tDepth.magFilter = tDepth.minFilter = THREE.LinearFilter; tDepth.needsUpdate = true;
  const rm = new Uint8Array(Rg.w * Rg.h * 4);
  for (let k = 0; k < Rg.w * Rg.h; k++) { const wtr = rArr[k] * Rg.unit <= 0; rm[4 * k] = wtr ? 255 : 0; rm[4 * k + 1] = 255; rm[4 * k + 2] = 255; rm[4 * k + 3] = 255; }
  const tMRegion = new THREE.DataTexture(rm, Rg.w, Rg.h); tMRegion.flipY = true; tMRegion.magFilter = tMRegion.minFilter = THREE.LinearFilter; tMRegion.needsUpdate = true;
  // DataTexture ignores flipY on upload in WebGL2 for some paths: flip rows ourselves to be safe.
  flipRows(dep, L.w, L.h); flipRows(rm, Rg.w, Rg.h); tDepth.flipY = false; tMRegion.flipY = false;
  return { tDepth, tMRegion };
}
function flipRows(a, w, h) {
  const row = w * 4, tmp = new Uint8Array(row);
  for (let j = 0; j < h >> 1; j++) {
    const o1 = j * row, o2 = (h - 1 - j) * row;
    tmp.set(a.subarray(o1, o1 + row)); a.copyWithin(o1, o2, o2 + row); a.set(tmp, o2);
  }
}

// ---------- Terrain patches ----------
function patch(box, nx, ny, skirt) {
  const nv = (nx + 1) * (ny + 1), extra = skirt ? 4 * (nx + ny + 2) : 0;
  const pos = new Float32Array((nv + extra) * 3), gg = new Float32Array((nv + extra) * 2);
  const v = new THREE.Vector3();
  let k = 0;
  const put = (lon, lat, h) => { enu(lon, lat, h, v); pos[3 * k] = v.x; pos[3 * k + 1] = v.y; pos[3 * k + 2] = v.z; gg[2 * k] = lon; gg[2 * k + 1] = lat; return k++; };
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const lon = box.west + i / nx * (box.east - box.west), lat = box.north + j / ny * (box.south - box.north);
    put(lon, lat, heightAt(lon, lat));
  }
  const idx = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  if (skirt) { // walls hanging down along the border hide cracks against the coarser layer
    const ring = [];
    for (let i = 0; i <= nx; i++) ring.push(i);
    for (let j = 1; j <= ny; j++) ring.push(j * (nx + 1) + nx);
    for (let i = nx - 1; i >= 0; i--) ring.push(ny * (nx + 1) + i);
    for (let j = ny - 1; j >= 0; j--) ring.push(j * (nx + 1));
    const low = ring.map((a) => put(gg[2 * a], gg[2 * a + 1], heightAt(gg[2 * a], gg[2 * a + 1]) - skirt));
    for (let q = 0; q < ring.length - 1; q++) idx.push(ring[q], low[q], ring[q + 1], ring[q + 1], low[q], low[q + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, 3 * k), 3));
  g.setAttribute('geo', new THREE.BufferAttribute(gg.subarray(0, 2 * k), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function terrainMaterial(texU, hole) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.93, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, texU, { uHole: { value: hole } });
    sh.vertexShader = 'attribute vec2 geo; varying vec2 vGeo; varying vec3 vWP;\n' + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGeo = geo;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = 'varying vec2 vGeo; varying vec3 vWP; uniform vec4 uHole;\n' + ATMO + SURF + sh.fragmentShader
      .replace('#include <map_fragment>', `
        { vec2 hu = uvB(vGeo, uHole); if (inB(hu) > 0.0 && min(min(hu.x, 1.0 - hu.x), min(hu.y, 1.0 - hu.y)) > 0.0005) discard; }
        vec4 mk = maskAt(vGeo); if (mk.a >= 0.0 && mk.r > 0.5) discard;
        diffuseColor.rgb = surfC(vGeo);`)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vWP);');
  };
  m.customProgramCacheKey = () => 'floripa-terrain';
  return m;
}

function hazeOnly(m, key, extraFrag = '', mapPatch = null) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'varying vec3 vWP;\n' + (mapPatch ? 'attribute vec3 wuv; varying vec3 vW;\n' : '') + sh.vertexShader
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 wp4 = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        wp4 = instanceMatrix * wp4;
        #endif
        vWP = (modelMatrix * wp4).xyz;` + (mapPatch ? '\nvW = wuv;' : ''));
    let f = 'varying vec3 vWP;\n' + (mapPatch ? 'varying vec3 vW;\n' : '') + ATMO + extraFrag + sh.fragmentShader
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vWP);');
    if (mapPatch) f = mapPatch(f);
    sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => key;
  return m;
}

// ---------- Globe and sky ----------
function globe(texU, hole) {
  const nx = 256, ny = 128, pos = [], gg = [], idx = [], v = new THREE.Vector3();
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const lon = -180 + i / nx * 360, lat = 90 - j / ny * 180;
    enu(lon, lat, 0, v); pos.push(v.x, v.y, v.z); gg.push(lon, lat);
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('geo', new THREE.Float32BufferAttribute(gg, 2));
  g.setIndex(idx);
  const m = new THREE.ShaderMaterial({
    uniforms: Object.assign({}, U, texU, { uHole: { value: hole } }),
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec2 geo; varying vec2 vGeo; varying vec3 vWP;
      void main(){ vGeo = geo; vec4 w = modelMatrix * vec4(position, 1.0); vWP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec2 vGeo; varying vec3 vWP; uniform vec4 uHole;
      ${ATMO}${SURF}
      void main(){
        #include <logdepthbuf_fragment>
        vec2 hu = uvB(vGeo, uHole); if (inB(hu) > 0.0 && min(min(hu.x, 1.0 - hu.x), min(hu.y, 1.0 - hu.y)) > 0.0005) discard;
        vec3 pc = (vWP + vec3(0.0, 6371000.0, 0.0)) / 1000.0; vec3 N = normalize(pc);
        vec3 alb = surfC(vGeo);
        float ndl = dot(N, uSun);
        vec3 Ts = sunTrans(pc * (Rg + 0.05) / length(pc));
        vec3 col = alb * uSunE * Ts * max(ndl, 0.0) / 3.14159;
        // ocean glint from orbit (dark blue texels)
        float sea = (1.0 - smoothstep(0.0, 0.02, alb.r - alb.b * 0.6)) * step(alb.g + alb.r, 0.25);
        vec3 V = normalize(cameraPosition - vWP); vec3 H = normalize(V + uSun);
        col += sea * Ts * uSunE * 0.015 * pow(clamp(dot(N, H), 0.0, 1.0), 900.0) * step(0.0, ndl);
        col += alb * 0.004; // faint earthshine on the night side
        gl_FragColor = vec4(applyHaze(col, vWP), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
  return mesh;
}

function sky() {
  const m = new THREE.ShaderMaterial({
    uniforms: Object.assign({}, U, { uInvProj: { value: new THREE.Matrix4() }, uCamRot: { value: new THREE.Matrix3() } }),
    depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vN; void main(){ vN = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: `${ATMO}
      uniform mat4 uInvProj; uniform mat3 uCamRot; varying vec2 vN;
      float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      void main(){
        vec4 v = uInvProj * vec4(vN, -1.0, 1.0); /* near plane: the far plane (1e9 m) loses w in float32 */ vec3 d = normalize(uCamRot * normalize(v.xyz / v.w));
        vec3 inS, Tt; atmo(uCamPc, d, 1e9, 16, inS, Tt);
        vec3 col = inS;
        bool ground = rsph(uCamPc, d, Rg).x > 0.0;
        if (!ground){
          float s = dot(d, uSun);
          col += Tt * uSunE * 60.0 * smoothstep(0.99996, 0.99999, s);
          vec3 q = floor(d * 900.0); float h = hash(q);
          float star = step(0.9985, h) * (0.3 + 3.0 * fract(h * 97.0));
          col += Tt * star * 0.02 * clamp(1.0 - dot(inS, vec3(0.3, 0.5, 0.2)) * 4.0, 0.0, 1.0);
        }
        gl_FragColor = vec4(finite(col), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
  q.frustumCulled = false; q.renderOrder = -10;
  return q;
}

// ---------- Water ----------
function water(texU, box) {
  const g = patch(box, 192, 144, 0);
  // flat sea level: rebuild positions at h = 0
  const p = g.attributes.position, gg = g.attributes.geo, v = new THREE.Vector3();
  for (let k = 0; k < p.count; k++) { enu(gg.getX(k), gg.getY(k), 0, v); p.setXYZ(k, v.x, v.y, v.z); }
  g.computeBoundingSphere();
  const m = new THREE.ShaderMaterial({
    uniforms: Object.assign({}, U, texU),
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec2 geo; varying vec2 vGeo; varying vec3 vWP;
      void main(){ vGeo = geo; vec4 w = modelMatrix * vec4(position, 1.0); vWP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec2 vGeo; varying vec3 vWP; uniform float uTime; uniform float uWaves; uniform vec3 uSunT; uniform vec3 uSkyL;
      ${ATMO}${SURF}
      float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y); }
      void main(){
        #include <logdepthbuf_fragment>
        vec4 mk = maskAt(vGeo);
        if (mk.a < 0.0 || mk.r < 0.5) discard;
        float dIn = mk.g * 255.0; float expo = mk.b;
        vec3 P = vWP; vec3 toC = cameraPosition - P; float dist = length(toC); vec3 V = toC / dist;
        vec3 up = normalize(P + vec3(0.0, 6371000.0, 0.0));
        vec2 xz = P.xz;
        // Gerstner-like slope sum: Atlantic swell from the south-east plus wind chop; each wave fades by its own fwidth (no aliasing)
        vec2 grad = vec2(0.0);
        float swell = mix(0.25, 1.0, expo) * uWaves;
        vec2 dirs[7] = vec2[7](normalize(vec2(-0.62, -0.78)), normalize(vec2(-0.45, -0.89)), normalize(vec2(-0.8, -0.6)), normalize(vec2(0.9, -0.42)), normalize(vec2(-0.2, 0.98)), normalize(vec2(0.55, 0.83)), normalize(vec2(-0.97, 0.24)));
        float wl[7] = float[7](95.0, 61.0, 37.0, 14.0, 7.3, 3.1, 1.6);
        float am[7] = float[7](0.55, 0.32, 0.18, 0.07, 0.035, 0.012, 0.006);
        for (int k = 0; k < 7; k++){
          float kk = 6.2831853 / wl[k]; float w = sqrt(9.81 * kk);
          float ph = dot(dirs[k], xz) * kk - w * uTime;
          float aa = clamp(1.0 - fwidth(ph) / 2.5, 0.0, 1.0);
          float A = am[k] * (k < 3 ? swell : uWaves);
          grad += dirs[k] * kk * A * cos(ph) * aa;
        }
        float nf = clamp(1.0 - dist / 2500.0, 0.0, 1.0);
        vec2 np = xz * 0.6 + vec2(uTime * 0.7, uTime * 0.4);
        grad += (vec2(vnoise(np + 1.7), vnoise(np.yx - 3.1)) - 0.5) * 0.35 * nf * uWaves;
        vec3 N = normalize(up - vec3(grad.x, 0.0, grad.y));
        float NdV = max(dot(N, V), 0.02);
        float F = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
        vec3 Rr = reflect(-V, N); if (dot(Rr, up) < 0.02) Rr = normalize(Rr + up * (0.02 - dot(Rr, up)));
        vec3 pc = (P + vec3(0.0, 6371000.0, 0.0)) / 1000.0;
        vec3 sIn, sT; atmo(pc, Rr, 1e9, 6, sIn, sT);
        vec3 Ts = sunTrans(pc);
        float sunUp = max(dot(up, uSun), 0.0);
        // water body: colour of the water column from Sentinel-2, darker with depth
        vec2 lu = uvB(vGeo, bLocal);
        float depth = inB(lu) > 0.0 ? texture(tDepth, clamp(lu, 0.0, 1.0)).r * 63.75 : 40.0;
        depth = max(depth, 0.4) * smoothstep(0.0, 35.0, dIn) + 0.3;
        vec3 sat = surfC(vGeo);
        vec3 body = mix(sat * 1.05, sat * vec3(0.55, 0.7, 0.85), smoothstep(2.0, 25.0, depth));
        vec3 Ein = uSunE * Ts * sunUp / 3.14159 + uSkyL * 0.9;
        vec3 col = body * Ein * (1.0 - F) + sIn * F;
        // sun glint: sharp core plus a broad sparkle
        float sh = max(dot(Rr, uSun), 0.0);
        sh = min(sh, 1.0); col += Ts * uSunE * (pow(sh, 1400.0) * 9.0 + pow(sh, 90.0) * 0.06) * F * 4.0;
        // foam: rolling surf near shore on swell-exposed beaches, whitecaps offshore
        float fn = vnoise(xz * 0.09 + vec2(0.0, uTime * 0.3)) * 0.6 + vnoise(xz * 0.35 - uTime * 0.2) * 0.4;
        float band = 0.5 + 0.5 * sin(dIn * 0.22 + uTime * 1.5 + fn * 4.0);
        float surf = expo * (1.0 - smoothstep(6.0, 70.0, dIn)) * smoothstep(0.55, 0.92, band * (0.6 + 0.6 * fn));
        surf += expo * (1.0 - smoothstep(0.0, 9.0, dIn)) * (0.55 + 0.45 * fn);
        surf += mix(0.12, 0.35, expo) * (1.0 - smoothstep(0.0, 3.0, dIn)) * fn;
        float caps = smoothstep(0.86, 0.97, fn) * 0.35 * expo * smoothstep(80.0, 255.0, dIn);
        float foam = clamp((surf + caps) * uWaves, 0.0, 1.0) * clamp(1.0 - dist / 30000.0, 0.0, 1.0);
        vec3 foamC = vec3(0.82, 0.86, 0.88) * (uSunE * Ts * (0.25 + 0.75 * sunUp) / 3.14159 + uSkyL);
        col = mix(col, foamC, foam);
        // far away (orbit) blend to a plain satellite look so the region edge stays invisible
        vec2 ru = uvB(vGeo, bRegion);
        vec3 flat_ = sat * uSunE * Ts * sunUp / 3.14159 + sIn * 0.04;
        col = mix(flat_, col, edgeW(ru, 0.12));
        gl_FragColor = vec4(applyHaze(col, vWP), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  m.extensions = { derivatives: true };
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false;
  return mesh;
}

// ---------- Buildings (.bin, .rim) ----------
function buildings() {
  const d = new DataView(G.bin === undefined ? new ArrayBuffer(8) : b64(G.bin));
  const [zx, zy] = G.z14;
  const w16 = (o) => d.getUint16(o, true);
  const pt = (o, h, out) => enu(tileLon(zx + w16(o) / 4096), tileLat(zy + w16(o + 2) / 4096), h, out);
  const pos = [], col = [], wuv = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let o = 8, count = 0; const heights = [];
  const palette = [[0.80, 0.78, 0.72], [0.86, 0.84, 0.80], [0.70, 0.71, 0.72], [0.78, 0.70, 0.60], [0.62, 0.66, 0.70], [0.88, 0.86, 0.82], [0.74, 0.62, 0.52]];
  while (o < d.byteLength) {
    const lo = w16(o), hi = w16(o + 2), edges = w16(o + 4), faces = w16(o + 6); o += 8;
    const walls = o, roof = o + edges * 8; o = roof + faces * 12;
    if (!edges && !faces) continue;
    const p0 = walls < roof ? walls : roof;
    const lon0 = tileLon(zx + w16(p0) / 4096), lat0 = tileLat(zy + w16(p0 + 2) / 4096);
    const c0 = cityH(lon0, lat0); const base = Math.max(c0 ? c0.v : heightAt(lon0, lat0), 0.3);
    const top = base + Math.max(hi, 3), bot = base + lo - (lo ? 0 : 2);
    count++; heights.push(hi);
    const seed = (w16(p0) * 7 + w16(p0 + 2) * 13) % 997;
    let pc = palette[seed % palette.length];
    const lowHouse = hi <= 9;
    const roofC = lowHouse && seed % 3 ? [0.55, 0.30, 0.22] : [0.58, 0.58, 0.56];
    const tint = 0.9 + (seed % 17) / 80;
    pc = pc.map((x) => x * tint);
    let run = 0;
    for (let e = 0; e < edges; e++) {
      const q = walls + e * 8;
      pt(q, bot, a); pt(q + 4, bot, b);
      const len = a.distanceTo(b);
      const at = a.clone().setY(a.y + (top - bot)), bt = b.clone().setY(b.y + (top - bot));
      for (const [P, u, v] of [[a, run, 0], [b, run + len, 0], [bt, run + len, top - bot], [a, run, 0], [bt, run + len, top - bot], [at, run, top - bot]]) {
        pos.push(P.x, P.y, P.z); col.push(...pc); wuv.push(u, v + (bot - base), lowHouse ? 0.5 : 1);
      }
      run += len;
    }
    for (let f = 0; f < faces; f++) {
      const q = roof + f * 12;
      for (const P of [pt(q, top, a), pt(q + 4, top, b), pt(q + 8, top, c)]) { pos.push(P.x, P.y, P.z); col.push(...roofC); wuv.push(0, 0, 0); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('wuv', new THREE.Float32BufferAttribute(wuv, 3));
  g.computeVertexNormals();
  const m = hazeOnly(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.0, side: THREE.DoubleSide }), 'floripa-bld', '',
    (f) => f.replace('#include <map_fragment>', `#include <map_fragment>
      float win = 0.0;
      if (vW.z > 0.1){
        float fl = vW.z > 0.7 ? 3.1 : 2.9; float bay = vW.z > 0.7 ? 3.6 : 4.2;
        float fx = fract(vW.x / bay), fy = fract(vW.y / fl);
        win = step(0.16, fx) * step(fx, 0.84) * step(0.32, fy) * step(fy, 0.86) * step(2.6, vW.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.08, 0.10), win * 0.85);
      }`).replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.12, win);'));
  const mesh = new THREE.Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true;
  heights.sort((x, y) => x - y);
  checks.buildings = count; checks.medianH = heights[heights.length >> 1]; checks.maxH = heights[heights.length - 1];
  return mesh;
}

function rim() {
  const d = new DataView(b64(G.rim)); const n = d.byteLength / 10;
  const [zx, zy] = G.z14;
  const geo_ = new THREE.BoxGeometry(1, 1, 1); geo_.translate(0, 0.5, 0);
  const m = hazeOnly(new THREE.MeshStandardMaterial({ roughness: 0.85 }), 'floripa-rim');
  const mesh = new THREE.InstancedMesh(geo_, m, n);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), color = new THREE.Color();
  const unit = 2 * Math.PI * R * cl0 / (16384 * 4096);
  for (let i = 0; i < n; i++) {
    const x0 = d.getInt16(10 * i, true), y0 = d.getInt16(10 * i + 2, true), x1 = d.getInt16(10 * i + 4, true), y1 = d.getInt16(10 * i + 6, true), h = d.getInt16(10 * i + 8, true);
    const lon = tileLon(zx + (x0 + x1) / 8192), lat = tileLat(zy + (y0 + y1) / 8192);
    const base = heightAt(lon, lat);
    enu(lon, lat, base - 2, p);
    s.set(Math.max((x1 - x0) * unit, 2), Math.max(h, 3) + 2, Math.max((y1 - y0) * unit, 2));
    M.compose(p, q, s); mesh.setMatrixAt(i, M);
    const t = 0.72 + ((i * 37) % 23) / 100; color.setRGB(t, t * 0.98, t * 0.94); mesh.setColorAt(i, color);
  }
  mesh.castShadow = mesh.receiveShadow = true;
  checks.rim = n;
  return mesh;
}

// ---------- Bridges (.roads + reconstruction) ----------
function parseRoads() {
  const d = new DataView(b64(G.roads)); const [zx, zy] = G.z14; const out = [];
  let o = 0;
  while (o < d.byteLength) {
    const n = d.getUint16(o, true), w = d.getUint8(o + 2), br = d.getUint8(o + 3); o += 4;
    const pts = [];
    for (let k = 0; k < n; k++) { pts.push([tileLon(zx + d.getInt16(o, true) / 4096), tileLat(zy + d.getInt16(o + 2, true) / 4096)]); o += 4; }
    out.push({ w, bridge: !!br, pts });
  }
  return out;
}

function beam(list, a, b, w, h = w) {
  const len = a.distanceTo(b); if (len < 0.01) return;
  const g = new THREE.BoxGeometry(w, h, len);
  const m = new THREE.Matrix4().lookAt(a, b, Math.abs(b.y - a.y) > 0.99 * len ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0));
  m.setPosition(a.clone().add(b).multiplyScalar(0.5));
  g.applyMatrix4(m); list.push(g);
}

let HL; // Hercílio Luz frame
function bridges(roads) {
  const steel = [], deck = [], concrete = [];
  // Hercílio Luz: the OSM line with the bridge flag, ~816 m, between continent and island
  let hl = null, best = 1e9;
  for (const r of roads) if (r.bridge) {
    const a = r.pts[0], b = r.pts[r.pts.length - 1];
    const len = enu(...a, 0).distanceTo(enu(...b, 0));
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const dd = Math.hypot(mid[0] + 48.5659, mid[1] + 27.5939) + Math.abs(len - 819) / 1e4;
    if (len > 700 && len < 900 && dd < best) { best = dd; hl = r; }
  }
  // other bridges: deck along the OSM line, piers every ~45 m (reconstruction)
  for (const r of roads) if (r.bridge && r !== hl) {
    const P = r.pts.map((p) => enu(p[0], p[1], 0));
    let L = 0; for (let k = 1; k < P.length; k++) L += P[k].distanceTo(P[k - 1]);
    if (L < 40) continue;
    const H = L > 500 ? 19 : L > 150 ? 8 : 4.5;
    let s = 0; const w = Math.max(r.w, 6);
    const ends = r.pts.map((p) => heightAt(p[0], p[1]));
    const hAt = (t) => { const e = Math.min(t, L - t); const base = ends[0] + (ends[ends.length - 1] - ends[0]) * t / L; return Math.max(base + 1, base + 1 + (H - 1) * Math.min(1, e / (L * 0.28))); };
    for (let k = 1; k < P.length; k++) {
      const seg = P[k].distanceTo(P[k - 1]);
      const steps = Math.max(1, Math.ceil(seg / 20));
      for (let q = 0; q < steps; q++) {
        const t0 = s + seg * q / steps, t1 = s + seg * (q + 1) / steps;
        const A = P[k - 1].clone().lerp(P[k], q / steps), B = P[k - 1].clone().lerp(P[k], (q + 1) / steps);
        A.y += hAt(t0); B.y += hAt(t1);
        beam(deck, A, B, w, 1.6);
      }
      s += seg;
    }
    if (L > 120) for (let t = 30; t < L - 20; t += 46) {
      let acc = 0, k = 1; while (k < P.length - 1 && acc + P[k].distanceTo(P[k - 1]) < t) { acc += P[k].distanceTo(P[k - 1]); k++; }
      const A = P[k - 1].clone().lerp(P[k], (t - acc) / Math.max(P[k].distanceTo(P[k - 1]), 1e-3));
      const top = A.clone(); top.y += hAt(t) - 0.8; const bot = A.clone(); bot.y -= 12;
      beam(concrete, bot, top, 3.2, 2.2);
    }
  }
  if (hl) {
    const W = enu(...hl.pts[0], 0), E = enu(...hl.pts[hl.pts.length - 1], 0);
    const ax = E.clone().sub(W); ax.y = 0; const L = ax.length(); ax.normalize();
    const up = new THREE.Vector3(0, 1, 0), lat = new THREE.Vector3().crossVectors(ax, up).normalize();
    const k = L / 819.5, s1 = 259 * k, s2 = 598.5 * k, mid = (s1 + s2) / 2, half = (s2 - s1) / 2;
    const hW = heightAt(...hl.pts[0]), hE = heightAt(...hl.pts[hl.pts.length - 1]);
    const deckZ = (s) => {
      if (s < s1) return hW + 2 + (31 - hW - 2) * THREE.MathUtils.smootherstep(s, 0, s1 * 0.85);
      if (s > s2) return hE + 2 + (31 - hE - 2) * THREE.MathUtils.smootherstep(L - s, 0, (L - s2) * 0.85);
      return 31 + 1.4 * Math.sin(Math.PI * (s - s1) / (s2 - s1));
    };
    const P = (s, y, z) => W.clone().addScaledVector(ax, s).addScaledVector(lat, y).addScaledVector(up, z);
    const TOP = 75, hw = 6.8, anch = 100 * k;
    const chain = (s) => {
      if (s >= s1 && s <= s2) { const x = (s - mid) / half; return deckZ(mid) + 6.5 + (TOP - deckZ(mid) - 6.5) * x * x; }
      if (s < s1) return deckZ(s1 - anch) + 5 + (TOP - deckZ(s1 - anch) - 5) * (s - (s1 - anch)) / anch;
      return deckZ(s2 + anch) + 5 + (TOP - deckZ(s2 + anch) - 5) * ((s2 + anch) - s) / anch;
    };
    HL = { W, E, ax, lat, up, L, s1, s2, mid, deckZ, P, TOP, center: P(mid, 0, 31) };
    // deck slab and side trusses along the whole length
    const step = 8.5 * k;
    for (let s = 0; s < L - 0.1; s += step) {
      const s_ = Math.min(s + step, L);
      beam(deck, P(s, 0, deckZ(s)), P(s_, 0, deckZ(s_)), 2 * hw - 1, 0.7);
      for (const y of [-hw, hw]) {
        const td = 5.2;
        beam(steel, P(s, y, deckZ(s)), P(s_, y, deckZ(s_)), 0.7);
        const inMain = s >= s1 && s_ <= s2;
        const topS = (x) => inMain ? Math.min(chain(x), deckZ(x) + 24) : deckZ(x) + td;
        if (!inMain || chain(s) - deckZ(s) < 24) beam(steel, P(s, y, topS(s)), P(s_, y, topS(s_)), 0.6);
        beam(steel, P(s, y, deckZ(s)), P(s, y, topS(s)), 0.45);
        if (!inMain || chain(s) - deckZ(s) < 24) beam(steel, P(s, y, deckZ(s)), P(s_, y, topS(s_)), 0.35);
      }
      // floor beams and top lateral bracing
      beam(steel, P(s, -hw, deckZ(s) - 0.3), P(s, hw, deckZ(s) - 0.3), 0.5);
    }
    // eyebar chains, hangers and backstays (the bridge's signature)
    for (const y of [-hw, hw]) {
      let prev = null;
      for (let s = s1 - anch; s <= s2 + anch + 0.01; s += step / 2) {
        const cur = P(s, y, chain(s));
        if (prev) beam(steel, prev, cur, 1.1, 0.9);
        prev = cur;
      }
      for (let s = s1 + step; s < s2 - 0.1; s += step) if (chain(s) - deckZ(s) > 6) beam(steel, P(s, y, deckZ(s) + 0.4), P(s, y, chain(s)), 0.32);
      for (let s = s1 - anch + step; s < s1; s += step) beam(steel, P(s, y, deckZ(s)), P(s, y, chain(s)), 0.32);
      for (let s = s2 + step; s < s2 + anch; s += step) beam(steel, P(s, y, deckZ(s)), P(s, y, chain(s)), 0.32);
    }
    // towers: two steel legs per tower, portal frames and X-bracing
    for (const st of [s1, s2]) {
      for (const y of [-hw - 0.6, hw + 0.6]) {
        beam(steel, P(st - 1.6, y, -4), P(st - 0.4, y, TOP), 1.6, 1.4);
        beam(steel, P(st + 1.6, y, -4), P(st + 0.4, y, TOP), 1.6, 1.4);
        for (let z = 4; z < TOP - 4; z += 9) beam(steel, P(st - 1.4, y, z), P(st + 1.4, y, z + 9), 0.35);
      }
      for (const z of [deckZ(st) - 1.5, 46, 60, TOP - 1]) beam(steel, P(st, -hw - 0.6, z), P(st, hw + 0.6, z), 1.4, 1.6);
      for (const [z0, z1] of [[deckZ(st) + 2, 46], [46, 60], [60, TOP - 1.5]]) {
        beam(steel, P(st, -hw - 0.6, z0), P(st, hw + 0.6, z1), 0.6); beam(steel, P(st, hw + 0.6, z0), P(st, -hw - 0.6, z1), 0.6);
      }
      beam(concrete, P(st, 0, -12), P(st, 0, -2), 2 * hw + 6, 9);
    }
    // approach piers and anchorages
    for (let s = 40 * k; s < L - 20 * k; s += 44 * k) if (s < s1 - 10 || s > s2 + 10) {
      const g = heightAt(...geoOf(P(s, 0, 0)));
      const base = Math.min(g, 0.5) - 6;
      if (deckZ(s) - base > 5) for (const y of [-hw + 1, hw - 1]) beam(steel, P(s, y, base), P(s, y, deckZ(s) - 0.4), 1.2, 1.2);
    }
    for (const s of [s1 - anch, s2 + anch]) beam(concrete, P(s, 0, deckZ(s) - 14), P(s, 0, deckZ(s) + 0.5), 2 * hw + 4, 8);
    checks.hlLength = L;
  }
  const out = new THREE.Group();
  const mats = [
    [steel, hazeOnly(new THREE.MeshStandardMaterial({ color: 0xc9cfd4, roughness: 0.42, metalness: 0.55 }), 'floripa-steel')],
    [deck, hazeOnly(new THREE.MeshStandardMaterial({ color: 0x8e9196, roughness: 0.8 }), 'floripa-deck')],
    [concrete, hazeOnly(new THREE.MeshStandardMaterial({ color: 0xb9b4aa, roughness: 0.9 }), 'floripa-conc')],
  ];
  for (const [list, m] of mats) if (list.length) {
    const mesh = new THREE.Mesh(mergeGeometries(list), m); mesh.castShadow = mesh.receiveShadow = true; out.add(mesh);
  }
  return out;
}
const geoOf = (p) => { const g = geo(p); return [g.lon, g.lat]; };

// ---------- Sun and light (CPU mirror of the shader, for light colours) ----------
function sunDirFor(hour) {
  const dec = -23.4 * D2R, la = C.lat * D2R;
  const solar = hour + (C.lon + 45) / 15 + 0.06; // UTC-3 clock -> local solar time (18 Dec, EoT ≈ +3.5 min)
  const H = (solar - 12) * 15 * D2R;
  const e = -Math.cos(dec) * Math.sin(H), n = Math.cos(la) * Math.sin(dec) - Math.sin(la) * Math.cos(dec) * Math.cos(H), u = Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H);
  return new THREE.Vector3(e, u, -n).normalize();
}
function cpuTrans(p, d, haze) { // p km planet-centred
  const Rg = 6371, Rt = 6451;
  const b = p.dot(d), c = p.lengthSq() - Rg * Rg; if (b < 0 && b * b - c > 0) return [0, 0, 0];
  const ct = p.lengthSq() - Rt * Rt, L = -b + Math.sqrt(Math.max(b * b - ct, 0));
  let lr = 0, lm = 0; const ds = L / 24;
  for (let j = 0; j < 24; j++) { const q = p.clone().addScaledVector(d, ds * (j + 0.5)); const h = Math.max(q.length() - Rg, 0); lr += Math.exp(-h / 8) * ds; lm += Math.exp(-h / 1.2) * ds; }
  return [5.802e-3, 13.558e-3, 33.1e-3].map((br) => Math.exp(-(br * lr + 4.44e-3 * haze * lm)));
}

// ---------- Camera: Google-Earth-like orbit about a ground target ----------
const view = { lon: C.lon, lat: C.lat, range: 2.4e7, heading: 0, tilt: 0 };
const maxTilt = (r) => THREE.MathUtils.clamp(1.47 - Math.max(0, Math.log10(r / 3000)) * 0.55, 0, 1.47);
const tmp = new THREE.Vector3();
function targetPoint(lon, lat) { return enu(lon, lat, groundH(lon, lat)); }
function groundH(lon, lat) { return heightAt ? heightAt(lon, lat) : 0; }
function applyView() {
  view.tilt = Math.min(view.tilt, maxTilt(view.range));
  const Tp = targetPoint(view.lon, view.lat);
  const f = frameAt(Tp);
  const fwd = f.north.clone().multiplyScalar(Math.cos(view.heading)).addScaledVector(f.east, Math.sin(view.heading));
  const d = f.up.clone().multiplyScalar(Math.cos(view.tilt)).addScaledVector(fwd, -Math.sin(view.tilt));
  const pos = Tp.clone().addScaledVector(d, view.range);
  const g = geo(pos), gh = groundH(g.lon, g.lat) + 25;
  if (g.h < gh) pos.addScaledVector(frameAt(pos).up, gh - g.h);
  camera.position.copy(pos);
  camera.up.copy(fwd.clone().multiplyScalar(Math.cos(view.tilt)).addScaledVector(f.up, Math.sin(view.tilt)));
  camera.lookAt(Tp);
}

// interaction
let drag = null, flight = null, freeFly = null;
const pointers = new Map();
function stopAuto() { flight = null; if (freeFly) endFreeFly(); tour = null; }
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  stopAuto();
  drag = { x: e.clientX, y: e.clientY, rot: e.button === 2 || e.shiftKey || e.ctrlKey };
  if (pointers.size === 2) drag.pinch = pinchState();
});
canvas.addEventListener('pointerup', (e) => { pointers.delete(e.pointerId); if (!pointers.size) drag = null; else if (drag) { drag.pinch = null; const p = [...pointers.values()][0]; drag.x = p.x; drag.y = p.y; } });
canvas.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); drag = null; });
function pinchState() { const [a, b] = [...pointers.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), range: view.range, heading: view.heading, my: (a.y + b.y) / 2, tilt: view.tilt }; }
canvas.addEventListener('pointermove', (e) => {
  if (!drag || !pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2 && drag.pinch) {
    const [a, b] = [...pointers.values()], p = drag.pinch;
    view.range = THREE.MathUtils.clamp(p.range * p.d / Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1), 80, 3e7);
    view.heading = p.heading - (Math.atan2(b.y - a.y, b.x - a.x) - p.ang);
    view.tilt = THREE.MathUtils.clamp(p.tilt + ((a.y + b.y) / 2 - p.my) * 0.004, 0, maxTilt(view.range));
    return;
  }
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
  if (drag.rot) {
    view.heading -= dx * 0.005;
    view.tilt = THREE.MathUtils.clamp(view.tilt + dy * 0.004, 0, maxTilt(view.range));
  } else {
    const h = canvas.clientHeight, mpp = view.range * 2 * Math.tan(camera.fov * D2R / 2) / h;
    const fwd = dy * mpp / Math.max(Math.cos(view.tilt), 0.35), right = -dx * mpp;
    const dn = fwd * Math.cos(view.heading) - right * Math.sin(view.heading);
    const de = fwd * Math.sin(view.heading) + right * Math.cos(view.heading);
    const r = R + groundH(view.lon, view.lat);
    view.lat = THREE.MathUtils.clamp(view.lat + dn / r * R2D, -85, 85);
    view.lon = ((view.lon + de / (r * Math.cos(view.lat * D2R)) * R2D + 540) % 360) - 180;
  }
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault(); stopAuto();
  const k = Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 120) * 0.0016);
  view.range = THREE.MathUtils.clamp(view.range * k, 80, 3e7);
}, { passive: false });
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  const z = { '+': 0.8, '=': 0.8, '-': 1.25 }[e.key];
  if (z) { stopAuto(); view.range = THREE.MathUtils.clamp(view.range * z, 80, 3e7); }
  if (e.key === 'Escape') stopAuto();
});

// smooth flights in (lon, lat, log range, heading, tilt) with a Google-Earth-like hop
function flyTo(dst, dur = null, done = null) {
  if (freeFly) endFreeFly();
  const src = { ...view };
  const dist = enu(src.lon, src.lat).distanceTo(enu(dst.lon, dst.lat));
  const lr0 = Math.log(src.range), lr1 = Math.log(dst.range);
  const hop = Math.max(0, Math.log(Math.max(dist * 1.4, 1)) - Math.max(lr0, lr1));
  let dh = dst.heading - src.heading; dh = ((dh + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  const D = dur ?? THREE.MathUtils.clamp(2.2 + Math.abs(lr1 - lr0) * 0.32 + hop * 0.6, 2.5, 11);
  flight = { t: 0, D, src, dst, dh, lr0, lr1, hop, done };
}
function stepFlight(dt) {
  const f = flight; f.t += dt; const u = Math.min(f.t / f.D, 1);
  const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  const ep = THREE.MathUtils.smootherstep(u, 0.08, 0.92); // position settles a bit later than zoom starts
  view.lon = f.src.lon + (f.dst.lon - f.src.lon) * ep;
  view.lat = f.src.lat + (f.dst.lat - f.src.lat) * ep;
  view.range = Math.exp(f.lr0 + (f.lr1 - f.lr0) * e + f.hop * Math.sin(Math.PI * u));
  view.heading = f.src.heading + f.dh * e;
  view.tilt = f.src.tilt + (f.dst.tilt - f.src.tilt) * e;
  if (u >= 1) { const d = f.done; flight = null; d && d(); }
}

// bridge fly-through: a spline in the bridge frame (reconstruction-aware: passes under the deck in the main span)
let tour = null;
function startBridgeFly() {
  if (!HL) return;
  stopAuto();
  const { P, s1, s2, mid, L } = HL;
  const pts = [
    P(-250, -520, 160), P(s1 - 60, -260, 70), P(s1 + 30, -95, 38), P(mid, -45, 14), P(s2 - 40, 30, 12),
    P(s2 + 70, 120, 40), P(s2 + 40, 160, 95), P(mid, 90, 105), P(s1 - 20, 40, 82), P(s1 - 140, 0, 70),
    P(mid - 60, 0, 52), P(s2 + 120, 0, 60), P(L + 280, 160, 140), P(L + 120, 520, 220),
  ];
  const look = [
    P(mid, 0, 40), P(mid, 0, 40), P(mid, 0, 30), P(s2, 0, 28), P(s2 + 60, 0, 30),
    P(s2, 0, 55), P(mid, 0, 50), P(s1, 0, 60), P(s1, 0, 70), P(mid, 0, 40),
    P(s2, 0, 40), P(L, 0, 30), P(mid, 0, 40), P(mid, 0, 35),
  ];
  freeFly = { t: 0, D: 46, path: new THREE.CatmullRomCurve3(pts, false, 'centripetal'), look: new THREE.CatmullRomCurve3(look, false, 'centripetal') };
  $('fly').classList.add('on'); $('b-fly').setAttribute('aria-pressed', 'true');
}
function endFreeFly() {
  freeFly = null; $('fly').classList.remove('on'); $('b-fly').setAttribute('aria-pressed', 'false');
  // hand back to the orbit camera from the current pose
  const t = geo(HL.center); const off = camera.position.clone().sub(HL.center); const f = frameAt(HL.center);
  view.lon = t.lon; view.lat = t.lat; view.range = off.length();
  view.tilt = Math.acos(THREE.MathUtils.clamp(off.dot(f.up) / off.length(), -1, 1));
  view.heading = Math.atan2(-off.dot(f.east), -off.dot(f.north));
}
function stepFreeFly(dt) {
  freeFly.t += dt; const u = Math.min(freeFly.t / freeFly.D, 1);
  const s = THREE.MathUtils.smoothstep(u, 0, 1) * 0.94 + u * 0.06;
  camera.position.copy(freeFly.path.getPoint(s));
  camera.up.copy(frameAt(camera.position).up);
  camera.lookAt(freeFly.look.getPoint(Math.min(s + 0.01, 1)));
  if (u >= 1) endFreeFly();
}

const DEG = D2R;
const PLACES = {
  space: { lon: C.lon, lat: C.lat, range: 2.4e7, heading: 0, tilt: 0 },
  island: { lon: -48.50, lat: -27.62, range: 72000, heading: 8 * DEG, tilt: 0.62 },
  bridge: { lon: -48.5659, lat: -27.5939, range: 900, heading: 28 * DEG, tilt: 1.22 },
  lagoa: { lon: -48.455, lat: -27.585, range: 9500, heading: 4 * DEG, tilt: 1.16 },
  beach: { lon: -48.44, lat: -27.62, range: 11000, heading: -30 * DEG, tilt: 1.2 },
  centro: { lon: -48.548, lat: -27.592, range: 3200, heading: -58 * DEG, tilt: 1.2 },
  joaquina: { lon: -48.452, lat: -27.626, range: 2600, heading: -95 * DEG, tilt: 1.24 },
  campeche: { lon: -48.472, lat: -27.683, range: 7500, heading: -120 * DEG, tilt: 1.15 },
  north: { lon: -48.45, lat: -27.44, range: 17000, heading: 180 * DEG, tilt: 1.12 },
  south: { lon: -48.52, lat: -27.76, range: 16000, heading: 10 * DEG, tilt: 1.1 },
};
const go = (k, dur) => { stopAuto(); flyTo(PLACES[k], dur); };

// ---------- Labels ----------
const LABELS = [
  ['Атлантический океан', -46.6, -28.6, 0, 'sea', 2.5e5, 6e7],
  ['Бразилия', -51.2, -26.4, 0, 'big', 1.2e6, 6e7],
  ['Санта-Катарина', -50.2, -27.1, 0, 'big', 2.2e5, 4e6],
  ['Остров Санта-Катарина', -48.49, -27.60, 400, 'big', 2.4e4, 1.6e6],
  ['Флорианополис', -48.549, -27.596, 120, '', 4e3, 3e5],
  ['Мост Эрсилиу Лус', -48.5659, -27.5939, 80, 'r', 0, 5e4],
  ['Мосты Колумбу Салис и Педру Иву', -48.563, -27.5985, 30, '', 0, 6e3],
  ['Лагуна Консейсан', -48.452, -27.575, 30, '', 0, 9e4],
  ['Дюны и пляж Жоакина', -48.448, -27.627, 20, '', 0, 6e4],
  ['Праia Моли', -48.430, -27.598, 15, '', 0, 4e4],
  ['Барра-да-Лагоа', -48.421, -27.572, 15, '', 0, 4e4],
  ['Кампеше', -48.478, -27.672, 15, '', 0, 6e4],
  ['Остров Кампеше', -48.466, -27.695, 60, '', 0, 6e4],
  ['Журере', -48.497, -27.440, 15, '', 0, 9e4],
  ['Канасвиейрас', -48.458, -27.428, 15, '', 0, 9e4],
  ['Инглезис', -48.393, -27.437, 15, '', 0, 9e4],
  ['Сантинью', -48.378, -27.462, 15, '', 0, 9e4],
  ['Армасан', -48.505, -27.750, 15, '', 0, 9e4],
  ['Пантану-ду-Сул', -48.510, -27.781, 15, '', 0, 9e4],
  ['Аэропорт Эрсилиу Лус', -48.546, -27.672, 10, '', 0, 4e4],
  ['Морру-да-Крус', -48.536, -27.592, 0, '', 0, 2.5e4],
  ['Бейра-Мар Норти', -48.545, -27.583, 10, '', 0, 1.2e4],
  ['Материк · Сан-Жозе', -48.628, -27.610, 20, '', 0, 6e4],
  ['Залив Баия-Норти', -48.56, -27.52, 0, 'sea', 4e3, 1.2e5],
  ['Залив Баия-Сул', -48.588, -27.665, 0, 'sea', 4e3, 1.2e5],
  ['Санту-Антониу-ди-Лисбоа', -48.520, -27.507, 15, '', 0, 6e4],
  ['Рибейран-да-Илья', -48.562, -27.715, 15, '', 0, 6e4],
];
let labelsOn = true;
const labEls = [];
function initLabels() {
  const host = $('labels');
  for (const [name, lon, lat, dh, cls, rmin, rmax] of LABELS) {
    const el = document.createElement('div'); el.className = 'lab ' + cls; el.textContent = name; host.appendChild(el);
    const h = (heightAt ? heightAt(lon, lat) : 0) + dh;
    labEls.push({ el, p: enu(lon, lat, cls === 'sea' ? 0 : h), rmin, rmax, on: false });
  }
}
const proj = new THREE.Vector3();
function updateLabels() {
  const w = canvas.clientWidth, h = canvas.clientHeight; const cam = camera.position; const rng = freeFly ? 1500 : view.range;
  for (const L of labEls) {
    let vis = labelsOn && rng >= L.rmin && rng <= L.rmax;
    if (vis) {
      const n = tmp.set(L.p.x, L.p.y + R, L.p.z).normalize();
      if (n.dot(proj.copy(cam).sub(L.p)) < 0) vis = false; // beyond the horizon
      else if (L.rmin === 0 && proj.length() > Math.max(rng * 12, 6000)) vis = false; // too far ahead at low altitude
    }
    if (vis) {
      proj.copy(L.p).project(camera);
      if (proj.z > 1 || proj.z < -1 || Math.abs(proj.x) > 1.05 || Math.abs(proj.y) > 1.05) vis = false;
      else L.el.style.transform = `translate(${((proj.x + 1) / 2 * w).toFixed(1)}px,${((1 - proj.y) / 2 * h).toFixed(1)}px) translate(-50%,-100%)`;
    }
    if (vis !== L.on) { L.el.style.display = vis ? 'block' : 'none'; L.on = vis; }
  }
}

// ---------- HUD ----------
function fmtDist(m) { return m >= 1e5 ? (m / 1000).toFixed(0) + ' км' : m >= 1e3 ? (m / 1000).toFixed(1) + ' км' : m.toFixed(0) + ' м'; }
function layerAt(lon, lat, alt) {
  if (inside(T.s2, lon, lat)) return ['Sentinel-2, 10 м', 'd'];
  if (inside(T.local, lon, lat)) return ['Sentinel-2, мозаика ≈ 55 м', 'd'];
  if (inside(T.region, lon, lat)) return ['Blue Marble ≈ 0,9 км', 'd'];
  return ['Solar System Scope ≈ 20 км', 'd'];
}
let fpsAcc = 0, fpsN = 0, fps = 60, hudT = 0;
function updateHud(dt) {
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; checks.fps = fps; }
  hudT += dt; if (hudT < 0.15) return; hudT = 0;
  const g = geo(camera.position);
  const tl = freeFly ? geo(HL.center) : { lon: view.lon, lat: view.lat };
  const [layer] = layerAt(tl.lon, tl.lat);
  const relief = inside(T.local, tl.lon, tl.lat) ? (cityH(tl.lon, tl.lat) ? 'floripa.dem ≈ 34 м' : 'Terrarium z12 ≈ 125 м') : inside(T.region, tl.lon, tl.lat) ? 'Terrarium z8' : '—';
  $('alt').innerHTML = `<span class="k">высота</span> ${fmtDist(g.h)}<br><span class="k">цель</span> ${Math.abs(tl.lat).toFixed(4)}° ю. ш. ${Math.abs(tl.lon).toFixed(4)}° з. д.<br>` +
    `<span class="k">снимок</span> <span class="tag d">${layer}</span><br><span class="k">рельеф</span> <span class="tag d">${relief}</span><br><span class="k">кадров/с</span> ${fps.toFixed(0)}`;
}

// ---------- Checks for «Как улучшить» ----------
function renderChecks(maskProbe) {
  const ok = (b) => b ? '<span class="chk ok">✓</span>' : '<span class="chk bad">✗</span>';
  const rows = [
    ['Рельеф 1 м по аэрофотосъёмке Санта-Катарины (SDS/SIGSC) вместо Terrarium', `Шаг ≈ 34 м в центре, ≈ 125 м на острове. Высший пик острова в сетке ${checks.islandMax.toFixed(0)} м`,
      `${ok(Math.abs(checks.islandMax - 532) / 532 < 0.2)} пик ${checks.islandMax.toFixed(0)} м против 532 м (Морру-ду-Рибейран), допуск 20 %`],
    ['Фотограмметрия моста Эрсилиу Лус (облако точек или 3D Tiles)', 'Модель по размерам, ось из OSM',
      `${ok(Math.abs(checks.hlLength - 819) / 819 < 0.02)} длина линии OSM ${checks.hlLength.toFixed(0)} м против 819 м, допуск 2 %`],
    ['Батиметрия по морским картам DHN вместо Terrarium в заливах', `Медиана глубины Баия-Норти в сетке ${(-checks.bayMedian).toFixed(1)} м`,
      `${checks.bayMedian < 0 ? '<span class="chk warn">≈</span> глубина есть, но грубая' : '<span class="chk bad">✗</span> сетка не даёт глубины'}`],
    ['Маска воды по NDWI (каналы B03/B08) вместо цвета RGB', 'Цвет TCI + высоты; рамка лагуны задана вручную',
      `${ok(maskProbe.lagoa && maskProbe.bay && !maskProbe.morro)} лагуна ${maskProbe.lagoa ? 'вода' : 'суша'}, залив ${maskProbe.bay ? 'вода' : 'суша'}, Морру-да-Крус ${maskProbe.morro ? 'вода' : 'суша'}`],
    ['Ортофото 0,4 м для центра вместо Sentinel-2', 'Sentinel-2 10 м в окне 0,26° × 0,21°',
      `${ok(maskProbe.s2px > 3.5e6)} ${(maskProbe.s2px / 1e6).toFixed(1)} Мпикс, шаг ${maskProbe.s2m.toFixed(1)} м/пикс`],
    ['Здания: высоты из кадастра PMF и фасады по фото', `${checks.buildings} объёмов .bin, ${checks.rim} блоков .rim, медиана ${checks.medianH} м, максимум ${checks.maxH} м`,
      `${ok(checks.buildings > 1000 && checks.maxH > 40)} контуры загружены; окна и цвет — реконструкция`],
    ['Волны и прибой по данным Copernicus Marine (высота и направление зыби)', 'Спектр из 7 волн, зыбь с юго-востока, сила по маске открытости',
      '<span class="chk warn">≈</span> модель, не измерение'],
    ['Облака и влажность по GFS вместо ползунка «Дымка»', 'Ми-рассеяние с ручным множителем',
      '<span class="chk warn">≈</span> визуально, без данных'],
    ['Плавность: тайлы с уровнями детализации и стриминг', 'Три вложенных слоя рельефа и один кадр теней',
      `${checks.fps >= 30 ? '<span class="chk ok">✓</span>' : '<span class="chk warn">≈</span>'} сейчас ${checks.fps.toFixed(0)} кадров/с (цель ≥ 30)`],
  ];
  $('checks').innerHTML = rows.map(([a, b, c]) => `<tr><td>${a}</td><td>${b}</td><td>${c}</td></tr>`).join('');
}
function probeMasks(maskImg, s2img) {
  const S = T.s2;
  const cv = document.createElement('canvas'); cv.width = maskImg.width; cv.height = maskImg.height;
  const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(maskImg, 0, 0);
  const at = (lon, lat) => { const x = Math.floor((lon - S.west) / (S.east - S.west) * cv.width), y = Math.floor((lat - S.north) / (S.south - S.north) * cv.height); return cx.getImageData(x, y, 1, 1).data[0] > 127; };
  return { lagoa: at(-48.452, -27.565), bay: at(-48.585, -27.56), morro: at(-48.536, -27.592), s2px: s2img.width * s2img.height, s2m: (S.east - S.west) * 111320 * cl0 / s2img.width };
}

// ---------- Main ----------
let lights;
async function main() {
  const tx = await load();
  status.textContent = 'Рельеф и здания…';
  await new Promise((r) => setTimeout(r, 0));
  const { tDepth, tMRegion } = buildHeights();
  const box4 = (b) => new THREE.Vector4(b.west, b.east, b.north, b.south);
  // plan.jpg is Web Mercator: v(lat) is fitted by a quadratic (exact to < 1 cm over 4 km)
  const [zx, zy, zw, zh] = G.z14;
  const lonW = tileLon(zx), lonE = tileLon(zx + zw), latN = tileLat(zy), latS = tileLat(zy + zh), latC = (latN + latS) / 2;
  const vOf = (lat) => 1 - (mercY(lat) * 16384 - zy) / zh;
  const dl = (latN - latS) / 2, v0 = vOf(latC), vp = vOf(latC + dl), vm = vOf(latC - dl);
  const texU = {
    tEarth: { value: tx.tEarth }, tRegion: { value: tx.tRegion }, tLocal: { value: tx.tLocal }, tS2: { value: tx.tS2 }, tPlan: { value: tx.tPlan },
    tMS2: { value: tx.tMS2 }, tMLocal: { value: tx.tMLocal }, tMRegion: { value: tMRegion }, tDepth: { value: tDepth },
    bS2: { value: box4(T.s2) }, bLocal: { value: box4(T.local) }, bRegion: { value: box4(T.region) },
    bPlanX: { value: new THREE.Vector4(lonW, lonE, 0, 0) },
    bPlanY: { value: new THREE.Vector4(latC, v0, (vp - vm) / (2 * dl), (vp + vm - 2 * v0) / (2 * dl * dl)) },
  };
  Object.assign(U, { uPlan: U.uPlan, uGain: U.uGain });
  const NONE = new THREE.Vector4(0, 0, 0, 0);
  scene.add(sky());
  scene.add(globe(texU, box4(T.region)));
  const reg = new THREE.Mesh(patch(T.region, 256, 192, 3000), terrainMaterial(texU, box4(T.local))); reg.frustumCulled = false; scene.add(reg);
  const loc = new THREE.Mesh(patch(T.local, 400, 300, 300), terrainMaterial(texU, box4(T.s2))); loc.receiveShadow = true; scene.add(loc);
  status.textContent = 'Окно 10 м и здания…';
  await new Promise((r) => setTimeout(r, 0));
  const s2 = new THREE.Mesh(patch(T.s2, 560, 470, 60), terrainMaterial(texU, NONE)); s2.receiveShadow = s2.castShadow = true; scene.add(s2);
  scene.add(water(texU, T.region));
  scene.add(buildings());
  scene.add(rim());
  scene.add(bridges(parseRoads()));

  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004;
  const hemi = new THREE.HemisphereLight(0x8fb6ff, 0x30302a, 1);
  scene.add(sun, sun.target, hemi);
  lights = { sun, hemi };

  initLabels();
  const maskImg = tx.tMS2.image, s2img = tx.tS2.image;
  const probe = probeMasks(maskImg, s2img);
  checks.fps = 60; renderChecks(probe);
  setInterval(() => renderChecks(probe), 4000);

  status.style.opacity = 0;
  view.range = 2.4e7; view.lon = C.lon; view.lat = C.lat;
  setTimeout(() => go('island', 9), 900);
  setTimeout(() => { if (!flight && !freeFly && view.range > 60000 && view.range < 80000) go('bridge', 6); }, 10600);
  requestAnimationFrame(frame);
}

function updateSun() {
  const hour = +$('hour').value;
  const d = sunDirFor(hour);
  U.uSun.value.copy(d);
  const hh = Math.floor(hour), mm = Math.round((hour - hh) * 60);
  $('hourv').textContent = `${hh}:${String(mm).padStart(2, '0')}`;
}

let last = performance.now();
const camRot = new THREE.Matrix3();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1); last = now;
  U.uTime.value += dt;
  if (freeFly) stepFreeFly(dt);
  else { if (flight) stepFlight(dt); else if (tour) stepTour(); applyView(); }
  // near/far are not critical with the logarithmic depth buffer, but help shadows
  camera.updateMatrixWorld();
  const cp = camera.position;
  U.uCamPc.value.set(cp.x / 1000, (cp.y + R) / 1000, cp.z / 1000);
  // lights from the CPU atmosphere at the target
  const tgt = freeFly ? HL.center : targetPoint(view.lon, view.lat);
  const pc = new THREE.Vector3(tgt.x / 1000, (tgt.y + R) / 1000 + 0.01, tgt.z / 1000);
  const sunD = U.uSun.value;
  const Ts = cpuTrans(pc, sunD, U.uHaze.value);
  const up = frameAt(tgt).up, el = up.dot(sunD);
  const { sun, hemi } = lights;
  sun.color.setRGB(Ts[0], Ts[1], Ts[2]);
  sun.intensity = U.uSunE.value * (el > -0.02 ? 1 : 0);
  U.uSunT.value.set(...Ts);
  const skyK = THREE.MathUtils.clamp(el * 3 + 0.25, 0.03, 1);
  hemi.color.setRGB(0.22 * skyK + 0.1 * Ts[0] * skyK, 0.34 * skyK + 0.05 * Ts[1] * skyK, 0.62 * skyK);
  hemi.groundColor.setRGB(0.10 * skyK * Ts[0], 0.09 * skyK * Ts[1], 0.07 * skyK * Ts[2]);
  hemi.intensity = 2.2;
  U.uSkyL.value.set(hemi.color.r * 0.7, hemi.color.g * 0.7, hemi.color.b * 0.7);
  // shadow frustum follows the target when close
  const rng = freeFly ? 900 : view.range;
  sun.castShadow = rng < 14000 && el > 0.02;
  if (sun.castShadow) {
    const s = THREE.MathUtils.clamp(rng * 1.3, 350, 7000);
    const cam = sun.shadow.camera; cam.left = -s; cam.right = s; cam.top = s; cam.bottom = -s; cam.near = 10; cam.far = 40000; cam.updateProjectionMatrix();
    sun.target.position.copy(tgt); sun.position.copy(tgt).addScaledVector(sunD, 20000);
    sun.shadow.normalBias = s / 2500;
  }
  // sky quad needs the camera rays
  scene.children[0].material.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
  scene.children[0].material.uniforms.uCamRot.value.setFromMatrix4(camera.matrixWorld);
  updateLabels();
  updateHud(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// tour: space -> island -> bridge fly-through -> lagoon -> Joaquina -> back to space
const TOUR = ['island', 'bridge', 'fly', 'lagoa', 'joaquina', 'beach', 'north', 'space'];
function startTour() { stopAuto(); tour = { i: 0, wait: 0 }; nextTour(); }
function nextTour() {
  if (!tour) return;
  const k = TOUR[tour.i++]; if (!k) { tour = null; return; }
  const t = tour;
  if (k === 'fly') { startBridgeFly(); tour = t; const iv = setInterval(() => { if (!freeFly) { clearInterval(iv); if (tour === t) setTimeout(nextTour, 400); } }, 300); return; }
  flyTo(PLACES[k], null, () => { if (tour === t) setTimeout(() => { if (tour === t) nextTour(); }, 2200); });
}
function stepTour() {}

// ---------- UI ----------
$('b-space').onclick = () => go('space', 8);
$('b-dive').onclick = () => { stopAuto(); if (view.range < 1e6) { flyTo(PLACES.space, 6, () => flyTo(PLACES.island, 8, () => flyTo(PLACES.centro, 5))); } else flyTo(PLACES.island, 8, () => flyTo(PLACES.centro, 5)); };
$('b-bridge').onclick = () => go('bridge');
$('b-fly').onclick = () => { if (freeFly) stopAuto(); else { stopAuto(); const p = { ...PLACES.bridge, range: 1600, tilt: 1.15 }; flyTo(p, null, startBridgeFly); } };
$('fly').onclick = () => stopAuto();
$('b-lagoa').onclick = () => go('lagoa');
$('b-beach').onclick = () => go('beach');
$('goto').onchange = (e) => { if (e.target.value) go(e.target.value); e.target.value = ''; };
$('b-tour').onclick = startTour;
$('hour').oninput = updateSun;
$('haze').oninput = (e) => { U.uHaze.value = +e.target.value; };
const toggle = (id, fn) => { const b = $(id); b.onclick = () => { const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(on)); fn(on); }; };
toggle('t-lab', (on) => { labelsOn = on; });
toggle('t-plan', (on) => { U.uPlan.value = on ? 1 : 0; });
toggle('t-wave', (on) => { U.uWaves.value = on ? 1 : 0; });
toggle('t-more', (on) => { $('more').classList.toggle('open', on); });
updateSun();

window.__floripa = { U, view, scene, camera, renderer, flyTo, PLACES, sunDirFor };
main().catch((e) => { console.error(e); status.style.opacity = 1; status.textContent = 'Не удалось загрузить сцену: ' + e.message; });
