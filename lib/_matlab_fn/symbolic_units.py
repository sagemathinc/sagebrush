"""Units of measurement: symunit and the functions that work with its units (lib/_matlab_fn/__init__.py: a file for each
area, loaded at its first call; design/units.md).

A unit is a symbol of the symbolic engine named "[km]" (symbolic_core.py), so it goes through arithmetic, subs and solve
as any symbol does.  Sizes, dimensions and temperatures are lib/_units', the exact table and core that Sage's and R's
units have too; TABLE below gives MATLAB's name of each unit there.  The names, the calls and what they return are those
of MathWorks' pages of these functions; where the pages leave something open, this file refuses."""

from fractions import Fraction

import _matlab as _m
from _matlab import Cell, Char, NOVAL, Str, ValueObj, _err, _istext, _text
from _matlab_fn import FRESH, bi, bs
from _matlab_fn.symbolic_core import ONE, Rel, Sym, ZERO, _digits, _valid_name, each, elements, name_of, names_in, number, one, parts, product, rational, refused, scalar, symbol, text, total, units_in, units_text
from _matlab_fn.symbolic_core import _of_complex, _x
from _units import Factor, Incompatible, UnitError, Units

# MathWorks' "Units and Unit Systems List": the quantities, and under each the units: name | the unit of lib/_units/table.py,
# or an expression in its units | the words for it; +: marked (SI) there, so it takes the SI prefixes
TABLE = """
# Length
Ao | angstrom | angstrom
a_0 | bohr | Bohr radius
au | astronomical_unit | astronomical unit
ch | chain | chain
ft | foot | foot
ft_US | survey_foot | US survey foot
ftm | fathom | fathom
fur | furlong | furlong
hand | hand | hand
in | inch | inch
inm | nautical_mile | international nautical mile
land | league | league
li | link | link
ly | light_year | light-year
m | meter | meter +
mi | mile | mile
mi_US | survey_mile | US survey mile
mil | mil | mil
nmile | nautical_mile_uk | imperial nautical mile
pc | parsec | parsec
pica | pica_computer | pica
pica_US | pica_printer | US pica
pt | point_computer | point
pt_US | point_printer | US point
rod | rod | rod
span | span | span
xu_Cu | x_unit_cu | x unit (copper)
xu_Mo | x_unit_mo | x unit (molybdenum)
yd | yard | yard
# Mass
Mt | 1e6 tonne | metric megaton
ct | carat | carat
cwt | hundredweight_short | US short hundredweight
cwt_UK | hundredweight_long | imperial hundredweight
dalton | dalton | atomic mass constant
dr | dram | dram
g | gram | gram +
gr | grain | grain
kt | 1000 tonne | metric kiloton
lbm | pound | pound mass
m_e | electron_mass | electron mass
m_p | proton_mass | proton mass
m_u | dalton | atomic mass constant
oz | ounce | ounce
quarter | quarter_long | quarter (28 pounds)
slug | slug | slug
stone | stone | stone
t | tonne | metric ton
tn | ton_short | US short ton
ton_UK | ton_long | imperial ton
# Time
d | day | day
fortnight | fortnight | 14 days
h | hour | hour
min | minute | minute
month_30 | month_30 | 30 days
s | second | second +
week | week | 7 days
year_360 | year_360 | 360 days
year_Julian | year_julian | Julian year
year_Gregorian | year_gregorian | Gregorian year
# Absorbed Dose or Dose Equivalent
Gy | gray | gray +
Rad | rad_dose | absorbed radiation dose
# Acceleration
Gal | galileo | gal
g_n | standard_gravity | earth gravitational acceleration
# Activity
Bq | becquerel | becquerel +
Ci | curie | curie
# Amount of Substance
item | item | number of items
mol | mole | mole +
molecule | elementary_entity | number of molecules
# Angular Momentum
Nms | newton m s | newton meter second
h_bar | planck_constant_reduced | reduced Planck constant
h_c | planck_constant | Planck constant
# Area
a | are | are
ac | acre | acre
ac_US | survey_acre | US survey acre
barn | barn | barn
circ_mil | circular_mil | circular mil
circ_inch | circular_inch | circular inch
ha | hectare | hectare
ro | rood | rood
twp | township | township
# Capacitance
F | farad | farad +
abF | abfarad | abfarad
statF | statfarad | statfarad
# Capacitance Per Length
e_0 | 1/(vacuum_permeability speed_of_light^2) | vacuum electric permittivity
# Catalytic Activity
kat | katal | katal +
# Conductance
G_0 | conductance_quantum | conductance quantum
S | siemens | siemens +
abS | abmho | absiemens
statS | statmho | statsiemens
# Data Transfer Rate
Bd | 1/second | baud
bps | bit_per_second | bit per second
# Digital Information
B | byte | byte
bit | bit | bit
# Dimensionless
alpha | elementary_charge^2 vacuum_permeability speed_of_light/(2 planck_constant) | fine-structure constant
g_p | gyromagnetic_proton planck_constant_reduced/nuclear_magneton | proton g-factor
# Dose Equivalent
Sv | sievert | sievert +
rem | rem | roentgen equivalent in man
# Dynamic Viscosity
P | poise | poise
reyn | reyn | reynolds (1 pound-force second per square inch, as quoted at sizes.com)
# Electric Charge
C | coulomb | coulomb +
Fr | statcoulomb | franklin
abC | abcoulomb | abcoulomb
e | elementary_charge | elementary charge
statC | statcoulomb | statcoulomb
# Electric Charge Per Mole of Electrons
F_c | elementary_charge avogadro_constant | Faraday constant
# Electric Current
A | ampere | ampere +
Bi | biot | biot
abA | abampere | abampere
statA | statampere | statampere
# Electric Dipole Moment
debye | debye | debye
# Electric Potential or Electromotive Force
V | volt | volt +
abV | abvolt | abvolt
statV | statvolt | statvolt
# Energy or Work or Heat
Btu_IT | btu_it | British thermal unit (International Table)
Btu_th | btu_th | British thermal unit (thermochemical)
E_h | hartree | Hartree energy
J | joule | joule +
Nm | newton_meter | newton meter
Wh | watt_hour | watt hour
Ws | watt_second | watt second
cal_20 | calorie_20 | calorie (20 degree Celsius)
cal_15 | calorie_15 | calorie (15 degree Celsius, 4.18580 J as in NIST SP 811; Directive 76/770/EEC has 4.1855 J)
cal_IT | calorie_it | calorie (International Table)
cal_th | calorie_th | calorie (thermochemical)
cal_mean | calorie_mean | calorie (mean)
eV | electronvolt | electronvolt
erg | erg | erg
kcal_20 | kilocalorie_20 | kilocalorie (20 degree Celsius)
kcal_15 | kilocalorie_15 | kilocalorie (15 degree Celsius)
kcal_IT | kilocalorie_it | kilocalorie (International Table)
kcal_th | kilocalorie_th | kilocalorie (thermochemical)
kcal_mean | kilocalorie_mean | kilocalorie (mean)
kpm | kilopond_meter | kilopond meter
# Energy Per Temperature
k_B | boltzmann_constant | Boltzmann constant
# Energy Per Temperature Per Amount of Substance
R_c | gas_constant | molar gas constant
# European Currency
Cent | cent_euro | cent
EUR | euro | euro
# Flow Rate
gpm | gallon_per_minute | US gallon per minute
gpm_UK | imperial_gallon_per_minute | imperial gallon per minute
lpm | liter_per_minute | liter per minute
# Force
N | newton | newton +
dyn | dyne | dyne
kgf | kilogram_force | kilogram force
kip | kip | kip
kp | kilogram_force | kilopond
lbf | pound_force | pound force
ozf | ounce_force | ounce force
p | gram_force | pond
pdl | poundal | poundal
sn | sthene | sthene
tonf | ton_force | short ton force
# Former European Currency
ATS | austrian_schilling | Austrian schilling
BEF | belgian_franc | Belgian franc
DM | german_mark | German mark
ESP | spanish_peseta | Spanish peseta
FIM | finnish_markka | Finnish markka
FRF | french_franc | French franc
IEP | irish_pound | Irish pound
ITL | italian_lira | Italian lira
LUF | luxembourg_franc | Luxembourg franc
NLG | dutch_guilder | Dutch guilder
PTE | portuguese_escudo | Portuguese escudo
# Frequency
Hz | hertz | hertz +
dv_Cs | cesium_frequency | hyperfine transition frequency of caesium-133
# Frequency of Rotation
rpm | revolution_per_minute | revolution per minute
rps | revolution_per_second | revolution per second
# Fuel Consumption
l_100km | liter_per_100_kilometers | liter per 100 km
# Fuel Economy
mpg | mile_per_gallon | mile per gallon
# Gravity
G_c | gravitational_constant | gravitational constant
# Illuminance
lx | lux | lux +
nx | nox | nox
ph | phot | phot
# Inductance
H | henry | henry +
abH | abhenry | abhenry
statH | stathenry | stathenry
# Inductance Per Length
mu_0 | vacuum_permeability | vacuum magnetic permeability
# Intensity Per Fourth Power of Absolute Temperature
sigma | stefan_boltzmann_constant | Stefan-Boltzmann constant
# Ionising Dosage
R | roentgen | roentgen
# Kinematic Viscosity
St | stokes | stokes
# Luminance
asb | apostilb | apostilb
sb | stilb | stilb
# Luminous Efficacy
K_cd | luminous_efficacy | luminous efficacy of 540 THz radiation
# Luminous Flux
lm | lumen | lumen +
# Luminous Intensity
cd | candela | candela +
# Magnetic Field Strength
Oe | oersted | oersted
# Magnetic Flux
Mx | maxwell | maxwell
Wb | weber | weber +
abWb | maxwell | abweber
phi_0 | flux_quantum | magnetic flux quantum
statWb | statweber | statweber
# Magnetic Flux Density
G | gauss | gauss
T | tesla | tesla +
abT | gauss | abtesla
statT | stattesla | stattesla
# Magnetic Force
Gb | gilbert | gilbert
# Mass Per Length
den | denier | denier
tex | tex | tex
# Particle Magnetic Moment Per Angular Momentum
gamma_e | gyromagnetic_electron | electron gyromagnetic ratio
gamma_p | gyromagnetic_proton | proton gyromagnetic ratio
# Particle Per Amount of Substance
N_A | avogadro_constant | Avogadro constant
# Plane Angle
arcmin | arc_minute | arcminute
arcsec | arc_second | arcsecond
deg | degree | degree
rad | radian | radian +
rev | revolution | revolution
# Power or Heat Flow Rate
HP_DIN | horsepower_metric | metric horsepower (DIN 66036)
HP_E | horsepower_electric | electrical horsepower
HP_I | horsepower | mechanical horsepower
HP_UK | horsepower | imperial horsepower
PS_DIN | horsepower_metric | horsepower (DIN 70020)
W | watt | watt +
poncelet | poncelet | poncelet
# Pressure or Stress
Ba | barye | barye
Pa | pascal | pascal +
Torr | torr | torr
at | technical_atmosphere | technical atmosphere
atm | atmosphere | standard atmosphere
bar | bar | bar
cmH2O | centimeter_water | centimeter of water (conventional)
cmHg | centimeter_mercury | centimeter of mercury (conventional)
ftH2O | foot_water | foot of water (conventional)
ftHg | foot_mercury | foot of mercury (conventional)
inH2O | inch_water | inch of water (conventional)
inHg | inch_mercury | inch of mercury (conventional)
ksf | ksf | kip per square foot
ksi | ksi | kip per square inch
mH2O | meter_water | meter of water (conventional)
mHg | meter_mercury | meter of mercury (conventional)
mmH2O | millimeter_water | millimeter of water (conventional)
mmHg | millimeter_mercury | millimeter of mercury (conventional)
psf | psf | pound force per square foot
psi | psi | pound force per square inch
pz | pieze | pieze
# Quantum Resistance
R_K | von_klitzing | von Klitzing constant
# Radiation
lan | langley | langley
# Reciprocal Length
R_inf | rydberg_constant | Rydberg constant
kayser | kayser | kayser
# Refractive Power of Lenses
dpt | diopter | diopter
# Resistance
Ohm | ohm | ohm +
abOhm | abohm | abohm
statOhm | statohm | statohm
# Solid Angle
sr | steradian | steradian +
# Substance Per Volume
molarity | molar | molarity
# Temperature
Celsius | degree_celsius | degree Celsius +
Fahrenheit | degree_fahrenheit | degree Fahrenheit
K | kelvin | kelvin +
Rankine | degree_rankine | degree Rankine
Reaumur | degree_reaumur | degree Reaumur
# Velocity
c_0 | speed_of_light | speed of light in vacuum
fpm | foot_per_minute | foot per minute
fps | foot_per_second | foot per second
kmh | kilometer_per_hour | kilometer per hour
knot_UK | knot_uk | imperial knot
kts | knot | international knot
mph | mile_per_hour | mile per hour
# Volume
barrel | barrel | barrel (petroleum, 42 US gallons)
bbl | dry_barrel | US dry barrel
bu_UK | imperial_bushel | imperial bushel
chaldron | imperial_chaldron | chaldron
dry_bu | bushel | US dry bushel
dry_gal | dry_gallon | US dry gallon
dry_pk | peck | US dry peck
dry_pt | dry_pint | US dry pint
dry_qt | dry_quart | US dry quart
fldr | fluid_dram | US fluid dram
fldr_UK | imperial_fluid_drachm | imperial fluid drachm
floz | fluid_ounce | US fluid ounce
floz_UK | imperial_fluid_ounce | imperial fluid ounce
gal | gallon | US liquid gallon
gal_UK | imperial_gallon | imperial gallon
gill | gill | US liquid gill
gill_UK | imperial_gill | imperial gill
igal | imperial_gallon | imperial gallon
l | liter | liter
liq_pt | pint | US liquid pint
liq_qt | quart | US liquid quart
minim | minim | US minim
minim_UK | imperial_minim | imperial minim
pint | pint | US liquid pint
pint_UK | imperial_pint | imperial pint
pk_UK | imperial_peck | imperial peck
pottle | imperial_pottle | imperial pottle
qt_UK | imperial_quart | imperial quart
quart | quart | US liquid quart
"""

# Units of that list whose size it doesn't say, and for which there is more than one: refused where they are named.
OPEN = {
    "cal_4": "the calorie at 4 degrees Celsius has no size in MathWorks' documentation, nor in NIST SP 811: use cal_15, cal_20, cal_IT, cal_th or cal_mean",
    "kcal_4": "the kilocalorie at 4 degrees Celsius has no size in MathWorks' documentation, nor in NIST SP 811: use kcal_15, kcal_20, kcal_IT, kcal_th or kcal_mean",
    "xu": "MathWorks' documentation doesn't say which x unit it is: use xu_Cu or xu_Mo",
    "ha_US": "MathWorks' documentation doesn't say how large a US survey hectare is: use ha, or ac_US",
    "PS_SAE": "MathWorks' documentation doesn't say how many watts it is: use HP_I (550 foot-pounds of force a second) or PS_DIN",
    "mach": "the speed of sound depends on the medium and its temperature, and MathWorks' documentation gives no value: make a unit with newUnit, for example newUnit('mach_ISA', 340.294*u.m/u.s)",
    "therm": "there are several therms, and MathWorks' documentation doesn't say which it is: use 100000*u.Btu_IT or 100000*u.Btu_th",
    "cp": "MathWorks' documentation doesn't say how many candelas a candlepower is: use cd",
    "line": "a line is 1/12 inch in one trade and 1/40 inch in another, and MathWorks' documentation doesn't say which: use u.in/12 or u.in/40",
    "gg": "MathWorks' documentation doesn't say which gauge it is: use u.mil/100 for the gauge of plastic film",
    "hyl": "it is 9.80665 kg to some and 9.80665 g to others, and MathWorks' documentation doesn't say which: use u.kgf*u.s^2/u.m or u.p*u.s^2/u.m",
    "newt": "MathWorks' documentation doesn't say how large it is: use u.in^2/u.s if you mean a square inch per second",
    "Kyne": "MathWorks' documentation doesn't say how large it is: use u.cm/u.s if you mean a centimeter per second",
    "dB": "many read it as the decibel, which is no unit here: for the tenth of a byte write u.B/10",
    "g_e": "MathWorks' documentation doesn't say whether the electron g-factor is its negative value or its size: write the number",
}

# Other names of units: those on MathWorks' pages, and the usual words and symbols that can mean only one of them
ALIASES = {"hr": "h", "sec": "s", "lb": "lbm", "gn": "g_n", "me": "m_e", "mp": "m_p", "mu": "m_u", "hbar": "h_bar", "Bohr": "a_0", "kelvin": "K", "ohm": "Ohm",
           "Angstrom": "Ao", "amu": "m_u", "Da": "dalton", "degC": "Celsius", "degF": "Fahrenheit", "degR": "Rankine", "torr": "Torr", "L": "l", "sterad": "sr",
           "gauss": "G", "maxwell": "Mx", "franklin": "Fr", "statcoulomb": "statC", "biot": "Bi", "baud": "Bd", "roentgen": "R", "mole": "mol", "newton_meter": "Nm"}
# (words that name more than one of the units, or one that isn't sure to be the one meant: not taken)
AMBIGUOUS = {"ton", "calorie", "cal", "kcal", "Btu", "btu", "horsepower", "hp", "HP", "PS", "year", "month", "point", "hundredweight", "dram", "pole", "candle", "kn", "knot", "rad_dose",
             "bushel", "peck", "cycle", "circle", "turn", "esu", "cental", "geepound", "quarter_long", "nt", "fluid_ounce", "ounce_fluid", "nautical_mile", "bohr", "rem"}

PREFIXES = {"Y": 24, "Z": 21, "E": 18, "P": 15, "T": 12, "G": 9, "M": 6, "k": 3, "h": 2, "da": 1, "d": -1, "c": -2, "m": -3, "u": -6, "n": -9, "p": -12, "f": -15, "a": -18, "z": -21, "y": -24}
PREFIX_NAMES = {"yotta": "Y", "zetta": "Z", "exa": "E", "peta": "P", "tera": "T", "giga": "G", "mega": "M", "kilo": "k", "hecto": "h", "deka": "da", "deca": "da", "deci": "d", "centi": "c",
                "milli": "m", "micro": "u", "nano": "n", "pico": "p", "femto": "f", "atto": "a", "zepto": "z", "yocto": "y"}
# (not marked (SI) on the list, but with prefixes on MathWorks' pages, kWh and mbar, or in the SI Brochure's and SP 811's use)
ALSO_PREFIXED = {"Wh", "Ws", "bar", "eV", "l", "B", "bit", "bps", "Bd", "t", "pc", "Gal", "Ci", "G", "rem", "Rad", "R", "P", "St", "Torr", "barn", "arcsec", "tex", "cal_th", "cal_IT", "molarity", "dalton", "m_u"}

_CGS_DERIVED = "Gal dyn erg Ba P St Celsius"
_SI_SHARED = "lx lm Wb W"
SYSTEMS = {
    "SI": ("kg s m A cd mol K", "F C S H V J N lx lm Wb W Pa Ohm T Gy Bq Sv Hz kat rad sr Celsius"),
    "CGS": ("cm g s K", _CGS_DERIVED),
    "US": ("lbm s ft A cd mol K", "F C S H V Btu_IT lbf lx lm Wb W psf Ohm T Gy Bq Sv Hz kat rad sr Fahrenheit gal"),
    "GU": ("cm g s K Fr", _CGS_DERIVED + " G Bi Mx Oe debye"),
    "ESU": ("cm g s K statC", _CGS_DERIVED + " statA statF statH statS statOhm statT statV statWb"),
    "EMU": ("cm g s K abA", _CGS_DERIVED + " abC abF abH abS abOhm abT abV abWb"),
}
_CONSTANTS = "dv_Cs c_0 h_c e k_B N_A K_cd"
# (what a system leaves out stays in these: K_cd in SI units has sr on MathWorks' list)
_EXTRA = "kg s m A cd mol K rad sr bit item EUR"


# ------------------------------------------------------------------ names


class _Names(Units):
    """lib/_units' Units under MATLAB's names, with the user's own"""

    def __init__(self):
        self.quantity, self.words, self.members, self.si = {}, {}, {}, set()
        names, kind = {}, None
        for line in TABLE.strip().split("\n"):
            if line[0] == "#":
                kind = "".join(w[:1].upper() + w[1:] for w in line[2:].split())
                self.members[kind] = []
                continue
            n, definition, words = [c.strip() for c in line.split("|")]
            if words[-2:] == " +":
                words = words[:-2]
                self.si.add(n)
            names[n] = definition
            self.quantity[n], self.words[n] = kind, words
            self.members[kind].append(n)
        self.own = {}      # the user's units: name -> (coefficient text)
        self.definitions = names
        # (MathWorks' list has Gb, the gilbert, as a unit of magnetic force beside the ampere: turns are a number)
        super().__init__(names, plain=False, prefixes=dict(PREFIXES), prefixable=self.si | ALSO_PREFIXED, equate={"W": {}})
        self.aliases = dict(ALIASES)
        self._words_as_aliases()

    def _words_as_aliases(self):
        """the table's names and symbols of a unit are other names of MATLAB's, where they mean one unit only"""
        from _units import _table
        rows, found = _table().rows, {}
        for n, d in self.definitions.items():
            r = rows.get(d)
            if r is not None:
                for a in (r.name,) + r.aliases + r.symbols:
                    if _valid_name(a):
                        found.setdefault(a, []).append(n)
        for a, ns in found.items():
            if len(ns) == 1 and a not in AMBIGUOUS:
                for form in (a, a[:1].upper() + a[1:]) if len(a) > 3 else (a,):
                    if form not in self.definitions and form not in OPEN:
                        self.aliases.setdefault(form, ns[0])

    def canonical(self, name):
        """the name that the unit `name` is shown with, or None"""
        if name in self.definitions or name in self.own:
            return name
        if name in OPEN:
            return None
        if name in self.aliases:
            return self.aliases[name]
        for p in sorted(list(PREFIXES) + ["mc"], key=lambda t: -len(t)):
            if name.startswith(p) and name[len(p):] in self._prefixable:
                return ("u" if p == "mc" else p) + name[len(p):]
        for w, p in PREFIX_NAMES.items():
            if name.startswith(w):
                rest = name[len(w):]
                rest = rest if rest in self.definitions else self.aliases.get(rest)
                if rest in self._prefixable:
                    return p + rest
        return None

    def lookup(self, name):
        c = self.canonical(name)
        return None if c is None else super().lookup(c)

    def named(self, name, where="symunit"):
        """the canonical name, or the error that says why there is none"""
        c = self.canonical(name)
        if c is not None:
            return c
        if name in OPEN:
            raise _err("%s: the unit %s is not supported in Sagebrush: %s." % (where, name, OPEN[name]))
        near = sorted(n for n in self.definitions if n.lower() == name.lower() or n.lower().startswith(name.lower() + "_"))
        if name[-1:] == "s" and self.canonical(name[:-1]) is not None:
            near.append(self.canonical(name[:-1]))
        hint = " Did you mean %s?" % " or ".join(near) if near else " Plurals are not units' names; unitInfo lists the units."
        raise _err("%s: there is no unit '%s'.%s" % (where, name, hint))

    def split(self, name):
        """(prefix, unit) of a canonical name"""
        if name in self.definitions or name in self.own:
            return "", name
        p = next(p for p in sorted(PREFIXES, key=lambda t: -len(t)) if name.startswith(p) and name[len(p):] in self._prefixable)
        return p, name[len(p):]


_names = []


def names():
    if not _names:
        _names.append(_Names())
    return _names[0]


@FRESH.append
def _fresh():
    _names.clear()
    _systems.clear()


def unit(units):
    """lib/_units' Unit of {name: exponent}"""
    N = names()
    u = N.parse("")
    for n, e in units.items():
        try:
            u = u * N.unit(n) ** e
        except UnitError:
            raise _err("The unit %s has been removed." % n)
    return u


def power(units, e):
    return {n: x * e for n, x in units.items()}


def times(a, b):
    out = dict(a)
    for n, e in b.items():
        out[n] = out.get(n, 0) + e
        if not out[n]:
            del out[n]
    return out


def expression(units):
    return product(symbol("[%s]" % n) ** number(Fraction(e)) for n, e in units.items())


def value_of(f):
    """a Factor as a symbolic number: exact, or with a measured constant in it a decimal of as many digits as vpa has"""
    if f.exact:
        r = number(abs(f.q))
        if f.n != 1:
            r = r ** number(Fraction(1, f.n))
        return r if f.q > 0 else -r
    pi = f.constants.get("pi", 0)
    rest = Factor(f.q, f.n, {k: e for k, e in f.constants.items() if k != "pi"})
    return number(number(rest.approx(4 * _digits[0] + 32)).n(digits=_digits[0]))


def times_factor(c, f):
    pi = f.constants.get("pi", 0)
    c = c * value_of(f)
    return c * _x.pi ** number(Fraction(pi)) if pi else c


# ------------------------------------------------------------------ an expression as terms: numbers times units


def _depends(e):
    return any(n[:1] == "[" for n in names_in(e))


def terms(e):
    """e as [(coefficient, {unit: exponent})], added up; what can't be split off (a sum of different dimensions under a
    root, a unit in a function) stays in the coefficient"""
    if not _depends(e):
        return [(e, {})]
    k, ops = parts(e)
    if k == "symbol":
        return [(ONE, {name_of(e)[1:-1]: Fraction(1)})]
    if k == "sum":
        return _collected(t for o in ops for t in terms(o))
    if k == "product":
        out = [(ONE, {})]
        for o in ops:
            ts = terms(o)
            out = [(a * c, times(u, v)) for a, u in out for c, v in ts]
        return _collected(out)
    if k == "power":
        x = rational(ops[1])
        if x is not None:
            ts = terms(ops[0])
            if len(ts) > 1:
                ts = unified(ts)
            if len(ts) == 1:
                c, u = ts[0]
                return [(c ** ops[1], power(u, x))]
            if x.denominator == 1 and x > 0:
                return _collected(terms((ops[0] ** ops[1]).expand())) if x > 1 else ts
            return [(e, {})]
        if str(ops[0]) == "e":
            return [(_x.exp(argument(ops[1])), {})]
        return [(argument(ops[0]) ** argument(ops[1]), {})]
    if k in ("conjugate", "real_part", "imag_part"):
        # (units are real: they come out of each term)
        return _collected((_of_complex(k, c), u) for c, u in unified(terms(ops[0])))
    if k == "abs" and len(ops) == 1:
        ts = unified(terms(ops[0]))
        if len(ts) == 1:
            return [(abs(ts[0][0]), ts[0][1])]
    return [(e.operator()(*[argument(o) for o in ops]), {})]


def _collected(ts):
    out = {}
    for c, u in ts:
        key = frozenset(u.items())
        out[key] = (out[key][0] + c, u) if key in out else (c, u)
    kept = [(c, u) for c, u in out.values() if c._s != ZERO._s]
    return kept or [(ZERO, {})]


def built(ts):
    return total(c * expression(u) for c, u in ts)


def argument(e):
    """an argument of a function: a number where its units cancel"""
    return built(unified(terms(e)))


def _dimension(u):
    return tuple(sorted(unit(u).dimension.items()))


def _plain_size(u):
    """whether the unit's size in SI units is 1"""
    f = unit(u).si
    return f.rational == 1


def _cost(u):
    return sum(1 + abs(e) for e in u.values())


def lean(c, u):
    """a term with units of one kind joined (C and e, km and m), and in SI base units where that is much less to write"""
    N = names()
    dims = {n: unit({n: 1}).dimension for n in u}
    keep = {n: e for n, e in u.items() if not dims[n]}       # (a user's unit without a dimension stays)
    rest = [(n, e) for n, e in u.items() if dims[n]]
    if len(rest) > 1:
        total_ = unit(dict(rest))
        if not total_.dimension:
            return times_factor(c, total_.si), keep
        i = 0
        while i < len(rest):
            a, ea = rest[i]
            j = i + 1
            while j < len(rest):
                b, eb = rest[j]
                r = _proportional(dims[a], dims[b])
                if r is None:
                    j += 1
                    continue
                if not _plain_size({a: 1}) and _plain_size({b: 1}) or _plain_size({a: 1}) == _plain_size({b: 1}) and abs(r) < 1:
                    a, ea, b, eb, r = b, eb, a, ea, 1 / r       # (into the SI unit, or the one that isn't a power of the other)
                c = times_factor(c, unit({b: eb, a: -r * eb}).si)
                ea += r * eb
                del rest[j]
                if not ea:
                    break
                rest[i] = (a, ea)
            if not ea:
                del rest[i]
                i = 0
            else:
                i += 1
        joined = dict(rest)
        base, f = in_system(joined, "SI", "base")
        if _cost(base) < _cost(joined):
            c, joined = times_factor(c, f), base
        u = joined
        return c, times(u, keep)
    return c, u


def _proportional(a, b):
    """r with b = a^r, for two dimensions, or None"""
    if set(a) != set(b):
        return None
    rs = {b[k] / a[k] for k in a}
    return rs.pop() if len(rs) == 1 else None


def unified(ts):
    """terms of the same dimension joined in one unit, each term lean: an SI unit that one of them has, or else SI's"""
    ts = _collected(lean(c, u) for c, u in ts)
    if len(ts) == 1:
        return ts
    groups = {}
    for c, u in ts:
        groups.setdefault(_dimension(u), []).append((c, u))
    out = []
    for d, g in groups.items():
        if len(g) == 1 or not d and any(u for _, u in g) or mixed_scales(u for _, u in g):
            out += g
            continue
        best = [u for _, u in g if _plain_size(u)]
        to = min(best, key=lambda u: (_cost(u), units_text(sorted(u.items())))) if best else in_system(g[0][1], "SI", "derived" if _single_derived(g[0][1]) else "base")[0]
        out += _collected((times_factor(c, factor(u, to)), to) for c, u in g)
    return _collected(out)


def _is_point(u):
    return len(u) == 1 and list(u.values()) == [1] and _dimension(u) == _dimension({"K": Fraction(1)})


def mixed_scales(us):
    """whether there are temperatures on scales with different zeros: whether they are points or differences isn't
    known, so nothing but unitConvert, which is told, joins them"""
    return len({unit(u).zero for u in us if _is_point(u)}) > 1


def _mixed_error(where):
    return _err("%s: there are temperatures on scales with different zeros. Convert them to one first, with unitConvert and Temperature='absolute' or 'difference'." % where)


def _single_derived(u):
    return len(in_system(u, "SI", "derived")[0]) == 1 and len(in_system(u, "SI", "base")[0]) > 1


def factor(a, b):
    """how many b one a is, a Factor; both of one dimension"""
    return unit(a).factor(unit(b))


def _coefficients(ts):
    return [(c.simplify_full() if names_in(c) or parts(c)[0] not in ("number",) else c, u) for c, u in ts]


def simplified(e):
    """simplify of an element"""
    if type(e) is not Rel:
        return built(_coefficients(unified(terms(e))))
    l, r = [unified(terms(s)) for s in (e.l, e.r)]
    both = _common(l, r)
    if both is not None:
        l, r = both[0], both[1]
    return Rel(e.op, built(_coefficients(l)), built(_coefficients(r)))


def _common(l, r):
    """two sides, unified, in one unit: (terms, terms, unit), or None if they have different dimensions"""
    if len(l) > 1 or len(r) > 1:
        return None
    (a, u), (b, v) = l[0], r[0]
    if a._s == ZERO._s or b._s == ZERO._s:
        return l, r, u or v
    if u == v:
        return l, r, u
    if _dimension(u) != _dimension(v) or mixed_scales([u, v]):
        return None
    to = v if _plain_size(v) and not _plain_size(u) else u
    if not (_plain_size(u) or _plain_size(v)):
        to = in_system(u, "SI", "base")[0]
    return [(times_factor(a, factor(u, to)), to)], [(times_factor(b, factor(v, to)), to)], to


def one_sided(e):
    """an equation as the expression that is 0 (solve): its numbers alone where all of it has one unit"""
    if type(e) is not Rel:
        e = Rel("==", e, ZERO)
    l, r = unified(terms(e.l)), unified(terms(e.r))
    both = _common(l, r)
    if both is not None:
        return both[0][0][0] - both[1][0][0]
    if mixed_scales(u for _, u in l + r):
        raise _mixed_error("solve")
    return e.l - e.r


def size_of(e):
    if type(e) is Rel:
        raise refused("abs of an equation")
    ts = unified(terms(e))
    return abs(ts[0][0]) * expression(ts[0][1]) if len(ts) == 1 else abs(e)


# ------------------------------------------------------------------ unit systems

_systems = {}


def _system(name, where):
    n = _text(name)
    if n in SYSTEMS:
        return tuple([{w: Fraction(1)} for w in part.split()] for part in SYSTEMS[n])
    if n in _systems:
        return _systems[n]
    raise _err("%s: there is no unit system '%s'. The systems are %s." % (where, n, ", ".join(_system_names())))


def _system_names():
    return sorted(list(SYSTEMS) + list(_systems))


def _powers(u):
    """a Unit of lib/_units, made from canonical names, as {name: exponent}"""
    N, out = names(), {}
    for shown, _, e in u.items:
        out[N.canonical(shown)] = e
    return out


def in_basis(u, basis):
    """({name: exponent}, factor): u as a product of powers of the units of basis (each {name: exponent}), or None"""
    try:
        f, v = names().express(unit(u), [unit(b) for b in basis])
    except Incompatible:
        return None
    return _powers(v), f


# (which derived unit a dimension stands for where several have it: the others only for a unit of their own quantity)
_NEVER_GUESSED = {"Gy", "Sv", "Bq", "kat"}
_PAIRS = {"AbsorbedDoseOrDoseEquivalent": "Gy", "DoseEquivalent": "Sv", "Activity": "Bq", "CatalyticActivity": "kat"}


def in_system(u, system, mode):
    """({name: exponent}, factor): u in the units of a system"""
    base, derived = system if type(system) is tuple else _system(Char(system), "unitConvert")
    N = names()
    if mode == "constants":
        base = [{n: Fraction(1)} for n in _CONSTANTS.split()]
    elif mode == "derived":
        whole = u if u in base else _derived(u, derived)
        if whole is not None:
            return whole, factor(u, whole)
        # (each unit by itself: kN/m is N/m)
        out, f = {}, Factor()
        for n, e in u.items():
            one_ = {n: Fraction(1)}
            to = one_ if one_ in base else _derived(one_, derived)
            if to is None:
                to = in_basis(one_, base + [{x: Fraction(1)} for x in _EXTRA.split()])
                to = to[0] if to is not None else one_
            out = times(out, power(to, e))
            f = f * factor(one_, to) ** e
        plain = in_basis(u, base + [{x: Fraction(1)} for x in _EXTRA.split()])
        if plain is not None and _cost(plain[0]) <= _cost(out):
            return plain
        return out, f
    r = in_basis(u, base + [{n: Fraction(1)} for n in _EXTRA.split()])
    return r if r is not None else (u, Factor())


def _derived(u, derived):
    """the derived unit for u, or None"""
    N = names()
    d = _dimension(u)
    if not d:
        return None
    fits = [v for v in derived if _dimension(v) == d]
    if not fits:
        return None
    if u in fits:
        return u
    if len(u) == 1:
        (n, e), = u.items()
        q = N.quantity.get(N.split(n)[1]) if e == 1 else None
        same = [v for v in fits if q is not None and [N.quantity.get(N.split(m)[1]) for m in v] == [q]]
        if _PAIRS.get(q) is not None:
            same = [v for v in fits if _PAIRS[q] in v] or same
        if same:
            return same[0]
    return next((v for v in fits if not _NEVER_GUESSED & set(v)), None)


@bs("unitSystems")
def unitSystems_():
    """unitSystems: the names of the unit systems"""
    ns = _system_names()
    return _m._strarr(ns, (1, len(ns)))


def _row(list_of_units):
    return Sym([expression(u) for u in list_of_units], (1, len(list_of_units)))


@bs("baseUnits")
def baseUnits_(name):
    """baseUnits(system): the base units of a unit system, a row"""
    return _row(_system(name, "baseUnits")[0])


@bs("derivedUnits")
def derivedUnits_(name):
    """derivedUnits(system): the derived units of a unit system, a row"""
    return _row(_system(name, "derivedUnits")[1])


def _independent(us):
    return all(_dimension(u) and (not i or in_basis(u, us[:i]) is None) for i, u in enumerate(us))


@bs("newUnitSystem")
def newUnitSystem_(name, base, derived=None):
    """newUnitSystem(name, baseUnits, derivedUnits): a unit system of one's own; returns its name"""
    if not _istext(name) or not _text(name):
        raise _err("newUnitSystem: the name must be a character vector or a string.")
    n = _text(name)
    b = [as_unit(e, "newUnitSystem") for e in elements(base, "newUnitSystem")[0]]
    d = [as_unit(e, "newUnitSystem") for e in elements(derived, "newUnitSystem")[0]] if derived is not None else []
    if not b:
        raise _err("newUnitSystem: a system needs base units.")
    if len(b) > 7:
        raise _err("newUnitSystem: a system has at most 7 base units, not %d." % len(b))
    if not _independent(b):
        raise _err("newUnitSystem: the base units must be independent: none can have the dimension of a product of powers of the others.")
    for v in d:
        if in_basis(v, b) is None and in_basis(v, b + [{"rad": 1}, {"sr": 1}]) is None:
            raise _err("newUnitSystem: the derived unit %s is not a product of powers of the base units." % text(expression(v)))
    if n in SYSTEMS or n in _systems and _systems[n] != (b, d):
        raise _err("newUnitSystem: the unit system '%s' exists already." % n)
    _systems[n] = (b, d)
    return Str(n)


@bs("removeUnitSystem")
def removeUnitSystem_(name):
    """removeUnitSystem(name): takes back a system that newUnitSystem made"""
    n = _text(name)
    if n in SYSTEMS:
        raise _err("removeUnitSystem: '%s' is a predefined unit system and can't be removed." % n)
    if n not in _systems:
        raise _err("removeUnitSystem: there is no unit system '%s'." % n)
    del _systems[n]


# ------------------------------------------------------------------ units as values


def as_unit(e, where, coefficient=False):
    """an element that is a product of powers of units, as {name: exponent}"""
    ts = terms(e) if type(e) is not Rel else []
    if len(ts) != 1 or ts[0][0]._s != ONE._s:
        raise _err("%s: %s is not a unit." % (where, text(e)))
    return ts[0][1]


def _unit_argument(v, where):
    """a unit given as a symbolic unit or as text"""
    if _istext(v):
        return read(_text(v), where)
    return as_unit(one(v, where, "a unit"), where)


class Collection(ValueObj):
    """what symunit returns: u.m, u.kg"""
    __slots__ = ()
    mclass = "symunit"
    shape = (1, 1)

    def copy(self):
        return self

    def blocks(self):
        return [], ["  Units of measurement: u.m is the meter if u is this collection.\n  unitInfo lists them."], False

    def brief(self, in_cell):
        return "[1×1 symunit]"

    def equal(self, other, nan_equal):
        return type(other) is Collection

    def operator(self, name, a, b):
        raise _err("The collection of units has no arithmetic: name a unit of it, as in u.m.")

    def paren(self, args):
        raise _err("The collection of units has no elements: name a unit of it, as in u.m.")

    def getprop(self, name):
        return scalar(symbol("[%s]" % names().named(name)))

    def setprop(self, name, v):
        raise _err("The units can't be assigned: make a unit of your own with newUnit.")


@bs("symunit")
def symunit_(name=None):
    """u = symunit: the units of measurement, u.m, u.kg, u.km; symunit(name): the unit of that name"""
    if name is None:
        return Collection()
    if not _istext(name):
        raise _err("symunit: the name of a unit must be a character vector or a string.")
    return scalar(expression(read(_text(name), "symunit")))


@bs("isUnit")
def isUnit_(x):
    """isUnit(x): which elements are units or products of powers of units (1 is one)"""
    if type(x) is Collection:
        return False
    es, shape = elements(x, "isUnit")
    out = []
    for e in es:
        ts = terms(e) if type(e) is not Rel else [None, None]
        out.append(len(ts) == 1 and ts[0][0]._s == ONE._s)
    return _m._box(_m.np.array(out, dtype=bool).reshape(_m._stored(shape)))


@bs("findUnits")
def findUnits_(x):
    """findUnits(x): the units in x, a row"""
    us = sorted({n for e in elements(x, "findUnits")[0] for n in units_in(e)})
    return Sym([symbol("[%s]" % n) for n in us], (1, len(us)))


# ------------------------------------------------------------------ text

_TOOLBOXES = ("Aerospace", "SimBiology", "Simscape", "Simulink")


def _toolbox(v, where):
    if v is None:
        return None
    t = _text(v)
    for n in _TOOLBOXES:
        if n.lower() == t.lower():
            return n
    raise _err("%s: the toolbox must be 'Aerospace', 'SimBiology', 'Simscape' or 'Simulink'." % where)


def read(s, where, toolbox=None):
    """the units in a text, {name: exponent}"""
    N = names()
    t = s.strip()
    if toolbox == "Aerospace":
        # (km/h-s is km/(h*s): a dash joins the units over, and those under, the bar)
        up, bar, down = t.partition("/")
        if "/" in down:
            raise _err("%s: '%s' has two bars." % (where, s))
        t = up.replace("-", "*") + ("/(%s)" % down.replace("-", "*") if bar else "")
    elif toolbox == "Simscape":
        t = "*".join("/".join("g_n" if w == "gee" else w for w in p.split("/")) for p in t.split("*"))
    try:
        u = N.parse(t)
    except UnitError as e:
        bad = getattr(e, "name", None)
        if bad is not None:
            N.named(bad, where)
        raise _err("%s: '%s' is not a unit expression that can be read." % (where, s))
    if u.scale != 1:
        raise _err("%s: '%s' has a number in it: a unit's text has only units and their powers." % (where, s))
    return _powers(u)


@bs("str2symunit")
def str2symunit_(s, toolbox=None):
    """str2symunit(text, toolbox): the units in a text, 'km/hour'"""
    if not _istext(s):
        raise _err("str2symunit: the unit must be a character vector or a string.")
    return scalar(expression(read(_text(s), "str2symunit", _toolbox(toolbox, "str2symunit"))))


def _word(n):
    """a unit's name in words, prefix and all: kilometer (SimBiology)"""
    N = names()
    p, b = N.split(n)
    w = N.definitions.get(b, "")
    w = {"elementary_entity": "molecule", "molar": "molarity"}.get(w, w)
    if not w.isalpha():
        raise refused("symunit2str of the unit %s for SimBiology" % n)
    return next((x for x, y in PREFIX_NAMES.items() if y == p), "") + w


@bs("symunit2str")
def symunit2str_(u, toolbox=None):
    """symunit2str(unit, toolbox): the text of a unit"""
    t = _toolbox(toolbox, "symunit2str")
    us = sorted(as_unit(one(u, "symunit2str", "the unit"), "symunit2str").items())
    if t == "SimBiology":
        us = [(_word(n), e) for n, e in us]
    elif t == "Simscape":
        us = [("gee" if n == "g_n" else n, e) for n, e in us]
    up, down = [(n, e) for n, e in us if e > 0], [(n, -e) for n, e in us if e < 0]
    if t == "Aerospace":
        if any(e.denominator != 1 for _, e in us):
            raise refused("symunit2str with a power that isn't whole, for Aerospace")
        return Char("-".join(_power(n, e) for n, e in up) + ("/" + "-".join(_power(n, e) for n, e in down) if down else "") if up else "1/" + "-".join(_power(n, e) for n, e in down) if down else "1")
    s = "*".join(_power(n, e) for n, e in up) or "1"
    if down:
        d = "*".join(_power(n, e) for n, e in down)
        s += "/" + ("(%s)" % d if len(down) > 1 else d)
    return Char(s)


def _power(n, e):
    return n if e == 1 else "%s^%s" % (n, e if e.denominator == 1 else "(%s)" % e)


# ------------------------------------------------------------------ converting


def _to_targets(c, u, targets):
    """a term in the target units, or as it is where it can't be"""
    d = _dimension(u)
    for t in targets:
        if _dimension(t) == d:
            return times_factor(c, factor(u, t)), t
    if not d:
        # (a number: m/cm, or a unit without a dimension that u is a product of)
        return (times_factor(c, unit(u).si), {}) if {} in targets else (c, u)
    # (each unit by itself: m/s to ft is ft/s)
    out, f, hit = {}, Factor(), 0
    for n, e in u.items():
        one_ = {n: Fraction(1)}
        t = next((t for t in targets if t and _dimension(t) == _dimension(one_)), None)
        if t is None:
            out = times(out, {n: e})
        else:
            f, out, hit = f * factor(one_, t) ** e, times(out, power(t, e)), hit + 1
    if hit < len(u) and len(targets) > 1:
        whole = in_basis(u, targets)
        if whole is not None:
            return times_factor(c, whole[1]), whole[0]
    return times_factor(c, f), out


def _converted(e, how, absolute):
    """an element converted; how(c, u): a term"""
    if type(e) is Rel:
        return Rel(e.op, _converted(e.l, how, absolute), _converted(e.r, how, absolute))
    if not _depends(e):
        return e
    ts = terms(e)
    if absolute and any(_is_point(u) for _, u in ts):
        if len(ts) > 1:
            raise _err("unitConvert: a sum with a temperature in it can't be converted as an absolute temperature: convert its terms by themselves.")
        c, u = ts[0]
        _, v = how(ONE, u)
        return _absolute(c, u, v)
    return built(_collected(how(c, u) for c, u in ts))


def _absolute(c, u, v):
    if not _is_point(v):
        raise _err("unitConvert: an absolute temperature can only be converted to a temperature, not to %s." % (text(expression(v))))
    f, s = unit(u).conversion(unit(v), absolute=True)
    return (times_factor(c, f) + number(s)) * expression(v)


def _mode_of(args, where):
    """the options Temperature, and the mode, of the arguments after the target"""
    mode, absolute, i = None, False, 0
    while i < len(args):
        if not _istext(args[i]):
            raise _err("%s: the arguments after the units must be text." % where)
        w = _text(args[i]).lower()
        if w == "temperature":
            if i + 1 == len(args) or not _istext(args[i + 1]) or _text(args[i + 1]).lower() not in ("absolute", "difference"):
                raise _err("%s: Temperature must be 'difference' or 'absolute'." % where)
            absolute = _text(args[i + 1]).lower() == "absolute"
            i += 2
            continue
        if w not in ("base", "derived", "constants") or mode is not None:
            raise _err("%s: '%s' is not an option: 'base', 'derived', 'constants' and 'Temperature' are." % (where, _text(args[i])))
        mode = w
        i += 1
    return mode, absolute


def convert(where, x, target, args):
    mode, absolute = _mode_of(args, where)
    if _istext(target):
        s = _system(target, where)
        if mode == "constants" and _text(target) != "SI":
            raise _err("%s: 'constants' is only for the SI." % where)

        def how(c, u):
            v, f = in_system(u, s, mode or "base")
            return times_factor(c, f), v
    else:
        if mode is not None:
            raise _err("%s: '%s' is only for a unit system." % (where, mode))
        targets = [as_unit(e, where) for e in elements(target, where)[0]]
        if not targets:
            raise _err("%s: there is no unit to convert to." % where)

        def how(c, u):
            return _to_targets(c, u, targets)
    if type(x) is Cell:
        # ({value, unit}: 0*u.Celsius is 0, without its unit)
        if len(x.a) != 2:
            raise _err("%s: the cell array must hold a value and its unit." % where)
        c, u = one(x.a[0], where, "the value"), as_unit(one(x.a[1], where, "the unit"), where)
        if type(c) is Rel or _depends(c):
            raise _err("%s: the value in the cell array must be a number." % where)
        c2, v = how(c, u)
        return scalar(_absolute(c, u, v) if absolute and _is_point(u) else c2 * expression(v))
    es, shape = elements(x, where)
    return Sym([_converted(e, how, absolute) for e in es], shape)


@bs("unitConvert")
def unitConvert_(x, units, *args):
    """unitConvert(x, units): x in those units, or in a unit system, "SI", with its mode, "base", "derived" or
    "constants"; Temperature="absolute" for points on a temperature scale; what can't be converted stays as it is"""
    return convert("unitConvert", x, units, args)


@bs("rewrite")
def rewrite_(x, target, *args):
    """rewrite(x, units) and rewrite(x, system, mode): x in other units, as unitConvert"""
    if _istext(target) and _text(target) not in _system_names():
        raise _err("rewrite: '%s' is not a unit system, and rewriting in terms of other functions is not supported in Sagebrush." % _text(target))
    return convert("rewrite", x, target, args)


@bs("unitConversionFactor")
def unitConversionFactor_(a, b, *args):
    """unitConversionFactor(unit1, unit2): the c with unit1 = c*unit2; with 'Force', true also for units of different
    dimensions"""
    force = False
    if args:
        if len(args) != 2 or not _istext(args[0]) or _text(args[0]).lower() != "force":
            raise _err("unitConversionFactor: the only option is 'Force', true.")
        force = bool(_m._scalar(args[1]))
    u, v = [_unit_argument(x, "unitConversionFactor") for x in (a, b)]
    if _dimension(u) == _dimension(v):
        return scalar(times_factor(ONE, factor(u, v)))
    if not force:
        raise _err("Incompatible units.")
    c, w = lean(ONE, times(u, power(v, -1)))
    w2, f = in_system(w, "SI", "base")
    return scalar(times_factor(c, f) * expression(w2))


@bi("separateUnits")
def separateUnits_(nargout, x):
    """[data, units] = separateUnits(x): x without its units, and the units; terms in different units of one dimension
    are converted to one"""
    es, shape = elements(x, "separateUnits")
    data, units = [], []
    for e in es:
        if type(e) is Rel:
            l, r = _one_dimension(e.l), _one_dimension(e.r)
            both = _common(l, r)
            if both is None:
                raise _different(e.l, e.r)
            l, r, u = both
            data.append(Rel(e.op, *[_coefficients(s)[0][0] for s in (l, r)]))
        else:
            ts = _one_dimension(e)
            u = ts[0][1]
            data.append(_coefficients(ts)[0][0] if _depends(e) else e)
        units.append(expression(u))
    d = Sym(data, shape)
    return d if nargout < 2 else [d, Sym(units, shape)]


def _one_dimension(e):
    """the one term of e, in its own units if it has only one; an error where e adds things of different dimensions"""
    ts = terms(e)
    if len(ts) > 1:
        ts = unified(ts)
    if len(ts) > 1:
        raise _different(*[built([t]) for t in ts[:2]])
    if _depends(ts[0][0]):
        raise _err("separateUnits: the units %s are inside a function or a power and don't cancel there." % ", ".join("[%s]" % n for n in sorted(units_in(ts[0][0]))))
    return ts


def _measures(e):
    u = {n: x for _, v in unified(terms(e))[:1] for n, x in v.items()}
    return "%s (%s)" % (units_text(sorted(u.items())) or "a number", unit(u).dimension_text().replace("_", " ") if u else "no unit")


def _different(a, b):
    if mixed_scales(u for e in (a, b) for _, u in terms(e)):
        return _mixed_error("separateUnits")
    return _err("separateUnits: the terms have different dimensions, %s and %s." % (_measures(a), _measures(b)))


# ------------------------------------------------------------------ checking


class _Check:
    """what checkUnits finds: compatible, consistent"""

    def __init__(self):
        self.compatible = self.consistent = True

    def alike(self, vs):
        """the dimension and size of things added or compared; None is 0, which fits everything"""
        vs = [v for v in vs if v is not None]
        for v in vs[1:]:
            if v[0] != vs[0][0]:
                self.compatible = self.consistent = False
            elif v[1] != vs[0][1]:
                self.consistent = False
        return vs[0] if vs else None

    def number(self, e):
        """an exponent or an argument of a function: it must have no dimension (an angle is a number there)"""
        v = self.look(e)
        if v is not None and set(v[0]) - {"A", "S"}:
            self.compatible = self.consistent = False
        elif v is not None and v[1] != 1 and v[0] == {}:
            self.consistent = False

    def look(self, e):
        """(dimension, size) of an expression"""
        if not _depends(e):
            return None if e._s == ZERO._s else ({}, Factor())
        k, ops = parts(e)
        if k == "symbol":
            u = unit({name_of(e)[1:-1]: Fraction(1)})
            return u.dimension, u.si
        if k == "sum":
            return self.alike([self.look(o) for o in ops])
        if k == "product":
            d, f = {}, Factor()
            for o in ops:
                v = self.look(o)
                if v is not None:
                    d, f = _added(d, v[0]), f * v[1]
            self.same_kind(ops)
            return d, f
        if k == "power":
            x = rational(ops[1])
            v = self.look(ops[0])
            if x is not None:
                return v if v is None else ({n: y * x for n, y in v[0].items()}, v[1] ** x)
            self.number(ops[1])
            if v is not None and v[0]:
                self.compatible = self.consistent = False
            return {}, Factor()
        if k in ("abs", "conjugate", "real_part", "imag_part"):
            return self.look(ops[0])
        for o in ops:
            self.number(o)
        return {}, Factor()

    def same_kind(self, ops):
        """units of one dimension in one product must have one size"""
        found = {}
        for o in ops:
            k, two = parts(o)
            n = name_of(two[0] if k == "power" else o)
            if n is not None and n[:1] == "[":
                u = unit({n[1:-1]: Fraction(1)})
                if u.dimension and found.setdefault(tuple(sorted(u.dimension.items())), u.si) != u.si:
                    self.consistent = False


def _added(a, b):
    out = dict(a)
    for k, x in b.items():
        out[k] = out.get(k, 0) + x
    return {k: x for k, x in out.items() if x}


@bs("checkUnits")
def checkUnits_(x, what=None):
    """checkUnits(x): a structure with Consistent and Compatible for each element; checkUnits(x, 'Compatible'),
    checkUnits(x, 'Consistent'): one of them.  Symbolic variables have no dimension"""
    es, shape = elements(x, "checkUnits")
    found = []
    for e in es:
        c = _Check()
        if type(e) is Rel:
            c.alike([c.look(e.l), c.look(e.r)])
        else:
            c.look(e)
        found.append(c)

    def field(name):
        return _m._box(_m.np.array([getattr(c, name) for c in found], dtype=bool).reshape(_m._stored(shape)))
    if what is None:
        return _m.Struct([{"Consistent": field("consistent"), "Compatible": field("compatible")}], (1, 1), ["Consistent", "Compatible"])
    w = _text(what).lower() if _istext(what) else ""
    if w not in ("compatible", "consistent"):
        raise _err("checkUnits: the check must be 'Compatible' or 'Consistent'.")
    return field(w)


# ------------------------------------------------------------------ units of one's own


@bs("newUnit")
def newUnit_(name, definition):
    """newUnit(name, definition): a unit of one's own, also u.name: newUnit('workday', 8*u.hour)"""
    N = names()
    if not _istext(name) or not _valid_name(_text(name)):
        raise _err("newUnit: the name must be a valid variable name.")
    n = _text(name)
    if n not in N.own and (N.canonical(n) is not None or n in OPEN):
        raise _err("newUnit: '%s' is a predefined unit, or another name of one, and can't be redefined." % n)
    ts = terms(one(definition, "newUnit", "the definition"))
    c, u = ts[0]
    q, pi = _number_and_pi(c)
    if len(ts) != 1 or q is None or q <= 0:
        raise _err("newUnit: the definition must be a positive number times units.")
    if unit(u).scales() and len(u) == 1 and list(u.values()) == [1] and (q != 1 or pi):
        raise _err("newUnit: a multiple of %s, whose scale has a zero of its own, is not a scale: use a multiple of u.K or u.Rankine." % text(expression(u)))
    # (the definition in lib/_units' words, with MATLAB's names)
    t = str(q) + " pi" * bool(pi) + ("^(%s)" % pi if pi else "")
    for v, e in u.items():
        t += " * %s^(%s)" % (v, e)
    if n in N.own:
        if N.own[n] != t:
            raise _err("newUnit: the unit '%s' exists already, with another definition: remove it first, with removeUnit." % n)
        return scalar(symbol("[%s]" % n))
    N.own[n] = t
    try:
        N.define(n, t)
    except UnitError as e:
        del N.own[n]
        raise _err("newUnit: %s." % e)
    return scalar(symbol("[%s]" % n))


def _number_and_pi(c):
    """(q, k) with c = q*pi^k, or (None, 0)"""
    q, k = Fraction(1), Fraction(0)
    kind, ops = parts(c)
    for o in ops if kind == "product" else [c]:
        r = rational(o)
        kd, two = parts(o)
        if r is not None:
            q *= r
        elif str(o) == "pi":
            k += 1
        elif kd == "power" and str(two[0]) == "pi" and rational(two[1]) is not None:
            k += rational(two[1])
        else:
            return None, 0
    return q, k


@bs("removeUnit")
def removeUnit_(units):
    """removeUnit(u.name): takes back units that newUnit made"""
    N = names()
    es = elements(units, "removeUnit")[0]
    ns = []
    for e in es:
        n = (name_of(e) or "")[1:-1]
        if n not in N.own:
            raise _err("removeUnit: %s is not a unit made with newUnit; the predefined units can't be removed." % text(e))
        ns.append(n)
    for n in ns:
        users = [m for m, t in N.own.items() if m not in ns and n in t.replace("^", " ").split()]
        if users:
            raise _err("removeUnit: the unit %s is in the definition of %s: remove that first." % (n, users[0]))
    for n in ns:
        N.remove(n)
        del N.own[n]


# ------------------------------------------------------------------ unitInfo


def _spoken(q):
    """AbsorbedDose as words: absorbed dose"""
    return "".join(" " + c.lower() if c.isupper() and i else c.lower() for i, c in enumerate(q))


def _described(n):
    N = names()
    p, b = N.split(n)
    return next((x for x, y in PREFIX_NAMES.items() if y == p), "") + N.words.get(b, b)


def _quantity(u):
    """the name of what a unit measures, or None"""
    N = names()
    if len(u) == 1:
        (n, e), = u.items()
        b = N.split(n)[1]
        if e == 1 and b in N.quantity:
            return N.quantity[b]
    d = _dimension(u)
    for q, ns in N.members.items():
        if d and _dimension({ns[0]: Fraction(1)}) == d:
            return q
    return None


_POWERS = {1: "", 2: "square ", 3: "cubic "}


def _said(u):
    """a product of units in words: meter per square second"""
    def words(items):
        return " ".join("%s%s" % (_POWERS[e], _described(n)) if e in _POWERS else "%s to the power %s" % (_described(n), e) for n, e in items)
    us = sorted(u.items())
    up, down = [(n, e) for n, e in us if e > 0], [(n, -e) for n, e in us if e < 0]
    return (words(up) + " " if up else "") + ("per " + " per ".join(words([t]) for t in down) if down else "")


@bi("unitInfo")
def unitInfo_(nargout, x=None):
    """unitInfo(unit): what a unit measures; unitInfo('Length'): the units of that dimension; unitInfo: the dimensions"""
    N = names()
    if x is None:
        qs = sorted(N.members)
        if nargout:
            return _m._strarr(qs, (len(qs), 1))
        _m._write("\n".join('    "%s"' % q for q in qs) + "\n\n")
        return NOVAL
    q = next((k for k in N.members if _istext(x) and k.lower() == _text(x).lower()), None)
    if q is not None:
        ns = sorted(N.members[q], key=lambda n: (n.lower(), n))
        if nargout:
            return Sym([symbol("[%s]" % n) for n in ns], (len(ns), 1))
        w = max(len(n) for n in ns)
        _m._write("All units of dimension '%s':\n\n" % q + "\n".join("%s - %s%s" % (n.ljust(w), N.words[n], " ['SI']" if n in N.si else "") for n in ns)
                  + "\n\nGet the base SI units of any unit above by calling rewrite(<unit>,'SI').\nSI units accept all SI prefixes.\n\n")
        return NOVAL
    try:
        u = _unit_argument(x, "unitInfo")
    except _m.MatlabError:
        if nargout:
            return Str("")
        raise
    q = _quantity(u)
    if nargout:
        return Str(q or "")
    si = all(N.split(n)[1] in N.si for n in u)
    own = list(u)[0] if len(u) == 1 and list(u)[0] in N.own else None
    said = "%s - a unit made with newUnit, %s" % (own, N.own[own]) if own else _said(u).strip() or "1"
    _m._write("%s%s%s\n\n" % (said, " - a physical unit of %s." % _spoken(q) if q else ".", " ['SI']" if si and u and not own else ""))
    if q:
        _m._write("Get all units for measuring '%s' by calling unitInfo('%s').\n\n" % (q, q))
    if si and u and not own:
        _m._write("SI units accept all SI prefixes.\n\n")
    return NOVAL
