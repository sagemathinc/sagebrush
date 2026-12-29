"""Units of measurement: the exact core under Sage's units, MATLAB's symunit and R's units package (design/units.md).

One table (table.py) and, on it, products, quotients and rational powers of units, whether two are convertible, the
exact factor between them, reading and writing of unit expressions, and temperatures, where a point on a scale and a
difference are kept apart: a conversion between scales with different zeros is refused until the caller says which.

    from _units import Units
    U = Units()
    a, b = U.parse("mi/h"), U.parse("km/h")
    a.factor(b)                       1.609344 as a Factor: exact, q^(1/n) times powers of pi and measured constants
    U.parse("kg.m2.s-2").convertible(U.parse("J"))
    U.parse("degF").conversion(U.parse("degC"), absolute=True)      (5/9, -160/9): y = 5/9 x - 160/9

A front end makes a Units of its own: with its language's names for the table's units, its kinds that count as
numbers (radians in R), and the units its users define.  Nothing here prints or guesses; every refusal is a UnitError.
"""

from fractions import Fraction
from math import gcd as _gcd


class UnitError(ValueError):
    """An operation on units that has no right answer."""


class UnknownUnit(UnitError):
    """A name that is no unit; .name is the name."""

    def __init__(self, name):
        super().__init__("unknown unit: %s" % name)
        self.name = name


class Incompatible(UnitError):
    """Two units of different dimensions; .source and .target are the two."""

    def __init__(self, a, b):
        super().__init__("cannot convert %s (%s) to %s (%s)" % (a, a.dimension_text(), b, b.dimension_text()))
        self.source, self.target = a, b


class OffsetError(UnitError):
    """A temperature scale with a zero of its own where only a difference, or only a point on the scale, has a meaning."""


# ------------------------------------------------------------------ exact factors

def _root(a, n):
    """The integer n-th root of a >= 0, rounded down."""
    if a < 2:
        return a
    x = 1 << -(-a.bit_length() // n)
    while True:
        y = ((n - 1) * x + a // x ** (n - 1)) // n
        if y >= x:
            return x
        x = y


def _exact_root(q, n):
    r, s = _root(q.numerator, n), _root(q.denominator, n)
    return Fraction(r, s) if r ** n == q.numerator and s ** n == q.denominator else None


def _primes(n):
    p = 2
    while p * p <= n:
        if n % p == 0:
            yield p
            while n % p == 0:
                n //= p
        p += 1
    if n > 1:
        yield n


def _pi(bits):
    """floor(pi*2^bits) to within a unit or two (Machin's formula, pi/4 = 4 atan(1/5) - atan(1/239))."""
    one = 1 << bits + 16

    def atan(k):
        t = total = one // k
        n, k2, sign = 3, k * k, -1
        while t:
            t //= k2
            total += sign * (t // n)
            n, sign = n + 2, -sign
        return total
    return (4 * (4 * atan(5) - atan(239))) >> 16


class Factor:
    """A number other than 0 kept exactly: q^(1/n) times rational powers of constants, pi or measured ones ("m_u").

    q (a Fraction), n and constants (a dict name -> exponent) are its parts, n as small as it can be, so that equal
    numbers have equal parts.  (A negative one, q < 0, has n = 1: UDUNITS' degree_west is -1 degree_east.)  exact: no measured constant is left in it.  float(f) is the nearest double."""

    __slots__ = ("q", "n", "_c")

    def __init__(self, q=1, n=1, constants=()):
        q = Fraction(q)
        if not q or q < 0 and n != 1:
            raise UnitError("a unit's factor cannot be zero" if not q else "a negative factor has no root here")
        for p in _primes(n):
            while n % p == 0:
                r = _exact_root(q, p)
                if r is None:
                    break
                q, n = r, n // p
        self.q, self.n = q, n
        self._c = tuple(sorted((k, Fraction(e)) for k, e in dict(constants).items() if e))

    @property
    def constants(self):
        return dict(self._c)

    @property
    def exact(self):
        return all(k == "pi" for k, _ in self._c)

    @property
    def rational(self):
        """The number as a Fraction, or None if it isn't one."""
        return self.q if self.n == 1 and not self._c else None

    def __mul__(self, o):
        if not isinstance(o, Factor):
            o = Factor(o)
        n = self.n * o.n // _gcd(self.n, o.n)
        c = dict(self._c)
        for k, e in o._c:
            c[k] = c.get(k, 0) + e
        return Factor(self.q ** (n // self.n) * o.q ** (n // o.n), n, c)

    __rmul__ = __mul__

    def __pow__(self, e):
        e = Fraction(e)
        if not e:
            return Factor()
        if self.q < 0 and e.denominator != 1:
            raise UnitError("a negative factor has no root here")
        return Factor(self.q ** e.numerator, self.n * e.denominator, {k: x * e for k, x in self._c})

    def __truediv__(self, o):
        return self * (o if isinstance(o, Factor) else Factor(o)) ** -1

    def __rtruediv__(self, o):
        return Factor(o) * self ** -1

    def __eq__(self, o):
        if isinstance(o, (int, Fraction)):
            return self.rational == o
        return isinstance(o, Factor) and (self.q, self.n, self._c) == (o.q, o.n, o._c)

    def __hash__(self):
        return hash(self.q) if self.rational is not None else hash((self.q, self.n, self._c))

    def approx(self, bits=80):
        """A Fraction within about 2^-bits of the number, relatively (a measured constant at its recommended value)."""
        if self.rational is not None:
            return self.q
        # (each constant c^(a/b) goes under one root with q: the number is r^(1/m))
        m = self.n
        for _, e in self._c:
            m = m * e.denominator // _gcd(m, e.denominator)
        sign, r = -1 if self.q < 0 else 1, abs(self.q) ** (m // self.n)
        for k, e in self._c:
            v = Fraction(_pi(bits + 32), 1 << bits + 32) if k == "pi" else _table().constants[k][0]
            r *= v ** int(e * m)
        if m == 1:
            return sign * r
        # (2^(m*s) r has a root of at least bits + 8 binary digits)
        s = max(0, bits + 8 - (r.numerator.bit_length() - r.denominator.bit_length()) // m)
        return Fraction(sign * _root((r.numerator << m * s) // r.denominator, m), 1 << s)

    def __float__(self):
        r = self.approx()
        return r.numerator / r.denominator

    def uncertainty(self):
        """The relative standard uncertainty as a float: 0.0 for an exact number, None where a source states none."""
        t = 0.0
        for k, e in self._c:
            if k != "pi":
                v, u = _table().constants[k][:2]
                if u is None:
                    return None
                t += float(e * u / v) ** 2
        return t ** 0.5

    def __repr__(self):
        q = str(self.q) if self.n == 1 else "(%s)^(1/%d)" % (self.q, self.n)
        parts = [] if q == "1" and self._c else [q]
        return "*".join(parts + [k if e == 1 else "%s^%s" % (k, e if e.denominator == 1 else "(%s)" % e) for k, e in self._c])


ONE = Factor()


# ------------------------------------------------------------------ the table

class _Row:
    __slots__ = ("name", "symbols", "aliases", "prefixes", "text", "source", "kind", "value")

    def __init__(self, name, symbols, aliases, prefixes, text, source, kind):
        self.name, self.symbols, self.aliases = name, symbols, aliases
        self.prefixes, self.text, self.source, self.kind = prefixes, text, source, kind
        self.value = None   # (factor, dimension, zero) once it is asked for


def _measured(text):
    """1.234(56)e-7 as (value, standard uncertainty); 1.234(~): None for the uncertainty."""
    head, _, rest = text.partition("(")
    u, _, exp = rest.partition(")")
    return Fraction(head + exp), None if u == "~" else Fraction(int(u)) * Fraction("1" + exp) / 10 ** len(head.partition(".")[2])


class _Table:
    def __init__(self):
        from . import table as T
        self.letters, self.kinds, self.base = [], {}, {}
        for line in T.DIMENSIONS.split("\n"):
            if line:
                k, kind, unit = line.split()
                self.letters.append(k)
                self.kinds[k], self.base[k] = kind, unit
        self.letter_of = {u: k for k, u in self.base.items()}
        self.prefixes, self.prefix_symbols = {}, {}
        for line in T.PREFIXES.split("\n"):
            if line:
                name, symbol, e = line.split()
                self.prefixes[name] = int(e)
                self.prefix_symbols.setdefault(symbol, name)
        self.constants = {"pi": None}
        for line in T.CONSTANTS.split("\n"):
            if line:
                name, value, source = line.split(None, 2)
                self.constants[name] = _measured(value) + (source,)
        self.rows, self.names, self.symbols, self.sections = {}, {}, {}, {}
        kind = None
        for line in T.UNITS.split("\n"):
            if line.startswith("#"):
                kind, _, dim = line[2:].partition(": ")
                self.sections[kind] = dim
            elif line:
                name, symbols, aliases, p, text, source = [c.strip() for c in line.split("|")]
                row = self.rows[name] = _Row(name, tuple(symbols.split()), tuple(aliases.split()), p == "p", text, source, kind)
                for n in (name,) + row.aliases:
                    self.names[n] = name
                for n in row.symbols:
                    self.symbols[n] = name


_the_table = []


def _table():
    if not _the_table:
        _the_table.append(_Table())
    return _the_table[0]


# ------------------------------------------------------------------ units

class Unit:
    """A unit: a scale (a Factor) times rational powers of named units, in the order they were written.

    Made by a Units (parse, unit); immutable.  items is a tuple of (shown, key, exponent): the name as written, the
    unit it stands for, (prefix or "", name), and a Fraction."""

    __slots__ = ("units", "scale", "items", "_value")

    def __init__(self, units, items=(), scale=ONE):
        merged, order = {}, []
        for shown, key, e in items:
            if key in merged:
                merged[key][1] += e
            else:
                merged[key] = [shown, Fraction(e)]
                order.append(key)
        self.units, self.scale = units, scale
        self.items = tuple((merged[k][0], k, merged[k][1]) for k in order if merged[k][1])
        self._value = None

    # --- arithmetic
    def __mul__(self, o):
        if isinstance(o, Unit):
            return Unit(self.units, self.items + o.items, self.scale * o.scale)
        if isinstance(o, (int, Fraction, Factor)):
            return Unit(self.units, self.items, self.scale * o)
        return NotImplemented

    __rmul__ = __mul__

    def __pow__(self, e):
        e = Fraction(e)
        return Unit(self.units, [(s, k, x * e) for s, k, x in self.items], self.scale ** e)

    def __truediv__(self, o):
        return self * o ** -1 if isinstance(o, Unit) else self * (1 / Fraction(o) if isinstance(o, int) else o ** -1)

    def __rtruediv__(self, o):
        return self ** -1 * o

    def __eq__(self, o):
        """The same units to the same powers, however they are ordered (m and cm are different; see same_size)."""
        return isinstance(o, Unit) and self.scale == o.scale and {k: e for _, k, e in self.items} == {k: e for _, k, e in o.items}

    def __hash__(self):
        return hash((self.scale, frozenset((k, e) for _, k, e in self.items)))

    # --- what it measures
    def _evaluate(self):
        if self._value is None or self._value[2] != self.units._version:
            f, d = self.scale, {}
            for _, key, e in self.items:
                g, dim, _zero = self.units._key_value(key)
                f = f * g ** e
                for k, x in dim.items():
                    d[k] = d.get(k, 0) + x * e
            self._value = (f, {k: x for k, x in d.items() if x}, self.units._version)
        return self._value

    @property
    def si(self):
        """Its size in the coherent SI unit of its dimension (a Factor); a temperature scale's, that of a degree."""
        return self._evaluate()[0]

    @property
    def dimension(self):
        """The exponents of the base quantities, {"L": 1, "T": -2}: only the ones that aren't 0."""
        return dict(self._evaluate()[1])

    def dimension_text(self):
        """The dimension in words: length/time^2, or number."""
        t = _table()
        d = self._evaluate()[1]
        return _write([(t.kinds.get(k, k[1:]), d[k]) for k in self._letters(d)]) or "number"

    @staticmethod
    def _letters(d):
        """The base quantities of d in the table's order, then the user's own ("=name")."""
        t = _table()
        return [k for k in t.letters if k in d] + sorted(k for k in d if k not in t.kinds)

    def base(self):
        """(the size, the product of base units) the unit is equal to: (381/1250, meter) for foot."""
        t, d = _table(), self._evaluate()[1]
        return self.si, Unit(self.units, [(self.units._shown(t.base.get(k, k)), ("", t.base.get(k, k)), d[k]) for k in self._letters(d)])

    def convertible(self, o):
        return self._evaluate()[1] == o._evaluate()[1]

    def same_size(self, o):
        """Whether one of these is one of those (N m and J)."""
        return self.convertible(o) and self.si == o.si and self.zero == o.zero

    # --- conversion
    def scales(self):
        """The names as written of its units whose scale has a zero of its own (celsius, fahrenheit)."""
        return [s for s, key, _ in self.items if self.units._key_value(key)[2]]

    @property
    def zero(self):
        """What is added to a value in this unit to measure from the absolute zero: 273.15 for celsius, 0 for kelvin and
        for every unit with no zero of its own.  None for one in which a point on a scale has no meaning (celsius/m)."""
        if not self.scales():
            return Fraction(0)
        if len(self.items) == 1 and self.items[0][2] == 1 and self.scale == 1:
            return self.units._key_value(self.items[0][1])[2]
        return None

    def factor(self, o):
        """How many of o one of this is, exactly (a Factor).  For temperature scales, of a difference: use conversion()
        where the values may be points on a scale."""
        if not self.convertible(o):
            raise Incompatible(self, o)
        return self.si / o.si

    def conversion(self, o, absolute=None):
        """(f, s), a Factor and a Fraction: x of this unit are f*x + s of o.

        absolute: True, the values are points on a scale (20 degC is 293.15 K); False, differences (20 degC warmer is 20 K
        warmer).  None: refused with an OffsetError where the two would not agree."""
        f = self.factor(o)
        if absolute is False:
            return f, Fraction(0)
        a, b = self.zero, o.zero
        if a is None or b is None:
            name = (self if a is None else o).scales()[0]
            if absolute or self.scales() != o.scales():
                raise OffsetError("%s is a temperature scale with a zero of its own: in %s only a difference of temperature has a meaning" % (name, self if a is None else o))
            return f, Fraction(0)
        if absolute is None and (a or b) and not self.same_size(o):
            raise OffsetError("converting %s to %s: say whether the value is a temperature or a difference of temperatures" % (self, o))
        if not a:
            return f, -b
        r = f.rational
        if r is None:
            raise OffsetError("cannot convert points on the scale %s to %s exactly" % (self, o))
        return f, a * r - b

    # --- writing
    def text(self, style="expression", symbols=False):
        """style "expression": kg*m^2/s^2; "exponents": kg.m2.s-2.  symbols: the table's symbols (kg), not the names as written."""
        it = [(self.units.symbol_of(k) if symbols else s, e) for s, k, e in self.items]
        t = _write_exponents(it) if style == "exponents" else _write(it)
        if self.scale == 1:
            return t or "1"
        q = repr(self.scale)
        return q if not self.items else (q + ("." if style == "exponents" else "*") + t if not t.startswith("1/") else q + t[1:])

    def __str__(self):
        return self.text()

    def __repr__(self):
        return "<Unit %s>" % self.text()


def _power(name, e):
    return name if e == 1 else "%s^%s" % (name, e if e.denominator == 1 else "(%s)" % e)


def _write(items):
    up = [_power(s, e) for s, e in items if e > 0]
    down = [_power(s, -e) for s, e in items if e < 0]
    if not down:
        return "*".join(up)
    return ("*".join(up) or "1") + "/" + (down[0] if len(down) == 1 else "(%s)" % "*".join(down))


def _write_exponents(items):
    # (a name that ends in a digit, or a power that isn't whole, keeps its ^)
    return ".".join(s if e == 1 else "%s%s%s" % (s, "^" if s[-1:].isdigit() or e.denominator != 1 else "", e if e.denominator == 1 else "(%s)" % e) for s, e in items)


# ------------------------------------------------------------------ a language's units

class Units:
    """The units under one language's names.

    names: {name: definition}, the language's own names, each a unit of the table or an expression in the table's units
    ("year": "year_365").  plain: also the table's own names, symbols and prefixes (False: only the language's).
    prefixes: True, the SI prefixes on the units that take them; "all", on every unit (UDUNITS), and either form with
    either (kmeter); False, none; a dict {prefix as written: exponent of ten} gives others.  prefixable: a set of names, instead of the table's column.
    equate: dimensions that count as others here, {"A": {}, "S": {}} for radians and steradians that are numbers,
    {"S": {"A": 2}} for a steradian that is a square radian."""

    def __init__(self, names=None, plain=True, prefixes=True, prefixable=None, equate=None):
        t = _table()
        self._own = {}        # name -> _Row, the language's and the user's
        self._plain, self._prefixes, self._prefixable = plain, prefixes, prefixable
        self._equate = equate or {}
        self._version, self._busy, self._names_of = 0, [], {}
        for name, text in (names or {}).items():
            row = t.rows.get(t.names.get(text) or t.symbols.get(text))
            if row is not None:
                self._own[name] = row
                if name == row.name or row.name not in self._names_of:
                    self._names_of[row.name] = name
            else:
                self._own[name] = _Row(name, (), (), False, text, "", "language")

    # --- names
    def _row(self, name):
        """The row behind a name without a prefix, or None."""
        r = self._own.get(name)
        if r is None and self._plain:
            t = _table()
            n = t.names.get(name) or t.symbols.get(name)
            r = t.rows[n] if n else None
        return r

    def _takes_prefix(self, name, row):
        if self._prefixes == "all":
            return True
        return name in self._prefixable if self._prefixable is not None else row.prefixes

    def lookup(self, name):
        """The key (prefix, unit) a name stands for, or None.  A unit's own name wins over a prefix's reading of it."""
        row = self._row(name)
        if row is not None:
            return "", self._id(row)
        if self._prefixes:
            t = _table()
            if isinstance(self._prefixes, dict):
                found = [(p, p, name[len(p):]) for p in self._prefixes if name.startswith(p)]
            else:
                # (prefix names go with names, prefix symbols with symbols)
                found = [(p, p, name[len(p):]) for p in t.prefixes if name.startswith(p)]
                found += [(p, s, name[len(s):]) for s, p in t.prefix_symbols.items() if name.startswith(s)]
            for p, written, rest in sorted(found, key=lambda f: -len(f[1])):
                row = self._row(rest) if rest else None
                if row is None or not self._takes_prefix(rest, row):
                    continue
                # (neither kilom nor kmeter)
                if self._prefixes is True and (rest not in row.symbols if written != p else rest in row.symbols and rest != row.name):
                    continue
                return p, self._id(row)
        return None

    def _id(self, row):
        """The name in a key: the table's, or "=" and the name for a unit that isn't the table's."""
        return row.name if row is _table().rows.get(row.name) else "=" + row.name

    def _of_id(self, name):
        row = self._own.get(name[1:]) if name[0] == "=" else _table().rows.get(name)
        if row is None:
            raise UnknownUnit(name.lstrip("="))
        return row

    def is_unit(self, name):
        return self.lookup(name) is not None

    def unit(self, name):
        """The unit of that name alone (no expression)."""
        key = self.lookup(name)
        if key is None:
            raise UnknownUnit(name)
        return Unit(self, [(name, key, 1)])

    def _shown(self, canonical):
        return self._names_of.get(canonical, canonical.lstrip("="))

    def symbol_of(self, key):
        """The symbol of a key: km; its name where it has none."""
        prefix, name = key
        t = _table()
        row = self._of_id(name)
        if row.symbols:
            return next((s for s, p in t.prefix_symbols.items() if p == prefix), "") + row.symbols[0]
        return prefix + self._shown(name)

    def source(self, name):
        """(definition, where it is from) of a unit, for a help text."""
        key = self.lookup(name)
        if key is None:
            raise UnknownUnit(name)
        row = self._of_id(key[1])
        return row.text, row.source

    # --- the user's own
    def define(self, name, text, symbols=(), prefixes=False):
        """A new unit: name = the expression text ("12 foot", "K @ 273.15"), or "base" for one of its own kind."""
        if self.lookup(name) is not None:
            raise UnitError("the unit %s is already defined" % name)
        row = _Row(name, tuple(symbols), (), prefixes, text, "", None)
        self._own[name] = row
        try:
            if text != "base":
                self._row_value(row)
        except BaseException:
            del self._own[name]
            raise
        for s in symbols:
            self._own.setdefault(s, row)
        self._version += 1
        return self.unit(name)

    def remove(self, name):
        """Take back a unit that define() made (a name the table has keeps its meaning)."""
        row = self._own.get(name)
        if row is None or row is _table().rows.get(row.name):
            raise UnknownUnit(name)
        for n in [n for n, r in self._own.items() if r is row]:
            del self._own[n]
        self._version += 1

    # --- values
    def _row_value(self, row):
        """(factor, dimension, zero) of a row."""
        name = row.name
        if row.value is None:
            if row.text == "base":
                row.value = (ONE, {_table().letter_of[name] if row.source else "=" + name: Fraction(1)}, Fraction(0))
            else:
                if name in self._busy:
                    raise UnitError("the unit %s is defined by itself" % name)
                self._busy.append(name)
                try:
                    # (a definition of the table or of a language is in the table's units, a user's in the language's)
                    ours = bool(row.source) or row.kind == "language"
                    body, _, zero = row.text.partition("@") if "@ " in row.text else (row.text, "", "0")
                    u = (_plain_units() if ours else self).parse(body, constants=ours)
                    zero = Fraction(zero.strip())
                    if u.scales() and len(u.items) == 1 and u.items[0][2] == 1:
                        # (another name of celsius is that scale; 2 celsius would be a scale nobody has said the zero of)
                        if u.scale != 1 or zero:
                            raise UnitError("cannot define %s as %s, which has a zero of its own: write it in kelvin, 2 K @ 10" % (name, body.strip()))
                        zero = u.zero
                    row.value = (u.si, u.dimension, zero)
                finally:
                    self._busy.pop()
        return row.value

    def _key_value(self, key):
        prefix, name = key
        f, d, zero = self._row_value(self._of_id(name))
        for k in self._equate:
            if k in d:
                d = dict(d)
                e = d.pop(k)
                for j, x in self._equate[k].items():
                    d[j] = d.get(j, 0) + x * e
        if prefix:
            n = self._prefixes[prefix] if isinstance(self._prefixes, dict) else _table().prefixes[prefix]
            f, zero = f * Fraction(10) ** n, zero / Fraction(10) ** n
        return f, d, zero

    def constant(self, name):
        """(value, standard uncertainty or None, source) of a measured constant in a Factor, "m_u"."""
        return _table().constants[name]

    # --- reading
    def parse(self, text, constants=False):
        """A unit expression as a Unit: m/s^2, kg.m2.s-2, kg m²/s², km/h, 1/2 ft, J per mol, m^(1/2).

        Products: *, ·, ., × or a space; quotients: / or per, which divide by the next factor alone, and everything goes
        from left to right (J/kg/K, or J/(kg K); J/kg K is (J/kg)*K).  A power is ^2, **2, ², or whole digits right
        after a symbol.  Numbers are read exactly; pi is a number."""
        return _Reader(self, text, constants).read()

    # --- systems of units
    def express(self, unit, basis):
        """unit as a Factor and a product of powers of the units of basis (a list of Units with independent
        dimensions): the base of a system of units.  Incompatible where the basis doesn't reach it."""
        rows = [dict(b.dimension) for b in basis]
        letters = sorted(set(unit.dimension).union(*rows))
        # (solve sum x_i dim(b_i) = dim(unit) by elimination, over the rationals)
        m = [[Fraction(r.get(k, 0)) for r in rows] + [Fraction(unit.dimension.get(k, 0))] for k in letters]
        at, used = 0, []
        for j in range(len(basis)):
            i = next((i for i in range(at, len(m)) if m[i][j]), None)
            if i is None:
                continue
            m[at], m[i] = m[i], m[at]
            m[at] = [v / m[at][j] for v in m[at]]
            for i in range(len(m)):
                if i != at and m[i][j]:
                    m[i] = [v - m[i][j] * w for v, w in zip(m[i], m[at])]
            used.append(j)
            at += 1
        if any(row[-1] for row in m[at:]):
            raise Incompatible(unit, Unit(self, [t for b in basis for t in b.items]))
        out = Unit(self)
        for row, j in zip(m, used):
            out = out * basis[j] ** row[-1]
        return unit.si / out.si, out


_plain = []


def _plain_units():
    if not _plain:
        _plain.append(Units())
    return _plain[0]


# ------------------------------------------------------------------ the reader

_SUPERSCRIPTS = {"⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-", "⁺": "+"}
_SIGNS = "°'\"′″%‰℃℉"
_TIMES = "*·⋅×."


class _Reader:
    def __init__(self, units, text, constants):
        self.u, self.s, self.i, self.constants = units, text, 0, constants

    def fail(self, what="cannot read the unit"):
        raise UnitError("%s %r at character %d" % (what, self.s, self.i + 1))

    def space(self):
        while self.i < len(self.s) and self.s[self.i].isspace():
            self.i += 1

    def read(self):
        self.space()
        if self.i == len(self.s):
            return Unit(self.u)
        r = self.product()
        if self.i < len(self.s):
            self.fail()
        return r

    def product(self):
        r = self.power()
        while True:
            self.space()
            c = self.s[self.i:self.i + 1]
            if not c or c == ")":
                return r
            if c == "/":
                self.i += 1
                r = r / self.power()
            elif self.s[self.i:self.i + 3].lower() == "per" and not self.s[self.i + 3:self.i + 4].strip():
                self.i += 3
                r = r / self.power()
            else:
                if c in _TIMES and self.s[self.i:self.i + 2] != "**":
                    self.i += 1
                    if c == "." and self.s[self.i:self.i + 1] in tuple(".0123456789"):
                        self.fail()     # (m2.5: neither a product nor a power that can be told apart)
                elif c == "-" and self.s[self.i + 1:self.i + 2].isalpha():
                    self.i += 1     # (kilogram-meter)
                r = r * self.power()

    def power(self):
        self.space()
        a = self.atom()
        self_i = self.i
        self.space()
        if self.s[self.i:self.i + 2] == "**":
            self.i += 2
        elif self.s[self.i:self.i + 1] == "^":
            self.i += 1
        else:
            self.i = self_i
            j = self.i
            while self.s[j:j + 1] in _SUPERSCRIPTS and j < len(self.s):
                j += 1
            if j == self.i:
                return a
            e = "".join(_SUPERSCRIPTS[c] for c in self.s[self.i:j])
            self.i = j
            try:
                return a ** int(e)
            except ValueError:
                self.fail("cannot read the exponent in")
        self.space()
        return a ** self.exponent()

    def exponent(self):
        if self.s[self.i:self.i + 1] == "(":
            j = self.s.find(")", self.i)
            t, self.i = self.s[self.i + 1:j] if j > 0 else self.fail(), j + 1
        else:
            j = self.i
            if self.s[j:j + 1] in ("+", "-"):
                j += 1
            while self.s[j:j + 1].isdigit() or (self.s[j:j + 1] == "." and self.s[j + 1:j + 2].isdigit()):
                j += 1
            t, self.i = self.s[self.i:j], j
        try:
            return Fraction(t.replace(" ", ""))
        except (ValueError, ZeroDivisionError):
            self.fail("cannot read the exponent in")

    def atom(self):
        s, i = self.s, self.i
        c = s[i:i + 1]
        if c == "(":
            self.i += 1
            r = self.product()
            if s[self.i:self.i + 1] != ")":
                self.fail()
            self.i += 1
            return r
        if c.isdigit() or (c == "." and s[i + 1:i + 2].isdigit()):
            return self.number()
        if c == "-" and not s[:i].strip():
            self.i += 1     # (-1 degree)
            return self.number() * -1 if s[i + 1:i + 2].isdigit() else self.fail()
        if c == "@" and self.constants:
            j = self.word(i + 1)
            self.i = j
            return Unit(self.u, (), Factor(1, 1, {s[i + 1:j]: 1}))
        if c in _SIGNS and c:
            j = i + 1
            if c == "°" and s[j:j + 1].isalpha():
                j = self.word(j)
        else:
            j = self.word(i)
        if j == i:
            self.fail()
        name = s[i:j]
        self.i = j
        if name == "pi" or name == "π":
            return Unit(self.u, (), Factor(1, 1, {"pi": 1}))
        key = self.u.lookup(name)
        if key is None:
            # (whole digits after a name are its power: m2, and s-1)
            k = len(name)
            while k and name[k - 1] in "0123456789":
                k -= 1
            if 0 < k < len(name) and self.u.lookup(name[:k]) is not None:
                return self.u.unit(name[:k]) ** int(name[k:])
            raise UnknownUnit(name)
        if s[j:j + 1] in ("-", "+") and s[j + 1:j + 2].isdigit():
            k = j + 1
            while s[k:k + 1].isdigit():
                k += 1
            self.i = k
            return self.u.unit(name) ** int(s[j:k])
        return self.u.unit(name)

    def word(self, i):
        s = self.s
        while i < len(s) and (s[i].isalnum() and s[i] not in _SUPERSCRIPTS or s[i] == "_"):
            i += 1
        return i

    def number(self):
        s, i = self.s, self.i
        j = i
        while s[j:j + 1].isdigit():
            j += 1
        if s[j:j + 1] == "." and (s[j + 1:j + 2].isdigit() or not s[j + 1:j + 2].strip()):
            j += 1
            while s[j:j + 1].isdigit():
                j += 1
        k = j + 1 + (s[j + 1:j + 2] in ("+", "-") and j + 1 < len(s))
        if s[j:j + 1] in ("e", "E") and s[k:k + 1].isdigit():
            j = k
            while s[j:j + 1].isdigit():
                j += 1
        self.i = j
        v = Fraction(s[i:j])
        if not v:
            self.fail("a unit cannot be zero:")
        return Unit(self.u, (), Factor(v))
