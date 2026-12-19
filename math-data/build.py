#!/usr/bin/env python3
"""Build docs/math-data/equations.json from the real catalog plus curated rows.

Catalog rows (status "compiled") take their TeX text, kind, sources and
signatures straight from crates/math_physics/assets/equations/catalog.json.
Hand-written and source-only rows are curated below with file paths that
were checked against the tree on 2026-12-18.
"""
import json, pathlib, sys

root = pathlib.Path(sys.argv[1])
eq_dir = root / "crates/math_physics/assets/equations"
cat = json.loads((eq_dir / "catalog.json").read_text())
books = {"ll7": "Ландау–Лифшиц, т. VII «Теория упругости»",
         "ll6": "Ландау–Лифшиц, т. VI «Гидродинамика»",
         "ts": "Тихонов, Самарский «Уравнения математической физики»",
         "ll2": "Ландау–Лифшиц, т. II «Теория поля»",
         "ll5": "Ландау–Лифшиц, т. V «Статистическая физика, ч. 1»",
         "ll8": "Ландау–Лифшиц, т. VIII «Электродинамика сплошных сред»",
         "parker1958": "Parker, «Dynamics of the Interplanetary Gas and Magnetic Fields», ApJ 128 (1958)",
         "eddington1926": "Eddington, «The Internal Constitution of the Stars» (1926)"}

# id -> (domain, title, rust call site, tests, measured or None)
CURATED = {
 "fourier_1d": ("heat", "Закон Фурье, 1D", "math_physics::flux", ["src/math_physics.rs · units_and_direction"], None),
 "heat_1d": ("heat", "Теплопроводность, 1D", "math_physics::{diffusivity, heat_step}",
             ["src/math_physics.rs · sine_mode_converges", "src/math_physics.rs · fixed_ends_and_stability_limit"],
             "Синус-мода: ошибка 0,00536 K при N=16 и 0,00134 K при N=32, отношение 4,01 → 2-й порядок"),
 "cooling": ("heat", "Охлаждение по Ньютону", "mechanics::cooling_step", ["tests/physics.rs · exchange_both_directions_and_convergence"], None),
 "difference": ("heat", "Центральная разность", "math_physics::heat_step", ["src/math_physics.rs · sine_mode_converges"], None),
 "flux3": ("heat", "Тепловой поток, 3D", "grid::heat_flux3", ["tests/fields.rs · physical_fields_on_rectangular_mesh"], None),
 "heat3": ("heat", "Теплопроводность, 3D", "Grid3::heat_step",
           ["tests/fields.rs · convergence_of_heat_and_sound", "tests/fields.rs · boundary_step_and_cfl"],
           "Мода в кубе: 0,00479 → 0,00118 при N=8 → 16, отношение 4,07 → 2-й порядок"),
 "rod": ("elastic", "Закон Гука для стержня", "mechanics::{strain, stress}", ["tests/physics.rs · axial_bar_with_internal_load_and_two_sections"], None),
 "element": ("elastic", "Жёсткость элемента EA/L", "mechanics::rod_fem", ["tests/physics.rs · axial_bar_with_internal_load_and_two_sections"], None),
 "isotropic": ("elastic", "Напряжения изотропного тела", "mechanics::isotropic_stress", ["tests/physics.rs · stress_is_gradient_of_energy"], None),
 "energy": ("elastic", "Упругая энергия", "mechanics::strain_energy", ["tests/physics.rs · stress_is_gradient_of_energy"],
            "Шесть компонент σ совпадают с численным градиентом W"),
 "variation": ("elastic", "Напряжение как ∂W/∂ε", "mechanics::energy_derivative", ["tests/physics.rs · differentiated_energy_matches_axial_stress"], None),
 "elastic": ("elastic", "Динамическая упругость (две поляризации)", "math_physics::elastic::{step, integrate}",
             ["tests/systems.rs · both_polarizations_and_convected_heat_converge"], "Продольная и поперечная волны сходятся при сгущении сетки"),
 "thermoelastic": ("elastic", "Термоупругость", "math_physics::thermoelastic::{rates, integrate}",
                   ["tests/systems.rs · feedback_is_bidirectional", "tests/systems.rs · thermal_feedback_changes_the_wave_speed"], None),
 "shear": ("hydro", "Течение Куэтта", "mechanics::shear", ["tests/physics.rs · newtonian_reference"], None),
 "pipe": ("hydro", "Расход Пуазейля", "mechanics::pipe_flow", ["tests/physics.rs · newtonian_reference"], None),
 "section": ("hydro", "Массовый расход через сечение (интеграл)", "mechanics::mass_flow", ["tests/physics.rs · section_integral_matches_poiseuille"],
             "Интеграл Симпсона совпадает с формулой Пуазейля"),
 "continuity": ("hydro", "Уравнение непрерывности", "grid::density_rate", ["tests/fields.rs · physical_fields_on_rectangular_mesh"], None),
 "vorticity": ("hydro", "Завихренность rot v", "grid::vorticity", ["tests/fields.rs · physical_fields_on_rectangular_mesh"], None),
 "sound": ("hydro", "Звук: волновое уравнение", "Grid3::{wave_start, wave_step}", ["tests/fields.rs · convergence_of_heat_and_sound"],
           "Стоячая волна: 0,00695 → 0,00174 при N=8 → 16, отношение 4,00 → 2-й порядок"),
 "navier": ("hydro", "Навье–Стокс, несжимаемый", "math_physics::navier::{step, integrate}",
            ["tests/systems.rs · taylor_green_projection", "tests/systems.rs · projection_removes_a_gradient_on_an_odd_grid"], None),
 "lapse": ("atmo", "Сухоадиабатический градиент g/c_p", "atmosphere::{dry_lapse_rate, convectively_stable}",
           ["src/atmosphere.rs · dry_lapse_rate_matches_landau_footnote"], "g = 9,81, c_p = 1005: 0,00976 К/м — сноска Ландау о воздухе"),
 "gravitational_radius": ("gr", "Гравитационный радиус r_g = 2GM/c²", "blackhole::gravitational_radius",
                          ["tests/blackhole.rs · radii_follow_landau_lifshitz"], "Солнце: 2,953 км (ЛЛ: 3 км); Sgr A*: 1,27·10¹⁰ м"),
 "photon_orbit": ("gr", "Фотонная орбита 3GM/c²", "blackhole::photon_orbit", ["tests/blackhole.rs · radii_follow_landau_lifshitz"], None),
 "isco": ("gr", "Последняя устойчивая круговая орбита 6GM/c²", "blackhole::isco", ["tests/blackhole.rs · radii_follow_landau_lifshitz"], None),
 "capture": ("gr", "Прицельное расстояние захвата света 3√3 GM/c²", "blackhole::capture_parameter", ["tests/blackhole.rs · radii_follow_landau_lifshitz"], None),
 "shadow": ("gr", "Угловой диаметр тени чёрной дыры", "blackhole::shadow_angle", ["tests/blackhole.rs · sgr_a_star_shadow_matches_eht_ring"],
            "Sgr A*: 53,3 мкс дуги при M = 4,297·10⁶ M☉, D = 8,277 кпк; EHT 2022: 51,8 ± 2,3"),
 "perihelion_shift": ("gr", "Смещение перигелия за оборот", "blackhole::perihelion_shift", ["tests/blackhole.rs · perihelion_shift_of_mercury_and_s2"],
                      "Меркурий 43,0″ за век (ЛЛ: 43,0″); S2 12,15′ за оборот (GRAVITY 2020)"),
 "kerr_horizon": ("gr", "Горизонт Керра", "blackhole::kerr_horizon", ["tests/blackhole.rs · kerr_horizon_limits"], "a = 0,9M: r_h = 0,718 r_g; при a > r_g/2 — None"),
 # Stars and plasma: catalog rows added by the Solar System session, called from src/stellar.rs.
 "hydrostatic": ("stars", "Гидростатическое равновесие звезды", "stellar::central_pressure",
                 ["src/stellar.rs · uniform_star_central_pressure_is_analytic", "src/stellar.rs · linear_density_star_converges"],
                 "Однородное Солнце: P_c = 1,345·10¹⁴ Па совпадает с 3GM²/(8πR⁴) до 10⁻¹⁰; линейный профиль ρ — до 10⁻⁸"),
 "stellar_mass": ("stars", "Масса внутри радиуса m′ = 4πr²ρ", "stellar::central_pressure",
                  ["src/stellar.rs · uniform_star_central_pressure_is_analytic"], "Интеграл массы однородного Солнца: M☉ до 10⁻¹²"),
 "stefan": ("stars", "Светимость по Стефану–Больцману", "stellar::luminosity", ["src/stellar.rs · sun_luminosity_matches_iau_nominal"],
            "R☉ = 6,957·10⁸ м, T = 5772 K: L = 3,828·10²⁶ Вт — номинал МАС 2015 до 10⁻³"),
 "lane_emden": ("stars", "Уравнение Лейна–Эмдена для политропы", "stellar::polytrope_radius",
                ["src/stellar.rs · polytrope_radii_match_known_zeros", "tests/stellar.rs · new_grammar_compiles_and_matches_analytic_values"],
                "Первый нуль x₁: √6 и π до 10⁻⁹ (n = 0, 1); 3,65375 и 6,89685 до 10⁻⁵ (n = 1,5 и 3); при n = 5 нуля нет"),
 "alfven": ("stars", "Альфвеновская скорость", "stellar::alfven_speed", ["src/stellar.rs · coronal_alfven_speed"],
            "Корона: B = 1 мТл, ρ = 10⁻¹² кг/м³ → 892 км/с"),
 "plasma_beta": ("stars", "Плазменное β: газ против поля", "stellar::plasma_beta", ["src/stellar.rs · corona_beta_and_current_free_field"], None),
 "induction": ("stars", "Уравнение индукции МГД", "stellar::induction_step",
               ["src/stellar.rs · induction_diffuses_a_sine_at_the_analytic_rate", "tests/stellar.rs · new_grammar_compiles_and_matches_analytic_values"],
               "Синус-мода при v = 0: шаг совпадает с −η(2−2cos kh)/h² до 10⁻¹⁴, отклонение от −ηk² меньше h²"),
 "potential_field": ("stars", "Потенциальное поле короны B = −∇Φ", "stellar::potential_field",
                     ["src/stellar.rs · corona_beta_and_current_free_field"], None),
 "parker": ("stars", "Спираль Паркера: азимутальное поле ветра", "stellar::parker_azimuthal_field",
            ["src/stellar.rs · parker_spiral_at_earth_and_on_the_cylinder"],
            "У Земли при v = 400 км/с угол поля 46,97°; на цилиндре r = v/(Ω sin θ) |B_φ| = |B_r| до 10⁻¹²"),
 "radiative": ("stars", "Лучистый перенос: градиент температуры", "stellar::radiative_gradient",
               ["src/stellar.rs · radiative_gradient_carries_the_luminosity"],
               "κ = 0,1 м²/кг, ρ = 10³ кг/м³, r = 5·10⁸ м, T = 2·10⁶ K: dT/dr = −5,036·10⁻³ К/м; поток −(c/3κρ)d(aT⁴)/dr равен L/(4πr²) до 10⁻¹²"),
 "convection": ("hydro", "Конвекция: скорость и температура", "math_physics::convection::step",
                ["tests/systems.rs · both_polarizations_and_convected_heat_converge"], "Переносимое тепло сходится при сгущении сетки"),
}

TITLES = {"ll7": "LL VII", "ll6": "LL VI", "ts": "Тихонов–Самарский", "ll2": "LL II",
          "ll5": "LL V", "ll8": "LL VIII", "parker1958": "Parker 1958, ApJ 128",
          "eddington1926": "Eddington 1926"}

rows = []
skipped = [e["id"] for e in cat["equations"] if e["id"] not in CURATED]
if skipped:
    print("not curated yet (other sessions' work, left out):", skipped, file=sys.stderr)
for e in cat["equations"]:
    if e["id"] not in CURATED:
        continue
    dom, title, call, tests, measured = CURATED[e["id"]]
    tex = (eq_dir / e["tex"]).read_text().strip()
    rows.append({
        "id": e["id"], "title": title, "domain": dom, "status": "compiled",
        "measured": measured, "tex": tex, "kind": e["kind"],
        "file": f"crates/math_physics/assets/equations/{e['tex']}",
        "rust": [f"calc_{s['output']}" for s in e["signature"]] or [ {"navier":"system_v","elastic":"system_u_v","thermoelastic":"system_u_v_T","convection":"system_v_T"}[e["id"]] ],
        "call": call, "tests": [f"crates/math_physics/{t}" for t in tests],
        "source": "; ".join(f"{TITLES[s['book']]} {s['location']}, с. {s['page']}" for s in e["sources"]),
        "derived": e["derived"], "explanation": e["explanation"],
    })

SCHWARZSCHILD = {
    "id": "schwarzschild", "domain": "gr", "status": "compiled", "kind": "action",
    "title": "Геодесические Шварцшильда (точное действие −∫dτ)",
    "measured": "Перицентр 20k–60k: ошибка 3,1·10⁻⁹ → 2,0·10⁻¹⁰ → 1,3·10⁻¹¹ рад при 400 → 800 → 1600 шагах, порядок 3,97; Меркурий 42,98″ за век",
    "rust": ["schwarzschild::evaluate", "schwarzschild::TIME_TRANSLATION", "schwarzschild::ROTATION"],
    "call": "geodesic::revolution",
    "tests": ["crates/math_physics/tests/geodesic.rs · circular_orbit_is_a_closed_point",
              "crates/math_physics/tests/geodesic.rs · strong_field_advance_converges_at_fourth_order",
              "crates/math_physics/tests/geodesic.rs · mercury_advances_43_arcseconds_per_century"],
    "source": "Seago, Edinburgh GR (LaTeX/university-physics-notes/year-4/General-Relativity/gr.tex); LL II «Теория поля»",
    "derived": True,
}

for a in cat["actions"]:
    tex = (eq_dir / a["tex"]).read_text().strip()
    if a["id"] == "schwarzschild":
        rows.append({**SCHWARZSCHILD, "tex": tex, "explanation": a["description"],
                     "file": "crates/math_physics/assets/actions/schwarzschild.tex"})
        continue
    kepler = a["id"] == "kepler"
    rows.append({
        "id": a["id"], "domain": "mech", "status": "compiled",
        "title": {"kepler": "Действие Кеплера → уравнения Лагранжа", "central": "Центральное действие −k r", "oscillator": "Изотропный осциллятор"}[a["id"]],
        "measured": "RK4 по сгенерированным уравнениям: e = 0,2056 (Меркурий) 2,9·10⁻⁴ → 1,6·10⁻⁶ → 6,8·10⁻⁹ при n = 24 → 96 → 384, порядок ≈ 3,9" if kepler else None,
        "tex": tex, "kind": "action",
        "file": "crates/math_physics/assets/actions/" + a["tex"].split("/")[-1],
        "rust": ["variational::evaluate", "variational::discovery", "variational::hidden"] if kepler else [f"{a['id'].upper()}, {a['id'].upper()}_THEORY"],
        "call": "noether::revolution" if kepler else "variational::discovery::Theory",
        "tests": ["crates/math_physics/tests/variation.rs · kepler_accelerations_and_charges",
                  "crates/math_physics/tests/variation.rs · convergence_and_reference_ellipse",
                  "crates/math_physics/tests/variation.rs · lrl_direction_and_drift_over_a_revolution"] if kepler else
                 ["crates/math_physics/tests/variation.rs · hidden_symmetry_in_three_dimensions", "crates/math_physics/tests/lie.rs · classification_and_pointwise_independence"],
        "source": "Механика: принцип наименьшего действия, теорема Нётер (вектор Лапласа–Рунге–Ленца)",
        "derived": True, "explanation": a["description"],
    })

def hand(id, dom, title, tex, file, tests, note, measured=None):
    return {"id": id, "domain": dom, "status": "hand", "title": title, "tex": tex, "kind": "hand",
            "file": file, "rust": [], "call": "", "tests": tests, "source": note, "measured": measured,
            "derived": False, "explanation": ""}

def src(id, dom, title, tex, file, note):
    return {"id": id, "domain": dom, "status": "source", "title": title, "tex": tex, "kind": "source",
            "file": file, "rust": [], "call": "", "tests": [], "source": note, "measured": None,
            "derived": False, "explanation": ""}

MP = "crates/math_physics/src/"
rows += [
 hand("laplace", "em", "Электростатика: уравнение Лапласа", r"\nabla\cdot(\varepsilon\nabla\varphi)=0", MP+"electrostatics.rs",
      [MP+"electrostatics.rs · 6 тестов"], "Последовательная верхняя релаксация, 2D-сечение конденсатора",
      "Пластины 12 В: ожидаемые 120 В/м; цилиндр двумя методами 197,016966525 и 197,016966902 В/м"),
 hand("poisson", "em", "Пуассон 3D, конечные объёмы", r"\nabla\cdot(\varepsilon\nabla\varphi)=-\rho", MP+"electrostatics/poisson.rs",
      [MP+"electrostatics/poisson.rs · 4 теста"], "Дирихле на пластинах, остальные грани изолированы"),
 hand("joule", "em", "Джоулев нагрев проводника", r"\rho c\,\frac{\partial T}{\partial t}=\nabla\cdot(k\nabla T)+\sigma\lvert\nabla\varphi\rvert^2", MP+"electrostatics/poisson/thermal.rs",
      [MP+"electrostatics/poisson/thermal.rs · 5 тестов"], "Синтетические коэффициенты, иллюстративный проводник"),
 hand("mhd", "em", "МГД при малом Rm: ток и Био–Савар", r"\nabla\cdot\big(\sigma(-\nabla\varphi+\mathbf v\times\mathbf B)\big)=0", MP+"electrostatics/mhd.rs",
      [MP+"electrostatics/mhd.rs · 6 тестов", MP+"electrostatics/mhd/coupled.rs · 2 теста"], "Квазистатика, общий решатель Пуассона для тока и давления"),
 hand("arc", "em", "Дуга и плазма короткого столба", r"L\,\frac{dI}{dt}=U-R(I,T_e)\,I", MP+"electrostatics/transient.rs",
      [MP+"electrostatics/transient.rs · 3 теста", MP+"electrostatics/plasma.rs · 3 теста"], "Регрессионные оценки по реле (DOI 10.3390/en13236377), не сырые осциллограммы"),
 hand("at2", "elastic", "Разрушение phase-field (AT2)", r"\Psi=\int\big[(1-d)^2W(\varepsilon)+G_c\big(\tfrac{d^2}{2\ell}+\tfrac{\ell}{2}\lvert\nabla d\rvert^2\big)\big]dV", MP+"electrostatics/bulk.rs",
      [MP+"electrostatics/bulk.rs · 4 теста", MP+"electrostatics/fracture.rs · 3 теста"], "Градиентное повреждение без заданной плоскости трещины"),
 hand("j2", "elastic", "Пластичность J2 на тетраэдрах", r"f=\sqrt{\tfrac32\,s_{ij}s_{ij}}-\sigma_y(\bar\varepsilon^p)\le 0", MP+"electrostatics/tensor.rs",
      [MP+"electrostatics/tensor.rs · 4 теста"], "Малые деформации, когезионная середина, единицы МПа"),
 hand("fsi", "hydro", "Жидкость и тело: связанный расчёт (FSI)", r"\rho\Big(\frac{\partial\mathbf v}{\partial t}+(\mathbf v\cdot\nabla)\mathbf v\Big)=-\nabla p+\eta\Delta\mathbf v+\mathbf f_{\Gamma}", MP+"coupled/finite.rs",
      [MP+"coupled/finite.rs · 7 тестов", MP+"coupled/finite/layers.rs · 6 тестов", MP+"coupled.rs · 7 тестов"],
      "Материальная тетраэдральная сетка + эйлерова сетка жидкости; Ричардсон на сетках 2:3:4",
      "Канал Куэтта–Пуазейля с упругой стенкой — независимый эталон (coupled/finite/channel.rs)"),
 hand("barotropic", "atmo", "Баротропный вихрь на вращающейся сфере", r"\frac{\partial\zeta}{\partial t}+J(\psi,\zeta+f)=0,\qquad \zeta=\Delta\psi", MP+"atmosphere/barotropic.rs",
      [MP+"atmosphere/barotropic.rs · 5 тестов"], "Спектральный Галёркин, гауссова квадратура, RK4"),
 hand("primitive", "atmo", "Примитивные уравнения, гибридные уровни", r"\frac{\partial\mathbf v}{\partial t}=-(\mathbf v\cdot\nabla)\mathbf v-f\,\mathbf k\times\mathbf v-\nabla\Phi,\quad \frac{\partial\Phi}{\partial\ln p}=-R_dT", MP+"atmosphere/baroclinic.rs",
      [MP+"atmosphere/baroclinic.rs · 3 теста", MP+"atmosphere/baroclinic/moist/sigma/hybrid.rs · 8 тестов"], "Сухая и влажная гидростатика; старт от GFS, прогноз на 24 ч"),
 hand("tke", "atmo", "Турбулентная кинетическая энергия", r"\frac{\partial e}{\partial t}=-\mathbf v\cdot\nabla e+P_s+P_b-\frac{e^{3/2}}{\ell}", MP+"atmosphere/baroclinic/moist/sigma/hybrid/tke.rs",
      [MP+"atmosphere/baroclinic/moist/sigma/hybrid/tke.rs · 2 теста"], "Локальное одно-уравнительное замыкание"),
 hand("tracer", "atmo", "Пассивный перенос примесей (CAMS)", r"\frac{\partial c}{\partial t}+\mathbf v\cdot\nabla c=0", MP+"atmosphere/chemistry.rs",
      [MP+"atmosphere/chemistry.rs · 1 тест"], "Замороженный ветер, датированные поля CAMS"),
 hand("kinetics", "nuclear", "Точечная кинетика нейтронов (РД-0410, 0-D)", r"\frac{dn}{dt}=\frac{\rho-\beta}{\Lambda}n+\lambda C,\qquad \frac{dC}{dt}=\frac{\beta}{\Lambda}n-\lambda C",
      "crates/harness3d/src/rd0410_physics.rs", ["crates/harness3d/src/rd0410_physics.rs · 4 теста"],
      "Одна группа запаздывающих; β = 0,0065, λ = 0,08 с⁻¹ — допущения, не паспорт", "Расчётная точка воспроизводит открытые 196 МВт, 3000 K, 35,28 кН, 910 с"),
 hand("wigner", "quantum", "Символы 3j/6j, Клебш–Гордан, Рака", r"\langle j_1m_1j_2m_2|JM\rangle=(-1)^{j_1-j_2+M}\sqrt{2J+1}\begin{pmatrix}j_1&j_2&J\\m_1&m_2&-M\end{pmatrix}",
      MP+"variation/wigner.rs", ["crates/math_physics/tests/wigner.rs · 4 теста", "crates/math_physics/tests/analytic.rs · 5 тестов", "crates/math_physics/tests/recoupling.rs · 5 тестов"],
      "Сети SU(2), диаграммы Юциса, точная арифметика; формулы вводятся в LaTeX через Symbol::from_latex"),
 hand("lie", "mech", "Скрытая симметрия so(4) и алгебры Ли", r"\mathbf A=\mathbf p\times\mathbf L-k\,\frac{\mathbf r}{r}", MP+"variation/cartan.rs",
      ["crates/math_physics/tests/lie.rs · 3 теста", "crates/math_physics/tests/cartan.rs · 3 теста"], "Классификация по структурным константам, не по размерности"),
]

L = "LaTeX/"
rows += [
 src("gauss", "optics", "Гауссов пучок", r"w(z)=w_0\sqrt{1+(z/z_R)^2},\qquad z_R=\frac{\pi w_0^2}{\lambda}", L+"laser-and-photonics-notes/Chapter_03_Snopi.tex", "Фотоника, Любляна (CC BY-NC-SA 4.0)"),
 src("helmholtz", "optics", "Уравнение Гельмгольца", r"\Delta E+k^2n^2(\mathbf r)E=0", L+"optics-and-laser-physics-notes/", "Padova 2020/21; Experimental Physics 3"),
 src("maxwell", "em", "Полные уравнения Максвелла", r"\nabla\times\mathbf E=-\frac{\partial\mathbf B}{\partial t},\qquad \nabla\times\mathbf H=\mathbf J+\frac{\partial\mathbf D}{\partial t}", L+"ellingson-electromagnetics-vol2/",
     "Ellingson vol. 2; Maxwell 1865 (PDF/Classics); LL VIII (PDF). Магнетрон — только постановка в Wiki"),
 src("decay", "nuclear", "Цепочка распадов (Бейтман)", r"\frac{dN_i}{dt}=\lambda_{i-1}N_{i-1}-\lambda_iN_i", L+"nuclear-physics-notes-zh/Radioactivity.tex", "卢希庭 «原子核物理», конспект (лицензия не указана)"),
 src("semf", "nuclear", "Полуэмпирическая формула энергии связи", r"B=a_VA-a_SA^{2/3}-a_C\frac{Z^2}{A^{1/3}}-a_A\frac{(A-2Z)^2}{A}\pm\delta", L+"nuclear-physics-notes-zh/Combine.tex", "Combine.tex, строка 45: B = B_V + B_S + B_C + B_sym + B_P; Rutherford 1911 (PDF/Classics)"),
 src("schrodinger", "quantum", "Уравнение Шрёдингера", r"i\hbar\frac{\partial\psi}{\partial t}=-\frac{\hbar^2}{2m}\Delta\psi+V\psi", L+"landau-quantum-mechanics-reedited/Landau-3-reedited/src/",
     "LL III, незавершённая LaTeX-перевёрстка (гл. 5 и 7 — заглушки); Schrödinger 1926 (PDF/Classics)"),
 src("maxwell_eq", "heat", "Уравнение теплопроводности с источником", r"c\rho\,\frac{\partial T}{\partial t}=\nabla\cdot(k\nabla T)+F", "PDF/Тихонов, Самарский", "Тихонов–Самарский, гл. III — общий случай с источником; в каталоге взят F = 0"),
]

# Line elements compiled by math_tex::metric (catalog "metrics").
GR_SOURCE = "Seago, Edinburgh GR (LaTeX/university-physics-notes/year-4/General-Relativity/gr.tex, GPL-3.0); Ricci–Levi-Civita 1901 и Риман 1854/1867 (PDF/Classics)"
CONNECTION_TESTS = "crates/math_physics/tests/connection.rs"
metric_files = ", ".join(m["tex"].split("/")[-1] for m in cat.get("metrics", []))
rows += [
 {"id": "christoffel", "domain": "gr", "status": "compiled", "kind": "metric",
  "title": "Символы Кристоффеля из ds²",
  "tex": r"\Gamma^a_{bc}=\tfrac12 g^{ad}\big(\partial_bg_{dc}+\partial_cg_{db}-\partial_dg_{bc}\big)",
  "explanation": "Метрика задаётся строкой ds² в assets/metrics/*.tex. Компилятор символьно находит g_ab = ½ ∂²ds²/∂dxᵃ∂dxᵇ и производные ∂g, а connection.rs обращает g и сворачивает индексы.",
  "file": "crates/math_physics/assets/metrics/ (" + metric_files + ")",
  "rust": ["metric_schwarzschild::christoffel", "metric_sphere::christoffel", "connection::christoffel", "connection::acceleration"],
  "call": "connection::{sphere, schwarzschild, rotating}",
  "tests": [CONNECTION_TESTS + " · schwarzschild_symbols_match_closed_forms",
            CONNECTION_TESTS + " · rotating_frame_is_flat_with_centrifugal_and_coriolis_terms",
            CONNECTION_TESTS + " · connection_reproduces_the_compiled_action"],
  "measured": "Шварцшильд: 9 ненулевых Γ совпадают с формулами до 10⁻¹³, остальные ровно 0; −Γuu совпадает с ускорениями из действия −∫dτ до 10⁻¹²",
  "source": GR_SOURCE, "derived": True},
 {"id": "riemann", "domain": "gr", "status": "compiled", "kind": "metric",
  "title": "Тензор кривизны Римана, Риччи и инвариант Кречмана",
  "tex": r"R^a{}_{bcd}=\partial_c\Gamma^a_{db}-\partial_d\Gamma^a_{cb}+\Gamma^a_{ce}\Gamma^e_{db}-\Gamma^a_{de}\Gamma^e_{cb}",
  "explanation": "∂Γ считается точно через ∂g, ∂∂g и ∂g⁻¹ = −g⁻¹(∂g)g⁻¹. Из R^a_bcd следуют R_ab, R и R_abcd R^abcd.",
  "file": "crates/math_physics/src/connection.rs",
  "rust": ["metric_schwarzschild::riemann", "connection::riemann", "connection::ricci", "connection::kretschmann"],
  "call": "connection::{schwarzschild, kerr, reissner_nordstrom}",
  "tests": [CONNECTION_TESTS + " · sphere_has_textbook_symbols_and_constant_curvature",
            CONNECTION_TESTS + " · schwarzschild_is_vacuum_with_kretschmann_48k2_over_r6",
            "crates/math_physics/tests/blackhole.rs · kerr_is_vacuum_and_reduces_to_schwarzschild",
            "crates/math_physics/tests/blackhole.rs · reissner_nordstrom_has_traceless_ricci"],
  "measured": "Сфера: R = 2/a² до 10⁻¹²; Шварцшильд: R_ab = 0 и K = 48k²/r⁶ до 10⁻¹¹ при r = 2,5k…100k, тождество Бьянки; вращающаяся система: кривизна < 10⁻¹³",
  "source": GR_SOURCE, "derived": True},
]

# Systems of ODEs compiled by math_tex::ode (catalog "odes").
for o in cat.get("odes", []):
    assert o["id"] == "laser", o["id"]
    rows.append({
        "id": "rate", "domain": "optics", "status": "compiled", "kind": "ode",
        "title": "Скоростные уравнения лазера",
        "tex": (eq_dir / o["tex"]).read_text().strip(),
        "explanation": o["description"],
        "file": "crates/math_physics/assets/odes/laser.tex",
        "rust": ["ode_laser::rates", "ode::rk4", "laser::Laser"],
        "call": "laser::Laser::{steady, relaxation, simulate}",
        "tests": ["crates/math_physics/tests/laser.rs · below_threshold_inversion_converges_at_fourth_order",
                  "crates/math_physics/tests/laser.rs · relaxation_oscillations_match_the_linearisation",
                  "crates/math_physics/tests/laser.rs · turn_on_spikes_and_settles_with_balanced_quanta"],
        "measured": "Nd:YAG при 2R_th: период релаксации 9,529 мкс совпал с линеаризацией до 7,8·10⁻⁶, затухание до 2·10⁻⁵; ниже порога RK4 порядка 4,03",
        "source": o["source"], "derived": True,
    })

out = root / "docs/math-data/equations.json"
out.parent.mkdir(exist_ok=True)
out.write_text(json.dumps({"generated": "2026-12-19", "books": books, "rows": rows}, ensure_ascii=False, indent=1))
from collections import Counter
print(len(rows), Counter(r["status"] for r in rows), sum(1 for r in rows if r["measured"]))
