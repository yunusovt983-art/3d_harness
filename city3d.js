// Города в 3D: рельеф из DEM Terrarium, ортофото как текстура, здания выдавлены из .bin (контуры и высоты OpenFreeMap).
// Формат .bin и .dem описан в crates/harness_ide/assets/globe/README.md. Здесь тот же файл, упакованный в JSON (gzip + base64) скриптом overview-tools/prep3d.py.
import * as THREE from 'three';

const R_EARTH = 6371000, Z14 = 40075016.686 / 16384;
// Начальный тайл z14 и размер в тайлах: заголовок соответствующего .bin.
export const CITIES = [
  {id: 'ny', name: 'Нью-Йорк', focus: [40.7580, -73.9855], tiles: [4821, 6159, 4, 4], note: 'рельеф — лидар USGS 3DEP 1 м, ортофото NYS ITS 2022–2025, Манхэттен и Нью-Джерси, 28 107 зданий'},
  {id: 'rio', name: 'Рио-де-Жанейро', tiles: [6224, 9265, 2, 2], note: 'Sentinel-2, холмы до 1000 м, 5 443 здания'},
  {id: 'saopaulo', name: 'Сан-Паулу', tiles: [6068, 9295, 2, 2], note: 'Sentinel-2, район Паулиста, 36 796 зданий'},
  {id: 'buenosaires', name: 'Буэнос-Айрес', tiles: [5534, 9871, 2, 2], note: 'Sentinel-2, 4 872 здания'},
  {id: 'london', name: 'Лондон', tiles: [8185, 5447, 2, 2], note: '10 518 зданий'},
  {id: 'paris', name: 'Париж', tiles: [8295, 5635, 3, 3], note: 'ортофото IGN, 21 556 зданий'},
  {id: 'tokyo', name: 'Токио', tiles: [14548, 6451, 2, 2], note: '51 418 зданий'},
  {id: 'sydney', name: 'Сидней', tiles: [15073, 9831, 2, 2], note: '7 452 здания'},
  {id: 'dubai', name: 'Дубай', tiles: [10707, 7005, 2, 2], note: 'Бурдж-Халифа 760 м в данных, 6 393 здания'},
];
for (const c of CITIES) {
  const [x, y, w, h] = c.tiles, n = 2 ** 14, ty = y + h / 2;
  c.lon = (x + w / 2) / n * 360 - 180;
  c.lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * ty / n))) * 180 / Math.PI;
  c.mpt = Z14 * Math.cos(c.lat * Math.PI / 180); // метров на тайл z14 на этой широте
  c.street = [0, 0];
  if (c.focus) { // точка «улиц»: метры к востоку и к югу от центра участка, по Web Mercator
    const ty2 = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n;
    c.street = [(c.focus[1] - c.lon) / 360 * n * c.mpt, (ty2(c.focus[0]) - ty) * c.mpt];
  }
}

async function unz(b64) {
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

// Высота рельефа в точке (x на восток, z на юг), метры, билинейно.
function heightAt(c, x, z) {
  const d = c.terrain; if (!d) return 0;
  const fx = THREE.MathUtils.clamp((x / c.W + .5) * (d.w - 1), 0, d.w - 1.001), fz = THREE.MathUtils.clamp((z / c.H + .5) * (d.h - 1), 0, d.h - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, g = (ii, jj) => d.v[jj * d.w + ii];
  return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b;
}

async function loadCity(c, texLoader) {
  if (c.mesh) return c;
  const [json, tex] = await Promise.all([fetch(`overview-models/city-${c.id}.json`).then(r => r.json()), texLoader.loadAsync(`overview-img/city3d-${c.id}.jpg`)]);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const [w, h] = c.tiles.slice(2); c.W = w * c.mpt; c.H = h * c.mpt;
  const dem = new Int16Array(await unz(json.dem)), nx = json.demW, ny = json.demH;
  c.terrain = {w: nx, h: ny, v: Float32Array.from(dem, v => v * .25)};
  // Рельеф: сетка DEM, V вниз по картинке. Юбка до -40 м делает кромку куском карты.
  const pos = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2), idx = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i; pos.set([(i / (nx - 1) - .5) * c.W, c.terrain.v[k], (j / (ny - 1) - .5) * c.H], k * 3); uv.set([i / (nx - 1), 1 - j / (ny - 1)], k * 2);
    if (i < nx - 1 && j < ny - 1) idx.push(k, k + nx, k + 1, k + 1, k + nx, k + nx + 1);
  }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); tg.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); tg.setIndex(idx); tg.computeVertexNormals();
  const terrain = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({map: tex, roughness: 1, metalness: 0}));
  const skirt = []; const edge = (get, flip) => { for (let t = 0; t < get.n - 1; t++) { const a = get.p(t), b = get.p(t + 1); const q = flip ? [a, b, [b[0], -40, b[2]], a, [b[0], -40, b[2]], [a[0], -40, a[2]]] : [b, a, [a[0], -40, a[2]], b, [a[0], -40, a[2]], [b[0], -40, b[2]]]; for (const v of q) skirt.push(...v); } };
  const P = (i, j) => [pos[(j * nx + i) * 3], pos[(j * nx + i) * 3 + 1], pos[(j * nx + i) * 3 + 2]];
  edge({n: nx, p: t => P(t, 0)}, true); edge({n: nx, p: t => P(t, ny - 1)}, false); edge({n: ny, p: t => P(0, t)}, false); edge({n: ny, p: t => P(nx - 1, t)}, true);
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(skirt, 3)); sg.computeVertexNormals();
  const skirtMesh = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({color: 0x2a2620, roughness: 1, side: THREE.DoubleSide}));

  // Здания: [lo, hi, nEdges, nTris] u16 и точки u16/4096 тайла от северо-западного угла.
  const raw = new DataView(await unz(json.bld)); let o = 0;
  const P3 = [], UV = [], COL = [], WALL = []; // собираем в обычные массивы по типам, затем в Float32Array
  let nb = 0, tris = 0;
  const px = i => raw.getUint16(i, true) / 4096 * c.mpt - c.W / 2, pz = i => raw.getUint16(i + 2, true) / 4096 * c.mpt - c.H / 2;
  const hash = n => { n = Math.imul(n ^ n >>> 15, 0x2c1b3c6d); n = Math.imul(n ^ n >>> 12, 0x297a2d39); return ((n ^ n >>> 15) >>> 0) / 4294967296; };
  const pushV = (x, y, z, wall, shade) => { P3.push(x, y, z); UV.push(x / c.W + .5, 1 - (z / c.H + .5)); const s = Math.round(255 * shade); COL.push(s, s, s); WALL.push(wall); };
  while (o < raw.byteLength) {
    const lo = raw.getUint16(o, true), hi = raw.getUint16(o + 2, true), ne = raw.getUint16(o + 4, true), nt = raw.getUint16(o + 6, true); o += 8;
    const e0 = o, t0 = o + ne * 8; o = t0 + nt * 12;
    // Опора на рельеф: по первой вершине.
    const base = ne ? heightAt(c, px(e0), pz(e0)) : nt ? heightAt(c, px(t0), pz(t0)) : 0, y0 = base + lo, y1 = base + hi;
    const tone = .8 + .2 * hash(nb); nb++;
    for (let e = 0; e < ne; e++) {
      const a = e0 + e * 8, ax = px(a), az = pz(a), bx = px(a + 4), bz = pz(a + 4);
      pushV(ax, y0, az, 1, tone * .8); pushV(bx, y0, bz, 1, tone * .8); pushV(bx, y1, bz, 1, tone * .8);
      pushV(ax, y0, az, 1, tone * .8); pushV(bx, y1, bz, 1, tone * .8); pushV(ax, y1, az, 1, tone * .8);
      tris += 2;
    }
    for (let t = 0; t < nt; t++) { const a = t0 + t * 12; for (let k = 0; k < 3; k++) pushV(px(a + k * 4), y1, pz(a + k * 4), 0, tone); tris++; }
  }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.Float32BufferAttribute(P3, 3)); bg.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  bg.setAttribute('color', new THREE.Uint8BufferAttribute(COL, 3, true)); bg.setAttribute('wall', new THREE.Uint8BufferAttribute(WALL, 1));
  bg.computeVertexNormals();
  const bm = new THREE.MeshStandardMaterial({map: tex, vertexColors: true, roughness: .85, metalness: 0, side: THREE.DoubleSide});
  bm.onBeforeCompile = s => { // условные этажи и окна по высоте; на крышах (wall=0) ничего
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float wall; varying float vWall; varying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWall = wall; vP = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWall; varying vec3 vP;').replace('#include <map_fragment>', `#include <map_fragment>
      float fl = abs(fract(vP.y / 3.4) - .5), cl = abs(fract((vP.x + vP.z) / 3.0) - .5);
      float win = (1. - smoothstep(.12, .2, fl)) * (1. - smoothstep(.28, .36, cl));
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, vec3(.22, .3, .38), .55 * win), vWall);`);
  };
  const buildings = new THREE.Mesh(bg, bm);
  const g = new THREE.Group(); g.add(terrain, skirtMesh, buildings);
  c.mesh = g; c.stats = {buildings: nb, tris: tris + tg.index.count / 3};
  return c;
}

function labelSprite(text) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 96; const x = cv.getContext('2d');
  x.strokeStyle = '#ff6a3d'; x.lineWidth = 6; x.beginPath(); x.arc(128, 28, 18, 0, 7); x.stroke();
  x.font = '600 26px system-ui,sans-serif'; x.textAlign = 'center'; x.lineJoin = 'round'; x.lineWidth = 6; x.strokeStyle = '#05060c'; x.strokeText(text, 128, 82); x.fillStyle = '#fff'; x.fillText(text, 128, 82);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({map: t, depthTest: false, transparent: true, fog: false})); s.renderOrder = 10; s.center.set(.5, .7); return s;
}

export async function buildCities(ctx) {
  const {camera, controls, scene, texLoader, setSky} = ctx;
  const root = new THREE.Group(), earthPivot = new THREE.Group(), patch = new THREE.Group();
  root.add(earthPivot, patch);
  // Земля: шар в системе города, верх шара на 42 м ниже рельефа. Текстура 1024 × 512 — только для орбиты.
  const map = await texLoader.loadAsync('overview-img/planet-2.jpg'); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(R_EARTH, 128, 64), new THREE.MeshBasicMaterial({map}));
  earthPivot.add(sphere); earthPivot.position.y = -R_EARTH - 42;
  const llv = (lat, lon) => { // единичный вектор точки в системе SphereGeometry (u = (lon+180)/360)
    const p = (lon + 180) * Math.PI / 180, f = lat * Math.PI / 180; return new THREE.Vector3(-Math.cos(p) * Math.cos(f), Math.sin(f), Math.sin(p) * Math.cos(f));
  };
  const orient = c => { // кватернион: точка города на +Y, север в -Z
    const p = llv(c.lat, c.lon), q1 = new THREE.Quaternion().setFromUnitVectors(p, new THREE.Vector3(0, 1, 0));
    const n = llv(c.lat + .01, c.lon).sub(p).normalize().applyQuaternion(q1); n.y = 0; n.normalize();
    return new THREE.Quaternion().setFromUnitVectors(n, new THREE.Vector3(0, 0, -1)).multiply(q1);
  };
  const marks = CITIES.map(c => { const s = labelSprite(c.name); s.position.copy(llv(c.lat, c.lon).multiplyScalar(R_EARTH)); earthPivot.add(s); return s; });

  let active = null, busy = false;
  const qNow = new THREE.Quaternion();
  const out = {group: root, stage: 'custom', noShadow: true, units: 'м', actions: [], ui: []};
  const hud = document.createElement('span'); hud.className = 'chip'; hud.style.alignSelf = 'center';
  const sel = document.createElement('div'); sel.className = 'ctl'; sel.style.margin = 0;
  const btns = CITIES.map(c => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = c.name; b.setAttribute('aria-pressed', 'false'); b.addEventListener('click', () => go(c)); sel.appendChild(b); return b; });
  const view = document.createElement('div'); view.className = 'ctl'; view.style.margin = 0;
  const viewBtn = (label, d, polar, at) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn'; b.textContent = label; b.addEventListener('click', () => active && !busy && fly(d(active), polar, 1800, at ? at(active) : [0, 0])); view.appendChild(b); };
  viewBtn('Орбита', () => 9e6, .2); viewBtn('Город', c => c.W * 1.1, .95, c => [0, 0]); viewBtn('Улицы', () => 260, 1.2, c => c.street);
  view.appendChild(hud);
  out.ui = [sel, view];
  out.info = c => c ? `${c.name}: ${c.note}. Рельеф ${c.terrain.w}×${c.terrain.h} точек, шаг ${(c.mpt / 64).toFixed(0)} м.` : '';
  const info = document.createElement('p'); info.className = 'hint'; info.style.margin = '4px 0 0'; out.ui.push(info);

  // Перелёт камеры: расстояние до цели растёт/падает логарифмически, азимут сохраняется.
  const tmp = new THREE.Spherical();
  const ease = t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  const tween = (ms, f) => new Promise(ok => { const t0 = performance.now(); (function step() { const t = Math.min(1, (performance.now() - t0) / ms); f(ease(t)); t < 1 ? requestAnimationFrame(step) : ok(); })(); });
  function fly(dist, polar, ms, at) {
    const off = camera.position.clone().sub(controls.target); tmp.setFromVector3(off); const d0 = tmp.radius, p0 = tmp.phi, t0 = controls.target.clone();
    return tween(ms, k => {
      tmp.radius = Math.exp(Math.log(d0) + (Math.log(dist) - Math.log(d0)) * k); tmp.phi = p0 + (polar - p0) * k;
      if (at) controls.target.set(t0.x + (at[0] - t0.x) * k, t0.y, t0.z + (at[1] - t0.z) * k);
      camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(tmp)); controls.update(); });
  }
  async function go(c) {
    if (busy || c === active) return; busy = true; btns.forEach((b, i) => b.disabled = true);
    hud.textContent = 'Загрузка ' + c.name + '…';
    try {
      const loading = loadCity(c, texLoader);
      if (active) { await fly(4e6, .3, 1300, [0, 0]); patch.clear(); }
      await loading;
      if (active) { // повернуть шар так, чтобы новый город оказался под камерой
        const q0 = earthPivot.quaternion.clone(), q1 = orient(c);
        await tween(1600, k => earthPivot.quaternion.slerpQuaternions(q0, q1, k));
      } else { earthPivot.quaternion.copy(orient(c)); camera.position.set(0, 1.4e7, 1e6); controls.target.set(0, 0, 0); controls.update(); }
      active = c; patch.add(c.mesh); btns.forEach((b, i) => b.setAttribute('aria-pressed', CITIES[i] === c));
      info.textContent = out.info(c) + ' Сетка сцены: ' + c.stats.tris.toLocaleString('ru') + ' треугольников.';
      await fly(c.W * 1.15, .95, 2600, [0, 0]);
    } catch (e) { console.error(e); hud.textContent = 'Ошибка: ' + e.message; }
    btns.forEach(b => b.disabled = false); busy = false;
  }
  out.setup = () => {
    controls.autoRotate = false; controls.screenSpacePanning = false; controls.minDistance = 25; controls.maxDistance = 3.5e7; controls.zoomSpeed = 1.4;
    if (!active) go(CITIES[0]);
  };
  const sky = new THREE.Color(0xa9c3dd), space = new THREE.Color(0x03040a), col = new THREE.Color();
  out.tick = () => {
    const d = camera.position.distanceTo(controls.target), alt = camera.position.y;
    camera.near = Math.max(.3, d * .004); camera.far = Math.max(2e5, d * 4 + 3e7 * (d > 1e6)); camera.updateProjectionMatrix();
    controls.maxPolarAngle = d < 4e4 ? Math.min(Math.PI / 2 - .02, 1.52) : Math.PI;
    // фон: дымка у земли, чёрный космос на высоте
    const t = THREE.MathUtils.smoothstep(alt, 2e4, 3e5); col.copy(sky).lerp(space, t); scene.background = col; if (scene.fog) scene.fog.color.copy(col);
    scene.fog ??= new THREE.FogExp2(0xa9c3dd, 0); scene.fog.density = d < 2e5 ? 1 / Math.max(d * 5, 4500) : 0;
    patch.visible = d < 2.5e5;
    marks.forEach((s, i) => { s.visible = d > 3e5 || (CITIES[i] === active && d > 1.5e4 && d > 1e5); const k = d * .11; s.scale.set(k * 2.6, k, 1); });
    // цель следует за рельефом: плавная посадка при панорамировании
    if (active && patch.visible) {
      const c = active, hw = c.W / 2 - 50, hh = c.H / 2 - 50, tg = controls.target;
      const nx = THREE.MathUtils.clamp(tg.x, -hw, hw), nz = THREE.MathUtils.clamp(tg.z, -hh, hh), ny = tg.y + (heightAt(c, nx, nz) - tg.y) * .15;
      camera.position.add(new THREE.Vector3(nx - tg.x, ny - tg.y, nz - tg.z)); tg.set(nx, ny, nz);
    }
    hud.textContent = busy && !active ? 'Загрузка…' : d > 1e6 ? `расстояние ${(d / 1000).toFixed(0)} км` : d > 1500 ? `расстояние ${(d / 1000).toFixed(1)} км` : `расстояние ${d.toFixed(0)} м`;
  };
  out.text = ['Города в 3D', 'Рельеф из DEM Terrarium, ортофото как текстура и здания, выдавленные из контуров и высот OpenFreeMap (те же файлы .bin и .dem, что читает Studio). Колесо мыши плавно приближает от орбиты до улиц, правая кнопка двигает, левая вращает. Кнопки сверху перелетают в другой город.', 'реальные данные · фасады и окна условные'];
  return out;
}
