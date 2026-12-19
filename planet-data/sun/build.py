#!/usr/bin/env python3
"""Build docs/planet-data/sun/sun.json: numbers and profiles for planet-sun.html.

Everything here is computed from constants (no downloads):
  * M from GM_sun in crates/harness_ide/src/solar/kepler.rs (SOLAR_GM, km^3/s^2) and CODATA G;
  * R, L are IAU 2015 B3 nominal values; Teff follows from Stefan-Boltzmann;
  * Lane-Emden for n = 1, 1.5, 3 by RK4; central rho, P, T of the n = 3 polytrope;
  * Gough (1981) luminosity growth L(t) = L_now / (1 + 0.4 (1 - t/t_now));
  * isothermal Parker wind (transonic solution), Parker spiral and Alfven speed.
Usage: python3 docs/planet-data/sun/build.py   (writes sun.json next to itself)
"""
import json, math, pathlib, re

root = pathlib.Path(__file__).resolve().parents[3]
kepler = (root / "crates/harness_ide/src/solar/kepler.rs").read_text()
material = (root / "crates/harness_ide/src/solar/material.rs").read_text()
LIMB_U = float(re.search(r"const LIMB_U: f32 = ([\d.]+);", material).group(1))
GM_KM = float(re.search(r"SOLAR_GM: f64 = ([\d_.]+);", kepler).group(1).replace("_", ""))
G = 6.67430e-11; SIGMA = 5.670374419e-8; K_B = 1.380649e-23; M_P = 1.67262192e-27
MU0 = 1.25663706212e-6; A_RAD = 7.5657e-16; C = 299792458.0; AU = 1.495978707e11
GM = GM_KM * 1e9
M = GM / G
R = 6.957e8            # IAU nominal solar radius
L = 3.828e26           # IAU nominal solar luminosity
TEFF = (L / (4 * math.pi * R**2 * SIGMA)) ** 0.25
G_SURF = GM / R**2
RHO_MEAN = M / (4 / 3 * math.pi * R**3)

def lane_emden(n, h=1e-4):
    # theta'' = -theta^n - 2/x theta', series start near x = 0.
    x = 1e-6; th = 1 - x * x / 6; dth = -x / 3
    out = [(0.0, 1.0, 0.0)]
    f = lambda x, th, dth: (dth, -max(th, 0.0) ** n - 2 / x * dth)
    step = 0
    while th > 0:
        k1 = f(x, th, dth)
        k2 = f(x + h / 2, th + h / 2 * k1[0], dth + h / 2 * k1[1])
        k3 = f(x + h / 2, th + h / 2 * k2[0], dth + h / 2 * k2[1])
        k4 = f(x + h, th + h * k3[0], dth + h * k3[1])
        nth = th + h / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0])
        ndth = dth + h / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1])
        if nth <= 0:  # linear root between x and x+h
            x1 = x + h * th / (th - nth)
            return x1, -x1 * x1 * dth, out + [(x1, 0.0, dth)]
        x, th, dth = x + h, nth, ndth
        step += 1
        if step % 400 == 0:
            out.append((x, th, dth))

poly = {}
for n in (1, 1.5, 3):
    xi1, mass, prof = lane_emden(n)
    poly[str(n)] = {"xi1": round(xi1, 5), "mass": round(mass, 5),
                    "rho_ratio": round(xi1**3 / (3 * mass), 3),
                    "profile": [[round(x / xi1, 4), round(t, 5)] for x, t, _ in prof]}
p3 = poly["3"]
xi1, w = p3["xi1"], p3["mass"]
rho_c = RHO_MEAN * p3["rho_ratio"]
# P_c = G M^2 / (4 pi (n+1) (theta'_1)^2 R^4), theta'_1 = -w / xi1^2
dth1 = w / xi1**2
P_c = G * M**2 / (4 * math.pi * 4 * dth1**2 * R**4)
MU = 0.62
T_c = P_c * MU * M_P / (rho_c * K_B)

# Gough 1981: valid on the main sequence, t in Gyr, t_now = 4.57
T_NOW = 4.57
growth = [[round(t, 2), round(1 / (1 + 0.4 * (1 - t / T_NOW)), 4)] for t in [i * 0.25 for i in range(0, 41)]]

# Parker isothermal wind: w - ln w = 4 ln(x) + 4/x - 3, w = (v/c)^2, x = r/r_c
OMEGA = 2 * math.pi / (25.38 * 86400)   # Carrington sidereal rate
def parker_v(r, T):
    c = math.sqrt(2 * K_B * T / M_P)    # protons + electrons at T
    x = r / (GM / (2 * c * c))
    rhs = 4 * math.log(x) + 4 / x - 3
    lo, hi = (1e-12, 1.0) if x < 1 else (1.0, 1e3)
    for _ in range(200):
        mid = 0.5 * (lo + hi)
        val = mid - math.log(mid)
        # w - ln w decreases on (0,1) and increases on (1, inf)
        if (val > rhs) == (x < 1):
            lo = mid
        else:
            hi = mid
    return c * math.sqrt(0.5 * (lo + hi))
# Coronal temperature fitted so that the spiral angle at 1 au is the observed
# 45°: tan psi = Omega r / v  =>  v(1 au) = Omega * 1 au (~429 km/s, slow wind).
PSI_OBS = 45.0
V_45 = OMEGA * AU / math.tan(math.radians(PSI_OBS))
lo, hi = 0.3e6, 5e6
for _ in range(80):
    mid = 0.5 * (lo + hi)
    lo, hi = (mid, hi) if parker_v(AU, mid) < V_45 else (lo, mid)
T_COR = 0.5 * (lo + hi)
c_s = math.sqrt(2 * K_B * T_COR / M_P)
r_c = GM / (2 * c_s**2)
v_1au = parker_v(AU, T_COR)
N_1AU = 6.0e6                     # protons per m^3 at 1 au (typical slow wind)
B_R_1AU = 3.5e-9                  # radial field at 1 au, T
wind = []
v_A_prof = []
r_A = None
for i in range(0, 121):
    r = R * 10 ** (i * math.log10(AU * 5 / R) / 120)
    if r < 1.02 * R:
        continue
    v = parker_v(r, T_COR)
    n = N_1AU * v_1au * AU**2 / (v * r**2)
    rho = n * M_P
    B_r = B_R_1AU * (AU / r) ** 2
    vA = B_r / math.sqrt(MU0 * rho)
    if r_A is None and v > vA:
        r_A = r
    wind.append([round(r / R, 3), round(v / 1e3, 2), round(vA / 1e3, 2), float(f"{n:.3e}")])
def spiral_angle(r, v):
    return math.degrees(math.atan(OMEGA * r / v))
psi_1au = spiral_angle(AU, v_1au)
B_phi_1au = -B_R_1AU * OMEGA * AU / v_1au

# Alfven speed in a sunspot umbra at the photosphere
B_SPOT = 0.3; RHO_PHOT = 2.0e-4
vA_spot = B_SPOT / math.sqrt(MU0 * RHO_PHOT)
beta_spot = 2 * MU0 * (RHO_PHOT / (1.25 * M_P)) * K_B * 4000 / B_SPOT**2

# Differential rotation, Snodgrass & Ulrich 1990, sidereal deg/day
A, B, Cc = 14.713, -2.396, -1.787
rot = lambda lat: A + B * math.sin(math.radians(lat))**2 + Cc * math.sin(math.radians(lat))**4

data = {
    "constants": {"GM": GM, "G": G, "sigma": SIGMA, "k_B": K_B, "m_p": M_P, "mu0": MU0, "au": AU, "c": C, "a_rad": A_RAD,
                  "GM_source": "crates/harness_ide/src/solar/kepler.rs SOLAR_GM"},
    "sun": {"M": M, "R": R, "L": L, "Teff": round(TEFF, 1), "g": round(G_SURF, 2), "rho_mean": round(RHO_MEAN, 2),
            "age_Gyr": T_NOW, "tilt_deg": 7.25},
    "polytrope": poly,
    "center_n3": {"rho_c": round(rho_c, 1), "P_c": float(f"{P_c:.4e}"), "T_c": round(T_c), "mu": MU},
    "ssm_reference": {"rho_c": 1.505e5, "P_c": 2.34e16, "T_c": 1.57e7, "source": "Bahcall, Serenelli, Basu 2005 (BS05), справочно"},
    "growth": {"t_now": T_NOW, "points": growth, "source": "Gough 1981, Solar Phys. 74, 21"},
    "wind": {"T": round(T_COR), "psi_obs_deg": PSI_OBS, "T_fit_note": "T подобрана: v(1 а. е.) = Ω·1 а. е., угол 45°", "c_s": round(c_s), "r_c_Rsun": round(r_c / R, 3), "v_1au": round(v_1au), "n_1au": N_1AU,
             "B_r_1au": B_R_1AU, "Omega": OMEGA, "psi_1au_deg": round(psi_1au, 2), "B_phi_1au": B_phi_1au,
             "r_A_Rsun": round(r_A / R, 2) if r_A else None,
             "columns": ["r/R_sun", "v km/s", "v_A km/s", "n m^-3"], "profile": wind},
    "spot": {"B": B_SPOT, "rho": RHO_PHOT, "v_A": round(vA_spot), "beta": round(beta_spot, 3)},
    "rotation": {"A": A, "B": B, "C": Cc, "source": "Snodgrass & Ulrich 1990, сидерические °/сут",
                 "P_eq": round(360 / rot(0), 2), "P_60": round(360 / rot(60), 2), "P_pole": round(360 / rot(90), 2)},
    "limb": {"u_visible": 0.6, "u_material_rs": LIMB_U,
             "note": f"material.rs: LIMB_U = {LIMB_U}, I/I0 = 1 - u (1 - μ)"},
}
out = pathlib.Path(__file__).with_name("sun.json")
out.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
print(out, out.stat().st_size, "bytes")
for k in ("sun", "center_n3", "rotation"):
    print(k, data[k])
print({k: v for k, v in data["wind"].items() if k != "profile"})
print({n: (p["xi1"], p["mass"], p["rho_ratio"]) for n, p in poly.items()}, data["spot"])
