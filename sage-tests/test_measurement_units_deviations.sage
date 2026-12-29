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
show("no such unit", lambda: units.length.metre)
show("another kind's", lambda: units.length.mole)
show("no such kind", lambda: units.lenght)
