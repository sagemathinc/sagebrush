"""Sage's units of measurement: units.length.meter and the rest, .convert(), temperatures (design/units.md).

The units are symbolic variables; their sizes come from the table that all of Sagebrush's languages share, lib/_units.
This module is only loaded when `units` or .convert() is first used, and the table with the first unit.  Written from
Sage's reference manual (Symbolic Calculus, "Units of measurement") and from what Sage 10.10 prints.
"""

from fractions import Fraction

from _parents import _is_expression
from _sage_expr import SR, Expression, _check_var_names, _one, _py_number, _relop, _sym_s, pi

__all__ = ["UnitExpression", "Units", "units", "base_units", "convert", "convert_temperature", "evalunitdict", "is_unit",
           "str_to_unit", "unit_derivations_expr", "unitdocs", "vars_in_str"]

# kind: Sage's names, each a unit of lib/_units/table.py or, after "=", one of another name there or an expression
# ("1000,meter" is 1000 meter)
_NAMES = """
acceleration: gal=galileo galileo gravity=standard_gravity
amount_of_substance: elementary_entity mole
angles: arc_minute arc_second degree grade=gon quadrant=right_angle radian right_angle
area: acre are barn hectare rood section square_chain square_meter township
capacitance: abfarad farad statfarad
charge: abcoulomb coulomb elementary_charge faraday franklin=statcoulomb statcoulomb
conductance: abmho mho=siemens siemens
current: abampere amp=ampere ampere biot statampere
electric_potential: abvolt statvolt volt
energy: british_thermal_unit=btu_it btu=btu_it calorie=calorie_it electron_volt=electronvolt erg ev=electronvolt joule rydberg therm=therm_btu
fiber_linear_mass_density: denier tex
force: dyne gram_weight=gram_force kilogram_force kilogram_weight=kilogram_force newton pound_force pound_weight=pound_force poundal ton_force
frequency: hertz
illuminance: foot_candle lux phot
inductance: abhenry henry stathenry
information: bit byte nibble
information_rate: baud=bit_per_second
inverse_length: diopter kayser
length: angstrom astronomical_unit bolt cable_international cable_us caliber centimeter=1/100,meter chain cicero cubit didot dtp_point=point_computer ell fathom feet=foot fermi foot furlong hand inch kilometer=1000,meter league light_year link meter micron mil mile millimeter=1/1000,meter nautical_mile parsec perch=rod pica=pica_computer pole=rod rod rope skein stadion stadium statute_mile=mile survey_foot survey_mile x_unit=x_unit_mo yard
luminance: apostilb lambert nit stilb
luminous_energy: lumerg=talbot talbot
luminous_flux: lumen
luminous_intensity: candela candle=candela hefnerkerze
magnetic_field: gauss tesla
magnetic_flux: maxwell weber
magnetic_intensity: oersted
magnetic_moment: bohr_magneton nuclear_magneton
magnetomotive_force: ampere_turn gilbert
mass: amu=dalton assay_ton atomic_mass_unit=dalton avoirdupois_ounce=ounce avoirdupois_pound=pound bale carat cental=hundredweight_short dalton drachma geepound=slug grain gram gross_hundredweight=hundredweight_long hundredweight=hundredweight_long kilogram libra long_ton=ton_long metric_ton=tonne mina net_hundredweight=hundredweight_short obol ounce ounce_troy pennyweight pondus pound pound_troy quintal shekel short_hundredweight=hundredweight_short short_ton=ton_short slug solar_mass stone talent ton=ton_short tonne wey
power: cheval_vapeur=horsepower_metric horsepower watt
pressure: atmosphere bar barye inch_mercury millimeter_mercury mmhg=millimeter_mercury pa=pascal pascal pounds_per_square_inch=psi psi torr
radiation: becquerel curie rutherford
radiation_absorbed: gray rad=rad_dose
radiation_ionizing: roentgen rontgen=roentgen
resistance: abohm ohm statohm
si_prefixes: atto=1e-18 centi=1/100 deca=10 deci=1/10 exa=1e18 femto=1e-15 giga=1e9 hecto=100 kilo=1000 mega=1e6 micro=1e-6 milli=1/1000 nano=1e-9 peta=1e15 pico=1e-12 quecto=1e-30 quetta=1e30 ronna=1e27 ronto=1e-27 tera=1e12 yocto=1e-24 yotta=1e24 zepto=1e-21 zetta=1e21
solid_angle: steradian
temperature: celsius=degree_celsius centigrade=degree_celsius fahrenheit=degree_fahrenheit kelvin rankine=degree_rankine
time: century day decade fortnight hour millenium=millennium minute month=month_365 second sidereal_day sidereal_second sidereal_year=year_sidereal tropical_year=year_tropical week year=year_365
unit_multipliers: bakers_dozen dozen gross percent
velocity: knot
viscosity_absolute: poise reyn
viscosity_kinematic: stokes
viscosity_other: rhes=rhe
volume: bag=bag_bushels barrel board_foot bucket bushel butt cord cubic_meter cup ephah fifth firkin=firkin_imperial fluid_dram fluid_ounce gallon gill hogshead imperial_gallon imperial_pint jeroboam jigger liter magnum minim noggin=gill omer peck pint pony puncheon quart register_ton seam shot stere=cubic_meter tablespoon teaspoon tun uk_gallon=imperial_gallon uk_pint=imperial_pint wine_bottle
"""


def _tables():
    """({kind: {name: definition}}, the core's Units with every name), made at the first use."""
    if not _made:
        kinds, every = {}, {}
        for line in _NAMES.strip().split("\n"):
            kind, _, rest = line.partition(": ")
            kinds[kind] = {}
            for word in rest.split():
                name, _, text = word.partition("=")
                every[name] = kinds[kind][name] = text.replace(",", " ") or name
        _made.append((kinds, every))
    return _made[0]


_made = []
_core = []


def _units():
    if not _core:
        from _units import Units
        _core.append(Units(_tables()[1], plain=False, prefixes=False))
    return _core[0]


class UnitExpression(Expression):
    """A unit of measurement, as a symbolic variable; its help text says what it is.

    EXAMPLES::

        sage: acre = units.area.acre; acre, type(acre)
        (acre, <class 'sage.symbolic.units.UnitExpression'>)
        sage: print(units.force.dyne.__doc__)
        Unit of force.
        Equal to 1/100000*kilogram*meter/second^2.
        Source: NIST SP 811 (2008), appendix B.8.
        sage: acre.convert(units.length.mile^2)
        1/640*mile^2
    """

    def __reduce__(self):
        return (str_to_unit, (str(self),))

    def _bin(self, op, other, rev=False):
        # (0 degrees is a temperature, 273.15 kelvin: it keeps its scale, where 0 feet are 0)
        r = super()._bin(op, other, rev)
        if op == "mul" and _is_zero(r) and str(self) in _TEMPERATURES:
            return _Zero(str(self), r)
        return r

    def __rmul__(self, other):
        # (its own, so that Python asks the unit first in SR(0)*celsius)
        return self._bin("mul", other, True)


UnitExpression.__module__ = "sage.symbolic.units"
UnitExpression._defined_in = "_sage_units"
_TEMPERATURES = ("kelvin", "celsius", "centigrade", "fahrenheit", "rankine")


def _is_zero(r):
    return _is_expression(r) and r.is_numeric() and r.is_zero()


class _Zero(Expression):
    """0 on a scale of temperature: prints and counts as 0, and .convert() knows its scale."""

    def __init__(self, scale, value=0):
        Expression.__init__(self, SR(value)._s)
        self._scale = scale

    def __reduce__(self):
        return (_zero, (self._scale, self._s))

    def _bin(self, op, other, rev=False):
        r = super()._bin(op, other, rev)
        # (0 degrees times or divided by a number; not times a unit)
        if (op == "mul" or op == "div" and not rev) and _is_zero(r) and not (_is_expression(other) and not other.is_numeric()):
            return _Zero(self._scale, r)
        return r


class _Converted(Expression):
    """coefficient*(target), what .convert(target) gives; its value is the plain product.

    How it is written is our own rule.  A number comes first: 1/3630*(acre*inch); 1 is left out, and -1 is a sign.  If
    neither factor is a product or a sum, it is the plain product as every expression is written: foot/pi.  Else the unit
    comes first and the other factor after it, each in parentheses only where it is itself a product or a sum:
    degree*(180*cos(50)/pi), (foot/second)*x^2.

    A number times a converted quantity keeps its form (so does the quantity divided by a number); every other operation
    gives the plain product."""

    def __init__(self, c, target):
        Expression.__init__(self, (c * target)._s)
        self._c, self._target = c, target

    def __reduce__(self):
        return (_converted, (self._c, self._target))

    def _bin(self, op, other, rev=False):
        r = super()._bin(op, other, rev)
        if (op == "mul" or op == "div" and not rev) and _is_expression(r):
            k = SR(other)
            if k.is_numeric() and not _is_zero(r):
                c = Expression(self._c._s)
                return _shown(c * k if op == "mul" else c / k, self._target)
        return r

    def __rmul__(self, other):
        # (its own, so that Python asks the quantity first in SR(2)*q)
        return self._bin("mul", other, True)

    def __neg__(self):
        return self * -1

    def _written(self, text, times, thin, sum_left, sum_right, left, right):
        c, t = self._c, self._target

        def held(e):
            tag = e._op()[0]
            return left + text(e) + right if tag == "mul" else sum_left + text(e) + sum_right if tag == "add" else text(e)

        if c.is_numeric():
            ct = text(c)
            if c._s == _ONE._s:
                return held(t)
            if ct == "-1":
                return "-" + held(t)
            return (left + ct + right if "+" in ct or " - " in ct else ct) + thin + held(t)
        if all(e._op()[0] not in ("mul", "add") for e in (c, t)):
            return text(c * t)
        return held(t) + times + held(c)

    def __repr__(self):
        return self._written(repr, "*", "*", "(", ")", "(", ")")

    __str__ = __repr__

    def _latex_(self):
        return self._written(lambda e: e._latex_(), " ", " \\, ", "{\\left(", "\\right)}", "\\left(", "\\right)")


for _c in (_Zero, _Converted):
    _c.__name__ = _c.__qualname__ = "Expression"
    _c.__module__ = "sage.symbolic.expression"
_ONE = Expression("n1/1;")   # (SR(1), which would load more at this module's start)


def _zero(scale, s):
    # (s is the engine's text of the 0: SR(s) would read it as typed input)
    return _Zero(scale, Expression(s))


def _converted(c, target):
    return _Converted(c, target)


def _shown(c, target):
    """c of target, a product written as _Converted says."""
    held = target._op()[0] in ("mul", "add")
    if c._s == _ONE._s and not held:
        return target
    if not held and c.is_numeric() or not target._names():
        return c * target
    return _Converted(c, target)


# ------------------------------------------------------------------ sizes

def _number(f, decimal=False):
    """A Factor of the core as an expression: exact, or its nearest decimal where a measured constant is in it or the
    answer is to be a decimal."""
    if not f.exact or decimal:
        from sage_all import QQ, RR
        try:
            v = float(f)
        except OverflowError:
            v = 0.0
        # (dalton^20 is past the doubles, not past RR)
        return SR(RR(v) if abs(v) > 1e-300 else RR(QQ(f.approx())))
    e = _rational(f.q) if f.n == 1 else _ONE
    if f.n != 1:
        # (without computing q, which has 60000 digits for ft^(1234/10001))
        for b, x in f.powers():
            e = e * _rational(b) ** _rational(x)
        e = -e if f.sign < 0 else e
    return e * SR(pi) ** _rational(f.constants["pi"]) if f.constants else e


def _rational(q):
    from sage_all import QQ
    return SR(QQ(q))


def _product(items, decimal=False):
    e = _ONE
    for name, x in items:
        if decimal and x.denominator != 1:
            from sage_all import RR
            x = SR(RR(float(x)))
        else:
            x = _rational(x)
        e = e * SR.var(name) ** x
    return e


def _base(u, decimal=False):
    """The product of base units a unit of the core is a multiple of (decimal: with decimal exponents).  (Sage's base unit of magnetomotive force is the
    ampere_turn, and the candela is one here, not its older name, candle.)"""
    d = {name: x for name, _, x in u.base()[1].items}
    turns = d.pop("turn_of_wire", 0)
    if turns:
        d["ampere"] = d.get("ampere", 0) - turns
        d["ampere_turn"] = turns
    return _product(d.items(), decimal)


class _Mixed(Exception):
    """An expression that is not a number of units: a sum of different kinds, sin(meter)."""


def _exponent(p):
    """An exponent as a Fraction (0.7567 is 7567/10000), or None for a symbolic one."""
    x = _py_number(p._s)
    if isinstance(x, (int, Fraction)):
        return Fraction(x)
    if x is None or not p.is_real():
        return None
    try:
        # (a small fraction that was made a decimal: 2.00000000000000, 0.333333333333333)
        q = Fraction(float(x)).limit_denominator(12)
        return q if float(q) == float(x) else Fraction(repr(float(x)))
    except (ValueError, OverflowError):
        return None


def _factor(u, v, decimal):
    """The factor from u to v, two units of the core; None if they are of different kinds.

    decimal: in an answer that is a decimal, exponents are equal if they differ by less than 1e-14 of the powers they are
    made of: calorie^(1/3)*calorie^0.5 is calorie^0.8333333333333333, a double, and no longer exactly 5/6."""
    if u.convertible(v):
        return u.factor(v)
    if not decimal:
        return None
    a, b, size = u.dimension, v.dimension, {}
    for w in (u, v):
        for name, _, x in w.items:
            for k, y in _units().unit(name).dimension.items():
                size[k] = size.get(k, 0) + abs(x * y)
    return u.si / v.si if all(abs(a.get(k, 0) - b.get(k, 0)) * 10 ** 14 < size[k] for k in size) else None


def _walk(e, decimal=False):
    """The quantity e as (number, unit): an Expression free of units, and a unit of the core."""
    U = _units()
    names = [n for n in e._names() if U.is_unit(n)]
    if not names:
        return e, U.parse("")
    if e.is_symbol():
        return _ONE, U.unit(names[0])
    tag, parts = e._op()[0], e.operands()
    if tag == "mul":
        c, u = _ONE, U.parse("")
        for p in parts:
            a, b = _walk(p, decimal)
            c, u = c * a, u * b
        return c, u
    if tag == "add":
        c, u = _walk(parts[0], decimal)
        for p in parts[1:]:
            a, b = _walk(p, decimal)
            f = _factor(b, u, decimal)
            if f is None:
                raise _Mixed
            c = c + a * _number(f, decimal)
        return c, u
    if tag == "pow":
        c, u = _walk(parts[0], decimal)
        x = _exponent(parts[1])
        if x is not None:
            return c ** parts[1], u ** x
        if not u.dimension:
            a, b = _walk(parts[1], decimal)
            if not b.dimension:
                return (c * _number(u.si, decimal)) ** (a * _number(b.si, decimal)), U.parse("")
        raise _Mixed
    parts = [_walk(p, decimal) for p in parts]
    if any(u.dimension for _, u in parts):
        raise _Mixed
    return _again(e, [c * _number(u.si, decimal) for c, u in parts], decimal), U.parse("")


def _again(e, parts, decimal=False):
    """e, a function, of other operands."""
    return e.operator()(*parts) if decimal or _measured(e) else _in_base(e)


def _powers(e):
    """The quantity e, a product, as (number, {exponent: unit}): for foot^x, whose exponent is an Expression.  The number's
    own part of a power is apart, (3*foot)^x is 3^x and foot^x."""
    U = _units()
    if not any(U.is_unit(n) for n in e._names()):
        return e, []
    tag, parts = e._op()[0], e.operands()
    if tag == "mul":
        c, powers = _ONE, []
        for p in parts:
            a, more = _powers(p)
            c, powers = c * a, powers + more
        return c, powers
    if tag == "pow" and _exponent(parts[1]) is None and not any(U.is_unit(n) for n in parts[1]._names()):
        c, u = _walk(parts[0])
        return c ** parts[1], [(parts[1], u)]
    c, u = _walk(e)
    return c, [(_ONE, u)]


def _factor_of_powers(e, t, decimal=False):
    """The number of t in e, where units have symbols in their exponents: (381/1250)^x of meter^x in foot^x."""
    c, ours = _powers(e)
    d, theirs = _powers(t)
    if d.is_trivial_zero():
        raise ValueError("cannot convert to 0")
    groups, dimension = [], {}
    for sign, powers in (1, ours), (-1, theirs):
        for x, u in powers:
            for k, y in u.dimension.items():
                dimension[k] = dimension.get(k, SR(0)) + sign * _rational(y) * x
            for g in groups:
                if _is_zero((g[0] - x).expand()):
                    g[1] = g[1] * u ** sign
                    break
            else:
                groups.append([x, u ** sign])
    if any(not _is_zero(v.expand()) for v in dimension.values()):
        raise _Mixed
    for x, u in groups:
        # (a unit's size is positive: (a*b)^x is a^x*b^x)
        c = c * _number(u.si, decimal) ** x
    return c / d


def _in_base(e):
    """e with each of its units replaced by its size in base units."""
    U = _units()
    rule = {}
    for n in e._names():
        if U.is_unit(n):
            u = U.unit(n)
            rule[SR.var(n)] = _number(u.si) * _base(u)
    return e.subs(rule)


def _measured(e):
    """Whether a measured unit (the dalton) is in e."""
    U = _units()
    return any(U.is_unit(n) and not U.unit(n).si.exact for n in e._names())


def _in_base_exactly(e, inside=False):
    """e in base units, the measured ones cancelled before their sizes become decimals: amu/dalton is 1.  Each term of a sum
    of different kinds is a quantity of its own.  inside: e is in a power with a decimal exponent."""
    decimal = inside or _decimal(e)
    if not decimal and not _measured(e):
        return _in_base(e)
    try:
        c, u = _walk(e, decimal)
        return c * _number(u.si, decimal) * _base(u, decimal)
    except _Mixed:
        pass
    tag, parts = e._op()[0], e.operands()
    if tag == "mul":
        # (what can be one quantity, as one)
        c, u, rest = _ONE, _units().parse(""), []
        for p in parts:
            try:
                a, b = _walk(p, decimal)
                c, u = c * a, u * b
            except _Mixed:
                rest.append(p)
        r = c * _number(u.si, decimal) * _base(u, decimal)
        for p in rest:
            r = r * _in_base_exactly(p, decimal)
        return r
    parts = [_in_base_exactly(p, inside if tag == "add" else decimal) for p in parts]
    if tag == "add":
        r = parts[0]
        for p in parts[1:]:
            r = r + p
        return r
    return parts[0] ** parts[1] if tag == "pow" else _again(e, parts, True)


def _decimal(e):
    """Whether a unit in e has a decimal exponent, meter^0.7567.  It makes the whole answer a decimal, as a decimal anywhere
    in an expression does."""
    if e._op()[0] == "pow":
        b, x = e.operands()
        if _exponent(x) is not None and not isinstance(_py_number(x._s), (int, Fraction)) and any(is_unit(n) for n in b._names()):
            return True
    return "." in str(e) and any(_decimal(p) for p in e.operands())


def _quantity(v, what):
    if isinstance(v, (Units, str)) or v is None:
        raise TypeError("%s must be a unit or an expression in units, such as units.length.foot, not %r" % (what, v))
    return SR(v)


def _whole_powers(e):
    """e with meter^2.00000000000000 as meter^2."""
    tag, parts = e._op()[0], e.operands()
    if tag == "pow" and any(is_unit(n) for n in parts[0]._names()):
        x = _exponent(parts[1])
        if x is not None and x.denominator == 1:
            return parts[0] ** _rational(x)
    if tag not in ("add", "mul"):
        return e
    new = [_whole_powers(p) for p in parts]
    if all(a is b for a, b in zip(new, parts)):
        return e
    r = new[0]
    for p in new[1:]:
        r = r + p if tag == "add" else r * p
    return r


def convert(expr, target=None):
    """expr in the units of target, or in SI base units if target is None.

    A sum of different kinds of units stays a sum; a target of another kind than expr is refused.  Exact numbers stay
    exact; a unit whose size is measured (the dalton) gives a decimal.

    EXAMPLES::

        sage: from sage.symbolic.units import convert
        sage: convert(3*units.length.foot, None), convert(units.length.foot^3, units.area.acre*units.length.inch)
        (1143/1250*meter, 1/3630*(acre*inch))
        sage: convert(units.length.mile/units.time.hour, units.length.kilometer/units.time.hour)*1.0
        1.60934400000000*(kilometer/hour)
        sage: convert(units.mass.kilogram, units.length.foot)
        Traceback (most recent call last):
        ...
        ValueError: Incompatible units
        sage: (units.length.foot + units.time.second).convert()
        381/1250*meter + second
        sage: (sqrt(units.area.acre)*x).convert(units.length.foot)  # sagebrush only (Sage 10.10: Incompatible units)
        foot*(66*sqrt(10)*x)
    """
    e = _quantity(expr, "what is converted")
    t = None if target is None else _quantity(target, "the target")
    if e.is_relational():
        return _one("rel", _relop(e._op()[0][4:]), convert(e.lhs(), t)._s, convert(e.rhs(), t)._s)
    decimal = _decimal(e) or t is not None and _decimal(t)
    if t is not None:
        t = Expression((_whole_powers(t) if decimal else t)._s)
    names = e._names() + (t._names() if t is not None else [])
    if isinstance(e, _Zero) or any(n in ("celsius", "centigrade", "fahrenheit") for n in names):
        return convert_temperature(e, t)
    try:
        c, u = _walk(e, decimal)
    except _Mixed:
        c = None
    if t is None:
        # (sqrt(acre) is a multiple of meter, not of sqrt(meter^2); amu/dalton is exactly 1)
        if c is None or not decimal and not _measured(e) and all(x.denominator == 1 for _, _, x in u.items):
            return _in_base_exactly(e)
        return c * _number(u.si, decimal) * _base(u, decimal)
    try:
        if c is None:
            return _shown(_factor_of_powers(e, t, decimal).expand(), t)
        tc, tu = _walk(t, decimal)
    except _Mixed:
        raise ValueError("Incompatible units") from None
    if e.is_trivial_zero():
        if "K" in tu.dimension:
            raise ValueError("cannot convert: 0 doesn't say of which temperature scale it is")
        return e
    if tc.is_zero():
        raise ValueError("cannot convert to 0")
    f = _factor(u, tu, decimal)
    if f is None:
        raise ValueError("Incompatible units")
    f = _number(f, decimal)
    # (a product with 1 takes seconds for a number of a million digits)
    c = f if c._s == _ONE._s else c * f
    c = c if tc._s == _ONE._s else c / tc
    return _shown(c if c.is_numeric() else c.expand(), t)


def convert_temperature(expr, target=None):
    """A temperature on another scale: kelvin, celsius, fahrenheit or rankine; kelvin if target is None.

    The number is a point on the scale, also after a subtraction: for a difference of two temperatures, convert both to
    kelvin first.  A conversion between a scale with a zero of its own (celsius, fahrenheit) and kelvin or rankine adds 273.15
    or 459.67, a decimal, so its answer is a decimal; between kelvin and rankine there is only the exact factor 9/5, and
    between celsius and fahrenheit the exact 9/5 and 32.

    EXAMPLES::

        sage: from sage.symbolic.units import convert_temperature
        sage: convert_temperature(37*units.temperature.celsius, units.temperature.fahrenheit)
        493/5*fahrenheit
        sage: (20*units.temperature.celsius).convert(), (18*units.temperature.kelvin).convert(units.temperature.rankine)
        (293.150000000000*kelvin, 162/5*rankine)
        sage: (0*units.temperature.celsius).convert()  # sagebrush only (Sage 10.10: 0)
        273.150000000000*kelvin
        sage: (units.energy.joule/units.temperature.celsius).convert()
        Traceback (most recent call last):
        ...
        ValueError: cannot convert
    """
    e = _whole_powers(_quantity(expr, "what is converted"))
    t = SR.var("kelvin") if target is None else Expression(_whole_powers(_quantity(target, "the target"))._s)
    U = _units()
    if isinstance(e, _Zero):
        scale, c = e._scale, SR(0)
    else:
        if e.is_trivial_zero():
            raise ValueError("cannot convert: 0 doesn't say of which temperature scale it is")
        scales = [n for n in e._names() if n in _TEMPERATURES]
        if len(scales) != 1:
            raise ValueError("cannot convert")
        scale = scales[0]
        s = SR.var(scale)
        c = e.subs({s: 1})
        # (a multiple of the scale alone, and nothing of a dimension in the multiple)
        if not (e - c * s).expand().is_trivial_zero() or not e.subs({s: 0}).is_trivial_zero():
            raise ValueError("cannot convert")
        c = _in_base(c)
        if any(U.is_unit(n) for n in c._names()):
            raise ValueError("cannot convert")
    if not t.is_symbol() or str(t) not in _TEMPERATURES:
        # (another multiple of kelvin; not a compound of celsius)
        try:
            tc, tu = _walk(t)
        except _Mixed:
            tc, tu = None, U.parse("")
        kelvin = U.unit("kelvin")
        if tu.scales() or not kelvin.convertible(tu):
            raise ValueError("cannot convert" if tu.scales() or U.unit(scale).zero else "Incompatible units")
        v = convert_temperature(e).subs({SR.var("kelvin"): 1}) * _number(kelvin.factor(tu)) / tc
        # (the absolute zero is 0 of any multiple of kelvin)
        return _Zero("kelvin", v) if _is_zero(v) else _shown(v, t)
    a, b = U.unit(scale), U.unit(str(t))
    f, s = a.conversion(b, absolute=True)
    x = _py_number(c._s)
    decimal = bool(a.zero) != bool(b.zero)
    from sage_all import QQ, RR
    if isinstance(x, (int, Fraction)):
        v = Fraction(x) * f.q + s
        v = SR(RR(QQ(v)) if decimal else QQ(v))
    else:
        v = c * _rational(f.q) + (SR(RR(QQ(s))) if decimal else _rational(s)) if s else c * _rational(f.q)
    return _Zero(str(t), v) if _is_zero(v) else _shown(v, t)


def base_units(unit):
    """A unit in SI base units; anything that isn't a single unit as it is.

    EXAMPLES::

        sage: from sage.symbolic.units import base_units
        sage: base_units(units.volume.liter), base_units(units.length.meter), base_units(var('x'))
        (1/1000*meter^3, meter, x)
        sage: base_units('foot')
        381/1250*meter
    """
    if not is_unit(unit):
        return unit
    return convert(str_to_unit(unit) if isinstance(unit, str) else unit, None)


def evalunitdict():
    """Nothing: the table of units needs no preparation here.  It is in Sage's manual, so it can be called.

    EXAMPLES::

        sage: sage.symbolic.units.evalunitdict()
    """


def is_unit(s):
    """Whether s is one of the units, as a variable or by its name.

    EXAMPLES::

        sage: from sage.symbolic.units import is_unit
        sage: is_unit(units.length.meter), is_unit(var('meter')), is_unit('meter'), is_unit(units.length.meter^2), is_unit(1)
        (True, True, True, False, False)
    """
    if _is_expression(s):
        s = str(s) if s.is_symbol() else None
    return isinstance(s, str) and s in _tables()[1]


def str_to_unit(name):
    """The unit of that name, a symbolic variable with a help text.

    EXAMPLES::

        sage: sage.symbolic.units.str_to_unit('acre').convert(units.area.square_chain)
        10*square_chain
    """
    _check_var_names([name])
    u = UnitExpression(_sym_s(name))
    if is_unit(name):
        u.__doc__ = unitdocs(name)
    return u


_KINDS = {"L": "length", "M": "mass", "T": "time", "I": "current", "K": "temperature", "N": "amount_of_substance",
          "J": "luminous_intensity", "S": "solid_angle", "D": "information"}


def unit_derivations_expr(v):
    """A kind of units in terms of the base kinds.  KeyError for a base kind or an unknown one.

    EXAMPLES::

        sage: from sage.symbolic.units import unit_derivations_expr
        sage: unit_derivations_expr('volume'), unit_derivations_expr('electric_potential')
        (length^3, length^2*mass/(current*time^3))
        sage: unit_derivations_expr('invalid')
        Traceback (most recent call last):
        ...
        KeyError: 'invalid'
    """
    d = _units().unit(next(iter(_tables()[0][v]))).dimension
    if not d or v in _KINDS.values() or not set(d) <= set(_KINDS):
        raise KeyError(v)
    return _product((_KINDS[k], x) for k, x in d.items())


def vars_in_str(s):
    """The names in a string.

    EXAMPLES::

        sage: sage.symbolic.units.vars_in_str('mass/(length*time)')
        ['mass', 'length', 'time']
    """
    import re
    return re.findall("[a-zA-Z_]+", s)


def unitdocs(unit):
    """What a unit is: its kind, its definition, its size in base units and where that is from.

    EXAMPLES::

        sage: from sage.symbolic.units import unitdocs
        sage: print(unitdocs('fathom'))
        Unit of length.
        Defined to be 6 foot.
        Equal to 1143/625*meter.
        Source: NIST Handbook 44 (2027), appendix C.
        sage: unitdocs('earth')
        Traceback (most recent call last):
        ...
        ValueError: no documentation exists for the unit earth
    """
    name = str(unit)
    if not is_unit(unit):
        raise ValueError("no documentation exists for the unit %s" % name)
    from _units.table import SOURCES
    U, (kinds, every) = _units(), _tables()
    kind = next(k for k, names in kinds.items() if name in names).replace("_", " ").replace("angles", "angle").replace("prefixes", "prefix").replace("multipliers", "multiplier")
    text, source = U.source(name)
    u = U.unit(name)
    size, base = u.base()
    if text == "base":
        lines = ["SI base unit of %s." % kind if name in ("meter", "kilogram", "second", "ampere", "kelvin", "mole", "candela") else "Base unit of %s." % kind]
    else:
        lines = [{"unit multiplier": "A number.", "si prefix": "SI prefix."}.get(kind, "Unit of %s." % kind)]
        if every[name] in every and every[name] != name:
            lines.append("The same as %s." % every[name])
        from _units import _plain_units
        words = "".join(c if c.isalpha() or c == "_" else " " for c in text).split()
        if words and all(w == "pi" or U.lookup(w) == _plain_units().lookup(w) != None for w in words):
            lines.append("Defined to be %s." % (text[2:] if text.startswith("1 ") else text))
        if u.zero:
            lines[-1:] = ["A degree is %s kelvin; 0 %s is %.12g kelvin." % (u.si, name, float(u.zero * u.si.q))]
        elif u.si.exact:
            lines.append("Equal to %s." % (_number(size) * _base(u)))
        else:
            r = size.uncertainty()
            lines.append("Approximately equal to %s*%s (%s)." % (
                ("%.12g" % float(size)).replace("e+", "e"), _base(u), "measured, relative standard uncertainty %.1e" % r if r else "no uncertainty is stated"))
    note = U.note(name)
    if note:
        lines.insert(1, note)
    where = []
    for s in source.split():
        s = s.partition("n")[0]
        s = SOURCES.get(s) or SOURCES["C"]
        where.append(s.partition(", by section")[0].partition(" (n: with")[0])
    if where:
        lines.append("Source: %s." % "; ".join(where))
    return "\n".join(lines)


_HELP = """Units of measurement, by kind: units.length.meter, units.energy.joule, units.temperature.celsius.

A unit is a symbolic variable: multiply, divide, add, solve and differentiate with it as with any other.
units.length lists the units of a kind; units.length.foot? says what a unit is, its size and the source.

    q.convert(u)    the quantity q in the units u: (3*units.length.foot).convert(units.length.meter)
    q.convert()     in SI base units; exact numbers stay exact, 1.0*q gives decimals

Prefixes are factors: units.si_prefixes.kilo*units.power.watt.  A temperature is a point on its scale:
(20*units.temperature.celsius).convert() is 293.15 kelvin.  More: sage.symbolic.units."""


class Units:
    """Units of measurement, by kind: units.length.meter, units.energy.joule, units.temperature.celsius.

    A unit is a symbolic variable: multiply, divide, add, solve and differentiate with it as with any other.
    q.convert(u) writes a quantity in the units u, q.convert() in SI base units.  units.length lists a kind's units,
    unit? tells what a unit is.

    EXAMPLES::

        sage: units.power
        Collection of units of power: cheval_vapeur horsepower watt
        sage: m = units.length.meter; s = units.time.second; kWh = 1000*units.power.watt*units.time.hour
        sage: (100*units.length.mile/units.time.hour).convert(m/s), kWh.convert(units.energy.joule)
        (5588/125*(meter/second), 3600000*joule)
        sage: (1.0*kWh).convert(units.energy.btu)
        3412.14163312794*btu
        sage: solve(units.length.foot*x == 3*m, x)[0].rhs().convert()
        1250/127
        sage: units.length.mole
        Traceback (most recent call last):
        ...
        AttributeError: no unit mole in units.length; there is units.amount_of_substance.mole
    """

    def __init__(self, data, name=""):
        self._data, self._name, self._parts = data, name, {}
        # (units? and units.power? show an object's own text)
        self.__doc__ = "Units of %s.  units.%s.<TAB> lists them; units.%s.NAME? says what one is." % (name.replace("_", " "), name, name) if name else _HELP

    def _names(self):
        return _tables()[0] if self._data is None else self._data

    def __reduce__(self):
        return (_collection, (self._name,)) if self._data is None or _tables()[0].get(self._name) is self._data else (Units, (self._data, self._name))

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        data = self._names()
        if name in data:
            if name not in self._parts:
                v = data[name]
                self._parts[name] = v if isinstance(v, Units) else Units(v, name) if isinstance(v, dict) else str_to_unit(name)
            return self._parts[name]
        here = "units.%s" % self._name if self._name else "units"
        kinds, every = _tables()
        homes = ["units.%s.%s" % (k, name) for k in kinds if name in kinds[k]]
        if homes:
            more = "; there is " + homes[0]
        else:
            import difflib
            near = difflib.get_close_matches(name, data if self._name else list(data) + list(every), 3)
            more = "; similar: " + ", ".join(near) if near else ""
        raise AttributeError("no unit %s in %s%s" % (name, here, more) if self._name or homes else "no kind of units %s in units%s" % (name, more))

    def __dir__(self):
        return sorted(self._names())

    _tab_completion = __dir__

    def __repr__(self):
        return "Collection of units%s: %s" % (" of " + self._name if self._name else "", " ".join(sorted(self._names())))


Units.__module__ = "sage.symbolic.units"
Units._defined_in = "_sage_units"


def _collection(name):
    return getattr(units, name) if name else units


units = Units(None)
