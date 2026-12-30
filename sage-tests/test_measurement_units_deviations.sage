# units of measurement, where Sagebrush's answer is not Sage's: test_measurement_units_deviations.deviations.md
def show(label, f):
    try:
        print(label + ":", f())
    except Exception as e:
        print(label + ": " + type(e).__name__ + ":", e)

# sizes: today's values of measured constants, and definitions that are exact
for kind, names in (("mass", "amu solar_mass slug"), ("charge", "elementary_charge faraday"), ("energy", "electron_volt rydberg"),
                    ("amount_of_substance", "elementary_entity"), ("magnetic_moment", "bohr_magneton nuclear_magneton"),
                    ("length", "astronomical_unit parsec x_unit"), ("pressure", "inch_mercury millimeter_mercury"),
                    ("acceleration", "gravity"), ("radiation_ionizing", "roentgen"), ("luminous_intensity", "hefnerkerze candle"),
                    ("time", "sidereal_year tropical_year sidereal_day sidereal_second"), ("mass", "drachma mina obol talent")):
    for n in names.split():
        show(n, lambda: getattr(getattr(units, kind), n).convert())

# temperatures: 0 degrees keep their scale, compounds of kelvin and rankine convert, a compound of celsius is refused
K, C, F, R = units.temperature.kelvin, units.temperature.celsius, units.temperature.fahrenheit, units.temperature.rankine
joule, foot, meter = units.energy.joule, units.length.foot, units.length.meter
show("0 C", lambda: (0*C).convert())
show("32 F in C in K", lambda: (32*F).convert(C).convert(K))
show("0 in F", lambda: SR(0).convert(F))
show("J/K", lambda: (joule/K).convert())
show("J/K in cal/R", lambda: (joule/K).convert(units.energy.calorie/R))
show("K^2 in m", lambda: (K^2).convert(K))
show("C^2", lambda: (C^2).convert())
show("x C", lambda: (x*C).convert())
show("K in foot", lambda: K.convert(foot))
show("K in 2 R", lambda: K.convert(2*R))

# powers, variables, and what is asked for
show("sqrt(acre)", lambda: sqrt(units.area.acre).convert())
show("sqrt(acre) in foot", lambda: sqrt(units.area.acre).convert(foot))
show("m/ft in 1", lambda: (meter/foot).convert(SR(1)))
show("m/ft in 1, an integer", lambda: (meter/foot).convert(1))
show("0 in foot", lambda: SR(0).convert(foot))
show("a relation", lambda: (meter == foot).convert(units.length.inch))
show("an integer in foot", lambda: sage.symbolic.units.convert(3, foot))
show("a string", lambda: meter.convert('foot'))
show("amu in dalton", lambda: units.mass.amu.convert(units.mass.dalton))
show("lumen", lambda: units.luminous_flux.lumen.convert())
show("3 (12 cos(1)) inch", lambda: 3*(cos(1)*foot).convert(units.length.inch))
m, a = units.mass.dalton, units.mass.amu
show("dalton/amu", lambda: (m/a).convert())
show("dalton/amu - 1 + 1e-20", lambda: (m/a + 1/10^20 - 1).convert())
show("dalton^12/amu^12", lambda: (m^12/a^12).convert())
show("solve", lambda: solve(foot*x == 3*meter, x))
show("0 C in K in C in K", lambda: (0*C).convert(K).convert(C).convert())
show("0 C, a rational 0", lambda: (QQ(0)*C).convert())
show("k/2 C in F", lambda: [(k/2*C).convert(F) for k in range(-1, 2)])
show("0 K in 2 R", lambda: (0*K).convert(2*R))
show("0 K in m", lambda: (0*K).convert(meter))
show("0 C, a symbolic 0", lambda: (SR(0)*C).convert())
show("0 C foot in K", lambda: (0*C*foot).convert(K))
show("0 in K", lambda: SR(0).convert(K))
show("sqrt((x + 1) acre) in foot", lambda: sqrt((x + 1)*units.area.acre).convert(foot))
show("20 K in C^2/K", lambda: (20*K).convert(C^2/K))
show("C (K + 1) - C K", lambda: (C*(K + 1) - C*K).convert())
show("20 C in 2 K", lambda: (20*C).convert(2*K))
show("foot in 0", lambda: foot.convert(SR(0)))
show("foot^x in (2 m)^x", lambda: (foot^x).convert((2*meter)^x))
show("(x + 1)^2 foot in inch", lambda: ((x + 1)^2*foot).convert(units.length.inch))
dozen = units.unit_multipliers.dozen
show("dozen^x foot in inch", lambda: (dozen^x*foot).convert(units.length.inch))
show("dozen^foot m in foot", lambda: (dozen^foot*meter).convert(foot))
show("dalton^x in amu^x", lambda: (m^x).convert(a^x))
show("acre^x in (foot^2)^x", lambda: (units.area.acre^x).convert((foot^2)^x))
show("(dalton/amu + foot) s", lambda: ((m/a + foot)*units.time.second).convert())
import pickle
from copy import copy, deepcopy
show("a copy of 0 C", lambda: (copy(0*C), copy(0*C).convert()))
show("a deep copy of [0 C, 20 C]", lambda: [t.convert() for t in deepcopy([0*C, 20*C])])
show("0 C out of a pickle", lambda: pickle.loads(pickle.dumps(0*C)).convert())
show("a deep copy of 32 F in C", lambda: deepcopy((32*F).convert(C)).convert())
show("20 C - 20 C", lambda: (20*C - 20*C).convert())
show("(-3 foot)^x", lambda: ((-3*foot)^x).convert(meter^x))
show("2 (2 pi foot)", lambda: 2*(2*pi*foot).convert(foot))
show("3 m^0.5", lambda: (3*meter^0.5).convert())
show("1000 m^0.5 in m^0.5", lambda: (units.si_prefixes.kilo*meter^0.5).convert(meter^0.5))
show("foot^2.0", lambda: (foot^2.0).convert())
show("foot^0.5 in m^0.5", lambda: (foot^0.5).convert(meter^0.5))
show("foot^x foot^0.5", lambda: (foot^x*foot^0.5).convert(meter^x*meter^0.5))
cal, btu, second = units.energy.calorie, units.energy.btu, units.time.second
show("foot^0.5 + 3 minute", lambda: (foot^0.5 + 3*units.time.minute).convert())
show("foot^0.7567 inch^0.2433", lambda: (foot^0.7567*units.length.inch^0.2433).convert())
show("foot^0.7567 inch^0.2433/m", lambda: (foot^0.7567*units.length.inch^0.2433/meter).convert())
show("cal^(1/3) cal^0.5 in btu^(1/3) J^0.5", lambda: (cal^(1/3)*cal^0.5).convert(btu^(1/3)*joule^0.5))
show("foot^0.1 foot^0.2 in m^0.3", lambda: (foot^0.1*foot^0.2).convert(meter^0.3))
show("foot^1.1/foot in m^0.1", lambda: (foot^1.1/foot).convert(meter^0.1))
show("foot^(1/3) foot^0.5 + m^(5/6)", lambda: (foot^(1/3)*foot^0.5 + meter^(5/6)).convert(meter^(5/6)))
for name, e, t in (("cal^0.8333 in btu^(1/3) J^0.5", cal^0.8333, btu^(1/3)*joule^0.5), ("cal^(5/6) in J^0.8333333333333", cal^(5/6), joule^0.8333333333333),
                   ("foot s^(1/10^16) m^0.5 in m^1.5", foot*second^(1/10^16)*meter^0.5, meter^1.5), ("foot^(1/3 + 1/10^16) in m^(1/3)", foot^(1/3 + 1/10^16), meter^(1/3))):
    show(name, lambda: e.convert(t))
show("dalton^20", lambda: (m^20).convert())
show("the meter's text", lambda: sage.symbolic.units.unitdocs('meter'))
show("the dyne's text", lambda: units.force.dyne.__doc__)
show("sqrt(foot) in m^0.5", lambda: sqrt(foot).convert(meter^0.5))
show("foot^2 in foot^2.0 + inch^2.0", lambda: (foot^2).convert(foot^2.0 + units.length.inch^2.0))
show("fahrenheit's text", lambda: sage.symbolic.units.unitdocs('fahrenheit'))
show("no such unit", lambda: units.length.metre)
show("another kind's", lambda: units.length.mole)
show("no such kind", lambda: units.lenght)
