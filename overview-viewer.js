import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {STLLoader} from 'three/addons/loaders/STLLoader.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {toCreasedNormals} from 'three/addons/utils/BufferGeometryUtils.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {buildBelazPhoto} from './belaz-photo.js';
import {buildCities} from './city3d.js';
import {buildWind} from './wind3d.js';

const stage = document.getElementById('stage'), canvas = document.getElementById('gl');
const extra = document.getElementById('extra'), info = document.getElementById('info'), actions = document.getElementById('actions'), status = document.getElementById('gl-status');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const renderer = new THREE.WebGLRenderer({canvas, antialias: true, alpha: false});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setClearColor(0x14131a);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.9;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.localClippingEnabled = true;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 5000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.autoRotate = !reduce; controls.autoRotateSpeed = 1.2;
const sun = new THREE.DirectionalLight(0xfff0dc, 2.6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; scene.add(sun, sun.target);
const fillL = new THREE.DirectionalLight(0x8aa8ff, 0.6); fillL.position.set(-4, 2, -3); scene.add(fillL);

// Two environments: a neutral studio room and a warm dusk sky for the open-pit scene.
const pm = new THREE.PMREMGenerator(renderer);
const studioEnv = pm.fromScene(new RoomEnvironment(), 0.04).texture;
function skyTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const x = c.getContext('2d');
  const gr = x.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#4b6f9c'); gr.addColorStop(.42, '#d9a46c'); gr.addColorStop(.5, '#f4c690'); gr.addColorStop(.52, '#7a6650'); gr.addColorStop(1, '#3b3126');
  x.fillStyle = gr; x.fillRect(0, 0, 1024, 512);
  const sg = x.createRadialGradient(300, 240, 4, 300, 240, 140); sg.addColorStop(0, 'rgba(255,240,200,1)'); sg.addColorStop(1, 'rgba(255,200,120,0)');
  x.fillStyle = sg; x.fillRect(0, 0, 1024, 512);
  const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
const skyTex = skyTexture(), skyEnv = pm.fromEquirectangular(skyTex).texture;
const texLoader = new THREE.TextureLoader();
let ground = null;
async function makeGround() {
  const [d, n] = await Promise.all([texLoader.loadAsync('overview-img/dirt-diff.jpg'), texLoader.loadAsync('overview-img/dirt-nor.jpg')]);
  for (const t of [d, n]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(100, 100); t.anisotropy = 8; }
  d.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshStandardMaterial({map: d, normalMap: n, roughness: 1}));
  m.rotation.x = -Math.PI / 2; m.receiveShadow = true; return m;
}

const stl = new STLLoader(), gltf = new GLTFLoader();
// Models ship as JSON with base64 bytes, because the host serves only a fixed set of file types.
async function bytes(url) {
  const r = await fetch(url + '.json'); if (!r.ok) throw new Error(url + ': ' + r.status);
  const {data} = await r.json(); const bin = atob(data), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}
const loadSTL = async url => toCreasedNormals(stl.parse(await bytes(url)), 0.6);
const loadGLB = async url => new Promise(async (ok, no) => gltf.parse(await bytes(url), '', ok, no));
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({color, roughness: .5, metalness: .25, ...o});

// Pivot at the xy-centre of a part so it spins about its own vertical axis.
function pivoted(geom, material) {
  geom.computeBoundingBox(); const c = geom.boundingBox.getCenter(new THREE.Vector3());
  geom.translate(-c.x, -c.y, 0);
  const m = new THREE.Mesh(geom, material); m.position.set(c.x, c.y, 0); return m;
}

// X-ray: ghost every material except the keepers (windings, magnets), restore on second click.
function setXray(root, on, keep = []) {
  const seen = new Set();
  root.traverse(o => {
    if (!(o.isMesh || o.isInstancedMesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (seen.has(m)) continue; seen.add(m);
      m.userData.orig ??= {transparent: m.transparent, opacity: m.opacity, depthWrite: m.depthWrite};
      const ghost = on && !keep.includes(m), v = ghost ? .16 : on ? 1 : m.userData.orig.opacity;
      m.transparent = ghost || m.userData.orig.transparent; m.opacity = ghost ? v : m.userData.orig.opacity; m.depthWrite = ghost ? false : m.userData.orig.depthWrite; m.needsUpdate = true;
    }
  });
}

const builders = {
  cities: () => buildCities({renderer, camera, controls, scene, texLoader}),
  wind: () => buildWind({renderer, camera, controls, scene, texLoader}),
  async em01() {
    const parts = [['stator', 0x5f7fa8], ['coil', 0xc7712f], ['rotor', 0x9aa3ad], ['stand', 0x3d4a5c], ['pointer', 0xe3c36a]];
    const g = new THREE.Group(), meshes = {};
    const geoms = await Promise.all(parts.map(([n]) => loadSTL(`overview-models/em01-${n}.stl`)));
    parts.forEach(([n, col], i) => {
      const m = (n === 'rotor' || n === 'pointer') ? pivoted(geoms[i], mat(col)) : new THREE.Mesh(geoms[i], mat(col));
      meshes[n] = m; m.userData.base = m.position.z; g.add(m);
    });
    g.rotation.x = -Math.PI / 2;
    let exploded = false, spin = false;
    const lift = {stator: 0, coil: 0, rotor: 30, stand: -30, pointer: 70};
    return {
      group: g, units: 'мм',
      actions: [
        ['Разнести', b => { exploded = !exploded; b.setAttribute('aria-pressed', exploded); }],
        ['Пуск ротора', b => { spin = !spin; b.setAttribute('aria-pressed', spin); }]],
      tick(dt) {
        for (const n in meshes) { const t = exploded ? lift[n] : 0; meshes[n].position.z += (meshes[n].userData.base + t - meshes[n].position.z) * Math.min(1, dt * 6); }
        if (spin) { meshes.rotor.rotation.z += dt * 6.28; meshes.pointer.rotation.z += dt * 6.28; }
      },
      text: ['ЭМ-01', 'Учебный синхронный двигатель: статор, катушки, ротор с V-магнитами, стойка и стрелка. Пять печатаемых STL из motor3d/out. 160 мм в диаметре, 79 мм высотой.', 'реализовано · учебная модель, не копия Tesla']
    };
  },
  async belaz() {
    const k = buildBelazPhoto(THREE, RoundedBoxGeometry);
    k.motorRoot.visible = false; k.showFloor.visible = false;
    const root = k.scene; let roll = false;
    return {
      group: root, units: 'м', stage: 'dusk',
      actions: [['Колёса едут', b => { roll = !roll; b.setAttribute('aria-pressed', roll); }]],
      tick(dt) { if (roll) for (const w of k.wheels) w.group.rotation.z -= dt * 1.6; },
      text: ['БЕЛАЗ-75710', 'Фотореалистичная стилизация: 20,6 × 9,9 × 8,3 м, восемь шин 59/80R63, четыре мотор-колеса, кузов с рёбрами, кабина, площадка и ограждения. Грунт из CC0-текстур Poly Haven.', 'стилизация по листовке · не обмер и не чертёж']
    };
  },
  async siemens() {
    const k = buildBelazPhoto(THREE, RoundedBoxGeometry);
    k.truck.visible = false; k.motorRoot.visible = true; k.showFloor.visible = true; k.motorRoot.rotation.y = -0.56;
    let xr = false;
    return {
      group: k.scene, units: 'м', stage: 'studio',
      actions: [['Рентген', b => { xr = !xr; b.setAttribute('aria-pressed', xr); setXray(k.motorRoot, xr, [k.M.copper, k.M.copperDark, k.M.orange]); }]],
      tick() {},
      text: ['Siemens 1TB3026-0GB03', 'Тяговый двигатель мотор-колеса БЕЛАЗ-75710 в разрезе: статор с пазовой обмоткой и лобовыми частями, короткозамкнутый ротор, вал, подшипники, клеммная коробка. Четыре таких двигателя по 1200 кВт.', 'учебная иллюстрация · не паспортный чертёж']
    };
  },
  async tesla() {
    const R_OUT = 112.5, R_IN = 76, R_SLOT = 98, L = 134, N = 54, P = 6, R_ROT = 74;
    const g = new THREE.Group(), inner = new THREE.Group(); g.add(inner);
    const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0), mats = [];
    const m = (color, o) => { const x = new THREE.MeshStandardMaterial({color, side: THREE.DoubleSide, clippingPlanes: [plane], clipShadows: true, ...o}); mats.push(x); return x; };
    const steel = m(0x8f98a6, {metalness: .9, roughness: .38}), rotSteel = m(0x7d8693, {metalness: .9, roughness: .42}),
      copper = m(0xc2733a, {metalness: .85, roughness: .28}), magnet = m(0x20242c, {metalness: .75, roughness: .3}),
      alu = m(0xbfc4cb, {metalness: .85, roughness: .45}), shaftM = m(0xd4d8dd, {metalness: .95, roughness: .22});
    // Stator lamination stack: ring with N open slots on the bore.
    const sh = new THREE.Shape(); sh.absarc(0, 0, R_OUT, 0, Math.PI * 2, false);
    const hole = new THREE.Path(), pitch = Math.PI * 2 / N, hs = pitch * .17;
    for (let i = 0; i < N; i++) {
      const c = i * pitch, pts = [[R_IN, c - pitch / 2 + hs], [R_IN, c - hs], [R_SLOT, c - hs], [R_SLOT, c + hs], [R_IN, c + hs]];
      for (const [r, a] of pts) { const x = Math.cos(a) * r, y = Math.sin(a) * r; (i === 0 && r === R_IN && a === pts[0][1]) ? hole.moveTo(x, y) : hole.lineTo(x, y); }
    }
    hole.closePath(); sh.holes.push(hole);
    const sg = new THREE.ExtrudeGeometry(sh, {depth: L, bevelEnabled: false, curveSegments: 96}); sg.translate(0, 0, -L / 2);
    inner.add(new THREE.Mesh(sg, steel));
    // Hairpin copper: 10 conductors per slot, plus 20 mm end turns tilted alternately.
    const pins = 10, depth = R_SLOT - R_IN - 4, pw = pitch * R_IN * .3;
    const bar = new THREE.BoxGeometry(depth / pins * .8, pw, L), endBar = new THREE.BoxGeometry(depth / pins * .8, pw, 22);
    const inS = new THREE.InstancedMesh(bar, copper, N * pins), endS = new THREE.InstancedMesh(endBar, copper, N * pins * 2), o = new THREE.Object3D();
    let a = 0, e = 0;
    for (let i = 0; i < N; i++) for (let j = 0; j < pins; j++) {
      const r = R_IN + 3 + (j + .5) * depth / pins, ang = i * pitch; o.rotation.set(0, 0, ang); o.position.set(Math.cos(ang) * r, Math.sin(ang) * r, 0); o.updateMatrix(); inS.setMatrixAt(a++, o.matrix);
      for (const side of [-1, 1]) { o.rotation.set(0, 0, ang); o.position.set(Math.cos(ang) * r, Math.sin(ang) * r, side * (L / 2 + 10)); o.rotateY(side * (j % 2 ? .35 : -.35)); o.updateMatrix(); endS.setMatrixAt(e++, o.matrix); }
    }
    inner.add(inS, endS);
    // Rotor: lamination with six V-pairs of NdFeB magnets.
    const rot = new THREE.Group(), rs = new THREE.Shape(); rs.absarc(0, 0, R_ROT, 0, Math.PI * 2, false);
    const sHole = new THREE.Path(); sHole.absarc(0, 0, 22, 0, Math.PI * 2, true); rs.holes.push(sHole);
    const slots = [], mw = 30, mt = 6.5;
    for (let p = 0; p < P; p++) for (const sgn of [-1, 1]) {
      const ang = p * Math.PI * 2 / P + sgn * .27, r = 60, cx = Math.cos(ang) * r, cy = Math.sin(ang) * r, tilt = ang + Math.PI / 2 - sgn * .5;
      slots.push([cx, cy, tilt]);
      const path = new THREE.Path(), hw = mw / 2, ht = mt / 2, c = Math.cos(tilt), s2 = Math.sin(tilt);
      [[-hw, -ht], [hw, -ht], [hw, ht], [-hw, ht]].forEach(([x, y], i) => { const X = cx + x * c - y * s2, Y = cy + x * s2 + y * c; i ? path.lineTo(X, Y) : path.moveTo(X, Y); });
      path.closePath(); rs.holes.push(path);
    }
    const rg = new THREE.ExtrudeGeometry(rs, {depth: L, bevelEnabled: false, curveSegments: 72}); rg.translate(0, 0, -L / 2);
    rot.add(new THREE.Mesh(rg, rotSteel));
    const mg = new THREE.BoxGeometry(mw - .6, mt - .6, L + 1.2), mi = new THREE.InstancedMesh(mg, magnet, slots.length);
    slots.forEach(([cx, cy, t], i) => { o.rotation.set(0, 0, t); o.position.set(cx, cy, 0); o.updateMatrix(); mi.setMatrixAt(i, o.matrix); });
    rot.add(mi);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(21, 21, L + 190, 48), shaftM); shaft.rotation.x = Math.PI / 2; rot.add(shaft);
    for (const z of [-1, 1]) { const br = new THREE.Mesh(new THREE.CylinderGeometry(30, 30, 18, 48), shaftM); br.rotation.x = Math.PI / 2; br.position.z = z * (L / 2 + 52); rot.add(br); }
    inner.add(rot);
    // Aluminium housing shell and end rings.
    const hsh = new THREE.Shape(); hsh.absarc(0, 0, R_OUT + 9, 0, Math.PI * 2, false); const hh = new THREE.Path(); hh.absarc(0, 0, R_OUT + 1, 0, Math.PI * 2, true); hsh.holes.push(hh);
    const hg = new THREE.ExtrudeGeometry(hsh, {depth: L + 40, bevelEnabled: false, curveSegments: 96}); hg.translate(0, 0, -(L + 40) / 2); inner.add(new THREE.Mesh(hg, alu));
    inner.rotation.y = Math.PI / 2;
    let cut = true, spin = false, xr = false;
    const housing = inner.children[inner.children.length - 1];
    const setCut = () => { plane.constant = cut ? 0 : 1e6; };
    return {
      group: g, units: 'мм', stage: 'studio',
      actions: [
        ['Разрез', b => { cut = !cut; setCut(); b.setAttribute('aria-pressed', cut); }, true],
        ['Корпус', b => { housing.visible = !housing.visible; b.setAttribute('aria-pressed', housing.visible); }, true],
        ['Рентген', b => { xr = !xr; b.setAttribute('aria-pressed', xr); setXray(inner, xr, [copper, magnet, shaftM]); }],
        ['Пуск ротора', b => { spin = !spin; b.setAttribute('aria-pressed', spin); }]],
      tick(dt) { if (spin) rot.rotation.z += dt * 8; },
      text: ['Tesla Model 3 · мотор 3D6', 'Параметрическая модель по открытым данным: 54 паза, 6 полюсов, статор Ø225 мм, пакет 134 мм, обмотка hairpin, магниты NdFeB. Расточка, форма магнитов и лобовые части подобраны по размерам, это не чертёж и не копия мотора Tesla.', 'параметрическая модель · данные ICEM 2026']
    };
  },
  async rd0410() {
    const r = await loadGLB('overview-models/rd0410.glb'), g = new THREE.Group(); g.add(r.scene);
    const mats = []; r.scene.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); mats.push(o.material); } });
    let xray = false;
    return {
      group: g, units: 'усл.',
      actions: [['Рентген', b => { xray = !xray; b.setAttribute('aria-pressed', xray); mats.forEach(m => { m.transparent = xray; m.opacity = xray ? .28 : 1; m.depthWrite = !xray; }); }]],
      tick() {},
      text: ['11Б91 / РД-0410', 'Параметрический макет по видео: 146 узлов, 109 400 граней. Ролик смонтирован из CGI и хроники, масштаба в нём нет, поэтому размеры условные.', 'concept_only · метрические размеры запрещены']
    };
  },
  async solar() {
    const g = new THREE.Group(), tex = async n => { const t = await texLoader.loadAsync(`overview-img/planet-${n}.jpg`); t.colorSpace = THREE.SRGBColorSpace; return t; };
    // a (au), e, period (days), display radius: exaggerated, not to scale
    const P = [[0, .387, .2056, 87.97, .9], [1, .723, .0068, 224.7, 1.5], [2, 1, .0167, 365.25, 1.6], [3, 1.524, .0934, 687, 1.2], [4, 5.203, .0484, 4332.6, 4.2], [5, 9.537, .0541, 10759, 3.6], [6, 19.19, .0472, 30688, 2.6], [7, 30.07, .0086, 60182, 2.5]];
    const R = a => 14 * Math.sqrt(a) + 6;
    const sunMat = new THREE.MeshBasicMaterial({map: await tex(8)}); const sunMesh = new THREE.Mesh(new THREE.SphereGeometry(5, 48, 24), sunMat); g.add(sunMesh);
    g.add(new THREE.PointLight(0xfff2d8, 2600, 0, 2));
    const bodies = [];
    for (const [i, a, e, per, size] of P) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(size, 40, 20), new THREE.MeshStandardMaterial({map: await tex(i), roughness: .8, metalness: 0}));
      g.add(m);
      const pts = []; for (let k = 0; k <= 128; k++) { const E = k / 128 * Math.PI * 2, x = R(a) * (Math.cos(E) - e), z = R(a) * Math.sqrt(1 - e * e) * Math.sin(E); pts.push(new THREE.Vector3(x, 0, z)); }
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({color: 0x4a5a78, transparent: true, opacity: .7})));
      bodies.push({m, a, e, per, M0: i * 1.3});
    }
    if (bodies[5]) { const ring = new THREE.Mesh(new THREE.RingGeometry(5.2, 8.4, 64), new THREE.MeshBasicMaterial({color: 0xcdb98a, side: THREE.DoubleSide, transparent: true, opacity: .55})); ring.rotation.x = Math.PI / 2 - .45; bodies[5].m.add(ring); }
    let days = 0, speed = 40, fast = false;
    const kepler = (M, e) => { let E = M; for (let k = 0; k < 6; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E)); return E; };
    return {
      group: g, units: 'усл.', stage: 'space', sunLight: 0,
      actions: [['Быстрее', b => { fast = !fast; speed = fast ? 400 : 40; b.setAttribute('aria-pressed', fast); }]],
      tick(dt) {
        days += dt * speed;
        for (const b of bodies) { const E = kepler(b.M0 + days / b.per * Math.PI * 2, b.e), r = R(b.a); b.m.position.set(r * (Math.cos(E) - b.e), 0, r * Math.sqrt(1 - b.e * b.e) * Math.sin(E)); b.m.rotation.y += dt * 1.2; }
        sunMesh.rotation.y += dt * .2;
      },
      text: ['Солнечная система', 'Восемь планет на орбитах с реальными эксцентриситетами и периодами (уравнение Кеплера). Расстояния сжаты корнем, размеры планет увеличены. Текстуры Solar System Scope, CC BY 4.0.', 'схема · в Studio считается N-тел, Йошида 6-го порядка']
    };
  },
  async earth() {
    const g = new THREE.Group(), map = await texLoader.loadAsync('overview-img/planet-2.jpg'); map.colorSpace = THREE.SRGBColorSpace;
    const earth = new THREE.Mesh(new THREE.SphereGeometry(6.371, 96, 48), new THREE.MeshStandardMaterial({map, roughness: .85, metalness: 0}));
    earth.rotation.z = -.41; g.add(earth);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(6.371 * 1.04, 96, 48), new THREE.ShaderMaterial({
      transparent: true, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec3 n; varying vec3 v; void main(){ n=normalize(normalMatrix*normal); vec4 p=modelViewMatrix*vec4(position,1.); v=normalize(-p.xyz); gl_Position=projectionMatrix*p; }',
      fragmentShader: 'varying vec3 n; varying vec3 v; void main(){ float f=pow(clamp(dot(n,v)*-1.+.0,0.,1.),2.2); gl_FragColor=vec4(.35,.62,1.,1.)*f*1.6; }'}));
    g.add(glow);
    let spin = true;
    return {
      group: g, units: 'тыс. км', stage: 'space', sunLight: 3.2,
      actions: [['Атмосфера', b => { glow.visible = !glow.visible; b.setAttribute('aria-pressed', glow.visible); }, true], ['Сутки', b => { spin = !spin; b.setAttribute('aria-pressed', spin); }, true]],
      tick(dt) { if (spin) earth.rotation.y += dt * .35; },
      text: ['Земля и атмосфера', 'Шар с текстурой Земли, ночной стороной и атмосферной дымкой по краю. В Studio глобус читает поля GFS на 700 гПа, показывает циклоны, траектории и облёт 21 направления. Здесь только схема.', 'схема · реальные данные в Studio']
    };
  },
  async galaxy() {
    const g = new THREE.Group(), N = 60000, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), rad = new Float32Array(N);
    let s = 12345; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < N; i++) {
      const bulge = i < N * .18, r = bulge ? Math.pow(rnd(), 2.2) * 5 : 2 + Math.pow(rnd(), .7) * 24;
      let a = rnd() * Math.PI * 2; if (!bulge) a = Math.floor(rnd() * 2) * Math.PI + Math.log(r / 2 + 1) * 4.6 + (rnd() - .5) * (.9 + 8 / (r + 4));
      const y = (rnd() - .5) * (bulge ? 3.4 : 1.1 * Math.exp(-r / 18));
      pos.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3); rad[i] = r;
      const t = bulge ? 0 : Math.min(1, r / 26); col.set(bulge ? [1, .82, .55] : [.65 + .1 * (1 - t), .75 + .1 * (1 - t), 1], i * 3);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const stars = new THREE.Points(geo, new THREE.PointsMaterial({size: .09, vertexColors: true, transparent: true, opacity: .55, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true}));
    g.add(stars);
    const R0 = 17, orbit = new THREE.Mesh(new THREE.RingGeometry(R0 - .04, R0 + .04, 128), new THREE.MeshBasicMaterial({color: 0x6f86b8, side: THREE.DoubleSide, transparent: true, opacity: .5})); orbit.rotation.x = Math.PI / 2; g.add(orbit);
    const sunDot = new THREE.Mesh(new THREE.SphereGeometry(.45, 24, 12), new THREE.MeshBasicMaterial({color: 0xffd25a})); g.add(sunDot);
    const trail = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({color: 0xffc94a})); g.add(trail);
    const hist = []; let t = 0, wasPaused = false;
    return {
      group: g, units: 'усл.', stage: 'space', sunLight: 0,
      actions: [],
      tick(dt) {
        t += dt * .25; const ang = t * 1.0; sunDot.position.set(Math.cos(ang) * R0, 0, Math.sin(ang) * R0);
        hist.push(sunDot.position.clone()); if (hist.length > 220) hist.shift(); trail.geometry.setFromPoints(hist);
        stars.rotation.y = t * .35;
      },
      text: ['Галактика и Солнце', 'Схематичная спираль с перемычкой-балджем и двумя рукавами. Жёлтая точка — Солнце на круговой орбите, золотой след показывает путь. В Studio траектория Солнца идёт за 250 млн лет с рукавами при постоянной угловой скорости.', 'схема · не карта Млечного Пути']
    };
  },
  async table() {
    const geom = await loadSTL('overview-models/table.stl'), g = new THREE.Group();
    g.add(new THREE.Mesh(geom, mat(0x8a6f4d, {roughness: .7, metalness: .05}))); g.rotation.x = -Math.PI / 2;
    return {group: g, units: 'мм', actions: [], tick() {}, text: ['Основание столика', 'Демо-STL из examples/table.stl, полая рифлёная форма, рамка 330 × 330 × 360 мм. Первое изделие, на котором проверяется независимость от принтера.', 'пилот · без столешницы и креплений']};
  },
  async gear() {
    const geom = await loadSTL('overview-models/gear.stl'), g = new THREE.Group();
    const m = new THREE.Mesh(geom, mat(0xa9b2bc, {metalness: .55, roughness: .35})); g.add(m); g.rotation.x = -Math.PI / 2;
    let spin = false;
    return {group: g, units: 'мм', actions: [['Вращать деталь', b => { spin = !spin; b.setAttribute('aria-pressed', spin); }]],
      tick(dt) { if (spin) m.rotation.z += dt * 2; }, text: ['Шестерня', 'Тестовая модель examples/gear.stl для проверки слайсера и профиля принтера.', 'пример · учебная геометрия']};
  }
};

let current = null, helper = null, wire = false;
const cache = {};
const dark = new THREE.Color(0x14131a);
async function setStage(kind, r, c, minY) {
  if (helper) { scene.remove(helper); helper = null; }
  if (ground) { scene.remove(ground); }
  scene.fog = null;
  if (kind === 'space') {
    scene.background = new THREE.Color(0x03040a); scene.backgroundBlurriness = 0; scene.environment = null;
    sun.color.set(0xfff4e0); sun.intensity = current?.sunLight ?? 0; renderer.toneMappingExposure = 1.0;
    sun.position.set(c.x + r * 3, c.y + r * .6, c.z + r * 1.5); sun.target.position.copy(c); sun.castShadow = false; return;
  }
  if (kind === 'custom') {
    scene.background = new THREE.Color(0x03040a); scene.environment = skyEnv; scene.environmentIntensity = 0.6; renderer.toneMappingExposure = 1.0;
    sun.color.set(0xfff4e0); sun.intensity = 2.6; sun.castShadow = false; sun.position.set(2000, 3500, 1500); sun.target.position.set(0, 0, 0); return;
  }
  sun.castShadow = true;
  if (kind === 'dusk') {
    scene.background = skyTex; scene.backgroundBlurriness = 0.05; scene.environment = skyEnv; scene.environmentIntensity = 0.9;
    ground ??= await makeGround(); ground.position.y = minY; scene.add(ground);
    scene.fog = new THREE.FogExp2(0xcab38f, 0.0025 * 20 / Math.max(r, 20));
    sun.color.set(0xffc286); sun.intensity = 3.6; renderer.toneMappingExposure = 0.8;
  } else {
    scene.background = dark; scene.backgroundBlurriness = 0; scene.environment = studioEnv; scene.environmentIntensity = 0.7;
    sun.color.set(0xfff0dc); sun.intensity = 2.2; renderer.toneMappingExposure = 0.9;
    helper = new THREE.GridHelper(r * 2.2, 22, 0x3a3f55, 0x262a3a); helper.position.set(c.x, minY - r * .01, c.z); scene.add(helper);
  }
  sun.position.set(c.x + r * .8, c.y + r * 1.5, c.z + r * 1.0); sun.target.position.copy(c);
  const sc = sun.shadow.camera; sc.left = sc.bottom = -r * 1.1; sc.right = sc.top = r * 1.1; sc.near = r * .1; sc.far = r * 6; sc.updateProjectionMatrix();
}
function visibleBox(root) {
  const box = new THREE.Box3(), tmp = new THREE.Box3(); root.updateWorldMatrix(true, true);
  (function walk(o) {
    if (!o.visible) return;
    if ((o.isMesh || o.isLine || o.isPoints) && o.geometry) { o.geometry.boundingBox ?? o.geometry.computeBoundingBox(); tmp.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); box.union(tmp); }
    o.children.forEach(walk);
  })(root);
  return box;
}
async function fit(obj, kind) {
  const b = visibleBox(obj), s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
  const r = Math.max(s.x, s.y, s.z);
  camera.near = r / 200; camera.far = r * 80; camera.updateProjectionMatrix();
  camera.position.copy(c).add(new THREE.Vector3(.9, .6, 1.2).normalize().multiplyScalar(r * 1.9));
  controls.target.copy(c); controls.maxPolarAngle = kind === 'dusk' ? Math.PI * .495 : Math.PI;
  controls.update();
  await setStage(kind, r, c, b.min.y);
}
async function show(name) {
  status.textContent = 'Загрузка модели…';
  try {
    cache[name] ??= await builders[name]();
    if (current) { scene.remove(current.group); current.leave?.(); }
    controls.minDistance = 0; controls.maxDistance = Infinity; controls.screenSpacePanning = true; controls.enablePan = true; controls.zoomSpeed = 1; scene.fog = null;
    current = cache[name]; scene.add(current.group);
    if (!current.noShadow) current.group.traverse(o => { if (o.isMesh || o.isInstancedMesh) { o.castShadow = true; o.receiveShadow = true; } });
    if (current.setup) { await setStage('custom', 1, new THREE.Vector3(), 0); current.setup(); rot.setAttribute('aria-pressed', controls.autoRotate); } else await fit(current.group, current.stage || 'studio');
    applyWire();
    extra.replaceChildren(...(current.ui || []));
    info.innerHTML = `<h3>${current.text[0]}</h3><p>${current.text[1]}</p><p class="chip-line"><span class="chip warn">${current.text[2]}</span></p>`;
    actions.replaceChildren(...current.actions.map(([label, fn, on]) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = label; b.setAttribute('aria-pressed', String(!!on)); b.addEventListener('click', () => fn(b)); return b; }));
    status.textContent = ''; document.getElementById('poster').hidden = true;
  } catch (e) { console.error(e); status.textContent = 'Не удалось загрузить модель: ' + e.message; }
}
function applyWire() { current?.group.traverse(o => { if (o.isMesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.wireframe = wire); }); }

document.querySelectorAll('[data-model]').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('[data-model]').forEach(x => x.setAttribute('aria-selected', x === b)); show(b.dataset.model);
}));
const rot = document.getElementById('t-rot'), wf = document.getElementById('t-wire');
rot.setAttribute('aria-pressed', controls.autoRotate);
rot.addEventListener('click', () => { controls.autoRotate = !controls.autoRotate; rot.setAttribute('aria-pressed', controls.autoRotate); });
wf.addEventListener('click', () => { wire = !wire; wf.setAttribute('aria-pressed', wire); applyWire(); });

new ResizeObserver(() => { const w = stage.clientWidth, h = stage.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }).observe(stage);
let visible = true; new IntersectionObserver(e => visible = e[0].isIntersecting).observe(stage);
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => { const dt = Math.min(clock.getDelta(), .05); if (!visible) return; current?.tick(dt); controls.update(); renderer.render(scene, camera); });
show("tesla");
