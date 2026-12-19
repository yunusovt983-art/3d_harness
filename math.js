// Harness 3D · уравнения математической физики.
// Data: math-data/equations.json (built by math-data/build.py from the live catalog).
// Values from the JSON are text: every one goes through esc() before joining HTML.
{
const DOMAINS = [
  {id: 'heat', name: 'Термодинамика и теплопередача', where: 'math_physics.rs · grid.rs · mechanics.rs · harness3d::thermal'},
  {id: 'hydro', name: 'Гидродинамика', where: 'grid.rs · system_v, system_v_T · coupled/finite'},
  {id: 'elastic', name: 'Упругость и разрушение', where: 'mechanics.rs · system_u_v, system_u_v_T · electrostatics/{tensor,bulk,fracture}.rs'},
  {id: 'mech', name: 'Механика и вариационные принципы', where: 'assets/actions/*.tex · noether.rs · variation/'},
  {id: 'em', name: 'Электродинамика', where: 'electrostatics.rs · electrostatics/{poisson,mhd,plasma,transient}.rs'},
  {id: 'atmo', name: 'Атмосфера', where: 'atmosphere/{barotropic,baroclinic,chemistry}.rs'},
  {id: 'quantum', name: 'Квантовая механика: угловой момент', where: 'variation/{wigner,yutsis,spin,recoupling}.rs'},
  {id: 'nuclear', name: 'Ядерная физика', where: 'harness3d/src/rd0410_physics.rs'},
  {id: 'optics', name: 'Лазерная физика и оптика', where: 'assets/odes/laser.tex · laser.rs; Studio: раздел «Лазерная резка» пуст'},
  {id: 'gr', name: 'ОТО и риманова геометрия', where: 'assets/metrics/*.tex · connection.rs · geodesic.rs'},
  {id: 'stars', name: 'Звёзды и плазма', where: 'assets/equations/stellar/*.tex · stellar.rs'},
];
const STATUS = {compiled: 'скомпилировано', hand: 'рукописный Rust', source: 'только источник'};

const EXAMPLES = [
  {
    tab: 'Теплопроводность 1D',
    id: 'heat_1d',
    note: 'Скалярная формула: каждая строка .tex — одна функция <code>calc_*</code>. Порядок параметров зафиксирован сигнатурой каталога, а не алфавитом.',
    gen: `#[allow(non_snake_case, unused_parens)]
pub fn calc_T_t(v_alpha: f64, v_T_xx: f64) -> f64 { (v_alpha * v_T_xx) }
#[allow(non_snake_case, unused_parens)]
pub fn calc_alpha(v_k: f64, v_rho: f64, v_c: f64) -> f64 { (v_k / (v_rho * v_c)) }`,
    shellPath: 'crates/math_physics/src/math_physics.rs · heat_step',
    shell: `if r > 0.5 { return Err(Error::UnstableStep); }
let mut next = kelvin.to_vec();
for (out, w) in next[1..].iter_mut().zip(kelvin.windows(3)) {
    let curvature = generated::calc_D(w[0], w[1], w[2], dx);
    *out = w[1] + dt * generated::calc_T_t(alpha, curvature);
}`,
    testPath: 'crates/math_physics/src/math_physics.rs · sine_mode_converges',
    test: `let exact = 300. + 10. * (-PI * PI / 16.).exp();
let (a, b) = (error(16), error(32));
assert!(b < 0.002 && b < a / 3.9);`,
    result: 'N = 16: 0,00536 K, N = 32: 0,00134 K. Отношение 4,01 — второй порядок по пространству при r = 1/4.',
  },
  {
    tab: 'Звук 3D',
    id: 'sound',
    note: 'Пространственная формула: Δ раскрывается в 7-точечный шаблон, ∂²/∂t² — в центральный шаг по времени. Функция берёт замыкание выборки поля и ничего не хранит.',
    gen: `pub fn calc_phi_step2(h: [f64;3], v_c: f64, v_phi: impl Fn([isize; 3]) -> f64,
                      dt: f64, previous: f64) -> f64 {
  let f1 = |p| f0(p).powi(2);                       // c^2
  let f2 = |p| v_phi(p);
  let f3 = |p| ((f2(shift(p,0,1))-f2(p))+(f2(shift(p,0,-1))-f2(p)))/h[0].powi(2)
             + ... /h[1].powi(2) + ... /h[2].powi(2);  // Δφ
  let f4 = |p| f1(p) * f3(p);
  2.0 * v_phi([0;3]) - previous + dt.powi(2) * f4([0;3])
}`,
    shellPath: 'crates/math_physics/src/grid.rs · Grid3::wave_step',
    shell: `self.check_step(c, dt, true)?;
self.advance(current, |i, sample| {
    generated::calc_phi_step2(self.h, c, sample, dt, previous[i])
})`,
    testPath: 'crates/math_physics/tests/fields.rs · convergence_of_heat_and_sound',
    test: `let coarse = mode_errors(8);
let fine = mode_errors(16);
for i in 0..2 {
    assert!(fine[i] < coarse[i] / 3.8 && fine[i] < 0.003)
}`,
    result: 'Стоячая волна в единичном кубе: 0,00695 → 0,00174 при N = 8 → 16, отношение 4,00. Тепло в той же функции: 0,00479 → 0,00118, отношение 4,07.',
  },
  {
    tab: 'Действие Кеплера',
    id: 'kepler',
    note: 'Действие с <code>\\dot r</code>, <code>\\dot\\phi</code> распознаётся как вариационное. Компилятор выводит уравнения Лагранжа, импульсы, энергию и проверяет симметрии времени и поворота, из которых по Нётер следуют сохранение энергии и момента.',
    gen: `pub const EQUATIONS:[&str;2]=["d/dt (ṙ) = r · φ̇² − k/r²", "d/dt (r² · φ̇) = 0"];
pub const TIME_TRANSLATION:bool=true;
pub const ROTATION:bool=true;
pub fn evaluate(v_t:f64,y:[f64;4],v_k:f64)->Option<Sample>{
    let [v_r,v_phi,v_dr,v_dphi]=y;
    if v_r<=0.0 || ... {return None}
    let l=(((v_dr.powi(2) + (v_r.powi(2) * v_dphi.powi(2))) / 2.0_f64) + (v_k / v_r));
    ...
    let acceleration=[(c*f-b*g)/det,(a*g-b*f)/det];
    Some(Sample{acceleration,momentum,energy,rates})
}`,
    shellPath: 'crates/math_physics/src/noether.rs · rk4',
    shell: `let flow = |time, z: State| {
    let [ar, ap] = evaluate(time, z, k)?.acceleration;
    Some([z[2], z[3], ar, ap])
};
let a = flow(t, y)?;
let b = flow(t + h / 2., shift(a, h / 2.))?;
// ... классический RK4`,
    testPath: 'crates/math_physics/tests/variation.rs · convergence_and_reference_ellipse',
    test: `for e in [0., 0.0167, 0.20563593] {
    for n in [24, 96, 384] {
        let trial = revolution(1., e, 1., n).unwrap();
        // сравнение с эллипсом через уравнение Кеплера u − e sin u = m
        if e > 0. { assert!(max_error < last / 10.); }
        if n == 384 { assert!(trial.conserved() && max_error < 1e-6); }
    }
}`,
    result: 'Меркурий, e = 0,2056: 2,9·10⁻⁴ → 1,6·10⁻⁶ → 6,8·10⁻⁹ при n = 24 → 96 → 384, порядок ≈ 3,9 из 4 для RK4. Земля, e = 0,0167: 8,0·10⁻⁶ → 3,1·10⁻⁸, порядок 4,0.',
  },
  {
    tab: 'Шварцшильд',
    id: 'schwarzschild',
    note: 'Точное действие частицы −∫dτ в координатном времени. Корень — новый узел <code>Expr::Sqrt</code>; производные, гессиан и ускорения выводит тот же вариационный компилятор, что и для Кеплера. Время и φ не входят в L, поэтому по Нётер сохраняются E и L.',
    gen: `pub mod schwarzschild {
    pub const TIME_TRANSLATION:bool=true;
    pub const ROTATION:bool=true;
    pub fn evaluate(v_t:f64,y:[f64;4],v_k:f64)->Option<Sample>{
        let [v_r,v_phi,v_dr,v_dphi]=y;
        let l=(-(((1.0_f64 - ((2.0_f64 * v_k) / v_r))
              - (v_dr.powi(2) / (1.0_f64 - ((2.0_f64 * v_k) / v_r))))
              - (v_r.powi(2) * v_dphi.powi(2))).sqrt());
        ... // импульсы, гессиан 2×2, ускорения
    }
}`,
    shellPath: 'crates/math_physics/src/geodesic.rs · revolution',
    shell: `let next = rk4(y, h, b.k).ok_or(err)?;
if !outbound && y[2] < 0. && next[2] >= 0. {
    // перицентр: бисекция по длине последнего шага RK4
    let s = crossing(y, h, b.k).ok_or(err)?;
    let end = rk4(y, s, b.k).ok_or(err)?;
    return Ok(Revolution { advance: end[1] - TAU, .. });
}`,
    testPath: 'crates/math_physics/tests/geodesic.rs · strong_field_advance_converges_at_fourth_order',
    test: `let b = bound(1., 20., 60.).unwrap();
let exact = advance(&b); // квадратура по u = 1/r, без сгенерированного кода
for steps in [400, 800, 1600] {
    let rev = revolution(&b, steps).unwrap();
    errors.push((rev.advance - exact).abs());
}
assert!(order.iter().all(|p| *p > 3.6));`,
    result: 'Перицентр 20k, апоцентр 60k: 0,743918 рад за оборот против 0,628 по первой поправке 6πk/p. Ошибка 3,1·10⁻⁹ → 2,0·10⁻¹⁰ → 1,3·10⁻¹¹, порядок 3,97. Меркурий: 42,98″ за век. Круговая орбита Ω² = k/r³ даёт r̈ = 0 до 10⁻¹⁴.',
  },
  {
    tab: 'Кристоффель',
    id: 'christoffel',
    note: 'Метрика задаётся строкой ds². Компилятор переписывает dθ и dφ в символы, берёт g_ab = ½ ∂²ds²/∂dxᵃ∂dxᵇ и символьно дифференцирует компоненты один и два раза. Обращение g, Γ и тензор Римана считает <code>connection.rs</code>.',
    texOverride: String.raw`ds^2=a^2\,d\theta^2+a^2\sin^2\theta\,d\phi^2`,
    gen: `pub mod metric_sphere {
    pub const COORDINATES: [&str; 2] = ["theta", "phi"];
    pub const PARAMETERS: [&str; 1] = ["a"];
    pub fn metric(x: [f64; 2], p: [f64; 1]) -> [[f64; 2]; 2] {
        let [v_theta, v_phi] = x;
        let [v_a] = p;
        let mut g = [[0.0_f64; 2]; 2];
        g[0][0] = v_a.powi(2);
        g[1][1] = (v_a.powi(2) * v_theta.sin().powi(2));
        g
    }
    // first(): ∂_c g_ab, second(): ∂_c ∂_e g_ab
    pub fn christoffel(x, p) -> Option<[[[f64; 2]; 2]; 2]> {
        crate::connection::christoffel(&metric(x, p), &first(x, p))
    }
}`,
    shellPath: 'crates/math_physics/src/connection.rs · christoffel',
    shell: `/// Γ^a_bc = ½ g^ad (∂_b g_dc + ∂_c g_db − ∂_d g_bc).
pub fn christoffel<const N: usize>(g: &Matrix<N>, dg: &Rank3<N>)
    -> Option<Rank3<N>> {
    Some(christoffel_with(&inverse(g)?, dg))
}`,
    testPath: 'crates/math_physics/tests/connection.rs · sphere_has_textbook_symbols_and_constant_curvature',
    test: `let g = metric_sphere::christoffel(x, p).unwrap();
close(g[0][1][1], -theta.sin() * theta.cos(), 1e-14, "Γ^θ_φφ");
close(g[1][0][1], theta.cos() / theta.sin(), 1e-14, "Γ^φ_θφ");
let inv = connection::sphere(a, theta).unwrap();
close(inv.ricci, 2. / (a * a), 1e-12, "R = 2/a²");
assert!(metric_sphere::christoffel([0., 0.], [1.]).is_none()); // полюс`,
    result: 'Сфера: Γ и R = 2/a² совпадают с учебником. Шварцшильд: 9 ненулевых Γ до 10⁻¹³, R_ab = 0, K = 48k²/r⁶. Вращающаяся система: кривизна 0, Γ^r_tt = −w²r. На экваторе −Γuu совпадает с ускорениями из действия −∫dτ до 10⁻¹².',
  },
  {
    tab: 'Лазер',
    id: 'rate',
    note: 'Новый вид документа — система ОДУ без сетки. <code>math_tex::ode</code> читает строки <code>\\frac{dX}{dt} = …</code>, проверяет размерности по каталогу (м⁻³/с) и печатает чистую <code>rates(t, y, p)</code>. Интегрирует общий RK4 <code>math_physics::ode</code>, а порог, стационар и частоту колебаний даёт оболочка <code>laser.rs</code>.',
    gen: `pub mod ode_laser {
    pub const STATES: [&str; 2] = ["N", "phi"];
    pub const PARAMETERS: [&str; 5] = ["R", "c", "sigma", "tau", "tau_c"];
    pub fn rates(t: f64, y: [f64; 2], p: [f64; 5]) -> [f64; 2] {
        let v_t = t;
        let [v_N, v_phi] = y;
        let [v_R, v_c, v_sigma, v_tau, v_tau_c] = p;
        [
            ((v_R - (v_N / v_tau)) - (((v_sigma * v_c) * v_N) * v_phi)),
            ((((v_sigma * v_c) * v_N) - (1.0_f64 / v_tau_c)) * v_phi)
        ]
    }
}`,
    shellPath: 'crates/math_physics/src/laser.rs · Laser::relaxation',
    shell: `/// λ² + 2γλ + ω₀² = 0, 2γ = 1/τ + σcφ*, ω₀² = σcφ*/τ_c
pub fn relaxation(&self) -> Option<Relaxation> {
    let [_, photons] = self.steady()?;
    let gain = self.sigma * self.c * photons;
    let gamma = 0.5 * (1. / self.tau + gain);
    let omega2 = gain / self.tau_c - gamma * gamma;
    (omega2 > 0.).then(|| Relaxation { omega: omega2.sqrt(), gamma })
}`,
    testPath: 'crates/math_physics/tests/laser.rs · relaxation_oscillations_match_the_linearisation',
    test: `let path = l.simulate([n_th * (1. + 1e-4), phi_star], h, 12_000).unwrap();
// восходящие пересечения N = N_th → период
let measured = (crossings[last] - crossings[0]) / (crossings.len() - 1) as f64;
assert!((measured / period - 1.).abs() < 1e-4);
// отношение пиков → затухание
assert!((decay / r.gamma - 1.).abs() < 1e-2);`,
    result: 'Nd:YAG (σ = 2,8·10⁻²³ м², τ = 230 мкс, τ_c = 10 нс), накачка 2R_th: период 9,529203 мкс против 9,529129 мкс по линеаризации, затухание 4,3479·10³ против 4,3478·10³ с⁻¹. Включение: пичок 5,8·10²¹ м⁻³ через 752 мкс, к 6 мс стационар до 10⁻⁷. Ниже порога порядок RK4 4,03.',
  },
];

const NEXT = [
  {t: 'Точечная кинетика РД-0410 из рукописного кода в .tex', tex: String.raw`\frac{dn}{dt}=\frac{\rho-\beta}{\Lambda}n+\lambda C,\qquad \frac{dC}{dt}=\frac{\beta}{\Lambda}n-\lambda C`,
   why: 'Сейчас уравнения записаны вручную в <code>harness3d::rd0410_physics</code>. Перенос в каталог даст проверку размерностей и одну запись вместо двух.',
   checks: ['Замкнутая точка: C₀ = βn₀/(Λλ) — та же формула уже стоит в коде, тест должен сравнить их.', 'Жёсткость: Λ ≈ 10⁻⁵ с, нужна неявная схема; проверка порядка на скачке ρ.', 'Эталон: асимптотический период по inhour-уравнению.']},
  {t: 'Цепочка распадов Бейтмана', tex: String.raw`\frac{dN_i}{dt}=\lambda_{i-1}N_{i-1}-\lambda_iN_i`,
   why: 'Простая линейная система, источник <code>Radioactivity.tex</code>. Хороший тест для ОДУ-вида раньше лазера.',
   checks: ['Замкнутая форма Бейтмана для 3 звеньев.', 'Сохранение: ΣN_i + распавшиеся = N₀ до машинной точности.', 'Порядок 4 по шагу.']},
  {t: 'Электромагнитная волна на сетке Йи', tex: String.raw`\frac{\partial\mathbf E}{\partial t}=c^2\nabla\times\mathbf B,\qquad \frac{\partial\mathbf B}{\partial t}=-\nabla\times\mathbf E`,
   why: 'Системы и ∇× уже есть, нет разнесённой сетки. Закрывает разрыв между электростатикой и Максвеллом из постановки магнетрона.',
   checks: ['Дисперсия: численная скорость моды против c, второй порядок.', 'Энергия ∫(E² + c²B²) сохраняется схемой с перешагиванием.', '∇·B = 0 держится до машинной точности.']},
  {t: 'Уравнение Шрёдингера, Кранк–Николсон', tex: String.raw`i\hbar\frac{\partial\psi}{\partial t}=-\frac{\hbar^2}{2m}\Delta\psi+V\psi`,
   why: 'Самое дорогое: компилятору нужен комплексный тип. Источник — LL III (LaTeX-перевёрстка) и Шрёдингер 1926.',
   checks: ['Норма ∫|ψ|² сохраняется: схема унитарна.', 'Замкнутая точка: собственные состояния осциллятора стоят на месте, E = ħω(n + ½).', 'Порядок 2 по t и x.']},
];

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const tex = (s, display) => {
  try { return katex.renderToString(s, {displayMode: !!display, throwOnError: false, strict: false}); }
  catch (e) { return `<code>${esc(s)}</code>`; }
};
const $ = id => document.getElementById(id);
let rows = [];

function figs() {
  const n = st => rows.filter(r => r.status === st).length;
  const m = rows.filter(r => r.measured).length;
  $('figs').innerHTML = [
    ['c', n('compiled'), `скомпилировано из .tex и под тестом: ${rows.filter(r => r.status === 'compiled' && !['action', 'metric', 'ode'].includes(r.kind)).length} уравнений каталога, ${rows.filter(r => r.kind === 'action').length} действия, метрики (Γ, Риман) и ОДУ лазера`],
    ['h', n('hand'), 'рукописных решателей с тестами, формулы вне каталога'],
    ['s', n('source'), 'уравнений только в источниках'],
    ['m', m, 'с измеренным числом: эталон или порядок сходимости'],
  ].map(([k, v, t]) => `<div class="fig ${k}"><b>${v}</b><span>${t}</span></div>`).join('');
}

function map() {
  $('map').innerHTML = DOMAINS.map(d => {
    const own = rows.filter(r => r.domain === d.id);
    const c = own.filter(r => r.status === 'compiled').length;
    const h = own.filter(r => r.status === 'hand').length;
    const s = own.filter(r => r.status === 'source').length;
    const total = own.length || 1;
    const items = own.map(r => `<li><span class="chip ${r.status}" title="${STATUS[r.status]}">${r.status === 'compiled' ? '.tex' : r.status === 'hand' ? 'Rust' : 'книга'}</span> ${esc(r.title)}${r.measured ? ' <span class="chip measured">измерено</span>' : ''}</li>`).join('');
    return `<article class="card dom"><h3>${d.name}</h3>
      <div class="bar" aria-hidden="true"><i class="c" style="width:${c / total * 100}%"></i><i class="h" style="width:${h / total * 100}%"></i><i class="s" style="width:${s / total * 100}%"></i></div>
      <div class="n">${c} скомпилировано · ${h} рукописно · ${s} источник</div>
      <ul>${items}</ul>
      <p class="where"><code>${esc(d.where)}</code></p>
      <button type="button" data-dom="${d.id}">Показать в поиске →</button></article>`;
  }).join('');
  $('map').addEventListener('click', e => {
    const b = e.target.closest('button[data-dom]');
    if (!b) return;
    $('dom').value = b.dataset.dom; $('st').value = ''; $('q').value = ''; $('meas').checked = false;
    list(); $('search').scrollIntoView({behavior: 'smooth'});
  });
}

function examples() {
  $('extabs').innerHTML = EXAMPLES.map((x, i) => `<button class="tab" role="tab" id="tab-${x.id}" aria-selected="${i === 0}" data-i="${i}">${x.tab}</button>`).join('');
  const show = i => {
    const x = EXAMPLES[i], r = rows.find(r => r.id === x.id) || {};
    [...$('extabs').children].forEach((b, j) => b.setAttribute('aria-selected', j === i));
    $('ex').innerHTML = `<div class="ex">
      <div>
        <div class="tex">${tex(x.texOverride || r.tex || '', true)}</div>
        <p style="font-size:14.5px;margin-top:8px">${x.note}</p>
        <div class="facts">
          <div><b>Файл:</b> <code>${esc(r.file)}</code></div>
          <div><b>Источник:</b> ${esc(r.source)}</div>
          <div><b>Вызов:</b> <code>${esc(r.call)}</code></div>
          <div style="color:var(--accent)"><b>Измерено:</b> ${x.result}</div>
        </div>
      </div>
      <div class="code">
        <div class="path"><span>OUT_DIR/equations.rs · сгенерировано build.rs</span><button class="copy" data-copy="g${i}">Копировать</button></div>
        <pre id="g${i}">${esc(x.gen)}</pre>
        <div class="path"><span>${esc(x.shellPath)}</span></div>
        <pre>${esc(x.shell)}</pre>
        <div class="path"><span>${esc(x.testPath)}</span></div>
        <pre>${esc(x.test)}</pre>
      </div></div>`;
  };
  $('extabs').addEventListener('click', e => { const b = e.target.closest('.tab'); if (b) show(+b.dataset.i); });
  $('extabs').addEventListener('keydown', e => {
    const tabs = [...$('extabs').children], i = tabs.indexOf(document.activeElement);
    if (i < 0 || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const j = (i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
    tabs[j].focus(); show(j);
  });
  show(0);
}

function list() {
  const q = $('q').value.trim().toLowerCase(), d = $('dom').value, s = $('st').value, m = $('meas').checked;
  const hit = rows.filter(r => (!d || r.domain === d) && (!s || r.status === s) && (!m || r.measured) &&
    (!q || [r.id, r.title, r.tex, r.file, r.call, r.source, r.explanation, ...(r.rust || []), ...(r.tests || [])].join(' ').toLowerCase().includes(q)));
  $('count').textContent = `${hit.length} из ${rows.length}`;
  const dn = Object.fromEntries(DOMAINS.map(x => [x.id, x.name]));
  $('list').innerHTML = hit.length ? hit.map(r => `<article class="card item ${r.status}">
      <div class="top"><h3>${esc(r.title)}</h3><span class="chip ${r.status}">${STATUS[r.status]}</span></div>
      <div class="tex">${tex(r.tex, true)}</div>
      ${r.measured ? `<div class="measured">Измерено: ${esc(r.measured)}</div>` : ''}
      <div class="meta">
        <div>${esc(dn[r.domain])}</div>
        <div><code>${esc(r.file)}</code></div>
        ${r.rust && r.rust.length ? `<div>Rust: <code>${esc(r.rust.join(', '))}</code>${r.call ? ` → <code>${esc(r.call)}</code>` : ''}</div>` : ''}
        ${(r.tests || []).map(t => `<div>Тест: <code>${esc(t)}</code></div>`).join('')}
        <div>${esc(r.source)}</div>
      </div></article>`).join('') : '<p class="empty">Ничего не найдено. Сбросьте фильтры.</p>';
}

function next() {
  $('nextlist').innerHTML = NEXT.map((n, i) => `<div class="card nx"><div class="k">${i + 1}</div><div>
    <h3>${n.t}</h3><div class="tex">${tex(n.tex, true)}</div><p style="font-size:14.5px">${n.why}</p>
    <ul>${n.checks.map(c => `<li>${c}</li>`).join('')}</ul></div></div>`).join('');
}

function staticTex() {
  document.querySelectorAll('[data-tex]').forEach(el => { el.innerHTML = tex(el.dataset.tex, true); });
}

function copy() {
  document.addEventListener('click', async e => {
    const b = e.target.closest('.copy');
    if (!b) return;
    try { await navigator.clipboard.writeText($(b.dataset.copy).textContent); b.textContent = 'Скопировано'; }
    catch { b.textContent = 'Не удалось'; }
    setTimeout(() => { b.textContent = 'Копировать'; }, 1500);
  });
}

// Report height to a parent page that embeds this one in an iframe.
function height() {
  if (parent === window) return;
  const send = () => parent.postMessage({type: 'harness-math-height', height: document.documentElement.scrollHeight}, '*');
  const ro = new ResizeObserver(send);
  ro.observe(document.body);
  send();
}

async function start() {
  $('dom').innerHTML = '<option value="">Все области</option>' + DOMAINS.map(d => `<option value="${d.id}">${d.name}</option>`).join('');
  ['q', 'dom', 'st', 'meas'].forEach(id => $(id).addEventListener('input', list));
  copy();
  height();
  try {
    const res = await fetch('math-data/equations.json');
    rows = (await res.json()).rows;
  } catch (e) {
    $('count').textContent = 'Не удалось загрузить math-data/equations.json';
    return;
  }
  if (typeof katex === 'undefined') {
    window.katex = {renderToString: s => `<code>${esc(s)}</code>`};
  }
  staticTex(); figs(); map(); examples(); list(); next();
  addEventListener('claude:export', e => e.detail.setRows('#list', rows.map(r => ({
    'Уравнение': r.title, 'Статус': STATUS[r.status], 'TeX': r.tex, 'Файл': r.file,
    'Rust': (r.rust || []).join(', '), 'Тесты': (r.tests || []).join('; '), 'Измерено': r.measured || '', 'Источник': r.source,
  }))));
}

start();
}
