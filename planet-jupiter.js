// Jupiter page. Scene unit = equatorial radius R_J = 71 492 km (nbody.rs SHAPE).
// Computed: Clairaut flattening from J2 and spin, Kepler radii, Laplace angle,
// Io forced eccentricity phase, tidal heating, moon shadows and eclipses,
// dipole footprints. Stylized: wind profile digitized by hand, GRS swirl,
// aurora colours and flicker, procedural moon surfaces.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const D = await (await fetch('planet-data/jupiter/jupiter.json')).json();
const $ = (id) => document.getElementById(id);
const fmt = (x, d = 0) => x.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });
const sci = (x, d = 2) => { const e = Math.floor(Math.log10(Math.abs(x))); return `${fmt(x / 10 ** e, d)}·10${String(e).split('').map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'['0123456789'.indexOf(c)] ?? '⁻').join('')}`; };
const DEG = Math.PI / 180;

// ---------- physics (pure) ----------
const GM = D.GM_km3s2, R = D.R_eq_km, J2 = D.J2, J4 = D.J4, PROT = D.rot_period_s;
const OMEGA = 2 * Math.PI / PROT;
const q = OMEGA ** 2 * R ** 3 / GM;
const fClairaut = 1.5 * J2 + q / 2;
const fObs = D.f_observed;
const FLAT = fClairaut; // mesh uses the value derived from SHAPE (J2) and spin
const kepler = (gm, T) => Math.cbrt(gm * (T * 86400) ** 2 / (4 * Math.PI ** 2));
const keplerJ2 = (gm, T) => { // n²a³ = GM[1 + 3/2 J2 (R/a)²], fixed point
  const n = 2 * Math.PI / (T * 86400); let a = kepler(gm, T);
  for (let i = 0; i < 8; i++) a = Math.cbrt(gm * (1 + 1.5 * J2 * (R / a) ** 2) / n ** 2);
  return a;
};
// Pole tilt to the ecliptic from the same RA/Dec formula as nbody.rs.
const poleTilt = (() => {
  const [s, c] = [Math.sin(D.pole_ra * DEG), Math.cos(D.pole_ra * DEG)];
  const [u, v] = [Math.sin(D.pole_dec * DEG), Math.cos(D.pole_dec * DEG)];
  const [si, co] = [Math.sin(23.4392911 * DEG), Math.cos(23.4392911 * DEG)];
  return Math.acos(u * co - v * s * si) / DEG;
})();
const MOONS = D.moons.map((m) => ({ ...m,
  aK: kepler(GM + m.gm, m.period_d), aJ2: keplerJ2(GM + m.gm, m.period_d),
  nSid: 360 / m.period_d, nCode: 360 / m.period_code_d,
  rRJ: m.radius_km / R, col: new THREE.Color(Number(m.color)) }));
MOONS.forEach((m) => { m.aRJ = m.aK / R; });
const laplace = (n) => n[0] - 3 * n[1] + 2 * n[2];
const lapSid = laplace(MOONS.map((m) => m.nSid)), lapCode = laplace(MOONS.map((m) => m.nCode));
const synIE = 360 / (MOONS[0].nSid - MOONS[1].nSid), synEG = 360 / (MOONS[1].nSid - MOONS[2].nSid);
const io = MOONS[0];
const ioHeat = (() => { // Ė = 21/2 (k2/Q) G M² R⁵ n e² / a⁶ (Peale et al. 1979)
  const Gsi = 6.6743e-11, GMsi = GM * 1e9, a = io.aK * 1e3, r = io.radius_km * 1e3;
  const n = 2 * Math.PI / (io.period_d * 86400);
  return 10.5 * D.k2_Q * GMsi ** 2 / Gsi * r ** 5 * n * io.e ** 2 / a ** 6;
})();
const ioFlux = ioHeat / (4 * Math.PI * (io.radius_km * 1e3) ** 2);
const H2 = 2.5; // fluid-limit Love number, upper estimate
const ioBulge = H2 * (GM / io.gm) * (io.radius_km / io.aK) ** 3 * io.radius_km * 1e3; // m
const ioTideAmp = 3 * io.e * ioBulge;
const calliHeat = (() => { const c = MOONS[3];
  return ioHeat * (c.radius_km / io.radius_km) ** 5 * (io.period_d / c.period_d) * (c.e / io.e) ** 2 * (io.aK / c.aK) ** 6; })();
// Zonal cloud-top wind u(φ) m/s, hand digitized (Porco 2003, Tollefson 2017), ±20 m/s.
const WIND = [[-90,0],[-70,5],[-65,25],[-61,-10],[-57,35],[-52,-10],[-47,30],[-43,-15],[-39,35],[-35,-20],[-32,45],[-29,-25],[-26.5,45],[-20,-55],[-16,0],[-13,30],[-7,110],[-2,60],[2,60],[7,125],[11,40],[17,-35],[21,30],[23.7,160],[26,-10],[28,-30],[31,40],[35,-15],[39,25],[43,-15],[47,25],[52,-10],[57,25],[61,-5],[65,15],[70,5],[90,0]];
const windAt = (lat) => { for (let i = 1; i < WIND.length; i++) if (lat <= WIND[i][0]) { const [a, ua] = WIND[i - 1], [b, ub] = WIND[i]; return ua + (ub - ua) * (lat - a) / (b - a); } return 0; };
const WIND_SAMPLES = Array.from({ length: 91 }, (_, i) => windAt(-90 + 2 * i));
const bandPeriod = (lat) => 2 * Math.PI / (OMEGA + windAt(lat) / (R * 1e3 * Math.max(0.02, Math.cos(lat * DEG))));
const hms = (s) => `${Math.floor(s / 3600)} ч ${Math.floor(s % 3600 / 60)} мин ${fmt(s % 60, 1)} с`;
// GRS: centre read off the texture, size ~14 000 × 11 000 km (HST 2020s), edge wind 130 m/s.
const GRS = { u: 0.361, v: 0.402, a: 7000, b: 5500, U: 130 };
GRS.lat = (GRS.v - 0.5) * 180;
GRS.omega = GRS.U / (0.85 * Math.sqrt(GRS.a * GRS.b) * 1e3);
const rossby = GRS.U / (2 * OMEGA * Math.abs(Math.sin(GRS.lat * DEG)) * 2 * Math.sqrt(GRS.a * GRS.b) * 1e3);
// Dipole footprints: field line r = L sin²θ reaches the surface at sin²θ = 1/L.
const footColat = (L) => Math.asin(Math.sqrt(1 / L)) / DEG;
const DIP_TILT = 10.3, OVAL_L = [20, 30];

// ---------- renderer ----------
const canvas = $('view'), stage = $('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 2000);
camera.position.set(0.8, 0.7, 3.8);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.minDistance = 0.08; controls.maxDistance = 400;
const SUN = new THREE.Vector3(1, 0, 0.35).normalize();

// stars
{ const g = new THREE.BufferGeometry(), N = 4000, p = new Float32Array(N * 3), c = new Float32Array(N * 3);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < N; i++) { const z = 2 * rnd() - 1, t = 2 * Math.PI * rnd(), r = Math.sqrt(1 - z * z), b = 0.35 + 0.65 * rnd() ** 3;
    p.set([900 * r * Math.cos(t), 900 * z, 900 * r * Math.sin(t)], 3 * i); c.set([b, b, b * (0.9 + 0.2 * rnd())], 3 * i); }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.4, sizeAttenuation: false, vertexColors: true }))); }

const NOISE = /* glsl */`
float hash(vec3 p){p=fract(p*0.3183099+.1);p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.0-2.0*f);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*noise(p);p*=2.03;a*=.5;}return s;}`;

// Jupiter
const tex = await new THREE.TextureLoader().loadAsync('planet-data/jupiter/jupiter-2k.jpg');
tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping; tex.anisotropy = 8;
$('loading').remove();
const U = {
  map: { value: tex }, sun: { value: SUN }, wind: { value: WIND_SAMPLES },
  tw1: { value: 0 }, tw2: { value: 0 }, blend: { value: 0 }, windOn: { value: 1 }, grsOn: { value: 1 },
  grs: { value: new THREE.Vector4(GRS.u, GRS.v, GRS.a, GRS.b) }, grsOmega: { value: GRS.omega },
  R: { value: R }, moonPos: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
  moonR: { value: MOONS.map((m) => m.rRJ) },
};
const jupiterMat = new THREE.ShaderMaterial({
  uniforms: U,
  vertexShader: /* glsl */`
varying vec2 vUv; varying vec3 vN; varying vec3 vW;
uniform float flatK;
void main(){ vUv=uv;
  vec3 n=normalize(vec3(position.x,position.y/${((1 - FLAT) ** 2).toFixed(6)},position.z));
  vN=normalize(mat3(modelMatrix)*n); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz;
  gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: /* glsl */`
uniform sampler2D map; uniform vec3 sun; uniform float wind[91];
uniform float tw1,tw2,blend,windOn,grsOn,R,grsOmega; uniform vec4 grs;
uniform vec3 moonPos[4]; uniform float moonR[4];
varying vec2 vUv; varying vec3 vN; varying vec3 vW;
const float PI=3.14159265;
float windU(float lat){ float x=clamp((lat*57.29578+90.)/2.,0.,89.999); int i=int(floor(x)); return mix(wind[i],wind[i+1],fract(x)); }
vec2 advect(vec2 uv,float tw){
  float lat=(uv.y-.5)*PI;
  // differential rotation relative to System III: dλ = u t /(R cosφ)
  float dl=windOn*windU(lat)*tw/(R*1000.*max(cos(lat),.05));
  vec2 z=vec2(uv.x-dl/(2.*PI),uv.y);
  if(grsOn<.5) return z;
  float lat0=(grs.y-.5)*PI; float du=uv.x-grs.x; du-=floor(du+.5);
  vec2 qv=vec2(du*2.*PI*R*cos(lat0)/grs.z,(lat-lat0)*R/grs.w);
  float r=length(qv);
  float w=smoothstep(.15,.75,r)*(1.-smoothstep(.9,1.35,r));
  float th=-grsOmega*w*tw; // anticyclone in the south: counter-clockwise, sample backwards
  float c=cos(th),s=sin(th); vec2 q2=vec2(c*qv.x-s*qv.y,s*qv.x+c*qv.y);
  vec2 g=vec2(grs.x+q2.x*grs.z/(2.*PI*R*cos(lat0)),grs.y+q2.y*grs.w/(R*PI));
  return mix(z,g,1.-smoothstep(1.,1.5,r));
}
void main(){
  vec3 c1=texture2D(map,advect(vUv,tw1)).rgb, c2=texture2D(map,advect(vUv,tw2)).rgb;
  vec3 col=mix(c1,c2,blend);
  vec3 n=normalize(vN); float mu0=dot(n,sun);
  float lit=smoothstep(-.02,.08,mu0)*pow(max(mu0,0.),.75);
  // umbra and penumbra of each moon, true radii; Sun subtends 0.00089 rad at 5.2 au
  for(int k=0;k<4;k++){ vec3 d=moonPos[k]-vW; float t=dot(d,sun); if(t>0.){
    float dist=length(d-sun*t); float pen=t*.00089+.002;
    lit*=mix(.03,1.,smoothstep(moonR[k]-pen,moonR[k]+pen,dist)); } }
  vec3 V=normalize(cameraPosition-vW); float mu=max(dot(n,V),0.);
  col*=lit*(.55+.45*pow(mu,.35));
  col+=vec3(.010,.009,.012)*(1.-lit);
  gl_FragColor=vec4(col,1.);
  #include <colorspace_fragment>
}`,
});
const tilt = new THREE.Group(); scene.add(tilt);
const jupiter = new THREE.Mesh(new THREE.SphereGeometry(1, 192, 128), jupiterMat);
jupiter.scale.set(1, 1 - FLAT, 1); tilt.add(jupiter);

// aurora shell (rotates with the magnetic field = System III)
const mAxis = new THREE.Vector3(-Math.cos(200 * DEG) * Math.sin(DIP_TILT * DEG), Math.cos(DIP_TILT * DEG), Math.sin(200 * DEG) * Math.sin(DIP_TILT * DEG)).normalize();
const AU = { time: { value: 0 }, m: { value: mAxis }, foot: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
  oval: { value: new THREE.Vector2(footColat(OVAL_L[1]) * DEG, footColat(OVAL_L[0]) * DEG) }, on: { value: 1 } };
const aurora = new THREE.Mesh(new THREE.SphereGeometry(1.012, 128, 96), new THREE.ShaderMaterial({
  uniforms: AU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `varying vec3 vP; varying vec3 vW; varying vec3 vN; void main(){ vP=normalize(position); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*position); gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `${NOISE}
uniform float time,on; uniform vec3 m; uniform vec3 foot[6]; uniform vec2 oval;
varying vec3 vP; varying vec3 vW; varying vec3 vN;
float ring(vec3 axis){ float c=acos(clamp(dot(vP,axis),-1.,1.));
  float mid=.5*(oval.x+oval.y), w=.5*(oval.y-oval.x)+.008;
  float az=atan(dot(vP,normalize(cross(axis,vec3(1,0,0)))),dot(vP,normalize(cross(axis,cross(axis,vec3(1,0,0))))));
  float flick=.55+.9*fbm(vec3(az*3.,time*.9,c*20.));
  return exp(-pow((c-mid)/w,2.))*flick + .18*smoothstep(mid,0.,c)*fbm(vec3(vP*9.+time*.2)); }
void main(){
  if(on<.5) discard;
  float e=ring(m)+ring(-m)*.85;
  float s=0.; for(int k=0;k<6;k++){ float a=acos(clamp(dot(vP,foot[k]),-1.,1.)); s+=(k%3==0?1.:.55)*exp(-pow(a/.012,2.)); }
  vec3 V=normalize(cameraPosition-vW); float limb=.35+1.4*pow(1.-abs(dot(normalize(vN),V)),2.);
  vec3 col=vec3(.75,.35,1.)*e+vec3(1.,.55,.9)*s*1.6;
  gl_FragColor=vec4(col*limb*.9,1.); }`,
}));
jupiter.add(aurora);

// moons
const moonMat = (k) => new THREE.ShaderMaterial({
  uniforms: { sun: { value: SUN }, kind: { value: k }, base: { value: MOONS[k].col }, heat: { value: 1 }, time: { value: 0 } },
  vertexShader: `varying vec3 vP; varying vec3 vN; varying vec3 vW; void main(){ vP=position; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `${NOISE}
uniform vec3 sun,base; uniform int kind; uniform float heat,time;
varying vec3 vP; varying vec3 vN; varying vec3 vW;
void main(){
  vec3 p=normalize(vP); vec3 col=base; vec3 emit=vec3(0);
  float n=fbm(p*4.), n2=fbm(p*11.+3.);
  if(kind==0){ col=mix(vec3(.95,.86,.42),vec3(.86,.55,.22),smoothstep(.45,.7,n)); col=mix(col,vec3(.96,.95,.85),smoothstep(.62,.75,n2));
    float spot=smoothstep(.72,.8,fbm(p*7.+11.)); col=mix(col,vec3(.12,.07,.05),spot);
    emit=vec3(1.,.35,.05)*spot*heat*(.6+.4*sin(time*3.+n*20.)); }
  else if(kind==1){ col=mix(vec3(.92,.88,.80),vec3(.78,.66,.52),smoothstep(.45,.75,n));
    float l=0.; for(int i=0;i<6;i++){ vec3 a=normalize(vec3(sin(float(i)*2.1),cos(float(i)*1.3),sin(float(i)*.7+1.))); l=max(l,1.-smoothstep(.0,.035,abs(sin(dot(p,a)*9.+n*2.)))); }
    col=mix(col,vec3(.55,.36,.22),l*.7); }
  else if(kind==2){ col=mix(vec3(.38,.34,.30),vec3(.75,.72,.66),smoothstep(.42,.58,n+.25*n2)); }
  else { col=vec3(.30,.26,.22)+vec3(.45)*smoothstep(.78,.86,fbm(p*14.)); }
  // eclipse by Jupiter (radius 1 at the equator)
  float t=dot(-vW,sun); float lit=max(dot(normalize(vN),sun),0.);
  if(t>0.){ float d=length(-vW-sun*t); lit*=smoothstep(1.-.01,1.+.01,d); }
  vec3 c=col*(lit+.015)+emit*(1.-.7*lit);
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`,
});
const moonMeshes = MOONS.map((m, k) => { const me = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), moonMat(k)); tilt.add(me); return me; });
const orbits = MOONS.map((m) => { const pts = []; for (let i = 0; i <= 256; i++) { const a = i / 256 * 2 * Math.PI; pts.push(new THREE.Vector3(m.aRJ * Math.cos(a), 0, -m.aRJ * Math.sin(a))); }
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: m.col, transparent: true, opacity: 0.35 })); tilt.add(l); return l; });

// ---------- state ----------
const S = { t: 0, speed: 0, pause: false, windX: 1, ms: 3, periods: 'sid', follow: null, rot: 0, lambda0: [0.3, 1.9, 0, 4.0] };
S.lambda0[2] = (Math.PI - S.lambda0[0] + 3 * S.lambda0[1]) / 2; // φ = 180° at t = 0
const nRad = () => MOONS.map((m) => (S.periods === 'sid' ? m.nSid : m.nCode) * DEG); // rad/day
const lambdas = (t) => nRad().map((n, k) => S.lambda0[k] + n * t);
const wrap = (a) => a - 2 * Math.PI * Math.floor(a / (2 * Math.PI));
const wrapS = (a) => wrap(a + Math.PI) - Math.PI;
const moonState = (t) => {
  const L = lambdas(t);
  return MOONS.map((m, k) => {
    let r = m.aRJ, lam = L[k];
    if (k === 0) { // forced eccentricity: ϖ1 = 2λ2 − λ1, so conjunctions with Europa happen at perijove
      const M = L[0] - (2 * L[1] - L[0]); r = m.aRJ * (1 - m.e * Math.cos(M)); lam += 2 * m.e * Math.sin(M);
    }
    return { lam, r, pos: new THREE.Vector3(r * Math.cos(lam), 0, -r * Math.sin(lam)) };
  });
};

const ui = () => {
  S.speed = 10 ** +$('speed').value; // days per second
  const h = S.speed * 24; $('speedOut').textContent = h < 1 ? `${fmt(h * 60, 1)} мин/с` : h < 48 ? `${fmt(h, 1)} ч/с` : `${fmt(S.speed, 1)} сут/с`;
  S.pause = $('pause').checked; S.windX = +$('wind').value; $('windOut').textContent = fmt(S.windX, 1);
  S.ms = +$('ms').value; $('msOut').textContent = fmt(S.ms, 1);
  U.windOn.value = $('lWind').checked ? 1 : 0; U.grsOn.value = $('lGrs').checked ? 1 : 0; AU.on.value = $('lAur').checked ? 1 : 0;
  orbits.forEach((o) => o.visible = $('lOrb').checked); $('labels').style.display = $('lLab').checked ? '' : 'none';
  moonMeshes[0].material.uniforms.heat.value = $('lHeat').checked ? 1 : 0;
};
$('panel').addEventListener('input', ui);
$('periods').addEventListener('change', () => { // keep positions continuous when n changes
  const L = lambdas(S.t); S.periods = $('periods').value; const n = nRad(); S.lambda0 = L.map((l, k) => l - n[k] * S.t); phiHist.length = 0; ui(); });
ui();

// labels
const labels = $('labels');
const mkLabel = (html, cls = '') => { const d = document.createElement('div'); d.className = `label ${cls}`; d.innerHTML = html; labels.appendChild(d); return d; };
const moonLabels = MOONS.map((m) => mkLabel(`${m.name}<small>a = ${fmt(m.aRJ, 2)} R<sub>J</sub> · T = ${fmt(m.period_d, 3)} сут</small>`));
const grsLabel = mkLabel(`Большое красное пятно<small>антициклон, вихрь — стилизация</small>`, 'sty');
const auroraLabel = mkLabel(`Сияние<small>следы Ио/Европы/Ганимеда по диполю</small>`, 'sty');
const tmp = new THREE.Vector3();
const place = (el, world, visible = true) => {
  tmp.copy(world).project(camera);
  const behind = tmp.z > 1 || (() => { // occluded by Jupiter?
    const o = camera.position, d = world.clone().sub(o), L = d.length(); d.normalize();
    const b = o.dot(d), c = o.lengthSq() - 0.81; const disc = b * b - c; if (disc < 0) return false;
    const t0 = -b - Math.sqrt(disc); return t0 > 0 && t0 < L - 0.01; })();
  el.style.display = visible && !behind ? '' : 'none';
  el.style.transform = `translate(${(tmp.x * 0.5 + 0.5) * stage.clientWidth}px,${(-tmp.y * 0.5 + 0.5) * stage.clientHeight}px) translate(-50%,-100%)`;
};
const uvToLocal = (u, v, k = 1) => { const ph = 2 * Math.PI * u, th = (1 - v) * Math.PI;
  return new THREE.Vector3(-Math.cos(ph) * Math.sin(th) * k, Math.cos(th) * (1 - FLAT) * k, Math.sin(ph) * Math.sin(th) * k); };

// hover readout
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(); let hover = null;
canvas.addEventListener('pointermove', (e) => { const r = canvas.getBoundingClientRect();
  mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(mouse, camera); const hit = ray.intersectObject(jupiter, false)[0];
  hover = hit ? (hit.uv.y - 0.5) * 180 : null; });
canvas.addEventListener('pointerleave', () => hover = null);

// tours
let tween = null;
const tours = {
  planet: { pos: [0.9, 0.6, 3.6], tgt: [0, 0, 0], speed: -1.38, follow: null },
  grs: { follow: 'grs', speed: -0.9, grsCam: 1.75 },
  aurora: { pos: [0.4, 3.4, 1.5], tgt: [0, 0.75, 0], speed: -1.6, follow: null, aur: true },
  moons: { pos: [8, 26, 64], tgt: [0, 0, 0], speed: -0.3, follow: null },
  reso: { pos: [0, 62, 0.01], tgt: [0, 0, 0], speed: -0.3, follow: null },
  io: { follow: 'io', speed: -1.3, ioCam: [0.25, 0.08, 0.35] },
};
document.querySelectorAll('.tours button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tours button').forEach((x) => x.classList.toggle('on', x === b));
  const T = tours[b.dataset.tour]; $('speed').value = T.speed; if (T.aur) $('lAur').checked = true; ui();
  S.follow = T.follow;
  let pos, tgt;
  if (T.follow === 'grs') { const g = uvToLocal(GRS.u, GRS.v).applyEuler(jupiter.rotation); tgt = g.clone().multiplyScalar(0.98); pos = g.clone().multiplyScalar(T.grsCam).add(new THREE.Vector3(0, 0.1, 0)); }
  else if (T.follow === 'io') { tgt = moonMeshes[0].position.clone(); pos = tgt.clone().add(new THREE.Vector3(...T.ioCam)); }
  else { pos = new THREE.Vector3(...T.pos); tgt = new THREE.Vector3(...T.tgt); }
  tween = { t0: performance.now(), p0: camera.position.clone(), q0: controls.target.clone(), p1: pos, q1: tgt };
}));

// ---------- resonance canvas ----------
const rc = $('reso'), rx = rc.getContext('2d'); const phiHist = [];
const drawReso = (st, L) => {
  const W = rc.clientWidth, H = rc.clientHeight, dpr = Math.min(devicePixelRatio, 2);
  if (rc.width !== W * dpr) { rc.width = W * dpr; rc.height = H * dpr; }
  rx.setTransform(dpr, 0, 0, dpr, 0, 0); rx.clearRect(0, 0, W, H);
  const cx = Math.min(W * 0.27, H / 2), cy = H / 2, sc = (Math.min(cx, H / 2) - 16) / MOONS[2].aRJ;
  rx.fillStyle = '#d8a86a'; rx.beginPath(); rx.arc(cx, cy, Math.max(3, sc), 0, 7); rx.fill();
  const P = st.slice(0, 3).map((s) => [cx + s.r * sc * Math.cos(s.lam), cy - s.r * sc * Math.sin(s.lam)]);
  for (let k = 0; k < 3; k++) { rx.strokeStyle = '#ffffff22'; rx.beginPath(); rx.arc(cx, cy, MOONS[k].aRJ * sc, 0, 7); rx.stroke(); }
  const conj = (i, j) => Math.abs(wrapS(L[i] - L[j])) < 5 * DEG;
  if (conj(0, 1)) { rx.strokeStyle = '#ffe28a'; rx.lineWidth = 2; rx.beginPath(); rx.moveTo(cx, cy); rx.lineTo(...P[1]); rx.stroke(); }
  if (conj(1, 2)) { rx.strokeStyle = '#9fe3d9'; rx.lineWidth = 2; rx.beginPath(); rx.moveTo(cx, cy); rx.lineTo(...P[2]); rx.stroke(); }
  rx.lineWidth = 1;
  P.forEach(([x, y], k) => { rx.fillStyle = `#${MOONS[k].col.getHexString()}`; rx.beginPath(); rx.arc(x, y, 5, 0, 7); rx.fill();
    rx.fillStyle = '#ddd'; rx.font = '11px IBM Plex Mono, monospace'; rx.fillText(MOONS[k].name, x + 7, y - 6); });
  rx.fillStyle = '#aaa'; rx.font = '11px IBM Plex Mono, monospace';
  rx.fillText(conj(0, 1) ? 'сопряжение Ио–Европа: Ганимед в 90°' : conj(1, 2) ? 'сопряжение Европа–Ганимед: Ио напротив' : '', 8, H - 8);
  // φ(t) plot
  const x0 = cx * 2 + 20, x1 = W - 10, y0 = 18, y1 = H - 24, win = Math.min(60, Math.max(1, S.speed * 45));
  rx.strokeStyle = '#ffffff30'; rx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  const yOf = (deg) => y1 - (deg / 360) * (y1 - y0);
  rx.setLineDash([4, 4]); rx.beginPath(); rx.moveTo(x0, yOf(180)); rx.lineTo(x1, yOf(180)); rx.stroke(); rx.setLineDash([]);
  rx.fillStyle = '#aaa'; rx.fillText('360°', x0 + 4, y0 + 12); rx.fillText('180°', x0 + 4, yOf(180) - 4); rx.fillText('0°', x0 + 4, y1 - 4);
  rx.fillText(`φ = λ₁ − 3λ₂ + 2λ₃, окно ${fmt(win, 1)} сут`, x0 + 40, y0 + 12);
  rx.strokeStyle = '#ffe28a'; rx.lineWidth = 2; rx.beginPath(); let prev = null;
  for (const [t, ph] of phiHist) { const x = x1 - (S.t - t) / win * (x1 - x0), y = yOf(ph);
    if (prev && Math.abs(prev - ph) > 180) rx.moveTo(x, y); else rx.lineTo(x, y); prev = ph; }
  rx.stroke(); rx.lineWidth = 1;
};

// ---------- loop ----------
const resize = () => { const w = stage.clientWidth, h = stage.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();
const FLOW = 1.0; // flow-map window, days (stylized texture renewal)
let last = performance.now(), phiNow = 180;
const frame = (now) => {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const dDays = S.pause ? 0 : S.speed * dt; S.t += dDays;
  // spin: System III
  const rot = wrap(2 * Math.PI * S.t * 86400 / PROT); const dRot = wrapS(rot - S.rot); S.rot = rot; jupiter.rotation.y = rot;
  // flow map: two phases half a window apart, seconds of wind age × exaggeration
  const p1 = (S.t / FLOW) % 1, p2 = (S.t / FLOW + 0.5) % 1;
  U.tw1.value = p1 * FLOW * 86400 * S.windX; U.tw2.value = p2 * FLOW * 86400 * S.windX; U.blend.value = Math.abs(2 * p1 - 1);
  const st = moonState(S.t), L = lambdas(S.t);
  st.forEach((s, k) => { moonMeshes[k].position.copy(s.pos); moonMeshes[k].scale.setScalar(MOONS[k].rRJ * S.ms); U.moonPos.value[k].copy(s.pos);
    moonMeshes[k].material.uniforms.time.value = now / 1000; });
  AU.time.value = now / 1000;
  // dipole footprints of Io, Europa, Ganymede in the rotating frame
  for (let k = 0; k < 3; k++) {
    const d = st[k].pos.clone().normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), -rot);
    const perp = d.clone().addScaledVector(mAxis, -d.dot(mAxis)).normalize(), c = footColat(MOONS[k].aRJ) * DEG;
    AU.foot.value[k].copy(mAxis).multiplyScalar(Math.cos(c)).addScaledVector(perp, Math.sin(c));
    AU.foot.value[k + 3].copy(mAxis).multiplyScalar(-Math.cos(c)).addScaledVector(perp, Math.sin(c));
  }
  // camera follow modes
  if (S.follow === 'io' && !tween) { const d = st[0].pos.clone().sub(controls.target); camera.position.add(d); controls.target.add(d); }
  if (S.follow === 'grs' && !tween && dRot) { const ax = new THREE.Vector3(0, 1, 0); camera.position.applyAxisAngle(ax, dRot); controls.target.applyAxisAngle(ax, dRot); }
  if (tween) { const k = Math.min(1, (now - tween.t0) / 1600), e = k * k * (3 - 2 * k);
    camera.position.lerpVectors(tween.p0, tween.p1, e); controls.target.lerpVectors(tween.q0, tween.q1, e);
    if (S.follow === 'io') { tween.q1.copy(st[0].pos); tween.p1.copy(st[0].pos).add(new THREE.Vector3(...tours.io.ioCam)); }
    if (S.follow === 'grs') { const ax = new THREE.Vector3(0, 1, 0); tween.p1.applyAxisAngle(ax, dRot); tween.q1.applyAxisAngle(ax, dRot); }
    if (k >= 1) tween = null; }
  controls.update();
  // Laplace angle
  phiNow = wrap(L[0] - 3 * L[1] + 2 * L[2]) / DEG;
  if (!S.pause) { phiHist.push([S.t, phiNow]); while (phiHist.length && (S.t - phiHist[0][0] > 60 || phiHist.length > 3000)) phiHist.shift(); }
  drawReso(st, L);
  // labels
  st.forEach((s, k) => place(moonLabels[k], s.pos.clone().add(new THREE.Vector3(0, MOONS[k].rRJ * S.ms, 0))));
  const g = uvToLocal(GRS.u, GRS.v, 1.01).applyEuler(jupiter.rotation);
  place(grsLabel, g, g.dot(camera.position.clone().sub(g)) > 0 && U.grsOn.value > 0);
  const an = mAxis.clone().multiplyScalar(1.02).setY(mAxis.y * (1 - FLAT) * 1.02).applyEuler(jupiter.rotation);
  place(auroraLabel, an, AU.on.value > 0 && an.dot(camera.position.clone().sub(an)) > 0);
  // HUD
  const ioS = st[0];
  $('dateOut').textContent = `t = ${fmt(S.t, 2)} сут`;
  $('hud').innerHTML = [
    `<b>Юпитер</b> · System III ${hms(PROT)} · R<sub>экв</sub> ${fmt(R)} км`,
    `<span class="calc">f = 3/2·J₂ + q/2 = ${fmt(fClairaut, 4)} (набл. ${fmt(fObs, 4)}) · R<sub>пол</sub> ${fmt(R * (1 - FLAT))} км</span>`,
    `<span class="calc">φ = λ₁ − 3λ₂ + 2λ₃ = ${fmt(phiNow, 2)}°</span> ${S.periods === 'code' ? '<span class="sty">(периоды satellites.rs)</span>' : ''}`,
    `<span class="calc">Ио: r = ${fmt(ioS.r * R)} км, e = ${io.e} · нагрев ${sci(ioHeat, 1)} Вт</span>`,
    hover == null ? `<span style="opacity:.7">наведите на диск: широта и ветер</span>` :
      `<span class="calc">φ = ${fmt(hover, 1)}° · u ≈ ${fmt(windAt(hover))} м/с · полоса оборачивается за ${hms(bandPeriod(hover))}</span>`,
  ].join('<br>');
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);

// ---------- tables, equations, improvements ----------
const tag = (s) => s === 'calc' ? '<span class="tag data">расчёт</span>' : s === 'data' ? '<span class="tag info">данные</span>' : '<span class="tag recon">стилизация</span>';
$('classify').innerHTML = [
  ['Сплюснутость диска', `Клеро первого порядка из J₂ и q = ω²R³/GM (J₂, R из SHAPE в <code>nbody.rs</code>)`, `f = ${fmt(fClairaut, 4)}, набл. ${fmt(fObs, 4)}`, 'calc'],
  ['Вращение', 'System III (радиопериод), меш поворачивается с этим периодом', hms(PROT), 'data'],
  ['Ось к эклиптике', 'RA/Dec полюса из <code>nbody.rs</code>, та же формула поворота', `${fmt(poleTilt, 2)}°`, 'calc'],
  ['Полосы и дифференциальное вращение', 'Сдвиг по долготе u(φ)·t/(R cos φ) относительно System III; текстура обновляется окном 1 сут (flow map)', `u от −55 до +160 м/с`, 'calc'],
  ['Профиль ветров u(φ)', 'Ручная оцифровка Porco 2003 и Tollefson 2017, 37 узлов', '±20 м/с', 'recon'],
  ['Большое красное пятно', `Поворот текстуры в эллипсе ${fmt(2 * GRS.a)} × ${fmt(2 * GRS.b)} км против часовой (антициклон юга), ${GRS.U} м/с на краю`, `оборот ${fmt(2 * Math.PI / GRS.omega / 86400, 1)} сут, Ro ≈ ${fmt(rossby, 2)}`, 'recon'],
  ['Тени спутников и затмения', 'Геометрия цилиндра тени по истинным радиусам, полутень по угловому размеру Солнца', `${fmt(io.radius_km)} км у Ио`, 'calc'],
  ['Овал сияний', `Диполь с наклоном ${DIP_TILT}°, линии L = ${OVAL_L.join('–')} R<sub>J</sub>`, `коширота ${fmt(footColat(OVAL_L[1]), 1)}–${fmt(footColat(OVAL_L[0]), 1)}°`, 'calc'],
  ['Следы спутников в сиянии', 'sin²θ = 1/L, долгота спутника в системе вращения', `Ио ${fmt(footColat(io.aRJ), 1)}°, Европа ${fmt(footColat(MOONS[1].aRJ), 1)}°, Ганимед ${fmt(footColat(MOONS[2].aRJ), 1)}°`, 'calc'],
  ['Цвет и мерцание сияний', 'Сияние Юпитера ярче всего в УФ; цвет и шум условные', '—', 'recon'],
  ['Орбиты спутников', 'Круговые, a по III закону Кеплера, средние движения; у Ио вынужденный e с ϖ₁ = 2λ₂ − λ₁', `a<sub>Ио</sub> = ${fmt(io.aK)} км`, 'calc'],
  ['Начальные долготы', 'Подобраны так, что φ = 180°; не эфемерида на дату', '—', 'recon'],
  ['Приливный нагрев Ио', 'Ė = 21/2·(k₂/Q)·G M²R⁵ n e²/a⁶, k₂/Q = 0,015 (Lainey 2009)', `${sci(ioHeat, 2)} Вт, ${fmt(ioFlux, 2)} Вт/м²`, 'calc'],
  ['Вулканы Ио, поверхности спутников', 'Процедурный шум, свечение пятен на ночной стороне', '—', 'recon'],
  ['Размеры спутников на экране', `Увеличены ползунком (×${S.ms} по умолчанию), расстояния истинные`, '—', 'recon'],
].map(([a, b, c, s]) => `<tr><td>${a}</td><td>${b}</td><td class="num">${c}</td><td>${tag(s)}</td></tr>`).join('');

$('moonTable').innerHTML = MOONS.map((m) => `<tr><td>${m.name}</td><td class="num">${fmt(m.period_d, 6)}</td><td class="num">${fmt(m.period_code_d, 6)}</td><td class="num">${fmt(m.aK)}</td><td class="num">${fmt(m.aRJ, 3)}</td><td class="num">${fmt(m.nSid, 5)}</td><td class="num">${fmt(2 * Math.PI * m.aK / (m.period_d * 86400), 2)}</td><td class="num">${m.e}</td><td class="num">${fmt(m.radius_km, 1)}</td></tr>`).join('');

const tex2 = (s) => { try { return katex.renderToString(s, { displayMode: true, throwOnError: false }); } catch { return `<code>${s}</code>`; } };
const eqBlock = (items) => items.map(([what, t, val]) => `<div class="eq"><div class="what">${what}</div>${tex2(t)}<div class="val">${val}</div></div>`).join('');
const nS = MOONS.map((m) => m.nSid);
$('resoText').innerHTML = eqBlock([
  ['Соотношение Лапласа для средних движений', String.raw`n_1 - 3n_2 + 2n_3 = 0`,
    `сидер.: ${fmt(nS[0], 5)} − 3·${fmt(nS[1], 5)} + 2·${fmt(nS[2], 5)} = ${fmt(lapSid, 6)} °/сут<br><span style="color:var(--warn)">satellites.rs: ${fmt(lapCode, 4)} °/сут — за 120 сут φ ушёл бы на ${fmt(Math.abs(lapCode) * 120, 0)}°</span>`],
  ['Угол Лапласа либрирует около 180°', String.raw`\varphi = \lambda_1 - 3\lambda_2 + 2\lambda_3 = 180^\circ`, 'на анимации: начальные долготы подобраны под 180°, дальше держат сами периоды'],
  ['Периоды сопряжений', String.raw`T_{12} = \frac{2\pi}{n_1 - n_2},\qquad T_{23} = \frac{2\pi}{n_2-n_3} = 2\,T_{12}`,
    `T₁₂ = ${fmt(synIE, 5)} сут, T₂₃ = ${fmt(synEG, 4)} сут. До 19.12.2026 в satellites.rs стояли 1,762732 и 3,525463 сут: это T₁₂/2 и T₁₂, синодические, а не сидерические периоды. Исправлено на ${MOONS[0].period_code_d} и ${MOONS[1].period_code_d}, у Ганимеда 7,155588 → ${MOONS[2].period_code_d}.`],
  ['Вынужденный эксцентриситет Ио: сопряжение с Европой в перииове', String.raw`\theta_1 = 2\lambda_2 - \lambda_1 - \varpi_1 \approx 0,\quad r_1 = a_1\,[1 - e_1\cos 2(\lambda_1-\lambda_2)]`,
    `r₁ от ${fmt(io.aK * (1 - io.e))} до ${fmt(io.aK * (1 + io.e))} км, ϖ̇₁ = 2n₂ − n₁ = ${fmt(2 * nS[1] - nS[0], 4)} °/сут`],
]);
$('eqA').innerHTML = '<h3 style="margin-top:0">Гравитация и форма</h3>' + eqBlock([
  ['Третий закон Кеплера для спутника', String.raw`n^2 a^3 = G\,(M_J + m),\qquad T = 2\pi\sqrt{\frac{a^3}{G(M_J+m)}}`,
    `Ио: a = ${fmt(io.aK)} км = ${fmt(io.aRJ, 3)} R<sub>J</sub>; Каллисто: ${fmt(MOONS[3].aK)} км`],
  ['Поправка за сжатие Юпитера', String.raw`n^2 a^3 = GM_J\Big[1 + \tfrac32 J_2\Big(\frac{R}{a}\Big)^2\Big]`,
    `Ио: a = ${fmt(io.aJ2)} км (+${fmt(io.aJ2 - io.aK)} км к Кеплеру), JPL: 421 800 км`],
  ['Потенциал сплюснутой планеты', String.raw`U = -\frac{GM}{r}\Big[1 - J_2\Big(\frac{R}{r}\Big)^2 P_2(\sin\phi) - J_4\Big(\frac{R}{r}\Big)^4 P_4(\sin\phi)\Big]`,
    `J₂ = ${J2}, J₄ = ${J4} (nbody.rs, J₄ тоже в интеграторе)`],
  ['Сплюснутость по Клеро (1-й порядок)', String.raw`f \approx \tfrac32 J_2 + \tfrac12 q,\qquad q = \frac{\omega^2 R^3}{GM}`,
    `q = ${fmt(q, 4)}, f = ${fmt(fClairaut, 4)}; наблюдаемая ${fmt(fObs, 4)} (ошибка ${fmt((fClairaut / fObs - 1) * 100, 1)} %)`],
  ['Прецессия перииовия от J₂', String.raw`\dot\varpi \approx \tfrac32\, n\, J_2 \Big(\frac{R}{a}\Big)^2`,
    `Ио: ${fmt(1.5 * nS[0] * J2 / io.aRJ ** 2, 3)} °/сут. Реальная ϖ̇₁ ≈ −0,74 °/сут задана резонансом, J₂ здесь мал`],
]);
$('eqB').innerHTML = '<h3 style="margin-top:0">Атмосфера, приливы, сияния</h3>' + eqBlock([
  ['Дифференциальное вращение полос', String.raw`\Omega(\phi) = \Omega_{III} + \frac{u(\phi)}{R\cos\phi}`,
    `7° с. ш. u ≈ ${fmt(windAt(7))} м/с → ${hms(bandPeriod(7))} (System I ≈ 9 ч 50 мин 30 с); 23,7° с. ш. u ≈ ${fmt(windAt(23.7))} м/с → ${hms(bandPeriod(23.7))}`],
  ['Число Россби вихря БКП', String.raw`\mathrm{Ro} = \frac{U}{f_c L},\qquad f_c = 2\Omega\sin\phi`,
    `U = ${GRS.U} м/с, L = ${fmt(2 * Math.sqrt(GRS.a * GRS.b))} км, φ = ${fmt(GRS.lat, 1)}° → Ro ≈ ${fmt(rossby, 2)}: вихрь почти геострофический`],
  ['Приливный нагрев Ио', String.raw`\dot E = \frac{21}{2}\,\frac{k_2}{Q}\,\frac{G M_J^2 R^5 n e^2}{a^6}`,
    `${sci(ioHeat, 2)} Вт, ${fmt(ioFlux, 2)} Вт/м² (наблюдения ≈ 10¹⁴ Вт). Каллисто при тех же k₂/Q: ${sci(calliHeat, 1)} Вт`],
  ['Высота приливного горба Ио', String.raw`H = h_2\,\frac{M_J}{M_{Io}}\Big(\frac{R}{a}\Big)^3 R,\qquad \Delta H \approx 3eH`,
    `h₂ = ${H2} (жидкий предел): H ≈ ${fmt(ioBulge / 1000, 1)} км, колебание ±${fmt(ioTideAmp)} м за 42,5 ч`],
  ['След спутника в сиянии (диполь)', String.raw`r = L\,\sin^2\theta \;\Rightarrow\; \sin^2\theta_* = \frac1L`,
    `Ио L = ${fmt(io.aRJ, 2)} → θ* = ${fmt(footColat(io.aRJ), 1)}° от магнитного полюса`],
]);

// "How to improve" with live checks
const IMPROVE = [
  ['Сидерические периоды Ио, Европы и Ганимеда в <code>satellites.rs</code> (исправлено 19.12.2026)', '|n₁ − 3n₂ + 2n₃| < 10⁻⁴ °/сут по периодам кода',
    () => [Math.abs(lapCode) < 1e-4, `${fmt(lapCode, 4)} °/сут`]],
  ['Резонанс на странице держится сидерическими периодами', 'Тот же критерий по сидерическим периодам',
    () => [Math.abs(lapSid) < 1e-4, `${sci(Math.abs(lapSid), 1)} °/сут`]],
  ['Сплюснутость второго порядка (теория фигур, CMS) вместо Клеро 1-го порядка', '|f − f<sub>набл</sub>|/f<sub>набл</sub> < 0,5 %',
    () => [Math.abs(fClairaut / fObs - 1) < 0.005, `${fmt((fClairaut / fObs - 1) * 100, 2)} %`]],
  ['Радиусы орбит с поправкой J₂ (сделано в уравнениях)', 'a<sub>Ио</sub> ближе к JPL 421 800 км, чем чистый Кеплер',
    () => [Math.abs(io.aJ2 - 421800) < Math.abs(io.aK - 421800), `Кеплер ${fmt(io.aK - 421800)} км, с J₂ ${fmt(io.aJ2 - 421800)} км`]],
  ['Приливный нагрев Ио в пределах наблюдений', 'Ė ∈ [0,6; 1,6]·10¹⁴ Вт (Veeder 1994, Lainey 2009)',
    () => [ioHeat > 0.6e14 && ioHeat < 1.6e14, `${sci(ioHeat, 2)} Вт`]],
  ['Спутники из N-тельной таблицы <code>nbody.rs</code> (индексы 12–15) вместо средних движений', 'Амплитуда либрации φ около 180° < 0,1°', () => [null, 'нет на странице: орбиты кинематические']],
  ['Профиль ветров из данных HST OPAL / Juno вместо ручной оцифровки', 'СКО от профиля Tollefson 2017 < 5 м/с', () => [null, `ручная таблица ${WIND.length} узлов, ±20 м/с`]],
  ['Вихрь БКП из модели мелкой воды (квазигеострофика) вместо заданного поворота', 'Вихрь живёт > 100 оборотов без подкачки, Ro ≈ 0,1–0,3',
    () => [false, `заданный поворот, Ro ≈ ${fmt(rossby, 2)}`]],
  ['Поле JRM09 вместо диполя для сияний', 'Главный овал на кошироте 15–17° от полюса, как у Juno UVS; следы Ио, Европы, Ганимеда экваториальнее овала',
    () => { const mid = (footColat(OVAL_L[0]) + footColat(OVAL_L[1])) / 2; return [mid >= 15 && mid <= 17, `диполь: овал ${fmt(mid, 1)}°, Ганимед ${fmt(footColat(MOONS[2].aRJ), 1)}°`]; }],
];
$('improve').innerHTML = IMPROVE.map(([w, c, f], i) => { const [ok, txt] = f();
  const st = ok === null ? '<span class="st wait">ждёт</span>' : ok ? '<span class="st ok">✓ выполнено</span>' : '<span class="st no">✗ нет</span>';
  return `<tr><td>${i + 1}</td><td>${w}</td><td>${c}</td><td>${st} <span class="note">${txt}</span></td></tr>`; }).join('');
