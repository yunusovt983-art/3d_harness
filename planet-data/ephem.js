// Shared ephemeris helpers for planet-moon.js and planet-mars.js.
// Restart states: solar-data/anchors.json (crates/harness_ide/assets/solar/anchors.bin,
// nbody.rs, Yoshida-6). Between yearly anchors the pages integrate their own
// reduced model (Yoshida-6, h = 1/128 day as nbody.rs) and compare the end point with the next anchor.
export const AU = 149597870.7;             // km
export const DAY = 86400;                  // s
export const YEAR = 365.25;
export const YEARS = 180;
export const UNIT = DAY * DAY / AU ** 3;   // km³/s² → au³/day²
export const J2000_MS = Date.UTC(2000, 0, 1, 12);
export const D2R = Math.PI / 180;
export const EPS = 23.4392911 * D2R;       // obliquity J2000, as nbody.rs SHAPE
// Parents of the 16 satellites (bodies 9..24), as PARENTS in nbody.rs.
export const PARENTS = [2, 3, 3, 4, 4, 4, 4, 5, 5, 5, 6, 6, 6, 6, 6, 7];
export const SUN = 8;

// ---------- vectors ----------
export const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
export const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const unit = a => scale(a, 1 / len(a));

// Equatorial (ICRF) → ecliptic J2000.
export const eqToEcl = v => [v[0], v[1] * Math.cos(EPS) + v[2] * Math.sin(EPS), -v[1] * Math.sin(EPS) + v[2] * Math.cos(EPS)];
export const radec = (ra, dec) => {
  const a = ra * D2R, d = dec * D2R;
  return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
};
// Body-fixed frame (ecliptic J2000) from IAU pole (α0, δ0) and prime meridian W, degrees.
export function bodyFrame(ra, dec, W) {
  const P = radec(ra, dec);
  const N = [-Math.sin(ra * D2R), Math.cos(ra * D2R), 0];   // ascending node of the body equator on the ICRF equator
  const M = cross(P, N);
  const w = W * D2R;
  const X = add(scale(N, Math.cos(w)), M, Math.sin(w));
  const Y = cross(P, X);
  return { X: eqToEcl(X), Y: eqToEcl(Y), Z: eqToEcl(P) };
}
// Longitude/latitude (deg, east-positive) of an ecliptic direction in a body frame.
export function lonLat(F, v) {
  const u = unit(v);
  return [Math.atan2(dot(u, F.Y), dot(u, F.X)) / D2R, Math.asin(Math.max(-1, Math.min(1, dot(u, F.Z)))) / D2R];
}

// ---------- dates ----------
export const dayOf = ms => (ms - J2000_MS) / 86400000;
export const dateOf = d => new Date(J2000_MS + d * 86400000);
export const iso = d => dateOf(d).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
export const isoDay = d => dateOf(d).toISOString().slice(0, 10);

// ---------- anchors ----------
export async function loadAnchors(url = 'solar-data/anchors.json') {
  const json = await (await fetch(url)).json();
  const bin = Uint8Array.from(atob(json.data), c => c.charCodeAt(0));
  const A = new Float64Array(bin.buffer);
  const GMkm = json.gm_km3_s2;
  const GM = GMkm.map(g => g * UNIT);
  const rec = year => (year + YEARS) * 150;
  const pos = (year, i) => { const o = rec(year) + 3 * i; return [A[o], A[o + 1], A[o + 2]]; };
  const vel = (year, i) => { const o = rec(year) + 75 + 3 * i; return [A[o], A[o + 1], A[o + 2]]; };
  const members = k => [k, ...PARENTS.map((p, l) => p === k ? l + 9 : -1).filter(i => i >= 0)];
  // Barycentre of a planet system (planet + satellites), position and velocity.
  const system = (year, k) => {
    let m = 0, p = [0, 0, 0], v = [0, 0, 0];
    for (const i of members(k)) { p = add(p, pos(year, i), GM[i]); v = add(v, vel(year, i), GM[i]); m += GM[i]; }
    return { p: scale(p, 1 / m), v: scale(v, 1 / m), gm: m };
  };
  return { A, GM, GMkm, pos, vel, system, members };
}

// ---------- Yoshida-6 (as nbody.rs) for N point masses plus an extra force ----------
// bodies: [{p, v, gm}] in au, au/day, au³/day²; extra(p, a) adds non-pairwise terms in place.
// sample(step, p, v) is called after every `every` steps (and at step 0).
const YW = (() => { const w1 = -1.17767998417887, w2 = 0.235573213359357, w3 = 0.784513610477560;
  return [w3, w2, w1, 1 - 2 * (w1 + w2 + w3), w1, w2, w3]; })();
export function integrate(bodies, h, steps, extra, sample, every = 1) {
  const n = bodies.length, m = bodies.map(b => b.gm), N = 3 * n;
  const p = new Float64Array(N), v = new Float64Array(N), a = new Float64Array(N);
  bodies.forEach((b, i) => { p.set(b.p, 3 * i); v.set(b.v, 3 * i); });
  const acc = () => {
    a.fill(0);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = p[3 * j] - p[3 * i], dy = p[3 * j + 1] - p[3 * i + 1], dz = p[3 * j + 2] - p[3 * i + 2];
      const r2 = dx * dx + dy * dy + dz * dz, k = 1 / (r2 * Math.sqrt(r2));
      a[3 * i] += k * m[j] * dx; a[3 * i + 1] += k * m[j] * dy; a[3 * i + 2] += k * m[j] * dz;
      a[3 * j] -= k * m[i] * dx; a[3 * j + 1] -= k * m[i] * dy; a[3 * j + 2] -= k * m[i] * dz;
    }
    if (extra) extra(p, a);
  };
  if (sample) sample(0, p, v);
  for (let s = 1; s <= steps; s++) {
    for (const w of YW) {   // drift–kick–drift leapfrog composed with Yoshida weights
      const dt = w * h;
      for (let i = 0; i < N; i++) p[i] += 0.5 * dt * v[i];
      acc();
      for (let i = 0; i < N; i++) v[i] += dt * a[i];
      for (let i = 0; i < N; i++) p[i] += 0.5 * dt * v[i];
    }
    if (sample && s % every === 0) sample(s, p, v);
  }
  return { p, v };
}

// J2 of a parent acting on a satellite, as nbody.rs acceleration(): jr2 = J2·R² (au²).
export function j2Pair(x, a, parent, moon, axis, jr2, gmParent, gmMoon) {
  const dx = x[3 * moon] - x[3 * parent], dy = x[3 * moon + 1] - x[3 * parent + 1], dz = x[3 * moon + 2] - x[3 * parent + 2];
  const r2 = dx * dx + dy * dy + dz * dz;
  const z = dx * axis[0] + dy * axis[1] + dz * axis[2];
  const f = 5 * z * z / r2 - 1;
  const k = 1.5 * jr2 / (r2 * r2 * Math.sqrt(r2));
  const c = [k * (dx * f - 2 * z * axis[0]), k * (dy * f - 2 * z * axis[1]), k * (dz * f - 2 * z * axis[2])];
  for (let j = 0; j < 3; j++) { a[3 * moon + j] += gmParent * c[j]; a[3 * parent + j] -= gmMoon * c[j]; }
}

// ---------- two-body Kepler propagation (elliptic) ----------
export function elements(r, v, mu) {
  const h = cross(r, v), rr = len(r);
  const e = add(scale(cross(v, h), 1 / mu), r, -1 / rr);
  const a = 1 / (2 / rr - dot(v, v) / mu);
  const ecc = len(e);
  const P = ecc > 1e-12 ? scale(e, 1 / ecc) : unit(r);
  const Q = unit(cross(h, P));
  const cosE = (1 - rr / a) / ecc, sinE = dot(r, v) / (ecc * Math.sqrt(mu * a));
  const E = Math.atan2(sinE, cosE);
  return { a, e: ecc, P, Q, M0: E - ecc * Math.sin(E), n: Math.sqrt(mu / a ** 3), mu, h: unit(h) };
}
export function keplerAt(el, dt) {
  const M = el.M0 + el.n * dt;
  let E = M;
  for (let i = 0; i < 12; i++) E -= (E - el.e * Math.sin(E) - M) / (1 - el.e * Math.cos(E));
  const x = el.a * (Math.cos(E) - el.e), y = el.a * Math.sqrt(1 - el.e ** 2) * Math.sin(E);
  return add(scale(el.P, x), el.Q, y);
}
// Position and velocity on the same ellipse.
export function keplerState(el, dt) {
  const M = el.M0 + el.n * dt;
  let E = M;
  for (let i = 0; i < 12; i++) E -= (E - el.e * Math.sin(E) - M) / (1 - el.e * Math.cos(E));
  const b = Math.sqrt(1 - el.e ** 2), c = Math.cos(E), s = Math.sin(E);
  const r = add(scale(el.P, el.a * (c - el.e)), el.Q, el.a * b * s);
  const k = Math.sqrt(el.mu * el.a) / len(r);
  return { r, v: add(scale(el.P, -k * s), el.Q, k * b * c) };
}

// ---------- Lambert's problem, universal variables (Bate–Mueller–White; Curtis, алгоритм 5.2) ----------
// Zero-revolution transfer r1 → r2 in time dt under mu. `normal` picks the prograde sense
// (Δθ < π when (r1 × r2)·normal ≥ 0). Any consistent units. Returns {v1, v2, z, dtheta} or null.
export function stumpff(z) {
  if (z > 1e-8) { const s = Math.sqrt(z); return [(1 - Math.cos(s)) / z, (s - Math.sin(s)) / (s * s * s)]; }
  if (z < -1e-8) { const s = Math.sqrt(-z); return [(Math.cosh(s) - 1) / -z, (Math.sinh(s) - s) / (s * s * s)]; }
  return [1 / 2 - z / 24, 1 / 6 - z / 120];
}
export function lambert(R1, R2, dt, mu, normal = [0, 0, 1]) {
  const r1 = len(R1), r2 = len(R2);
  const cosd = Math.max(-1, Math.min(1, dot(R1, R2) / (r1 * r2)));
  let dth = Math.acos(cosd);
  if (dot(cross(R1, R2), normal) < 0) dth = 2 * Math.PI - dth;
  if (Math.abs(1 - Math.cos(dth)) < 1e-12) return null;
  const A = Math.sin(dth) * Math.sqrt(r1 * r2 / (1 - Math.cos(dth)));
  if (Math.abs(A) < 1e-12) return null;            // Δθ = π: the plane is undefined
  const sm = Math.sqrt(mu) * dt;
  const yOf = z => { const [C, S] = stumpff(z); return r1 + r2 + A * (z * S - 1) / Math.sqrt(C); };
  // F(z) grows monotonically in z on (−∞, 4π²); y < 0 means z is still too small.
  let lo = -4000, hi = 4 * Math.PI * Math.PI - 1e-9;
  for (let i = 0; i < 90; i++) {
    const z = 0.5 * (lo + hi), [C, S] = stumpff(z), y = yOf(z);
    const F = y < 0 ? -1 : (y / C) ** 1.5 * S + A * Math.sqrt(y) - sm;
    if (F < 0) lo = z; else hi = z;
  }
  const z = 0.5 * (lo + hi), y = yOf(z);
  if (!(y > 0)) return null;
  const f = 1 - y / r1, g = A * Math.sqrt(y / mu), gd = 1 - y / r2;
  return { v1: scale(add(R2, R1, -f), 1 / g), v2: scale(add(scale(R2, gd), R1, -1), 1 / g), z, dtheta: dth };
}

// Cubic Hermite between two samples (positions, velocities), u in [0, 1], step h.
export function hermite(p0, v0, p1, v1, u, h) {
  const h00 = 2 * u ** 3 - 3 * u * u + 1, h10 = u ** 3 - 2 * u * u + u, h01 = -2 * u ** 3 + 3 * u * u, h11 = u ** 3 - u * u;
  return [0, 1, 2].map(j => h00 * p0[j] + h10 * h * v0[j] + h01 * p1[j] + h11 * h * v1[j]);
}

// Render all $…$ / $$…$$ in the page with KaTeX auto-render (loaded by the page).
export function renderMath() {
  if (window.renderMathInElement) window.renderMathInElement(document.body, {
    delimiters: [{ left: '$$', right: '$$', display: true }, { left: '$', right: '$', display: false }],
    throwOnError: false,
  });
}
