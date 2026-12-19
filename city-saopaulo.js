// São Paulo, Avenida Paulista: one continuous scene from orbit to street level.
// World frame: origin at the centre of the four z14 tiles of saopaulo.bin,
// x = east, y = up, z = south (metres). Earth is a sphere of radius R centred at (0, -R, 0).
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const DATA = 'city-data/saopaulo/';
const R = 6371008.8, D = Math.PI / 180;
const $ = (id) => document.getElementById(id);

// ---------- geodesy ----------
const ORIGIN = { lon: 6069 / 16384 * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * 9296 / 16384))) / D };
const sl0 = Math.sin(ORIGIN.lon * D), cl0 = Math.cos(ORIGIN.lon * D);
const sp0 = Math.sin(ORIGIN.lat * D), cp0 = Math.cos(ORIGIN.lat * D);
const O = [R * cp0 * cl0, R * cp0 * sl0, R * sp0];
function ecefToWorld(px, py, pz, out, o) {
  const e = -sl0 * px + cl0 * py;
  const n = -sp0 * cl0 * px - sp0 * sl0 * py + cp0 * pz;
  const u = cp0 * cl0 * px + cp0 * sl0 * py + sp0 * pz;
  out[o] = e; out[o + 1] = u; out[o + 2] = -n;
}
function geo(lon, lat, h, out = [0, 0, 0], o = 0) {
  const la = lat * D, lo = lon * D, r = R + h, c = Math.cos(la);
  ecefToWorld(r * c * Math.cos(lo) - O[0], r * c * Math.sin(lo) - O[1], r * Math.sin(la) - O[2], out, o);
  return out;
}
function worldToGeo(x, y, z) {
  const e = x, u = y, n = -z;
  const px = -sl0 * e - sp0 * cl0 * n + cp0 * cl0 * u + O[0];
  const py = cl0 * e - sp0 * sl0 * n + cp0 * sl0 * u + O[1];
  const pz = cp0 * n + sp0 * u + O[2];
  const r = Math.hypot(px, py, pz);
  return { lon: Math.atan2(py, px) / D, lat: Math.asin(pz / r) / D, h: r - R };
}
function frame(lon, lat) {
  const lo = lon * D, la = lat * D, E = [], N = [], U = [];
  ecefToWorld(-Math.sin(lo), Math.cos(lo), 0, E, 0);
  ecefToWorld(-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la), N, 0);
  ecefToWorld(Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la), U, 0);
  return { E: new THREE.Vector3(...E), N: new THREE.Vector3(...N), U: new THREE.Vector3(...U) };
}
const lonOfX = (X) => X / 16384 * 360 - 180;
const latOfY = (Y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * Y / 16384))) / D;
const xOfLon = (lon) => (lon + 180) / 360 * 16384;
const yOfLat = (lat) => (1 - Math.log(Math.tan(lat * D) + 1 / Math.cos(lat * D)) / Math.PI) / 2 * 16384;
const EARTH_C = new THREE.Vector3(0, -R, 0);

// ---------- places ----------
const MASP = { lon: -46.6559, lat: -23.5614 };
const LOCAL = [-47.0559, -23.8614, -46.2559, -23.2614];
const REGION = [-50.6559, -26.5614, -42.6559, -20.5614];
const PLACES = [
  { n: 'Бразилия', lon: -50.5, lat: -14.5, min: 1.2e6, max: 4e7, big: 1 },
  { n: 'Атлантический океан', lon: -40.5, lat: -28.5, min: 4e5, max: 3e7, big: 1 },
  { n: 'Сан-Паулу', lon: -46.6333, lat: -23.55, min: 1.8e4, max: 2.5e7, big: 1, s: '12,3 млн жителей' },
  { n: 'Рио-де-Жанейро', lon: -43.2, lat: -22.91, min: 1.2e5, max: 6e6 },
  { n: 'Сантус', lon: -46.333, lat: -23.96, min: 2.5e4, max: 9e5 },
  { n: 'Кампинас', lon: -47.06, lat: -22.905, min: 4e4, max: 1.5e6 },
  { n: 'Водохранилище Биллингс', lon: -46.58, lat: -23.79, min: 8e3, max: 2e5 },
  { n: 'Гуарапиранга', lon: -46.73, lat: -23.715, min: 8e3, max: 2e5 },
  { n: 'Пику-ду-Жарагуа', lon: -46.766, lat: -23.456, min: 6e3, max: 1.2e5, s: '1135 м' },
  { n: 'Парк Ибирапуэра', lon: -46.6575, lat: -23.5874, min: 1200, max: 3e4 },
  { n: 'Центр · Копан', lon: -46.6444, lat: -23.5466, min: 900, max: 2e4 },
  { n: 'Авенида Паулиста', lon: -46.6505, lat: -23.5655, min: 250, max: 1.6e4, big: 1, s: '2,8 км, гребень 820 м' },
  { n: 'MASP', lon: -46.6559, lat: -23.5614, min: 60, max: 7000, s: 'Лина Бо Барди, 1968', h: 34 },
  { n: 'Парк Трианон', lon: -46.6575, lat: -23.5625, min: 60, max: 4000, h: 22 },
  { n: 'Консоласан', lon: -46.6612, lat: -23.5570, min: 150, max: 5000 },
  { n: 'Параизо', lon: -46.6407, lat: -23.5755, min: 150, max: 5000 },
];

// ---------- renderer ----------
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 1, 6e7);
const skyScene = new THREE.Scene();
const skyCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

// Shared uniforms, updated each frame.
const U = {
  uSun: { value: new THREE.Vector3(0, 1, 0) },
  uSunI: { value: 1 },
  uNight: { value: 0 },
  uFogCol: { value: new THREE.Color() },
  uFogD: { value: 1e-4 },
  uCamPos: { value: new THREE.Vector3() },
  uProv: { value: 0 },
  uTime: { value: 0 },
  uHaze: { value: 0.55 },
};

const loader = new THREE.TextureLoader();
const tex = (name, srgb = true, repeat = false) => {
  const t = loader.load(DATA + name);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
};

// ---------- atmosphere (single scattering, Rayleigh + Mie) ----------
const ATMOS_GLSL = /* glsl */`
const float Rg = 6371008.8; const float Ra = 6471008.8;
const vec3 bR = vec3(5.8e-6, 13.5e-6, 33.1e-6);
const float HR = 8000.0; const float HM = 1200.0;
vec2 sph(float b, float c){ float d=b*b-c; if(d<0.) return vec2(1e20,-1e20); d=sqrt(d); return vec2(-b-d,-b+d); }
vec3 atmos(vec3 dir, vec3 up, float alt, vec3 sun, float mie, out vec3 trans){
  float r0 = Rg + alt; float mu = dot(up,dir); float b = r0*mu;
  vec2 ta = sph(b, (alt-(Ra-Rg))*(r0+Ra));
  trans = vec3(1.);
  if(ta.y < 0.) return vec3(0.);
  vec2 tg = sph(b, alt*(r0+Rg));
  float t0 = max(ta.x,0.), t1 = ta.y;
  if(tg.x > 0.) t1 = min(t1, tg.x);
  float seg = (t1-t0)/16.;
  vec3 sR=vec3(0.), sM=vec3(0.); float oR=0., oM=0.;
  float nu = dot(dir,sun); float us = dot(up,sun);
  for(int i=0;i<16;i++){
    float t = t0 + (float(i)+0.5)*seg;
    float q = alt*(r0+Rg) + t*(t+2.*b); float r = sqrt(Rg*Rg+q); float h = max(q/(r+Rg),0.);
    float dR = exp(-h/HR)*seg, dM = exp(-h/HM)*seg; oR+=dR; oM+=dM;
    float bS = (r0*us + t*nu);
    vec2 g2 = sph(bS, h*(r+Rg));
    if(g2.x > 0.) continue;
    vec2 a2 = sph(bS, (h-(Ra-Rg))*(r+Ra)); float sl = a2.y/6.; float lR=0., lM=0.;
    for(int j=0;j<6;j++){ float tt=(float(j)+0.5)*sl; float qq=h*(r+Rg)+tt*(tt+2.*bS); float rr=sqrt(Rg*Rg+qq); float hh=max(qq/(rr+Rg),0.); lR+=exp(-hh/HR)*sl; lM+=exp(-hh/HM)*sl; }
    vec3 att = exp(-(bR*(oR+lR) + mie*1.1*(oM+lM)));
    sR += dR*att; sM += dM*att;
  }
  trans = exp(-(bR*oR + mie*1.1*oM));
  float pR = 0.0597*(1.+nu*nu);
  float g = 0.76; float pM = 0.1194*((1.-g*g)*(1.+nu*nu))/((2.+g*g)*pow(1.+g*g-2.*g*nu,1.5));
  return sR*bR*pR + sM*mie*pM;
}`;
// CPU port for the fog colour (same constants).
function atmosCPU(dir, up, alt, sun, mie) {
  const Rg = 6371008.8, Ra = 6471008.8, bR = [5.8e-6, 13.5e-6, 33.1e-6];
  const sph = (b, c) => { let d = b * b - c; if (d < 0) return [1e20, -1e20]; d = Math.sqrt(d); return [-b - d, -b + d]; };
  const r0 = Rg + alt, mu = up.dot(dir), b = r0 * mu;
  const ta = sph(b, (alt - (Ra - Rg)) * (r0 + Ra));
  if (ta[1] < 0) return [0, 0, 0];
  const tg = sph(b, alt * (r0 + Rg));
  let t0 = Math.max(ta[0], 0), t1 = ta[1];
  if (tg[0] > 0) t1 = Math.min(t1, tg[0]);
  const seg = (t1 - t0) / 12, nu = dir.dot(sun), us = up.dot(sun);
  const sR = [0, 0, 0], sM = [0, 0, 0]; let oR = 0, oM = 0;
  for (let i = 0; i < 12; i++) {
    const t = t0 + (i + 0.5) * seg, q = alt * (r0 + Rg) + t * (t + 2 * b), r = Math.sqrt(Rg * Rg + q), h = Math.max(q / (r + Rg), 0);
    const dR = Math.exp(-h / 8000) * seg, dM = Math.exp(-h / 1200) * seg; oR += dR; oM += dM;
    const bS = r0 * us + t * nu;
    if (sph(bS, h * (r + Rg))[0] > 0) continue;
    const sl = sph(bS, (h - (Ra - Rg)) * (r + Ra))[1] / 6; let lR = 0, lM = 0;
    for (let j = 0; j < 6; j++) { const tt = (j + 0.5) * sl, qq = h * (r + Rg) + tt * (tt + 2 * bS), rr = Math.sqrt(Rg * Rg + qq), hh = Math.max(qq / (rr + Rg), 0); lR += Math.exp(-hh / 8000) * sl; lM += Math.exp(-hh / 1200) * sl; }
    for (let k = 0; k < 3; k++) { const a = Math.exp(-(bR[k] * (oR + lR) + mie * 1.1 * (oM + lM))); sR[k] += dR * a; sM[k] += dM * a; }
  }
  const pR = 0.0597 * (1 + nu * nu), g = 0.76, pM = 0.1194 * ((1 - g * g) * (1 + nu * nu)) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * nu, 1.5));
  return [0, 1, 2].map((k) => sR[k] * bR[k] * pR + sM[k] * mie * pM);
}

const skyMat = new THREE.ShaderMaterial({
  depthTest: false, depthWrite: false,
  uniforms: { ...U, uInvPV: { value: new THREE.Matrix4() }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uAlt: { value: 1000 }, uMie: { value: 21e-6 } },
  vertexShader: `varying vec2 vNdc; void main(){ vNdc = position.xy; gl_Position = vec4(position.xy,0.,1.); }`,
  fragmentShader: `
    uniform mat4 uInvPV; uniform vec3 uFogCol; uniform vec3 uUp; uniform float uAlt; uniform vec3 uSun; uniform float uSunI; uniform float uMie; uniform float uNight; uniform vec3 uCamPos; uniform float uTime; uniform float uHaze;
    varying vec2 vNdc;
    ${ATMOS_GLSL}
    float hash(vec3 p){ p=fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
    float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
    float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
    float fbm(vec2 p){ float v=0., a=0.5; mat2 m=mat2(1.6,1.2,-1.2,1.6); for(int i=0;i<6;i++){ v+=a*n2(p); p=m*p; a*=0.5; } return v; }
    void main(){
      vec4 a = uInvPV*vec4(vNdc,1.,1.); vec3 dir = normalize(a.xyz/a.w);
      vec3 tr; vec3 c = atmos(dir, uUp, uAlt, uSun, uMie, tr) * uSunI;
      float lm = dot(c, vec3(0.3,0.55,0.15)); c = c*0.65 + lm*0.35;
      float mu = dot(dir,uUp);
      c = mix(c, uFogCol, smoothstep(0.30, -0.01, mu) * smoothstep(0.30, -0.01, mu) * (1.-smoothstep(4000., 30000., uAlt)) * 0.92);
      float cs = dot(dir,uSun);
      // Procedural altocumulus deck at 2.6 km (reconstruction, not observed weather).
      float cloudA = 0.;
      float hc = 2600. - uAlt;
      if(mu > 0.004 && hc > 0.){
        float t = hc / mu;
        vec2 p = (uCamPos + dir*t).xz + vec2(uTime*7., uTime*2.5);
        float n = fbm(p/1900.);
        float cov = smoothstep(0.50 - 0.12*uHaze, 0.80, n);
        cov *= 0.55 + 0.45*smoothstep(0.3, 0.75, fbm(p/520. + 7.3));
        float us2 = dot(uUp,uSun);
        float m = 1. / max(us2 + 0.03, 0.012);
        vec3 sunc = exp(-(bR*8000. + uMie*1.1*1200.)*min(m,40.)) * uSunI * smoothstep(-0.06, 0.02, us2);
        float fwd = pow(max(cs,0.), 6.);
        vec3 amb = vec3(lm)*0.95 + vec3(0.02,0.025,0.035)*uSunI*0.25;
        vec3 cl = amb*(0.75 - 0.35*cov) + sunc*0.05*(0.55 + 0.9*fwd + 0.5*(1.-cov));
        cl += uNight*vec3(0.06,0.035,0.018)*cov;
        cloudA = cov * exp(-t/70000.) * (1.-smoothstep(1800., 2600., uAlt));
        c = mix(c, cl, cloudA);
      }
      c += uNight * (1.-smoothstep(3000.,60000.,uAlt)) * (vec3(0.006,0.009,0.022) + vec3(0.09,0.05,0.025)*exp(-max(mu,0.)*14.));
      c += tr * smoothstep(0.99996,0.99999,cs) * uSunI * 6.0 * (1.-cloudA);          // sun disk
      vec3 sp = floor(dir*420.);
      float s = hash(sp); float star = smoothstep(0.9965,1.0,s) * (0.4+0.6*hash(sp+7.));
      float vis = clamp(1.0 - dot(c,vec3(0.3,0.5,0.2))*8.0, 0., 1.);
      c += vec3(star) * tr * vis * 1.6 * (1.-cloudA);
      gl_FragColor = vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
skyScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), skyMat));

// Common GLSL for custom (non-standard) materials.
const COMMON_V = `#include <common>\n#include <logdepthbuf_pars_vertex>\n`;
const COMMON_F = `#include <common>\n#include <logdepthbuf_pars_fragment>\n
uniform vec3 uSun; uniform float uSunI; uniform float uNight; uniform vec3 uFogCol; uniform float uFogD; uniform vec3 uCamPos; uniform float uProv; uniform float uHaze;
float hgt(vec3 p){ return length(p-vec3(0.,-6371008.8,0.)) - 6371008.8; }
// Haze is a boundary layer over the city basin (~780 m): rays to the ridges above it cross less of it.
vec3 fogit(vec3 c, vec3 wp){ float d = length(wp-uCamPos); float hm = 0.5*(hgt(wp)+hgt(uCamPos));
  return mix(c, uFogCol, 1.0-exp(-d*uFogD*exp(-max(hm-780.,0.)/700.))); }
float h21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
`;

// ---------- globe, region and Sentinel patch ----------
function geoGrid(lon0, lat0, lon1, lat1, nx, ny, height, uvFn) {
  const pos = new Float32Array((nx + 1) * (ny + 1) * 3), uv = new Float32Array((nx + 1) * (ny + 1) * 2), ll = new Float32Array((nx + 1) * (ny + 1) * 2);
  const p = [0, 0, 0];
  let k = 0;
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++, k++) {
    const lon = lon0 + (lon1 - lon0) * i / nx, lat = lat0 + (lat1 - lat0) * j / ny;
    geo(lon, lat, height(lon, lat), p);
    pos.set(p, k * 3);
    const t = uvFn(lon, lat); uv[k * 2] = t[0]; uv[k * 2 + 1] = t[1];
    ll[k * 2] = lon; ll[k * 2 + 1] = lat;
  }
  const idx = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    idx.push(a, b, d, a, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aLL', new THREE.BufferAttribute(ll, 2));
  g.setIndex(idx);
  g.computeVertexNormals(); // relief normals: hills on the horizon catch the low sun
  return g;
}
function surfaceMaterial(kind, uniforms) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, ...uniforms },
    vertexShader: COMMON_V + `attribute vec2 aLL; varying vec2 vUv; varying vec2 vLL; varying vec3 vW; varying vec3 vN;
      void main(){ vUv=uv; vLL=aLL; vec4 w = modelMatrix*vec4(position,1.); vW=w.xyz; vN = normalize(mat3(modelMatrix)*normal);
      gl_Position = projectionMatrix*viewMatrix*w;
      #include <logdepthbuf_vertex>
      }`,
    fragmentShader: COMMON_F + `uniform sampler2D tDay; uniform sampler2D tNight; uniform sampler2D tRegion; uniform vec4 uHole; uniform vec4 uBox2;
      varying vec2 vUv; varying vec2 vLL; varying vec3 vW; varying vec3 vN;
      void main(){
        #include <logdepthbuf_fragment>
        if(vLL.x>uHole.x && vLL.x<uHole.z && vLL.y>uHole.y && vLL.y<uHole.w) discard;
        vec3 day = texture2D(tDay, vUv).rgb;
        ${kind === 'local' ? `
          float miss = step(dot(day,vec3(1.)), 0.012);
          vec2 ruv = vec2((vLL.x-uBox2.x)/(uBox2.z-uBox2.x), (vLL.y-uBox2.y)/(uBox2.w-uBox2.y));
          vec3 reg = texture2D(tRegion, ruv).rgb;
          day = mix(day*1.9, reg, miss);
          vec3 nl = texture2D(tNight, vec2((vLL.x+180.)/360.,(vLL.y+90.)/180.)).rgb;
          float urban = smoothstep(0.015,0.05, day.r - day.g*0.85) * (1.-miss);
          vec3 lights = vec3(1.,0.6,0.28) * (urban*(0.35+0.9*vnoise(vLL*3000.)) + nl.r*2.0);
        ` : kind === 'region' ? `
          vec3 lights = texture2D(tNight, vec2((vLL.x+180.)/360.,(vLL.y+90.)/180.)).rgb * vec3(1.,0.72,0.42) * 2.2;
        ` : `
          vec3 lights = texture2D(tNight, vUv).rgb * vec3(1.,0.72,0.42) * 2.2;
        `}
        float ndl = dot(vN, uSun);
        float lit = smoothstep(-0.08, 0.2, ndl);
        vec3 col = day * (0.04 + ${kind === 'globe' ? '2.6' : '1.45'}*max(ndl,0.)*vec3(1.,0.97,0.92)) ;
        col += lights * (1.-smoothstep(-0.12,0.06,ndl));
        vec3 V = normalize(uCamPos - vW);
        float fres = pow(1.0 - max(dot(V,vN),0.), 3.0);
        col = mix(col, vec3(0.32,0.55,1.0)*lit*1.4, fres*${kind === 'globe' ? '0.75' : '0.16'});
        col += ${kind === 'globe' ? 'vec3(0.05,0.10,0.22)*lit*0.5' : 'day*vec3(0.42,0.44,0.5)*lit*0.6'}; // skylight: albedo-weighted near the city
        if(uProv>0.5) col = mix(col, vec3(0.25,0.7,0.85)*max(lit,0.3), 0.25);
        gl_FragColor = vec4(fogit(col, vW), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// ---------- state filled after loading ----------
let DEM, DEM_L, DEM_T, BIN; // DEM: Int16Array 512x512, left/top in z12 pixels, BIN tiles
// Wide Terrarium grids for the horizon hills (Cantareira, Jaraguá, Serra do Mar): z10 over LOCAL, z7 over REGION.
let WIDE = null;
function wideGrid(G, lon, lat) {
  const [lon0, lat0, lon1, lat1] = G.bbox;
  const fx = Math.min(Math.max((lon - lon0) / (lon1 - lon0), 0), 1) * (G.nx - 1), fy = Math.min(Math.max((lat1 - lat) / (lat1 - lat0), 0), 1) * (G.ny - 1);
  const i = Math.min(Math.floor(fx), G.nx - 2), j = Math.min(Math.floor(fy), G.ny - 2), u = fx - i, v = fy - j, A = G.h, n = G.nx;
  return (A[j * n + i] * (1 - u) + A[j * n + i + 1] * u) * (1 - v) + (A[(j + 1) * n + i] * (1 - u) + A[(j + 1) * n + i + 1] * u) * v;
}
function wideH(lon, lat) {
  if (!WIDE) return 0;
  const reg = () => {
    const e = Math.min(lon - REGION[0], REGION[2] - lon, lat - REGION[1], REGION[3] - lat);
    return e <= 0 ? 0 : wideGrid(WIDE.region, lon, lat) * THREE.MathUtils.smoothstep(e, 0, 0.5);
  };
  if (lon < LOCAL[0] || lon > LOCAL[2] || lat < LOCAL[1] || lat > LOCAL[3]) return reg();
  const e = Math.min(lon - LOCAL[0], LOCAL[2] - lon, lat - LOCAL[1], LOCAL[3] - lat);
  const h = wideGrid(WIDE.local, lon, lat);
  return e > 0.06 ? h : reg() + (h - reg()) * THREE.MathUtils.smoothstep(e, 0, 0.06);
}
function demRaw(X, Y) {
  let fx = X * 64 - DEM_L - 0.5, fy = Y * 64 - DEM_T - 0.5;
  const edge = Math.min(fx, 511 - fx, fy, 511 - fy);
  fx = Math.min(Math.max(fx, 0), 511); fy = Math.min(Math.max(fy, 0), 511);
  const i = Math.min(Math.floor(fx), 510), j = Math.min(Math.floor(fy), 510), u = fx - i, v = fy - j;
  const a = DEM[j * 512 + i], b = DEM[j * 512 + i + 1], c = DEM[(j + 1) * 512 + i], d = DEM[(j + 1) * 512 + i + 1];
  const h = Math.max(0, ((a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v) * 0.25);
  if (!WIDE || edge > 48) return h;
  const w = wideH(lonOfX(X), latOfY(Y)); // fine z12 DEM fades into the wide grid at its border
  return w + (h - w) * THREE.MathUtils.smoothstep(edge, 2, 48);
}
// PMSP lidar 2017 core (4x4 km): a nested grid k times finer than the terrain mesh, aligned to its quads
// i0..i0+nq, j0..j0+nq. Heights are the lidar ground (class 2, TIN between points) blended into the
// Terrarium mesh over the outer `blend` quads, so the core edge lies exactly on the coarse triangles.
let CORE = null;
function coreAt(lon, lat) {
  const C = CORE, fx = xOfLon(lon) * 64 - DEM_L - 0.5, fy = yOfLat(lat) * 64 - DEM_T - 0.5;
  const gx = (fx / 2 - C.i0) * C.k, gy = (fy / 2 - C.j0) * C.k, m = C.n - 1;
  if (!(gx >= 0 && gy >= 0 && gx <= m && gy <= m)) return NaN;
  const i = Math.min(Math.floor(gx), m - 1), j = Math.min(Math.floor(gy), m - 1), u = gx - i, v = gy - j, H = C.h, n = C.n;
  const ha = H[j * n + i], hb = H[j * n + i + 1], hc = H[(j + 1) * n + i], hd = H[(j + 1) * n + i + 1];
  return v > u ? ha + u * (hd - hc) + v * (hc - ha) : ha + u * (hb - ha) + v * (hd - hb);
}
function initCore(L) {
  const { i0, j0, nq, k, n, off, scale, blend } = L, raw = new Uint16Array(b64(L.data)), h = new Float32Array(n * n);
  const coarse = new Float32Array(n * n);
  for (let t = 0; t < n; t++) for (let s = 0; s < n; s++) {
    const X = (DEM_L + 2 * (i0 + s / k) + 0.5) / 64, Y = (DEM_T + 2 * (j0 + t / k) + 0.5) / 64;
    coarse[t * n + s] = terrainH(lonOfX(X), latOfY(Y));
  }
  let dsum = 0, dn = 0;
  for (let t = 0; t < n; t++) for (let s = 0; s < n; s++) {
    const q = t * n + s, lid = off + scale * raw[q], d = Math.min(s, t, n - 1 - s, n - 1 - t) / k;
    const w = THREE.MathUtils.smoothstep(d, 0, blend);
    if (d > blend) { dsum += lid - coarse[q]; dn++; }
    h[q] = coarse[q] + w * (lid - coarse[q]);
  }
  CORE = { i0, j0, nq, k, n, h, meta: L, dz: dsum / dn };
}
// Height of the drawn terrain mesh (2-sample grid, triangles a-c-d and a-d-b), not of the DEM itself:
// roads, cars, trees and lamps sit on what is rendered, so nothing sinks or floats between grid nodes.
function terrainH(lon, lat) {
  if (CORE) { const c = coreAt(lon, lat); if (c === c) return c; }
  const fx = xOfLon(lon) * 64 - DEM_L - 0.5, fy = yOfLat(lat) * 64 - DEM_T - 0.5;
  if (fx < 0 || fy < 0 || fx > 510 || fy > 510) return groundH(lon, lat);
  const i = Math.floor(fx / 2), j = Math.floor(fy / 2), u = fx / 2 - i, v = fy / 2 - j;
  const h = (ii, jj) => { const X = (DEM_L + Math.min(ii * 2, 511) + 0.5) / 64, Y = (DEM_T + Math.min(jj * 2, 511) + 0.5) / 64; return demRaw(X, Y); };
  const ha = h(i, j), hb = h(i + 1, j), hc = h(i, j + 1), hd = h(i + 1, j + 1);
  return v > u ? ha + u * (hd - hc) + v * (hc - ha) : ha + u * (hb - ha) + v * (hd - hb);
}
function groundH(lon, lat) {
  if (!DEM) return 0;
  if (CORE) { const c = coreAt(lon, lat); if (c === c) return c; }
  const fx = xOfLon(lon) * 64 - DEM_L - 0.5, fy = yOfLat(lat) * 64 - DEM_T - 0.5;
  if (fx >= 0 && fx <= 511 && fy >= 0 && fy <= 511) return demRaw(xOfLon(lon), yOfLat(lat));
  return wideH(lon, lat);
}

// ---------- camera model (target on ground, range, heading, tilt) ----------
const cam = { lon: -40, lat: -12, range: 1.9e7, heading: 0, tilt: 0, roll: 0 };
const maxTilt = (range) => 1.42 * (1 - THREE.MathUtils.smoothstep(Math.log10(range), 3.9, 6.4)) + 0.0;
const tmp = { T: new THREE.Vector3(), f: new THREE.Vector3(), p: [0, 0, 0] };
function applyCamera() {
  cam.lat = Math.max(-85, Math.min(85, cam.lat));
  cam.range = Math.max(35, Math.min(4e7, cam.range));
  cam.tilt = Math.max(0, Math.min(maxTilt(cam.range), cam.tilt));
  const fr = frame(cam.lon, cam.lat);
  const T = tmp.T.fromArray(geo(cam.lon, cam.lat, groundH(cam.lon, cam.lat), tmp.p));
  const f = tmp.f.copy(fr.N).multiplyScalar(Math.cos(cam.heading)).addScaledVector(fr.E, Math.sin(cam.heading));
  const ct = Math.cos(cam.tilt), st = Math.sin(cam.tilt);
  camera.position.copy(T).addScaledVector(fr.U, cam.range * ct).addScaledVector(f, -cam.range * st);
  // keep above the ground
  const g = worldToGeo(camera.position.x, camera.position.y, camera.position.z);
  const floor = groundH(g.lon, g.lat) + 12;
  if (g.h < floor) camera.position.addScaledVector(fr.U, floor - g.h);
  camera.up.copy(fr.U).multiplyScalar(st).addScaledVector(f, ct).normalize();
  camera.lookAt(T);
  if (cam.roll) camera.rotateZ(cam.roll);
  const alt = Math.max(g.h, floor);
  camera.near = Math.max(0.5, Math.min(alt * 0.3, cam.range * 0.05));
  camera.far = Math.max(cam.range * 4 + 2 * R, 1e6);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return { alt: Math.max(g.h, floor), g };
}

// ---------- input ----------
let drag = null, user = 0;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  drag = { x: e.clientX, y: e.clientY, rot: e.button === 2 || e.shiftKey || e.ctrlKey, id: e.pointerId };
  stopAnim();
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
  if (drag.rot) { cam.heading -= dx * 0.005; cam.tilt += dy * 0.004; }
  else {
    const m = 2 * Math.tan(camera.fov * D / 2) * cam.range / canvas.clientHeight;
    const ch = Math.cos(cam.heading), sh = Math.sin(cam.heading);
    const k = 1 / Math.max(Math.cos(cam.tilt), 0.35);
    const east = (-dx * ch + dy * sh * k) * m;
    const north = (dx * sh + dy * ch * k) * m;
    const clamp = (v) => Math.max(-2e6, Math.min(2e6, v));
    const mNorth = clamp(north), mEast = clamp(east);
    cam.lat += mNorth / (R * D);
    cam.lon += mEast / (R * D * Math.max(Math.cos(cam.lat * D), 0.05));
    if (cam.lon > 180) cam.lon -= 360; if (cam.lon < -180) cam.lon += 360;
  }
  user = performance.now();
});
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault(); stopAnim();
  cam.range *= Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 120) * 0.0022);
  user = performance.now();
}, { passive: false });
// pinch
const touches = new Map();
canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') touches.set(e.pointerId, [e.clientX, e.clientY]); });
canvas.addEventListener('pointermove', (e) => {
  if (!touches.has(e.pointerId)) return;
  const before = [...touches.values()];
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size === 2) {
    const after = [...touches.values()];
    const d0 = Math.hypot(before[0][0] - before[1][0], before[0][1] - before[1][1]);
    const d1 = Math.hypot(after[0][0] - after[1][0], after[0][1] - after[1][1]);
    if (d0 > 0 && d1 > 0) cam.range *= d0 / d1;
    drag = null;
  }
});
const endTouch = (e) => touches.delete(e.pointerId);
canvas.addEventListener('pointerup', endTouch); canvas.addEventListener('pointercancel', endTouch);

// ---------- animations ----------
let anim = null;
function stopAnim() { anim = null; cam.roll = 0; ['bDive', 'bFly', 'bUp'].forEach((b) => $(b).classList.remove('on')); }
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const angLerp = (a, b, t) => { let d = ((b - a) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI; return a + d * t; };
function flyTo(to, dur, btn) {
  const from = { ...cam };
  anim = { t0: performance.now(), fn: (t) => {
    const p = Math.min(t / dur, 1), e = ease(p);
    // longitude and latitude settle before the last zoom stage, like Google Earth
    const ep = ease(Math.min(p / 0.75, 1));
    cam.lon = from.lon + ((to.lon - from.lon + 540) % 360 - 180) * ep;
    cam.lat = from.lat + (to.lat - from.lat) * ep;
    const lr = Math.log(from.range) + (Math.log(to.range) - Math.log(from.range)) * e;
    cam.range = Math.exp(lr);
    cam.heading = angLerp(from.heading, to.heading, ease(Math.max(0, (p - 0.45) / 0.55)));
    cam.tilt = from.tilt + (to.tilt - from.tilt) * ease(Math.max(0, (p - 0.5) / 0.5));
    return p < 1;
  } };
  if (btn) $(btn).classList.add('on');
}
const PAULISTA_VIEW = { lon: -46.6528, lat: -23.5640, range: 1250, heading: 2.32, tilt: 1.18 };
let AX = null; // Paulista axis
// Drone pose (eye in local metres, absolute height) expressed in the target/range/heading/tilt model.
function droneToCam(x, z, h, heading, pitch, roll) {
  const fx = Math.sin(heading), fz = -Math.cos(heading);
  const g = worldToGeo(x, 0, z), ground = groundH(g.lon, g.lat);
  const dz = Math.max(h - ground, 20), L = dz / Math.max(Math.sin(-pitch), 0.05), hd = L * Math.cos(pitch);
  const tg = worldToGeo(x + fx * hd, 0, z + fz * hd);
  return { lon: tg.lon, lat: tg.lat, range: L, heading, tilt: Math.PI / 2 + pitch, roll };
}
function mixCam(A, B, e) {
  return {
    lon: A.lon + (B.lon - A.lon) * e, lat: A.lat + (B.lat - A.lat) * e,
    range: Math.exp(Math.log(A.range) + (Math.log(B.range) - Math.log(A.range)) * e),
    heading: angLerp(A.heading, B.heading, e), tilt: A.tilt + (B.tilt - A.tilt) * e, roll: (A.roll || 0) + ((B.roll || 0) - (A.roll || 0)) * e,
  };
}
// Flyover: 1) drone drift over Parque Trianon toward MASP, motion law of orbit/paulista.rs::motion
// (24 s period: dolly, tilt, pan and roll), 2) pass along the avenue, 3) swing around MASP, 4) climb.
function flyover() {
  stopAnim();
  $('bFly').classList.add('on');
  const a = AX, d = a.d, n = [-d[1], d[0]]; // n points south-west, away from MASP across the park
  const tri = localXZ(-46.6575, -23.5625), triG = groundH(-46.6575, -23.5625);
  const base = Math.atan2(-n[0], n[1]); // look north-east, across the park to MASP
  const drone = (t) => {
    const phase = t * Math.PI * 2 / 24, turn = Math.sin(phase - 0.44);
    const dolly = 1 - 0.068 * Math.sin(phase);
    const s = -150 + 300 * t / 24;
    const x = tri[0] + n[0] * 185 * dolly + d[0] * s, z = tri[1] + n[1] * 185 * dolly + d[1] * s;
    return droneToCam(x, z, triG + 104 + 5 * Math.sin(phase), base - 0.2 * turn, -0.205 + 0.016 * Math.sin(phase - 1.4), 0.017 + 0.035 * turn);
  };
  const at = (s) => worldToGeo(a.p[0] + d[0] * s, 0, a.p[1] + d[1] * s);
  const bearing = Math.atan2(d[0], -d[1]);
  const s0 = a.s0 + 150, s1 = a.s1 - 150, masp = a.masp;
  const avenue = (p) => {
    const s = s0 + (s1 - s0) * (p * p * (3 - 2 * p) * 0.3 + p * 0.7), g = at(s);
    return { lon: g.lon, lat: g.lat, range: 330 + 60 * Math.sin(p * 6.28), heading: bearing + 0.12 * Math.sin(p * 9.4), tilt: 1.24 + 0.04 * Math.sin(p * 5), roll: 0.02 * Math.sin(p * 9.4) };
  };
  const start = { ...cam, roll: 0 };
  const D0 = 5, D1 = 29, A0 = 33, A1 = 61, M1 = 79, U1 = 87;
  anim = { t0: performance.now(), fn: (t) => {
    let st;
    if (t < D0) st = mixCam(start, drone(0), ease(t / D0));
    else if (t < D1) st = drone(t - D0);
    else if (t < A0) st = mixCam(drone(D1 - D0), avenue(0), ease((t - D1) / (A0 - D1)));
    else if (t < A1) st = avenue((t - A0) / (A1 - A0));
    else if (t < M1) {
      const p = (t - A1) / (M1 - A1), e = ease(Math.min(p * 3, 1)), g = at(s1);
      st = { lon: g.lon + (masp.lon - g.lon) * e, lat: g.lat + (masp.lat - g.lat) * e, range: 330 + 90 * e, heading: bearing + p * Math.PI * 1.8, tilt: 1.24 - 0.12 * e, roll: 0 };
    } else {
      const p = Math.min((t - M1) / (U1 - M1), 1), e = ease(p);
      st = { lon: masp.lon, lat: masp.lat, range: Math.exp(Math.log(420) + (Math.log(2600) - Math.log(420)) * e), heading: bearing + Math.PI * 1.8 + 0.2 * p, tilt: 1.12 - 0.15 * e, roll: 0 };
      if (p >= 1) { Object.assign(cam, st); stopAnim(); return false; }
    }
    Object.assign(cam, st);
    return true;
  } };
}
$('bDive').onclick = () => { stopAnim(); if (cam.range < 2e6) { cam.lon = -38; cam.lat = -10; cam.range = 1.9e7; cam.tilt = 0; cam.heading = 0; } flyTo(PAULISTA_VIEW, 14, 'bDive'); };
$('bUp').onclick = () => { stopAnim(); flyTo({ lon: -44, lat: -16, range: 1.9e7, heading: 0, tilt: 0 }, 11, 'bUp'); };
$('bFly').onclick = () => { if (anim && $('bFly').classList.contains('on')) stopAnim(); else if (AX) flyover(); };

// ---------- sun and controls ----------
let hour = 18.1;
function sunDir(h) {
  const decl = -23.39 * D; // 18 December
  const solar = h + (ORIGIN.lon + 45) / 15 + 3.5 / 60; // UTC-3 clock, equation of time +3.5 min
  const H = (solar - 12) * 15 * D, phi = ORIGIN.lat * D;
  const sinAlt = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(H);
  const alt = Math.asin(sinAlt);
  const az = Math.atan2(-Math.sin(H), Math.tan(decl) * Math.cos(phi) - Math.sin(phi) * Math.cos(H)); // from north, clockwise
  const e = Math.cos(alt) * Math.sin(az), n = Math.cos(alt) * Math.cos(az), u = Math.sin(alt);
  return new THREE.Vector3(e, u, -n).normalize();
}
const fmtH = (h) => `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
$('tod').oninput = (e) => { hour = +e.target.value; $('todv').textContent = fmtH(hour); };
document.querySelectorAll('[data-h]').forEach((b) => b.onclick = () => { hour = +b.dataset.h; $('tod').value = hour; $('todv').textContent = fmtH(hour); });
$('haze').oninput = (e) => U.uHaze.value = +e.target.value;
$('bSrc').onclick = () => { U.uProv.value = 1 - U.uProv.value; $('bSrc').classList.toggle('on'); $('src').classList.toggle('show'); };
let showLabels = true;
$('bLab').onclick = () => { showLabels = !showLabels; $('bLab').classList.toggle('on', showLabels); $('labels').style.display = showLabels ? '' : 'none'; };

// ---------- standard-material patching ----------
const WP = 'vec4 wpf = vec4(transformed,1.);\n#ifdef USE_INSTANCING\nwpf = instanceMatrix*wpf;\n#endif\nvWf = (modelMatrix*wpf).xyz;\n';
function patch(mat, o) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, o.uniforms || {});
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWf;\n' + (o.vHead || ''))
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + WP + (o.vMain || ''));
    const F = s.fragmentShader.replace('#include <common>', '#include <common>\n' + COMMON_F.replace('#include <common>', '').replace('#include <logdepthbuf_pars_fragment>', '') + 'varying vec3 vWf;\n' + (o.fHead || ''));
    s.fragmentShader = F
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + (o.color || ''))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (o.rough || ''))
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (o.normal || ''))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + (o.emit || ''))
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = fogit(gl_FragColor.rgb, vWf);\n#include <tonemapping_fragment>');
  };
  mat.customProgramCacheKey = () => o.key;
  return mat;
}

// ---------- city terrain ----------
function buildTerrain(T) {
  const n = 512, step = 2; // 256 x 256 quads over 18 km, one vertex per two DEM samples
  const m = n / step;
  const pos = new Float32Array((m + 1) * (m + 1) * 3), uvG = new Float32Array((m + 1) * (m + 1) * 2), uvL = new Float32Array((m + 1) * (m + 1) * 2);
  const p = [0, 0, 0];
  let k = 0, lonA = 0, lonB = 0, latA = 0, latB = 0;
  for (let j = 0; j <= m; j++) for (let i = 0; i <= m; i++, k++) {
    const X = (DEM_L + Math.min(i * step, n - 1) + 0.5) / 64, Y = (DEM_T + Math.min(j * step, n - 1) + 0.5) / 64;
    const lon = lonOfX(X), lat = latOfY(Y);
    geo(lon, lat, demRaw(X, Y), p); pos.set(p, k * 3);
    uvG[k * 2] = (X - T.x) / T.w; uvG[k * 2 + 1] = 1 - (Y - T.y) / T.h;
    uvL[k * 2] = (lon - LOCAL[0]) / (LOCAL[2] - LOCAL[0]); uvL[k * 2 + 1] = (lat - LOCAL[1]) / (LOCAL[3] - LOCAL[1]);
    if (k === 0) { lonA = lon; latB = lat; }
    lonB = lon; latA = lat;
  }
  const C = CORE, inCore = (i, j) => C && i >= C.i0 && i < C.i0 + C.nq && j >= C.j0 && j < C.j0 + C.nq;
  const idx = []; 
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { if (inCore(i, j)) continue; const a = j * (m + 1) + i, b = a + 1, c = a + m + 1, d = c + 1; idx.push(a, c, d, a, d, b); }
  let P = pos, UG = uvG, UL = uvL;
  if (C) {
    const n2 = C.n, base = (m + 1) * (m + 1), tot = base + n2 * n2;
    P = new Float32Array(tot * 3); P.set(pos); UG = new Float32Array(tot * 2); UG.set(uvG); UL = new Float32Array(tot * 2); UL.set(uvL);
    for (let t = 0, q = base; t < n2; t++) for (let s = 0; s < n2; s++, q++) {
      const X = (DEM_L + 2 * (C.i0 + s / C.k) + 0.5) / 64, Y = (DEM_T + 2 * (C.j0 + t / C.k) + 0.5) / 64;
      const lon = lonOfX(X), lat = latOfY(Y);
      geo(lon, lat, C.h[t * n2 + s], p); P.set(p, q * 3);
      UG[q * 2] = (X - T.x) / T.w; UG[q * 2 + 1] = 1 - (Y - T.y) / T.h;
      UL[q * 2] = (lon - LOCAL[0]) / (LOCAL[2] - LOCAL[0]); UL[q * 2 + 1] = (lat - LOCAL[1]) / (LOCAL[3] - LOCAL[1]);
    }
    for (let t = 0; t < n2 - 1; t++) for (let s = 0; s < n2 - 1; s++) { const a = base + t * n2 + s, b = a + 1, c = a + n2, d = c + 1; idx.push(a, c, d, a, d, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('aUvG', new THREE.BufferAttribute(UG, 2));
  g.setAttribute('aUvL', new THREE.BufferAttribute(UL, 2));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
  g.computeVertexNormals();
  const mat = patch(new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }), {
    key: 'ground',
    uniforms: { tGround: { value: tex('ground.jpg') }, tLocal: { value: tex('local.jpg') }, tAsph: { value: tex('asphalt_02_Diffuse.jpg', true, true) } },
    vHead: 'attribute vec2 aUvG; attribute vec2 aUvL; varying vec2 vUvG; varying vec2 vUvL; varying vec3 vW;',
    vMain: 'vUvG = aUvG; vUvL = aUvL; vW = (modelMatrix*vec4(transformed,1.)).xyz;',
    fHead: 'uniform sampler2D tGround; uniform sampler2D tLocal; uniform sampler2D tAsph; varying vec2 vUvG; varying vec2 vUvL; varying vec3 vW; float gRoad, gGreen, gWater, gUrban;',
    color: `
      vec3 sat = texture2D(tLocal, vUvL).rgb * 2.0;
      vec3 gm = pow(texture2D(tGround, vUvG).rgb, vec3(0.4545));
      float inG = step(0.,vUvG.x)*step(vUvG.x,1.)*step(0.,vUvG.y)*step(vUvG.y,1.);
      float lum = dot(gm, vec3(0.3,0.59,0.11));
      gRoad = smoothstep(0.66,0.78,lum)*inG;
      gGreen = smoothstep(0.03,0.09, gm.g - max(gm.r,gm.b))*inG;
      gWater = smoothstep(0.04,0.12, gm.b - gm.r)*inG*(1.-gGreen);
      float dt = texture2D(tAsph, vW.xz/7.).r;
      float n1 = vnoise(vW.xz*0.07), n2 = vnoise(vW.xz*0.9);
      vec3 pave = vec3(0.30,0.29,0.27)*(0.75+0.35*dt+0.2*n1);
      vec3 col = mix(sat, pave*mix(vec3(1.),sat*3.0,0.25), 0.8*inG);
      float far = 1.-inG;
      gUrban = far*smoothstep(0.01,0.05, sat.r - sat.g*0.9);
      col = mix(col, vec3(0.045,0.045,0.05)*(0.75+0.5*dt), gRoad);
      col = mix(col, vec3(0.045,0.085,0.03)*(0.6+0.6*n1+0.3*n2), gGreen);
      col = mix(col, vec3(0.015,0.03,0.035), gWater);
      if(uProv>0.5) col = mix(col, inG>0.5 ? vec3(0.25,0.7,0.85) : col, 0.35);
      diffuseColor.rgb = col;`,
    rough: 'roughnessFactor = mix(roughnessFactor, 0.25, gWater);',
    emit: `
      float pool = 0.55+0.45*sin(vW.x*0.21)*sin(vW.z*0.23);
      totalEmissiveRadiance += uNight * (gRoad*vec3(1.,0.55,0.22)*0.22*pool + gUrban*vec3(1.,0.6,0.3)*0.25*(0.3+vnoise(vW.xz*0.02)*vnoise(vW.xz*0.13)*2.));`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return { mesh, hole: [lonA, latA, lonB, latB] };
}

// ---------- buildings ----------
function b64(s) { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
const BMAT = patch(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, flatShading: true }), {
  key: 'bld',
  uniforms: {
    tFac: { value: tex('concrete_tile_facade_Diffuse.jpg', true, true) },
    tFac2: { value: tex('rectangular_facade_tiles_02_Diffuse.jpg', true, true) },
    tFac3: { value: tex('exterior_wall_cladding_02_Diffuse.jpg', true, true) },
    tFac4: { value: tex('brick_wall_001_Diffuse.jpg', true, true) },
  },
  vHead: 'attribute vec4 aFac; varying vec4 vFac; varying vec3 vW;',
  vMain: 'vFac = aFac; vW = (modelMatrix*vec4(transformed,1.)).xyz;',
  fHead: `uniform sampler2D tFac; uniform sampler2D tFac2; uniform sampler2D tFac3; uniform sampler2D tFac4; varying vec4 vFac; varying vec3 vW; float bGlass, bWin, bLit, bShop, bKind, bRefl;
    vec3 pal(float s){
      // Paulista-v2 reference: sand, brick, ochre, salmon, off-white and weathered concrete.
      vec3 c[8]; c[0]=vec3(0.80,0.71,0.57); c[1]=vec3(0.82,0.79,0.72); c[2]=vec3(0.60,0.57,0.52); c[3]=vec3(0.62,0.42,0.32);
      c[4]=vec3(0.74,0.60,0.46); c[5]=vec3(0.76,0.62,0.52); c[6]=vec3(0.46,0.36,0.29); c[7]=vec3(0.72,0.66,0.57);
      int i = int(floor(s*8.)); vec3 r = c[0];
      for(int k=0;k<8;k++) if(k==i) r=c[k];
      return pow(r, vec3(2.2));
    }`,
  color: `
    float code = vFac.w; float H = mod(code, 1000.); float kk = floor(code/1000.);
    float roof = step(10., kk); bKind = mod(kk,10.);
    float seed = vFac.z; float u = vFac.x, v = vFac.y;
    vec3 col; bGlass = 0.; bWin = 0.; bLit = 0.; bShop = 0.; bRefl = 1.;
    if(roof > 0.5){
      // roof finishes: concrete slab, dark bitumen membrane, or red ceramic tiles on low houses
      float rs = fract(seed*31.);
      float g = texture2D(tFac, vW.xz/2.2).r;
      float fine = 0.88 + 0.24*g;
      if(bKind==6.){
        col = pow(vec3(0.60,0.58,0.55), vec3(2.2)) * fine * (0.85 + 0.2*fract(seed*5.));
      } else if(H < 10.5 && rs < 0.42 && (bKind==0. || bKind==5.)){
        vec2 tl = vec2(vW.x*0.9 + vW.z*0.2, vW.z*0.9 - vW.x*0.2)*3.4;
        float rib = 0.75 + 0.25*sin(tl.x*6.283)*0.5 + 0.25*step(0.88, fract(tl.y));
        col = pow(vec3(0.54,0.35,0.27)*(0.8+0.25*fract(seed*7.)), vec3(2.2)) * rib * fine * (0.8 + 0.3*vnoise(vW.xz/3. + seed));
      } else if(rs < 0.35){
        col = pow(vec3(0.24,0.23,0.22), vec3(2.2)) * fine * (0.85 + 0.25*vnoise(vW.xz/4. + seed*9.));
      } else {
        col = pow(vec3(0.56,0.54,0.50)*(0.85+0.2*fract(seed*13.)), vec3(2.2)) * fine;
        col *= 0.86 + 0.16*vnoise(vW.xz/5. + seed*7.);                       // soft water stains
        col *= 1. - 0.18*smoothstep(0.62, 0.7, vnoise(vW.xz/1.8 + seed));   // dark puddle marks
      }
      if(bKind==3.) col = vec3(0.50,0.012,0.006);
    } else if(bKind==6.) { // rooftop plant, reconstruction
      vec3 base6 = H > 0.5 && H < 1.5 ? vec3(0.82,0.81,0.78) : vec3(0.64,0.62,0.58); // condensers (1 m) are white
      col = pow(base6*(0.85+0.2*fract(seed*7.)), vec3(2.2))*(0.82+0.3*texture2D(tFac,vec2(u,v)/2.).r);
      col *= (0.8 + 0.25*vnoise(vec2(u*1.5, v*0.4) + seed)) * (0.8 + 0.2*smoothstep(0., 1., v));
      if(uProv>0.5) col = mix(col, vec3(0.95,0.5,0.15), 0.6);
    } else if(bKind==3.) { // MASP red concrete
      col = vec3(0.55,0.015,0.008)*(0.85+0.2*texture2D(tFac,vec2(u,v)/5.).r);
    } else if(bKind==2.) { // MASP suspended glass body
      float fy = fract(v/3.6), fx = fract(u/1.9);
      bWin = step(0.06,fx)*step(fx,0.94)*step(0.12,fy)*step(fy,0.9);
      col = mix(pow(vec3(0.55,0.55,0.53),vec3(2.2)), vec3(0.03,0.04,0.045), bWin);
      bGlass = bWin; bLit = bWin*0.8;
    } else {
      float fh = 2.85 + fract(seed*13.1)*0.45;
      float cw = 1.2 + fract(seed*7.7)*1.0;
      float style = fract(seed*3.31);
      vec2 c = vec2(u/cw, v/fh); vec2 f = fract(c); vec2 id = floor(c);
      float wx, wy;
      if(style < 0.22){ wx = step(0.05,f.x)*step(f.x,0.95); wy = step(0.08,f.y)*step(f.y,0.93); }
      else if(style < 0.62){ wx = step(0.22,f.x)*step(f.x,0.78); wy = step(0.32,f.y)*step(f.y,0.86); }
      else { wx = 1.; wy = step(0.36,f.y)*step(f.y,0.82); }
      float top = H - 1.0;
      bWin = wx*wy*step(4.2, v)*step(v, top);
      bShop = step(0.4,v)*step(v,3.6)*step(0.08,fract(u/4.5))*step(fract(u/4.5),0.92)*step(9.,H);
      float tsel = fract(seed*5.7);
      vec2 tuv = vec2(u, v)/ (tsel<0.33 ? 4.0 : 7.0);
      float ps = fract(seed*17.3);
      vec3 t = tsel<0.25 ? texture2D(tFac,tuv).rgb : tsel<0.5 ? texture2D(tFac2,tuv).rgb : tsel<0.85 ? texture2D(tFac3,tuv).rgb : texture2D(tFac4, vec2(u,v)/3.).rgb;
      vec3 wall = tsel>=0.85 ? t*1.35*mix(vec3(1.),pal(ps)*1.4,0.35) : pal(ps) * mix(vec3(1.), t*1.6, 0.5);
      float slab = 1. - 0.18*step(fract(v/fh), 0.07)*step(4.2, v);
      wall *= slab;

      // weathering (reconstruction): large stains, rain streaks under each window column, dark plinth, parapet cap
      wall *= 0.84 + 0.22*vnoise(vec2(u, v)/11. + seed*10.);
      float col0 = step(0.18, f.x)*step(f.x, 0.82);
      float streak = vnoise(vec2(u*2.3, v*0.05) + seed*3.) * (0.35 + 0.65*col0*(1.-wy)) ;
      wall *= 1. - 0.22*streak*smoothstep(4., 12., v);
      wall *= 0.62 + 0.38*smoothstep(0., 7., v);
      float cap = step(H - 0.7, v);
      wall = mix(wall, pow(vec3(0.70,0.67,0.62),vec3(2.2))*(0.8+0.3*vnoise(vec2(u*0.7, seed))), cap);
      wall *= 1. - 0.35*step(H - 1.6, v)*(1.-cap);   // drip shadow under the coping
      vec2 pid = style >= 0.62 ? vec2(floor(id.x/5.), id.y) : id; // ribbon windows: blinds per office bay, not per cell
      float hv = h21(id + seed*91.7), hv2 = h21(pid*1.7 + seed*13.3);
      // what is behind each pane: dark room, blinds half down, light curtains, sky reflection
      vec3 room = mix(vec3(0.020,0.022,0.024), vec3(0.06,0.055,0.05), hv);
      float wy0 = style < 0.22 ? 0.08 : style < 0.62 ? 0.32 : 0.36, wy1 = style < 0.22 ? 0.93 : style < 0.62 ? 0.86 : 0.82;
      float py = clamp((f.y - wy0)/(wy1 - wy0), 0., 1.);
      float blind = step(1. - (0.25 + 0.7*hv2), py) * step(0.58, hv2);
      vec3 blindC = pow(mix(vec3(0.78,0.72,0.60), vec3(0.62,0.66,0.66), step(0.8,hv2)), vec3(2.2)) * (0.85 + 0.15*step(0.5, fract(v*9.)));
      vec3 glass = mix(room, blindC*0.55, blind);
      glass = mix(glass, pow(vec3(0.86,0.82,0.72),vec3(2.2))*0.45, step(0.9, hv)*(1.-blind)); // curtains
      if(style < 0.22) glass = mix(glass, vec3(0.05,0.07,0.08), 0.5);
      // reveal: the opening is recessed, its top and one side fall into shadow
      float reveal = smoothstep(0.86, 1.0, py) + 0.5*smoothstep(0.85, 1.0, abs(f.x - 0.5)*2.);
      glass *= 1. - 0.6*reveal*bWin;
      float g = max(bWin, bShop);
      col = mix(wall, glass, g);
      // sills and frames: thin light lines around every opening
      float fx0 = style < 0.22 ? 0.05 : style < 0.62 ? 0.22 : 0.0, fx1 = 1. - fx0;
      float sill = step(abs(f.y - wy0 + 0.02), 0.035) * step(fx0 - 0.03, f.x) * step(f.x, fx1 + 0.03) * step(4.2, v) * step(v, top);
      col = mix(col, pow(vec3(0.80,0.78,0.72),vec3(2.2)), sill);
      float edgeX = min(abs(f.x-fx0), abs(f.x-fx1)), edgeY = min(abs(f.y-wy0), abs(f.y-wy1));
      if(style < 0.62) col = mix(col, pow(vec3(0.74,0.72,0.66),vec3(2.2)), 0.8*step(edgeX*cw, 0.07)*step(wy0,f.y)*step(f.y,wy1)*step(4.2,v)*step(v,top)*step(0.001,fx0));
      // mullion: a vertical bar splits wide openings
      col = mix(col, pow(vec3(0.5,0.5,0.48),vec3(2.2)), bWin*step(abs(f.x-0.5)*cw, 0.035)*step(1.5, cw*(fx1-fx0)));
      float punched = step(0.22, style)*step(style, 0.62);
      float inFacade = step(4.2, v)*step(v, top);
      // pilasters: every few bays a column cladding strip, slightly lighter or darker, full height
      float nb = 3. + floor(fract(seed*5.3)*3.);
      float pil = step(mod(id.x, nb), 0.5) * step(f.x*cw, 0.32) * (1. - step(0.22, 1.-style)*0.) * step(0.22, style);
      col *= mix(1., fract(seed*2.9) > 0.5 ? 1.12 : 0.86, pil*(1.-g));
      // balconies on residential towers: slab edge, railing, shadow under the slab
      float hasBal = punched * step(0.5, fract(seed*9.1)) * step(mod(id.x + floor(fract(seed*4.4)*3.), 3.), 1.5) * inFacade;
      if(hasBal > 0.5){
        float edgeB = step(f.y, 0.07);
        float rail = step(0.07, f.y)*step(f.y, 0.36);
        float shadowB = smoothstep(0.78, 1.0, f.y);
        col *= 1. - 0.45*shadowB;
        vec3 railC = fract(seed*6.1) > 0.5 ? mix(col, vec3(0.06,0.08,0.08), 0.55) : mix(col, pow(vec3(0.30,0.30,0.30),vec3(2.2)), step(0.5, fract(u*7.))*0.8);
        col = mix(col, railC, rail);
        col = mix(col, pow(vec3(0.80,0.78,0.74),vec3(2.2)), edgeB);
      }
      // split air-conditioner boxes under some windows (very common on São Paulo facades)
      float hv3 = h21(id*2.3 + seed*7.1);
      if(punched > 0.5 && hasBal < 0.5 && hv3 < 0.16 && inFacade > 0.5){
        float ac = step(0.36, f.x)*step(f.x, 0.64)*step(0.1, f.y)*step(f.y, 0.27);
        float grille = step(0.5, fract((f.x - 0.36)*cw*9.)) * step(0.13, f.y) * step(f.y, 0.24);
        col = mix(col, pow(vec3(0.84,0.83,0.80),vec3(2.2))*(1. - 0.25*grille), ac);
        col *= 1. - 0.25*step(0.40, f.x)*step(f.x, 0.6)*step(f.y, 0.1)*smoothstep(0., 0.1, f.y); // drip stain
      }
      // per-pane reflection strength and sky gradient for the emissive glass term
      bRefl = (0.55 + 0.9*hv2) * (0.7 + 0.6*py);
      // far away the window grid is below a pixel: blend it to its average so facades do not shimmer
      float pxs = length(fwidth(vec2(u/cw, v/fh)));
      float aa = smoothstep(0.35, 0.8, pxs);
      float winFrac = (fx1 - fx0) * (wy1 - wy0) * inFacade;
      vec3 avg = mix(wall, vec3(0.04,0.045,0.05), winFrac*0.85);
      col = mix(col, avg, aa);
      bWin *= 1. - blind*0.6;
      bGlass = mix(g, winFrac*0.6, aa); bRefl = mix(bRefl, 1., aa);
      bLit = step(hv, 0.28 + 0.2*fract(seed*3.7));
      if(uProv>0.5) col = mix(col, bKind==5. ? vec3(0.95,0.5,0.15) : vec3(0.25,0.7,0.85), 0.55);
    }
    if(uProv>0.5 && roof>0.5) col = mix(col, (bKind==5.||bKind==6.) ? vec3(0.95,0.5,0.15) : vec3(0.25,0.7,0.85), 0.55);
    diffuseColor.rgb = col;`,
  rough: 'roughnessFactor = mix(0.88, 0.12, bGlass);',
  emit: `
    vec3 Vd = normalize(vViewPosition);
    float fres = pow(1.0 - clamp(abs(dot(normal, Vd)),0.,1.), 4.0);
    totalEmissiveRadiance += bGlass * bRefl * uFogCol * (0.08 + 0.9*fres) * (1.-uNight*0.85);
    vec3 warm = mix(vec3(1.0,0.68,0.36), vec3(0.75,0.85,1.0), step(0.72, fract(vFac.z*53.1 + floor(vFac.y/3.2)*0.37)));
    totalEmissiveRadiance += uNight * (bWin*bLit*warm*1.25 + bShop*vec3(1.,0.8,0.55)*1.6);
    if(bKind==3.) totalEmissiveRadiance += uNight*vec3(0.5,0.02,0.01)*0.6;`,
});
const geomBuf = () => ({ pos: [], fac: [], idx: [], n: 0 });
function pushWall(B, a, b, y0, y1, u0, u1, v0, v1, seed, code) {
  // a, b: [lon, lat]; builds a vertical quad with radial walls
  const n = B.n, p = [0, 0, 0];
  for (const [ll, y] of [[a, y0], [b, y0], [b, y1], [a, y1]]) { geo(ll[0], ll[1], y, p); B.pos.push(p[0], p[1], p[2]); }
  B.fac.push(u0, v0, seed, code, u1, v0, seed, code, u1, v1, seed, code, u0, v1, seed, code);
  B.idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  B.n += 4;
}
function addPrism(B, rings, y0, y1, ground, seed, kind, H, par = 0) {
  // rings: arrays of [lon, lat, x, z] (x, z: local metres for orientation)
  // par: parapet height; facade walls rise above the roof slab and a plain inner face closes the band
  const code = kind * 1000 + Math.min(H + par, 999), inner = 6000;
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    let area = 0;
    for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; area += a[2] * b[3] - b[2] * a[3]; }
    const ab = (area > 0) === (r > 0);
    let u = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const len = Math.hypot(b[2] - a[2], b[3] - a[3]);
      if (len < 0.05) continue;
      if (ab) pushWall(B, a, b, y0, y1 + par, u, u + len, y0 - ground, y1 + par - ground, seed, code);
      else pushWall(B, b, a, y0, y1 + par, u + len, u, y0 - ground, y1 + par - ground, seed, code);
      if (par > 0) { // inside of the parapet
        if (ab) pushWall(B, b, a, y1, y1 + par, u + len, u, 0, par, seed, inner);
        else pushWall(B, a, b, y1, y1 + par, u, u + len, 0, par, seed, inner);
      }
      u += len;
    }
  }
  // roof
  const contour = rings[0].map((p) => new THREE.Vector2(p[2], p[3]));
  const holes = rings.slice(1).map((r) => r.map((p) => new THREE.Vector2(p[2], p[3])));
  let tris;
  try { tris = THREE.ShapeUtils.triangulateShape(contour, holes); } catch { return; }
  const all = rings.flat();
  const base = B.n, p = [0, 0, 0];
  for (const q of all) { geo(q[0], q[1], y1, p); B.pos.push(p[0], p[1], p[2]); B.fac.push(q[2], q[3], seed, code + 10000); }
  B.n += all.length;
  for (const t of tris) {
    const [a, b, c] = t, A = all[a], Bp = all[b], C = all[c];
    const cr = (Bp[2] - A[2]) * (C[3] - A[3]) - (Bp[3] - A[3]) * (C[2] - A[2]);
    // y-up with z south: a positive cross in (x,z) means clockwise seen from above
    if (cr < 0) B.idx.push(base + a, base + b, base + c); else B.idx.push(base + a, base + c, base + b);
  }
}
function toGeometry(B) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3));
  g.setAttribute('aFac', new THREE.Float32BufferAttribute(B.fac, 4));
  g.setIndex(B.n > 65535 ? new THREE.Uint32BufferAttribute(B.idx, 1) : new THREE.Uint16BufferAttribute(B.idx, 1));
  g.computeBoundingSphere();
  return g;
}
const tileLL = (T, x, y) => [lonOfX(T.x + x / 4096), latOfY(T.y + y / 4096)];
function localXZ(lon, lat) { return [(lon - ORIGIN.lon) * D * R * cp0, -(lat - ORIGIN.lat) * D * R]; }
// Lift cores, condensers and water tanks on roofs (reconstruction, after mesh/paulista.rs::service_roof).
function boxAt(B, cx, cz, w, d, y0, h, seed) {
  const L = (x, z) => [ORIGIN.lon + x / (R * D * cp0), ORIGIN.lat - z / (R * D), x, z];
  const ring = [L(cx - w / 2, cz - d / 2), L(cx + w / 2, cz - d / 2), L(cx + w / 2, cz + d / 2), L(cx - w / 2, cz + d / 2)];
  addPrism(B, [ring], y0, y0 + h, y0, seed, 6, Math.round(h));
}
function roofPlant(B, ring, top, seed, hi) {
  // Real São Paulo roofs: a lift/stair core with a water tank on top, a few split-system condensers,
  // sometimes an antenna mast. Sizes in metres, kept small against the roof (reconstruction).
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, cx = 0, cz = 0;
  for (const q of ring) { x0 = Math.min(x0, q[2]); x1 = Math.max(x1, q[2]); z0 = Math.min(z0, q[3]); z1 = Math.max(z1, q[3]); cx += q[2]; cz += q[3]; }
  cx /= ring.length; cz /= ring.length;
  const w = x1 - x0, d = z1 - z0, m = Math.min(w, d);
  if (m < 9 || Math.max(w, d) > 120) return;
  const r = (k) => (Math.sin(seed * 91.7 + k * 12.9) * 43758.5453 % 1 + 1) % 1;
  const ox = (r(1) - 0.5) * m * 0.25, oz = (r(2) - 0.5) * m * 0.25;
  const cw = 3.2 + 1.6 * r(3), cd = 4 + 2 * r(4), ch = 2.6 + 0.8 * r(5);
  boxAt(B, cx + ox, cz + oz, cw, cd, top, ch, seed);                        // lift and stair core
  if (r(6) > 0.25) boxAt(B, cx + ox, cz + oz, cw * 0.9, cw * 0.9, top + ch, 1.6 + 0.6 * r(7), seed + 0.37); // water tank
  const nAC = Math.min(6, Math.floor(m / 6) + Math.floor(r(8) * 3));
  for (let k = 0; k < nAC; k++) {
    const ax = cx + (r(10 + k) - 0.5) * (w - 3), az = cz + (r(20 + k) - 0.5) * (d - 3);
    if (Math.abs(ax - cx - ox) < cw / 2 + 0.8 && Math.abs(az - cz - oz) < cd / 2 + 0.8) continue;
    boxAt(B, ax, az, 1.0, 0.8, top, 0.9, seed + 0.71);                         // condenser
  }
  if (hi > 40 && r(9) > 0.55) boxAt(B, cx + ox + cw * 0.3, cz + oz, 0.25, 0.25, top + ch, 6 + 6 * r(11), seed + 0.13); // mast
}
// A lidar roof lower than a part that OSM stacks on top of it (e.g. Edifício Italia: main volume 146.8 m
// by lidar, crown parts from lo=158) would leave that part floating: such bases keep their OSM height.
function lidarVeto(T, dv, lh) {
  const recs = []; let o = 0;
  while (o < dv.byteLength) {
    const lo = dv.getUint16(o, true), nr = dv.getUint16(o + 4, true); o += 6;
    let ring = null;
    for (let r = 0; r < nr; r++) {
      const n = dv.getUint16(o, true); o += 2;
      if (r === 0) { ring = []; for (let i = 0; i < n; i++) ring.push(tileLL(T, dv.getUint16(o + 4 * i, true), dv.getUint16(o + 4 * i + 2, true))); }
      o += 4 * n;
    }
    recs.push({ lo, ring });
  }
  const cell = 0.0005, grid = new Map(), key = (x, y) => x * 100003 + y;
  recs.forEach((r, i) => {
    if (r.lo !== 0 || i >= lh.length || lh[i] === 65535) return;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const [x, y] of r.ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (let gx = Math.floor(x0 / cell); gx <= Math.floor(x1 / cell); gx++) for (let gy = Math.floor(y0 / cell); gy <= Math.floor(y1 / cell); gy++) {
      const k = key(gx, gy); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i);
    }
  });
  const inside = (pt, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c; } return c; };
  let vetoed = 0;
  for (const r of recs) {
    if (r.lo === 0) continue;
    const c = r.ring.reduce((a, q) => [a[0] + q[0] / r.ring.length, a[1] + q[1] / r.ring.length], [0, 0]);
    for (const i of grid.get(key(Math.floor(c[0] / cell), Math.floor(c[1] / cell))) || []) {
      if (lh[i] !== 65535 && lh[i] / 10 < r.lo - 0.5 && inside(c, recs[i].ring)) { lh[i] = 65535; vetoed++; }
    }
  }
  return vetoed;
}
function buildBuildings(J, LH) {
  const T = J.tiles, dv = new DataView(b64(J.buildings.data));
  // lidar-heights.json (PMSP lidar 2017): roof minus surrounding ground per record, decimetres, 65535 = none
  const lh = LH ? new Uint16Array(b64(LH.data)) : null;
  if (lh) lidarVeto(T, dv, lh);
  let rec = 0;
  const B = geomBuf();
  const masp = localXZ(MASP.lon, MASP.lat);
  const stats = { count: 0, low: 0, lidar: 0, masp: [], heights: [] };
  let o = 0;
  while (o < dv.byteLength) {
    const lo = dv.getUint16(o, true), nr = dv.getUint16(o + 4, true), hOSM = dv.getUint16(o + 2, true); o += 6;
    const lv = lh && lo === 0 && rec < lh.length ? lh[rec] : 65535; rec++;
    const rings = [];
    let cx = 0, cz = 0, cn = 0;
    for (let r = 0; r < nr; r++) {
      const n = dv.getUint16(o, true); o += 2;
      const ring = [];
      for (let i = 0; i < n; i++) {
        const [lon, lat] = tileLL(T, dv.getUint16(o, true), dv.getUint16(o + 2, true)); o += 4;
        const [x, z] = localXZ(lon, lat);
        ring.push([lon, lat, x, z]);
        if (r === 0) { cx += x; cz += z; cn++; }
      }
      rings.push(ring);
    }
    cx /= cn; cz /= cn;
    const dM = Math.hypot(cx - masp[0], cz - masp[1]);
    let hi = hOSM;
    let kind = 0;
    if (dM < 60 && hi <= 25 && (lo === 8 || hi === 25 || (lo === 22))) kind = lo === 8 ? 2 : 3;
    if (kind) stats.masp.push({ lo, hi, kind });
    if (lv !== 65535 && !kind) { hi = Math.max(3, Math.round(lv / 10)); stats.lidar++; }
    const [clon, clat] = [rings[0][0][0], rings[0][0][1]];
    const ground = groundH(clon, clat);
    let base = ground;
    if (lo === 0) for (const q of rings[0]) base = Math.min(base, groundH(q[0], q[1]));
    const y0 = lo === 0 ? base - 1.5 : (kind ? ground : ground) + lo;
    const y1 = ground + hi;
    const seed = Math.abs(Math.sin(cx * 0.0317 + cz * 0.0671) * 43758.5453) % 1;
    addPrism(B, rings, y0, y1, ground, seed, kind, hi, !kind && hi >= 6 ? 0.8 + 0.5 * ((seed * 7.3) % 1) : 0);
    if (!kind && hi >= 12 && lo === 0) roofPlant(B, rings[0], y1, seed, hi);
    stats.count++; if (hi <= 9) stats.low++;
    stats.heights.push(hi);
  }
  return { geo: toGeometry(B), stats };
}
function buildRimAndFiller(J, localPixels, roads) {
  const T = J.tiles, v = new Int16Array(b64(J.rim.data));
  const B = geomBuf();
  const rect = (lon0, lat0, lon1, lat1, h, kind, seed) => {
    const [x0, z0] = localXZ(lon0, lat0), [x1, z1] = localXZ(lon1, lat1);
    const ring = [[lon0, lat0, x0, z0], [lon1, lat0, x1, z0], [lon1, lat1, x1, z1], [lon0, lat1, x0, z1]];
    let ground = Infinity;
    for (const q of ring) ground = Math.min(ground, groundH(q[0], q[1]));
    const g0 = groundH((lon0 + lon1) / 2, (lat0 + lat1) / 2);
    addPrism(B, [ring], ground - 2, g0 + h, g0, seed, kind, h);
  };
  let rim = 0;
  for (let i = 0; i < v.length; i += 5) {
    const [a, b] = tileLL(T, v[i], v[i + 1]), [c, d] = tileLL(T, v[i + 2], v[i + 3]);
    if (v[i + 4] < 4) continue;
    rect(a, b, c, d, v[i + 4], 4, (Math.abs(Math.sin(v[i] * 0.013 + v[i + 1] * 0.029)) * 9.7) % 1); rim++;
  }
  // Filler: conditional boxes on urban Sentinel-2 pixels outside the OSM building set (reconstruction).
  // An 8 m occupancy grid keeps them off OSM roads and OSM rim volumes.
  const G = 8, HALF = 9600, NG = (2 * HALF) / G, occ = new Uint8Array(NG * NG);
  const mark = (x0, z0, x1, z1) => {
    const i0 = Math.max(0, Math.floor((Math.min(x0, x1) + HALF) / G)), i1 = Math.min(NG - 1, Math.floor((Math.max(x0, x1) + HALF) / G));
    const j0 = Math.max(0, Math.floor((Math.min(z0, z1) + HALF) / G)), j1 = Math.min(NG - 1, Math.floor((Math.max(z0, z1) + HALF) / G));
    for (let j = j0; j <= j1; j++) occ.fill(1, j * NG + i0, j * NG + i1 + 1);
  };
  const free = (x0, z0, x1, z1) => {
    const i0 = Math.floor((x0 + HALF) / G), i1 = Math.floor((x1 + HALF) / G), j0 = Math.floor((z0 + HALF) / G), j1 = Math.floor((z1 + HALF) / G);
    if (i0 < 0 || j0 < 0 || i1 >= NG || j1 >= NG) return true;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (occ[j * NG + i]) return false;
    return true;
  };
  for (let i = 0; i < v.length; i += 5) {
    const [a, b] = tileLL(T, v[i], v[i + 1]), [c, d] = tileLL(T, v[i + 2], v[i + 3]);
    const [x0, z0] = localXZ(a, b), [x1, z1] = localXZ(c, d);
    mark(x0 - 3, z0 - 3, x1 + 3, z1 + 3);
  }
  for (const rd of roads) for (let i = 0; i + 1 < rd.pts.length; i++) {
    const a = rd.pts[i], b = rd.pts[i + 1], L = Math.hypot(b[2] - a[2], b[3] - a[3]), r = rd.w / 2 + 3;
    for (let t = 0; t <= L; t += 4) { const x = a[2] + (b[2] - a[2]) * t / (L || 1), z = a[3] + (b[3] - a[3]) * t / (L || 1); mark(x - r, z - r, x + r, z + r); }
  }
  const inBin = [lonOfX(T.x), latOfY(T.y + T.h), lonOfX(T.x + T.w), latOfY(T.y)];
  const ring = [lonOfX(T.x - 1), latOfY(T.y + T.h + 1), lonOfX(T.x + T.w + 1), latOfY(T.y - 1)];
  const inside = (g, b) => g.lon > b[0] && g.lon < b[2] && g.lat > b[1] && g.lat < b[3];
  let filler = 0, rnd = 12345;
  const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  const { data, width, height } = localPixels;
  const tryBox = (cx, cz, w, dpt, h) => {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - dpt / 2, z1 = cz + dpt / 2;
    if (!free(x0, z0, x1, z1)) return false;
    mark(x0 - 4, z0 - 4, x1 + 4, z1 + 4);
    const lon0 = ORIGIN.lon + x0 / (R * D * cp0), lon1 = ORIGIN.lon + x1 / (R * D * cp0);
    const lat0 = ORIGIN.lat - z0 / (R * D), lat1 = ORIGIN.lat - z1 / (R * D);
    rect(lon0, lat0, lon1, lat1, Math.round(h), 5, rand());
    filler++;
    return true;
  };
  const urbanAt = (g) => {
    const px = Math.floor((g.lon - LOCAL[0]) / (LOCAL[2] - LOCAL[0]) * width), py = Math.floor((LOCAL[3] - g.lat) / (LOCAL[3] - LOCAL[1]) * height);
    const k = (py * width + px) * 4, cr = data[k], cg = data[k + 1], cb = data[k + 2];
    if (cr + cg + cb < 12) return 0.5; // missing pixel: assume suburb
    return cr > cg * 0.98 && cr > 34 ? 1 : 0;
  };
  // inside the OSM rim ring only large volumes were kept: add low-rise blocks
  for (let z = -HALF; z < HALF; z += 30) for (let x = -HALF; x < HALF; x += 30) {
    const cx = x + rand() * 12, cz = z + rand() * 12;
    const g = worldToGeo(cx, 0, cz);
    if (!inside(g, ring) || inside(g, inBin) || !urbanAt(g) || rand() < 0.25) continue;
    const big = rand() < 0.12;
    tryBox(cx, cz, big ? 18 + rand() * 14 : 9 + rand() * 9, big ? 16 + rand() * 14 : 9 + rand() * 8, big ? 12 + rand() * 30 : 4 + rand() * 7);
  }
  const stepM = 110;
  for (let z = -16000; z <= 16000; z += stepM) for (let x = -16000; x <= 16000; x += stepM) {
    const jx = x + (rand() - 0.5) * stepM * 0.7, jz = z + (rand() - 0.5) * stepM * 0.7;
    const r = Math.hypot(jx, jz);
    if (r > 16000) continue;
    const g = worldToGeo(jx, 0, jz);
    if (inside(g, ring)) continue;
    const u = urbanAt(g);
    if (!u || rand() > (0.95 - r / 32000) * u) continue;
    const tall = rand() < 0.3 * Math.exp(-r / 9000);
    tryBox(jx, jz, 14 + rand() * 30, 14 + rand() * 26, tall ? 30 + rand() * 90 : 6 + rand() * 22);
  }
  return { geo: toGeometry(B), rim, filler };
}

// ---------- roads ----------
function parseRoads(J) {
  const T = J.tiles, dv = new DataView(b64(J.roads.data));
  const out = [];
  let o = 0;
  while (o < dv.byteLength) {
    const n = dv.getUint16(o, true), w = dv.getUint8(o + 2), br = dv.getUint8(o + 3); o += 4;
    const pts = [];
    for (let i = 0; i < n; i++) { const [lon, lat] = tileLL(T, dv.getInt16(o, true), dv.getInt16(o + 2, true)); o += 4; pts.push([lon, lat, ...localXZ(lon, lat)]); }
    out.push({ w, br, pts });
  }
  return out;
}
function buildRoadMesh(roads) {
  const pos = [], att = [], idx = []; let n = 0;
  const p = [0, 0, 0];
  for (const rd of roads) {
    if (rd.w < 4) continue;
    const c = rd.pts[0];
    if (Math.hypot(c[2] + 810, c[3] + 288) > 3300) continue;
    // resample every 6 m (the lidar core mesh is ~6 m)
    const pts = [];
    for (let i = 0; i + 1 < rd.pts.length; i++) {
      const a = rd.pts[i], b = rd.pts[i + 1], L = Math.hypot(b[2] - a[2], b[3] - a[3]), k = Math.max(1, Math.ceil(L / 6));
      for (let s = 0; s < k; s++) { const t = s / k; pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t]); }
    }
    pts.push(rd.pts[rd.pts.length - 1]);
    let along = 0;
    const sw = rd.w >= 6 ? (rd.w >= 14 ? 4 : 3) : 1.5; // sidewalk each side (reconstruction)
    const half = rd.w / 2 + sw;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)];
      let dx = b[2] - a[2], dz = b[3] - a[3]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      if (i > 0) along += Math.hypot(pts[i][2] - pts[i - 1][2], pts[i][3] - pts[i - 1][3]);
      const q = pts[i];
      for (const s of [-1, 1]) {
        const x = q[2] + -dz * half * s, z = q[3] + dx * half * s;
        const lon = ORIGIN.lon + x / (R * D * cp0), lat = ORIGIN.lat - z / (R * D);
        geo(lon, lat, Math.max(terrainH(lon, lat), terrainH(q[0], q[1])) + 0.3, p); pos.push(p[0], p[1], p[2]);
        att.push(along, s, rd.w, sw);
      }
      if (i > 0) idx.push(n - 2, n + 1, n, n - 2, n - 1, n + 1);
      n += 2;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aRoad', new THREE.Float32BufferAttribute(att, 4));
  g.setIndex(new THREE.Uint32BufferAttribute(idx, 1));
  g.computeVertexNormals();
  const mat = patch(new THREE.MeshStandardMaterial({ roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), {
    key: 'road',
    uniforms: { tAsph: { value: tex('asphalt_02_Diffuse.jpg', true, true) } },
    vHead: 'attribute vec4 aRoad; varying vec4 vRoad; varying vec3 vW;',
    vMain: 'vRoad = aRoad; vW = (modelMatrix*vec4(transformed,1.)).xyz;',
    fHead: 'uniform sampler2D tAsph; varying vec4 vRoad; varying vec3 vW; float rMark, rPool;',
    color: `
      // Paulista-v2 streets: mid-grey worn asphalt, light concrete sidewalks with a curb, median on avenues
      float w = vRoad.z, sw = vRoad.w, major = step(10., w);
      float along = vRoad.x, a = (vRoad.y*0.5+0.5)*(w + 2.*sw) - sw;
      float t = texture2D(tAsph, vW.xz/6.).r;
      vec3 col = vec3(0.085,0.085,0.088)*(0.75+0.5*t)*(0.85+0.3*vnoise(vW.xz*0.06));
      float lanes = max(1., floor(w/3.3)); float lw = w/lanes;
      float li = fract(a/lw);
      // wheel tracks: polished lighter bands with a dark oil stripe between them
      float track = exp(-pow((li-0.27)*lw/0.45,2.)) + exp(-pow((li-0.73)*lw/0.45,2.));
      col *= 1. + 0.22*track - 0.25*exp(-pow((li-0.5)*lw/0.35,2.));
      // patch repairs and cracks
      float pr = vnoise(vW.xz/7.);
      col *= mix(1., 0.72, smoothstep(0.66, 0.68, pr));
      col *= 1. - 0.35*smoothstep(0.03, 0., abs(vnoise(vW.xz/2.2) - 0.5))*step(0.5, vnoise(vW.xz/9. + 3.));
      float edge = step(a, 0.25) + step(w-0.25, a);
      float dash = step(fract(along/9.), 0.45);
      float inner = (step(li*lw, 0.08) + step(lw-0.08, li*lw))*dash*step(0.5,a)*step(a,w-0.5);
      float med = major*step(14., w)*step(abs(a - w*0.5), 0.9);
      float centre = (1.-major)*step(abs(a-w*0.5),0.08)*step(fract(along/7.),0.6);
      rMark = clamp(edge*major + inner*major*(1.-med) + centre, 0., 1.) * (0.75 + 0.25*vnoise(vec2(along*0.3, a)));
      vec3 mk = major>0.5 ? vec3(0.62) : vec3(0.62,0.48,0.08);
      col = mix(col, mk, rMark*0.85);
      // central reservation: curbs and planted strip
      if(med > 0.5){ float m = abs(a - w*0.5); col = m > 0.65 ? vec3(0.32,0.31,0.29) : vec3(0.05,0.09,0.03)*(0.7+0.6*vnoise(vW.xz*0.8)); rMark = 0.; }
      // sidewalks: concrete slabs, joints, curb line, grime near the kerb
      float sdw = 1. - step(0., a)*step(a, w);
      if(sdw > 0.5){
        float d = a < 0. ? -a : a - w;
        vec2 sl = vec2(along, d) / 1.25; vec2 jf = abs(fract(sl) - 0.5);
        float joint = step(0.46, max(jf.x, jf.y));
        vec3 conc = vec3(0.30,0.29,0.27) * (0.8 + 0.35*vnoise(vW.xz*0.4)) * (0.9 + 0.2*h21(floor(sl)));
        conc *= 1. - 0.12*joint;
        conc = mix(conc, vec3(0.42,0.41,0.39), step(d, 0.22));          // curb stone
        conc *= mix(0.75, 1., smoothstep(0.2, 0.9, d));                  // gutter grime
        col = conc; rMark = 0.;
      }
      float ph = fract(along/28.);
      rPool = exp(-pow((ph-0.5)*28.,2.)/90.);
      if(uProv>0.5) col = mix(col, vec3(0.25,0.7,0.85), 0.35);
      diffuseColor.rgb = col;`,
    emit: 'totalEmissiveRadiance += uNight*vec3(1.,0.58,0.24)*(0.04+0.32*rPool)*(0.6+0.4*abs(vRoad.y));',
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  return mesh;
}

// Chains of polylines for traffic: join end-to-start with a turn below 35°.
function chains(roads, minW, radius) {
  const key = (p) => `${Math.round(p[2])},${Math.round(p[3])}`;
  const list = roads.filter((r) => r.w >= minW && r.pts.length > 1 && Math.hypot(r.pts[0][2] + 810, r.pts[0][3] + 288) < radius);
  const starts = new Map();
  list.forEach((r, i) => { const k = key(r.pts[0]); if (!starts.has(k)) starts.set(k, []); starts.get(k).push(i); });
  const dir = (a, b) => { const dx = b[2] - a[2], dz = b[3] - a[3], L = Math.hypot(dx, dz) || 1; return [dx / L, dz / L]; };
  const used = new Uint8Array(list.length), out = [];
  const hasPred = new Uint8Array(list.length);
  list.forEach((r) => { const e = r.pts[r.pts.length - 1]; for (const j of starts.get(key(e)) || []) hasPred[j] = 1; });
  const order = [...list.keys()].sort((a, b) => hasPred[a] - hasPred[b]);
  for (const i0 of order) {
    if (used[i0]) continue;
    let i = i0; const pts = []; let w = list[i].w;
    while (i !== -1 && !used[i]) {
      used[i] = 1; const r = list[i];
      pts.push(...(pts.length ? r.pts.slice(1) : r.pts));
      const n = r.pts.length, d0 = dir(r.pts[n - 2], r.pts[n - 1]);
      let best = -1, bd = Math.cos(35 * D);
      for (const j of starts.get(key(r.pts[n - 1])) || []) {
        if (used[j] || Math.abs(list[j].w - w) > 4) continue;
        const d1 = dir(list[j].pts[0], list[j].pts[1]); const c = d0[0] * d1[0] + d0[1] * d1[1];
        if (c > bd) { bd = c; best = j; }
      }
      i = best;
    }
    const cum = [0];
    for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][2] - pts[k - 1][2], pts[k][3] - pts[k - 1][3]));
    if (cum[cum.length - 1] > 120) out.push({ pts, cum, len: cum[cum.length - 1], w });
  }
  return out;
}

// ---------- traffic ----------
function buildTraffic(roads) {
  const ch = chains(roads, 6, 3200);
  // Hatch/sedan silhouette: side profile extruded across the width, four wheels (reconstruction).
  const prof = new THREE.Shape([[-2.2, 0.34], [2.2, 0.34], [2.24, 0.62], [2.12, 0.86], [1.85, 0.95], [0.95, 1.02], [0.28, 1.46], [-0.95, 1.48], [-1.72, 1.08], [-2.18, 0.98], [-2.24, 0.62]].map(([x, y]) => new THREE.Vector2(x, y)));
  const shell = new THREE.ExtrudeGeometry(prof, { depth: 1.62, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.06, bevelSegments: 1, curveSegments: 1 });
  shell.translate(0, 0, -0.81);
  const parts = [shell];
  for (const wx of [-1.38, 1.38]) for (const wz of [-0.8, 0.8]) {
    const w = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 10); w.rotateX(Math.PI / 2); w.translate(wx, 0.33, wz);
    parts.push(w.toNonIndexed());
  }
  const geom = mergeGeometries(parts);
  const busGeom = new THREE.BoxGeometry(12, 2.9, 2.55); busGeom.translate(0, 1.85, 0);
  const cars = [];
  let rnd = 777; const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  // São Paulo fleet colours: mostly white, silver, grey and black (Paulista-v2 shows the same)
  const paints = [[0.88, 0.88, 0.86, 30], [0.70, 0.71, 0.72, 22], [0.45, 0.46, 0.47, 14], [0.05, 0.05, 0.055, 16], [0.24, 0.25, 0.27, 8], [0.42, 0.06, 0.05, 4], [0.08, 0.13, 0.26, 4], [0.66, 0.61, 0.52, 2]];
  const paintTotal = paints.reduce((t, c) => t + c[3], 0);
  const paint = () => { let r = rand() * paintTotal; for (const c of paints) { if ((r -= c[3]) < 0) return c.slice(0, 3); } return paints[0].slice(0, 3); };
  for (const c of ch) {
    const major = c.w >= 10;
    const nearP = Math.hypot(c.pts[0][2] - AX.p[0], c.pts[0][3] - AX.p[1]) < 3000 && Math.abs((c.pts[1][2] - c.pts[0][2]) * AX.d[1] - (c.pts[1][3] - c.pts[0][3]) * AX.d[0]) / (Math.hypot(c.pts[1][2] - c.pts[0][2], c.pts[1][3] - c.pts[0][3]) || 1) < 0.3;
    const lanes = major ? Math.max(2, Math.min(4, Math.floor(c.w / 3.2))) : 2;
    const spacing = major ? (nearP ? 24 : 40) : 80;
    for (let l = 0; l < lanes; l++) {
      const off = major ? (l - (lanes - 1) / 2) * 3.2 : (l === 0 ? c.w / 4 : -c.w / 4);
      const dirn = major ? 1 : (l === 0 ? 1 : -1);
      for (let s = rand() * spacing; s < c.len; s += spacing * (0.6 + rand() * 0.9)) {
        const bus = major && l === lanes - 1 && rand() < 0.12; // buses keep to the kerb lane
        cars.push({ c, s, off, dirn, v: (bus ? 9 : 11 + rand() * 6) * (major ? 1.1 : 0.7), bus, col: bus ? [[0.86, 0.86, 0.84], [0.2, 0.42, 0.62], [0.82, 0.66, 0.16], [0.25, 0.5, 0.3]][Math.floor(rand() * 4)] : paint() });
      }
    }
  }
  const N = Math.min(cars.length, 6000); cars.length = N;
  const carMat = patch(new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.1 }), {
    key: 'car',
    vHead: 'varying vec3 vObj;', vMain: 'vObj = position;',
    fHead: 'varying vec3 vObj; float cGlass;',
    color: `
      float x = vObj.x, y = vObj.y, z = vObj.z; cGlass = 0.;
      // glasshouse: windscreen, side windows, rear screen, with A, B and C pillars
      float house = step(1.0, y)*step(y, 1.43)*step(-1.68, x)*step(x, 0.93);
      float pillar = step(abs(x + 0.38), 0.07) + step(0.86, x)*step(abs(z), 0.72)*0. ;
      if(house > 0.5 && pillar < 0.5){ diffuseColor.rgb = vec3(0.025,0.03,0.035); cGlass = 1.; }
      // tyres and the dark sill
      if(y < 0.66 && abs(abs(x) - 1.38) < 0.36 && abs(z) > 0.66) diffuseColor.rgb = vec3(0.02);
      if(y < 0.4) diffuseColor.rgb *= 0.35;
      // lamps and grille
      float lampY = step(0.68, y)*step(y, 0.86)*step(0.42, abs(z));
      if(x > 2.12 && lampY > 0.5) diffuseColor.rgb = vec3(0.85,0.85,0.8);
      if(x < -2.12 && lampY > 0.5) diffuseColor.rgb = vec3(0.45,0.03,0.02);
      if(x > 2.12 && y < 0.66 && y > 0.42 && abs(z) < 0.5) diffuseColor.rgb = vec3(0.03);
      if(uProv>0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95,0.5,0.15), 0.6);`,
    rough: 'roughnessFactor = mix(roughnessFactor, 0.08, cGlass);',
    emit: `
      vec3 Vd = normalize(vViewPosition);
      float fres = pow(1.0 - clamp(abs(dot(normal, Vd)),0.,1.), 3.0);
      totalEmissiveRadiance += uFogCol * fres * (0.12 + 0.35*cGlass) * (1.-uNight*0.8);   // sky in paint and glass
      float lampE = step(0.68, vObj.y)*step(vObj.y, 0.86)*step(0.42, abs(vObj.z));
      totalEmissiveRadiance += uNight * lampE * (step(2.12, vObj.x)*vec3(1.,0.95,0.8)*4. + step(vObj.x,-2.12)*vec3(1.,0.05,0.02)*3.);`,
  });
  const busMat = patch(new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.05 }), {
    key: 'bus',
    vHead: 'varying vec3 vObj;', vMain: 'vObj = position;',
    fHead: 'varying vec3 vObj; float cGlass;',
    color: `
      cGlass = step(1.75, vObj.y)*step(vObj.y, 2.85)*step(fract((vObj.x+6.)/1.6), 0.9)*step(abs(vObj.x), 5.7);
      if(abs(vObj.x) > 5.95) cGlass = step(1.5, vObj.y)*step(vObj.y, 2.9);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03,0.035,0.04), cGlass);
      diffuseColor.rgb *= vObj.y < 0.75 ? 0.3 : 1.;
      if(vObj.y > 3.25) diffuseColor.rgb = vec3(0.7,0.7,0.68);
      if(uProv>0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95,0.5,0.15), 0.6);`,
    rough: 'roughnessFactor = mix(roughnessFactor, 0.1, cGlass);',
    emit: 'totalEmissiveRadiance += uNight * cGlass * vec3(0.9,0.85,0.7) * 0.5 + uFogCol * cGlass * 0.08 * (1.-uNight);',
  });
  const NB = cars.filter((c) => c.bus).length, NC = N - NB;
  const mesh = new THREE.Group();
  const carMesh = new THREE.InstancedMesh(geom, carMat, Math.max(NC, 1)), busMesh = new THREE.InstancedMesh(busGeom, busMat, Math.max(NB, 1));
  carMesh.count = NC; busMesh.count = NB;
  for (const m of [carMesh, busMesh]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; mesh.add(m); }
  const col = new THREE.Color();
  let ic = 0, ib = 0;
  cars.forEach((car) => { car.k = car.bus ? ib++ : ic++; (car.bus ? busMesh : carMesh).setColorAt(car.k, col.setRGB(...car.col).convertSRGBToLinear()); });
  // light sprites
  const lp = new Float32Array(N * 2 * 3), lc = new Float32Array(N * 2 * 3);
  for (let i = 0; i < N; i++) { lc.set([1, 0.92, 0.75], i * 6); lc.set([1, 0.08, 0.03], i * 6 + 3); }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.BufferAttribute(lp, 3)); lg.setAttribute('color', new THREE.BufferAttribute(lc, 3));
  const lights = new THREE.Points(lg, glowMaterial(2.2)); lights.frustumCulled = false;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const p = [0, 0, 0];
  const place = (car) => {
    const c = car.c; let s = car.s;
    let lo = 0, hi = c.cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c.cum[m] <= s) lo = m; else hi = m; }
    const a = c.pts[lo], b = c.pts[hi], t = (s - c.cum[lo]) / ((c.cum[hi] - c.cum[lo]) || 1);
    let dx = b[2] - a[2], dz = b[3] - a[3]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    const x = a[2] + (b[2] - a[2]) * t - dz * car.off, z = a[3] + (b[3] - a[3]) * t + dx * car.off;
    const lon = ORIGIN.lon + x / (R * D * cp0), lat = ORIGIN.lat - z / (R * D);
    geo(lon, lat, terrainH(lon, lat) + 0.3, p);
    return { p, dx: dx * car.dirn, dz: dz * car.dirn };
  };
  const update = (dt) => {
    const night = U.uNight.value;
    for (let i = 0; i < N; i++) {
      const car = cars[i];
      car.s += car.v * dt * car.dirn;
      if (car.s > car.c.len) car.s -= car.c.len; if (car.s < 0) car.s += car.c.len;
      const edge = Math.min(car.s, car.c.len - car.s);
      const k = Math.min(1, edge / 10);
      const { p, dx, dz } = place(car);
      q.setFromAxisAngle(up, Math.atan2(-dz, dx));
      sc.set(k, k, k);
      m4.compose(pv.set(p[0], p[1], p[2]), q, sc);
      (car.bus ? busMesh : carMesh).setMatrixAt(car.k, m4);
      const L = car.bus ? 5.9 : 2.25;
      lp[i * 6] = p[0] + dx * L; lp[i * 6 + 1] = p[1] + 0.9; lp[i * 6 + 2] = p[2] + dz * L;
      lp[i * 6 + 3] = p[0] - dx * L; lp[i * 6 + 4] = p[1] + 0.9; lp[i * 6 + 5] = p[2] - dz * L;
      if (night < 0.05) { lp[i * 6 + 1] = -1e6; lp[i * 6 + 4] = -1e6; }
    }
    carMesh.instanceMatrix.needsUpdate = true; busMesh.instanceMatrix.needsUpdate = true;
    lg.attributes.position.needsUpdate = true;
    lights.visible = night > 0.05;
  };
  update(0);
  return { mesh, lights, update, count: N, chains: ch.length };
}
function glowMaterial(size) {
  return new THREE.ShaderMaterial({
    uniforms: { ...U, uSize: { value: size } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
    vertexShader: COMMON_V + `uniform float uSize; uniform float uNight; varying vec3 vC; void main(){ vC = color; vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv; gl_PointSize = clamp(uSize*900./-mv.z, 1.5, 26.);
      #include <logdepthbuf_vertex>
      }`,
    fragmentShader: COMMON_F + `varying vec3 vC; void main(){
      #include <logdepthbuf_fragment>
      vec2 d = gl_PointCoord-0.5; float r = length(d); float a = exp(-r*r*22.) * uNight; if(a<0.01) discard; gl_FragColor = vec4(vC*a*1.6, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  });
}
function buildStreetLights(roads) {
  const pts = [], col = [], p = [0, 0, 0];
  for (const rd of roads) {
    if (rd.w < 6) continue;
    for (let i = 0; i + 1 < rd.pts.length; i++) {
      const a = rd.pts[i], b = rd.pts[i + 1];
      if (Math.hypot(a[2] + 810, a[3] + 288) > 3500) continue;
      const L = Math.hypot(b[2] - a[2], b[3] - a[3]); const dx = (b[2] - a[2]) / L, dz = (b[3] - a[3]) / L;
      for (let s = 14; s < L; s += 28) for (const side of [-1, 1]) {
        const x = a[2] + dx * s - dz * (rd.w / 2 + 1) * side, z = a[3] + dz * s + dx * (rd.w / 2 + 1) * side;
        const lon = ORIGIN.lon + x / (R * D * cp0), lat = ORIGIN.lat - z / (R * D);
        geo(lon, lat, terrainH(lon, lat) + 9, p); pts.push(...p); col.push(1, 0.62, 0.28);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.Points(g, glowMaterial(4)); m.frustumCulled = false;
  return { mesh: m, count: pts.length / 3 };
}

// ---------- trees ----------
function crownGeometry(lobes, detail, spread) {
  const parts = [];
  let r = 99; const rand = () => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < lobes; k++) {
    const a = k * 2.39996, ring = k === 0 ? 0 : spread * (0.55 + 0.45 * rand());
    const s = (k === 0 ? 0.78 : 0.5 + 0.22 * rand()) * (lobes > 4 ? 0.92 : 1);
    let g = new THREE.IcosahedronGeometry(s, detail);
    g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) { // lumpy lobes, flattened underside
      const f = 1 + 0.14 * Math.sin(pos.getX(i) * 7.1 + k) * Math.sin(pos.getZ(i) * 6.3 - k) + 0.09 * Math.sin(pos.getY(i) * 11.3 + pos.getX(i) * 5.1 + k * 2.);
      pos.setXYZ(i, pos.getX(i) * f, pos.getY(i) * (pos.getY(i) < 0 ? 0.62 : 1) * f, pos.getZ(i) * f);
    }
    g.translate(Math.cos(a) * ring, 1.45 + (k === 0 ? 0.32 : 0.12 + 0.3 * rand()), Math.sin(a) * ring);
    const c = new Float32Array(pos.count * 3);
    for (let i = 0; i < c.length; i += 3) {
      const y = pos.getY(i / 3);
      const f = (0.72 + 0.4 * rand()) * (0.75 + 0.35 * Math.min(Math.max((y - 1.0) / 1.2, 0), 1)); // darker inside and below
      c[i] = c[i + 1] = c[i + 2] = f;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.computeVertexNormals();
    parts.push(g);
  }
  const trunk = new THREE.CylinderGeometry(0.05, 0.09, 1.3, 5); trunk.translate(0, 0.65, 0);
  trunk.deleteAttribute('uv');
  trunk.setAttribute('color', new THREE.BufferAttribute(new Float32Array(trunk.attributes.position.count * 3).fill(0.35), 3));
  return mergeGeometries(parts.concat([trunk]));
}
function buildTrees(groundPixels, roads, T) {
  const { data, width } = groundPixels;
  const hero = [], list = [];
  let rnd = 4242; const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  const masp = localXZ(MASP.lon, MASP.lat);
  // park pixels of the OSM ground render (4.4 m per pixel)
  for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) {
    const k = (y * width + x) * 4, r = data[k], g = data[k + 1], b = data[k + 2];
    if (!(g - Math.max(r, b) > 14)) continue;
    const X = T.x + (x + rand()) / width * T.w, Y = T.y + (y + rand()) / width * T.h;
    const lon = lonOfX(X), lat = latOfY(Y); const [lx, lz] = localXZ(lon, lat);
    const d = Math.hypot(lx - masp[0], lz - masp[1]);
    if (d < 1100) { if (rand() < 0.09) hero.push([lon, lat, 12 + rand() * 8]); continue; } // broad canopies, Parque Trianon
    if (rand() > (d < 1800 ? 0.28 : 0.12)) continue;
    list.push([lon, lat, 6 + rand() * 7]);
  }
  // street trees along small streets near Paulista
  for (const rd of roads) {
    if (rd.w < 4 || rd.w > 9) continue;
    for (let i = 0; i + 1 < rd.pts.length; i++) {
      const a = rd.pts[i], b = rd.pts[i + 1];
      if (Math.hypot(a[2] - masp[0], a[3] - masp[1]) > 1600) continue;
      const L = Math.hypot(b[2] - a[2], b[3] - a[3]); const dx = (b[2] - a[2]) / L, dz = (b[3] - a[3]) / L;
      for (let s = 6; s < L - 6; s += 11 + rand() * 6) for (const side of [-1, 1]) {
        if (rand() < 0.45) continue;
        const x = a[2] + dx * s - dz * (rd.w / 2 + 2.2) * side, z = a[3] + dz * s + dx * (rd.w / 2 + 2.2) * side;
        list.push([ORIGIN.lon + x / (R * D * cp0), ORIGIN.lat - z / (R * D), 5 + rand() * 5]);
      }
    }
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  patch(mat, { key: 'tree', uniforms: { tLeaf: { value: tex('island_tree_01_leaves_diff.jpg', true, true) } },
    fHead: 'uniform sampler2D tLeaf; float leafL;',
    // leaves and clumps tilt the shading normal (screen-space bump), so crowns stop reading as facets
    normal: 'normal = normalize(normal + vec3(-dFdx(leafL), -dFdy(leafL), 0.) * 3. / (1. + length(vViewPosition)/120.));',
    // leaf clusters (Paulista-v2): triplanar leaf texture in world space, dark gaps between clumps
    color: `
      vec3 lp = vWf / 1.15;
      vec3 bw = abs(normalize(cross(dFdx(vWf), dFdy(vWf)))); bw /= (bw.x + bw.y + bw.z);
      vec3 lf = texture2D(tLeaf, lp.zy).rgb*bw.x + texture2D(tLeaf, lp.xz).rgb*bw.y + texture2D(tLeaf, lp.xy).rgb*bw.z;
      float l = dot(lf, vec3(0.3,0.59,0.11));
      float clump = vnoise(vWf.xz/2.3 + vWf.y*0.4) * vnoise(vWf.zx/0.9 - vWf.y);
      leafL = l + 0.6*clump;
      diffuseColor.rgb *= (0.45 + 1.7*l) * (0.6 + 0.6*smoothstep(0.05, 0.45, clump));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3,0.59,0.11))), 0.15); // less acid green
      if(uProv>0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95,0.5,0.15), 0.6);`,
    // thin leaves let sunlight through: a little forward-scattered light on the shaded side
    emit: 'totalEmissiveRadiance += diffuseColor.rgb * 0.02 * (1.-uNight);' });
  const group = new THREE.Group();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), p = [0, 0, 0];
  const c = new THREE.Color();
  let total = 0;
  for (const [items, geom, cap, wide] of [[hero, crownGeometry(9, 1, 0.8), 3200, 0.62], [list, crownGeometry(4, 1, 0.45), 9000, 0.5]]) {
    const N = Math.min(items.length, cap);
    const mesh = new THREE.InstancedMesh(geom, mat, N);
    for (let i = 0; i < N; i++) {
      const [lon, lat, h] = items[Math.floor(i * items.length / N)];
      geo(lon, lat, terrainH(lon, lat) - 0.2, p);
      q.setFromAxisAngle(up, rand() * 6.28);
      const w = h * (wide + rand() * 0.2);
      m4.compose(pv.set(...p), q, s.set(w, h * 0.55, w));
      mesh.setMatrixAt(i, m4);
      mesh.setColorAt(i, c.setHSL(0.24 + rand() * 0.08, 0.38 + rand() * 0.2, 0.13 + rand() * 0.08));
    }
    mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh); total += N;
  }
  return { mesh: group, count: total };
}

// ---------- labels ----------
const labelEls = [];
function buildLabels() {
  const box = $('labels');
  for (const pl of PLACES) {
    const el = document.createElement('div');
    el.className = 'lab' + (pl.big ? ' big' : '');
    el.innerHTML = pl.n + (pl.s ? `<small>${pl.s}</small>` : '');
    box.appendChild(el);
    labelEls.push({ pl, el, w: null });
  }
}
const pv = new THREE.Vector3();
function updateLabels(alt) {
  if (!showLabels) return;
  const W = canvas.clientWidth, H = canvas.clientHeight, placed = [];
  for (const L of labelEls) {
    const { pl, el } = L;
    const range = cam.range;
    let vis = range > pl.min && range < pl.max;
    if (vis) {
      const h = (pl.h || 0) + groundH(pl.lon, pl.lat) + (range > 1e5 ? 0 : 0);
      pv.fromArray(geo(pl.lon, pl.lat, h));
      // horizon test
      const nrm = pv.clone().sub(EARTH_C).normalize();
      if (nrm.dot(camera.position.clone().sub(pv)) < -10) vis = false;
      pv.project(camera);
      if (pv.z > 1 || Math.abs(pv.x) > 1.1 || Math.abs(pv.y) > 1.1) vis = false;
      if (vis) { el.style.left = ((pv.x + 1) / 2 * W) + 'px'; el.style.top = ((1 - pv.y) / 2 * H) + 'px'; }
    }
    if (vis) { // declutter: earlier places in the list win
      const x = parseFloat(el.style.left), y = parseFloat(el.style.top), w = el.offsetWidth, h = el.offsetHeight;
      for (const r of placed) if (Math.abs(r[0] - x) < (r[2] + w) / 2 && Math.abs(r[1] - (y - h / 2)) < (r[3] + h) / 2) { vis = false; break; }
      if (vis) placed.push([x, y - h / 2, w, h]);
    }
    el.style.opacity = vis ? 1 : 0;
  }
}

// ---------- checks: "Как улучшить Сан-Паулу" ----------
const CHECKS = [];
function setupChecks(ctx) {
  const st = ctx.b.stats;
  const hs = st.heights.slice().sort((a, b) => a - b);
  const share = (f) => (100 * st.heights.filter(f).length / st.heights.length).toFixed(1);
  CHECKS.push(
    { name: 'Высоты зданий', now: `лидар PMSP 2017 для ${st.lidar} из ${st.count}; остальные — OSM`, run: () => {
      const low = share((h) => h <= 9); const med = hs[hs.length >> 1];
      return { s: st.lidar / st.count >= 0.8 ? 'ok' : 'warn', t: `лидар применён к ${st.lidar} из ${st.count} (${(100 * st.lidar / st.count).toFixed(1)}%); медиана ${med} м; ≤ 9 м: ${low}%; выше 60 м: ${share((h) => h > 60)}%` };
    }, todo: 'Проверить выбросы и ступенчатые крыши; у контуров без лидара остаётся OSM.' },
    { name: 'MASP по данным', now: 'контуры и отметки из OSM, цвет условный', run: () => {
      const n = st.masp.length; const sup = st.masp.filter((m) => m.lo === 0).length;
      return { s: n >= 7 && sup === 4 ? 'ok' : 'bad', t: `частей ${n}, опор ${sup} из 4, балок ${st.masp.filter((m) => m.lo === 22).length}` };
    }, todo: 'Пролёт 74 м и подвес корпуса — по чертежам Лины Бо Барди; фото фасада для стекла.' },
    { name: 'Снимок вокруг города', now: 'Sentinel-2, 10 м/пикс, мозаика 2026', run: () => {
      const { data } = ctx.localPx; let miss = 0; for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] < 12) miss++;
      const p = 100 * miss / (data.length / 4);
      return { s: p > 5 ? 'warn' : 'ok', t: `пропусков ${p.toFixed(1)}% (в README ≈12% региональной части)` };
    }, todo: 'Закрыть западную полосу второй сценой 23KLP; для кварталов — ортофото GeoSampa (12 см).' },
    { name: 'Рельеф', now: 'Terrarium z12 + лидар PMSP 2017 в ядре', run: () => {
      const tileM = 40075016.686 * cp0 / 16384; const stp = tileM / 64;
      let mn = 1e9, mx = -1e9; for (let i = 0; i < DEM.length; i++) { mn = Math.min(mn, DEM[i]); mx = Math.max(mx, DEM[i]); }
      if (CORE) {
        const m = CORE.meta;
        return { s: 'ok', t: `ядро ${m.nq}×${m.nq} квадов, шаг ${m.step_m} м, измерено ${(100 * m.measured).toFixed(0)}% узлов; лидар ${m.h_min.toFixed(0)}–${m.h_max.toFixed(0)} м; Terrarium ${stp.toFixed(1)} м` };
      }
      return { s: stp > 10 ? 'warn' : 'ok', t: `шаг ${stp.toFixed(1)} м, высоты ${(mn / 4).toFixed(0)}–${(mx / 4).toFixed(0)} м` };
    }, todo: 'Уклоны улиц и тоннель Паулиста — 9 де Жульо; проверить лидар вне ядра.' },
    { name: 'Деревья', now: 'по зелёным зонам карты и вдоль улиц', run: () => ({ s: 'warn', t: `${ctx.trees.count} деревьев, позиции условны` }), todo: 'Кадастр деревьев GeoSampa (точки, породы, высоты); парк Трианон — сохранившийся атлантический лес.' },
    { name: 'Движение', now: 'модель потока без данных', run: () => ({ s: 'warn', t: `${ctx.traffic.count} машин на ${ctx.traffic.chains} цепочках дорог` }), todo: 'Автобусы — GTFS SPTrans и Olho Vivo в реальном времени; по воскресеньям Паулиста пешеходная.' },
    { name: 'Ночные огни', now: 'VIIRS 2012 на глобусе, окна процедурно', run: () => ({ s: 'warn', t: 'снимку огней 14 лет; окна горят по хэшу' }), todo: 'Black Marble VNP46A2 за 2025–2026; доля освещённых окон по часу из статистики.' },
    { name: 'Вне кольца OSM', now: 'условные коробки по Sentinel-2', run: () => ({ s: 'info', t: `${ctx.rf.filler} коробок-заглушек, ${ctx.rf.rim} объёмов кольца OSM` }), todo: 'Расширить выгрузку OSM до 15 км (около 400 тыс. контуров), убрать заглушки.' },
    { name: 'Скорость кадра', now: 'WebGL, тени 4096²', run: () => ({ s: fpsAvg >= 30 ? 'ok' : 'warn', t: `${fpsAvg.toFixed(0)} кадров/с, ${(renderer.info.render.triangles / 1e6).toFixed(2)} млн треугольников` }), todo: 'LOD по тайлам и инстансинг повторяющихся фасадов.' },
  );
  const tb = $('checks').querySelector('tbody');
  tb.innerHTML = CHECKS.map((c, i) => `<tr><td><b>${c.name}</b></td><td>${c.now}</td><td id="ck${i}"><span class="chip wait">не проверено</span></td><td>${c.todo}</td></tr>`).join('');
}
function runChecks() {
  let ok = 0;
  CHECKS.forEach((c, i) => {
    let r; try { r = c.run(); } catch (e) { r = { s: 'bad', t: 'ошибка: ' + e.message }; }
    const lbl = { ok: '✓ норма', warn: '△ улучшить', bad: '✗ нет', info: 'ℹ учтено' }[r.s];
    if (r.s === 'ok') ok++;
    $('ck' + i).innerHTML = `<span class="chip ${r.s}">${lbl}</span><br><small>${r.t}</small>`;
  });
  $('checkNote').textContent = `в норме ${ok} из ${CHECKS.length}, проверено ${new Date().toLocaleTimeString('ru-RU')}`;
}
$('bCheck').onclick = runChecks;

// ---------- load ----------
async function imagePixels(url) {
  const img = new Image(); img.src = url; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
  return x.getImageData(0, 0, c.width, c.height);
}
let fpsAvg = 60;
const sun = new THREE.DirectionalLight(0xffffff, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0x9fc0ff, 0x4a4036, 0.8);
scene.add(hemi);

async function main() {
  const setL = (t) => $('loading').textContent = t;
  // globe first so something is visible early
  const earth = geoGrid(-180, -90, 180, 90, 256, 128, () => 0, (lon, lat) => [(lon + 180) / 360, (lat + 90) / 180]);
  const tNight = tex('night.jpg');
  const globe = new THREE.Mesh(earth, surfaceMaterial('globe', { tDay: { value: tex('earth.jpg') }, tNight: { value: tNight }, uHole: { value: new THREE.Vector4(...REGION) } }));
  globe.frustumCulled = false;
  scene.add(globe);
  const region = new THREE.Mesh(
    geoGrid(REGION[0], REGION[1], REGION[2], REGION[3], 96, 72, () => 0, (lon, lat) => [(lon - REGION[0]) / 8, (lat - REGION[1]) / 6]),
    surfaceMaterial('region', { tDay: { value: tex('region.jpg') }, tNight: { value: tNight }, uHole: { value: new THREE.Vector4(...LOCAL) } }));
  region.frustumCulled = false;
  scene.add(region);

  setL('Загрузка city.json (3 МБ)…');
  const J = await (await fetch(DATA + 'city.json')).json();
  const T = J.tiles; BIN = T;
  DEM = new Int16Array(b64(J.dem.data));
  DEM_L = T.x * 64 + T.w * 32 - 256; DEM_T = T.y * 64 + T.h * 32 - 256;
  const TJ = await (await fetch(DATA + 'terrain.json')).json();
  WIDE = { local: { ...TJ.local, h: new Int16Array(b64(TJ.local.data)) }, region: { ...TJ.region, h: new Int16Array(b64(TJ.region.data)) } };
  const LJ = await fetch(DATA + 'lidar.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (LJ) initCore(LJ);
  region.geometry.dispose();
  region.geometry = geoGrid(REGION[0], REGION[1], REGION[2], REGION[3], 320, 240, wideH, (lon, lat) => [(lon - REGION[0]) / 8, (lat - REGION[1]) / 6]);
  const [localPx, groundPx] = await Promise.all([imagePixels(DATA + 'local.jpg'), imagePixels(DATA + 'ground.jpg')]);

  setL('Рельеф и снимки…');
  const terrain = buildTerrain(T);
  scene.add(terrain.mesh);
  const local = new THREE.Mesh(
    geoGrid(LOCAL[0], LOCAL[1], LOCAL[2], LOCAL[3], 320, 240, groundH, (lon, lat) => [(lon - LOCAL[0]) / 0.8, (lat - LOCAL[1]) / 0.6]),
    surfaceMaterial('local', { tDay: { value: tex('local.jpg') }, tNight: { value: tNight }, tRegion: { value: region.material.uniforms.tDay.value }, uBox2: { value: new THREE.Vector4(...REGION) }, uHole: { value: new THREE.Vector4(...terrain.hole) } }));
  local.frustumCulled = false;
  scene.add(local);
  await new Promise((r) => setTimeout(r, 0));

  setL('Здания OSM: 36 796 контуров…');
  await new Promise((r) => setTimeout(r, 0));
  const LHJ = await fetch(DATA + 'lidar-heights.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const b = buildBuildings(J, LHJ);
  const bm = new THREE.Mesh(b.geo, BMAT); bm.castShadow = true; bm.receiveShadow = true;
  scene.add(bm);
  const roads = parseRoads(J);
  const rf = buildRimAndFiller(J, localPx, roads);
  const rm = new THREE.Mesh(rf.geo, BMAT); rm.castShadow = true; rm.receiveShadow = true;
  scene.add(rm);

  setL('Дороги, деревья, движение…');
  await new Promise((r) => setTimeout(r, 0));
  scene.add(buildRoadMesh(roads));
  // Paulista axis from wide OSM carriageways near MASP
  {
    const m = localXZ(MASP.lon, MASP.lat), d0 = [0.733, 0.68];
    const pts = [];
    for (const r of roads) if (r.w >= 10) for (let i = 0; i + 1 < r.pts.length; i++) {
      const a = r.pts[i], c = r.pts[i + 1], dx = c[2] - a[2], dz = c[3] - a[3], L = Math.hypot(dx, dz);
      if (L < 5 || Math.abs((dx * d0[0] + dz * d0[1]) / L) < 0.95) continue;
      const mx = (a[2] + c[2]) / 2 - m[0], mz = (a[3] + c[3]) / 2 - m[1];
      const perp = Math.abs(mx * d0[1] - mz * d0[0]), along = mx * d0[0] + mz * d0[1];
      if (perp < 60 && Math.abs(along) < 1700) pts.push([(a[2] + c[2]) / 2, (a[3] + c[3]) / 2, L]);
    }
    let sx = 0, sz = 0, sw = 0; for (const [x, z, w] of pts) { sx += x * w; sz += z * w; sw += w; }
    const p = [sx / sw, sz / sw];
    let s0 = 0, s1 = 0; for (const [x, z] of pts) { const s = (x - p[0]) * d0[0] + (z - p[1]) * d0[1]; s0 = Math.min(s0, s); s1 = Math.max(s1, s); }
    AX = { p, d: d0, s0, s1, masp: MASP, n: pts.length };
  }
  const trees = buildTrees(groundPx, roads, T);
  scene.add(trees.mesh);
  const traffic = buildTraffic(roads);
  scene.add(traffic.mesh, traffic.lights);
  const lamps = buildStreetLights(roads);
  scene.add(lamps.mesh);
  buildLabels();
  setupChecks({ b, rf, trees, traffic, localPx });
  window.__sp = { b: b.stats.count, rim: rf.rim, filler: rf.filler, trees: trees.count, cars: traffic.count, lamps: lamps.count, axis: AX, cam, U, skyMat, renderer };
  $('loading').remove();

  // start in orbit, then dive
  cam.lon = -38; cam.lat = -10; cam.range = 1.9e7;
  if (!location.hash.includes('nofly')) flyTo(PAULISTA_VIEW, 14, 'bDive');
  else Object.assign(cam, PAULISTA_VIEW);
  const h = location.hash.match(/t=([\d.]+)/); if (h) { hour = +h[1]; $('tod').value = hour; $('todv').textContent = fmtH(hour); }

  let last = performance.now(), lastCheck = 0;
  const sunWorld = new THREE.Vector3();
  function frameLoop(now) {
    requestAnimationFrame(frameLoop);
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    fpsAvg = fpsAvg * 0.95 + (1 / Math.max(dt, 1e-3)) * 0.05;
    if (anim && !anim.fn((now - anim.t0) / 1000)) stopAnim();
    const w = canvas.clientWidth, hgt = canvas.clientHeight;
    if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(hgt * renderer.getPixelRatio())) {
      renderer.setSize(w, hgt, false); camera.aspect = w / hgt;
    }
    const { alt, g } = applyCamera();
    // sun, night, fog
    sunWorld.copy(sunDir(hour));
    U.uSun.value.copy(sunWorld);
    const el = Math.asin(sunWorld.y) / D;
    U.uNight.value = 1 - THREE.MathUtils.smoothstep(el, -7, 2);
    U.uSunI.value = 22;
    U.uCamPos.value.copy(camera.position);
    U.uTime.value = now / 1000;
    const haze = U.uHaze.value;
    const mie = (6e-6 + 40e-6 * haze);
    skyMat.uniforms.uMie.value = mie;
    const up = camera.position.clone().sub(EARTH_C).normalize();
    skyMat.uniforms.uUp.value.copy(up);
    skyMat.uniforms.uAlt.value = Math.max(alt, 2);
    const rot = new THREE.Matrix4().extractRotation(camera.matrixWorld);
    skyMat.uniforms.uInvPV.value.copy(rot).multiply(camera.projectionMatrixInverse);
    if (now - lastCheck > 250) {
      lastCheck = now;
      // fog colour: horizon sky perpendicular to the sun, as the shader computes it
      const side = new THREE.Vector3().crossVectors(up, sunWorld); if (side.lengthSq() < 1e-6) side.set(1, 0, 0); side.normalize();
      const dirH = side.clone().addScaledVector(up, 0.14).normalize();
      const dirS = sunWorld.clone().projectOnPlane(up).normalize().multiplyScalar(0.6).add(side.clone().multiplyScalar(0.4)).addScaledVector(up, 0.12).normalize();
      const a1 = atmosCPU(dirH, up, Math.min(Math.max(alt, 2), 3000), sunWorld, mie), a2 = atmosCPU(dirS, up, Math.min(Math.max(alt, 2), 3000), sunWorld, mie);
      const c0 = [0, 1, 2].map((k) => (a1[k] + a2[k]) * 0.5 * 22), lum = 0.3 * c0[0] + 0.55 * c0[1] + 0.15 * c0[2];
      // Paulista-v2 horizon: the boundary-layer haze over São Paulo reads cream, not blue.
      // Mix toward a cream of the same luminance; stronger with denser haze, gone at night.
      const cream = [1.12, 1.0, 0.80], k = Math.min(0.9, 0.6 + 0.45 * U.uHaze.value) * (1 - U.uNight.value);
      const c = c0.map((v, i) => { const w = v * 0.65 + lum * 0.35; return w + (lum * 1.4 * cream[i] - w) * k; });
      const nightTint = [0.012, 0.016, 0.03];
      U.uFogCol.value.setRGB(c[0] + nightTint[0] * U.uNight.value, c[1] + nightTint[1] * U.uNight.value, c[2] + nightTint[2] * U.uNight.value);
      const st = $('status');
      const altTxt = alt > 1e4 ? (alt / 1000).toFixed(0) + ' км' : alt.toFixed(0) + ' м';
      const layer = cam.range > 2e6 ? 'Земля: Solar System Scope' : cam.range > 2.5e5 ? 'Регион: Blue Marble' : cam.range > 3e4 ? 'Sentinel-2 + рельеф' : `OSM-здания + Sentinel-2 + Terrarium${CORE ? ' + лидар 2017' : ''}`;
      st.innerHTML = `высота ${altTxt} · ${Math.abs(cam.lat).toFixed(4)}° ю. ш., ${Math.abs(cam.lon).toFixed(4)}° з. д.<br>${fmtH(hour)} · солнце ${el.toFixed(0)}° · ${layer}<br>${fpsAvg.toFixed(0)} кадр/с`;
    }
    // fog density: dense hazy boundary layer near the ground, nothing from space
    const groundAlt = Math.max(alt - groundH(g.lon, g.lat), 1);
    U.uFogD.value = (2.2e-5 + 9e-5 * haze) * Math.exp(-Math.max(groundAlt - 300, 0) / 3500) * (1 - 0.5 * U.uNight.value);
    // lights
    const day = THREE.MathUtils.smoothstep(el, -4, 8);
    const warm = THREE.MathUtils.smoothstep(el, 0, 25);
    sun.color.setRGB(1, 0.62 + 0.36 * warm, 0.38 + 0.56 * warm);
    sun.intensity = 3.2 * day;
    hemi.intensity = 0.12 + 0.62 * day; // lower fill: shaded facades read dark brown as in Paulista-v2
    hemi.color.copy(U.uFogCol.value).multiplyScalar(1.4).lerp(new THREE.Color(0x9fc0ff), 0.3);
    const T0 = new THREE.Vector3().fromArray(geo(cam.lon, cam.lat, groundH(cam.lon, cam.lat)));
    const sz = Math.min(Math.max(cam.range * 0.9, 250), 2600);
    sun.castShadow = cam.range < 9000 && day > 0.05;
    sun.position.copy(T0).addScaledVector(sunWorld, 4000);
    sun.target.position.copy(T0);
    const sc = sun.shadow.camera; sc.left = -sz; sc.right = sz; sc.top = sz; sc.bottom = -sz; sc.near = 100; sc.far = 9000; sc.updateProjectionMatrix();
    const cityVis = cam.range < 1.5e5;
    bm.visible = rm.visible = cityVis;
    traffic.mesh.visible = trees.mesh.visible = cam.range < 2e4;
    if (cam.range < 2e4) traffic.update(dt);
    lamps.mesh.visible = U.uNight.value > 0.05 && cam.range < 3e4;
    renderer.clear();
    renderer.render(skyScene, skyCam);
    renderer.render(scene, camera);
    updateLabels(alt);
  }
  requestAnimationFrame(frameLoop);
}
main().catch((e) => { console.error(e); $('loading').textContent = 'Ошибка: ' + e.message; });
