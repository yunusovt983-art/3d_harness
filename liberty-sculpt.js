// Лицо, складки и подвесные плиссе статуи Свободы: порт crates/harness_ide/src/atmosphere/globe/city/orbit/mesh/harbor/portrait.rs
// (relief, Phong-тесселяция, split_face, soften_jaw). Те же константы; работаем в исходных метрах меши Mint, потом тот же перенос x,y × 0,78 и z → 22 + z × 0,75.
// Различие: ограничение z по [31,5; 84,3] и regalia::fit не переносились — корона и факел остаются из исходной меши.
const ramp = x => { const u = Math.min(1, Math.max(0, x)); return u * u * (3 - 2 * u); };
const bell = t => Math.exp(-t * t);
const g2 = (dx, dz) => bell(dx) * bell(dz);

// Возвращает [x, y, z, тень].
function relief(x, y, z) {
  const u = x - .44, a = Math.abs(u);
  if (z > 70.2 && z < 75.95 && a < 2.8 && y > 0) {
    const front = ramp(y / 1.3);
    const jaw = front * ramp((z - 70.2) * 1.65) * ramp((73.66 - z) * .43) * ramp((2.8 - a) * 1.25);
    const mask = ramp((y - .44) * 1.6) * ramp((2.06 - a) * 2.2) * ramp((z - 70.5) * 2.8) * ramp((75.95 - z) * 1.6);
    const eye = (a - .9) / .49, v = z - 73.88 - .027 * eye, arch = 1 - eye * eye;
    const upper = v - .185 * arch, lower = v + .151 * arch, lid = ramp(arch * 2.7);
    const brow = g2(eye * .68, (v - .315 - .104 * arch) / .214), socket = g2(eye * .78, v / .345), iris = g2(eye * 2.6, (v - .035) / .15);
    const rim = lid * (.059 * bell(upper / .061) + .026 * bell(lower / .06) - .035 * bell((upper - .107) / .046));
    const cheek = g2((a - .995) / .59, (z - 73.16) / .58), bridge = g2(a / .285, (z - 73.59) / .89), nose = g2(a / .24, (z - 72.91) / .246);
    const wing = g2((a - .337) / .142, (z - 72.86) / .156), nostril = g2((a - .293) / .101, (z - 72.786) / .063);
    const mouth = z - 72.08 + .035 * (a / .63) ** 2 - .036 * bell((a - .208) / .13), lips = ramp((.806 - a) * 3.3), seam = lips * bell(mouth / .034);
    const base = 2.328 - .166 * a * a + .083 * bell((z - 74.92) / .61) - .075 * bell((z - 71.21) / .52) - .23 * ramp((71.27 - z) * 2);
    const d = .105 * brow - .18 * socket + rim + .128 * g2(eye * 1.14, v / .192) - .027 * iris + .113 * cheek + .273 * bridge + .344 * nose + .19 * wing - .083 * nostril
      + .029 * g2((a - .119) / .073, (z - 72.47) / .18) + .078 * g2(a / .75, (z - 72.08) / .44)
      + lips * (.136 * bell((mouth - .082) / .107) + .153 * bell((mouth + .117) / .118)) - .048 * seam - .041 * g2(a / .42, (z - 71.8) / .077) + .119 * g2(a / .55, (z - 71.4) / .265);
    const shade = .237 * socket + .35 * seam + .49 * nostril + lid * (.29 * bell((upper + .045) / .04) + .31 * iris);
    return [x - u * .198 * jaw, y + mask * (base + d - y), z + .105 * jaw * Math.min(Math.sqrt(a * a + .085), 1.7), mask * shade];
  }
  const body = ramp((z - 32) / 2) * ramp((69 - z) / 3) * ramp((6.3 - Math.abs(x)) / 1.6);
  if (body === 0) return [x, y, z, 0];
  const front = ramp((y - .5) / 1.8), fan = x - 2.1 + (66 - z) * .92 + .044 * (x - 1) ** 2;
  const fall = x - .28 * Math.sin(.22 * z + x * .55) - .085 * Math.max(z - 48, 0);
  const fold = s => bell(s) - .69 * bell((s - 1.42) * 1.48);
  const sash = fold(fan / .42) + .72 * fold((fan - 1.23) / .32) + .54 * fold((fan + 1.24) / .33);
  const pleats = fold((fall - 1.45) / .36) + .8 * fold((fall + 1.32) / .41) + .65 * fold((fall - 3) / .32) + .56 * fold((fall + 3.38) / .42) + .37 * fold(fall / .3);
  const hem = ramp((45 - z) / 5);
  const d = body * (front * .22 * sash * bell((z - 61) / 6) + .18 * pleats * ramp((66 - z) / 9) + .071 * hem * Math.sin(6.4 * fall + .35 * z)
    + .098 * front * ramp(-x - 2) * ramp((z - 60) / 4) * Math.sin(5 * x - 2.1 * z));
  const r = Math.max(Math.hypot(x, y), 1);
  return [x + d * x / r, y + d * y / r, z, Math.max(-d * 1.25, 0)];
}

const jawWeight = (x, y, z) => .58 * ramp((y - .18) * 3) * ramp((1.46 - Math.abs(x - .3432)) * 3) * ramp((z - 74.4) * 4) * ramp((75.64 - z) * 4);

// faces: Float32Array из треугольников [x,y,z]×3 в системе меши Mint (восток, юг, вверх).
// Возвращает {pos, shade}: позиции в системе Studio (x,y × 0,78; z = 22 + z × 0,75), три вершины на треугольник.
export function sculpt(faces) {
  const sums = new Map(), key = (x, y, z) => `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
  const n = faces.length / 9;
  for (let f = 0; f < n; f++) {
    const o = f * 9, ux = faces[o + 3] - faces[o], uy = faces[o + 4] - faces[o + 1], uz = faces[o + 5] - faces[o + 2];
    const vx = faces[o + 6] - faces[o], vy = faces[o + 7] - faces[o + 1], vz = faces[o + 8] - faces[o + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    for (let k = 0; k < 3; k++) { const kk = key(faces[o + k * 3], faces[o + k * 3 + 1], faces[o + k * 3 + 2]); const s = sums.get(kk) || [0, 0, 0]; s[0] += cx; s[1] += cy; s[2] += cz; sums.set(kk, s); }
  }
  const out = [], shade = [];
  const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  function split(corners, normals, t, w) {
    let best = 0, at = -1, mid = null;
    for (let i = 0; i < 3; i++) {
      const a = t[i], b = t[(i + 1) % 3], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, mz = (a[2] + b[2]) / 2;
      const fd = Math.max(70.5 - mz, mz - 75.6, .85 - my, Math.abs(mx - .44) - 1.95, 0);
      const step = Math.min(.037 + .32 * fd, .254 + .3 * Math.max(Math.abs(mx) - 6.5, 0), 1.25);
      const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
      if (d > step * step && d > best) { best = d; at = i; mid = [mx, my, mz]; }
    }
    if (at >= 0) {
      const i = at, j = (i + 1) % 3, k = (i + 2) % 3, c = t[k], wa = w[i], wb = w[j], wd = w[k], wm = [0, 1, 2].map(q => (wa[q] + wb[q]) / 2);
      split(corners, normals, [t[i], mid, c], [wa, wm, wd]); split(corners, normals, [mid, t[j], c], [wm, wb, wd]);
      return;
    }
    const posed = [];
    for (let kk = 0; kk < 3; kk++) {
      const p = t[kk].slice(), blend = .85 * ramp((p[2] - 32) / 3) * ramp((76.5 - p[2]) / 1.5);
      for (let i = 0; i < 3; i++) {
        const nn = normals[i], c = corners[i];
        const h = Math.max(-.45, Math.min(.45, nn[0] * (t[kk][0] - c[0]) + nn[1] * (t[kk][1] - c[1]) + nn[2] * (t[kk][2] - c[2])));
        for (let q = 0; q < 3; q++) p[q] -= nn[q] * h * w[kk][i] * blend;
      }
      const [x, y, z, s] = relief(p[0], p[1], p[2]);
      posed.push([x * .78, y * .78, 22 + z * .75, s]);
    }
    for (const q of posed) { out.push(q[0], q[1], q[2]); shade.push(q[3]); }
  }
  for (let f = 0; f < n; f++) {
    const o = f * 9, corners = [0, 1, 2].map(k => [faces[o + k * 3], faces[o + k * 3 + 1], faces[o + k * 3 + 2]]);
    const normals = corners.map(c => { const s = sums.get(key(...c)), len = Math.max(Math.hypot(...s), 1e-7); return [s[0] / len, s[1] / len, s[2] / len]; });
    split(corners, normals, corners, I);
  }
  const pos = Float32Array.from(out);
  softenJaw(pos);
  return {pos, shade: Float32Array.from(shade)};
}

// Сглаживание челюсти: диффузия вдоль рёбер сетки только для вершин с положительным весом.
function softenJaw(pos) {
  const ids = new Map(), P = [], links = [], copies = [];
  const tris = pos.length / 9;
  for (let t = 0; t < tris; t++) {
    let any = false;
    for (let i = 0; i < 3; i++) if (jawWeight(pos[t * 9 + i * 3], pos[t * 9 + i * 3 + 1], pos[t * 9 + i * 3 + 2]) > 0) { any = true; break; }
    if (!any) continue;
    const c = [0, 1, 2].map(i => {
      const x = pos[t * 9 + i * 3], y = pos[t * 9 + i * 3 + 1], z = pos[t * 9 + i * 3 + 2], k = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
      let id = ids.get(k); if (id === undefined) { id = P.length; ids.set(k, id); P.push([x, y, z]); }
      copies.push([t * 9 + i * 3, id]); return id;
    });
    links.push(c);
  }
  const w = P.map(p => jawWeight(p[0], p[1], p[2]));
  const sum = P.map(() => [0, 0, 0, 0]);
  for (let it = 0; it < 16; it++) {
    for (const s of sum) s.fill(0);
    for (const [a, b, c] of links) for (const [i, j] of [[a, b], [b, c], [c, a]]) {
      for (let k = 0; k < 3; k++) { sum[i][k] += P[j][k]; sum[j][k] += P[i][k]; }
      sum[i][3]++; sum[j][3]++;
    }
    for (let i = 0; i < P.length; i++) { const s = sum[i]; if (!s[3]) continue; for (let k = 0; k < 3; k++) P[i][k] += w[i] * (s[k] / s[3] - P[i][k]); }
  }
  for (const [idx, id] of copies) if (w[id] > 0) { pos[idx] = P[id][0]; pos[idx + 1] = P[id][1]; pos[idx + 2] = P[id][2]; }
}
