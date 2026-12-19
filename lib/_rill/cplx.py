"""Complex arithmetic (design/rill.md §4), loaded by base.arith at the first complex operand: R 4.5.3's
multiplication, division and power, fitted black-box (rill-tests/arith/test_4.R), and Re() and Im(); and (plan80
family 2, rill-tests/math/test_7.R) Mod, Arg and Conj, and sqrt and exp of a complex vector.

Each operation works on the parts as doubles, a missing part (R's NA) as None.  Where a step's result is NaN or NA,
it is the first such operand's, sign included, as R's arithmetic gives on x86-64 (_nan): that is decided here, not
left to the runtime's floating point, whose NaN payloads aren't kept in every state.  * is C's complex
multiplication in its Annex G form; / is Smith's method with Baudin and Smith's form where the ratio underflows,
and Annex G's recovery of infinities; ^ is a whole power by repeated multiplication, else C's cpow, exp(w log z),
with C's complex log and exp.
"""

import cmath
import math

from . import mem
from .eval import NotSupported, RError
from .values import RVector, cplx_of, cplx_parts


def op(name, a, b):
    """The complex result of a NAME b for elements a and b (None: NA_complex_)."""
    (ar, ai), (br, bi) = cplx_parts(a), cplx_parts(b)
    if name == "+":
        # (of two missing parts, the second operand's: R 4.5.3, Im((-1+NaNi) + (2+NAi)) is NA)
        return cplx_of(_a(ar, br, 1), _a(ai, bi, 1))
    if name == "-":
        return cplx_of(_s(ar, br), _s(ai, bi))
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


def _nan(x, y, w):
    """What a step on x and y gives where it gives NaN: of an NA (None) or NaN operand, x's, or y's first when w
    (the operand order R's compiled step has, fitted: an x86-64 instruction keeps its first NaN operand), sign
    included (C's copysign reads it); else a new NaN, which x86-64 makes negative."""
    for v in ((y, x) if w else (x, y)):
        if v is None or v != v:
            return v
    return -math.nan


def _a(x, y, w=0):
    if x is None or y is None:
        return _nan(x, y, w)
    r = x + y
    return r if r == r else _nan(x, y, w)


def _s(x, y, w=0):
    if x is None or y is None:
        return _nan(x, y, w)
    r = x - y
    return r if r == r else _nan(x, y, w)


def _m(x, y, w=0):
    if x is None or y is None:
        return _nan(x, y, w)
    r = x * y
    return r if r == r else _nan(x, y, w)


def _d(x, y, w=0):
    if x is None or y is None:
        return _nan(x, y, w)
    r = _q(x, y)
    return r if r == r else _nan(x, y, w)


def _v(x):
    """A part as a double for a test: NA as NaN."""
    return math.nan if x is None else x


def _isnan(x):
    return x is None or x != x


def _unit(x):
    """C's copysign(isinf(x) ? 1 : 0, x): an infinite part as a signed 1, any other as a signed 0."""
    x = _v(x)
    return math.copysign(1.0 if math.isinf(x) else 0.0, x)


def _zero_nan(x):
    """Annex G's copysign(0, x) for a NaN part (NA as +0), else x."""
    return math.copysign(0.0, _v(x)) if _isnan(x) else x


def _cmul(a, b, c, d, matrix=False):
    """(a+bi)(c+di) as C's Annex G multiplication: the plain products, then, where both parts are NaN, the infinite
    operands recovered from them (Inf * (NA+1i) is NaN+Infi)."""
    # (the operand order of each step, fitted to R 4.5.3's NA and NaN parts; outer() differs from scalar *)
    ac, bd, ad, bc = _m(a, c, not matrix), _m(b, d, not matrix), _m(a, d, 0), _m(b, c, 1)
    x, y = _s(ac, bd), _a(ad, bc, not matrix)
    if _isnan(x) and _isnan(y):
        inf = lambda p: p is not None and math.isinf(p)
        again = False
        if inf(a) or inf(b):
            a, b, c, d = _unit(a), _unit(b), _zero_nan(c), _zero_nan(d)
            again = True
        if inf(c) or inf(d):
            c, d, a, b = _unit(c), _unit(d), _zero_nan(a), _zero_nan(b)
            again = True
        if not again and any(inf(p) for p in (ac, bd, ad, bc)):
            a, b, c, d = [_zero_nan(p) for p in (a, b, c, d)]
            again = True
        if again:
            x, y = math.inf * (a * c - b * d), math.inf * (a * d + b * c)
    return x, y


def _cdiv(a, b, c, d):
    """(a+bi)/(c+di) as R divides: Smith's method by the larger part of the divisor, with Baudin and Smith's
    form where the ratio underflows (a subnormal or zero ratio), the divisor halved near the top of the doubles,
    and C's Annex G recovery where both parts are NaN (1i / -0 is NaN-Infi, (2^1023+2^1023i) / itself is 1+0i)."""
    a0, b0, c0, d0 = a, b, c, d
    if max(abs(_v(c)), abs(_v(d))) >= _HALF_MAX:
        a, b, c, d = _m(a, 0.5), _m(b, 0.5), _m(c, 0.5), _m(d, 0.5)
    # (each step's operand order, the w of _nan, fitted to R 4.5.3's NA and NaN parts branch by branch; the
    # branch by |c| < |d|, so a NaN part takes c's)
    if not abs(_v(c)) < abs(_v(d)):
        r = _d(d, c, 1)
        den = _a(c, _m(d, r, 1), 1)
        if abs(_v(r)) >= _DBL_MIN:
            x, y = _d(_a(a, _m(b, r, 1), 1), den, 1), _d(_s(b, _m(a, r, 1), 0), den, 1)
        else:
            x, y = _d(_a(a, _m(d, _d(b, c, 0), 1), 1), den, 0), _d(_s(b, _m(d, _d(a, c, 0), 1), 0), den, 0)
    else:
        r = _d(c, d, 1)
        den = _a(_m(c, r, 1), d, 1)
        if abs(_v(r)) >= _DBL_MIN:
            x, y = _d(_a(_m(a, r, 1), b, 0), den, 1), _d(_s(_m(b, r, 1), a, 0), den, 1)
        else:
            x, y = _d(_a(_m(c, _d(a, d, 1), 1), b, 0), den, 1), _d(_s(_m(c, _d(b, d, 1), 1), a, 0), den, 1)
    if _isnan(x) and _isnan(y):
        a, b, c, d = a0, b0, c0, d0
        fin = lambda p: p is not None and math.isfinite(p)
        inf = lambda p: p is not None and math.isinf(p)
        if c == 0 and d == 0 and not (_isnan(a) and _isnan(b)):
            x, y = _m(math.copysign(math.inf, c), a, 1), _m(math.copysign(math.inf, c), b, 1)
        elif (inf(a) or inf(b)) and fin(c) and fin(d):
            a, b = _unit(a), _unit(b)
            x, y = math.inf * (a * c + b * d), math.inf * (b * c - a * d)
        elif (inf(c) or inf(d)) and fin(a) and fin(b):
            c, d = _unit(c), _unit(d)
            x, y = 0.0 * (a * c + b * d), 0.0 * (b * c - a * d)
    sub = lambda p: p is not None and p != 0 and abs(p) < _DBL_MIN
    if any(sub(p) for p in (a0, b0, c0, d0)) and any(_isnan(p) or abs(p) < _DBL_MIN for p in (x, y)):
        # (a subnormal part, and a quotient part that underflows to subnormal or 0, or is NaN: R rounds these in a
        # way the fit doesn't reach yet; its other quotients of subnormal parts agree but for the last digits)
        raise NotSupported("complex division with a subnormal part")
    return x, y


_DBL_MIN = 2.2250738585072014e-308
_HALF_MAX = 8.988465674311579e+307  # (the largest double / 2)


def _cpow(a, b, c, d):
    """(a+bi)^(c+di) as R raises it: to the power 0, 1 even for NA; 0 to a power with an imaginary part NaN+NaNi,
    to an NA or NaN power that part and 0, else 0 or Inf+0i; a whole real power up to 65536 by repeated
    multiplication (a negative one its reciprocal); otherwise C's cpow, exp((c+di) log(a+bi)) with C's complex log
    and exp, an NA part read as NaN (Inf^1i is NaN+NaNi)."""
    if c == 0 and d == 0:
        return 1.0, 0.0
    if a == 0 and b == 0:
        if d != 0:
            return math.nan, math.nan
        if _isnan(c):
            return c, 0.0  # (0^NA is NA+0i, 0^NaN NaN+0i)
        return (0.0, 0.0) if c > 0 else (math.inf, 0.0)
    if d == 0 and c is not None and math.isfinite(c) and c == int(c) and abs(c) <= 65536:
        # (z^1 is z itself, its -0 and NA parts untouched; a higher power multiplies from 1 by the squares, so
        # (-1+0i)^2 is 1+0i and (2+0i)^1024 Inf+NaNi)
        k = int(abs(c))
        if k == 1:
            z = (a, b)
        else:
            z, px, py = (1.0, 0.0), a, b
            while k:
                if k & 1:
                    z = _cmul(z[0], z[1], px, py)
                k >>= 1
                if k:
                    px, py = _cmul(px, py, px, py)
        return _cdiv(1.0, 0.0, z[0], z[1]) if c < 0 else z
    # (C's cpow on a part that is NA reads it as NaN: (NA+Infi)^(1+NaNi) is Inf+NaNi)
    a, b, c, d = _v(a), _v(b), _v(c), _v(d)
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
                    data.append(cplx_parts(z)[1 if imag else 0])
            elif imag:
                data = [0.0] * len(v.data)
            else:
                data = [None if e is None else (1.0 if e else 0.0) if v.type == "logical" else float(e)
                        for e in v.data]
            return RVector("double", data, dict(v.attrs) if v.attrs else None)
    return f


def _csqrt(x, y):
    """C's complex square root as R 4.5.3 gives it (2006 values agreed to the last bit): on the imaginary axis both
    parts are sqrt(|y| / 2), else Python's cmath.sqrt, which follows C's Annex G at the infinities and NaNs."""
    if x == 0 and y == y and not math.isinf(y):
        # (|y| / 2 taken at 2^108 times its size, where halving is exact even for a subnormal y, and the root brought
        # back by 2^54, exactly: the same bits as sqrt(|y| / 2) wherever that is exact, R 4.5.3's sqrt(5e-324i) is
        # 1.571728e-162+1.571728e-162i, not 0)
        r = math.ldexp(math.sqrt(math.ldexp(abs(y), 108) / 2), -54)
        return r, math.copysign(r, y)
    z = cmath.sqrt(complex(x, y))
    return z.real, z.imag


_UNARY = {"sqrt": _csqrt, "exp": _cexp}


def unary(name, sess, call, x):
    """sqrt(x) or exp(x) of a complex vector: NA for an element with a missing part; a NaN part from parts that
    weren't NaN warns 'NaNs produced in function "exp"' in the call (R 4.5.3: exp(complex(real = 1, imaginary =
    Inf))).  The attributes are kept."""
    f = _UNARY[name]
    with mem.reserve(len(x.data), "complex"):
        out, nan = [], False
        for z in x.data:
            a, b = cplx_parts(z)
            if a is None or b is None:
                out.append(None)
                continue
            r, i = f(a, b)
            if (r != r or i != i) and a == a and b == b:
                nan = True
            out.append(complex(r, i))
        if nan:
            sess.warn('NaNs produced in function "%s"' % name, call)
        return RVector("complex", out, dict(x.attrs) if x.attrs else None)


def _number(v, call, name):
    """Mod's, Arg's or Conj's argument, checked: R's error for a string or list, a refusal for a classed value."""
    if not isinstance(v, RVector) or v.type == "character":
        raise RError("non-numeric argument to function", call)
    if v.attrs and "class" in v.attrs:
        raise NotSupported("%s() of a classed value" % name)
    return v


def _doubles(v):
    return [None if e is None else (1.0 if e else 0.0) if v.type == "logical" else float(e) for e in v.data]


def _mod_arg(name):
    """Mod() and Arg(): doubles with the argument's attributes; of a number, its absolute value, or 0 for one that
    is >= 0 (-0 too) and pi for a negative one (R 4.5.3)."""
    def f(sess, call, args):
        v = _number(args[0][1], call, name)
        # (a number's values are first copied as doubles, _doubles: held with the result)
        copy = [] if v.type in ("complex", "double") else [(len(v.data), "double")]
        with mem.reserve(len(v.data), "double", *copy):
            if v.type == "complex":
                data = []
                for z in v.data:
                    a, b = cplx_parts(z)
                    data.append(None if a is None or b is None else
                                math.hypot(a, b) if name == "Mod" else math.atan2(b, a))
            elif name == "Mod":
                data = [None if e is None else abs(e) for e in _doubles(v)]
            else:
                data = [e if e is None or e != e else (0.0 if e >= 0 else math.pi) for e in _doubles(v)]
            return RVector("double", data, dict(v.attrs) if v.attrs else None)
    return f


def conj(sess, call, args):
    """Conj(): a complex vector's conjugates; a number's values as doubles (R 4.5.3: Conj(-2L) is double)."""
    v = _number(args[0][1], call, "Conj")
    attrs = dict(v.attrs) if v.attrs else None
    if v.type != "complex":
        with mem.reserve(len(v.data), "double"):
            return RVector("double", _doubles(v), attrs)
    with mem.reserve(len(v.data), "complex"):
        out = []
        for z in v.data:
            a, b = cplx_parts(z)
            out.append(cplx_of(a, None if b is None else -b))
        return RVector("complex", out, attrs)


# the builtins base.py registers, by R name (each reached through base._lazy at its first call)
ENTRIES = {"Re": _part(False), "Im": _part(True), "Mod": _mod_arg("Mod"), "Arg": _mod_arg("Arg"), "Conj": conj}
