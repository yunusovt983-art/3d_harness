// Нью-Йорк 3D: зум от орбиты до улиц, облёты статуи Свободы и Бруклинского моста.
// Данные: рельеф Terrarium (.dem), ортофото NYS ITS, контуры и высоты зданий и вода OpenFreeMap (.bin, ny-water.png), мешь статуи Mint (CC0, ny-liberty.bin).
// Реконструкция: постамент и форт Вуд, Бруклинский мост, окна, волны и пена, небо, патина. Подготовка данных: overview-tools/prep3d.py и prep-newyork.py.
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {Sky} from 'three/addons/objects/Sky.js';
import {toCreasedNormals} from 'three/addons/utils/BufferGeometryUtils.js';
import {sculpt} from './liberty-sculpt.js';

const $ = id => document.getElementById(id);
const R_EARTH = 6371000, Z14 = 40075016.686 / 16384, N14 = 2 ** 14;
const TILES = [4821, 6159, 4, 4];
const LON0 = (TILES[0] + TILES[2] / 2) / N14 * 360 - 180, TY0 = TILES[1] + TILES[3] / 2;
const LAT0 = Math.atan(Math.sinh(Math.PI * (1 - 2 * TY0 / N14))) * 180 / Math.PI;
const MPT = Z14 * Math.cos(LAT0 * Math.PI / 180), W = TILES[2] * MPT, H = TILES[3] * MPT;
const tyOf = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * N14;
const toWorld = (lat, lon) => new THREE.Vector3((lon - LON0) / 360 * N14 * MPT, 0, (tyOf(lat) - TY0) * MPT);
const px = (u, v) => new THREE.Vector3((u / 4096 - .5) * W, 0, (v / 4096 - .5) * H); // пиксели ny.jpg 4096 → метры
const deg = Math.PI / 180, smooth = THREE.MathUtils.smoothstep;

const canvas = $('gl'), reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const renderer = new THREE.WebGLRenderer({canvas, antialias: true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(48, 1, .3, 1e6);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = .08; controls.zoomSpeed = 1.5; controls.minDistance = 12; controls.maxDistance = 3.5e7; controls.screenSpacePanning = false;
const texLoader = new THREE.TextureLoader();

// ---------------------------------------------------------------- свет и небо
const sunDir = new THREE.Vector3(), AZ = 245 * deg;
const sun = new THREE.DirectionalLight(0xfff1dd, 3); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -.0002; sun.shadow.normalBias = .4; sun.shadow.radius = 3;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0x9ec3ff, 0x4a4234, .35); scene.add(hemi);
const sky = new Sky(); sky.scale.setScalar(4.5e5); sky.frustumCulled = false; sky.renderOrder = -10;
sky.material.fragmentShader = 'uniform float uFade;\n' + sky.material.fragmentShader.replace('gl_FragColor = vec4( retColor, 1.0 );', 'gl_FragColor = vec4( retColor, uFade );');
sky.material.uniforms.uFade = {value: 1}; sky.material.transparent = true; scene.add(sky);
const skyEnvScene = new THREE.Scene(), skyEnv = new Sky(); skyEnv.scale.setScalar(50); skyEnvScene.add(skyEnv);
const pmrem = new THREE.PMREMGenerator(renderer); let envRT = null;
function stars() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 1024; const x = c.getContext('2d'); x.fillStyle = '#02030a'; x.fillRect(0, 0, 2048, 1024);
  let s = 7; const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 2600; i++) { const a = .25 + r() * .75; x.fillStyle = `rgba(255,${230 + r() * 25 | 0},${210 + r() * 45 | 0},${a * a})`; x.fillRect(r() * 2048, r() * 1024, r() < .1 ? 2 : 1, r() < .1 ? 2 : 1); }
  const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
scene.background = stars();
const fogDay = new THREE.Color(0xb6c8dc), fogSet = new THREE.Color(0xf0c7a0), fogCol = new THREE.Color();
let elev = 16;
let cloudOn = 1;
const nightU = {value: 0}, lampMats = [], nightLights = [];  // 0 — день, 1 — ночь: окна, фонари, подсветка статуи и моста
function setSun(e) {
  elev = e; const el = e * deg;
  sunDir.set(Math.cos(el) * Math.sin(AZ), Math.sin(el), -Math.cos(el) * Math.cos(AZ)).normalize();
  const low = 1 - smooth(e, 4, 28), warm = new THREE.Color(0xfff6ea).lerp(new THREE.Color(0xff9a52), low), night = 1 - smooth(e, -5, 2);
  nightU.value = night; for (const m of lampMats) m.emissiveIntensity = 4 * night; for (const l of nightLights) l.intensity = l.userData.k * night;
  // ночью основной свет — слабая луна с фиксированного направления
  if (night > 0) { const em = THREE.MathUtils.lerp(Math.max(e, 2), 38, night) * deg; sunDir.set(Math.cos(em) * Math.sin(AZ + 1.2), Math.sin(em), -Math.cos(em) * Math.cos(AZ + 1.2)).normalize(); }
  sun.color.copy(warm).lerp(new THREE.Color(0x7f9bd8), night); sun.intensity = THREE.MathUtils.lerp(1.2 + 2.6 * smooth(e, 1, 20), .22, night); hemi.intensity = THREE.MathUtils.lerp(.55 + .3 * smooth(e, 2, 30), .12, night);
  renderer.toneMappingExposure = THREE.MathUtils.lerp(1.0 + .35 * smooth(e, 2, 25), 1.5, night);
  const realDir = new THREE.Vector3(Math.cos(el) * Math.sin(AZ), Math.sin(el), -Math.cos(el) * Math.cos(AZ));
  for (const s of [sky, skyEnv]) { const u = s.material.uniforms; u.sunPosition.value.copy(realDir); u.turbidity.value = 2 + 6 * low; u.rayleigh.value = 1.1 + 1.6 * low; u.mieCoefficient.value = .004 + .004 * low; u.mieDirectionalG.value = .82; }
  fogCol.copy(fogDay).lerp(fogSet, low).lerp(new THREE.Color(0x0b1224), night);
  envRT?.dispose(); envRT = pmrem.fromScene(skyEnvScene, 0, .1, 100); scene.environment = envRT.texture; scene.environmentIntensity = .9;
  glowMat.uniforms.sunDir.value.copy(realDir); sharedU.sunDir.value.copy(realDir); sharedU.sunObj.value.copy(realDir).applyQuaternion(earthGroup.quaternion.clone().invert());
}

// ---------------------------------------------------------------- шум в шейдерах
const NOISE = /* glsl */`
float h31(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 11.7; a *= .5; } return s; }
`;
// bump без карты: возмущение нормали по производным высоты (метод perturbNormalArb)
const BUMP = /* glsl */`
vec3 bumpNormal(vec3 normal, vec3 vpos, float hgt, float k){
  vec3 sx = dFdx(vpos), sy = dFdy(vpos); float bx = dFdx(hgt), by = dFdy(hgt);
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
  vec3 g = sign(det) * (bx * r1 + by * r2); return normalize(abs(det) * normal - k * g);
}`;

// ---------------------------------------------------------------- материалы
function statueMaterial(maps) {
  // фотографии (общественное достояние и CC0, см. ny-study.md): патина с настоящей одежды статуи и музейная медная маска лица
  const m = new THREE.MeshStandardMaterial({color: 0xffffff, roughness: .6, metalness: .3, envMapIntensity: .55});
  const u = {uPat: {value: maps.pat}, uPatB: {value: maps.patB}, uFace: {value: maps.face}, uNight: nightU};
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj; varying vec3 vObjN; attribute float shade; varying float vShade;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = vec3(position.x, -position.z, position.y); vObjN = vec3(normal.x, -normal.z, normal.y); vShade = shade;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj; varying vec3 vObjN; uniform sampler2D uPat, uPatB, uFace; uniform float uNight; varying float vShade; float gGold; float gH; float gRough;\n' + NOISE + BUMP)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 nO = normalize(vObjN); vec3 wT = pow(abs(nO), vec3(4.)); wT /= (wT.x + wT.y + wT.z);
        vec2 ux = vObj.yz * .055, uy = vObj.xz * .055, uz = vObj.xy * .055;
        vec3 ph = texture2D(uPat, ux).rgb * wT.x + texture2D(uPat, uy).rgb * wT.y + texture2D(uPat, uz).rgb * wT.z;
        float pb = texture2D(uPatB, ux).r * wT.x + texture2D(uPatB, uy).r * wT.y + texture2D(uPatB, uz).r * wT.z;
        vec3 mu = textureLod(uPat, vec2(.5), 10.).rgb;
        float streak = fbm(vObj * vec3(.35, .06, .35)), grain = fbm(vObj * 1.3);
        vec3 pat = mu + (ph - mu) * .62;
        pat *= .82 + .36 * streak;                                     // крупные потёки из шума
        pat = mix(pat, pat * vec3(.62, .55, .46), .35 * smoothstep(.6, .88, fbm(vObj * vec3(1.1, .16, 1.1) + 5.))); // тёмные подтёки меди
        // лицо: проекция фото медной маски вдоль оси лица, только на передней части головы
        vec2 fu = vec2((vObj.x - .44) / 4.9 + .5, (vObj.z - 70.1) / 5.8);
        float fm = 0. * smoothstep(0., .08, fu.x) * smoothstep(1., .92, fu.x) * smoothstep(0., .06, fu.y) * smoothstep(1., .94, fu.y) * smoothstep(.15, .6, nO.y) * step(.2, vObj.y);
        float fh = texture2D(uFace, fu).r;
        pat *= 1. - fm * .55 * smoothstep(.55, .25, fh);
        float fmask = smoothstep(74.3, 75.1, vObj.z) * (1. - smoothstep(78.6, 79.6, vObj.z)) * smoothstep(-.3, .6, vObj.y);
        pat = mix(pat, mu + (ph - mu) * .18, fmask * .85);
        pat *= 1. - clamp(vShade * .9, 0., .8);
        gGold = smoothstep(86.65, 87.1, vObj.z); gH = grain * .22 + pb * .07 * (1. - fmask); gRough = pb;
        diffuseColor.rgb = mix(pat, vec3(.93, .66, .22), gGold);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gGold * vec3(1., .62, .22) * 3.5 * uNight;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(.74 - .3 * gRough, .28, gGold);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(.2 + .15 * streak, 1., gGold);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bumpNormal(normal, -vViewPosition, gH, 1.);');
  };
  return m;
}
function stoneMaterial(color, course = 1.1) {
  const m = new THREE.MeshStandardMaterial({color, roughness: .85, metalness: 0});
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(position, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; float gS;\n' + NOISE + BUMP)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float cy = abs(fract(vWp.y / ${course.toFixed(2)}) - .5), cx = abs(fract((vWp.x + vWp.z) / ${(course * 2).toFixed(2)} + step(.5, fract(vWp.y / ${(course * 2).toFixed(2)})) * .5) - .5);
        float joint = 1. - smoothstep(.0, .035, min(cy * 2. - .94 + .06, 1.) ) ;
        float lines = max(smoothstep(.465, .5, cy), smoothstep(.47, .5, cx) * .8);
        float n = fbm(vWp * .8) * .6 + fbm(vWp * 5.) * .4; gS = n + lines * -.6;
        diffuseColor.rgb *= (.85 + .3 * n) * (1. - .28 * lines);`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bumpNormal(normal, -vViewPosition, gS, .35);');
  };
  return m;
}
function waterMaterial(maskTex) {
  const m = new THREE.MeshStandardMaterial({color: 0x0c2c3c, roughness: .07, metalness: 0, transparent: true, depthWrite: false});
  const u = {uTime: {value: 0}, uMask: {value: maskTex}, uPatch: {value: new THREE.Vector2(W, H)}, uWave: {value: 1}, uRefl: {value: null}, uTexM: {value: new THREE.Matrix4()}, uReflK: {value: 0}};
  m.userData.u = u;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; uniform float uTime, uWave, uReflK; uniform sampler2D uMask, uRefl; uniform mat4 uTexM; uniform vec2 uPatch; float gFoam; vec3 gNw;
      ${NOISE}
      vec2 waveGrad(vec2 p, float t, float dist){ // сумма волн с разными направлениями: градиент высоты
        vec2 g = vec2(0.);
        for (int i = 0; i < 6; i++) { float fi = float(i); float a = fi * 2.399 + .4; vec2 d = vec2(cos(a), sin(a)); float k = .22 * pow(1.55, fi), amp = .11 / pow(1.5, fi);
          g += d * amp * k * (1. - smoothstep(50., 260., dist * k)) * cos(dot(d, p) * k + t * sqrt(9.81 * k) + fi * 1.7); }
        return g; }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec2 wuv = vec2(vW.x / uPatch.x + .5, 1. - (vW.z / uPatch.y + .5)); vec3 wm = texture2D(uMask, wuv).rgb; float shore = wm.g;
        vec3 deep = vec3(.035, .11, .15), shallow = vec3(.12, .29, .30);
        diffuseColor.rgb = mix(shallow, deep, smoothstep(.0, .7, shore));
        float fn = fbm(vec3(vW.xz * .35, uTime * .25)); gFoam = uWave * (1. - smoothstep(.02, .20, shore + (fn - .5) * .22)) * (.55 + .45 * fn);
        gFoam += uWave * smoothstep(.77, .9, fbm(vec3(vW.xz * .18 + uTime * .05, uTime * .1))) * .35;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.93, .96, .97), clamp(gFoam, 0., 1.));
        diffuseColor.a = smoothstep(.2, .65, wm.r);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(.06, .55, clamp(gFoam, 0., 1.));')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float dist = length(vW - cameraPosition); float amp = uWave * (1. - smoothstep(400., 6000., dist));
        vec2 g = waveGrad(vW.xz, uTime, dist) * amp + (vec2(fbm(vec3(vW.xz * 2.2, uTime * .6)), fbm(vec3(vW.xz * 2.2 + 31., uTime * .6))) - .5) * .05 * amp * (1. - smoothstep(30., 200., dist));
        vec3 nw = normalize(vec3(-g.x, 1., -g.y)); gNw = nw; normal = normalize((viewMatrix * vec4(nw, 0.)).xyz);`)
      .replace('#include <opaque_fragment>', `
        { // отражение сцены (плоское зеркало): огни и здания растягиваются по вертикали на волнах
          vec4 rc = uTexM * vec4(vW, 1.); vec2 ruv = rc.xy / rc.w + gNw.xz * (.05 / (1. + dist * .004)); float acc = 0.; vec3 rs = vec3(0.);
          for (int k = -3; k <= 3; k++) { float wgt = exp(-float(k * k) * .25); rs += wgt * texture2D(uRefl, clamp(ruv + vec2(0., float(k) * .006 * (.4 + uWave)), .001, .999)).rgb; acc += wgt; }
          rs /= acc; float nv = clamp(dot(normal, normalize(vViewPosition)), 0., 1.); float fr = .06 + .94 * pow(1. - nv, 4.);
          float inside = smoothstep(0., .04, ruv.x) * smoothstep(1., .96, ruv.x) * smoothstep(0., .04, ruv.y) * smoothstep(1., .96, ruv.y);
          outgoingLight = mix(outgoingLight, rs, clamp(fr * 2., 0., .92) * uReflK * inside * (1. - clamp(gFoam, 0., 1.)));
        }
        #include <opaque_fragment>`);
  };
  return m;
}

// ---------------------------------------------------------------- Земля, дымка атмосферы
const earthGroup = new THREE.Group(); earthGroup.position.y = -R_EARTH - 42; scene.add(earthGroup);
const glowMat = new THREE.ShaderMaterial({transparent: true, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: {sunDir: {value: new THREE.Vector3(0, 1, 0)}, k: {value: 1}},
  vertexShader: 'varying vec3 n; varying vec3 v; varying vec3 wn; void main(){ n = normalize(normalMatrix * normal); wn = normalize(mat3(modelMatrix) * normal); vec4 p = modelViewMatrix * vec4(position, 1.); v = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
  fragmentShader: 'uniform vec3 sunDir; uniform float k; varying vec3 n; varying vec3 v; varying vec3 wn; void main(){ float f = pow(clamp(-dot(n, v), 0., 1.), 2.4); float s = clamp(dot(-wn, sunDir) * .9 + .35, 0., 1.); vec3 c = mix(vec3(.25, .5, 1.), vec3(1., .5, .22), smoothstep(.35, .0, s) * .7 + .0); gl_FragColor = vec4(c * f * (.15 + 1.6 * s) * k, 1.); }'});
const sharedU = {uCloudTex: {value: null}, uCloudT: {value: 0}, uShadow: {value: 1}, sunObj: {value: new THREE.Vector3(0, 1, 0)}, sunDir: {value: new THREE.Vector3(0, 1, 0)}, uNightTex: {value: null}, fogColor: {value: fogCol}, fogDensity: {value: 0}, uNear: {value: 0}};
const plates = [];
// плотность облаков по направлению p (единичный вектор в системе шара): покрытие GFS + шум, общая для оболочки облаков и теней на земле
const CLOUDA = NOISE + `
uniform sampler2D uCloudTex; uniform float uCloudT;
float cloudA(vec3 p){
  vec2 nuv = vec2(fract(atan(p.z, -p.x) / 6.2831853), asin(clamp(p.y, -1., 1.)) / 3.14159265 + .5);
  float cov = texture2D(uCloudTex, vec2(fract(nuv.x + .5), nuv.y), 2.5).r;
  float n1 = fbm(p * 28. + vec3(uCloudT * .0006, 0., 0.)), n2 = fbm(p * 140. + uCloudT * .0012), n3 = fbm(p * 700. + uCloudT * .003);
  float n = n1 * .55 + n2 * .33 + n3 * .12, dens = cov * .9 + (n - .5) * .9;
  return smoothstep(.38, .9, dens) * .88;
}`;
function earthShader(map, plate) {
  return new THREE.ShaderMaterial({uniforms: {map: {value: map}, uFade: {value: 1}, uRim: {value: plate ? 0 : 1}, ...sharedU}, transparent: plate, depthWrite: !plate,
    vertexShader: 'varying vec2 vUv; varying vec3 wn; varying vec3 vN; varying vec3 vV; varying float vD; varying vec3 vO; void main(){ vUv = uv; vO = normal; wn = normalize(mat3(modelMatrix) * normal); vN = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.); vV = normalize(-p.xyz); vD = length(p.xyz); gl_Position = projectionMatrix * p; }',
    fragmentShader: `${CLOUDA}
      uniform sampler2D map, uNightTex; uniform vec3 sunDir, fogColor, sunObj; uniform float uFade, uRim, fogDensity, uNear, uShadow; varying vec2 vUv; varying vec3 wn; varying vec3 vN; varying vec3 vV; varying float vD; varying vec3 vO;
      void main(){ vec3 t = texture2D(map, vUv).rgb; if (uRim < .5 && max(t.r, max(t.g, t.b)) < .006) discard; vec3 c = pow(t, vec3(uRim < .5 ? 1.7 : 2.2)) * (uRim < .5 ? 1.9 : 1.); float d = dot(wn, sunDir);
        float orbit = smoothstep(-.12, .25, d) * (.25 + .9 * max(d, 0.)); float lit = mix(orbit, mix(.05, 1., smoothstep(-.1, .2, d)), uNear) * 1.9;
        float rim = pow(1. - clamp(dot(vN, vV), 0., 1.), 3.); vec3 haze = mix(vec3(.35, .55, 1.), vec3(1., .55, .3), smoothstep(.35, -.05, d)) * rim * (.25 + .8 * smoothstep(-.2, .5, d)) * uRim;
        vec3 vn = normalize(vO); vec2 nuv = vec2(fract(atan(vn.z, -vn.x) / 6.2831853), asin(clamp(vn.y, -1., 1.)) / 3.14159265 + .5);
        vec3 city = pow(texture2D(uNightTex, nuv).rgb, vec3(2.0)) * vec3(1., .78, .5) * 3.4 * smoothstep(.1, -.14, d) * (1. - .85 * uNear);
        float sa = uShadow > 0. ? cloudA(normalize(vn * 6371. + sunObj * (9. / max(d, .12)))) * uShadow : 0.; // тень облака: точка на высоте 9 км вдоль луча к солнцу
        vec3 col = c * lit * (1. - .62 * sa * smoothstep(-.02, .25, d)) + haze + city; col = mix(col, fogColor * .8, 1. - exp(-pow(fogDensity * vD, 2.)));
        gl_FragColor = vec4(pow(col, vec3(1. / 2.2)), uFade); }`});
}
// пластины на шаре: Blue Marble 8°×6° и Sentinel-2 0,8°×0,6° (EPSG:4326, центр −74,013; 40,707), как в regions.py
function plate(map, cx, cy, hw, hh, off, fade) {
  const g = new THREE.SphereGeometry(R_EARTH + off, 128, 96, (cx - hw + 180) * deg, 2 * hw * deg, (90 - (cy + hh)) * deg, 2 * hh * deg);
  const m = new THREE.Mesh(g, earthShader(map, true)); m.renderOrder = off > 200 ? 2 : 1; m.userData.fade = fade; plates.push(m); return m;
}

// ---------------------------------------------------------------- объёмные облака в небе города
// Рэймарчинг слоя 1,5–4,2 км над городом: покрытие берётся из GFS (cloud.png) над Нью-Йорком, форма и движение — шум; свет от Солнца с затуханием в самом облаке.
let volMat = null, volDome = null;
function noiseTexture() {
  const N = 256, d = new Uint8Array(N * N * 4), r = new Float32Array(N * N); let s = 1234567;
  for (let i = 0; i < r.length; i++) r[i] = ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (y * N + x) * 4; d[i] = r[y * N + x] * 255; d[i + 1] = r[((y + 17 + N * 4) % N) * N + ((x + 37 + N * 4) % N)] * 255; d[i + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
function buildVolClouds() {
  volMat = new THREE.ShaderMaterial({transparent: true, depthWrite: false, side: THREE.BackSide, uniforms: {
    uNoise: {value: noiseTexture()}, uSun: {value: new THREE.Vector3(0, 1, 0)}, uSunCol: {value: new THREE.Color(1, 1, 1)}, uAmb: {value: new THREE.Color(.5, .6, .8)}, uFog: {value: fogCol},
    uTime: {value: 0}, uCov: {value: .6}, uVis: {value: 1}, uDay: {value: 1}},
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform sampler2D uNoise; uniform vec3 uSun, uSunCol, uAmb, uFog; uniform float uTime, uCov, uVis, uDay; varying vec3 vW;
      const float H0 = 1500., H1 = 4200.;
      float n3(vec3 x){ vec3 p = floor(x), f = fract(x); f = f * f * (3. - 2. * f); vec2 uv = p.xy + vec2(37., 17.) * p.z + f.xy; vec2 rg = texture2D(uNoise, (uv + .5) / 256.).yx; return mix(rg.x, rg.y, f.z); }
      float fb(vec3 p){ return .55 * n3(p) + .3 * n3(p * 2.07 + 5.) + .15 * n3(p * 4.3 + 9.); }
      float dens(vec3 p, float detail){
        float h = (p.y - H0) / (H1 - H0), prof = smoothstep(0., .14, h) * smoothstep(1., .55, h);
        vec3 q = p / 2400. + vec3(uTime * .010, 0., uTime * .005);
        float n = fb(q), thr = mix(.78, .36, uCov), d = smoothstep(thr, thr + .2, n) * prof;
        d = max(d - .16 * detail * (1. - d) * n3(p / 520. + uTime * .02), 0.);
        return d; }
      float hg(float c, float g){ return (1. - g * g) / pow(1. + g * g - 2. * g * c, 1.5) * .0796; }
      void main(){
        vec3 ro = cameraPosition, rd = normalize(vW - ro);
        if (uVis < .01 || ro.y > H1 - 200.) discard;
        float t0, t1; if (ro.y < H0) { if (rd.y < .03) discard; t0 = (H0 - ro.y) / rd.y; } else { t0 = 0.; if (rd.y < -.03) { gl_FragColor = vec4(0.); return; } }
        t1 = rd.y > .0001 ? (H1 - ro.y) / rd.y : 1e5; t1 = min(t1, t0 + 12000.); if (t0 > 60000. || t1 <= t0) discard;
        const int N = 40; float dt = (t1 - t0) / float(N), j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        float T = 1.; vec3 col = vec3(0.); float cs = dot(rd, uSun), ph = .45 + 1.4 * hg(cs, .55) + .5 * hg(cs, -.2), cumul = 0.;
        for (int i = 0; i < N; i++) {
          float t = t0 + (float(i) + j * .25) * dt; vec3 p = ro + rd * t; float d = dens(p, 1. - smoothstep(1500., 7000., t));
          if (d > .01) {
            float l = 0.; for (int k = 1; k <= 3; k++) l += dens(p + uSun * (float(k) * 220.), 0.);
            float h = clamp((p.y - H0) / (H1 - H0), 0., 1.), sunT = exp(-l * 2.4), ext = d * .0045 * dt;
            vec3 lc = uSunCol * sunT * ph + uAmb * (.35 + .65 * h) * (.6 + .4 * sunT);
            float a = 1. - exp(-ext); col += T * a * lc; T *= 1. - a; cumul += ext;
            if (T < .03) break; }
        }
        float fogK = 1. - exp(-t0 / 24000.); col = mix(col, uFog * (1. - T), fogK * .75);
        float alpha = (1. - T) * uVis; vec3 unp = col / max(1. - T, .001); gl_FragColor = vec4(pow(unp * uDay, vec3(1. / 2.2)), alpha); }`});
  volMat.premultipliedAlpha = false;
  volDome = new THREE.Mesh(new THREE.SphereGeometry(4.4e5, 64, 32), volMat); volDome.renderOrder = -9; volDome.frustumCulled = false; return volDome;
}
let cloudMat = null;
function buildClouds(tex) {
  // реальная облачность GFS (TCDC, 0,25°) задаёт покрытие; детали и движение — шум по направлению
  sharedU.uCloudTex.value = tex;
  cloudMat = new THREE.ShaderMaterial({uniforms: {uCloudTex: sharedU.uCloudTex, uCloudT: sharedU.uCloudT, sunDir: sharedU.sunDir, uAlt: {value: 0}, uOn: {value: 1}}, transparent: true, depthWrite: false,
    vertexShader: 'varying vec3 vO; varying vec3 wn; void main(){ vO = normal; wn = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `${CLOUDA}
      uniform vec3 sunDir; uniform float uAlt, uOn; varying vec3 vO; varying vec3 wn;
      void main(){
        vec3 p = normalize(vO); float a = cloudA(p), n2 = fbm(p * 140.), n3 = fbm(p * 700.);
        float d = dot(wn, sunDir), lit = smoothstep(-.12, .2, d) * (.3 + .85 * max(d, 0.));
        vec3 col = vec3(lit * 1.0 + .012) * vec3(.97, .99, 1.) * (.82 + .3 * n3 + .3 * (n2 - .5)) * (1. - .25 * smoothstep(.55, .9, a));
        col = mix(col, col * vec3(1., .6, .38), smoothstep(.28, 0., d) * smoothstep(-.12, 0., d));
        gl_FragColor = vec4(pow(col, vec3(1. / 2.2)), a * uOn * smoothstep(9500., 30000., uAlt)); }`});
  const m = new THREE.Mesh(new THREE.SphereGeometry(R_EARTH + 9000, 256, 128), cloudMat); m.renderOrder = 3; m.frustumCulled = false; return m;
}
async function buildEarth(map) {
  sharedU.uNightTex.value = await texLoader.loadAsync('city-data/newyork/night.jpg'); sharedU.uNightTex.value.colorSpace = THREE.SRGBColorSpace; sharedU.uNightTex.value.anisotropy = 8;
  const earth = new THREE.Mesh(new THREE.SphereGeometry(R_EARTH, 192, 96), earthShader(map, false)); earthGroup.add(earth);
  const [reg, loc] = await Promise.all(['overview-img/ny-region.jpg', 'overview-img/ny-local.jpg'].map(u => texLoader.loadAsync(u)));
  for (const t of [reg, loc]) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; }
  earthGroup.add(plate(reg, -74.013, 40.707, 4, 3, 100, alt => 1 - smooth(alt, 1.2e6, 4e6)), plate(loc, -74.013, 40.707, .4, .3, 300, alt => 1 - smooth(alt, 1.2e5, 6e5)));
  const cloudTex = await texLoader.loadAsync('city-data/newyork/cloud.png'); cloudTex.wrapS = THREE.RepeatWrapping; cloudTex.anisotropy = 8; earthGroup.add(buildClouds(cloudTex));
  const glow = new THREE.Mesh(new THREE.SphereGeometry(R_EARTH + 130000, 128, 64), glowMat); glow.frustumCulled = false; earthGroup.add(glow);
  // город под камерой: единичный вектор точки в системе SphereGeometry, север в -Z
  const llv = (la, lo) => { const p = (lo + 180) * deg, f = la * deg; return new THREE.Vector3(-Math.cos(p) * Math.cos(f), Math.sin(f), Math.sin(p) * Math.cos(f)); };
  const p = llv(LAT0, LON0), q1 = new THREE.Quaternion().setFromUnitVectors(p, new THREE.Vector3(0, 1, 0));
  const nrm = llv(LAT0 + .01, LON0).sub(p).normalize().applyQuaternion(q1); nrm.y = 0; nrm.normalize();
  earthGroup.quaternion.copy(new THREE.Quaternion().setFromUnitVectors(nrm, new THREE.Vector3(0, 0, -1)).multiply(q1));
}

// ---------------------------------------------------------------- данные города
async function unz(b64) {
  const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
let terrainH = null, DW = 0, DH = 0, orthoTex = null;
function heightAt(x, z) {
  if (!terrainH) return 0; const fx = THREE.MathUtils.clamp((x / W + .5) * (DW - 1), 0, DW - 1.001), fz = THREE.MathUtils.clamp((z / H + .5) * (DH - 1), 0, DH - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, g = (ii, jj) => terrainH[jj * DW + ii];
  return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b;
}
const towers = [px(3333, 1435), px(3508, 1613)];
async function buildCity() {
  const [json, tex, maskTex] = await Promise.all([fetch('overview-models/city-ny.json').then(r => r.json()), texLoader.loadAsync('overview-img/city3d-ny.jpg'), texLoader.loadAsync('city-data/newyork/water.png')]);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 16; orthoTex = tex; maskTex.anisotropy = 4; maskTex.minFilter = THREE.LinearMipmapLinearFilter;
  const dem = new Int16Array(await unz(json.dem)); DW = json.demW; DH = json.demH; terrainH = Float32Array.from(dem, v => v * .25);
  // вода: ниже уровня моря там, где OSM говорит «вода», иначе DEM у берега поднимается над плоскостью воды
  const mc = document.createElement('canvas'); mc.width = mc.height = 2048; const mx = mc.getContext('2d', {willReadFrequently: true}); mx.drawImage(maskTex.image, 0, 0); const md = mx.getImageData(0, 0, 2048, 2048).data; waterMaskData = md;
  const isWater = (i, j) => md[(Math.min(2047, Math.round(j / (DH - 1) * 2047)) * 2048 + Math.min(2047, Math.round(i / (DW - 1) * 2047))) * 4] > 128;
  for (let j = 0; j < DH; j++) for (let i = 0; i < DW; i++) { const k = j * DW + i; terrainH[k] = isWater(i, j) ? -2 : Math.max(terrainH[k], 0); }
  const pos = new Float32Array(DW * DH * 3), uv = new Float32Array(DW * DH * 2), idx = [];
  for (let j = 0; j < DH; j++) for (let i = 0; i < DW; i++) { const k = j * DW + i; pos.set([(i / (DW - 1) - .5) * W, terrainH[k], (j / (DH - 1) - .5) * H], k * 3); uv.set([i / (DW - 1), 1 - j / (DH - 1)], k * 2); if (i < DW - 1 && j < DH - 1) idx.push(k, k + DW, k + 1, k + 1, k + DW, k + DW + 1); }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); tg.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); tg.setIndex(idx); tg.computeVertexNormals();
  const terrain = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({map: tex, roughness: .95, metalness: 0})); terrain.receiveShadow = true;
  const skirt = [], P = (i, j) => [pos[(j * DW + i) * 3], pos[(j * DW + i) * 3 + 1], pos[(j * DW + i) * 3 + 2]];
  const edge = (n, p, flip) => { for (let t = 0; t < n - 1; t++) { const a = p(t), b = p(t + 1), a0 = [a[0], -42, a[2]], b0 = [b[0], -42, b[2]]; for (const v of (flip ? [a, b, b0, a, b0, a0] : [b, a, a0, b, a0, b0])) skirt.push(...v); } };
  edge(DW, t => P(t, 0), true); edge(DW, t => P(t, DH - 1), false); edge(DH, t => P(0, t), false); edge(DH, t => P(DW - 1, t), true);
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(skirt, 3)); sg.computeVertexNormals();
  const skirtMesh = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({color: 0x1b1a17, roughness: 1, side: THREE.DoubleSide}));
  // здания: контуры и высоты .bin; крыши берут цвет с ортофото, на стенах условные этажи и окна
  const raw = new DataView(await unz(json.bld)); let o = 0, nb = 0;
  const P3 = [], UV = [], COL = [], WALL = [];
  const gx = i => raw.getUint16(i, true) / 4096 * MPT - W / 2, gz = i => raw.getUint16(i + 2, true) / 4096 * MPT - H / 2;
  const hash = n => { n = Math.imul(n ^ n >>> 15, 0x2c1b3c6d); n = Math.imul(n ^ n >>> 12, 0x297a2d39); return ((n ^ n >>> 15) >>> 0) / 4294967296; };
  const pv = (x, y, z, wall, sh) => { P3.push(x, y, z); UV.push(x / W + .5, 1 - (z / H + .5)); const c = Math.round(255 * sh); COL.push(c, c, c); WALL.push(wall); };
  while (o < raw.byteLength) {
    const lo = raw.getUint16(o, true), hi = raw.getUint16(o + 2, true), ne = raw.getUint16(o + 4, true), nt = raw.getUint16(o + 6, true); o += 8;
    const e0 = o, t0 = o + ne * 8; o = t0 + nt * 12;
    const base = Math.max(0, ne ? heightAt(gx(e0), gz(e0)) : nt ? heightAt(gx(t0), gz(t0)) : 0), y0 = base + lo, y1 = base + hi, tone = .8 + .2 * hash(nb++);
    const fx = ne ? gx(e0) : nt ? gx(t0) : 1e9, fz = ne ? gz(e0) : nt ? gz(t0) : 1e9; if (Math.hypot(fx - STATUE.x, fz - STATUE.z) < 80 || towers.some(t => Math.hypot(fx - t.x, fz - t.z) < 40)) continue; // статую и пилоны моста строим сами
    for (let e = 0; e < ne; e++) { const a = e0 + e * 8, ax = gx(a), az = gz(a), bx = gx(a + 4), bz = gz(a + 4); pv(ax, y0, az, 1, tone * .8); pv(bx, y0, bz, 1, tone * .8); pv(bx, y1, bz, 1, tone * .8); pv(ax, y0, az, 1, tone * .8); pv(bx, y1, bz, 1, tone * .8); pv(ax, y1, az, 1, tone * .8); }
    for (let t = 0; t < nt; t++) { const a = t0 + t * 12; for (let k = 0; k < 3; k++) pv(gx(a + k * 4), y1, gz(a + k * 4), 0, tone); }
  }
  const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(P3, 3)); bg.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  bg.setAttribute('color', new THREE.Uint8BufferAttribute(COL, 3, true)); bg.setAttribute('wall', new THREE.Uint8BufferAttribute(WALL, 1)); bg.computeVertexNormals();
  const bm = new THREE.MeshStandardMaterial({map: tex, vertexColors: true, roughness: .8, metalness: 0, side: THREE.DoubleSide, shadowSide: THREE.FrontSide});
  bm.onBeforeCompile = s => {
    s.uniforms.uNight = nightU;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float wall; varying float vWall; varying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWall = wall; vP = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWall; varying vec3 vP; uniform float uNight;').replace('#include <map_fragment>', `#include <map_fragment>
      float fl = abs(fract(vP.y / 3.6) - .5), cl = abs(fract((vP.x + vP.z) / 2.8) - .5);
      float win = (1. - smoothstep(.13, .21, fl)) * (1. - smoothstep(.26, .34, cl));
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb * .8, vec3(.20, .27, .34), .65 * win), vWall);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .18, vWall * win * .8);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec2 cid = vec2(floor((vP.x + vP.z) / 2.8), floor(vP.y / 3.6)); float lit = step(.52, fract(sin(dot(cid, vec2(12.9898, 78.233))) * 43758.5453));
        totalEmissiveRadiance += vec3(1., .78, .45) * 2.2 * uNight * win * vWall * lit;`);
  };
  const buildings = new THREE.Mesh(bg, bm); buildings.castShadow = true; buildings.receiveShadow = true;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(W, H), waterMaterial(maskTex)); water.rotation.x = -Math.PI / 2; water.position.y = .25; water.renderOrder = 1; water.receiveShadow = false;
  const g = new THREE.Group(); g.add(terrain, skirtMesh, buildings, water); g.userData = {water, nb};
  return g;
}

// ---------------------------------------------------------------- статуя Свободы
const STATUE = toWorld(40.68925, -74.0445);
async function buildStatue() {
  const j = await fetch('city-data/newyork/liberty.json').then(r => r.json()), f = new Float32Array(await unz(j.data));
  // порт portrait.rs: плиссе, пояс и лицо по Studio; затем в систему three (X, Y вверх, Z), порядок вершин меняем, чтобы сохранить обход
  const sc = sculpt(f), nt = sc.pos.length / 9, p = new Float32Array(sc.pos.length), sh = new Float32Array(nt * 3);
  // ось y исходной меши смотрит на север: (x, y, z) → (X, Y, Z) = (x, z, −y) — поворот без отражения, лицо смотрит на юг (+Z)
  for (let t = 0; t < nt * 3; t++) { p[t * 3] = sc.pos[t * 3]; p[t * 3 + 1] = sc.pos[t * 3 + 2]; p[t * 3 + 2] = -sc.pos[t * 3 + 1]; sh[t] = sc.shade[t]; }
  let geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(p, 3)); geo.setAttribute('shade', new THREE.BufferAttribute(sh, 1));
  geo = toCreasedNormals(geo, 1.1);
  const [pat, patB, face] = await Promise.all(['patina.jpg', 'patina-bump.png', 'patina-bump.png'].map(n => texLoader.loadAsync('city-data/newyork/' + n)));
  pat.colorSpace = THREE.SRGBColorSpace; for (const t of [pat, patB]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; } face.wrapS = face.wrapT = THREE.ClampToEdgeWrapping;
  const mat = statueMaterial({pat, patB, face}); const fig = new THREE.Mesh(geo, mat); fig.castShadow = fig.receiveShadow = true;
    const grp = new THREE.Group();
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + .6, sp = new THREE.SpotLight(0xffe0b0, 0, 0, .3, .6, 2); sp.userData.k = 16000; sp.position.set(Math.sin(a) * 40, 7, Math.cos(a) * 40); sp.target.position.set(0, 62, 0); grp.add(sp, sp.target); nightLights.push(sp); }
  fig.position.y = 46.4 - (22 + 31.5 * .75); fig.rotation.y = Math.PI / 4; grp.add(fig); // лицом на юго-восток, как у настоящей статуи
  // постамент: ступенчатые плиты по размерам Studio и открытым данным (47 м с основанием), форт Вуд — звезда из 11 лучей
  const stone = stoneMaterial(0xa89c8a), cap = stoneMaterial(0xb8ac9a, .55);
  for (const [w, z, h] of [[37, 6, 2], [32, 8, 1.4], [28, 9.4, 1.8], [25, 11.2, 1.8], [23, 13, 1.2], [21, 14.2, 1.2], [19, 15.4, 1.6], [18, 17, 11], [18.9, 28, 1], [16, 29, 9], [19, 38, 1.3], [20, 39.3, .85], [14.6, 40.15, 5.35]]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), h > 1.3 ? stone : cap); b.position.y = z + h / 2; b.castShadow = b.receiveShadow = true; grp.add(b);
  }
  const top = new THREE.Mesh(new THREE.BoxGeometry(15.6, .91, 15.6), new THREE.MeshStandardMaterial({color: 0x5f9a86, roughness: .6, metalness: .35})); top.position.y = 45.5 + .45; grp.add(top);
  // колоннада и ниши: простые вертикальные грани на четырёх сторонах
  const colMat = stoneMaterial(0xd2c3ab, .8);
  for (let side = 0; side < 4; side++) for (let c = 0; c < 4; c++) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(1.1, 9, 1.2), colMat); const a = side * Math.PI / 2;
    const x = (c - 1.5) * 3.55, z = 8.32; col.position.set(x * Math.cos(a) + z * Math.sin(a), 29 + 4.5, -x * Math.sin(a) + z * Math.cos(a)); col.rotation.y = a; col.castShadow = true; grp.add(col);
  }
  const capTex = orthoTex.clone(); capTex.needsUpdate = true; capTex.wrapS = capTex.wrapT = THREE.ClampToEdgeWrapping; capTex.repeat.set(1 / W, 1 / H); capTex.offset.set(STATUE.x / W + .5, 1 - (STATUE.z / H + .5));
  const capMat = new THREE.MeshStandardMaterial({map: capTex, roughness: .95});
  const star = new THREE.Shape(); for (let i = 0; i < 44; i++) { const r = i % 4 === 0 ? 58 : 43, a = i / 44 * Math.PI * 2; i ? star.lineTo(r * Math.sin(a), r * Math.cos(a)) : star.moveTo(r * Math.sin(a), r * Math.cos(a)); }
  const fort = new THREE.Mesh(new THREE.ExtrudeGeometry(star, {depth: 8, bevelEnabled: false}), [capMat, stoneMaterial(0x8b8171, 1.4)]);
  fort.rotation.x = -Math.PI / 2; fort.position.y = -2; fort.receiveShadow = fort.castShadow = true; grp.add(fort);
  return grp;
}

// ---------------------------------------------------------------- Бруклинский мост (реконструкция)
function graniteMaterial(color, bh = 1.15, bw = 2.6) {
  // тёсаный гранит: ряды блоков со смещением швов, свой тон каждого блока, потёки от дождя и копоть
  const m = new THREE.MeshStandardMaterial({color, roughness: .9, metalness: 0});
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(position, 1.)).xyz; vWn = normalize(mat3(modelMatrix) * normal);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; varying vec3 vWn; float gG;\n' + NOISE + BUMP + `
      float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float row = floor(vWp.y / ${bh.toFixed(2)}), along = (abs(vWn.x) > abs(vWn.z) ? vWp.z : vWp.x) + (abs(vWn.y) > .7 ? vWp.z * 0. : 0.);
        float cx = along / ${bw.toFixed(2)} + hh(vec2(row, 3.)) * 7.;
        vec2 id = vec2(floor(cx), row); float tone = hh(id);
        vec2 f = vec2(fract(cx), fract(vWp.y / ${bh.toFixed(2)}));
        float edge = min(min(f.x * ${bw.toFixed(2)}, (1. - f.x) * ${bw.toFixed(2)}), min(f.y * ${bh.toFixed(2)}, (1. - f.y) * ${bh.toFixed(2)}));
        float joint = 1. - smoothstep(.015, .09, edge);
        float stain = fbm(vec3(along * .35, vWp.y * .025, 2.)) , soot = smoothstep(.45, .8, fbm(vWp * .09));
        float side = 1. - smoothstep(.55, .9, abs(vWn.y));
        diffuseColor.rgb *= (.72 + .5 * tone) * (1. - .55 * joint) * (1. - .35 * stain * side) * (1. - .3 * soot) * (.92 + .16 * fbm(vWp * 3.));
        gG = joint * -.05 + tone * .03 + fbm(vWp * 4.) * .03;`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bumpNormal(normal, -vViewPosition, gG, 1.);');
  };
  return m;
}
let waterMaskData = null;
const isWaterAt = (x, z) => { if (!waterMaskData) return false; const i = Math.min(2047, Math.max(0, Math.floor((x / W + .5) * 2048))), j = Math.min(2047, Math.max(0, Math.floor((z / H + .5) * 2048))); return waterMaskData[(j * 2048 + i) * 4] > 128; };
function buildBridge() {
  const M = px(3333, 1435), B = px(3508, 1613), axis = B.clone().sub(M), Lm = axis.length(); axis.normalize();
  const perp = new THREE.Vector3(-axis.z, 0, axis.x), ang = Math.atan2(axis.x, axis.z), at = (u, v, y) => M.clone().addScaledVector(axis, u).addScaledVector(perp, v).setY(y);
  const g = new THREE.Group(), hold = new THREE.Group(); hold.position.copy(M); hold.rotation.y = ang; g.add(hold); // локально: z вдоль моста (u), x поперёк (−v), y вверх
  const L = (u, v, y) => new THREE.Vector3(-v, y, u);
  const granite = graniteMaterial(0x9a9387), graniteDark = graniteMaterial(0x7d776c, 1.6, 3.2);
  const steel = new THREE.MeshStandardMaterial({color: 0x4b4741, roughness: .55, metalness: .75}), cableM = new THREE.MeshStandardMaterial({color: 0x5a554c, roughness: .45, metalness: .8});
  const asphalt = new THREE.MeshStandardMaterial({color: 0x2a2a2b, roughness: .95}), wood = new THREE.MeshStandardMaterial({color: 0x7b5a3a, roughness: .85}), paint = new THREE.MeshStandardMaterial({color: 0xe6e3d6, roughness: .8});
  const LAND = 286, TOP = 83;
  const deckY = u => u < 0 ? 43 - 15 * Math.min(1, -u / LAND) : u > Lm ? 43 - 15 * Math.min(1, (u - Lm) / LAND) : 41.5 + 1.5 * Math.pow((u - Lm / 2) / (Lm / 2), 2);
  const cableY = u => { if (u >= 0 && u <= Lm) return 43.5 + (TOP - 43.5) * Math.pow((u - Lm / 2) / (Lm / 2), 2); const s = u < 0 ? Math.min(1, -u / LAND) : Math.min(1, (u - Lm) / LAND); return 36 + (TOP - 36) * Math.pow(1 - s, 1.7); };
  // пилоны: две стрельчатые арки внизу, две малые вверху, уступ и венчающий карниз
  const arch = (c, w, y0, ys, yp) => { const h = new THREE.Path(); h.moveTo(c - w / 2, y0); h.lineTo(c - w / 2, ys); h.quadraticCurveTo(c - w / 2 + .5, ys + (yp - ys) * .72, c, yp); h.quadraticCurveTo(c + w / 2 - .5, ys + (yp - ys) * .72, c + w / 2, ys); h.lineTo(c + w / 2, y0); h.closePath(); return h; };
  const face = new THREE.Shape(); face.moveTo(-21.5, 0); face.lineTo(21.5, 0); face.lineTo(19.5, 46); face.lineTo(18.2, 46); face.lineTo(17.4, 82); face.lineTo(-17.4, 82); face.lineTo(-18.2, 46); face.lineTo(-19.5, 46); face.closePath();
  for (const c of [-10.5, 10.5]) { face.holes.push(arch(c, 11.5, 0, 33, 56)); face.holes.push(arch(c, 6.2, 63, 72, 80.5)); }
  const towerGeo = new THREE.ExtrudeGeometry(face, {depth: 15, bevelEnabled: false});
  for (const u of [0, Lm]) {
    const t = new THREE.Mesh(towerGeo, granite); t.position.set(0, -2, u - 7.5); t.castShadow = t.receiveShadow = true; hold.add(t);
    const add = (w, h, d, x, y, z, mat = granite) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; hold.add(b); return b; };
    add(41.2, 2, 16.6, 0, 44.8, u); add(37, 2.4, 16.6, 0, 82.2, u); add(34, 1, 15.6, 0, 83.9, u, graniteDark); // карнизы
    add(52, 12, 24, 0, -4, u, graniteDark); // фундамент в воде
    for (const v of [-13.3, -4.2, 4.2, 13.3]) add(3, 1.5, 6, v, 84.8, u, steel); // сёдла кабелей
  }
  // береговые массивы с арочным цоколем
  for (const u of [-LAND - 14, Lm + LAND + 14]) { add_anchor(u); }
  function add_anchor(u) {
    const a = new THREE.Mesh(new THREE.BoxGeometry(40, 34, 36), granite); a.position.set(0, 15, u); a.castShadow = a.receiveShadow = true; hold.add(a);
    const c = new THREE.Mesh(new THREE.BoxGeometry(42, 2, 38), graniteDark); c.position.set(0, 32.5, u); c.castShadow = true; hold.add(c);
  }
  // опоры подходов: только на суше
  const L0 = LAND - 12;
  for (let u = -L0; u <= Lm + L0; u += 26) { if (u > -20 && u < Lm + 20) continue; const w = at(u, 0, 0); if (isWaterAt(w.x, w.z)) continue; const h = Math.max(4, deckY(u) - 1.5); const p = new THREE.Mesh(new THREE.BoxGeometry(20, h, 4), graniteDark); p.position.set(0, h / 2, u); p.castShadow = p.receiveShadow = true; hold.add(p); const cp = new THREE.Mesh(new THREE.BoxGeometry(22, 1.2, 5.4), granite); cp.position.set(0, h, u); hold.add(cp); }
  // мелкие элементы
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 8), box = new THREE.BoxGeometry(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  const inst = (geo, mat, list, shadow = true) => { const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = shadow; im.receiveShadow = true; im.frustumCulled = false; hold.add(im); return im; };
  const bar = (a, b, r) => { const d = b.clone().sub(a), len = d.length(); return new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(.5), new THREE.Quaternion().setFromUnitVectors(up, d.normalize()), new THREE.Vector3(r, len, r)); };
  const cables = [], hangers = [], stays = [], truss = [], slabs = [], prom = [], posts = [], lines = [], rails = [];
  const us = []; for (let u = -LAND; u <= Lm + LAND; u += 6) us.push(u);
  const pitch = u => -Math.atan((deckY(u + 3) - deckY(u - 3)) / 6);
  const qx = a => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a);
  for (let i = 0; i < us.length - 1; i++) {
    const u = us[i] + 3, q = qx(pitch(u)), y = deckY(u);
    slabs.push(new THREE.Matrix4().compose(L(u, 0, y - .55), q, new THREE.Vector3(26, 1.1, 6.15)));
    prom.push(new THREE.Matrix4().compose(L(u, 0, y + 4.85), q, new THREE.Vector3(4.6, .3, 6.15)));
    for (const sd of [-1, 1]) { rails.push(bar(L(us[i], sd * 2.3, deckY(us[i]) + 5.9), L(us[i + 1], sd * 2.3, deckY(us[i + 1]) + 5.9), .04)); rails.push(bar(L(us[i], sd * 2.3, deckY(us[i]) + 5.4), L(us[i + 1], sd * 2.3, deckY(us[i + 1]) + 5.4), .03)); posts.push(bar(L(u, sd * 2.3, y + 5), L(u, sd * 2.3, y + 6), .05)); }
    if (i % 2 === 0) for (const sd of [-1, 1]) for (const lv of [5.95, 8.85]) lines.push(new THREE.Matrix4().compose(L(u, sd * lv, y + .02), q, new THREE.Vector3(.16, .03, 2.6)));
    if (i % 3 === 0) for (const sd of [-1, 1]) posts.push(bar(L(u, sd * 2.2, y - .1), L(u, sd * 2.2, y + 4.7), .22)); // стойки пешеходной галереи
    for (const sd of [-1, 1]) {
      const v = sd * 12.6, a = L(us[i], v, deckY(us[i]) + 4.8), b = L(us[i + 1], v, deckY(us[i + 1]) + 4.8), a0 = L(us[i], v, deckY(us[i]) - .1), b0 = L(us[i + 1], v, deckY(us[i + 1]) - .1);
      truss.push(bar(a, b, .28), bar(a0, b0, .28), bar(a0, b, .1), bar(a, b0, .1), bar(a0, a, .1));
    }
    for (const [v, vd] of [[13.3, 12.6], [4.2, 3.2]]) for (const sd of [-1, 1]) {
      cables.push(bar(L(us[i], sd * v, cableY(us[i])), L(us[i + 1], sd * v, cableY(us[i + 1])), .22));
      const uh = us[i]; if (Math.abs(uh) > 3 && Math.abs(uh - Lm) > 3) for (const k of [0, 1]) { const uu = uh + k * 3; hangers.push(bar(L(uu, sd * v, cableY(uu)), L(uu, sd * vd, deckY(uu) + (vd < 5 ? 4.9 : 4.8)), .035)); }
    }
  }
  for (const [tu, dir] of [[0, 1], [0, -1], [Lm, 1], [Lm, -1]]) for (let k = 1; k <= 30; k++) { const u = tu + dir * k * 9; if (u < -LAND || u > Lm + LAND) continue; for (const sd of [-1, 1]) { stays.push(bar(L(tu, sd * 13.3, TOP - 1), L(u, sd * 12.6, deckY(u) + 4.8), .045)); stays.push(bar(L(tu, sd * 4.2, TOP - 1), L(u, sd * 3.2, deckY(u) + 4.9), .04)); } }
  inst(box, asphalt, slabs); inst(box, wood, prom); inst(box, paint, lines, false); inst(cyl, cableM, cables); inst(cyl, steel, hangers, false); inst(cyl, cableM, stays, false); inst(cyl, steel, truss); inst(cyl, steel, rails, false); inst(cyl, steel, posts, false);
  // машины: общая InstancedMesh, ездят по шести полосам
  const N = 84, carGeo = new THREE.BoxGeometry(1.9, 1.45, 4.5), cars = new THREE.InstancedMesh(carGeo, new THREE.MeshStandardMaterial({color: 0xffffff, roughness: .35, metalness: .5}), N);
  const palette = [0xb3b6b8, 0x1d1f22, 0xc9c9c5, 0x7a1f1f, 0xd8b43a, 0x2b4a6e, 0x9aa3a8].map(c => new THREE.Color(c)), span = Lm + 2 * LAND, lanes = [4.5, 7.4, 10.3], cs = [];
  let seed = 11; const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < N; i++) { const sd = i % 2 ? 1 : -1, lane = lanes[Math.floor(rnd() * 3)]; cs.push({u: -LAND + rnd() * span, v: sd * lane, dir: -sd, sp: 8 + rnd() * 6}); cars.setColorAt(i, palette[Math.floor(rnd() * palette.length)]); }
  cars.castShadow = true; cars.frustumCulled = false; hold.add(cars);
  const m4 = new THREE.Matrix4(), sc = new THREE.Vector3(1, 1, 1);
  // ночь: фонари вдоль кабелей и фермы, прожекторы на пилонах, фары и стоп-сигналы
  const lampMat = new THREE.MeshStandardMaterial({color: 0x222222, emissive: 0xffd9a0, emissiveIntensity: 0}); lampMats.push(lampMat);
  const lampList = []; for (let u = -LAND + 10; u < Lm + LAND; u += 24) for (const sd of [-1, 1]) { lampList.push(new THREE.Matrix4().compose(L(u, sd * 12.6, deckY(u) + 5.5), new THREE.Quaternion(), new THREE.Vector3(.5, .5, .5))); if (u > 0 && u < Lm) lampList.push(new THREE.Matrix4().compose(L(u, sd * 13.3, cableY(u) - .6), new THREE.Quaternion(), new THREE.Vector3(.45, .45, .45))); }
  inst(new THREE.SphereGeometry(1, 8, 6), lampMat, lampList, false);
  for (const u of [0, Lm]) for (const sd of [-1, 1]) { const sp = new THREE.SpotLight(0xffd9a8, 0, 0, .3, .7, 2); sp.userData.k = 40000; sp.position.copy(L(u, 0, 5)).add(new THREE.Vector3(sd * 22, 0, 0)); sp.target.position.copy(L(u, 0, 62)); hold.add(sp, sp.target); nightLights.push(sp); }
  const headM = new THREE.MeshStandardMaterial({color: 0x111111, emissive: 0xfff2cc, emissiveIntensity: 0}), tailM = new THREE.MeshStandardMaterial({color: 0x111111, emissive: 0xff2a1a, emissiveIntensity: 0}); lampMats.push(headM, tailM);
  const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, .2, .15), headM, N), tails = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, .2, .15), tailM, N); heads.frustumCulled = tails.frustumCulled = false; hold.add(heads, tails);
  const tick = t => { for (let i = 0; i < N; i++) { const c = cs[i]; let u = c.u + c.dir * c.sp * t; u = ((u + LAND) % span + span) % span - LAND; m4.compose(L(u, c.v, deckY(u) + .85), qx(pitch(u)), sc); cars.setMatrixAt(i, m4);
    m4.compose(L(u + c.dir * 2.27, c.v, deckY(u) + .95), qx(pitch(u)), sc); heads.setMatrixAt(i, m4); m4.compose(L(u - c.dir * 2.27, c.v, deckY(u) + .95), qx(pitch(u)), sc); tails.setMatrixAt(i, m4); }
    cars.instanceMatrix.needsUpdate = heads.instanceMatrix.needsUpdate = tails.instanceMatrix.needsUpdate = true; };
  tick(0);
  g.userData = {M, B, axis, perp, Lm, at, deckY, cableY, tick};
  return g;
}

// ---------------------------------------------------------------- перелёты
// отражение: виртуальная камера под водой (как three Reflector), всё ниже уровня воды отсекается
const reflRT = new THREE.WebGLRenderTarget(512, 512, {type: THREE.HalfFloatType}), vCam = new THREE.PerspectiveCamera(), reflClip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -.25)], texM = new THREE.Matrix4();
const WY = .25, rN = new THREE.Vector3(0, 1, 0), rP = new THREE.Vector3(0, WY, 0), tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpC = new THREE.Vector3(), rotM = new THREE.Matrix4();
function renderReflection(water) {
  const cp = tmpA.setFromMatrixPosition(camera.matrixWorld); if (cp.y < WY + .5) return false;
  const view = tmpB.subVectors(rP, cp).reflect(rN).negate().add(rP); rotM.extractRotation(camera.matrixWorld);
  const look = tmpC.set(0, 0, -1).applyMatrix4(rotM).add(cp), target = look.clone().sub(rP).reflect(rN).negate().add(rP);
  vCam.position.copy(view); vCam.up.set(0, 1, 0).applyMatrix4(rotM).reflect(rN); vCam.lookAt(target); vCam.far = camera.far; vCam.updateMatrixWorld(); vCam.projectionMatrix.copy(camera.projectionMatrix);
  texM.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(vCam.projectionMatrix).multiply(vCam.matrixWorldInverse);
  const w = Math.max(256, innerWidth >> 1), h = Math.max(256, innerHeight >> 1); if (reflRT.width !== w || reflRT.height !== h) reflRT.setSize(w, h);
  const u = water.material.userData.u; u.uTexM.value.copy(texM); u.uRefl.value = reflRT.texture;
  const prevT = renderer.getRenderTarget(), prevAuto = renderer.shadowMap.autoUpdate; water.visible = false; if (volDome) volDome.visible = false; renderer.clippingPlanes = reflClip; renderer.shadowMap.autoUpdate = false;
  renderer.setRenderTarget(reflRT); renderer.clear(); renderer.render(scene, vCam);
  renderer.setRenderTarget(prevT); renderer.clippingPlanes = []; renderer.shadowMap.autoUpdate = prevAuto; water.visible = true; if (volDome) volDome.visible = true; return true;
}
let flight = null;
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
function stopFlight() { if (flight) { flight = null; controls.enabled = true; } }
controls.addEventListener('start', stopFlight);
function startFlight(ms, fn, easing = true) { flight = {t0: performance.now(), ms: reduce ? ms / 3 : ms, fn, ease: easing}; controls.enabled = false; }
const sph = new THREE.Spherical();
function flyTo(target, dist, polar, ms, az) {
  const off = camera.position.clone().sub(controls.target); sph.setFromVector3(off); const d0 = sph.radius, p0 = sph.phi, a0 = sph.theta, t0 = controls.target.clone();
  let da = az === undefined ? 0 : ((az - a0 + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  startFlight(ms, k => { const s = new THREE.Spherical(Math.exp(Math.log(d0) + (Math.log(dist) - Math.log(d0)) * k), p0 + (polar - p0) * k, a0 + da * k);
    controls.target.lerpVectors(t0, target, k); camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(s)); });
}
const orbitView = () => flyTo(new THREE.Vector3(0, 0, 0), 1.25e7, .35, 3200);
function intro() { camera.position.set(0, 1.5e7, 3.2e6); controls.target.set(0, 0, 0); flyTo(toWorld(40.7060, -74.0020), 5600, 1.0, reduce ? 3000 : 11000, 2.3); }
function statueFlight() {
  const c = STATUE.clone(); // спираль: издали с юго-востока → кольцо вокруг фигуры → лицо
  const start = camera.position.clone(), t0 = controls.target.clone();
  startFlight(34000, k => {
    const a = 2.35 + k * (Math.PI * 2 + 4.718), f = smooth(k, 0, .22), r = 520 * (1 - f) + (115 - 88 * smooth(k, .55, 1)) * f, y = 160 * (1 - f) + (62 + 16 * smooth(k, .35, .9)) * f; // кончается лицом к лицу: статуя смотрит на юго-восток
    const tgt = new THREE.Vector3(c.x, 36 + 41 * smooth(k, 0, .9), c.z), pos = new THREE.Vector3(c.x + Math.sin(a) * r, y, c.z + Math.cos(a) * r);
    const blend = smooth(k, 0, .06); controls.target.lerpVectors(t0, tgt, blend); camera.position.lerpVectors(start, pos, blend);
  }, false);
}
function bridgeFlight() {
  const {M, B, axis, perp, Lm, at, deckY} = bridge.userData, start = camera.position.clone(), t0 = controls.target.clone();
  const P = [at(-420, 70, 120), at(-150, 40, 62), at(0, 30, 58), at(Lm * .25, 4, deckY(Lm * .25) + 14), at(Lm * .5, 0, deckY(Lm * .5) + 9), at(Lm * .8, -10, deckY(Lm * .8) + 20), at(Lm + 60, -75, 60), at(Lm + 40, -140, 100), at(Lm * .55, -210, 70), at(Lm * .2, -150, 38)];
  const T = [at(-60, 0, 50), at(0, 0, 58), at(Lm * .25, 0, 50), at(Lm * .55, 0, 50), at(Lm * .85, 0, 55), at(Lm, 0, 60), at(Lm, 0, 55), at(Lm * .7, 0, 45), at(Lm * .4, 0, 50), at(Lm * .15, 0, 55)];
  const cp = new THREE.CatmullRomCurve3(P, false, 'centripetal'), ct = new THREE.CatmullRomCurve3(T, false, 'centripetal');
  startFlight(42000, k => { const b = smooth(k, 0, .07); controls.target.lerpVectors(t0, ct.getPoint(k), b); camera.position.lerpVectors(start, cp.getPoint(k), b); }, false);
}

// ---------------------------------------------------------------- запуск
let city, statue, bridge, labels = [];
function addLabel(text, pos, maxD) { const el = document.createElement('div'); el.className = 'lab'; el.textContent = text; document.body.appendChild(el); labels.push({el, pos, maxD}); }
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
const tmpV = new THREE.Vector3();
let frame = 0, last = performance.now(), showLab = true;
function tick(now) {
  const dt = Math.min((now - last) / 1000, .05); last = now; frame++;
  if (flight) { const k = Math.min(1, (now - flight.t0) / flight.ms); flight.fn(flight.ease ? ease(k) : k); if (k >= 1) { flight = null; controls.enabled = true; } }
  controls.update();
  const d = camera.position.distanceTo(controls.target), alt = camera.position.y;
  camera.near = Math.max(.3, d * .004); camera.far = Math.max(1e6, d * 10); camera.updateProjectionMatrix();
  controls.maxPolarAngle = d < 6e4 ? 1.5 : Math.PI; controls.minDistance = THREE.MathUtils.clamp(alt * .15, 12, 60);
  if (controls.target.y < 0) controls.target.y = 0;
  // небо: сверху вниз сменяется космос; рассеяние слабеет с высотой
  sky.position.copy(camera.position); if (volDome) { volDome.position.copy(camera.position); const u = volMat.uniforms; u.uTime.value = now / 1000; u.uSun.value.copy(sharedU.sunDir.value); u.uSunCol.value.copy(sun.color).multiplyScalar(.55 + .5 * smooth(elev, 0, 20)); u.uAmb.value.copy(fogCol).multiplyScalar(.9); u.uVis.value = (1 - smooth(alt, 3000, 3900)) * cloudOn; u.uDay.value = .12 + .88 * smooth(elev, -8, 6); } sky.material.uniforms.uFade.value = 1 - smooth(alt, 60000, 220000); sky.visible = sky.material.uniforms.uFade.value > .01;
  glowMat.uniforms.k.value = smooth(alt, 80000, 500000) * .9 + .1 * smooth(alt, 0, 80000) * 0;
  const fogK = 1 - smooth(alt, 20000, 120000);
  if (cloudMat) { cloudMat.uniforms.uAlt.value = alt; sharedU.uCloudT.value = now / 1000; }
  sharedU.uNear.value = 1 - smooth(alt, 5e4, 4e5); sharedU.fogDensity.value = fogK / Math.max(d * 4, 4500) * (alt < 2e5 ? 1 : 0); const poff = alt < 1.5e5 ? Math.min(38, Math.max(2, alt * 3e-4)) : alt * 3e-4; for (const pl of plates) { pl.scale.setScalar((R_EARTH + poff) / (R_EARTH + (pl.renderOrder === 2 ? 300 : 100))); pl.material.uniforms.uFade.value = pl.userData.fade(alt); pl.visible = pl.material.uniforms.uFade.value > .01; }
  scene.fog ??= new THREE.FogExp2(0xb6c8dc, 0); scene.fog.color.copy(fogCol); scene.fog.density = fogK * 1 / Math.max(d * 4, 4500);
  if (city) { city.userData.water.material.userData.u.uTime.value = now / 1000; }
  bridge?.userData.tick(now / 1000);
  // тени следуют за целью
  const half = THREE.MathUtils.clamp(d * 1.1, 70, 1500), sc = sun.shadow.camera; if (sc.right !== half) { sc.left = sc.bottom = -half; sc.right = sc.top = half; sc.near = 10; sc.far = 4000; sc.updateProjectionMatrix(); }
  sun.target.position.copy(controls.target); sun.position.copy(controls.target).addScaledVector(sunDir, 2000); sun.target.updateMatrixWorld();
  if (frame % 6 === 0) { $('alt').textContent = alt > 2e5 ? `высота ${(alt / 1000).toFixed(0)} км` : alt > 2000 ? `высота ${(alt / 1000).toFixed(1)} км` : `высота ${alt.toFixed(0)} м`; }
  for (const l of labels) { tmpV.copy(l.pos).project(camera); const vis = showLab && tmpV.z < 1 && tmpV.z > -1 && d < l.maxD && camera.position.distanceTo(l.pos) < l.maxD; l.el.style.display = vis ? 'block' : 'none'; if (vis) { l.el.style.left = (tmpV.x * .5 + .5) * innerWidth + 'px'; l.el.style.top = (-tmpV.y * .5 + .5) * innerHeight + 'px'; } }
  if (city) { const wu = city.userData.water.material.userData.u, on = alt < 5000 && renderReflection(city.userData.water); wu.uReflK.value = on ? 1 - smooth(alt, 2500, 5000) : 0; }
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
(async () => {
  try {
    setSun(16);
    const [map] = await Promise.all([texLoader.loadAsync('overview-img/planet-2.jpg')]); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; await buildEarth(map); setSun(elev);
    city = await buildCity(); scene.add(city);
    scene.add(buildVolClouds()); { const im = sharedU.uCloudTex.value.image, c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d', {willReadFrequently: true}); x.drawImage(im, 0, 0); const px = Math.round((LON0 + 360) % 360 / 360 * (im.width - 1)), py = Math.round((90 - LAT0) / 180 * (im.height - 1)); const dd = x.getImageData(px - 6, py - 6, 13, 13).data; let a = 0; for (let i = 0; i < dd.length; i += 4) a += dd[i]; volMat.uniforms.uCov.value = Math.min(.92, Math.max(.2, a / (dd.length / 4) / 255)); }
    statue = await buildStatue(); statue.position.set(STATUE.x, 1.5, STATUE.z); scene.add(statue);
    bridge = buildBridge(); scene.add(bridge); setSun(elev);
    addLabel('Статуя Свободы', STATUE.clone().setY(112), 4000); addLabel('Бруклинский мост', bridge.userData.at(bridge.userData.Lm / 2, 0, 90), 3500); addLabel('Манхэттен', toWorld(40.7128, -74.0060).setY(120), 2500);
    $('status').style.opacity = 0; setTimeout(() => $('status').remove(), 700);
    intro(); requestAnimationFrame(tick);
    window.__ny = {THREE, camera, controls, scene, statue, bridge, STATUE, flyTo, startFlight};
  } catch (e) { console.error(e); $('status').textContent = 'Не удалось загрузить сцену: ' + e.message; }
})();

$('b-orbit').onclick = intro; $('b-ny').onclick = () => flyTo(toWorld(40.7060, -74.0020), 5200, 1.0, 5000);
$('b-lib').onclick = () => { stopFlight(); flyTo(STATUE.clone().setY(40), 600, 1.2, 3000); setTimeout(() => !flight && statueFlight(), 3100); };
$('b-bridge').onclick = () => { stopFlight(); flyTo(bridge.userData.at(0, 0, 50), 500, 1.2, 3000); setTimeout(() => !flight && bridgeFlight(), 3100); };
$('b-street').onclick = () => flyTo(toWorld(40.7087, -74.0099).setY(5), 260, 1.3, 4500);
$('sun').oninput = e => { $('sunv').textContent = e.target.value + '°'; clearTimeout(setSun.t); setSun.t = setTimeout(() => setSun(+e.target.value), 120); };
const tog = (id, f) => $(id).onclick = e => { const v = e.target.getAttribute('aria-pressed') !== 'true'; e.target.setAttribute('aria-pressed', v); f(v); };
tog('t-wave', v => city && (city.userData.water.material.userData.u.uWave.value = +v));
tog('t-shadow', v => { renderer.shadowMap.enabled = v; scene.traverse(o => o.material && (o.material.needsUpdate = true)); });
tog('t-lab', v => showLab = v);
tog('t-cloud', v => { cloudOn = +v; if (cloudMat) cloudMat.uniforms.uOn.value = +v; sharedU.uShadow.value = +v; });
