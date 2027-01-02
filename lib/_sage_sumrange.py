"""
The range of a symbolic sum: which points v = a, a+1, ... up to b are meant,
and the sums that need no closed form.

rewritten from public sources: Sage's manual (Symbolic Calculus: symbolic_sum,
Expression.sum; Miscellaneous: sum) and printed answers of Sage 10.10; NIST
Digital Library of Mathematical Functions, Introduction (empty sums are zero)
and section 1.9(v) (infinite and doubly infinite series).

The numbers in brackets are the rules of the package's specification
(written from the same sources).
"""
import cmath as _cmath
import math as _math
import operator as _op
from fractions import Fraction as _Fraction

import sage_all as _sa
from _sage_expr import _expr as SR
from sage_all import CDF, QQ, RDF, ZZ, RealField, RealIntervalField, oo, parent

MAX_POINTS = 10000            # [106]
CLOSED_POINTS = 1000          # past them a sure closed form is quicker
MAX_BITS = 10**7              # one number [107]
MAX_ALL_BITS = 10**8          # all terms together [107]
MAX_SIZE = 4 * 10**5          # terms that aren't rational: their length in all [107]
MAX_DEGREE = 1000             # closed forms of higher powers take minutes
PRECISIONS = (100, 400, 1600, 6400)

_ADD, _MUL, _POW = _op.add, _op.mul, _op.pow
_NOT_KNOWN = (TypeError, ValueError, ArithmeticError, NotImplementedError)


class _TooBig(Exception):
    pass


class _OutOfRange(Exception):
    """A step left the range of doubles: only an exact sum can tell more."""


class _Mixed(Exception):
    """An expression that isn't simply a double at each point."""


# ---------------------------------------------------------------- numbers

def _number(e):
    """The number inside a numeric expression, else None."""
    if not e.is_numeric():
        return None
    try:
        return e.pyobject()
    except TypeError:
        return None  # (a complex number of rational parts)


def _infinite(e):
    """1, -1 for +Infinity, -Infinity, 0 for anything else."""
    return {"+Infinity": 1, "-Infinity": -1}.get(str(e), 0) if not e._names() else 0


def _has(e, v):
    return str(v) in e._names()


def _no_number(e):
    """Is there an infinity, or a value which isn't a number, in e?"""
    if not e.operands():
        return str(e) in ("+Infinity", "-Infinity", "Infinity", "NaN", "undefined")
    op = e.operator()
    if _name(e) == "factorial":
        n = _rational(e.operands()[0])
        if n is not None and n < 0 and n.denominator() == 1:
            return True
    return any(_no_number(o) for o in e.operands())


def _apply(op, args):
    """op of the args, any number of them for a sum or product."""
    if op in (_ADD, _MUL):
        r = args[0]
        for a in args[1:]:
            r = op(r, a)
        return r
    return op(*args)


def _enclose(e, prec):
    """(lower, upper), RealField(prec) numbers around the real constant e."""
    i = _interval(e, RealIntervalField(prec))
    return i.lower(), i.upper()


def _interval(e, F):
    # The terms of a sum one by one: a sum that cancels has an enclosure
    # around 0 at once, and the field would refine it for very long.
    if e.operator() == _ADD:
        r = F(0)
        for t in e.operands():
            r = r + _interval(t, F)
        return r
    q = _rational(e)
    return F(e if q is None else q)


def _name(e):
    """The name of the function e is a value of, "" if it is none."""
    return e._s.partition(":")[2][:int(e._s[1:].partition(":")[0])] if e._s[:1] == "F" else ""


def _rational(e):
    """e as an exact rational number, or None."""
    p = _number(e)
    return QQ(p) if p is not None and parent(p) in (ZZ, QQ) else None


def _is_float(p):
    """Is the number p from _number a float, real or complex, of any precision?"""
    return p is not None and not isinstance(p, bool) and SR(p)._s[:1] in "fdgmwh"


def _exact_real(x):
    """A binary float is a rational number [22]."""
    if isinstance(x, float) or parent(x) is RDF:
        x = RealField(53)(x)
    if x != x or x.is_infinity():
        raise ValueError("a float that is infinite or not a number can't be used in a sum")
    return SR(x.exact_rational())


def _exact(e):
    """(e with each float replaced by its exact value, was there a float)."""
    p = _number(e)
    if p is not None:
        if not _is_float(p):
            return e, False
        if e._s[:1] not in "gwh":
            return _exact_real(p), True
        re, im = p.real(), p.imag()
        if e._s[:1] == "h":
            re, im = float(re), float(im)
        r = _exact_real(re)
        if im != 0:
            r += SR(-1).sqrt() * _exact_real(im)
        return r, True
    ops = e.operands()
    if not ops:
        return e, False
    new = [_exact(o) for o in ops]
    if not any(t for _, t in new):
        return e, False
    return _apply(e.operator(), [o for o, _ in new]), True


def _double(q):
    """The double nearest to a rational: one rounding, by MPFR [14]."""
    d = RDF(RealField(53)(q))
    if q != 0 and (d == 0 or abs(d) == RDF("inf")):
        raise ValueError("the sum, or a coefficient in it, is too %s for a float; use exact numbers"
                         % ("small" if d == 0 else "large"))
    return d


def _round_real(e):
    """A real constant as a double, from enclosures; None if there are none."""
    q = _rational(e)
    if q is not None:
        return _double(q)
    R = RealField(53)
    for prec in PRECISIONS:
        try:
            i = _enclose(e, prec)
        except _NOT_KNOWN:
            return None
        lo, hi = R(i[0]), R(i[1])
        if lo == hi:
            return _double(QQ(lo.exact_rational())) if not lo.is_infinity() else _double(QQ(10)**400)
    return None


def _split(t):
    """t as (c, rest): the rational numbers in a product, and what is left."""
    c, rest = QQ(1), SR(1)
    for o in (t.operands() if t.operator() == _MUL else [t]):
        q = _rational(o)
        if q is None:
            rest *= o
        else:
            c *= q
    return c, rest


def _terms(e):
    return e.operands() if e.operator() == _ADD else [e]


def _constants(f, v):
    """The factors of f's terms that are free of v, as text."""
    r = set()
    for t in _terms(f):
        c = SR(1)
        for o in (t.operands() if t.operator() == _MUL else [t]):
            if not _has(o, v):
                c *= o
        r.add(str(_split(c)[1]))
    return r


def _to_float(e, keep=()):
    """
    The exact result e with floats: each rational coefficient is rounded once
    and stays before its variables or its constant in keep (None: any
    constant), 6.0*pi; the other constants together are one double.
    """
    parts, plain = [], []
    for t in _terms(e):
        c, rest = _split(t)
        if rest.variables() or (keep is None or str(rest) in keep) and not rest.is_numeric():
            parts.append(SR(_double(c)) * _refloat(rest))
        else:
            plain.append(t)
    c = _add(plain, SR(0))
    d = _round_real(c)
    if d is None:
        parts += [SR(_double(q)) * r for q, r in map(_split, plain)]
    else:
        parts.append(SR(d))
    return _add(parts, SR(0))


def _refloat(e):
    """e with the rationals that only a float can have been, as floats."""
    q = _rational(e)
    if q is not None:
        n = int(q.denominator())
        return SR(_double(q)) if n > 2**30 and n & (n - 1) == 0 else e
    ops = e.operands()
    return SR(_apply(e.operator(), [_refloat(o) for o in ops])) if ops else e


def _doubles(e):
    """e with each float in it, of any precision, as a double."""
    p = _number(e)
    if p is not None:
        return _symbolic(_python(e)) if _is_float(p) else e
    ops = e.operands()
    return SR(_apply(e.operator(), [_doubles(o) for o in ops])) if ops else e


# ------------------------------------------------------- length of the range

def _is_nonreal(d):
    """True if an enclosure proves that the constant d is not real [21]."""
    try:
        im = d.imag()
        if im.is_trivial_zero():
            return False
        lo, hi = _enclose(im, PRECISIONS[0])
    except _NOT_KNOWN:
        return False
    return lo > 0 or hi < 0


def _holds(relation):
    """
    True if the relation can be shown, with the assumptions [38].  Beside an
    assumption on abs(x) nothing but the assumptions themselves is known: bool
    of any relation doesn't come to an end then.
    """
    known = [str(r) for r in _sa.assumptions()]
    if any("abs(" in r for r in known):
        return str(relation) in known
    try:
        return bool(relation)
    except _NOT_KNOWN + (RuntimeError,):
        return False


def _is_zero(c):
    """
    A proof that the constant c is 0, by rewriting or by algebraic numbers
    [20]. bool of a relation isn't used here: whether it is a proof for
    constants isn't documented in our sources.
    """
    try:
        if c.simplify_full().is_trivial_zero():
            return True
    except _NOT_KNOWN + (RuntimeError,):
        pass
    try:
        from sage_all import AA
        return bool(AA(c) == 0)
    except _NOT_KNOWN:
        return False


def _sign_by_factors(e):
    """The sign of a constant product, factor by factor; 0 if not known."""
    e = e.expand()
    s = 1
    for o in (e.operands() if e.operator() == _MUL else [e]):
        try:
            i = _enclose(o, PRECISIONS[0])
        except _NOT_KNOWN:
            return 0
        s *= 1 if i[0] > 0 else -1 if i[1] < 0 else 0
    return s


def _floor(d):
    """
    floor of the constant d [15, 20]; None if d has no numeric value.
    Never a guess: an undecided d is an error.
    """
    q = _rational(d)
    if q is not None:
        return q.floor()
    if _is_nonreal(d):
        raise ValueError("the distance between the ends of the sum must be real")
    near = None
    for prec in PRECISIONS:
        try:
            i = _enclose(d, prec)
        except _NOT_KNOWN:
            if near is None:
                return _floor_by_value(d)
            break
        lo, hi = i[0].floor(), i[1].floor()
        if lo == hi:
            return lo
        if hi - lo == 1:
            if near is None and (d - hi).expand().is_trivial_zero():
                return hi
            near = hi
    # d is an integer, or extremely near to one: only a proof counts
    if near is not None:
        s = _sign_by_factors(d - near)
        if s:
            return near if s > 0 else near - 1
        if _is_zero(d - near):
            return near
    raise ValueError("can't decide whether the end of the sum is one of its points")


def _floor_by_value(d):
    """
    floor of a constant without an enclosure, such as erf(1), from its value
    to 53 bits; None if it has an unknown function in it.
    """
    if _is_unknown(d):
        return None
    try:
        x = RealField(53)(d.n())
    except _NOT_KNOWN + (RuntimeError, AttributeError):
        raise ValueError("can't find out how many points the sum has: %s has no numeric value here" % d) from None
    near = (abs(x) + 1) / 2**30
    if (x - near).floor() != (x + near).floor():
        raise ValueError("can't decide whether the end of the sum is one of its points")
    return x.floor()


def _is_unknown(e):
    """Is there a function in e that is only a name, as g in g(1)?"""
    return _name(e)[:1] == "@" or any(_is_unknown(o) for o in e.operands())


def _length(a, b, ax, bx):
    """
    How many points a, a+1, ... there are up to b, less one; None if that
    can't be said, for symbolic ends.  With a float end the distance is that
    of the two doubles, in double arithmetic, as printed answers of Sage show
    (1.2 - 0.2 is 1.0, though 1.2 and 0.2 are a little less than 1 apart).
    From 2^53 on, doubles would miss points, and the exact distance counts.
    """
    if a is not ax or b is not bx:
        p = [_python(e) for e in (a, b)]
        if None not in p:
            d = complex(p[1]) - complex(p[0]) if all(abs(z) < 2**53 for z in p) else None
        else:
            d = _python((b - a).expand())
        if isinstance(d, (float, complex)) and abs(d) < 2**53:
            if d.imag:
                raise ValueError("the distance between the ends of the sum must be real")
            return _math.floor(d.real)
    d = _distance(ax, bx)
    return None if d.variables() else _floor(d)


def _distance(a, b):
    """b - a, simplified if that makes it a constant [36]."""
    d = b - a
    if d.variables():
        s = d.expand()
        if s.variables():
            try:
                s = s.simplify_rational()
            except _NOT_KNOWN + (RuntimeError,):
                return d
        if not s.variables():
            return s
    return d


# ------------------------------------------------------------ adding up

def _bits(q):
    return q.numerator().nbits() + q.denominator().nbits()


def _guard(op, name, args):
    """Refuse a step that would make a huge number, before doing it [107]."""
    q = [_rational(o) for o in args]
    if any(x is None for x in q):
        return
    if op == _POW:
        size = 0 if q[0] in (0, 1, -1) else _bits(q[0]) * abs(q[1])
    else:
        m = abs(q[0])
        if name in ('factorial', 'gamma'):
            size = m * _bits(q[0])
        elif name == 'binomial' and len(q) == 2:
            size = min(abs(q[1]), abs(q[0] - q[1])) * _bits(q[0])
        elif name in ('rising_factorial', 'falling_factorial') and len(q) == 2:
            size = abs(q[1]) * (_bits(q[0]) + _bits(q[1]))
        elif name in ('fibonacci', 'harmonic_number', 'bernoulli'):
            size = 3 * m
        else:
            size = 0
    if size > MAX_BITS:
        raise _TooBig


def _may_grow(e):
    """Can putting a number into e make a number much longer than its parts?"""
    op = e.operator()
    if op is None:
        return False
    ops = e.operands()
    if op == _POW:
        q = _rational(ops[1])
        if q is None or abs(q) > 100:
            return True
    elif op != _ADD and op != _MUL:
        return True
    return any(_may_grow(o) for o in ops)


def _divides(e, v):
    """Is there a power in e, with v below, whose exponent isn't a number >= 0?"""
    ops = e.operands()
    if e.operator() == _POW and _has(ops[0], v):
        q = _rational(ops[1])
        if q is None or q < 0:
            return True
    return any(_divides(o, v) for o in ops)


def _is_bounded(t):
    """False if a power of negative exponent in the constant t has a base that
    may be 0: no enclosure separates it from 0 [18]."""
    if t.operator() == _POW:
        b, n = t.operands()
        q = _rational(n)
        if (q is None or q < 0) and _rational(b) is None and not _is_nonreal(b):
            for prec in PRECISIONS[:3]:
                try:
                    lo, hi = _enclose(b, prec)
                except _NOT_KNOWN:
                    break
                if lo > 0 or hi < 0:
                    break
            else:
                return False
    return all(_is_bounded(o) for o in t.operands())


def _put(e, v, x):
    """e at v = x, step by step, each step guarded."""
    if not _has(e, v):
        return e
    ops = e.operands()
    if not ops:
        return x
    op = e.operator()
    args = [_put(o, v, x) for o in ops]
    name = _name(e)
    _guard(op, name, args)
    if name == "factorial" and _rational(args[0]) is not None and _rational(args[0]).denominator() != 1:
        return SR(_sa.gamma(args[0] + 1))          # it has an enclosure
    return SR(_apply(op, args))


def _has_value(e):
    p = _number(e)
    if p is not None and _is_float(p):
        return bool(p == p)
    return not _no_number(e)


def _no_value(v, x):
    return ValueError("the summand has no value at %s = %s, which lies in the range"
                      % (v, x))


def _add(terms, zero):
    """Add up by halving, so that long numbers meet late [106]."""
    if not terms:
        return zero
    while len(terms) > 1:
        half = [terms[i] + terms[i + 1] for i in range(0, len(terms) - 1, 2)]
        if len(terms) % 2:
            half.append(terms[-1])
        terms = half
    return terms[0]


def _value(f, v, x, grows):
    try:
        return _put(f, v, x) if grows else f.subs({v: x})
    except NotImplementedError:              # a number too long for the engine
        raise _TooBig from None
    except (ArithmeticError, ValueError, RuntimeError):
        raise _no_value(v, x) from None


def _add_up(f, v, a, count):
    """f(a) + f(a+1) + ... (count terms), exact f and a [15, 17, 18]."""
    grows, singular = _may_grow(f), _divides(f, v)
    rationals, others, bits, size = [], [], 0, 0
    if count > 100:
        t = _value(f, v, a + count // 2, grows)
        if _rational(t) is None and len(t._s) * count > MAX_SIZE:
            raise _TooBig
    for j in range(count):
        x = a + j
        t = _value(f, v, x, grows)
        q = _rational(t)
        if q is None:
            if not _has_value(t):
                raise _no_value(v, x)
            if singular and not t.variables() and not _is_bounded(t):
                raise ValueError("can't decide whether the summand has a value at %s = %s"
                                 % (v, x))
            others.append(t)
            size += len(t._s)
            if size > MAX_SIZE and count > 100:
                raise _TooBig
        else:
            rationals.append(q)
            bits += _bits(q)
            if bits > MAX_ALL_BITS:
                raise _TooBig
    return SR(_add(rationals, QQ(0))) + _add(others, SR(0))


# ------------------------------------------------- adding up in doubles
#
# With a float start, or a float in the summand, the points and values are
# doubles, added from the first to the last: printed answers of Sage agree
# with that to the last digit (0.1*k over 1..10 is 5.500000000000001).

def _python(e):
    """The number e as an int, Fraction, float or complex, else None."""
    p = _number(e)
    if p is None:
        return None
    if _is_float(p):
        return complex(p) if e._s[:1] in "gwh" else float(p)
    if parent(p) not in (ZZ, QQ):
        return None
    q = QQ(p)
    n, d = int(q.numerator()), int(q.denominator())
    return n if d == 1 else _Fraction(n, d)


def _symbolic(z):
    """The converse of _python."""
    if isinstance(z, complex):
        return SR(CDF(z)) if z.imag else SR(RDF(z.real))
    if isinstance(z, float):
        return SR(RDF(z))
    return SR(QQ(z.numerator) / QQ(z.denominator))


def _finite(z):
    if isinstance(z, (float, complex)) and z - z != 0:
        raise _OutOfRange
    return z


def _gamma(x):
    """gamma at a double; at an integer from the exact factorial."""
    if x != _math.floor(x):
        return _math.gamma(x)
    if x <= 0:
        raise ZeroDivisionError
    if x > 171:
        raise _OutOfRange
    return float(_math.factorial(int(x) - 1))


def _binomial(n, k):
    if n == _math.floor(n) and k == _math.floor(k) and 0 <= k <= n < 2**53:
        return float(_math.comb(int(n), int(k)))
    if n < 0 and n == _math.floor(n):
        raise _Mixed
    if k < 0 and k == _math.floor(k) or n < k and n - k == _math.floor(n - k):
        return 0.0
    return _gamma(n + 1) / _gamma(k + 1) / _gamma(n - k + 1)


def _log(x):
    if x == 0:
        raise ZeroDivisionError
    return _math.log(x) if x > 0 else _cmath.log(x)


_FUNCTIONS = {"sin": _math.sin, "cos": _math.cos, "log": _log, "gamma": _gamma,
              "factorial": lambda x: _gamma(x + 1), "binomial": _binomial}


class _Doubles:
    """
    Expressions as Python functions of v, for v a double or an exact number.
    lost: a product or a power of numbers other than 0 became 0 on the way.
    """

    def __init__(self, v, exact):
        self.v, self.exact, self.lost = v, exact, False

    def _nonzero(self, z):
        self.lost = self.lost or z == 0
        return _finite(z)

    def exp(self, x):
        return self._nonzero(_cmath.exp(x) if isinstance(x, complex) else _math.exp(x))

    def times(self, x, y):
        return self._nonzero(x * y) if x != 0 and y != 0 else x * y

    def power(self, b, n):
        """b^n; the root of a negative number is the principal one."""
        if n == 0:
            return 1
        if b == 0:
            if isinstance(n, complex) or n < 0:
                raise ZeroDivisionError
            return b
        if not isinstance(b, (float, complex)) and not isinstance(n, (float, complex)):
            if not isinstance(n, int):
                raise _Mixed
            if abs(n) * _math.log2(abs(b) + 2) > MAX_BITS:
                raise _OutOfRange
            return _Fraction(b) ** n
        if not isinstance(b, complex) and not isinstance(n, complex) and b < 0 and n != _math.floor(n):
            if self.exact:
                raise _Mixed
            r, twice = self.power(-b, float(n)), 2 * n
            if twice == _math.floor(twice):
                return complex(0, r if twice % 4 == 1 else -r)
            return _cmath.rect(r, _math.pi * n)
        return self._nonzero(b ** (float(n) if isinstance(n, _Fraction) else n))

    def function(self, e):
        """e as a function; _Mixed if a value isn't simply a number, as
        sin(pi*v), and sin(v) for an exact v."""
        v, exact = self.v, self.exact
        if not _has(e, v):
            c = _python(e)
            if c is None and not exact and e._s[:1] == "z":
                c = complex(e.real(), e.imag())
            if c is None:
                raise _Mixed
            if isinstance(c, _Fraction) and not exact:
                c = float(c)
            return lambda x: c
        op, ops = e.operator(), e.operands()
        if not ops:
            return lambda x: x
        if op == _POW:
            base, n = ops
            if exact and not (isinstance(_python(base), float) or isinstance(_python(n), int) or _exact(n)[1]):
                raise _Mixed
            if base._s == "ce":
                fn = self.function(n)
                return lambda x: self.exp(fn(x))
            if _has(base, v) or _python(base) is not None:
                fb = self.function(base)
            else:                                            # sqrt(2)^v
                c = None if base.variables() else _round_real(base)
                if c is None:
                    raise _Mixed
                c = float(c)
                fb = lambda x: c
            k = _python(n)
            if k is not None:
                return lambda x: self.power(fb(x), k)
            fn = self.function(n)
            return lambda x: self.power(fb(x), fn(x))
        if op == _ADD:
            return _sum([self.function(o) for o in reversed(ops)])   # highest power first
        if op == _MUL:                                           # the coefficient last
            return _product([self.function(o) for o in sorted(ops, key=lambda o: o.is_numeric())],
                            self.times)
        if exact or _is_unknown(e):
            raise _Mixed
        fs = [self.function(o) for o in ops]
        known = _FUNCTIONS.get(_name(e))

        def value(x):
            xs = [g(x) for g in fs]
            if known and not any(isinstance(y, complex) for y in xs):
                return _finite(known(*xs))
            r = _python(SR(op(*[SR(RealField(53)(y)) if isinstance(y, float) else _symbolic(y)
                                for y in xs])))
            if r is None:
                raise _Mixed
            return _finite(r)
        return value


def _sum(fs):
    return _product(fs, _op.add)


def _product(fs, times):
    """The functions fs joined from the first to the last."""
    if not fs:
        return lambda x: 1

    def joined(x):
        r = fs[0](x)
        for g in fs[1:]:
            r = times(r, g(x))
        return _finite(r)
    return joined


class _Totals:
    """Sums of numbers, one for each factor that isn't a number."""

    def __init__(self):
        self.of = {}

    def add(self, rest, z):
        old = self.of.get(rest._s)
        self.of[rest._s] = (rest, z if old is None else _finite(old[1] + z))

    def result(self):
        r = []
        for rest, z in self.of.values():
            if z != 0:
                if isinstance(z, (float, complex)) and abs(z) < 2.0**-1022:
                    raise _OutOfRange
                r.append(rest * _symbolic(z))
        return _add(r, SR(0))


def _add_doubles(f, v, a, count):
    """
    f(a) + f(a+1) + ... (count terms) in double arithmetic, for a float, or a
    symbolic, start a or an exact one and floats in f.  Exact terms stay exact.
    """
    f_float = _exact(f)[1]
    f, a = _doubles(f), _doubles(a)
    start = _python(a)
    is_float = isinstance(start, (float, complex))
    doubles, one = _Doubles(v, not is_float), SR(1)._s
    totals, groups, mixed = _Totals(), {}, []
    for t in reversed(_terms(f)):
        rest, odd, fs = SR(1), SR(1), []
        for o in sorted(t.operands() if t.operator() == _MUL else [t], key=lambda o: o.is_numeric()):
            try:
                if start is None and _has(o, v):
                    raise _Mixed
                fs.append(doubles.function(o))
            except _Mixed:
                if _has(o, v):
                    odd *= o
                else:
                    rest *= o
        g = _product(fs, doubles.times)
        if not odd.is_numeric():
            mixed.append((rest * odd, _may_grow(odd), _short_polynomial(odd, v), g))
        elif rest._s in groups or _has(t, v) or _python(t / rest) is None or f_float:
            groups.setdefault(rest._s, (rest, []))[1].append(g)
        else:                                    # c alone: exact
            c = _python(t / rest) * count
            totals.add(rest, c if rest._s == one else float(c))

    def number(g, j):
        doubles.lost = False
        x = 0 if start is None else start + j
        try:
            return g(x), doubles.lost
        except OverflowError:
            raise _OutOfRange from None
        except (ArithmeticError, ValueError):
            if doubles.lost:                     # 1/0, but it isn't really 0
                raise _OutOfRange from None
            raise _no_value(v, _symbolic(x)) from None

    out = False                                  # go on, for a pole further on
    for rest, fs in groups.values():
        small = found = False
        g = _sum(fs)
        for j in range(count):
            try:
                z, lost = number(g, j)
                # (x + k from 1.0 on is 3.0*x + 6.0, but 1/3 + pi*k has the exact 1)
                totals.add(rest, z * 1.0 if is_float and rest._s != one else z)
            except _OutOfRange:
                out = True
                continue
            small, found = small or lost, found or z != 0
        out = out or small and not found
    for j in range(count if mixed else 0):
        x = a + j
        for odd, grows, short, g in mixed:
            r = _value(odd, v, x, grows)
            r = _doubles(r.expand() if short else r)
            if not _has_value(r):
                raise _no_value(v, x)
            c, lost = number(g, j)
            if lost or "infinity" in str(r) or _names(odd, v) - set(r._names()):
                raise _OutOfRange
            for o in _terms(r):
                d, rest = c, SR(1)
                for p in (o.operands() if o.operator() == _MUL else [o]):
                    z = _python(p)
                    if z is None:
                        rest *= p
                    else:
                        d = doubles.times(z, d)
                totals.add(rest, d)
    if out:
        raise _OutOfRange
    return totals.result()


def _names(e, v):
    return set(e._names()) - {str(v)}


# ------------------------------------------------------------- the ends

def _check_end(e):
    """-1, 0, 1 for -Infinity, finite, +Infinity; other infinities: error."""
    if _infinite(e):
        return _infinite(e)
    p = _number(e)
    if p is not None and _is_float(p):
        _exact(e)                         # refuses float infinity and NaN
    elif _no_number(e):
        raise ValueError("%s can't be an end of a sum" % e)
    return 0


def check(v, a, b):
    """The variable of a sum, and that its ends are free of it."""
    if not v.is_symbol():
        raise TypeError("need a summation variable")
    if _has(a, v) or _has(b, v):
        raise ValueError("summation limits must not depend on the summation variable")


def _sign(c):
    """The sign of c if it can be shown, else None."""
    q = _rational(c)
    if q is not None:
        return (q > 0) - (q < 0)
    if not c.variables():
        for prec in PRECISIONS[:2]:
            try:
                i = _enclose(c, prec)
            except _NOT_KNOWN:
                break
            if i[0] > 0:
                return 1
            if i[1] < 0:
                return -1
    if _holds(c > 0):
        return 1
    if _holds(c < 0):
        return -1
    if _holds(c == 0):
        return 0
    return None


def _endless_constant(f):
    """A summand without v at infinitely many points [84]."""
    if _infinite(f):
        return f
    c = _exact(f)[0]
    if not c.variables() and _is_nonreal(c):
        raise ValueError("Sum is divergent.")
    s = _sign(c)
    if s is None:
        raise ValueError("the sign of %s must be known for a sum without end; "
                         "use assume()" % f)
    return SR(0) if s == 0 else SR(oo) if s > 0 else SR(-oo)


def _long_expand(e):
    """Would expanding e give very many terms?"""
    if e.operator() == _POW:
        base, n = e.operands()
        n = _rational(n)
        if n is not None and n > 20 and base.operator() == _ADD:
            return True
    return any(_long_expand(o) for o in e.operands())


def _jumps(e, v):
    """Is there a function of v in e that isn't known to be continuous, as floor?"""
    if _has(e, v) and _name(e) not in ("", "sin", "cos", "tan", "arctan", "sinh", "cosh", "tanh", "log",
                                       "erf", "abs", "gamma", "factorial", "binomial"):
        return True
    return any(_jumps(o, v) for o in e.operands())


def _high_power(e, v):
    """Is there a power of v in e whose exponent is a number past MAX_DEGREE?"""
    ops = e.operands()
    if e.operator() == _POW and _has(ops[0], v):
        q = _rational(ops[1])
        if q is not None and q > MAX_DEGREE:
            return True
    return any(_high_power(o, v) for o in ops)


def _short_polynomial(f, v):
    """Is f a polynomial in v that is better written out?"""
    return not _long_expand(f) and f.is_polynomial(v)   # (is_polynomial expands)


def _ratio(f, v):
    """1 if the ratio of f's terms, for v to oo, is shown to be below 1 in
    size, or has no variables (the closed form decides then); -1 if the terms
    are shown not to have a sum, for a ratio above 1, or of size 1 where every
    term has the same ratio to the one before (x^k/k^2 has a sum at x = -1);
    None if that depends on which of the values the assumptions allow is
    taken, x^2 == 4 for the ratio x/3 + 1; else 0."""
    if not _names(f, v):
        return 1
    from _sage_expr import _geom_ratio
    try:
        q = _geom_ratio(f, v)   # ((-1)^k/x^k: the powers of -1 don't cancel below)
        if q is None or q._names() and _has(q, v):
            q = (f.subs({v: v + 1}) / f).simplify_factorial().simplify_full()
        same = not _has(q, v)
        if not same:
            q = q.limit(**{str(v): SR(oo)})
    except _NOT_KNOWN + (RuntimeError,):
        return 0
    if not q._names():
        return 1
    side = _size_side(q, same)
    if side != 0:
        return side
    p = 1 / q
    if (_holds(abs(q) < 1) or _holds(q < 1) and _holds(q > -1)
            or _holds(abs(p) > 1) or _holds(p > 1) or _holds(p < -1)):
        return 1
    if (_holds(q > 1) or _holds(q < -1) or _holds(abs(q) > 1)
            or _holds(p > 0) and _holds(p < 1) or _holds(p < 0) and _holds(p > -1)):
        return -1
    if same and (_holds(q >= 1) or _holds(q <= -1) or _holds(abs(q) >= 1)):
        return -1
    return 0


def _size_side(q, same):
    """What the assumptions show of the terms with the ratio q (same: each term to the one before, not in the limit
    only), as _ratio's 1, -1, None and 0: with the values of a variable that is assumed equal to something, else from
    the bounds of the factors of q."""
    from _sage_expr import _ASSUMPTIONS, _solved_assumptions
    if not _ASSUMPTIONS:
        return 0
    equations = [(r.lhs(), r.rhs()) for r in _ASSUMPTIONS if isinstance(r, type(q)) and r._op()[0] == "rel:Eq"]
    if equations:
        try:
            values = [w for w in _solved_assumptions(equations, "") if w]
            sides = {{None: 0, 0: -1 if same else 0, 1: -1, -1: 1}[size_against_one(q.subs(w))] for w in values}
        except _NOT_KNOWN + (RuntimeError,):
            sides = {0}
        # (the same side for every solution of a^2 == 4)
        if len(sides) > 1:
            return None
        if sides and sides != {0}:
            return sides.pop()
    try:
        lo, lo_open, hi, hi_open = _size_bounds(q)
    except _NOT_KNOWN + (RuntimeError,):
        return 0
    return 1 if hi < 1 or hi == 1 and hi_open else -1 if lo > 1 or lo == 1 and (same or lo_open) else 0


def size_against_one(q):
    """The sign of abs(q) - 1 for a constant q, or None if it isn't shown."""
    from _sage_expr import _const_sign, _log_form
    if q._names():
        return None
    r = _rational(q)
    if r is not None:
        return (abs(r) > 1) - (abs(r) < 1)
    try:
        if "F3:log" in q._s:
            # (log(4)/log(2)/2 is 1)
            r = _log_form(q, hashing=True)
            r = r[1] if isinstance(r, tuple) else None
            if isinstance(r, (int, _Fraction)):
                return (abs(r) > 1) - (abs(r) < 1)
        re, im = q.real(), q.imag()
        if im.is_trivial_zero():
            # (abs(q) of a real number: from its two differences, which may be exact where a square isn't)
            above, below = _const_sign(q - 1), _const_sign(q + 1)
            if above is not None and below is not None:
                return 1 if above > 0 or below < 0 else 0 if not above or not below else -1
        mirrored = _mirrored(q)
        if mirrored is not None and (q * mirrored).expand()._s == SR(1)._s:
            return 0
        return _const_sign((re ** 2 + im ** 2).expand() - 1)
    except _NOT_KNOWN + (RuntimeError,):
        return None


def _mirrored(e):
    """The conjugate of the constant e written out, gamma(-I) for gamma(I), or None: every I is -I, where the functions
    in e allow it."""
    from _sage_expr import _one
    if e.is_numeric():
        return e.conjugate()
    op = e._op()
    if op[0] == "constant":
        return e
    new = [_mirrored(t) for t in e.operands()]
    if not new or None in new:
        return None
    if op[0] == "add":
        return _add(new, SR(0))
    if op[0] == "mul":
        r = SR(1)
        for t in new:
            r = r * t
        return r
    if op[0] == "pow":
        # (no cut for an integer exponent, nor for a base that isn't a negative number)
        b, n = e.operands()
        n = _rational(n)
        return new[0] ** new[1] if n is not None and n.denominator() == 1 or _off_the_cut(b) else None
    if op[0] in ("fun:gamma", "fun:sin", "fun:cos", "fun:tan", "fun:sinh", "fun:cosh", "fun:tanh", "fun:zeta", "fun:erf") \
            or op[0] == "fun:log" and _off_the_cut(e.operands()[0]):
        return _one("fun", op[0][4:], *[t._s for t in new]) if len(new) == 1 else None
    return None


def _off_the_cut(b):
    """Whether the constant b is shown not to be a negative number or 0."""
    from _sage_expr import _ball_signs
    re, im = _ball_signs(b, 128)
    return re == 1 or im in (-1, 1)


def _size_bounds(q):
    """(lo, is lo excluded, hi, is hi excluded) for abs(q) under the assumptions."""
    import _sage_expr as E
    boxes = E._var_boxes(E._ASSUMPTIONS)
    anything = (0, False, E._INF, True)

    def fraction(r):
        return E._Fraction(int(r.numerator()), int(r.denominator()))

    def real_part(n):
        # (of an imaginary variable: 0)
        from _sage_parts import symbolic_parts
        n = symbolic_parts(n)[0]
        for x in n.variables():
            if "imaginary" in E._features(str(x)):
                n = n.subs({E._one("fun", "real_part", x._s): SR(0)})
        return n

    def size(e):
        r = _rational(e)
        if r is not None:
            r = fraction(abs(r))
            return (r, False, r, False)
        if not e._names():
            if size_against_one(e) == 0:
                return (1, False, 1, False)
            lo, hi = _enclose(abs(e), PRECISIONS[0])
            return (fraction(lo.exact_rational()), False, fraction(hi.exact_rational()), False)
        op = e.operator()
        if op == _MUL:
            out = size(e.operands()[0])
            for t in e.operands()[1:]:
                out = E._iv_mul(out, size(t))
            return out
        if op == _POW:
            b, n = e.operands()
            k = _number(n)
            if k is not None and parent(k) is ZZ:
                w = size(b)
                w = E._iv_pow(w, abs(int(k)))
                return (w if k > 0 else E._iv_reciprocal(w)) or anything
            if E._is_positive(b):
                # (abs(b^w) is b^real(w): 1 for e^(I*x) with a real x, else above or below 1 as real(w) is above or
                # below 0, or the other way round for b < 1)
                n = real_part(n)
                if n.is_trivial_zero():
                    return (1, False, 1, False)
                w, s = E._interval(n, boxes), E._const_sign(b - 1) if not b._names() else None
                if w is not None and s is not None:
                    up = s if w[0] > 0 or w[0] == 0 and w[1] else -s if w[2] < 0 or w[2] == 0 and w[3] else 0
                    if up:
                        return (1, True, E._INF, True) if up > 0 else (0, True, 1, True)
            return anything
        out = anything
        w = E._interval(e, boxes)
        if w is not None:
            out = E._iv_meet(out, E._iv_abs(w))
        for r in E._ASSUMPTIONS:
            # (assumed of abs(e) itself)
            if isinstance(r, type(e)) and r._op()[0][:4] == "rel:":
                kind, a, b = E._relop(r._op()[0][4:]), r.lhs(), r.rhs()
                if _name(b) == "abs":
                    kind, a, b = E._FLIP[kind], b, a
                c = _rational(b)
                if _name(a) == "abs" and c is not None and (a.operands()[0] - e).is_trivial_zero():
                    i = E._iv_of_kind(kind)
                    if i is not None:
                        c = fraction(c)
                        out = E._iv_meet(out, (i[0] + c, i[1], i[2] + c, i[3]))
        return out
    return size(q)


# ------------------------------------------------------------- interface

def sum_range(f, v, a, b, closes=None):
    """
    ("value", r) if the sum of f over v = a, a+1, ..., up to b is known, else
    ("closed", f, a, b, finish): look for a closed form of this sum, and
    finish(r) is the answer then, or ("held",): leave the sum as it is.  closes(f) tells that there surely is one:
    it is preferred to adding many terms, or terms with variables or symbolic
    constants in them, 3*n^2 + 6*n + 5 to n^2 + (n + 1)^2 + (n + 2)^2.
    """
    f, v, a, b = SR(f), SR(v), SR(a), SR(b)
    ia, ib = _check_end(a), _check_end(b)
    if ia and ia == ib:
        raise ValueError("a sum can't run from %s to %s" % (a, b))
    if ia > 0 or ib < 0:                                        # [81]
        return ("value", SR(0))
    if f.is_trivial_zero():                                     # [82]
        return ("value", SR(0))
    free = not _has(f, v)
    if free and not _infinite(f) and not _has_value(f):
        raise ValueError("the summand %s has no value" % f)
    fx, f_float = _exact(f) if not _infinite(f) else (f, False)

    if ia or ib:
        if free:
            return ("value", _endless_constant(f))
        if ia and not ib:                                       # [79]
            f, fx, a, b = f.subs({v: -v}), fx.subs({v: -v}), -b, SR(oo)
            if _ratio(fx, v) != 1:
                raise ValueError("this sum from -Infinity converges only under a condition "
                                 "on its variables; use assume()")
        else:
            side = _ratio(fx, v)
            if side is None:
                return ("held",)
            if side < 0:
                raise ValueError("Sum is divergent.")
        ax, a_float = _exact(a)
        if f_float and _names(f, v):
            return ("closed", f, ax, b, _doubles)
        q = _rational(ax)
        if f_float or q is None or q.denominator() != 1:
            return ("closed", fx, ax, b, _finish(f_float or a_float, None if f_float else _constants(fx, v)))
        # (a start like 1.0 only counts for a rational result, as in Sage)
        return ("closed", fx, ax, b, lambda r: r if _rational(r) is None else _finish(a_float, None)(r))

    ax, a_float = _exact(a)
    bx, b_float = _exact(b)
    n = _length(a if a_float else ax, b if b_float else bx, ax, bx)

    if n is None:                                               # symbolic length
        floats = f_float or a_float or b_float
        if _holds(bx < ax):                                     # [16, 38]
            return ("value", SR(0))
        if not free:
            if floats and not f.is_polynomial(v):
                return ("closed", f, a, b, _doubles)
            return ("closed", fx, ax, bx, _finish(floats, None))
        if _infinite(f):
            raise ValueError("the length of the sum must be known for the summand %s" % f)
        r = fx * (bx - ax + 1)                                  # [63]
        if not _long_expand(r):
            r = r.expand()
        return ("value", _finish(floats, None)(r))

    count = n + 1
    if count <= 0:                                              # [16]
        return ("value", SR(0))
    if free and not f_float:                                    # [63]
        return ("value", f if _infinite(f) else f * count)
    high = _high_power(fx, v)
    if high:
        closes = None
    # A start such as pi or n: a closed form is shorter than the terms
    symbolic = _python(ax) is None and _python(a) is None
    floats, exactly = f_float or a_float, True
    keep = None if symbolic or free else _constants(fx, v)
    if floats and count <= MAX_POINTS and (free or not (symbolic and closes and closes(fx))):
        start = _python(a)
        near = start is None or not a_float or abs(start) + count < 2**53
        if near and (count <= CLOSED_POINTS or not _names(f, v) or not (closes and closes(fx))):
            try:
                return ("value", _add_doubles(f, v, a, count))
            except (_OutOfRange, _Mixed, OverflowError):
                # a few may be in range together; but at the exact numbers behind
                # doubles floor(10*v) can have another value
                exactly = count <= CLOSED_POINTS and not _jumps(fx, v)
    if free:
        return ("value", _to_float(fx * count, None))
    finish = _finish(floats, keep)
    if (count > CLOSED_POINTS or symbolic) and closes and closes(fx):
        return ("closed", fx, ax, ax + n, finish)
    if exactly and count <= MAX_POINTS:
        try:
            r = _add_up(fx, v, ax, count)
            return ("value", finish(r.expand() if r.variables() and _short_polynomial(fx, v) else r))
        except _TooBig:
            pass
    if high:
        return ("held",)
    # too long to add up: the last point is the end [106]
    return ("closed", fx, ax, ax + n, finish)


def _finish(floats, keep):
    """What is to be done with an exact result: nothing, or floats [14]."""
    return (lambda r: _to_float(r, keep)) if floats else (lambda r: r)


def finished(r):
    """A float result as a double; a float 0 is the integer 0, as Sage
    prints it for k over -2.0, ..., 2."""
    p = _number(r)
    if not _is_float(p) or r._s[:1] in "gwh":
        return r
    return SR(RDF(p)) if p != 0 else SR(0)
