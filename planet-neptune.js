// Нептун: ветры по профилю Вояджера-2, Большое тёмное пятно, ретроградный Тритон,
// мини-расчёт возмущения Урана. Рассчитано: направление на Солнце (интегратор Studio),
// ось IAU с прецессией, сдвиг облаков u(φ)/(R cos φ), дрейф пятна, GM по Кеплеру,
// предел Роша, Уран с Нептуном и без (Йошида-4). Стилизация: вид облаков, пятно,
// перезапуск сдвига, дуги кольца Адамса, размер Тритона.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const DEG = Math.PI / 180, OBL = 23.4392911 * DEG, AU = 149597870.7, G_SI = 6.6743e-20; // km³/(kg s²)
const [P, ORBIT, PERT] = await Promise.all([
  fetch('planet-data/neptune/neptune.json').then((r) => r.json()),
  fetch('planet-data/neptune/orbit.json').then((r) => r.json()),
  fetch('planet-data/neptune/perturbation.json').then((r) => r.json()),
]);
const R = P.R_eq_km, TR = P.triton;

// ---------- pure core ----------
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const fmt = (x, d = 0) => x.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });
const yearOf = (y) => { const Y = Math.floor(y), m = Math.floor((y - Y) * 12); return `${['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'][m]} ${Y}`; };
function equToEcl(ra, dec) {
  const [a, d] = [ra * DEG, dec * DEG];
  const x = Math.cos(d) * Math.cos(a), y = Math.cos(d) * Math.sin(a), z = Math.sin(d);
  return [x, y * Math.cos(OBL) + z * Math.sin(OBL), -y * Math.sin(OBL) + z * Math.cos(OBL)];
}
// IAU 2015 Neptune pole with the N precession term; T in Julian centuries.
function pole(year) {
  const T = (year - 2000) / 100, N = (357.85 + 52.316 * T) * DEG;
  return equToEcl(P.pole_ra + 0.70 * Math.sin(N), P.pole_dec - 0.51 * Math.cos(N));
}
function helio(year, track = ORBIT.neptune) {
  const k = Math.min(359.999, Math.max(0, year - 2000 + 180)), i = Math.floor(k), f = k - i, a = track[i], b = track[i + 1];
  return [0, 1, 2].map((j) => a[j] + f * (b[j] - a[j]));
}
const orbitNormal = (track) => norm(track.slice(0, -1).reduce((n, r, i) => cross(r, track[i + 1]).map((x, k) => n[k] + x), [0, 0, 0]));
const N_ORB = orbitNormal(ORBIT.neptune);
const obliquity = (p) => Math.acos(dot(p, N_ORB)) / DEG;
const lonDeg = (r) => (Math.atan2(r[1], r[0]) / DEG + 360) % 360;
// Zonal wind, m/s (Sromovsky et al. 1993), φ in degrees.
const W = P.wind_fit;
const wind = (phi) => W.u0_ms + W.a2 * phi ** 2 + W.a4 * phi ** 4;
const ROT_S = P.rot_period_h * 3600;
// Period of a cloud at latitude φ in the inertial frame, hours.
const cloudPeriod = (phi) => { const c = 2 * Math.PI * R * Math.cos(phi * DEG); return c / (c / ROT_S + wind(phi) / 1000) / 3600; };
const GM_SYS = P.GM_km3s2 + P.GM_triton_km3s2;
const kepGM = 4 * Math.PI ** 2 * TR.a_km ** 3 / (Math.abs(TR.period_d) * 86400) ** 2;
const density = (gm, r) => 3 * gm / G_SI / (4 * Math.PI * r ** 3) / 1e12; // g/cm³
const rhoN = density(P.GM_km3s2, R), rhoT = density(P.GM_triton_km3s2, TR.r_km);
const roche = 2.44 * R * Math.cbrt(rhoN / rhoT);

// Five-body Yoshida-4 integration from 1820.0 (barycentric au, au/day).
function integrate({ withNeptune, years = 50, h = 4 }) {
  const names = ['sun', 'jupiter', 'saturn', 'uranus', 'neptune'].filter((n) => withNeptune || n !== 'neptune');
  const p = names.map((n) => [...PERT.start[n].p]), v = names.map((n) => [...PERT.start[n].v]), g = names.map((n) => PERT.gm[n]);
  const m = names.length, iu = names.indexOf('uranus');
  const acc = () => {
    const a = p.map(() => [0, 0, 0]);
    for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) {
      const dx = p[j][0] - p[i][0], dy = p[j][1] - p[i][1], dz = p[j][2] - p[i][2], r2 = dx * dx + dy * dy + dz * dz, r3 = r2 * Math.sqrt(r2);
      a[i][0] += g[j] * dx / r3; a[i][1] += g[j] * dy / r3; a[i][2] += g[j] * dz / r3;
      a[j][0] -= g[i] * dx / r3; a[j][1] -= g[i] * dy / r3; a[j][2] -= g[i] * dz / r3;
    }
    return a;
  };
  const energy = () => {
    let e = 0;
    for (let i = 0; i < m; i++) {
      e += 0.5 * g[i] * dot(v[i], v[i]);
      for (let j = i + 1; j < m; j++) e -= g[i] * g[j] / Math.hypot(p[j][0] - p[i][0], p[j][1] - p[i][1], p[j][2] - p[i][2]);
    }
    return e;
  };
  const w1 = 1 / (2 - Math.cbrt(2)), w0 = 1 - 2 * w1, c = [w1 / 2, (w0 + w1) / 2, (w0 + w1) / 2, w1 / 2], d = [w1, w0, w1];
  const perYear = Math.round(365.25 / h), step = 365.25 / perYear, E0 = energy();
  const helioU = () => [0, 1, 2].map((k) => p[iu][k] - p[0][k]);
  const out = [helioU()];
  for (let y = 1; y <= years; y++) {
    for (let s = 0; s < perYear; s++) for (let q = 0; q < 4; q++) {
      for (let i = 0; i < m; i++) for (let k = 0; k < 3; k++) p[i][k] += c[q] * step * v[i][k];
      if (q < 3) { const a = acc(); for (let i = 0; i < m; i++) for (let k = 0; k < 3; k++) v[i][k] += d[q] * step * a[i][k]; }
    }
    out.push(helioU());
  }
  return { uranus: out, drift: Math.abs(energy() / E0 - 1) };
}
const wrap180 = (x) => ((x + 540) % 360) - 180;

// ---------- 3D shell ----------
const stage = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 5000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.minDistance = 1.5; controls.maxDistance = 300;
const V = (e) => new THREE.Vector3(e[0], e[2], -e[1]);
{
  const g = new THREE.BufferGeometry(), n = 2500, pos = new Float32Array(n * 3);
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) { const u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u); pos.set([1500 * s * Math.cos(t), 1500 * u, 1500 * s * Math.sin(t)], i * 3); }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x8899aa, size: 1.3, sizeAttenuation: false })));
}
scene.add(new THREE.AmbientLight(0x223355, 0.3));
const sunLight = new THREE.DirectionalLight(0xffffff, 3.0); scene.add(sunLight, sunLight.target);
const sunSprite = new THREE.Mesh(new THREE.SphereGeometry(3, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff2c0 })); scene.add(sunSprite);
const eq = new THREE.Group(); scene.add(eq);

const tex = await new THREE.TextureLoader().loadAsync('planet-data/neptune/texture.jpg');
tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping; tex.anisotropy = 8;
const uniforms = {
  map: { value: tex }, sunDir: { value: new THREE.Vector3(1, 0, 0) }, tWind: { value: 0 }, gain: { value: 1 },
  spotOn: { value: 1 }, spotLon: { value: 0 }, R: { value: R },
  u0: { value: W.u0_ms }, a2: { value: W.a2 }, a4: { value: W.a4 },
};
const planetMat = new THREE.ShaderMaterial({
  uniforms,
  vertexShader: `varying vec2 vUv; varying vec3 vN;
    void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
  fragmentShader: `uniform sampler2D map; uniform vec3 sunDir; uniform float tWind, gain, spotOn, spotLon, R, u0, a2, a4;
    varying vec2 vUv; varying vec3 vN;
    const float PI = 3.14159265; const float T = 172800.;
    float rate(float phiDeg){ float u = u0 + a2*phiDeg*phiDeg + a4*phiDeg*phiDeg*phiDeg*phiDeg;
      return gain * u / (R * 1000. * max(cos(radians(phiDeg)), 0.05)); } // rad/s
    void main(){
      float phi = (vUv.y - .5) * 180.;
      float w = rate(phi);
      float a = fract(tWind / T), b = fract(tWind / T + .5);
      vec3 cA = texture2D(map, vec2(vUv.x - w * a * T / (2.*PI), vUv.y)).rgb;
      vec3 cB = texture2D(map, vec2(vUv.x - w * b * T / (2.*PI), vUv.y)).rgb;
      float wa = 1. - abs(2.*a - 1.);
      vec3 col = mix(cB, cA, wa);
      if (spotOn > .5) {
        float lon = vUv.x * 2. * PI;
        float dl = mod(lon - spotLon + PI, 2.*PI) - PI;
        float dx = dl * cos(radians(phi)) * R, dy = radians(phi + 20.) * R;
        float e = (dx/6500.)*(dx/6500.) + (dy/3300.)*(dy/3300.);
        col = mix(col, col * vec3(.28,.36,.7), smoothstep(1.05, .55, e));
        float rim = smoothstep(.95, 1.15, e) * smoothstep(1.6, 1.2, e) * smoothstep(0., -2000., dy);
        col = mix(col, vec3(.95,.97,1.), .75 * rim);
        float sx = mod(lon - spotLon + .55 + PI, 2.*PI) - PI, sy = radians(phi + 41.) * R;
        float s = (sx*cos(radians(phi))*R/1600.)*(sx*cos(radians(phi))*R/1600.) + (sy/700.)*(sy/700.);
        col = mix(col, vec3(.97), .85 * smoothstep(1., .3, s));
      }
      float mu = max(dot(normalize(vN), sunDir), 0.);
      vec3 lit = col * (0.03 + 1.15 * pow(mu, 0.85));
      gl_FragColor = vec4(lit, 1.);
      #include <colorspace_fragment>
    }`,
});
const planet = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 80), planetMat);
planet.scale.y = 1 - 0.0171; // flattening (24341/24764)
eq.add(planet);
document.getElementById('loading').remove();

const axisGroup = new THREE.Group(); eq.add(axisGroup);
axisGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -1.8, 0), new THREE.Vector3(0, 1.8, 0)]), new THREE.LineBasicMaterial({ color: 0x9fc4ff })));
const circle = (r, n = 160) => { const pts = []; for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2; pts.push(new THREE.Vector3(r * Math.cos(a), 0, -r * Math.sin(a))); } return pts; };
axisGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(circle(1.005)), new THREE.LineBasicMaterial({ color: 0x9fc4ff, transparent: true, opacity: 0.6 })));
const eqPlane = new THREE.Mesh(new THREE.RingGeometry(1.0, TR.a_km / R * 1.12, 96), new THREE.MeshBasicMaterial({ color: 0x4f7fd0, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }));
eqPlane.rotation.x = -Math.PI / 2; axisGroup.add(eqPlane);
// prograde spin arrow on the equator (blue)
const spinArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(1.35, 0, 0), 0.6, 0x6fb7ff, 0.2, 0.12); axisGroup.add(spinArrow);

// rings
const ringGroup = new THREE.Group(); eq.add(ringGroup);
for (const r of P.rings) {
  const w = r.dust ? r.w_km : Math.max(r.w_km, 150);
  const m = new THREE.Mesh(new THREE.RingGeometry((r.r_km - w / 2) / R, (r.r_km + w / 2) / R, 256, 1), new THREE.MeshBasicMaterial({ color: 0x9aa3b4, side: THREE.DoubleSide, transparent: true, opacity: r.dust ? 0.06 : 0.3, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; ringGroup.add(m);
}
// Adams ring arcs (Fraternité, Égalité, Liberté, Courage) — stylized positions
for (const [start, len] of [[0, 9.6], [12, 4], [18, 4], [26, 1]]) {
  const r = 62932 / R, m = new THREE.Mesh(new THREE.RingGeometry(r - 0.012, r + 0.012, 64, 1, start * DEG, len * DEG), new THREE.MeshBasicMaterial({ color: 0xd8dde6, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }));
  m.rotation.x = -Math.PI / 2; ringGroup.add(m);
}

// Triton: orbit tilted by i = 156.9° about the local X (node) axis → retrograde
const tritonGroup = new THREE.Group(); eq.add(tritonGroup);
const tilt = new THREE.Group(); tilt.rotation.x = TR.i_deg * DEG; tritonGroup.add(tilt);
const aT = TR.a_km / R;
tilt.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(circle(aT, 256)), new THREE.LineBasicMaterial({ color: 0xffa860, transparent: true, opacity: 0.6 })));
const triton = new THREE.Mesh(new THREE.SphereGeometry(3 * TR.r_km / R, 32, 20), new THREE.MeshStandardMaterial({ color: TR.color, roughness: 0.9 }));
tilt.add(triton);
const tritonArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(), 2.2, 0xffa040, 0.5, 0.3); tilt.add(tritonArrow);
const tritonPole = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 3, 0xffa040, 0.35, 0.2); tilt.add(tritonPole);

const labels = [];
function label(html, obj) { const el = document.createElement('div'); el.className = 'label'; el.innerHTML = html; stage.append(el); labels.push({ el, obj }); }
label('Тритон<small>ретроградно, i = 156,9°</small>', triton);
const poleTip = new THREE.Object3D(); poleTip.position.set(0, 1.85, 0); axisGroup.add(poleTip); label('С (IAU)<small>16,11 ч</small>', poleTip);
const tPoleTip = new THREE.Object3D(); tPoleTip.position.set(0, 3.1, 0); tilt.add(tPoleTip); label('L Тритона', tPoleTip);
const adams = new THREE.Object3D(); adams.position.set(62932 / R * Math.cos(5 * DEG), 0, -62932 / R * Math.sin(5 * DEG)); ringGroup.add(adams); label('дуги кольца Адамса', adams);
label('Солнце', sunSprite);

// ---------- state & UI ----------
const $ = (id) => document.getElementById(id);
let year = +$('year').value, tWind = 0, last = performance.now(), spotLon = 4.2;
$('year').addEventListener('input', (e) => (year = +e.target.value));
const vis = { cTriton: tritonGroup, cRings: ringGroup, cAxis: axisGroup };
for (const id in vis) $(id).onchange = (e) => (vis[id].visible = e.target.checked);
$('cSpot').onchange = (e) => (uniforms.spotOn.value = e.target.checked ? 1 : 0);
$('cLabels').onchange = (e) => labels.forEach((l) => (l.el.style.display = e.target.checked ? '' : 'none'));
const gain = () => ($('cWind').checked ? +$('windGain').value : 0);
function view(kind) {
  const s = V(helio(year).map((x) => -x)).normalize(), up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3().crossVectors(s, up).normalize();
  if (kind === 'near') camera.position.copy(s.clone().multiplyScalar(4.5).addScaledVector(side, 2.5).addScaledVector(up, 1.2));
  else if (kind === 'triton') camera.position.copy(s.clone().multiplyScalar(30).addScaledVector(side, 25).addScaledVector(up, 18));
  else camera.position.copy(new THREE.Vector3(34, 0.4, 0).applyQuaternion(eq.quaternion)); // along Triton's node line: both planes edge-on, 23.1° apart
  controls.target.set(0, 0, 0);
}
$('vNear').onclick = () => view('near'); $('vTriton').onclick = () => view('triton'); $('vEdge').onclick = () => view('edge');
function resize() { const w = stage.clientWidth, h = stage.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
function orient() {
  const p = V(pole(year)).normalize();
  eq.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p);
}
orient(); view('near');

const spotRate = wind(-20) / (R * 1000 * Math.cos(20 * DEG)); // rad/s relative to the 16.11 h frame
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const speed = +$('speed').value, dDays = speed * dt;
  year += dDays / 365.25; if (year > 2150) year = 1850;
  if (speed) $('year').value = year.toFixed(2);
  tWind += dDays * 86400 * (gain() > 0 ? 1 : 0);
  spotLon += spotRate * gain() * dDays * 86400;
  orient();
  const days = (year - 2000) * 365.25, sEcl = norm(helio(year).map((x) => -x)), s = V(sEcl).normalize();
  sunLight.position.copy(s).multiplyScalar(60); sunSprite.position.copy(s).multiplyScalar(300);
  uniforms.sunDir.value.copy(s); uniforms.tWind.value = tWind; uniforms.gain.value = gain(); uniforms.spotLon.value = spotLon;
  planet.rotation.y = 2 * Math.PI * ((days * 86400 / ROT_S) % 1);
  const th = 2 * Math.PI * days / Math.abs(TR.period_d) + 1.1;
  triton.position.set(aT * Math.cos(th), 0, -aT * Math.sin(th));
  tritonArrow.position.copy(triton.position); tritonArrow.setDirection(new THREE.Vector3(-Math.sin(th), 0, -Math.cos(th)));
  const delta = Math.asin(dot(pole(year), sEcl)) / DEG;
  $('hud').innerHTML = `<b>${yearOf(year)}</b> · r = ${fmt(Math.hypot(...helio(year)), 2)} а. е.<br>подсолнечная широта <b>${fmt(delta, 1)}°</b>, наклон оси ${fmt(obliquity(pole(year)), 2)}°<br>`
    + `ветер на экваторе ${fmt(wind(0) * 3.6 * gain())} км/ч${gain() > 1 ? ' (×' + gain() + ' для наглядности)' : ''}<br>пятно на 20° ю. ш.: ${fmt(wind(-20) * 3.6)} км/ч<br>Тритон: период ${fmt(Math.abs(TR.period_d), 4)} сут, ретроградно`;
  controls.update(); renderer.render(scene, camera);
  const w = stage.clientWidth, h = stage.clientHeight, v = new THREE.Vector3(), cd = camera.getWorldDirection(new THREE.Vector3());
  for (const l of labels) {
    l.obj.getWorldPosition(v); const behind = v.clone().sub(camera.position).dot(cd) < 0; v.project(camera);
    l.el.style.visibility = behind ? 'hidden' : 'visible';
    l.el.style.transform = `translate(-50%,-100%) translate(${(v.x + 1) / 2 * w}px,${(1 - v.y) / 2 * h}px)`;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- charts & tables ----------
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function fit(cv) { const r = cv.getBoundingClientRect(), k = Math.min(devicePixelRatio, 2); cv.width = r.width * k; cv.height = r.height * k; const c = cv.getContext('2d'); c.setTransform(k, 0, 0, k, 0, 0); return [c, r.width, r.height]; }
function axes(c, W, H, L, B, xs, ys, xl, yl) {
  c.fillStyle = css('--surface'); c.fillRect(0, 0, W, H);
  c.strokeStyle = css('--line'); c.lineWidth = 1; c.fillStyle = css('--muted'); c.font = '11px ' + css('--mono');
  const pw = W - L - 12, ph = H - B - 10, X = (x) => L + (x - xs[0]) / (xs[1] - xs[0]) * pw, Y = (y) => 10 + (1 - (y - ys[0]) / (ys[1] - ys[0])) * ph;
  for (const x of xl) { c.beginPath(); c.moveTo(X(x), 10); c.lineTo(X(x), 10 + ph); c.stroke(); c.fillText(x, X(x) - 12, H - 6); }
  for (const y of yl) { c.beginPath(); c.moveTo(L, Y(y)); c.lineTo(L + pw, Y(y)); c.stroke(); c.fillText(fmt(y), 4, Y(y) + 4); }
  return { X, Y, pw, ph };
}
function drawWind() {
  const [c, W, H] = fit($('wind')), { X, Y } = axes(c, W, H, 48, 22, [-90, 90], [-1600, 1300], [-90, -60, -30, 0, 30, 60, 90], [-1500, -1000, -500, 0, 500, 1000]);
  c.strokeStyle = css('--accent'); c.lineWidth = 2; c.beginPath();
  for (let f = -75; f <= 75; f += 1) c[f === -75 ? 'moveTo' : 'lineTo'](X(f), Y(wind(f) * 3.6)); c.stroke();
  c.fillStyle = css('--warn'); c.beginPath(); c.arc(X(-20), Y(wind(-20) * 3.6), 4, 0, 7); c.fill(); c.fillText('пятно', X(-20) + 6, Y(wind(-20) * 3.6) + 14);
  c.fillStyle = css('--muted'); c.fillText('широта φ, данные Вояджера ±75°', 56, 22);
}
function windTable() {
  const rows = [0, -20, 50, 70].map((f) => `<tr><td class="n">${f}°</td><td class="n">${fmt(wind(f))}</td><td class="n">${fmt(wind(f) * 3.6)}</td><td class="n">${fmt(cloudPeriod(f), 2)}</td></tr>`).join('');
  $('windTable').innerHTML = `<tr><th>φ</th><th>u, м/с</th><th>км/ч</th><th>Период облака, ч</th></tr>${rows}<tr><td colspan="4" class="note">Недра: 16,11 ч. Облака на экваторе отстают, на 50–70° обгоняют.</td></tr>`;
}
function tritonTable() {
  $('tritonTable').innerHTML = `<tr><th>Величина</th><th>Значение</th></tr>
    <tr><td>a</td><td class="n">${fmt(TR.a_km)} км = ${fmt(aT, 2)} R<sub>N</sub></td></tr>
    <tr><td>T (<code>satellites.rs</code>, знак — направление)</td><td class="n">${fmt(TR.period_d, 4)} сут</td></tr>
    <tr><td>i к экватору Нептуна (JPL)</td><td class="n">${fmt(TR.i_deg, 3)}°</td></tr>
    <tr><td>Радиус</td><td class="n">${fmt(TR.r_km, 1)} км</td></tr>
    <tr><td>Скорость по орбите</td><td class="n">${fmt(2 * Math.PI * TR.a_km / (Math.abs(TR.period_d) * 86400), 2)} км/с</td></tr>`;
  $('rocheNote').innerHTML = `Плотности из GM и радиусов: Нептун ${fmt(rhoN, 3)} г/см³, Тритон ${fmt(rhoT, 3)} г/см³. Жидкостный предел Роша ${fmt(roche)} км = ${fmt(roche / R, 2)} R<sub>N</sub>, Тритон сейчас в ${fmt(TR.a_km / roche, 1)} раза дальше. Ретроградный спутник отдаёт момент вращению планеты и медленно приближается к пределу, где приливы его разорвут.`;
  $('kepNote').innerHTML = `a = ${fmt(TR.a_km)} км, |T| = ${fmt(Math.abs(TR.period_d), 4)} сут → GM = ${fmt(kepGM)} км³/с², в <code>nbody.rs</code> ${fmt(GM_SYS)} (Нептун + Тритон). Отличие ${fmt((kepGM / GM_SYS - 1) * 100, 3)}%.`;
}
let PERT_RESULT = null;
function perturbation() {
  const t0 = performance.now();
  const A = integrate({ withNeptune: true }), B = integrate({ withNeptune: false });
  const ms = performance.now() - t0;
  const years = A.uranus.map((_, i) => 1820 + i);
  const dL = years.map((_, i) => wrap180(lonDeg(B.uranus[i]) - lonDeg(A.uranus[i])) * 3600);
  const err = PERT.reference.map((r, i) => wrap180(lonDeg(A.uranus[i]) - lonDeg(r.uranus)) * 3600);
  const sep = PERT.reference.map((r) => wrap180(lonDeg(r.neptune) - lonDeg(r.uranus)));
  let conj = null;
  for (let i = 1; i < sep.length; i++) if (sep[i - 1] * sep[i] < 0 && Math.abs(sep[i]) < 90) conj = 1820 + i - 1 + sep[i - 1] / (sep[i - 1] - sep[i]);
  const i1846 = 26, d1846 = dL[i1846] + (dL[i1846 + 1] - dL[i1846]) * 0.73;
  const lonN = lonDeg(helio(1846.73)), lonU = lonDeg(helio(1846.73, ORBIT.uranus));
  // ratio of Neptune's pull to the Sun's on Uranus at conjunction
  const k = Math.round(conj - 1820), rU = Math.hypot(...PERT.reference[k].uranus), dUN = Math.hypot(...PERT.reference[k].uranus.map((x, j) => x - PERT.reference[k].neptune[j]));
  const ratio = PERT.gm.neptune / PERT.gm.sun * (rU / dUN) ** 2;
  PERT_RESULT = { years, dL, err, conj, d1846, drift: Math.max(A.drift, B.drift), ms, lonN, lonU, ratio };
  $('ratio').textContent = ratio.toExponential(1).replace('e-', '·10⁻').replace('.', ',');
  drawPert();
  $('pertNote').innerHTML = `Синяя кривая — насколько Уран без Нептуна ушёл бы вперёд или назад по гелиоцентрической долготе. К открытию (сентябрь 1846) сдвиг ${fmt(d1846, 1)}″, максимум ${fmt(Math.max(...dL.map(Math.abs)), 1)}″ около ${years[dL.map(Math.abs).indexOf(Math.max(...dL.map(Math.abs)))]} года. Соединение Урана и Нептуна (равные долготы) по точкам Studio: ${yearOf(conj)}. Серая кривая — ошибка мини-модели против интегратора Studio (${fmt(Math.abs(err[26]), 1)}″ к 1846). Гелиоцентрическая долгота Нептуна 23.09.1846: ${fmt(lonN, 2)}°, Урана ${fmt(lonU, 2)}°. Расчёт двух вариантов по 50 лет занял ${fmt(ms)} мс.`;
  checks();
}
function drawPert() {
  if (!PERT_RESULT) return;
  const { years, dL, err, conj } = PERT_RESULT, ymax = Math.ceil(Math.max(...dL.map(Math.abs)) / 20) * 20 + 10;
  const [c, W, H] = fit($('pert')), { X, Y } = axes(c, W, H, 40, 22, [1820, 1870], [-ymax, ymax], [1820, 1830, 1840, 1850, 1860, 1870], [-60, -30, 0, 30, 60].filter((v) => Math.abs(v) <= ymax));
  c.strokeStyle = css('--muted'); c.lineWidth = 1.5; c.beginPath(); err.forEach((e, i) => c[i ? 'lineTo' : 'moveTo'](X(years[i]), Y(e))); c.stroke();
  c.strokeStyle = css('--accent'); c.lineWidth = 2.2; c.beginPath(); dL.forEach((e, i) => c[i ? 'lineTo' : 'moveTo'](X(years[i]), Y(e))); c.stroke();
  c.fillStyle = css('--warn'); c.font = '11px ' + css('--mono');
  for (const [x, t] of [[conj, 'соединение'], [1846.73, 'Галле']]) { c.fillRect(X(x) - 0.5, 10, 1.5, H - 32); c.fillText(t, X(x) + 4, 22); }
  c.fillStyle = css('--muted'); c.fillText('″', 30, 20);
}
function checks() {
  const p00 = pole(2000), oblN = obliquity(p00), oblMean = obliquity(equToEcl(P.pole_ra, P.pole_dec));
  const R_ = PERT_RESULT, maxU = Math.max(...Array.from({ length: 151 }, (_, i) => Math.abs(wind(i - 75)) * 3.6));
  const cosI = Math.cos(TR.i_deg * DEG);
  const list = [
    ['Наклон оси к орбите, полюс IAU с членом N (2000), как в nbody.rs', `${fmt(oblN, 2)}° (без члена N: ${fmt(oblMean, 2)}°)`, Math.abs(oblN - 28.32) < 0.1, '28,32° ± 0,1°'],
    ['GM по III закону Кеплера (Тритон) против nbody.rs', `${fmt((kepGM / GM_SYS - 1) * 100, 3)}%`, Math.abs(kepGM / GM_SYS - 1) < 0.003, 'отличие < 0,3%'],
    ['Тритон ретроградный: cos i < 0', fmt(cosI, 4), cosI < 0 && TR.period_d < 0, 'знак согласован с периодом в satellites.rs'],
    ['Ветер на экваторе', `${fmt(wind(0) * 3.6)} км/ч`, Math.abs(wind(0) + 398) < 1, '−398 м/с (Sromovsky 1993)'],
    ['Максимум |u| по профилю, φ ∈ [−75°, 75°]', `${fmt(maxU)} км/ч`, maxU < 2200, 'не больше ~2100 км/ч'],
    ['Мини-модель с Нептуном против интегратора Studio, 1846', R_ ? `${fmt(Math.abs(R_.err[26]), 2)}″` : '…', R_ && Math.abs(R_.err[26]) < 10, '< 10″ (нет внутренних планет и ОТО)'],
    ['Дрейф энергии Йошида-4 за 50 лет', R_ ? R_.drift.toExponential(1) : '…', R_ && R_.drift < 1e-8, '< 10⁻⁸'],
    ['Соединение Урана и Нептуна', R_ ? yearOf(R_.conj) : '…', R_ && R_.conj > 1821 && R_.conj < 1823, '1821–1822'],
    ['Сдвиг Урана без Нептуна к 1846 году заметен', R_ ? `${fmt(R_.d1846, 1)}″` : '…', R_ && Math.abs(R_.d1846) > 20, '> 20″ (точность меридианных наблюдений 1840-х — несколько ″)'],
  ];
  $('checks').innerHTML = '<tr><th>Проверка</th><th>Значение</th><th>Критерий</th><th>Итог</th></tr>' + list.map(([n, v, ok, c]) => `<tr><td>${n}</td><td class="n">${v}</td><td class="note">${c}</td><td><span class="st ${ok === undefined || ok === null ? 'wait' : ok ? 'ok' : 'no'}">${ok === null || ok === undefined ? 'считаю' : ok ? 'пройдена' : 'не пройдена'}</span></td></tr>`).join('');
}
function renderTex() {
  if (!window.katex) return setTimeout(renderTex, 100);
  document.querySelectorAll('[data-tex]').forEach((el) => katex.render(el.dataset.tex, el, { displayMode: true, throwOnError: false }));
}
drawWind(); windTable(); tritonTable(); checks(); renderTex();
setTimeout(perturbation, 50);
addEventListener('resize', () => { drawWind(); drawPert(); });
window.__neptune = { wind, cloudPeriod, pole, obliquity, integrate, get result() { return PERT_RESULT; } };
