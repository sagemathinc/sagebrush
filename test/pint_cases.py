# pint 0.26.2 as people use it, run by test/pypi-pint.test.ts in Sagebrush; test/pint_cases.out is CPython 3.14.10's, with
# pint 0.26.2, NumPy 2.5.1 and SciPy 1.18.1 (its default formatting is English without babel).
import copy
import datetime
import math
import os
import pickle
import re
from fractions import Fraction as F

import numpy as np
import pint
import scipy.constants as sc

HERE = os.path.dirname(os.path.abspath(__file__))
ureg = pint.UnitRegistry()
Q = ureg.Quantity


def show(what, f):
    try:
        r = f()
        print(what, "->", r if isinstance(r, str) else repr(r))
    except Exception as e:
        print(what, "!", type(e).__name__ + ":", str(e).split("\n")[0])


# ---- the common list: exactly in fractions, and in floats
exact = pint.UnitRegistry(non_int_type=F)
PI = F("3.1415926535897932384626433832795028841971693993751")
rows, differs = [], []
into = rows
for line in open(os.path.join(HERE, "pint_units.txt"), encoding="utf-8"):
    line = line.strip()
    if line == "[differs]":
        into = differs
    elif line and not line.startswith("#"):
        into.append(line.split(" | "))


def factor(text):
    m = re.fullmatch(r"(\d+(?:/\d+)?)?\*?(pi(?:\^-1)?)?", text)
    f = F(m[1] or 1)
    return f if m[2] is None else f * PI if m[2] == "pi" else f / PI


same = near = 0
for a, b, text, *names in rows:
    f, g = factor(text), exact.Quantity(F(1), a).to(b).magnitude
    if g == f or "pi" in text and abs(g / f - 1) < F(1, 10**30):
        same += 1
    else:
        print("not the common list's:", a, b, text, g)
    x = Q(1.0, a).to(b).magnitude
    if abs(F(x) / f - 1) < F(4, 10**15):
        near += 1
    else:
        print("a float off:", a, b, float(f), x)
print("common list:", len(rows), "pairs,", same, "exact,", near, "to 4e-15 in floats")
for a, b, f, why in differs:
    print("%s -> %s: %.12g here, %.12g in the common list: %s" % (a, b, Q(1.0, a).to(b).magnitude, float(factor(f)), why))

# ---- against scipy.constants (CODATA 2022 and its table of units)
SC = {"inch": "inch", "foot": "foot", "yard": "yard", "mile": "mile", "mil": "thou", "point": "point", "survey_foot": "survey_foot",
      "survey_mile": "survey_mile", "nautical_mile": "nautical_mile", "fermi": "fermi", "angstrom": "angstrom", "micron": "micron",
      "au": "astronomical_unit", "light_year": "light_year", "parsec": "parsec", "gram": "gram", "metric_ton": "metric_ton",
      "grain": "grain", "lb": "pound", "slug": "slug", "oz": "ounce", "stone": "stone", "long_ton": "long_ton", "short_ton": "short_ton",
      "troy_ounce": "troy_ounce", "troy_pound": "troy_pound", "carat": "carat", "atomic_mass": "dalton", "m_e": "electron_mass",
      "m_p": "proton_mass", "m_n": "neutron_mass", "degree": "degree", "arcminute": "arcminute", "arcsecond": "arcsecond",
      "minute": "minute", "hour": "hour", "day": "day", "week": "week", "year": "common_year", "Julian_year": "year", "atm": "atmosphere",
      "bar": "bar", "torr": "torr", "psi": "psi", "hectare": "hectare", "acre": "acre", "liter": "liter", "gallon": "gallon",
      "gallon_imp": "imperial_gallon", "fluid_ounce": "fluid_ounce", "fluid_ounce_imp": "imperial_fluid_ounce", "barrel": "oil_barrel",
      "kmh": "kilometer_per_hour", "mph": "mile_per_hour", "knot": "knot", "eV": "electron_volt", "calorie_th": "calorie",
      "calorie_IT": "international_calorie", "erg": "erg", "Btu_th": "thermochemical_british_thermal_unit",
      "Btu_IT": "international_british_thermal_unit", "ton_TNT": "ton_TNT", "horsepower": "horsepower", "dyne": "dyne",
      "pound_force": "pound_force", "kilogram_force": "kilogram_force", "c": "speed_of_light", "h": "planck_constant",
      "hbar": "dirac_constant", "G": "newtonian_constant_of_gravitation", "g": "standard_gravity", "e": "elementary_charge",
      "R": "molar_gas_constant", "N_A": "avogadro_constant", "k": "boltzmann_constant", "sigma": "stefan_boltzmann_constant",
      "epsilon_0": "vacuum_permittivity", "mu_0": "vacuum_permeability", "alpha": "fine_structure_constant", "Rydberg": "rydberg_constant"}
agree = 0
for name, unit in SC.items():
    want = getattr(sc, name)
    if unit not in ureg:
        print("scipy.constants", name, "has no unit here")
        continue
    got = Q(1.0, unit).to_base_units().magnitude
    if abs(got / want - 1) < 1e-9:
        agree += 1
    else:
        print("scipy.constants %s %.10g, pint %.10g" % (name, want, got))
print("scipy.constants:", agree, "of", len(SC), "agree to 1e-9")

# ---- arithmetic, conversion, kinds of numbers
v = 3 * ureg.meter / ureg.second
show("speed", lambda: v.to("km/hour"))
show("str", lambda: str(v.to("km/hour")))
show("int kept", lambda: (3 * ureg.meter).magnitude)
show("int/int", lambda: Q(6, "m") / Q(2, "s"))
show("fraction", lambda: exact.Quantity(F(1, 3), "foot").to("inch"))
show("fraction in floats' registry", lambda: Q(F(1, 3), "yard").to("yard"))
show("a third of a foot in metres", lambda: exact.Quantity(F(1, 3), "foot").to("m").magnitude)
show("base", lambda: Q(1, "kWh").to_base_units())
show("compact", lambda: Q(12345678.0, "N").to_compact())
show("reduced", lambda: Q(2.0, "km") * Q(3.0, "m") / Q(1.0, "cm").to_reduced_units())
show("reduced units", lambda: (Q(2.0, "km") * Q(3.0, "m")).to_reduced_units())
show("power", lambda: Q(2.0, "m") ** 3)
show("root", lambda: Q(16.0, "m**2") ** 0.5)
show("dimension", lambda: str(Q(1, "N").dimensionality))
show("check", lambda: (Q(1, "N").check("[force]"), Q(1, "N").check("[mass]")))
show("parse", lambda: ureg("2.5 mile + 300 yard").to("km"))
show("parse text", lambda: ureg.parse_expression("9.81 m/s^2"))
show("compare", lambda: (Q(1, "km") > Q(999, "m"), Q(1, "km") == Q(1000, "m"), Q(1, "km") == Q(1, "s"), Q(1, "inch") == Q(2.54, "cm")))
show("hash", lambda: hash(Q(1, "km")) == hash(Q(1000, "m")))
show("sorted", lambda: sorted([Q(1, "mile"), Q(1, "km"), Q(1500, "yard")]))
show("float()", lambda: float(Q(50.0, "cm") / Q(1.0, "m")))
show("float() of a length", lambda: float(Q(50.0, "cm")))
show("math.sin", lambda: math.sin(Q(30, "degree").to("rad").m))
show("round", lambda: round(Q(2.34567, "m"), 2))
show("sum", lambda: sum([Q(1, "m"), Q(50, "cm")], Q(0, "m")))

# ---- errors that name both units
show("m + s", lambda: Q(1, "m") + Q(1, "s"))
show("m to s", lambda: Q(1, "m").to("s"))
show("m < s", lambda: Q(1, "m") < Q(1, "s"))
show("m + 1", lambda: Q(1, "m") + 1)
show("unknown", lambda: ureg.parse_units("furlongg"))
show("unknown attribute", lambda: ureg.smoot)
show("2 ** m", lambda: 2 ** Q(1, "m"))

# ---- temperatures
show("0 degC", lambda: Q(0, ureg.degC).to("K"))
show("100 degC", lambda: Q(100.0, "degC").to("degF").magnitude.__round__(9))
show("-40", lambda: round(Q(-40.0, "degC").to("degF").m, 9))
show("degC * 2", lambda: Q(20, "degC") * 2)
show("degC + degC", lambda: Q(20, "degC") + Q(5, "degC"))
show("degC + delta", lambda: Q(20, "degC") + Q(5, "delta_degC"))
show("degC - degC", lambda: Q(20.0, "degC") - Q(5.0, "degC"))
show("delta to delta_degF", lambda: Q(5.0, "delta_degC").to("delta_degF"))
show("degC/m", lambda: ureg.parse_expression("5 degC/m"))
show("degC/m in K", lambda: ureg.parse_expression("5.0 degC/m").to("K/km"))
show("offset unit product", lambda: Q(5, "degC") / Q(1, "m"))
show("autoconvert", lambda: pint.UnitRegistry(autoconvert_offset_to_baseunit=True, cache_folder=None).Quantity(20.0, "degC") * 2)

# ---- formatting
a = Q(9.80665, "m/s**2")
for spec in ("", "P", "~P", "~", "~D", "C", "~C", "L", "~L", "H", "~H", ".2f", ".3f~P", ".2e~P", "~#P"):
    show("format %r" % spec, lambda: format(a, spec))
show("format L big", lambda: format(Q(1.5e-7, "J/mol/K"), "L"))
show("Lx", lambda: format(a, "Lx"))
show("unit", lambda: f"{ureg.newton * ureg.meter:~P}")
show("default format", lambda: (setattr(ureg.formatter, "default_format", "~P"), str(a), setattr(ureg.formatter, "default_format", ""))[1])
show("repr", lambda: a)

# ---- contexts
show("wavelength", lambda: Q(500.0, "nm").to("THz", "spectroscopy"))
show("photon energy", lambda: Q(500.0, "nm").to("eV", "sp"))
show("without", lambda: Q(500.0, "nm").to("THz"))
with ureg.context("boltzmann"):
    show("kT", lambda: Q(300.0, "K").to("meV"))
ureg.add_context(pint.Context("rest"))
c = pint.Context("water")
c.add_transformation("[volume]", "[mass]", lambda ureg, x: x * ureg.Quantity(1, "kg/liter"))
c.add_transformation("[mass]", "[volume]", lambda ureg, x: x / ureg.Quantity(1, "kg/liter"))
ureg.add_context(c)
show("a cup of water", lambda: round(Q(1.0, "cup").to("g", "water"), 6))

# ---- definitions of one's own
ureg.define("smoot = 67 * inch = smt")
ureg.define("dog_year = 52 * day = dy")
ureg.define("@alias meter = metro")
ureg.define("[hype] = [length] / [time]")
show("smoot", lambda: Q(364.4, "smoot").to("m"))
show("metro", lambda: Q(2, "metro") == Q(2, "m"))
show("kilosmoot", lambda: f"{Q(1.0, 'kilosmoot'):~P}")
ureg.define("widget = [widget]")
show("widget", lambda: (Q(12, "widget") / Q(4, "hour")).to("widget/day"))
show("a system", lambda: [str(Q(1.0, "mile").to_base_units().units) for ureg.default_system in ("mks", "cgs", "imperial", "mks")])


# ---- wraps and check
@ureg.wraps("s", ("m", "m/s**2"))
def pendulum(length, g):
    return 2 * math.pi * math.sqrt(length / g)


@ureg.check("[length]", None)
def scaled(x, k):
    return x * k


@ureg.wraps("=A**2", ("=A",))
def square(x):
    return x * x


show("wraps", lambda: pendulum(Q(100.0, "cm"), Q(9.81, "m/s**2")))
show("wraps, wrong", lambda: pendulum(Q(1.0, "kg"), Q(9.81, "m/s**2")))
show("wraps, bare", lambda: pendulum(1.0, 9.81))
show("wraps =A", lambda: square(Q(3, "cm")))
show("check", lambda: scaled(Q(1, "km"), 3))
show("check, wrong", lambda: scaled(Q(1, "s"), 3))

# ---- NumPy
x = Q(np.array([1.0, 2.0, 4.0]), "m")
t = np.array([0.5, 1.0, 2.0]) * ureg.second
show("array/array", lambda: x / t)
show("array.to", lambda: x.to("ft").round(3))
show("index", lambda: (x[1], x[:2], len(x)))
show("sum, mean, max", lambda: (np.sum(x), x.mean(), np.max(x), x.max()))
show("std, var", lambda: (np.std(x), np.var(x)))
show("sqrt", lambda: np.sqrt(x * x))
show("sin(deg)", lambda: np.sin(Q(np.array([0.0, 30.0, 90.0]), "degree")).round(12))
show("exp(m)", lambda: np.exp(x))
show("concatenate", lambda: np.concatenate([x, Q(np.array([50.0]), "cm")]))
show("concatenate, wrong", lambda: np.concatenate([x, t]))
show("dot", lambda: np.dot(x, Q(np.array([1.0, 0.0, 1.0]), "N")).to("J"))
show("interp", lambda: np.interp(Q(150.0, "cm"), x, t))
show("trapezoid", lambda: np.trapezoid(x, t))
show("linspace", lambda: np.linspace(Q(0.0, "m"), Q(1.0, "km"), 3))
show("where", lambda: np.where(x > Q(150, "cm"), x, 0 * ureg.m))
show("clip", lambda: np.clip(x, Q(150.0, "cm"), None))
show("clip, min=", lambda: np.clip(x, min=Q(150.0, "cm")))
show("diff, cumsum", lambda: (np.diff(x), np.cumsum(x)))
show("reshape keeps the unit", lambda: x.reshape(3, 1))
show("isclose", lambda: np.isclose(x, Q(np.array([100.0, 201.0, 400.0]), "cm")))
show("x + 1", lambda: x + 1)
show("ones_like, full", lambda: (np.ones_like(x), np.full_like(x, Q(2.0, "km"))))
show("setitem", lambda: (x.__setitem__(0, Q(7, "cm")), x)[1])
show("setitem, wrong", lambda: x.__setitem__(0, Q(7, "s")))
show("solve", lambda: np.linalg.solve(Q(np.array([[2.0, 0.0], [0.0, 4.0]]), "ohm"), Q(np.array([1.0, 2.0]), "V")).to("mA"))
show("int array", lambda: Q(np.arange(3), "m") * 2)
show("force_ndarray", lambda: pint.UnitRegistry(force_ndarray=True).parse_expression("s ** -2"))
show("dtype of a power", lambda: (Q(np.arange(1, 4), "m") ** 2).magnitude.dtype)
# (a length's bare number is never taken for it, and a dimensionless one is its own float(): 50 percent is 0.5)
show("array of lengths", lambda: np.array([Q(1, "m"), Q(2, "m")]))
show("sum of a list of lengths", lambda: np.sum([Q(1, "m"), Q(2, "cm")]))
show("a length into an array", lambda: np.zeros(2).__setitem__(0, Q(1, "m")))
show("array of percents", lambda: np.array([Q(50, "percent").to("percent") * 1.0 for _ in range(2)], dtype=float))
show("Quantity.from_list", lambda: Q.from_list([Q(1.0, "m"), Q(2.0, "cm")]))
show("arange of lengths", lambda: np.arange(Q(0, "m"), Q(3, "m"), Q(1, "m")))
show("NumPy numbers first", lambda: (np.float64(3) // Q(2, "m"), np.float64(3) % Q(2, "m"), np.float64(3) + Q(2.0, "percent"), np.int64(3) / Q(2, "m")))
show("NumPy number + m", lambda: np.float64(3) + Q(2, "m"))

# ---- copies, pickles, dates
for q in (Q(1.5, "km"), Q(np.array([1.0, 2.0]), "m/s"), ureg.newton, Q(20.0, "degC")):
    show("pickle %s" % type(q).__name__, lambda: pickle.loads(pickle.dumps(q)))
show("deepcopy", lambda: copy.deepcopy(Q([1, 2], "m")))
show("timedelta", lambda: Q(datetime.timedelta(minutes=90)).to("hour"))
show("to_timedelta", lambda: Q(1.5, "hour").to_timedelta())
show("registries", lambda: Q(1, "m") + exact.Quantity(1, "m"))
show("tuple", lambda: Q.from_tuple(Q(2, "m/s").to_tuple()))
show("list", lambda: Q.from_list([Q(1.0, "m"), Q(1.0, "ft")], "cm"))
show("Buckingham pi", lambda: ureg.pi_theorem({"V": "m/s", "T": "s", "L": "m"}))
show("compatible", lambda: ureg.meter in ureg.get_compatible_units("[length]"))
show("measurement", lambda: Q(1.0, "m").plus_minus(0.1))

# ---- three programs
print("-- a pipe: the flow and the pressure drop (Darcy-Weisbach, Swamee-Jain)")
u = pint.UnitRegistry()
Q = u.Quantity
D, L, flow = Q(4.026, "inch"), Q(1200, "ft"), Q(250, "gallon/minute")
rho, mu, rough = Q(998.2, "kg/m**3"), Q(1.002, "mPa*s"), Q(0.0018, "inch")
speed = (flow / (math.pi * D**2 / 4)).to("m/s")
Re = (rho * speed * D / mu).to("dimensionless")
f = 0.25 / math.log10((rough / (3.7 * D)).to("").m + 5.74 / Re.m**0.9) ** 2
drop = (f * L / D * rho * speed**2 / 2).to("psi")
print(f"speed {speed:.4f~P}, Re {Re.m:.0f}, f {f:.5f}")
print(f"drop {drop:.3f~P} = {drop.to('kPa'):.2f~P}; head {(drop / (rho * u.standard_gravity)).to('ft'):.2f~P}")
print(f"pump {(drop * flow / 0.7).to('horsepower'):.3f~P} = {(drop * flow / 0.7).to('kW'):.4f~P}")
try:
    print(drop + speed)
except pint.DimensionalityError as e:
    print("refused:", e)

print("-- a dose by body weight")
weight, dose, strength = Q(154, "lb"), Q(15, "mg/kg"), Q(125, "mg") / Q(5, "mL")
one = (weight * dose).to("mg")
print(f"{one:.1f~P} in {(one / strength).to('mL'):.2f~P} of syrup ({(one / strength).to('teaspoon'):.2f~P})")
print(f"at most {min(one * 4, Q(4, 'g')).to('g'):.3f~P} a day; an infusion of {(Q(5, 'ug/kg/min') * weight).to('mg/hour'):.3f~P}")
try:
    (Q(15, "mg") * weight).to("mg")
except pint.DimensionalityError as e:
    print("refused:", e)

print("-- an energy bill of kWh and joules")
u.define("euro = [currency] = EUR")
u.define("cent = euro / 100")
meters = {"flat": Q(312.4, "kWh"), "heat pump": Q(1.95, "GJ"), "gas": Q(41, "m**3") * Q(35.17, "MJ/m**3")}
prices = {"flat": Q(31.2, "cent/kWh"), "heat pump": Q(24.8, "cent/kWh"), "gas": Q(28.9, "euro/GJ")}
total = Q(0, "euro")
for name, used in meters.items():
    cost = (used * prices[name]).to("euro")
    total += cost
    print(f"{name:<10} {used.to('kWh').m:8.1f} kWh {cost.m:8.2f} EUR")
print(f"total {sum(meters.values()).to('GJ'):.3f~P}, {total:.2f~P}")
print("mean power over 30 days:", f"{(sum(meters.values()) / Q(30, 'day')).to('W'):.1f~P}")
