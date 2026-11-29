"""Complex arithmetic (design/rill.md §4), loaded by base.arith at the first complex operand: R 4.5.3's
multiplication, division and power, fitted black-box (rill-tests/arith/test_4.R), and Re() and Im().

Each operation works on the parts as doubles, so that a part holding R's NA (values.na_part) stays NA as R's does.
* is C's complex multiplication in its Annex G form; / is Smith's method with Baudin and Smith's form where the
ratio underflows, and Annex G's recovery of infinities; ^ is a whole power by repeated multiplication, else C's
cpow, exp(w log z), with C's complex log and exp.
"""

import math

from . import mem
from .eval import NotSupported, RError
from .values import RVector, cplx_of, cplx_parts, is_na_part


def op(name, a, b):
    """The complex result of a NAME b for elements a and b (None: NA_complex_)."""
    (ar, ai), (br, bi) = cplx_parts(a), cplx_parts(b)
    if name == "+":
        return cplx_of(ar + br, ai + bi)
    if name == "-":
        return cplx_of(ar - br, ai - bi)
    if name == "*":
        return cplx_of(*_cmul(ar, ai, br, bi))
    if name == "/":
        return cplx_of(*_cdiv(ar, ai, br, bi))
    return cplx_of(*_cpow(ar, ai, br, bi))


def _q(n, m):
    """n / m as C divides doubles: by zero, a signed infinity or NaN."""
    try:
        return n / m
    except ZeroDivisionError:
        return math.nan if n == 0 or n != n else math.copysign(math.inf, n) * math.copysign(1.0, m)


def _unit(x):
    """C's copysign(isinf(x) ? 1 : 0, x): an infinite part as a signed 1, any other as a signed 0."""
    return math.copysign(1.0 if math.isinf(x) else 0.0, x)


def _cmul(a, b, c, d):
    """(a+bi)(c+di) as C's Annex G multiplication: the plain products, then, where both parts are NaN, the infinite
    operands recovered from them (Inf * (NA+1i) is NaN+Infi)."""
    ac, bd, ad, bc = a * c, b * d, a * d, b * c
    x, y = ac - bd, ad + bc
    if x != x and y != y:
        again = False
        if math.isinf(a) or math.isinf(b):
            a, b = _unit(a), _unit(b)
            c, d = (math.copysign(0.0, c) if c != c else c), (math.copysign(0.0, d) if d != d else d)
            again = True
        if math.isinf(c) or math.isinf(d):
            c, d = _unit(c), _unit(d)
            a, b = (math.copysign(0.0, a) if a != a else a), (math.copysign(0.0, b) if b != b else b)
            again = True
        if not again and any(math.isinf(p) for p in (ac, bd, ad, bc)):
            a, b, c, d = [math.copysign(0.0, p) if p != p else p for p in (a, b, c, d)]
            again = True
        if again:
            x, y = math.inf * (a * c - b * d), math.inf * (a * d + b * c)
    return x, y


def _cdiv(a, b, c, d):
    """(a+bi)/(c+di) as R divides: Smith's method by the larger part of the divisor, with Baudin and Smith's
    form where the ratio underflows (a subnormal or zero ratio), the divisor halved near the top of the doubles,
    and C's Annex G recovery where both parts are NaN (1i / -0 is NaN-Infi, (2^1023+2^1023i) / itself is 1+0i)."""
    a0, b0, c0, d0 = a, b, c, d
    if max(abs(c), abs(d)) >= _HALF_MAX:
        a, b, c, d = a * 0.5, b * 0.5, c * 0.5, d * 0.5
    if abs(d) <= abs(c):
        r = _q(d, c)
        den = c + d * r
        if abs(r) >= _DBL_MIN:
            x, y = _q(a + b * r, den), _q(b - a * r, den)
        else:
            x, y = _q(a + d * _q(b, c), den), _q(b - d * _q(a, c), den)
    else:
        r = _q(c, d)
        den = c * r + d
        if abs(r) >= _DBL_MIN:
            x, y = _q(a * r + b, den), _q(b * r - a, den)
        else:
            x, y = _q(c * _q(a, d) + b, den), _q(c * _q(b, d) - a, den)
    if x != x and y != y:
        a, b, c, d = a0, b0, c0, d0
        if c == 0 and d == 0 and (a == a or b == b):
            x, y = math.copysign(math.inf, c) * a, math.copysign(math.inf, c) * b
        elif (math.isinf(a) or math.isinf(b)) and math.isfinite(c) and math.isfinite(d):
            a, b = _unit(a), _unit(b)
            x, y = math.inf * (a * c + b * d), math.inf * (b * c - a * d)
        elif (math.isinf(c) or math.isinf(d)) and math.isfinite(a) and math.isfinite(b):
            c, d = _unit(c), _unit(d)
            x, y = 0.0 * (a * c + b * d), 0.0 * (b * c - a * d)
    if any(p != 0 and abs(p) < _DBL_MIN for p in (a0, b0, c0, d0)) and \
            any(p != p or abs(p) < _DBL_MIN for p in (x, y)):
        # (a subnormal part, and a quotient part that underflows to subnormal or 0, or is NaN: R rounds these in a
        # way the fit doesn't reach yet; its other quotients of subnormal parts agree but for the last digits)
        raise NotSupported("complex division with a subnormal part")
    return x, y


_DBL_MIN = 2.2250738585072014e-308
_HALF_MAX = 8.988465674311579e+307  # (the largest double / 2)


def _cpow(a, b, c, d):
    """(a+bi)^(c+di) as R raises it: to the power 0, 1 even for NA; 0 to a power with an imaginary part NaN+NaNi,
    else 0 or Inf+0i; a whole real power up to 65536 by repeated multiplication (a negative one its reciprocal);
    otherwise C's cpow, exp((c+di) log(a+bi)) with C's complex log and exp (Inf^1i is NaN+NaNi)."""
    if c == 0 and d == 0:
        return 1.0, 0.0
    if a == 0 and b == 0:
        if d != 0:
            return math.nan, math.nan
        return (0.0, 0.0) if c > 0 else (math.inf, 0.0)
    if d == 0 and math.isfinite(c) and c == int(c) and abs(c) <= 65536:
        k, x, y, px, py = int(abs(c)), 1.0, 0.0, a, b
        while k:
            if k & 1:
                x, y = _cmul(x, y, px, py)
            k >>= 1
            if k:
                px, py = _cmul(px, py, px, py)
        return _cdiv(1.0, 0.0, x, y) if c < 0 else (x, y)
    lx, ly = _clog(a, b)
    return _cexp(*_cmul(c, d, lx, ly))


def _clog(x, y):
    """C's complex log: log|z| taken apart where |z| would leave the doubles or near 1 (log1p), and C's values at
    the infinities and NaNs."""
    if math.isinf(x) or math.isinf(y):
        return math.inf, (math.nan if x != x or y != y else math.atan2(y, x))
    if x != x or y != y:
        return math.nan, math.nan
    ax, ay = abs(x), abs(y)
    if ax > _HALF_MAX / 2 or ay > _HALF_MAX / 2:
        re = math.log(math.hypot(ax / 2, ay / 2)) + _LN2
    elif ax < _DBL_MIN and ay < _DBL_MIN:
        re = math.log(math.hypot(math.ldexp(ax, 53), math.ldexp(ay, 53))) - 53 * _LN2 if ax or ay else -math.inf
    else:
        h = math.hypot(ax, ay)
        if 0.71 <= h <= 1.73:
            am, an = max(ax, ay), min(ax, ay)
            re = math.log1p((am - 1) * (am + 1) + an * an) / 2
        else:
            re = math.log(h)
    return re, math.atan2(y, x)


_LN2 = 0.6931471805599453


def _cexp(x, y):
    """C's complex exp, with its values at the infinities and NaNs."""
    if math.isinf(x):
        if x > 0:
            if y == 0:
                return math.inf, y
            if math.isinf(y) or y != y:
                return math.inf, math.nan
            return math.inf * math.cos(y), math.inf * math.sin(y)
        if math.isinf(y) or y != y:
            return 0.0, math.copysign(0.0, y)
        return 0.0 * math.cos(y), 0.0 * math.sin(y)
    if x != x:
        return (math.nan, y) if y == 0 else (math.nan, math.nan)
    if math.isinf(y) or y != y:
        return math.nan, math.nan
    if y == 0:
        try:
            return math.exp(x), y
        except OverflowError:
            return math.inf, y
    try:
        m = math.exp(x)
    except OverflowError:
        # (e^x past the doubles: each part as e^(x + log|cos y|), which can still be finite)
        return _scaled(x, math.cos(y)), _scaled(x, math.sin(y))
    return m * math.cos(y), m * math.sin(y)


def _scaled(x, f):
    """e^x f where e^x alone overflows."""
    if f == 0:
        return f
    try:
        return math.copysign(math.exp(x + math.log(abs(f))), f)
    except OverflowError:
        return math.copysign(math.inf, f)


def _part(imag):
    """Re() and Im(): a complex vector's real or imaginary parts (a part that is NA, NA), a number's value or 0,
    with the argument's attributes (R 4.5.3: Im(NA_real_) is 0)."""
    def f(sess, call, args):
        v = args[0][1]
        if not isinstance(v, RVector) or v.type == "character" or (v.attrs and "class" in v.attrs):
            raise RError("non-numeric argument to function", call)
        with mem.reserve(len(v.data), "double"):
            if v.type == "complex":
                data = []
                for z in v.data:
                    e = None if z is None else (z.imag if imag else z.real)
                    data.append(None if e is None or is_na_part(e) else e)
            elif imag:
                data = [0.0] * len(v.data)
            else:
                data = [None if e is None else (1.0 if e else 0.0) if v.type == "logical" else float(e)
                        for e in v.data]
            return RVector("double", data, dict(v.attrs) if v.attrs else None)
    return f


# the builtins base.py registers, by R name (each reached through base._lazy at its first call)
ENTRIES = {"Re": _part(False), "Im": _part(True)}
