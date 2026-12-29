"""library(units): numbers with units of measurement.  What each function and method gives is what the package's reference
manual and its two vignettes say (CRAN, units 1.1-2); where they leave something open, it is the plain right answer or a
refusal in words (design/units.md, R).  symbols.py has the units themselves, lib/_units their sizes.

A units object is a double vector (or matrix) with class "units" and the attribute "units", a symbolic_units: a list of the
symbols above and below the line, as many times as their power says.  Every function here is called as f(sess, call, args), args with their formals' names.
"""

import fractions
import math

import _units

from ...adapt import (MISSING, NULL, Force, Invisible, Lang, NotSupported, RBuiltin, RError, RList, RVector, Run, Sym,
                      attr, chr_, deparse_name, has_class, is_df, lgl, make_df, reserve)
from ...dispatch import OPTIONS
from .symbols import (Names, Refused, Unknown, joined, net, never_since, number_to, one, power_of, settle, since_of, write,
                      write_powers)

NONE = (), ()       # (the units of a number)
CLOCK = {"secs": "s", "mins": "min", "hours": "h", "days": "d", "weeks": "week"}


# ---------------------------------------------------------------- the session's units and options

class State:
    def __init__(self):
        self.names = Names()
        self.options = {
            "sep": chr_(["~", "~"]), "group": chr_(["[", "]"]), "negative_power": lgl([False]), "parse": lgl([True]),
            "set_units_mode": chr_(["symbols"]), "strict_tokenizer": lgl([False]),
            "auto_convert_names_to_symbols": lgl([True]), "simplify": lgl([None]), "allow_mixed": lgl([False]),
            "unitless_symbol": chr_(["1"]), "define_bel": lgl([True])}

    def on(self, option):
        return self.options[option].data[0]

    def write(self, a):
        return write(a, self.on("negative_power"), self.on("unitless_symbol"))

    def shown(self, a):
        """[m/s]"""
        left, right = self.options["group"].data
        return left + self.write(a) + right

    def read(self, text, check=True, single=False):
        if single:
            return one(self.names.single(text, self.on("auto_convert_names_to_symbols"), check))
        return self.names.read(text, self.on("strict_tokenizer"), self.on("auto_convert_names_to_symbols"), check)


def state(sess):
    if "units_state" not in sess.own:
        sess.own["units_state"] = State()
    return sess.own["units_state"]


def _words(f):
    """f, with what it can't do as an R error that names no call: "Error: cannot convert m into s"."""
    def run(sess, call, args):
        try:
            out = f(sess, call, args)
            return (yield from out) if hasattr(out, "send") else out
        except (Refused, _units.UnitError) as e:
            err = RError(str(e))
            err.contextualized = True
            raise err
    return run


# ---------------------------------------------------------------- values

# The units of a value are a pair of tuples.  Of degrees they say too whether they are a temperature on a scale, 10 °C that
# are 283.15 K, or so many degrees, 10 °C that are 10 K; both are written °C.  A plain tuple is a temperature: what is given
# as one; what is chosen, sorted, put together or averaged from temperatures; a number without units times one; one with degrees
# added.  Whatever comes out of a product, a quotient, a power or a root of values with units, [1] too, is none, whichever of
# these cancel.
# What isn't known to be a temperature is never moved from one zero to another: that is refused.

class Difference(tuple):
    """The units of a difference of temperatures, or of what was calculated from differences: 10 °C/m * 1 m, a heat over a
    heat capacity."""


class Unsettled(Difference):
    """The units of what may have a temperature in it that isn't seen: a temperature times a value with units, or times a
    negative number; temperatures beside differences; what a function gave (keep_units).  With it, a sum is unsettled too.
    Also of other units than degrees, and of [1]: a temperature times 1 m, which is divided by 1 m again; a temperature over
    a difference.  (A summary with a group in clean units first loses this, and so does exp() or sin() of a ratio.)"""


class Symbolic(RList):
    """A symbolic_units, what units(x) gives: .units holds each symbol with its power, and the list's two vectors, which
    repeat it, are made when something asks for them."""
    __slots__ = ("units", "made")

    def __init__(self, a):
        self.units, self.made = a, None
        self.attrs = {"names": chr_(["numerator", "denominator"]), "class": chr_(["symbolic_units"])}

    @property
    def data(self):
        if self.made is None:
            n = sum(k for part in self.units for _, k in part)
            with reserve(n, "list"):
                self.made = [chr_([s for s, k in part for _ in range(k)]) for part in self.units]
        return self.made

    def chars(self):
        """The characters of m^100000000/s, about."""
        return sum(16 + len(s) + len(str(k)) for part in self.units for s, k in part)

    def same(self, other):
        """For identical()."""
        return self.units == other.units


symbolic = Symbolic


def is_symbolic(v):
    return isinstance(v, RList) and has_class(v, "symbolic_units")


def has_units(v):
    return isinstance(v, RVector) and has_class(v, "units") and is_symbolic(v.attrs.get("units"))


def units_of(v):
    s = v if is_symbolic(v) else v.attrs["units"]
    if isinstance(s, Symbolic):
        return s.units
    return tuple(joined([(symbol, 1) for symbol in part.data]) for part in s.data)


def numbers(v):
    """The numbers of a units object, with their names or dim."""
    return RVector(v.type, v.data, {k: a for k, a in v.attrs.items() if k not in ("units", "class")} or None) if has_units(v) else v


def with_units(v, a):
    """The numbers v in the units a."""
    attrs = {k: w for k, w in (v.attrs or {}).items() if k not in ("units", "class")}
    attrs["units"], attrs["class"] = symbolic(a), chr_(["units"])
    data = v.data
    if v.type != "double":
        with reserve(len(data), "double"):
            data = [None if x is None else float(x) for x in data]
    return RVector("double", data, attrs)


def _is_number(v):
    return isinstance(v, RVector) and v.type in ("double", "integer", "logical") and not (v.attrs and "class" in v.attrs)


_LEAST = fractions.Fraction(1, 1 << 1000)


def scaled(v, f, s=0):
    """f*x + s for each number x of v, f a Factor and s a Fraction."""
    q = f.rational
    if q == 1 and not s:
        return v
    if far(f):
        return _far(v, q if q is not None else f.approx(), s)
    whole = q is not None and abs(q.numerator) < 2 ** 53 and q.denominator < 2 ** 53
    size, first, last, up, down = float(f), 0.0, float(s), 1.0, 1.0
    if whole:
        up, down = float(q.numerator), float(q.denominator)
        # (the zero is added before the size is changed where it is the shorter number there: 77 degF is (77 - 32)*5/9)
        if s and (s / q).denominator < fractions.Fraction(s).denominator:
            first, last = float(s / q), 0.0

    def one(x):
        if x is None or x != x:
            return x
        y = (x + first) * up / down + last if whole else x * size + last
        return y if not math.isinf(y) or math.isinf(x) else (x + first) * size + last
    with reserve(len(v.data), "double"):
        return RVector("double", [one(x) for x in v.data], v.attrs)


def far(f):
    """Whether a Factor is no number of R's, or too close to those that are none to calculate with it."""
    q = f.rational
    return not _LEAST < abs(f.approx() if q is None else q) < 1 / _LEAST


def _far(v, q, s):
    """q*x + s for each number x of v, q a Fraction that is no number of R's itself or close to it: worked out exactly, and
    rounded once."""
    def one(x):
        if x is None or not x or x != x or math.isinf(x):
            return float(s) if x == 0 and s else x if not x or x != x or q > 0 else -x
        return _rounded(fractions.Fraction(x) * q + s, x)
    with reserve(len(v.data), "double"):
        return RVector("double", [one(x) for x in v.data], v.attrs)


def _rounded(q, x=None):
    """The number of R's next to a Fraction that isn't 0; refused where that is none, or 0.  x: what was converted to it."""
    try:
        y = float(q)
    except OverflowError:
        y = 0.0
    if not y:
        raise Refused("%s is too %s for a number of R's" % ("the result" if x is None else "the value of %.15g converted" % x,
                                                            "large" if abs(q) > 1 else "small"))
    return y


def as_quantity(sess, v, what="this value"):
    """(numbers, units) of what as_units() takes without being told its units."""
    if has_units(v):
        return numbers(v), units_of(v)
    if is_symbolic(v):
        return RVector("double", [1.0]), units_of(v)
    if has_class(v, "difftime"):
        rest = {k: w for k, w in v.attrs.items() if k not in ("units", "class")}
        return RVector(v.type, v.data, rest or None), one(CLOCK[v.attrs["units"].data[0]])
    if has_class(v, "Date"):
        rest = {k: w for k, w in v.attrs.items() if k != "class"}
        return RVector(v.type, v.data, rest or None), one("days since 1970-01-01")
    if _is_number(v):
        return v, NONE
    if isinstance(v, RVector) and has_class(v, "factor"):
        raise Refused("%s is a factor, which has no units" % what)
    raise Refused("%s is not a number, so it can't have units" % what)


def _blank(v):
    """Whether v is nothing but NA, which goes with any units."""
    return _is_number(v) and bool(v.data) and all(x is None for x in v.data)


def in_units(sess, v, a, difference=False):
    """The numbers of v in the units a."""
    if _blank(v):
        return v
    x, b = as_quantity(sess, v)
    if a == b:
        return x
    return scaled(x, *converted(state(sess).names, b, a, difference))


def converted(names, b, a, difference=False):
    """(f, s): x in the units b are f*x + s in a; refused for a difference of two temperatures where s isn't 0."""
    f, s = names.conversion(b, a, difference)
    # (20 °C * 100 % in °F: of what may be a temperature the size alone isn't right either; in °C/m a degree is a difference)
    apart = not s and not difference and names.temperature(a) and set(names.scales(a)) != set(names.scales(b)) and (
        Unsettled in (type(a), type(b)) or _alone(a) != _alone(b))
    if apart or s and not difference and (isinstance(a, Difference) or isinstance(b, Difference)):
        raise Refused("one of these values, in %s and %s, is a difference of two temperatures, or came out of a product, a "
                      "quotient or a power: read as a temperature it is another value than as a difference, so it isn't converted; "
                      "calculate in the unit you want, or, if it is a temperature, make it one: set_units(drop_units(x), \"%s\")"
                      % (write(b), write(a), write(b if isinstance(b, Difference) else a)))
    return f, s


def _alone(a):
    """Whether units are one symbol: °C, not °C/rad."""
    return len(a[0]) == 1 and not a[1] and a[0][0][1] == 1


def still(sess, x, a):
    """The units a for x converted to them: degrees that were no temperature are none in a."""
    return _of_kind(sess, a, [units_of(x)]) if has_units(x) else a


def mixed(sess, a, values):
    """The units a of the values put together."""
    return _of_kind(sess, a, [units_of(v) for v in values if has_units(v)])


def _of_kind(sess, a, all_units):
    """The units a, of the kind that all_units are; of temperatures beside differences, unsettled."""
    if any(isinstance(b, Unsettled) for b in all_units):
        return Unsettled(a)
    some = {isinstance(b, Difference) for b in all_units}
    if True not in some or not state(sess).names.temperature(a):
        return tuple(a)
    return Unsettled(a) if False in some else Difference(a)


def calculated(sess, a, *sources):
    """The units a of a product, a quotient, a power or a root of values in the units sources."""
    names = state(sess).names
    # (also of a pure number: a difference over a temperature, times a temperature, is a difference)
    if any(isinstance(b, Unsettled) or not isinstance(b, Difference) and names.temperature(b) for b in sources):
        return Unsettled(a)
    return Difference(a) if names.temperature(a) else a


def times(sess, a, y):
    """The units of a value in a times (or over) the numbers y: less a temperature isn't a temperature."""
    if isinstance(a, Difference) or not state(sess).names.temperature(a) or not any(k is not None and k < 0 for k in y.data):
        return a
    return Unsettled(a)


def added(sess, v, a):
    """The numbers of v in the units a, to be added to numbers in a."""
    if _blank(v):
        return v
    x, b = as_quantity(sess, v)
    names = state(sess).names
    if type(b) is Difference:
        # (a temperature and a difference are a temperature: 20 degC + (50 degF - 41 degF) is 25 degC)
        return scaled(x, *names.conversion(b, a, True))
    f, s = names.conversion(b, a)       # (what can't be converted is said first)
    # (of a gradient in °C/m the size alone changes)
    if a != b and names.temperature(a) and not names.same_scale(b, a):
        raise Refused("adding or subtracting temperatures on different scales, %s and %s, has no one meaning: convert them "
                      "to K first" % (write(a), write(b)))
    return scaled(x, f, s)


def simplified(sess, up, down):
    """(units, f): the units up/down, simplified as units_options("simplify") says, and f, what a value is multiplied by
    then."""
    st, f = state(sess), _units.ONE
    if len(up) + len(down) > 1:
        never_since((up, down))
    if st.on("simplify") is not False:
        up, down, f = st.names.simplified(up, down)
    return (_sorted(up), _sorted(down)), f


def product(sess, v, a):
    """The numbers v, given in the units a, simplified."""
    to, f = simplified(sess, *a)
    return with_units(scaled(v, f), _like(a, to))


def multiplied(sess, op, x, a, y, b, plain):
    """x op y for x in the units a and y in b, op a multiplication or a division.  plain: whether x and y are numbers without
    units, which [1] are too: only those leave a temperature one."""
    up, down = b[::-1] if op == "/" else b
    to, f = simplified(sess, joined(a[0], up), joined(a[1], down))
    if plain[1]:
        to = _like(times(sess, a, y), to)
    elif plain[0] and op != "/":
        to = _like(times(sess, b, x), to)
    else:
        to = calculated(sess, to, a, b)
    if op == "%*%" and not x.data:
        to = calculated(sess, tuple(to), to)        # (the 0 that a sum of nothing is)
    out = yield _base(op, x, y)
    if far(f) and op != "%*%":
        # (1e100 m^110 / (1e-300 km^110) is 1e70: its factor is 1e-330, and 1e400 is no number of R's either)
        return with_units(_far_product(op, x, y, out, f), to)
    return with_units(scaled(out, f), to)


def _like(a, to):
    """The units `to` of the kind of a."""
    return type(a)(to) if isinstance(a, Difference) else to


def _far_product(op, x, y, out, f):
    """out, x op y, times a factor that is no number of R's itself or close to it: each worked out exactly, and rounded once."""
    q = f.approx() if f.rational is None else f.rational

    def one(e, p, r):
        if not p or not r or not math.isfinite(p) or not math.isfinite(r):
            return e if e is None or q > 0 else -e
        return _rounded(fractions.Fraction(p) * (fractions.Fraction(r) if op == "*" else 1 / fractions.Fraction(r)) * q)
    with reserve(len(out.data), "double"):
        return RVector("double", [one(e, x.data[i % len(x.data)], y.data[i % len(y.data)]) for i, e in enumerate(out.data)], out.attrs)


def _sorted(symbols):
    # (cm*km/(h*s): in the order of the letters, a letter's lower case first)
    return tuple(sorted(symbols, key=lambda s: (s[0].lower(), s[0].swapcase())))


def _text(v, what):
    if isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise Refused("%s must be one string" % what)


def _flag(v, what):
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise Refused("%s must be TRUE or FALSE" % what)


def _strings(v, what):
    if v is NULL:
        return []
    if isinstance(v, RVector) and v.type == "character" and None not in v.data:
        return list(v.data)
    raise Refused("%s must be strings" % what)


def _base(name, *args):
    """R's own function of that name, whatever a package or the program calls so."""
    return Run(RBuiltin(name), [a if type(a) is tuple else (None, a) for a in args])


# ---------------------------------------------------------------- units from what a program writes

def _exponent(e):
    while isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "(" and len(e.args) == 1:
        e = e.args[0][1]
    if isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name in ("-", "+") and len(e.args) == 1:
        k = _exponent(e.args[0][1])
        return -k if e.fn.name == "-" else k
    if isinstance(e, RVector) and e.type in ("double", "integer") and len(e.data) == 1 and e.data[0] is not None and \
            math.isfinite(e.data[0]) and e.data[0] == int(e.data[0]):
        return int(e.data[0])
    raise Refused("the power of a unit is a whole number, as in m^2; '%s' isn't one" % deparse_name(e))


def _expression_parts(st, e, check):
    """[(symbol or number, exponent)] of an R expression, m/s^2."""
    if isinstance(e, Sym):
        try:
            return [(st.names.single(e.name, st.on("auto_convert_names_to_symbols"), check), 1)]
        except Unknown:
            if e.name == "unitless":
                return []
            if e.name.isidentifier():
                raise
            up, down = st.read(e.name)          # (`m2 s-1` between backquotes)
            return list(up) + [(s, -n) for s, n in down]
    if isinstance(e, RVector) and len(e.data) == 1:
        if e.type == "character":
            up, down = st.read(_text(e, "a unit"), check)
            return list(up) + [(s, -n) for s, n in down]
        if e.type in ("double", "integer") and e.data[0] is not None and 0 < e.data[0] < math.inf:
            return [(fractions.Fraction(repr(e.data[0])), 1)]
    if isinstance(e, Lang) and isinstance(e.fn, Sym):
        op, sides = e.fn.name, [v for _, v in e.args]
        if op == "(" and len(sides) == 1:
            return _expression_parts(st, sides[0], check)
        if op in ("*", "/") and len(sides) == 2:
            right = _expression_parts(st, sides[1], check)
            return _expression_parts(st, sides[0], check) + ([(s, -k) for s, k in right] if op == "/" else right)
        if op in ("^", "**") and len(sides) == 2:
            k = _exponent(sides[1])
            return [p for s, j in _expression_parts(st, sides[0], check)
                    for p in (number_to(s, j * k) if isinstance(s, fractions.Fraction) else [(s, j * k)])]
    raise Refused("'%s' is not an expression of units, such as m/s^2; for the value of a variable or a call, use "
                  "mode = \"standard\"" % deparse_name(e))


def from_expression(sess, e, check=True):
    st = state(sess)
    return settle(_expression_parts(st, e, check), st.on("strict_tokenizer"))


def from_value(sess, value):
    """(units, number or None) that a value stands for: what `units<-` and as_units(x, value) are given."""
    if isinstance(value, RVector) and value.type == "character":
        if len(value.data) != 1:
            raise NotSupported("different units for the elements of one vector (mixed_units)")
        return state(sess).read(_text(value, "the unit")), None
    if is_symbolic(value):
        return units_of(value), None
    if has_units(value):
        if len(value.data) != 1:
            raise Refused("units are taken from one value, not from %d" % len(value.data))
        return units_of(value), value.data[0]
    if isinstance(value, (Lang, Sym)):
        return from_expression(sess, value), None
    if _is_number(value) and len(value.data) == 1 and value.data[0] == 1:
        return NONE, None
    raise Refused("this value doesn't stand for a unit: a string, make_units(m/s) or units(x) does")


def give(sess, x, value):
    """`units<-`(x, value): the numbers x in these units, or x converted to them; NULL takes the units away."""
    if value is NULL:
        return numbers(x) if has_units(x) else x
    a, number = from_value(sess, value)
    if is_df(x):
        raise Refused("a data frame has no units of its own: give them to a column")
    a = still(sess, x, a)
    if not _is_number(x):
        x = in_units(sess, x, a)
    if not state(sess).on("simplify"):
        return with_units(x, a)
    if type(value) is RVector and has_units(value) and number != 1:
        # (?units: under simplify = TRUE x is multiplied by the number of a unit, the 5 of 5 m)
        x = RVector("double", [None if e is None or number is None else e * number for e in x.data], x.attrs)
    return product(sess, x, a)


def made(sess, a):
    """1 in the units a."""
    x = RVector("double", [1.0])
    return product(sess, x, a) if state(sess).on("simplify") else with_units(x, a)


def unitless(sess, x):
    """?units: without a value, or with 1, the object becomes unitless: 50 % is 0.5, and 5 m are 5.  (9 °F/(5 °C) measures a
    number too, so it isn't 1.8: it is converted, or refused as every conversion of it is.)"""
    if has_units(x) and state(sess).names.dimension(net(*units_of(x))):
        return with_units(numbers(x), calculated(sess, NONE, units_of(x)))
    return give(sess, x, RVector("double", [1.0]))


def _is_one(v):
    return _is_number(v) and len(v.data) == 1 and v.data[0] == 1


# ---------------------------------------------------------------- the functions

def set_units(sess, call, args):
    given = dict(args)
    extra = [n for n, _ in args if n not in ("x", "value", "mode")]
    if extra:
        raise Refused("set_units() has an argument it doesn't take%s" % ("" if extra[0] in (None, "...") else ": " + extra[0]))
    x = yield Force(given["x"])
    mode = _text((yield Force(given["mode"])), "mode") if "mode" in given else state(sess).on("set_units_mode")
    if mode not in ("symbols", "standard"):
        raise Refused("mode must be \"symbols\" or \"standard\"")
    if "value" not in given:
        return unitless(sess, x)
    if mode == "standard":
        value = yield Force(given["value"])
        return unitless(sess, x) if _is_one(value) else give(sess, x, value)
    e = given["value"].expr
    if e is NULL:
        return give(sess, x, NULL)
    if _is_one(e):
        return unitless(sess, x)
    try:
        return give(sess, x, symbolic(from_expression(sess, e)))
    except Unknown as err:
        if err.name in sess.rill.globals:
            raise Refused("%s; for the value of the variable %s, use mode = \"standard\"" % (err, err.name))
        raise


def as_units(sess, call, args):
    x, given = args[0][1], {}
    for name, v in args[1:]:
        name = name if name not in (None, "...") else "value"
        if name not in ("value", "check_is_valid", "force_single_symbol") or name in given:
            raise Refused("as_units() has an argument it doesn't take: %s" % name)
        given[name] = v
    check = _flag(given["check_is_valid"], "check_is_valid") if "check_is_valid" in given else True
    single = _flag(given["force_single_symbol"], "force_single_symbol") if "force_single_symbol" in given else False
    if isinstance(x, RVector) and x.type == "character" and not (x.attrs and "class" in x.attrs):
        if len(x.data) != 1:
            raise NotSupported("different units for the elements of one vector (mixed_units)")
        x = made(sess, state(sess).read(_text(x, "the unit"), check, single))
    elif isinstance(x, (Lang, Sym)):
        x = made(sess, from_expression(sess, x, check))
    if "value" in given:
        return give(sess, x, given["value"])
    return with_units(*as_quantity(sess, x)) if not has_units(x) else x


def make_units(sess, call, args):
    given = dict(args)
    check = _flag((yield Force(given["check_is_valid"])), "check_is_valid") if "check_is_valid" in given else True
    return made(sess, from_expression(sess, given["bare_expression"].expr, check))


def units(sess, call, args):
    x = args[0][1]
    if is_symbolic(x):
        return x
    if has_units(x):
        return x.attrs["units"]
    if isinstance(x, RVector) and has_class(x, "difftime"):
        return (yield _base("units", x))
    raise Refused("this value has no units")


def units_assign(sess, call, args):
    given = dict(args)
    x, value = given["x"], given["value"]
    if isinstance(x, RVector) and has_class(x, "difftime"):
        new = _text(value, "the unit of a time difference")
        if new not in CLOCK:
            raise Refused("the units of a time difference are secs, mins, hours, days or weeks")
        return RVector("double", in_units(sess, x, one(CLOCK[new])).data, dict(x.attrs, units=chr_([new])))
    return give(sess, x, value)


def drop_units(sess, call, args):
    x = args[0][1]
    if is_df(x):
        return RList([numbers(c) for c in x.data], x.attrs)
    if not has_units(x):
        raise Refused("drop_units(): this value has no units")
    return numbers(x)


def deparse_unit(sess, call, args):
    x = args[0][1]
    if not has_units(x) and not is_symbolic(x):
        raise Refused("deparse_unit(): this value has no units")
    return chr_([write_powers(units_of(x), state(sess).on("unitless_symbol"))])


def as_difftime(sess, call, args):
    x = args[0][1]
    if not has_units(x):
        raise Refused("as_difftime() takes a value with units of time")
    a = units_of(x)
    name = next((k for k, s in CLOCK.items() if a == one(s)), None)
    if name is None:
        name = "secs"
        x = with_units(in_units(sess, x, one("s")), one("s"))
    return RVector("double", x.data, dict(numbers(x).attrs or {}, **{"class": chr_(["difftime"]), "units": chr_([name])}))


# (the database's own base units; sr is defined as rad^2 there, a bit as 1)
LETTERS = {"L": ("m", 1), "M": ("kg", 1), "T": ("s", 1), "I": ("A", 1), "K": ("K", 1), "N": ("mol", 1), "J": ("cd", 1), "A": ("rad", 1),
           "S": ("rad", 2), "D": ("", 0), "W": ("", 0)}


def _base_units(names, symbol):
    """(above, below) of one symbol in base units."""
    up, down = [], []
    for key, e in ((k, e) for _, k, e in names.unit(symbol).items):
        for k, n in names.core._row_value(names.core._of_id(key[1]))[1].items():
            letter, times = LETTERS.get(k) or (k.lstrip("=").partition("~")[0], 1)
            if times:
                (up if n * e > 0 else down).append((letter, abs(int(n * e)) * times))
    return up, down


# the SI's own name of a product of base units, where it has one; not Hz, Bq, Sv and kat, which say more than their size
NAMED = [(name, dict(zip("LMTI", powers))) for name, powers in (
    ("N", (1, 1, -2, 0)), ("Pa", (-1, 1, -2, 0)), ("J", (2, 1, -2, 0)), ("W", (2, 1, -3, 0)), ("C", (0, 0, 1, 1)),
    ("V", (2, 1, -3, -1)), ("ohm", (2, 1, -3, -2)), ("S", (-2, -1, 3, 2)), ("F", (-2, -1, 4, 2)), ("H", (2, 1, -2, -2)),
    ("Wb", (2, 1, -2, -1)), ("T", (0, 1, -2, -1)))]
_ORDER = {s: i for i, s in enumerate(("m", "kg", "s", "A", "K", "mol", "cd"))}


def _named(names, dimension):
    """The SI's name of a dimension, or None."""
    return next((names.single(n) for n, d in NAMED if {k: e for k, e in d.items() if e} == dimension), None)


def _coherent(names, symbol):
    """The SI unit that a symbol is with a prefix or without: J for mJ; else None."""
    found = names.find(symbol)
    if found is None or found[1].source not in ("base", "derived"):
        return None
    for s in (symbol, found[1].shown or symbol):
        if names.unit(s).si == _units.ONE and not names.unit(s).scales():
            return s
    return None


def _si(names, symbols):
    """(above, below) in SI units of what stands on one side of the line, under their names: J of mJ, W h or cal."""
    own = [(s, _coherent(names, s), n) for s, n in symbols]
    if len(own) == 1 and own[0][1] or all(s == mine for s, mine, _ in own):
        return [(mine, n) for _, mine, n in own], []
    whole = _named(names, names.dimension(symbols))
    if whole:
        return [(whole, 1)], []
    up, down = [], []
    for s, mine, n in own:
        mine = mine or _named(names, names.unit(s).dimension)
        a, b = (((mine, n),), ()) if mine else power_of(_base_units(names, s), n)
        up += a
        down += b
    return up, down


def convert_to_base(sess, call, args):
    given, names = dict(args), state(sess).names
    x = given["x"]
    if not has_units(x):
        raise Refused("convert_to_base() takes a value with units")
    simplify = _flag(given["simplify"], "simplify") if "simplify" in given else True
    fraction = _flag(given["keep_fraction"], "keep_fraction") if "keep_fraction" in given else True
    above, below = units_of(x)
    never_since((above, below))

    def in_base(symbols):
        parts = [power_of(_base_units(names, s), n) for s, n in symbols]
        return [sorted(joined(*side), key=lambda p: _ORDER.get(p[0], len(_ORDER))) for side in zip(*parts)] or ((), ())
    # (as the manual's example prints them: 32 mJ/g are J/kg; not kept as a fraction, Gy; not simplified, base units alone)
    if not fraction:
        above, below = joined(above, [(s, -n) for s, n in below]), ()
    (up, under), (down, over) = (_si(names, part) if simplify and fraction else in_base(part) for part in (above, below))
    up, down = joined(up, over), joined(under, down)
    if simplify or not fraction:
        up, down = ([(s, n - dict(b).get(s, 0)) for s, n in a if n > dict(b).get(s, 0)] for a, b in ((up, down), (down, up)))
    if simplify and not fraction:
        whole = names.dimension(above)
        name = _named(names, whole)
        if whole == {"L": 2, "T": -2} and names.dimension([(s, n) for s, n in above if n < 0]) == {"M": -1}:
            name = "Gy"
        if len(above) == 1 and above[0][1] == 1:
            name = _coherent(names, above[0][0]) or name
        up, down = (((name, 1),), ()) if name else (up, down)
    a = still(sess, x, (tuple(up), tuple(down)))
    return with_units(in_units(sess, x, a), a)


def keep_units(sess, call, args):
    from ...adapt import match_function
    given = {n: v for n, v in args if n in ("FUN", "x", "unit")}
    rest = [(None if n == "..." else n, v) for n, v in args if n not in ("FUN", "x", "unit")]
    f, x = match_function(sess, given["FUN"]), given["x"]
    unit = given.get("unit") or (x.attrs["units"] if has_units(x) else None)
    if unit is None:
        sess.rill.warn("x has no units, so the result has none", call)
    own = not isinstance(f, RBuiltin) or "::" in f.name
    out = yield Run(f, [(None, x if own else numbers(x))] + rest)
    if unit is None:
        return out
    out = numbers(out)
    if not _is_number(out):
        raise Refused("keep_units(): the result of the function is not a number")
    # (keep_units(sd, x) of temperatures is no temperature, and what else a function gives isn't known)
    a = from_value(sess, unit)[0]
    return with_units(out, Unsettled(a) if has_units(x) and (
        state(sess).names.temperature(a) or isinstance(units_of(x), Unsettled)) else a)


def _labelled(st, lab, a, sep=None, group=None):
    space = (sep or st.options["sep"]).data[0].replace("~", " ") or " "
    left, right = (group or st.options["group"]).data
    return "%s%s%s%s%s" % (lab, space, left, st.write(a), right)


def make_unit_label(sess, call, args):
    given, st = dict(args), state(sess)
    a = as_quantity(sess, given["u"])[1]
    lab, sep, group = _text(given["lab"], "lab"), *(_pair(k, given[k]) if k in given else None for k in ("sep", "group"))
    if _flag(given["parse"], "parse") if "parse" in given else st.on("parse"):
        raise NotSupported("make_unit_label(parse = TRUE), an expression for plotmath, (parse = FALSE, or "
                           "units_options(parse = FALSE), gives the label as text)")
    return chr_([_labelled(st, lab, a, sep, group)])


def install_unit(sess, call, args):
    given, st = dict(args), state(sess)
    symbols, names = (_strings(given.get(k, NULL), k) for k in ("symbol", "name"))
    definition = _strings(given.get("def", NULL), "def")
    if not symbols and not names:
        raise Refused("install_unit() needs a symbol or a name")
    if len(definition) > 1:
        raise Refused("a unit has one definition")
    override = _flag(given["override"], "override") if "override" in given else False
    taken = st.names.install(symbols, definition[0].strip() if definition else "", names, override)
    if taken:
        sess.err("%s: the database's meaning is set aside until remove_unit()\n" % ", ".join("'%s'" % n for n in taken))
    return Invisible(NULL)


def remove_unit(sess, call, args):
    given = dict(args)
    symbols, names = (_strings(given.get(k, NULL), k) for k in ("symbol", "name"))
    if not symbols and not names:
        raise Refused("remove_unit() needs a symbol or a name")
    left = state(sess).names.remove(symbols, names)
    if left:
        sess.rill.warn("not installed by install_unit(), so left as it is: %s" % ", ".join("'%s'" % n for n in left), call)
    return Invisible(NULL)


def _pair(name, v):
    if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 2 and None not in v.data):
        raise Refused("%s takes two strings, as in c(\"[\", \"]\")" % name)
    return v


def _option(name, v):
    """The value an option is set to, or a refusal."""
    if name in ("sep", "group"):
        _pair("units_options(%s =)" % name, v)
    elif name in ("set_units_mode", "unitless_symbol"):
        if _text(v, name) not in ("symbols", "standard") and name == "set_units_mode":
            raise Refused("set_units_mode is \"symbols\" or \"standard\"")
    elif not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and (v.data[0] is not None or name == "simplify")):
        raise Refused("units_options(%s =) takes TRUE or FALSE" % name)
    if name == "allow_mixed" and v.data[0]:
        raise NotSupported("different units for the elements of one vector (mixed_units)")
    return v


def units_options(sess, call, args):
    options = state(sess).options
    named = [(n, v) for n, v in args if n in options]
    asked = [v for n, v in args if n not in options]
    if named:
        if asked:
            raise Refused("units_options() sets options or gives them, not both at once")
        new = {n: _option(n, v) for n, v in named}
        old = RList([options[n] for n, _ in named], {"names": chr_([n for n, _ in named])})
        options.update(new)
        return Invisible(old)
    for n, _ in args:
        if n not in (None, "..."):
            raise Refused("units has no option '%s'" % n)
    keys = [k for v in asked for k in _strings(v, "the names of options")] if asked else list(options)
    for k in keys:
        if k not in options:
            raise Refused("units has no option '%s'" % k)
    if len(keys) == 1:
        return options[keys[0]]
    return RList([options[k] for k in keys], {"names": chr_(keys)})


def _quiet(sess, args):
    if not (dict(args).get("quiet") and _flag(dict(args)["quiet"], "quiet")):
        sess.err("The names of the UDUNITS-2 database, with the definitions of Sagebrush's own table of units\n")


def _source(row):
    """Where the size of a unit is from, in words."""
    if row is None:
        return ""
    code, sources = row.source.split()[0], _units.table.SOURCES
    return next((sources[c] for c in (code, code.partition("n")[0], code[:1]) if c in sources), code)


def valid_udunits(sess, call, args):
    _quiet(sess, args)
    st = state(sess).names
    columns = {k: [] for k in ("symbol", "symbol_aliases", "name_singular", "name_singular_aliases", "name_plural",
                               "name_plural_aliases", "def", "definition", "comment", "dimensionless", "source_xml")}
    rows = _units._table().rows
    for e, symbols, names in st.listed():
        row = rows.get(e.key)
        single, many = [a for a, _ in names], [b for _, b in names if b]
        for k, v in (("symbol", "".join(symbols[:1])), ("symbol_aliases", ", ".join(symbols[1:])),
                     ("name_singular", "".join(single[:1])), ("name_singular_aliases", ", ".join(single[1:])),
                     ("name_plural", "".join(many[:1])), ("name_plural_aliases", ", ".join(many[1:])),
                     ("def", "" if row is not None and row.text == "base" else st.described(("", e))),
                     ("definition", row.kind if row is not None else ""),
                     ("comment", _source(row)),
                     ("dimensionless", not _units.Unit(st.core, [("x", ("", e.key), 1)]).dimension), ("source_xml", e.source)):
            columns[k].append(v)
    return make_df([lgl(v) if k == "dimensionless" else chr_(v) for k, v in columns.items()], list(columns))


def valid_udunits_prefixes(sess, call, args):
    _quiet(sess, args)
    st, table = state(sess).names, _units._table().prefixes
    rows = [(p, [s for s, q in st.prefix_symbols.items() if q == p], float(fractions.Fraction(10) ** table[p])) for p in st.prefix_names]
    return make_df([chr_([s[0] for _, s, _ in rows]), chr_([", ".join(s[1:]) for _, s, _ in rows]), chr_([p for p, _, _ in rows]),
                    RVector("double", [v for _, _, v in rows])], ["symbol", "symbol_aliases", "name", "value"])


def _encodings(sess, v, ask=False):
    """The units a vector of strings or a symbolic_units gives; ask: None for one that is no unit."""
    if is_symbolic(v) or has_units(v):
        return [units_of(v)]
    out, names = [], state(sess).names
    for text in _strings(v, "units"):
        try:
            # ("K @ 273.15", a scale by its definition, as valid_udunits() gives them)
            out.append(one(names.scale_symbol(text)) if "@" in text and names.since(text) is None else state(sess).read(text))
        except Refused:
            if not ask:
                raise
            out.append(None)
    return out


def ud_are_convertible(sess, call, args):
    given = dict(args)
    a, b = _encodings(sess, given["from"], True), _encodings(sess, given["to"], True)
    n = max(len(a), len(b)) if a and b else 0
    pairs = [(a[i % len(a)], b[i % len(b)]) for i in range(n)]
    return lgl([p is not None and q is not None and state(sess).names.convertible(p, q) for p, q in pairs])


def ud_convert(sess, call, args):
    given = dict(args)
    x, a, b = given["x"], _encodings(sess, given["from"]), _encodings(sess, given["to"])
    if not _is_number(x):
        raise Refused("ud_convert() takes numbers")
    n = max(len(x.data), len(a), len(b)) if x.data and a and b else 0
    names, steps = state(sess).names, {}
    with reserve(n, "double"):
        out = []
        for i in range(n):
            pair = a[i % len(a)], b[i % len(b)]
            if pair not in steps:
                steps[pair] = converted(names, *pair)
            out += scaled(RVector("double", [x.data[i % len(x.data)]]), *steps[pair]).data
    return RVector("double", [None if e is None else float(e) for e in out])


def mixed_units(sess, call, args):
    raise NotSupported("different units for the elements of one vector (mixed_units)")


def load_units_xml(sess, call, args):
    raise NotSupported("load_units_xml()")


# ---------------------------------------------------------------- operators

_WORDS = {"&": "and", "|": "or", "!": "not"}


def ops(op):
    def run(sess, call, args):
        e1, e2 = args[0][1], args[1][1] if len(args) > 1 else None
        if op in _WORDS:
            raise Refused("numbers with units are neither TRUE nor FALSE: %s is not defined for them" % op)
        if e2 is None:
            a = units_of(e1)
            return with_units((yield _base(op, numbers(e1))), times(sess, a, RVector("double", [-1.0])) if op == "-" else a)
        if op == "^":
            return (yield from power(sess, e1, e2))
        x, a = as_quantity(sess, e1, "the left side of %s" % op)
        y, b = as_quantity(sess, e2, "the right side of %s" % op)
        if op in ("*", "/", "%/%", "%%") and (since_of(a) or since_of(b)):
            never_since(a, b)
        if op in ("*", "/"):
            return (yield from multiplied(sess, op, x, a, y, b, (_is_number(e1), _is_number(e2))))
        if op in ("%/%", "%%"):
            return (yield from divided(sess, op, x, a, y, b))
        if _blank(e1) and has_units(e2):
            a = b
        if op in ("+", "-"):
            moment = since_of(a), since_of(b)
            if moment != (None, None) and not (_blank(e1) or _blank(e2)):
                return (yield from clock(sess, op, x, a, y, b, *moment))
            out = yield _base(op, x, added(sess, e2, a))
            return with_units(out, sum_units(sess, op, a, b))
        return (yield _base(op, x, in_units(sess, e2, a)))
    return run


def sum_units(sess, op, a, b):
    """The units of a sum: two temperatures less one another are a difference, and so are two differences; in K too, which
    set_units(, degC) would else read as a temperature."""
    if isinstance(a, Unsettled) or isinstance(b, Unsettled):
        return Unsettled(a)
    if b == NONE or not state(sess).names.temperature(a):
        return a
    first, second = isinstance(a, Difference), isinstance(b, Difference)
    if op == "-" and first and not second:
        return Unsettled(a)     # (it has a temperature less than none in it)
    return Difference(a) if first == second and (first or op == "-") else tuple(a)


def duration(sess, moment):
    """The units of a difference of times since a moment: d for days since 1970-01-01."""
    return state(sess).names.read(moment[0])


def clock(sess, op, x, a, y, b, since, until):
    """Times since a moment: a time less a time is a duration, a time and a duration are a time."""
    if since and until and op == "-":
        return with_units((yield _base(op, x, in_units(sess, with_units(y, b), a))), duration(sess, since))
    if since and not until:
        return with_units((yield _base(op, x, in_units(sess, with_units(y, b), duration(sess, since)))), a)
    if until and not since and op == "+":
        return with_units((yield _base(op, in_units(sess, with_units(x, a), duration(sess, until)), y)), b)
    raise Refused("%s %s %s has no meaning: a time since a moment takes a duration" % (write(a), op, write(b)))


def divided(sess, op, x, a, y, b):
    """x %/% y, the whole number of times y goes into x in the simplified units of x/y, and x %% y, what is left, in
    the units of x."""
    names = state(sess).names
    up, down, f = names.simplified(joined(a[0], b[1]), joined(a[1], b[0]))
    if names.scales((up, down)) and not names.dimension(net(up, down)):
        # (degrees of two scales: 9 degF are 5 degC as differences; as temperatures neither goes into the other)
        size, zero = names.conversion(b, a, all(type(u) is Difference or not names.zero(u) for u in (a, b)))
        if zero:
            raise Refused("dividing temperatures on different scales, %s and %s, has no one meaning: convert them to K first"
                          % (write(a), write(b)))
        up, down, f, y = (), (), _units.ONE, scaled(y, size)
    out = yield _base(op, scaled(x, f), y)
    if op == "%/%":
        return with_units(out, calculated(sess, (_sorted(up), _sorted(down)), a, b))
    return with_units(scaled(out, f ** -1), calculated(sess, tuple(a), a, b))


def _root(k):
    """n where k is 1/n for a whole n > 1, else None."""
    n = round(1 / k) if abs(k) > 1e-300 else 0
    return n if abs(n) > 1 and 1 / n == k else None


def power(sess, e1, e2):
    k, b = as_quantity(sess, e2, "the power")
    k = in_units(sess, with_units(k, b), NONE)
    if not has_units(e1):
        # (2^x of a pure number x)
        return with_units((yield _base("^", as_quantity(sess, e1)[0], k)), NONE)
    x, a = numbers(e1), units_of(e1)
    if a == NONE:
        return with_units((yield _base("^", x, k)), calculated(sess, NONE, a))
    if len(k.data) != 1 or k.data[0] is None or k.data[0] != k.data[0] or math.isinf(k.data[0]):
        raise Refused("a value in %s is raised to one power, a number: its units have only one" % write(a))
    n = k.data[0]
    never_since(a)
    if n == 1:
        return with_units((yield _base("^", x, k)), a)
    if n == int(n):
        out = power_of(a, int(n))
    else:
        r = _root(n)
        if r is None:
            raise Refused("a value in %s can be raised to n or 1/n for a whole number n, not to %r" % (write(a), n))
        out = tuple(_part(symbols, abs(r), a) for symbols in a)
        out = out if r > 0 else out[::-1]
    return with_units((yield _base("^", x, k)), calculated(sess, out, a))


def _part(symbols, r, a):
    """The r-th root of a product of symbols."""
    if any(n % r for _, n in symbols):
        raise Refused("%s has no root of order %d among the units; convert the value to units whose powers divide by %d first"
                      % (write(a), r, r))
    return tuple((s, n // r) for s, n in symbols)


def matrix_product(sess, call, args):
    x, a = as_quantity(sess, args[0][1], "the left side of %*%")
    y, b = as_quantity(sess, args[1][1], "the right side of %*%")
    return (yield from multiplied(sess, "%*%", x, a, y, b, [_is_number(v) for _, v in args[:2]]))


# ---------------------------------------------------------------- mathematical functions

def _rest(args):
    return [(None if n == "..." else n, numbers(v) if v is not MISSING else v) for n, v in args[1:]]


def same(name):
    def run(sess, call, args):
        x = args[0][1]
        out = yield _base(name, numbers(x), *_rest(args))
        a = units_of(x)
        if name == "diff":
            moment = since_of(a)
            a = duration(sess, moment) if moment is not None else sum_units(sess, "-", a, a)
        return with_units(out, a)
    return run


def _nothing(v, args):
    """Whether sum() has nothing of v to add: it is empty, or all missing with na.rm = TRUE."""
    without = any(n == "na.rm" and isinstance(w, RVector) and w.data and w.data[0] for n, w in args)
    return not v.data or without and all(x is None or x != x for x in v.data)


def together(name):
    options = OPTIONS[name]

    def run(sess, call, args):
        values = [v for n, v in args if n not in options and v is not NULL]
        first = next((v for v in values if not _blank(v)), values[0])
        a = as_quantity(sess, first)[1]
        if name != "sum":
            a = mixed(sess, a, values)
        else:
            # (what is empty or left out doesn't make a sum a temperature, nor does the 0 that a sum of nothing is)
            some = [as_quantity(sess, v)[1] for v in values if not _blank(v) and not _nothing(v, args)]
            a = _like(some[0], tuple(a)) if some else calculated(sess, tuple(a), a)
            for b in some:
                a = sum_units(sess, "+", a, b)
        if name == "sum" and since_of(a):
            raise Refused("times since a moment can't be added up")
        into = added if name == "sum" else in_units
        out = yield _base(name, *[(None if n == "..." else n, v if v is NULL or n in options else into(sess, v, a)) for n, v in args])
        return with_units(out, a)
    return run


def bound(name):
    def run(sess, call, args):
        from ...mat import labelled
        a = mixed(sess, units_of(next(v for _, v in args if has_units(v))), [v for _, v in args])
        if len(call.args) != len(args):
            raise NotSupported("%s() of values with units called so" % name)
        given = [(n, v if v is NULL else in_units(sess, v, a))
                 for n, v in labelled(call, [(None if n == "..." else n, v) for n, v in args])]
        return with_units((yield _base(name, *given)), a)
    return run


def among(name):
    def run(sess, call, args):
        x, table = args[0][1], args[1][1]
        return (yield _base(name, numbers(x), in_units(sess, table, units_of(x)), *_rest(args[1:])))
    return run


def angles(name):
    def run(sess, call, args):
        if not state(sess).names.convertible(units_of(args[0][1]), NONE):
            # (?Math.units: "not meaningful", the numbers with a warning)
            sess.rill.warn("Operation %s not meaningful for units" % name, None)
            return (yield _base(name, numbers(args[0][1])))
        return with_units((yield _base(name, in_units(sess, args[0][1], NONE))), NONE)
    return run


def ratios(name):
    def run(sess, call, args):
        a = units_of(args[0][1])
        if not state(sess).names.convertible(a, NONE):
            raise Refused("%s() needs a pure number, not a value in %s: divide it by a value in the same units first" % (name, write(a)))
        out = yield _base(name, in_units(sess, args[0][1], NONE))
        return with_units(out, one("rad") if name in ("asin", "acos", "atan") else NONE)
    return run


def logarithm(name):
    def run(sess, call, args):
        a = units_of(args[0][1])
        level = "%s(re 1 %s)" % ({"log2": "lb", "log10": "lg"}.get(name, "ln"), write_powers(a).replace(" ", "."))
        raise Refused("the logarithm of a value in %s has a logarithmic unit, %s, and Sagebrush's units have none; "
                      "%s(drop_units(x)) is the logarithm of the number" % (write(a), level, name))
    return run


def undefined(name):
    def run(sess, call, args):
        options = OPTIONS.get(name, ())
        values = [v for n, v in args if n not in options and v is not NULL]
        a = next((units_of(v) for v in values if has_units(v) and units_of(v) != NONE), NONE)
        if name in ("prod", "cumprod") and has_units(values[0]) and units_of(values[0]) == NONE and \
                state(sess).names.convertible(a, NONE):
            # (pure numbers: 50 % is 0.5)
            return with_units((yield _base(name, *[(None if n == "..." else n, v if n in options or v is NULL else
                                                    in_units(sess, v, NONE)) for n, v in args])),
                              calculated(sess, NONE, *[units_of(v) for v in values if has_units(v)]))
        raise Refused("%s() is not defined for values with units%s" % (
            name, ": each number of factors would have units of its own" if name in ("prod", "cumprod") else ""))
    return run


def plain_numbers(name):
    def run(sess, call, args):
        return (yield _base(name, *[(None if n == "..." or i == 0 and n == "x" else n, numbers(v)) for i, (n, v) in enumerate(args)]))
    return run


KINDS = {"ops": ops, "same": same, "together": together, "bound": bound, "among": among, "angles": angles, "ratios": ratios,
         "logarithm": logarithm, "undefined": undefined, "numbers": plain_numbers}


def of_kind(kind, name):
    return _words(KINDS[kind](name))


def square_root(sess, call, args):
    return power(sess, args[0][1], RVector("double", [0.5]))


def sign(sess, call, args):
    # (the sign of a length is a number)
    return with_units((yield _base("sign", numbers(args[0][1]))), NONE)


def weighted_mean(sess, call, args):
    x = args[0][1]
    return with_units((yield _base("weighted.mean", numbers(x), *_rest(args))), units_of(x))


def seq(sess, call, args):
    given = {n: v for n, v in args if n != "..."}
    first = given.get("from", given.get("to"))
    if first is None:
        raise Refused("seq() of values with units needs from or to")
    if not has_units(first):
        first = with_units(*as_quantity(sess, first))
    a = mixed(sess, units_of(first), [given[n] for n in ("from", "to") if n in given])
    if "by" in given and has_units(given["by"]) and isinstance(units_of(given["by"]), Unsettled):
        a = Unsettled(a)
    out = []
    for n, v in args:
        if n in ("from", "to"):
            v = in_units(sess, v, a)
        elif n == "by":
            # (a step is a difference: 9 degF is 5 degC)
            moment = since_of(a)
            v = in_units(sess, v, a if moment is None else duration(sess, moment), difference=not isinstance(a, Unsettled))
        out.append((None if n == "..." else n, v))
    return with_units((yield _base("seq", *out)), a)


# ---------------------------------------------------------------- parts of a value

def part(name):
    def run(sess, call, args):
        x = args[0][1]
        # (x[y] with y in units: a place has none)
        return with_units((yield _base(name, numbers(x), *[(n, v if v is MISSING else numbers(v)) for n, v in args[1:]])), units_of(x))
    return run


def put(name):
    def run(sess, call, args):
        x, value = args[0][1], next(v for n, v in args if n == "value")
        a = mixed(sess, units_of(x), [x, value])
        rest = [(None if n == "..." else n, v if v is MISSING else numbers(v)) for n, v in args[1:] if n != "value"]
        return with_units((yield _base(name, numbers(x), *rest, ("value", in_units(sess, value, a)))), a)
    return run


def as_list(sess, call, args):
    x = args[0][1]
    a, names = units_of(x), attr(x, "names")
    with reserve(len(x.data), "list"):
        return RList([with_units(RVector("double", [e]), a) for e in x.data], None if names is None else {"names": names})


def as_date(sess, call, args):
    x = args[0][1]
    days = in_units(sess, x, one("days since 1970-01-01"))
    return RVector("double", days.data, dict({k: v for k, v in (days.attrs or {}).items() if k == "names"}, **{"class": chr_(["Date"])}))


def all_equal(sess, call, args):
    given = dict(args)
    x, y = given["target"], given["current"]
    if not has_units(x):
        x = with_units(*as_quantity(sess, x))
    try:
        y = in_units(sess, y, units_of(x))
    except Refused as e:
        return chr_([str(e)])
    return (yield _base("all.equal", numbers(x), y, *[(None if n == "..." else n, v) for n, v in args if n not in ("target", "current")]))


# ---------------------------------------------------------------- printing

def format_units(sess, call, args):
    x = args[0][1]
    texts = yield _base("format", numbers(x), *_rest(args))
    shown = " " + state(sess).shown(units_of(x))
    with reserve(len(texts.data), "character", extra_bytes=len(texts.data) * len(shown)):
        return RVector("character", [t + shown for t in texts.data], texts.attrs)


def column(sess, v, digits):
    """What a data frame shows of a column: its units, and each value with them."""
    from ...fmt import Options, format_elements
    from ...adapt import view
    st, options = state(view(sess)), sess.options
    shown = st.shown(units_of(v))
    digits = options["digits"] if digits is None else digits
    texts = format_elements(RVector("double", v.data), False, Options(digits, options["scipen"], options["width"]))
    with reserve(len(texts), "character", extra_bytes=len(texts) * len(shown)):
        return shown, ["%s %s" % (t, shown) for t in texts]


def _kind(a):
    return type(a) if isinstance(a, Difference) else tuple


def alike(sess, v, first):
    """The numbers of v in the units of first, for one column made of both."""
    from ...adapt import view
    try:
        a, b = units_of(first), units_of(v)
        if state(view(sess)).names.temperature(a) and _kind(a) != _kind(b):
            raise Refused("temperatures and differences of temperatures, in %s and %s, are put together" % (write(a), write(b)))
        return in_units(view(sess), v, a)
    except (Refused, _units.UnitError) as e:
        raise RError(str(e))


def print_units(sess, call, args):
    x, shown = args[0][1], state(sess).shown(units_of(args[0][1]))
    if len(x.data) == 1 and attr(x, "dim") is None:
        texts = yield _base("format", RVector("double", list(x.data)), *_rest(args))
        sess.out("%s %s\n" % (texts.data[0], shown))
    else:
        sess.out("Units: %s\n" % shown)
        yield _base("print", numbers(x), *_rest(args))
    return Invisible(x)


def str_units(sess, call, args):
    x = args[0][1]
    sess.out(" Units: %s" % state(sess).shown(units_of(x)))
    yield _base("str", numbers(x), *_rest(args))
    return Invisible(NULL)


def summary_units(sess, call, args):
    x = args[0][1]
    out = yield _base("summary", numbers(x), *_rest(args))
    return with_units(RVector("double", out.data, {"names": out.attrs["names"]}), units_of(x))


def print_symbolic(sess, call, args):
    sess.out(state(sess).shown(units_of(args[0][1])) + "\n")
    return Invisible(args[0][1])


def symbolic_text(sess, call, args):
    return chr_([state(sess).write(units_of(args[0][1]))])


def symbolic_equal(wanted):
    def run(sess, call, args):
        a, b = args[0][1], args[1][1]
        if isinstance(b, RVector) and b.type == "character":
            a, b = b, a
        if isinstance(a, RVector) and a.type == "character":
            a = symbolic(state(sess).read(_text(a, "a unit")))
        if not is_symbolic(a) or not is_symbolic(b):
            raise Refused("units are compared with units or a string")
        a, b = units_of(a), units_of(b)
        same = all(sorted(p) == sorted(q) for p, q in zip(a, b))
        return lgl([same == wanted])
    return run


def plot_units(sess, call, args):
    st, given = state(sess), dict(args)
    x, y = given["x"], given.get("y")
    written = {}
    rest = [e for n, e in call.args if n is None]
    for n in ("x", "y"):
        written[n] = next((e for m, e in call.args if m == n), None) or (rest.pop(0) if rest else None)

    def label(n, v):
        e = written[n]
        lab = "" if e is None else deparse_name(e)
        return chr_([_labelled(st, lab, units_of(v)) if has_units(v) else lab])
    out = [(None, numbers(x))]
    if y is not None:
        out.append((None, numbers(y)))
    sides = {"xlab": label("x", x), "ylab": label("y", y)} if y is not None else {"ylab": label("x", x)}
    for n, v in sides.items():
        if given.get(n, NULL) is NULL:
            out.append((n, v))
    out += [(None if n == "..." else n, v) for n, v in args if n not in ("x", "y") and v is not NULL]
    yield _base("plot", *out)
    return Invisible(NULL)


TABLE = {name: _words(f) for name, f in {
    "set_units": set_units, "as_units": as_units, "make_units": make_units, "units": units, "units<-": units_assign,
    "drop_units": drop_units, "deparse_unit": deparse_unit, "as_difftime": as_difftime, "convert_to_base": convert_to_base,
    "install_unit": install_unit, "remove_unit": remove_unit, "keep_units": keep_units, "make_unit_label": make_unit_label,
    "mixed_units": mixed_units, "load_units_xml": load_units_xml, "ud_are_convertible": ud_are_convertible,
    "ud_convert": ud_convert, "units_options": units_options, "valid_udunits": valid_udunits,
    "valid_udunits_prefixes": valid_udunits_prefixes,
    "sqrt.units": square_root, "sign.units": sign, "%*%.units": matrix_product, "weighted.mean.units": weighted_mean,
    "seq.units": seq, "format.units": format_units, "print.units": print_units, "str.units": str_units,
    "summary.units": summary_units, "print.symbolic_units": print_symbolic, "format.symbolic_units": symbolic_text,
    "as.character.symbolic_units": symbolic_text, "==.symbolic_units": symbolic_equal(True), "!=.symbolic_units": symbolic_equal(False),
    "as.list.units": as_list, "as.Date.units": as_date, "all.equal.units": all_equal, "plot.units": plot_units,
    "[.units": part("["), "[[.units": part("[["), "[<-.units": put("[<-"), "[[<-.units": put("[[<-"),
}.items()}
