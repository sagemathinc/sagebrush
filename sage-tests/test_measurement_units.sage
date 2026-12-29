# units of measurement: the examples of Sage's manual page, and what a person does with them next
U = sage.symbolic.units
def refused(f):
    try:
        print("not refused:", f())
    except Exception as e:
        print(type(e).__name__ + ":", e)

print(units.length.meter)
s = units.length.meter
print(s^2, s + var('x'))
t = units.mass.gram*units.length.centimeter/units.time.second^2
print(t.convert(units.mass.pound*units.length.foot/units.time.hour^2))
print(t.convert(units.force.newton), t.convert())
refused(lambda: t.convert(units.charge.coulomb))
s = 68*units.temperature.fahrenheit
print(s.convert(units.temperature.celsius), s.convert())
wrong = 50*units.temperature.celsius*units.length.foot
refused(lambda: wrong.convert())
acre = units.area.acre
print(type(acre), units.power)
print(U.base_units(units.length.foot), U.base_units(units.length.meter), U.base_units(units.force.newton), U.base_units(units.volume.liter), U.base_units(var('x')))
print(U.convert(units.length.foot, None), U.convert(units.mass.kilogram, units.mass.pound))
refused(lambda: U.convert(units.mass.kilogram, units.length.foot))
refused(lambda: U.convert(units.length.meter^2, units.length.foot))
print(U.convert(units.length.foot/units.time.second^2, units.acceleration.galileo))
print(U.convert(units.mass.kilogram*units.length.meter/units.time.second^2, units.force.newton))
print(U.convert(units.length.foot^3, units.area.acre*units.length.inch), U.convert(units.charge.coulomb, units.current.ampere*units.time.second))
psi = U.convert(units.pressure.pascal*units.si_prefixes.kilo, units.pressure.pounds_per_square_inch)
print(psi, psi*1.0)
print(U.convert(cos(50)*units.angles.radian, units.angles.degree))
print(U.convert(cos(30)*units.angles.radian, units.angles.degree).polynomial(RR))
print(U.convert(50*units.length.light_year/units.time.year, units.length.foot/units.time.second))
print(U.convert(50*x*units.area.square_meter, units.area.acre))
t = 32*units.temperature.fahrenheit
print(t.convert(units.temperature.celsius), t.convert(units.temperature.kelvin), t.convert())
refused(lambda: t.convert(units.length.foot))
refused(lambda: (units.length.meter*units.temperature.fahrenheit).convert())
print(U.convert_temperature(37*units.temperature.celsius, units.temperature.fahrenheit), 493/5.0)
print(U.evalunitdict())
print(U.is_unit(1), U.is_unit(units.length.meter), U.is_unit(units.length.meter^2), U.is_unit(var('meter')))
print(U.str_to_unit('acre'), type(U.str_to_unit('acre')))
print(U.unit_derivations_expr('volume'), U.unit_derivations_expr('electric_potential'))
refused(lambda: U.unit_derivations_expr('invalid'))
print(repr(U.unitdocs('amu')))
refused(lambda: U.unitdocs('earth'))
print(U.vars_in_str('mass/(length*time)'))

# as symbolic variables: sums, products, solve, diff, integrate, LaTeX
foot = units.length.foot; inch = units.length.inch; meter = units.length.meter; second = units.time.second
print((foot + inch).convert(), (foot + inch).convert(inch), (foot + second).convert(), foot + 3*foot)
refused(lambda: (foot + second).convert(inch))
s = solve(foot*x == 3*meter, x)
print(s[0], s[0].rhs().convert())
print((x*foot).convert(foot + inch), (foot^x).convert(meter^x), (foot^0.7567).convert(meter^0.7567), U.base_units('foot'))
print((pi*foot).convert(foot), (2*pi*foot).convert(foot), (x^2*foot/second).convert(foot/second), (var('a')*foot).convert(foot), (x*foot*second).convert(foot*second))
print((foot/pi).convert(foot), (2*x/second).convert(1/second), (-foot/second).convert(foot/second), latex((x*foot).convert(foot + inch)))
print(diff(x^2*meter, x), integrate(x*meter, x), (foot^2 - inch^2).factor())
print(latex(foot.convert()), latex((foot^3).convert(acre*inch)))
import pickle
from copy import copy, deepcopy
t = (foot^3).convert(acre*inch)
print([(repr(copy(q)), repr(deepcopy([q])[0]), repr(pickle.loads(pickle.dumps(q))), bool(copy(q) == q)) for q in (t, 20*units.temperature.celsius, foot, (foot/second).convert(meter/second))])
print(vector([foot, 2*inch]), bool(foot.convert(inch) == 12*inch), hash(meter) == hash(var('meter')))

# exact stays exact, a decimal keeps its precision, a number times a converted quantity
print((1/3*foot).convert(), (3.5*foot).convert(inch), (RealField(100)(1/3)*foot).convert(), (RDF(1/3)*foot).convert(), (I*foot).convert())
a = (foot^3).convert(acre*inch)
print(a*2, a/2, -a, a*2.0, a + 0, a + a, a^2)
print((sqrt(2)*foot).convert(inch), (pi*foot).convert(inch), (foot/pi).convert(inch), ((x + 1)*foot).convert(inch), ((x + 1)*foot).convert())
print((x*foot^3).convert(acre*inch), units.power.watt.convert(units.energy.joule/second), foot.convert(2*meter), (1/foot).convert(1/inch))
print((units.power.watt*units.time.hour).convert(units.energy.btu), units.information.byte.convert(units.information.bit), units.unit_multipliers.dozen.convert())
print((foot*units.si_prefixes.kilo).convert(units.si_prefixes.mega*meter), units.angles.degree.convert(), units.frequency.hertz.convert(units.radiation.becquerel))
refused(lambda: units.solid_angle.steradian.convert(units.angles.radian^2))
refused(lambda: units.magnetomotive_force.ampere_turn.convert(units.current.ampere))

# every pair of temperature scales
scales = [units.temperature.kelvin, units.temperature.celsius, units.temperature.fahrenheit, units.temperature.rankine]
for u in scales:
    print([(20*u).convert(v) for v in scales])
print((20.5*units.temperature.celsius).convert(units.temperature.fahrenheit), (1/3*units.temperature.celsius).convert())
refused(lambda: (units.temperature.celsius - units.temperature.kelvin).convert())
refused(lambda: (units.energy.joule/units.temperature.celsius).convert())

# the size of every unit, name by name, but for those whose value differs (test_measurement_units_deviations) and the four
# prefixes of 2022, which Sage 10.10 lacks; the candela is candle in Sage
other = """amu atomic_mass_unit dalton solar_mass slug geepound elementary_charge faraday electron_volt ev rydberg elementary_entity
bohr_magneton nuclear_magneton astronomical_unit parsec x_unit inch_mercury millimeter_mercury mmhg gravity roentgen rontgen
hefnerkerze sidereal_year tropical_year sidereal_day sidereal_second drachma mina obol talent quecto quetta ronna ronto""".split()
for kind in sorted(str(units).partition(": ")[2].split()):
    if kind != "temperature":
        k = getattr(units, kind)
        print(kind, [(n, str(getattr(k, n).convert()).replace("candela", "candle")) for n in sorted(str(k).partition(": ")[2].split()) if n not in other and n != "1/second"])
