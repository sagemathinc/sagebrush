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
from math import gcd as _gcd, log2 as _log2
from sys import hash_info as _hash_info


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

_LARGEST = 1 << 30      # binary digits of the longest whole number that a browser and Node hold (V8), 134 MB


def _fits(bits):
    """Refuse a number of so many binary digits, which couldn't exist, before it is computed.  (A factor is kept as powers,
    so 1e999999999 m is a unit like any other; this is for who asks for its digits.)"""
    if bits > _LARGEST:
        n = bits // 8
        size = "%d MB" % (n // 10 ** 6) if n < 10 ** 10 else "%d GB" % (n // 10 ** 9) if n < 10 ** 15 else "more than 1000000 GB"
        raise UnitError("a number of %s is too large to write out for a unit's size: no whole number is longer than %d MB here" % (size, _LARGEST // 8 // 10 ** 6))


def _fraction(text):
    """Fraction(text), refused where 1e999999999 would be too large."""
    exponent = text.lower().partition("e")[2].strip().lstrip("+-").replace("_", "")
    if exponent.isdecimal():
        _fits(int(exponent[:30]) * 3)
    return Fraction(text)


def _exponent(e):
    """An exponent as a Fraction; a float is the decimal number it prints as, 0.7567 is 7567/10000."""
    try:
        return Fraction(repr(float(e))) if isinstance(e, float) else Fraction(e)
    except (ValueError, OverflowError):
        raise UnitError("a unit cannot have the exponent %r" % (e,)) from None


def _ratio(a, b):
    """a/b as a Fraction, for b > 0 and a without a common divisor (looking for one takes seconds for a million digits)."""
    make = getattr(Fraction, "_from_coprime_ints", None)
    return make(a, b) if make else Fraction(a, b)


def _root(a, n):
    """floor(a^(1/n)) for integers a >= 0, n >= 1 (Newton's iteration, from just above the root)."""
    if a < 2:
        return a
    b = a.bit_length()
    if b <= n:
        return 1
    # (2^((b - 54 + log2(top))/n), its whole and its fractional exponent apart)
    s = max(0, b - 54)
    k, rest = divmod(s, n)
    m = int(2.0 ** ((rest + _log2(a >> s)) / n) * (1 << 52) * (1 + 2.0 ** -40)) + 1
    x = (m << k - 52 if k >= 52 else m >> 52 - k) + 1
    while True:
        y = ((n - 1) * x + a // x ** (n - 1)) // n
        if y >= x:
            return x
        x = y


def _without(x, g):
    """(y, k), x = g^k y, and g doesn't divide y; for g > 1."""
    if x % g:
        return x, 0
    y, k = _without(x // g, g * g)
    return (y, 2 * k + 1) if y % g else (y // g, 2 * k + 2)


def _coprime(powers):
    """The product of the powers [(b, e), ...] with bases > 1 of which no two have a common divisor.  It is 1 only if
    nothing is left."""
    done, todo = [], list(powers)
    while todo:
        x, e = todo.pop()
        if x == 1 or not e:
            continue
        for i, (y, f) in enumerate(done):
            g = _gcd(x, y)
            if g > 1:
                del done[i]
                # (x is g^i x', and y is g^j y')
                x, i = _without(x, g)
                y, j = _without(y, g)
                todo += [(x, e), (y, f), (g, i * e + j * f)]
                break
        else:
            done.append((x, e))
    return done


def _reduced(b, e):
    """b^e with a whole e wherever b^e is rational: 8^(1/3) is 2^1, 4^(1/6) is 2^(1/3)."""
    # (b is a p-th power only for p below its binary digits)
    for p in _primes(e.denominator, b.bit_length()):
        while e.denominator % p == 0:
            r = _root(b, p)
            if r ** p != b:
                break
            b, e = r, e * p
    return b, e


def _primes(n, most):
    """The primes up to most that divide n."""
    p = 2
    while p * p <= n and p <= most:
        if n % p == 0:
            yield p
            while n % p == 0:
                n //= p
        p += 1
    if 1 < n <= most and p * p > n:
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


def _atanh(p, q, bits):
    """2^bits atanh(p/q), to a unit for each term, for 0 <= p/q <= 1/3."""
    t = total = (p << bits) // q
    p, q, n = p * p, q * q, 3
    while t:
        t = t * p // q
        total += t // n
        n += 2
    return total


def _log(x, bits):
    """2^bits ln(x) for a Fraction x > 0."""
    k = x.numerator.bit_length() - x.denominator.bit_length()
    s = bits + 8 - k
    m = (x.numerator << s) // x.denominator if s >= 0 else x.numerator // (x.denominator << -s)     # x/2^k, in (1/2, 2)
    one = 1 << bits + 8
    if m < one:
        m, k = 2 * m, k - 1
    return 2 * (_atanh(m - one, m + one, bits) + k * _atanh(1, 3, bits))


def _exp(y, bits):
    """(m, k), e^(y/2^bits) = m 2^k, with m of about bits binary digits."""
    ln2 = 2 * _atanh(1, 3, bits)
    k, y = divmod(y, ln2)
    t = total = 1 << bits
    n = 1
    while t:
        t = (t * y >> bits) // n
        total += t
        n += 1
    return total, k - bits


class Factor:
    """A number other than 0 kept exactly: q^(1/n) times rational powers of constants, pi or measured ones ("m_u").

    q (a Fraction), n and constants (a dict name -> exponent) are its parts, n as small as it can be, so that equal
    numbers have equal parts.  A negative number has a negative q: the factor is then -(-q)^(1/n).  exact: no measured
    constant is left in it.  float(f) is the nearest double.

    It is kept as powers of whole numbers, and q is computed when it is asked for: ft^0.7567 is (381/1250)^(7567/10000),
    whose q has 150000 digits.  float(f), products, powers, == and the text of a factor never need it; a q or a rational
    that is longer than a whole number can be (134 MB) is refused."""

    __slots__ = ("sign", "_b", "_c", "_q")

    def __init__(self, q=1, n=1, constants=()):
        q = Fraction(q)
        if not q:
            raise UnitError("a unit's factor cannot be zero")
        self._set(-1 if q < 0 else 1, [(abs(q.numerator), Fraction(1, n)), (q.denominator, Fraction(-1, n))], dict(constants))

    def _set(self, sign, powers, constants):
        self.sign, self._q = sign, None
        b = _coprime(powers)
        if any(e.denominator != 1 for _, e in b):
            b = [_reduced(*p) for p in b]
        self._b = tuple(sorted(b))
        self._c = tuple(sorted((k, Fraction(e)) for k, e in constants.items() if e))
        return self

    @property
    def n(self):
        n = 1
        for _, e in self._b:
            n = n * e.denominator // _gcd(n, e.denominator)
        return n

    @property
    def q(self):
        if self._q is None:
            n = self.n
            _fits(self._size(n))
            up, down = self.sign, 1
            for b, e in self._b:
                if e > 0:
                    up *= b ** int(e * n)
                else:
                    down *= b ** int(-e * n)
            self._q = _ratio(up, down)
        return self._q

    def _size(self, n=1):
        """About how many binary digits the n-th power has, constants left out."""
        return sum(int(abs(e) * n * int(_log2(b) * 1024)) for b, e in self._b) >> 10

    @property
    def constants(self):
        return dict(self._c)

    @property
    def exact(self):
        return all(k == "pi" for k, _ in self._c)

    @property
    def rational(self):
        """The number as a Fraction, or None if it isn't one."""
        return self.q if self._is_rational() else None

    def _is_rational(self):
        return not self._c and all(e.denominator == 1 for _, e in self._b)

    def powers(self):
        """[(b, e), ...], b a Fraction and e > 0: the number without its sign and constants, for writing it without
        computing q: [(381/1250, 7567/10000)]."""
        if not self._b:
            return []
        # (one power of one fraction, if that is small)
        n, g = self.n, 0
        for _, e in self._b:
            g = _gcd(g, int(e * n))
        up = down = 1
        if sum(b.bit_length() * int(abs(e) * n // g) for b, e in self._b) > 4000:
            return [(Fraction(b), e) if e > 0 else (Fraction(1, b), -e) for b, e in self._b]
        for b, e in self._b:
            if e > 0:
                up *= b ** int(e * n // g)
            else:
                down *= b ** int(-e * n // g)
        return [(Fraction(up, down), Fraction(g, n))]

    def __mul__(self, o):
        if not isinstance(o, Factor):
            o = Factor(o)
        c = dict(self._c)
        for k, e in o._c:
            c[k] = c.get(k, 0) + e
        return Factor.__new__(Factor)._set(self.sign * o.sign, self._b + o._b, c)

    __rmul__ = __mul__

    def __pow__(self, e):
        e = _exponent(e)
        if self.sign < 0 and e.denominator != 1:
            raise UnitError("a negative factor has no root here")
        return Factor.__new__(Factor)._set(self.sign if e.numerator % 2 else 1, [(b, x * e) for b, x in self._b], {k: x * e for k, x in self._c})

    def __truediv__(self, o):
        return self * (o if isinstance(o, Factor) else Factor(o)) ** -1

    def __rtruediv__(self, o):
        return Factor(o) * self ** -1

    def __eq__(self, o):
        if isinstance(o, (int, Fraction)) and o:
            o = Factor(o)
        if not isinstance(o, Factor) or (self.sign, self._c) != (o.sign, o._c):
            return False
        return self._b == o._b or not _coprime(self._b + tuple((b, -e) for b, e in o._b))

    def __hash__(self):
        # (q modulo Python's prime for hashes: hash(q), which equal ints and Fractions have too, without computing q)
        p, n = _hash_info.modulus, self.n
        h = 1
        for b, e in self._b:
            if b % p == 0:
                h = 0 if e > 0 else _hash_info.inf
                break
            h = h * pow(b, int(e * n) % (p - 1), p) % p
        h *= self.sign
        return h if n == 1 and not self._c else hash((h, n, self._c))

    def approx(self, bits=80):
        """A Fraction within about 2^-bits of the number, relatively (a measured constant at its recommended value)."""
        if self._is_rational():
            return self.q
        m, k = self._parts(bits)
        _fits(abs(k))
        return m * Fraction(2) ** k

    def _parts(self, bits):
        """(m, k), the number is about m 2^k: through its logarithm, the sum of e ln(b) and e ln(c)."""
        # (an exponent of d digits costs d digits)
        more = bits + 24 + len(self._b) + sum(e.numerator.bit_length() for _, e in self._b + self._c) + max([b.bit_length().bit_length() for b, _ in self._b], default=0)
        y = 0
        for b, e in self._b + self._c:
            v = Fraction(b) if not isinstance(b, str) else Fraction(_pi(more), 1 << more) if b == "pi" else _table().constants[b][0]
            y += _log(v, more) * e.numerator // e.denominator
        m, k = _exp(y, more)
        return m * self.sign, k

    def __float__(self):
        if self._is_rational() and self._size() < 1 << 16:
            return self.q.numerator / self.q.denominator
        m, k = self._parts(80)
        if k > 1024:
            raise OverflowError("the factor is too large for a float")
        return 0.0 if k < -1400 else float(m * Fraction(2) ** k)

    def uncertainty(self):
        """The relative standard uncertainty as a float: 0.0 for an exact number, None where a source states none.

        Two measured constants count as independent, which CODATA's aren't: for the electron mass in daltons this says
        4e-10, and CODATA states 2e-11 for that ratio."""
        t = 0.0
        for k, e in self._c:
            if k != "pi":
                v, u = _table().constants[k][:2]
                if u is None:
                    return None
                t += float(e * u / v) ** 2
        return t ** 0.5

    def __repr__(self):
        return self._text()

    def _text(self, mark=""):
        """mark: "@" before a measured constant, as the reader takes it (a bare G is the gauss)."""
        n = self.n
        plain = n == 1 and self._size() < 4000
        if self._size(n) < 4000:
            q = str(abs(self.q)) if plain else "(%s)^(1/%d)" % (abs(self.q), n)
        else:
            q = "*".join(_power(str(b) if b.denominator == 1 else "(%s)" % b, e) for b, e in self.powers())
        parts = [] if q == "1" and self._c else [q]
        q = "*".join(parts + [_power(k if k == "pi" else mark + k, e) for k, e in self._c])
        # (-2^2 is 4 to the reader)
        return q if self.sign > 0 else "-" + q if plain and parts else "-1*" + q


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
            self._same_meaning(o)
            return Unit(self.units, self.items + o.items, self.scale * o.scale)
        if isinstance(o, (int, Fraction, Factor)):
            return Unit(self.units, self.items, self.scale * o)
        return NotImplemented

    __rmul__ = __mul__

    def _same_meaning(self, o):
        """Refuse a product with a unit of another Units that has another unit under the name of one of ours."""
        if o.units is not self.units:
            for shown, key, _ in o.items:
                try:
                    same = self.units._key_value(key) == o.units._key_value(key)
                except UnknownUnit:
                    same = False
                if not same:
                    raise UnitError("the unit %s is not the same one in both factors: each belongs to its own set of units" % shown)

    def __pow__(self, e):
        e = _exponent(e)
        return Unit(self.units, [(s, k, x * e) for s, k, x in self.items], self.scale ** e)

    def __truediv__(self, o):
        return self * o ** -1 if isinstance(o, Unit) else self * (1 / Fraction(o) if isinstance(o, int) else o ** -1)

    def __rtruediv__(self, o):
        return self ** -1 * o

    def __eq__(self, o):
        """The same units to the same powers, however they are ordered (m and cm are different; see same_size)."""
        if not isinstance(o, Unit) or self.scale != o.scale or {k: e for _, k, e in self.items} != {k: e for _, k, e in o.items}:
            return False
        try:
            self._same_meaning(o)
        except UnitError:
            return False
        return True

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
        return [s for s, key, _ in self.items if self.units._key_value(key)[2] != 0]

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
        if absolute is not None and not absolute:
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
        """style "expression": kg*m^2/s^2; "exponents": kg.m2.s-2.  symbols: the table's symbols (kg), not the names as written;
        a unit whose symbol would be read as another one keeps its name (gigabarn: Gb is the gilbert).

        parse() reads every text as the unit it was written from.  (Where this Units lacks the table's symbols, or a unit
        that came from another one, it can refuse a text, but never reads it as something else.)"""
        it = [(self.units.symbol_of(k) if symbols else self.units._readable(k, s), e) for s, k, e in self.items]
        t = _write_exponents(it, self.units) if style == "exponents" else _write(it)
        if self.scale == 1:
            return t or "1"
        q = self.scale._text("@")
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


def _write_exponents(items, units):
    # (the ^ is only left out after a letter: °2 is 2 degrees; and not where the name with the digits is a unit itself)
    return ".".join(_power(s, e) if e == 1 or e.denominator != 1 or not s[-1:].isalpha() or units.lookup("%s%s" % (s, e)) else "%s%s" % (s, e) for s, e in items)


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
                # (neither kilom nor kmeter; dB is the decibel, a logarithm, and no tenth of a byte)
                if self._prefixes is True and (rest not in row.symbols if written != p else rest in row.symbols and rest != row.name):
                    continue
                if (written, rest) == ("d", "B"):
                    continue
                # (deka is deca, and a language's k its kilo)
                powers = self._prefixes if isinstance(self._prefixes, dict) else t.prefixes
                return next(q for q in powers if powers[q] == powers[p]), self._id(row)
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
        """The symbol of a key: km; its name where it has none, or where the symbol would be read as something else (m°C)."""
        prefix, name = key
        row = self._of_id(name)
        for symbol in row.symbols if not prefix else [p + s for s in row.symbols[:1] for p in self._prefix_symbols(prefix)]:
            # (a language without the table's symbols: as the table reads it, if the symbol means nothing in the language)
            k = self._key_of(symbol)
            if k == key or k is None and _plain_units()._key_of(symbol) == key:
                return symbol
        return self._readable(key, prefix + self._shown(name))

    def _key_of(self, text):
        """The key of the one unit that text is read as; False if it is read as anything else, None if it can't be read."""
        try:
            u = self.parse(text)
        except UnitError:
            return None
        return u.items[0][1] if u.scale == 1 and [e for _, _, e in u.items] == [1] else False

    def _readable(self, key, name):
        """name if it is read as the key; else another name of the unit that is; else one that isn't read at all."""
        if self._key_of(name) == key:
            return name
        prefix, unit = key
        row = _table().rows.get(unit)
        names = [name] + [prefix + n for n in (self._shown(unit), unit.lstrip("=")) + (row.aliases if row else ())]
        kinds = [self._key_of(n) for n in names]
        return next((n for want in (key, None) for n, k in zip(names, kinds) if k == want), "=" + name)

    def _prefix_symbols(self, prefix):
        t, own = _table(), self._prefixes if isinstance(self._prefixes, dict) else {}
        n = own.get(prefix, t.prefixes.get(prefix))
        return [s for s, p in t.prefix_symbols.items() if t.prefixes[p] == n] + [p for p in own if own[p] == n]

    def source(self, name):
        """(definition, where it is from) of a unit, for a help text."""
        key = self.lookup(name)
        if key is None:
            raise UnknownUnit(name)
        row = self._of_id(key[1])
        return row.text, row.source

    def note(self, name):
        """What the name of a unit alone doesn't say ("The barrel of petroleum, 42 U.S. gallons."), or ""."""
        from .table import NOTES
        key = self.lookup(name)
        if key is None:
            raise UnknownUnit(name)
        return NOTES.get(key[1], "")

    # --- the user's own
    def define(self, name, text, symbols=(), prefixes=False):
        """A new unit: name = the expression text ("12 foot", "K @ 273.15"), or "base" for one of its own kind.

        Its size, and its kind, are those that the text has now: when a unit in the text is removed later, or defined
        anew with another size, this one stays as it is.  A name or a symbol that already means something is refused, and
        so is one that couldn't be read ("per", "2x")."""
        names = [name] + [s for s in symbols if s != name]
        for n in names:
            if self.lookup(n) is not None:
                raise UnitError("the unit %s is already defined" % n)
            try:
                u = self.parse(n)
            except UnitError:
                continue
            raise UnitError("%r cannot name a unit: it already means %s" % (n, u))
        row = _Row(name, tuple(symbols), (), prefixes, text, "", None)
        try:
            if text != "base":
                self._own[name] = row
                self._row_value(row)
            self._own.update((n, row) for n in names)
            self._version += 1
            key = "", self._id(row)
            for n in names:
                try:
                    good = n.lower() != "per" and [k for _, k, _ in self.parse(n).items] == [key]
                except UnitError:
                    good = False
                if not good:
                    raise UnitError("%r cannot name a unit: it couldn't be read in an expression" % n)
        except BaseException:
            for n in names:
                self._own.pop(n, None)
            raise
        return self.unit(name)

    def remove(self, name):
        """Take back a unit that define() made (a name the table has keeps its meaning).

        Units defined from it keep their size.  A Unit that was made with the name itself has no size any more, or that
        of the name's next definition."""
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
                    u = (_plain_units() if ours else self).parse(body)
                    try:
                        zero = _fraction(zero.strip())
                    except UnitError:
                        raise
                    except (ValueError, ZeroDivisionError):
                        raise UnitError("cannot define %s: its zero %r is no number" % (name, zero.strip())) from None
                    if u.scales():
                        # (another name of celsius is that scale; 2 celsius would be a scale nobody has said the zero of;
                        # celsius/m has none, and neither has another name of it)
                        if zero or u.scale != 1 and len(u.items) == 1 and u.items[0][2] == 1:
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
            n = (self._prefixes if isinstance(self._prefixes, dict) else _table().prefixes).get(prefix)
            if n is None:
                raise UnitError("the prefix %s of %s%s is not one of this set of units" % (prefix, prefix, name.lstrip("=")))
            f, zero = f * Factor(10) ** n, zero and zero / Fraction(10) ** n
        return f, d, zero

    def constant(self, name):
        """(value, standard uncertainty or None, source) of a measured constant in a Factor, "m_u"."""
        return _table().constants[name]

    # --- reading
    def parse(self, text):
        """A unit expression as a Unit: m/s^2, kg.m2.s-2, kg m²/s², km/h, 1/2 ft, J per mol, m^(1/2).

        Products: *, ·, ., × or a space; quotients: / or per, which divide by the next factor alone, and everything goes
        from left to right (J/kg/K, or J/(kg K); J/kg K is (J/kg)*K).  A power is ^2, **2, ², or whole digits right
        after a symbol.  Numbers are read exactly; pi is a number, and @m_u is a measured constant of the table."""
        return _Reader(self, text).read()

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
    def __init__(self, units, text):
        self.u, self.s, self.i = units, text, 0

    def fail(self, what="cannot read the unit"):
        raise UnitError("%s %r at character %d" % (what, self.s, self.i + 1))

    def space(self):
        while self.i < len(self.s) and self.s[self.i].isspace():
            self.i += 1

    def read(self):
        self.space()
        if self.i == len(self.s):
            return Unit(self.u)
        try:
            r = self.product()
        except UnitError:
            raise
        except ValueError as e:     # (CPython reads no whole number of more than 4300 digits)
            raise UnitError("cannot read the unit: %s" % e) from None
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
            while self.s[j:j + 1].isdecimal() or (self.s[j:j + 1] == "." and self.s[j + 1:j + 2].isdecimal()):
                j += 1
            t, self.i = self.s[self.i:j], j
        try:
            return _fraction(t.replace(" ", ""))
        except UnitError:
            raise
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
        if c.isdecimal() or (c == "." and s[i + 1:i + 2].isdecimal()):
            return self.number()
        if c == "-" and not s[:i].strip():
            self.i += 1     # (-1 degree)
            return self.number() * -1 if s[i + 1:i + 2].isdecimal() else self.fail()
        if c == "@":
            j = self.word(i + 1)
            if s[i + 1:j] not in _table().constants:
                self.fail()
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
        if s[j:j + 1] in ("-", "+") and s[j + 1:j + 2].isdecimal():
            k = j + 1
            while s[k:k + 1].isdecimal():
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
        while s[j:j + 1].isdecimal():
            j += 1
        if s[j:j + 1] == "." and (s[j + 1:j + 2].isdecimal() or not s[j + 1:j + 2].strip()):
            j += 1
            while s[j:j + 1].isdecimal():
                j += 1
        k = j + 1 + (s[j + 1:j + 2] in ("+", "-") and j + 1 < len(s))
        if s[j:j + 1] in ("e", "E") and s[k:k + 1].isdecimal():
            j = k
            while s[j:j + 1].isdecimal():
                j += 1
        self.i = j
        digits, _, exponent = s[i:j].lower().partition("e")
        v = Fraction(digits)
        if not v:
            self.fail("a unit cannot be zero:")
        return Unit(self.u, (), Factor(v) * Factor(10) ** int(exponent or 0))
