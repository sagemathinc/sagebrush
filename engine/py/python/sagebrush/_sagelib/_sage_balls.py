"""Real balls and rectangular complex enclosures for Sage mode."""

import math
import operator
from fractions import Fraction as _F

from _sage_enclosure import _Enclosure, _RealEnclosure, _admit, _is_symbolic, _magnitude, _pi_bounds, _round, _series
from _sage_real import ComplexNumberMP, RealField, RealIntervalElement, RealIntervalField, RealNumberMP, _enclosed, _is_algebraic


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
            # A stored radius needs an outward bound even when the sum
            # lands exactly on a three-digit decimal boundary. For an
            # exact ball the only error is the decimal conversion itself.
            if rad:
                bound = _radius(bound)
            return s if not bound else "[%s +/- %s]" % (s, _decimal(bound, 3, True)[0])
        digits -= 1
    return "[+/- %s]" % _decimal(x + rad, 3, True)[0]


class RealBallField_:
    _is_generic_field = True
    _enclosure = True

    def is_exact(self):
        return False

    def is_field(self, proof=True):
        return True

    def __init__(self, p):
        if p < 2:
            raise ValueError("precision must be at least 2")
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

    def _nan(self):
        return RealBall(self, math.nan, math.inf)

    def _mk(self, lo, hi):
        if lo != lo or hi != hi:
            return self._nan()
        if isinstance(lo, float) or isinstance(hi, float):
            if lo == hi:
                return RealBall(self, lo, _F(0))
            raise NotImplementedError("a nonfinite real ball")
        result = self._rounded((lo + hi) / 2, _radius((hi - lo) / 2))
        if result.contains_zero() and (lo >= 0 or hi <= 0):
            return self._range(lo, hi)
        return result

    def _range(self, lo, hi):
        """Enclose both endpoints, preserving a known sign even when
        rounding the 30-bit radius would put zero inside the ball."""
        mid = _round((lo + hi) / 2, self._prec, "RNDZ")
        rad = _round(max(mid - lo, hi - mid), 30, "RNDU")
        # A ball can store more midpoint bits than the working precision.
        # Anchor the near end and move the far end only outwards.
        if lo >= 0 and mid <= rad:
            mid = lo + rad
        elif hi <= 0 and mid >= -rad:
            mid = hi - rad
        return RealBall(self, mid, rad)

    def _rounded(self, x, r):
        mid = _round(x, self._prec, "RNDZ")
        if mid != x:
            r += _ulp(mid, self._prec)
        return RealBall(self, mid, r)

    def __call__(self, x=0, rad=None):
        """A ball around a value, with an optional extra radius."""
        if rad is not None:
            if not isinstance(rad, (int, _F, float, RealNumberMP)):
                raise TypeError("expected a numeric radius")
            a, b = self(x), self(rad)
            if isinstance(b._mid, float):
                raise ValueError("expected a finite radius")
            return RealBall(self, a._mid, a._rad + _radius(abs(b._mid) + b._rad))
        x = _enclosed(x)
        if isinstance(x, RealBall):
            return x if x._F_ is self else RealBall(self, x._mid, x._rad)
        if isinstance(x, ComplexEnclosure):
            if x.imag():
                raise TypeError("unable to convert a nonreal enclosure to a real ball")
            return self(x.real())
        if isinstance(x, str):
            x = x.strip()
            if x.startswith("[") and x.endswith("]") and x.count("+/-") == 1:
                m, r = x[1:-1].split("+/-")
                return self(m.strip() or 0, _F(r.strip()))
            if "/" in x:
                raise ValueError("unsupported string format")
            # Parse with guard bits, then include the error in both the
            # decimal conversion and rounding to the nearest midpoint.
            q = _F(x)
            p = self._prec
            work = _round(q, p + 10, "RNDZ")
            mid = _round(work, p, "RNDN")
            r = abs(work - mid)
            if q != work:
                r += _ulp(work, p + 10)
            return RealBall(self, mid, _radius(_radius(r)))
        if isinstance(x, (tuple, list)):
            return self(self._interval(x))
        # Integers and binary floating-point inputs are exact dyadics.
        # A ball may store a midpoint wider than its parent's working precision.
        if isinstance(x, int):
            return RealBall(self, _F(x), _F(0))
        if isinstance(x, float) and math.isfinite(x):
            return RealBall(self, _F(float(x)), _F(0))
        if isinstance(x, RealNumberMP) and not x._special:
            return RealBall(self, x._q(), _F(0))
        if isinstance(x, RealIntervalElement):
            return self._mk(x._lo, x._hi)
        if isinstance(x, _F):
            return self._rounded(_F(x), _F(0))
        if getattr(x, "_s", None) == "cp":
            return self.pi()
        if getattr(x, "_s", None) and x._s.startswith("P{ce}"):
            return self(x.operands()[1]).exp()
        # Evaluate symbolic values with guard bits. Keep a full ulp
        # for directed rounding, plus the distance from the nearest
        # rounded value when it differs.
        p = self._prec
        v = RealIntervalField(p + 32)(x)
        if v._nan():
            return self._nan()
        if v._lo == v._hi and isinstance(v._lo, float):
            return RealBall(self, v._lo, _F(0))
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


class RealBall(_RealEnclosure):
    """A dyadic midpoint and an absolute error bound.

    EXAMPLES::

        sage: (RBF(3)/7).contains_zero(), (RBF(2).sqrt()^2 - 2).contains_zero()
        (False, True)
        sage: a = exp(RBF(0, 1))
        sage: a > 0, 1/a, a.log().contains_zero()
        (True, [+/- 2.72], True)
    """

    _ball = True

    def __init__(self, field, mid, rad):
        self._F_, self._mid = field, mid
        self._rad = _round(rad, 30, "RNDU")

    @property
    def _lo(self):
        return self._mid - self._rad

    def _wide(self):
        return self._rad and not isinstance(self._mid, float) and (
            not self._mid or self._rad >= _ulp(self._mid, 30))

    @property
    def _hi(self):
        return self._mid + self._rad

    def parent(self):
        return self._F_

    def _real_value(self, q, rnd):
        # A stored midpoint or endpoint can have more bits than the
        # working precision. Rounding an endpoint out would exclude it.
        p = self._F_._prec
        if not isinstance(q, float):
            n = abs(q.numerator)
            p = max(p, n.bit_length() - (n & -n).bit_length() + 1)
        return RealField(p, rnd=rnd)(q)

    def mid(self):
        return self._real_value(self._mid, "RNDN")

    def lower(self):
        """The midpoint minus the radius.

        EXAMPLES::

            sage: a = abs(RBF(0, 1))
            sage: a.lower(), a.lower() in a
            (-1.00000000186265, True)
        """
        return self._real_value(self._lo, "RNDD")

    def upper(self):
        """The midpoint plus the radius.

        EXAMPLES::

            sage: a = abs(RBF(-2, 1))
            sage: a.upper(), a.upper() in a
            (3.00000000186265, True)
        """
        return self._real_value(self._hi, "RNDU")

    def rad(self):
        return RealField(30)(self._rad)

    def __repr__(self):
        if self._mid != self._mid:
            return "nan"
        if isinstance(self._mid, float) or self._rad == math.inf:
            return "[+/- inf]"
        return _display(self._mid, self._rad, self._F_._prec)

    def contains_zero(self):
        return self._mid != self._mid or abs(self._mid) <= self._rad

    def __contains__(self, x):
        a = self._F_(x)
        return self._mid != self._mid or (self._lo <= a._lo and a._hi <= self._hi)

    def __bool__(self):
        return bool(self._mid or self._rad)

    def __abs__(self):
        # Keep the whole radius even when the ball straddles zero.
        return -self if self._mid < 0 else self

    abs = __abs__

    def __neg__(self):
        return RealBall(self._F_, -self._mid, self._rad)

    def _add(self, a):
        if self._mid != self._mid or a._mid != a._mid:
            return self._F_._nan()
        if isinstance(self._mid, float) or isinstance(a._mid, float):
            from _sage_real import _endpoint_sum
            return self._F_(_endpoint_sum(self._mid, a._mid))
        if self._wide() or a._wide():
            return self._F_._range(self._lo + a._lo, self._hi + a._hi)
        return self._F_._rounded(self._mid + a._mid, self._rad + a._rad)

    def _mul(self, a):
        if self._mid != self._mid or a._mid != a._mid:
            return self._F_._nan()
        if isinstance(self._mid, float) or isinstance(a._mid, float):
            if self.contains_zero() or a.contains_zero():
                return self._F_._nan()
            return self._F_(self._F_._interval(self) * self._F_._interval(a))
        if self._wide() or a._wide():
            products = [x*y for x in (self._lo, self._hi) for y in (a._lo, a._hi)]
            return self._F_._range(min(products), max(products))
        r = (abs(self._mid) + self._rad) * a._rad + abs(a._mid) * self._rad
        return self._F_._rounded(self._mid * a._mid, _radius(r))

    def _div(self, a):
        if self._mid != self._mid or a.contains_zero():
            return self._F_._nan()
        if isinstance(self._mid, float) or isinstance(a._mid, float) or self._wide() or a._wide():
            # A wide divisor is asymmetric under inversion. Center the
            # result on the range, so a positive quotient stays positive.
            return self._F_(self._F_._interval(self) / self._F_._interval(a))
        x = self._mid / a._mid
        r = (self._rad + abs(x) * a._rad) / (abs(a._mid) - a._rad)
        return self._F_._rounded(x, r)

    def __pow__(self, n):
        if _is_symbolic(n, include_i=True):
            return NotImplemented
        if isinstance(n, _F) and n == _F(1, 2):
            # Keep a guard bit. The truncated root is within half an
            # ulp before the final rounding to the ball precision.
            if self._rad or self._mid <= 0 or self._mid == math.inf:
                return self.sqrt()
            from _sage_enclosure import _root
            p = self._F_._prec
            lo = _root(self._mid, p + 1, False)
            r = _F(0) if lo * lo == self._mid else _ulp(lo, p + 1)
            if _round(lo, p, "RNDZ") != lo:
                r = _radius(r)
            return self._F_._rounded(lo, r)
        if isinstance(n, int) and n and self._wide() and (n > 0 or not self.contains_zero()):
            # An even power has a minimum at zero. Repeated multiplication
            # would treat the copies as independent signed factors.
            field = RealIntervalField(self._F_._prec + 32)
            v = field(self) ** n
            return self._F_._range(v._lo, v._hi)
        return _power(self, n)

    def _apply(self, name):
        if self._mid != self._mid or (name == "sqrt" and self._lo < 0) or (name == "log" and self._lo <= 0):
            return self._F_._nan()
        field = RealIntervalField(self._F_._prec + 32)
        v = getattr(field(self), name)()
        if isinstance(v._lo, float) or isinstance(v._hi, float):
            if v._nan() or v._lo == v._hi:
                return self._F_(v)
            raise NotImplementedError("a nonfinite real ball")
        if name == "exp" and v._hi >= 2 * v._lo > 0:
            # Align wide endpoint images on the radius grid. Allow a
            # half-unit on each side for the alignment, unless that
            # would swallow the positive lower endpoint.
            u = _ulp(v._hi, 30)
            lo = (math.floor(v._lo / u) - _F(1, 2)) * u
            hi = (math.ceil(v._hi / u) + _F(1, 2)) * u
            if lo > 0:
                return self._F_._range(lo, hi)
        return self._F_._range(v._lo, v._hi)

    def sqrt(self):
        if self._mid == math.inf:
            return self
        if not self._rad and self._mid >= 0:
            from _sage_enclosure import _root
            p = self._F_._prec
            mid = _root(self._mid, p, False)
            return RealBall(self._F_, mid, _F(0) if mid * mid == self._mid else _ulp(mid, p))
        if self._lo > 0 and self._wide():
            # For a wide ball work at the 30-bit radius precision.
            # Truncate the center, strictly round the radius up on
            # the same grid, then allow for the center truncation.
            from _sage_enclosure import _root
            unit = _ulp(self._mid, 30)
            m = _round(self._mid, 30, "RNDD")
            r = (math.floor(self._rad / unit) + 1) * unit
            a = _root(max(_F(0), m - r), 30, False)
            b = _root(m + r + unit, 30, False)
            # Guard the roots by one unit and align the magnitudes
            # before halving their sum and difference.
            u = _ulp(b, 30)
            lo = a - _ulp(a, 30) if a else a
            hi = b + u
            aligned = math.floor(lo / u) * u
            rad = (hi - aligned) / 2 + (u / 2 if lo != aligned else 0)
            result = self._F_._rounded((aligned + hi) / 2, rad)
            if result._lo > 0:
                return result
        return self._apply("sqrt")

    def log(self):
        return self._apply("log")

    def exp(self):
        return self._apply("exp")

    def _hyperbolic(self, name):
        # On the nonnegative half-axis cosh is increasing too. Use
        # directed exponentials at each endpoint, retaining guard bits
        # through cancellation near zero.
        from _sage_enclosure import _exp
        if isinstance(self._mid, float):
            if self._mid != self._mid or name == "sinh":
                return self
            if name == "cosh":
                return abs(self)
            return self._F_(1 if self._mid > 0 else -1)
        field = RealIntervalField(self._F_._prec + 32)
        v = field(self)
        if name == "cosh":
            v = abs(v)

        def image(q):
            if name == "sinh":
                return (q - 1/q) / 2
            if name == "cosh":
                return (q + 1/q) / 2
            return (q*q - 1) / (q*q + 1)

        a = image(_exp(v._lo, field._prec)[0])
        b = image(_exp(v._hi, field._prec)[1])
        bounds = field._mk(a, b)
        return self._F_._range(bounds._lo, bounds._hi)

    def sinh(self):
        return self._hyperbolic("sinh")

    def cosh(self):
        return self._hyperbolic("cosh")

    def tanh(self):
        return self._hyperbolic("tanh")

    def arctan(self):
        if self._mid != self._mid:
            return self._F_._nan()
        if isinstance(self._mid, float):
            return self._F_.pi() / (2 if self._mid > 0 else -2)
        f = self._F_._interval
        lo = _atan2(self._lo, _F(1), f)[0]
        hi = _atan2(self._hi, _F(1), f)[1]
        return self._F_._range(lo, hi)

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
    if not n:
        return a.parent().one()
    # Both numerator and denominator lengths can grow linearly in n.
    bits = max([abs(q.numerator).bit_length() + q.denominator.bit_length()
                for part in parts for q in (part._lo, part._hi) if not isinstance(q, float)] or [0])
    _admit(n * (bits + 2))
    result = a.parent()(1)
    while n:
        if n & 1:
            result *= a
        n >>= 1
        if n:
            if isinstance(a, ComplexEnclosure):
                x, y = a.real(), a.imag()
                a = a.parent()(x**2 - y**2, 2*x*y)
            else:
                a *= a
    return result


def _atan2(y, x, field):
    """Bounds for the principal argument of a nonzero rational pair."""
    if not x and not y:
        raise ValueError("argument of zero")
    p = field._prec
    w = p + p.bit_length() + 24
    a, b = _pi_bounds(field, w)
    if not x or isinstance(y, float):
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
    _is_generic_field = True
    _enclosure = True
    _complex = True

    def is_exact(self):
        return False

    def is_field(self, proof=True):
        return True

    def zero(self):
        return self(0)

    def one(self):
        return self(1)

    def __init__(self, real):
        self._real, self._prec = real, real._prec
        self._element = _ComplexBall if isinstance(real, RealBallField_) else _ComplexInterval

    def __repr__(self):
        return repr(self._real).replace("Real", "Complex", 1)

    def precision(self):
        return self._real.precision()

    prec = precision

    def __call__(self, x=0, y=None):
        r = self._real
        if y is not None:
            return self._element(self, r(x), r(y))
        if isinstance(x, tuple) and len(x) == 2 and self._element is _ComplexInterval:
            return self(*x)
        x = _enclosed(x)
        if _is_algebraic(x):
            return self(x.real(), x.imag())
        if isinstance(x, ComplexNumberMP):
            return self(x.real(), x.imag())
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
            if op is operator.pow and x.operands()[0]._s == "ce":
                return self(x.operands()[1]).exp()
            if op in (operator.add, operator.mul):
                args = x.operands()
                result = self(args[0])
                for a in args[1:]:
                    result = op(result, self(a))
                return result
        return self._element(self, r(x), r.zero())


class ComplexEnclosure(_Enclosure):
    """A rectangle with interval or ball coordinates.

    EXAMPLES::

        sage: bool(CIF(0)), CBF(3, 4).conjugate()
        (False, 3.000000000000000 - 4.000000000000000*I)
        sage: CIF(0, RIF(-2, 0)).arg()
        -1.570796326794897?
    """

    _complex = True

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

    def __bool__(self):
        return bool(self._x or self._y)

    def __contains__(self, other):
        a = self._F_(other)
        return a._x in self._x and a._y in self._y

    def conjugate(self):
        return self._F_(self._x, -self._y)

    def _norm(self):
        return self._x**2 + self._y**2

    def exp(self):
        """The exponential in rectangular coordinates.

        EXAMPLES::

            sage: exp(CIF(0, 0))
            1
        """
        scale = self._x.exp()
        return self._F_(scale * self._y.cos(), scale * self._y.sin())

    def __abs__(self):
        if self._ball and (self._x._rad or self._y._rad):
            if not self._x or not self._y:
                return abs(self._x or self._y)
            r = self._F_._real
            if self._x._mid != self._x._mid or self._y._mid != self._y._mid:
                return r._nan()
            # The rectangular modulus uses the sum of the squared
            # midpoints with product errors, intersected with [0, inf).
            # Keep this bound separate from the norm used for division.
            if isinstance(self._x._mid, float) or isinstance(self._y._mid, float):
                return r(math.inf)
            f = RealIntervalField(r._prec + 32)
            x, y = f(self._x), f(self._y)
            hi = (x**2 + y**2)._hi
            center = self._x._mid**2 + self._y._mid**2
            v = f(max(0, 2*center - hi), hi).sqrt()
            return r._range(v._lo, v._hi)
        return self._norm().sqrt()

    abs = __abs__

    def contains_zero(self):
        return self._x.contains_zero() and self._y.contains_zero()

    def arg(self):
        x, y = self._x, self._y
        p = self._F_._prec
        field = RealIntervalField(p)
        if isinstance(x, RealIntervalElement):
            if x._nan() or y._nan():
                return field(math.nan)
            if self.contains_zero():
                # At a boundary the possible directions are exactly the
                # sector between the nonempty coordinate half-axes.
                if not x and not y:
                    raise ValueError("argument of zero")
                if (x._lo < 0 < x._hi and (not y or y._lo < 0 < y._hi)) or (
                        not x and y._lo < 0 < y._hi):
                    raise ValueError("argument of a rectangle strictly containing zero")
                axes = []
                if x._hi > 0:
                    axes.append(4 if x._lo < 0 and y._hi == 0 else 0)
                if y._hi > 0:
                    axes.append(1)
                if x._lo < 0:
                    axes.append(2)
                if y._lo < 0:
                    axes.append(3 if x._lo < 0 else -1)
                result = field(min(axes), max(axes)) * (field.pi() / 2)
                result._negative_upper_zero = True
                return result
            # On a half-plane use a continuous branch. When crossing
            # the negative real axis this gives angles on both sides of pi.
            if y.contains_zero():
                ratio, offset = y / x, field.pi() if x._hi < 0 else field(0)
            else:
                ratio, offset = -x / y, field.pi() / (2 if y._lo > 0 else -2)
            if ratio._nan():
                return field(math.nan)
            lo = _atan2(ratio._lo, _F(1), field)[0]
            hi = _atan2(ratio._hi, _F(1), field)[1]
            return offset + field._mk(lo, hi)
        if isinstance(x._mid, float) or isinstance(y._mid, float):
            r = self._F_._real
            if x._mid != x._mid or y._mid != y._mid or (
                    isinstance(x._mid, float) and isinstance(y._mid, float)):
                return r._nan()
            if isinstance(y._mid, float):
                return r.pi() / (2 if y._mid > 0 else -2)
            if x._mid > 0:
                return r.zero()
            if y._lo < 0 <= y._hi:
                return r._mk(-field.pi()._hi, field.pi()._hi)
            return -r.pi() if y._hi < 0 else r.pi()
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
        if x._wide() or y._wide():
            return self._F_._real._range(lo, hi)
        a, b = _atan2(y._mid, x._mid, field)
        m = (a+b)/2
        return self._F_._real._rounded(m, max(m-lo, hi-m))

    def __neg__(self):
        return self._F_(-self._x, -self._y)

    def _add(self, a):
        return self._F_(self._x + a._x, self._y + a._y)

    def _mul(self, a):
        return self._F_(self._x * a._x - self._y * a._y, self._x * a._y + self._y * a._x)

    def _div(self, a):
        # A real or imaginary ball divisor needs no squared modulus.
        # Squaring a wide ball can introduce a spurious zero.
        if self._ball and (not a._x or not a._y):
            d = a._y if a._y else a._x
            x = self._x / d if self._x or not self._y else 0
            y = self._y / d if self._y else 0
            return self._F_(y, -x) if a._y else self._F_(x, y)
        if a.contains_zero():
            r = self._F_._real
            nan = r._nan() if self._ball else r(math.nan)
            return self._F_(nan, nan)
        z = self * a.conjugate()
        d = a._norm()
        if self._ball and d.contains_zero():
            # Evaluate the quotient in intervals to retain the positive
            # lower bound of the squared modulus.
            field = ComplexIntervalField(self._F_._prec)
            return self._F_(field(self) / field(a))
        return self._F_(z._x/d, z._y/d)

    def __pow__(self, n):
        if _is_symbolic(n, include_i=True):
            return NotImplemented
        return _power(self, n)


class _ComplexInterval(ComplexEnclosure):
    norm = ComplexEnclosure._norm


class _ComplexBall(ComplexEnclosure):
    _ball = True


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
