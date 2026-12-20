"""Real balls and rectangular complex enclosures for Sage mode."""

import math
import operator
from fractions import Fraction as _F

from _sage_enclosure import _admit, _magnitude, _pi_bounds, _round, _series
from _sage_real import RealField, RealIntervalElement, RealIntervalField


def _ulp(x, p):
    return _F(2) ** (_magnitude(x) + 1 - p)


def _radius(r):
    """A nonnegative error bound at 30 bits, rounded strictly upward."""
    if not r:
        return r
    u = _ulp(r, 30)
    return (math.floor(r / u) + 1) * u


def _decimal(x, digits, up=False):
    """Decimal text and its unit and value, all rounding rational."""
    from _sage_qqbar import _floor_log10
    e = _floor_log10(x)
    u = _F(10) ** (e + 1 - digits)
    n = math.ceil(x / u) if up else math.floor(x / u + _F(1, 2))
    if n >= 10 ** digits:
        n //= 10
        u *= 10
        e += 1
    s = str(n)
    if e + 1 >= digits or e <= -min(5, digits):
        s = s[0] + ("." + s[1:] if len(s) > 1 else "") + "e%+d" % e
    elif e < 0:
        s = "0." + "0" * (-1-e) + s
    else:
        s = s[:e+1] + "." + s[e+1:]
    return s, u, n * u


def _display(mid, rad, p):
    """Include the rounding error of the decimal midpoint in the
    displayed radius. Drop uncertain digits, then round the bound up."""
    from _sage_qqbar import _floor_log10
    if not mid and not rad:
        return "0"
    x = abs(mid)
    digits = p * 31 // 100
    if x and rad:
        digits = min(digits, _floor_log10(x) - _floor_log10(rad))
    while x and digits > 0:
        s, u, value = _decimal(x, digits)
        bound = abs(value - x) + rad
        if bound <= u:
            s = ("-" if mid < 0 else "") + s
            return s if not bound else "[%s +/- %s]" % (s, _decimal(bound, 3, True)[0])
        digits -= 1
    return "[+/- %s]" % _decimal(x + rad, 3, True)[0]


class RealBallField_:
    _is_generic_field = True
    _enclosure = True

    def __init__(self, p):
        self._interval = RealIntervalField(p)
        self._prec = self._interval._prec

    def __repr__(self):
        return "Real ball field with %d bits of precision" % self._prec

    def precision(self):
        return self._interval.precision()

    prec = precision

    def zero(self):
        return self(0)

    def one(self):
        return self(1)

    def pi(self):
        """Use a half-ulp radius only once both bounds round alike."""
        p = self._prec
        lo, hi = _pi_bounds(self._interval, p + p.bit_length() + 24)
        mid = _round(lo, p, "RNDN")
        return RealBall(self, mid, max(_ulp(mid, p) / 2, hi - mid, mid - lo))

    def _mk(self, lo, hi):
        if isinstance(lo, float) or isinstance(hi, float):
            raise NotImplementedError("a nonfinite real ball")
        return self._rounded((lo + hi) / 2, _radius((hi - lo) / 2))

    def _rounded(self, x, r):
        mid = _round(x, self._prec, "RNDZ")
        if mid != x:
            r += _ulp(mid, self._prec)
        return RealBall(self, mid, r)

    def __call__(self, x=0, rad=None):
        """A ball around a value, with an optional extra radius."""
        if rad is not None:
            a, b = self(x), self(rad)
            return RealBall(self, a._mid, a._rad + _radius(abs(b._mid) + b._rad))
        if isinstance(x, RealBall):
            return x if x._F_ is self else self._rounded(x._mid, x._rad)
        if isinstance(x, RealIntervalElement):
            return self._mk(x._lo, x._hi)
        if isinstance(x, (int, _F)):
            return self._rounded(_F(x), _F(0))
        if getattr(x, "_s", None) == "cp":
            return self.pi()
        # Evaluate symbolic values with guard bits. Keep a full ulp
        # for directed rounding, plus the distance from the nearest
        # rounded value when it differs.
        p = self._prec
        v = RealIntervalField(p + 32)(x)
        if isinstance(v._lo, float) or isinstance(v._hi, float):
            raise NotImplementedError("a nonfinite real ball")
        if v._lo == v._hi:
            return self._rounded(v._lo, _F(0))
        c = (v._lo + v._hi) / 2
        mid = _round(c, p, "RNDZ")
        r = max(mid - v._lo, v._hi - mid)
        if mid:
            r = max(r, _ulp(mid, p) + abs(_round(c, p, "RNDN") - mid))
        return RealBall(self, mid, _radius(r))


class RealBall:
    """A dyadic midpoint and an absolute error bound.

    EXAMPLES::

        sage: (RBF(3)/7).contains_zero(), (RBF(2).sqrt()^2 - 2).contains_zero()
        (False, True)
    """

    def __init__(self, field, mid, rad):
        self._F_, self._mid = field, mid
        self._rad = _round(rad, 30, "RNDU")

    @property
    def _lo(self):
        return self._mid - self._rad

    @property
    def _hi(self):
        return self._mid + self._rad

    def parent(self):
        return self._F_

    def real(self):
        return self

    def imag(self):
        return self._F_.zero()

    def mid(self):
        return RealField(self._F_._prec)(self._mid)

    def rad(self):
        return RealField(30)(self._rad)

    def __repr__(self):
        return _display(self._mid, self._rad, self._F_._prec)

    def contains_zero(self):
        return abs(self._mid) <= self._rad

    def __contains__(self, x):
        a = self._F_(x)
        return self._lo <= a._lo and a._hi <= self._hi

    def __bool__(self):
        return bool(self._mid or self._rad)

    def __eq__(self, other):
        a = self._F_(other)
        return not self._rad and not a._rad and self._mid == a._mid

    def __ne__(self, other):
        a = self._F_(other)
        return abs(self._mid - a._mid) > self._rad + a._rad

    def __neg__(self):
        return RealBall(self._F_, -self._mid, self._rad)

    def __add__(self, other):
        if isinstance(other, ComplexEnclosure):
            return NotImplemented
        a = self._F_(other)
        return self._F_._rounded(self._mid + a._mid, self._rad + a._rad)

    __radd__ = __add__

    def __sub__(self, other):
        if isinstance(other, ComplexEnclosure):
            return NotImplemented
        return self + (-self._F_(other))

    def __rsub__(self, other):
        return -self + other

    def __mul__(self, other):
        if isinstance(other, ComplexEnclosure):
            return NotImplemented
        a = self._F_(other)
        r = (abs(self._mid) + self._rad) * a._rad + abs(a._mid) * self._rad
        return self._F_._rounded(self._mid * a._mid, _radius(r))

    __rmul__ = __mul__

    def __truediv__(self, other):
        if isinstance(other, ComplexEnclosure):
            return NotImplemented
        a = self._F_(other)
        if a.contains_zero():
            raise ZeroDivisionError("ball contains zero")
        x = self._mid / a._mid
        r = (self._rad + abs(x) * a._rad) / (abs(a._mid) - a._rad)
        return self._F_._rounded(x, r)

    def __rtruediv__(self, other):
        return self._F_(other) / self

    def __pow__(self, n):
        return _power(self, n)

    def _apply(self, name):
        field = RealIntervalField(self._F_._prec + 32)
        v = getattr(field(self), name)()
        if isinstance(v._lo, float) or isinstance(v._hi, float):
            raise NotImplementedError("a nonfinite real ball")
        return self._F_._rounded((v._lo + v._hi) / 2, (v._hi - v._lo) / 2)

    def sqrt(self):
        return self._apply("sqrt")

    def log(self):
        return self._apply("log")

    def exp(self):
        return self._apply("exp")

    def sin(self):
        return self._apply("sin")

    def cos(self):
        return self._apply("cos")


def _power(a, n):
    if not isinstance(n, int):
        raise NotImplementedError("expected an integer exponent")
    if n < 0:
        return 1 / _power(a, -n)
    parts = (a.real(), a.imag()) if isinstance(a, ComplexEnclosure) else (a,)
    # Both numerator and denominator lengths can grow linearly in n.
    bits = max(abs(q.numerator).bit_length() + q.denominator.bit_length()
               for part in parts for q in (part._lo, part._hi))
    _admit(n * (bits + 2))
    result = a.parent()(1)
    while n:
        if n & 1:
            result *= a
        n >>= 1
        if n:
            a *= a
    return result


def _atan2(y, x, field):
    """Bounds for the principal argument of a nonzero rational pair."""
    if not x and not y:
        raise ValueError("argument of zero")
    p = field._prec
    w = p + p.bit_length() + 24
    a, b = _pi_bounds(field, w)
    if not x:
        return (a/2, b/2) if y > 0 else (-b/2, -a/2)
    t = abs(y / x)
    reciprocal = t > 1
    if reciprocal:
        t = 1 / t
    # atan(t) = pi/4 + atan((t-1)/(t+1)) near 1
    near = 2 * t > 1
    if near:
        t = (1-t) / (1+t)
    if t:
        w += max(0, -_magnitude(t))
        _admit(w)
        l, h = _series("atan", t, w)
        l, h = _F(l, 1 << w), _F(h, 1 << w)
    else:
        l = h = _F(0)
    if near:
        l, h = a/4 - h, b/4 - l
    if reciprocal:
        l, h = a/2 - h, b/2 - l
    if x < 0:
        l, h = a - h, b - l
    return (-h, -l) if y < 0 else (l, h)


class _ComplexField:
    def __init__(self, real):
        self._real, self._prec = real, real._prec

    def __repr__(self):
        return repr(self._real).replace("Real", "Complex", 1)

    def precision(self):
        return self._real.precision()

    prec = precision

    def __call__(self, x=0, y=None):
        r = self._real
        if y is not None:
            return ComplexEnclosure(self, r(x), r(y))
        if isinstance(x, complex):
            return self(x.real, x.imag)
        if isinstance(x, ComplexEnclosure):
            return self(x.real(), x.imag())
        if getattr(x, "_s", None) is not None:
            # Keep the expression exact. Numerical real_part/imag_part
            # could discard precision before reaching the field.
            if x._s.startswith("z"):
                return self(x.real_part(), x.imag_part())
            op = x.operator()
            if op in (operator.add, operator.mul):
                args = x.operands()
                result = self(args[0])
                for a in args[1:]:
                    result = op(result, self(a))
                return result
        return ComplexEnclosure(self, r(x), r.zero())


class ComplexEnclosure:
    """A rectangle with interval or ball coordinates."""

    def __init__(self, field, x, y):
        self._F_, self._x, self._y = field, x, y

    def parent(self):
        return self._F_

    def real(self):
        return self._x

    def imag(self):
        return self._y

    def __repr__(self):
        x, y = self._x, self._y
        if not y:
            return str(x)
        if not x:
            return "%s*I" % y
        if y._hi < 0 and (isinstance(y, RealIntervalElement) or not y._rad):
            return "%s - %s*I" % (x, -y)
        return "%s + %s*I" % (x, y)

    def norm(self):
        return self._x**2 + self._y**2

    def contains_zero(self):
        return self._x.contains_zero() and self._y.contains_zero()

    def arg(self):
        x, y = self._x, self._y
        p = self._F_._prec
        field = RealIntervalField(p)
        if isinstance(x, RealIntervalElement):
            if self.contains_zero():
                raise ValueError("argument of a rectangle containing zero")
            # On a half-plane use a continuous branch. When crossing
            # the negative real axis this gives angles on both sides of pi.
            if y.contains_zero():
                ratio, offset = y / x, field.pi() if x._hi < 0 else field(0)
            else:
                ratio, offset = -x / y, field.pi() / (2 if y._lo > 0 else -2)
            lo = _atan2(ratio._lo, _F(1), field)[0]
            hi = _atan2(ratio._hi, _F(1), field)[1]
            return offset + field._mk(lo, hi)
        if not x and not y:
            return self._F_._real.zero()
        if self.contains_zero() or (x._lo < 0 and y._lo < 0 <= y._hi):
            r = field.pi()._hi
            return self._F_._real._mk(-r, r)
        if not x or not y or (not x._rad and not y._rad and abs(x._mid) == abs(y._mid)):
            pi = self._F_._real.pi()
            if not y:
                return pi if x._hi < 0 else self._F_._real.zero()
            if y._hi < 0:
                pi = -pi
            if not x:
                return pi / 2
            return pi / 4 if x._lo > 0 else (3 * pi) / 4
        corners = [_atan2(j, i, field) for i in (x._lo, x._hi) for j in (y._lo, y._hi)]
        lo = min(v[0] for v in corners)
        hi = max(v[1] for v in corners)
        a, b = _atan2(y._mid, x._mid, field)
        m = (a+b)/2
        return self._F_._real._rounded(m, max(m-lo, hi-m))

    def __neg__(self):
        return self._F_(-self._x, -self._y)

    def __add__(self, other):
        a = self._F_(other)
        return self._F_(self._x + a._x, self._y + a._y)

    __radd__ = __add__

    def __sub__(self, other):
        return self + (-self._F_(other))

    def __rsub__(self, other):
        return -self + other

    def __mul__(self, other):
        a = self._F_(other)
        return self._F_(self._x * a._x - self._y * a._y, self._x * a._y + self._y * a._x)

    __rmul__ = __mul__

    def __truediv__(self, other):
        a = self._F_(other)
        if a.contains_zero():
            raise ZeroDivisionError("complex enclosure contains zero")
        z = self * self._F_(a._x, -a._y)
        d = a.norm()
        return self._F_(z._x/d, z._y/d)

    def __rtruediv__(self, other):
        return self._F_(other) / self

    def __pow__(self, n):
        return _power(self, n)


_fields = {}


def RealBallField(prec=53):
    """Real ball arithmetic at prec bits."""
    key = ("RBF", int(prec))
    if key not in _fields:
        _fields[key] = RealBallField_(key[1])
    return _fields[key]


def ComplexBallField(prec=53):
    """Complex ball arithmetic at prec bits."""
    key = ("CBF", int(prec))
    if key not in _fields:
        _fields[key] = _ComplexField(RealBallField(key[1]))
    return _fields[key]


def ComplexIntervalField(prec=53):
    """Complex interval arithmetic at prec bits."""
    key = ("CIF", int(prec))
    if key not in _fields:
        _fields[key] = _ComplexField(RealIntervalField(key[1]))
    return _fields[key]


RBF = RealBallField()
CBF = ComplexBallField()
CIF = ComplexIntervalField()
