"""Complex arithmetic (design/rill.md §4), loaded by base.arith at the first complex operand: multiplication, division
and power, each step from the publication its comment names (rill-tests/arith/test_4.R and test_9.R), and Re() and Im();
and (plan80 family 2, rill-tests/math/test_7.R) Mod, Arg and Conj, and sqrt and exp of a complex vector.

Each operation works on the parts as doubles, a missing part (R's NA) as None.  Where a step's result is NaN or NA,
it is the first such operand's, sign included, as R's arithmetic gives on x86-64 (_nan): that is decided here, not
left to the runtime's floating point, whose NaN payloads aren't kept in every state.  * is C's complex
multiplication in its Annex G form; / is Smith's method as Baudin and Smith print it, and Annex G's recovery of
infinities; ^ is a whole power by repeated multiplication, else C's cpow, exp(w log z), with C's complex log and exp.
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
    """What a step on x and y gives where it gives NaN: of an NA (None) or NaN operand, x's, or y's first when w,
    sign included (C's copysign reads it); else a new NaN, which x86-64 makes negative.  (An x86-64 instruction
    keeps the first of two NaN operands: Intel 64 and IA-32 Architectures Software Developer's Manual, volume 1,
    "Rules for handling NaNs".  Which operand comes first shows in R's results: the w's are those that give the 625
    products and 625 quotients of parts 1, NA, NaN, Inf and 0, and 96 quotients of parts far apart, of
    rill-tests/arith/test_9.R, cx-grid-*.  Where no result there tells the two orders apart, either would do.)"""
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
    # (each step's operand order: _nan; outer()'s differs from scalar *'s: cx-grid-times, cx-grid-outer)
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
    """(a+bi)/(c+di).  Finite parts: _divide.  With an infinite, NaN or missing part, the steps of the same method and,
    where both parts come out NaN, C's recovery of infinities (C11, G.5.1): which NaN or infinity is left is in
    rill-tests/arith/test_9.R, cx-grid-divide and cx-grid-divide-far-apart."""
    if None not in (a, b, c, d) and all(map(math.isfinite, (a, b, c, d))):
        return _divide(a, b, c, d)
    num, den = ([abs(p) for p in z if p is not None and p != 0 and math.isfinite(p)] for z in ((a, b), (c, d)))
    if (any(p > 2.0 ** 1000 or p < _DBL_MIN for p in num + den) or num and den and max(num) / 2.0 ** 1000 > max(den)) \
            and not _steps_hold(a, b, c, d):
        # (a sum or a quotient of the finite parts can leave the range of doubles)
        raise NotSupported("complex division with a step outside the range of doubles")
    return _steps(a, b, c, d)


def _steps_hold(a, b, c, d):
    """Whether R 4.5.3's quotient is _steps' even where a step leaves the range of doubles: no part missing, NaN or
    subnormal, and a divisor whose larger part is at least 1 and whose ratio is a normal double, 0 or infinite
    (rill-tests/arith/test_9.R, cx-divide-overflowing-steps; 1 has no meaning of its own: below it R 4.5.3 has other
    quotients in places, which are refused)."""
    if any(_isnan(p) or 0 < abs(p) < _DBL_MIN for p in (a, b, c, d)):
        return False
    small, large = sorted((abs(c), abs(d)))
    return math.isinf(large) and math.isfinite(a) and math.isfinite(b) or \
        1 <= large < math.inf and (small == 0 or small / large >= _DBL_MIN)


def _steps(a, b, c, d):
    """The steps of Smith's method (_divide) in doubles, and C's recovery of infinities."""
    # (each step's operand order: _nan.  The branch by |c| < |d|, so a NaN part takes c's)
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
        fin = lambda p: p is not None and math.isfinite(p)
        inf = lambda p: p is not None and math.isinf(p)
        if c == 0 and d == 0 and not (_isnan(a) and _isnan(b)):
            x, y = _m(math.copysign(math.inf, c), a, 1), _m(math.copysign(math.inf, c), b, 1)
        elif (inf(a) or inf(b)) and fin(c) and fin(d):
            a, b = _unit(a), _unit(b)
            x, y = math.inf * (a * c + b * d), math.inf * (b * c - a * d)
        elif (inf(c) or inf(d)) and fin(a) and fin(b):
            c, d = _unit(c), _unit(d)
            # (only the sums' signs count: halved, two large parts don't overflow, and the quotient is 0)
            if max(abs(a), abs(b)) > 1:
                a, b = a / 2, b / 2
            x, y = 0.0 * (a * c + b * d), 0.0 * (b * c - a * d)
    return x, y


_DBL_MIN = 2.2250738585072014e-308
_HALF_MAX = 2.0 ** 1023 * (1 - 2.0 ** -53)


def _divide(a, b, c, d):
    """(a+bi)/(c+di) for finite parts, by Smith's method as printed in M. Baudin and R. L. Smith, "A robust complex
    division in Scilab", arXiv:1210.4539v2, figure 3 (p. 6).  A power of two common to all four parts changes neither
    the quotient (their section 3.5) nor a digit of any step while nothing over- or underflows, so the steps are those
    without limits on the exponent (_unlimited).  Where a step in doubles would leave their range and it shows, R's own
    scaling shows too, and the division is refused; so is a zero part from a subnormal one, whose sign shows it."""
    if c == 0 and d == 0:
        # (C11, G.5.1: (x+iy)/u is x/u + i (y/u), here with u = c: rill-tests/arith/test_4.R, cx-div-zero-sign)
        return tuple(_nan(p, p, 0) if p == 0 else math.copysign(math.inf, p) * math.copysign(1.0, c) for p in (a, b))
    plain = _smith(a, b, c, d)
    if all(p == 0 or _LOW < abs(p) < _HIGH for p in (a, b, c, d)):
        return plain
    x, y, lost, exact = _unlimited(a, b, c, d)
    out = [x, y]
    if (not all(map(math.isfinite, plain)) or max(abs(c), abs(d)) >= _HALF_MAX) and _steps_hold(a, b, c, d):
        # (a divisor with a part of half the largest double or more: the steps on all four parts halved.  The double
        # just below takes them as they are, and overflows: rill-tests/arith/test_9.R, cx-divide-overflowing-steps)
        return _steps(*(p / 2 for p in (a, b, c, d))) if max(abs(c), abs(d)) >= _HALF_MAX else _steps(a, b, c, d)
    if (a, b) == (1, 0) and all(map(math.isinf, out)) and min(abs(c), abs(d)) / max(abs(c), abs(d)) >= _DBL_MIN:
        # (1 / z, a negative power's last step, past the doubles in both parts: cx-negative-power-overflows)
        return tuple(out)
    near = lambda v, w: abs(w - v) <= abs(w) * 2.0 ** -51
    small, large = min(abs(c), abs(d)), max(abs(c), abs(d))
    if any(math.isinf(w) for w in out) and large < 1 or \
            not all(map(math.isfinite, plain)) and list(plain) != out or \
            any(l and not near(p, w) for l, p, w in zip(lost, plain, out)) or \
            any(w == 0 for w in out) and any(p != 0 and abs(p) < _DBL_MIN for p in (a, b, c, d)) or \
            any(w == 0 == p and not z and math.copysign(1, w) != math.copysign(1, p)
                for w, p, z in zip(out, plain, exact)):
        raise NotSupported("complex division with a step outside the range of doubles")
    if 0 < small and small / large < _DBL_MIN:
        # (figure 5's form is for a ratio of 0; a subnormal ratio has lost digits too: only where both agree, and for a
        # ratio of 0 other is the same)
        other = _unlimited(a, b, c, d, True)[:2]
        if any(w != o and not near(o, w) or w == 0 == o and math.copysign(1, w) != math.copysign(1, o)
               for w, o in zip(out, other)):
            raise NotSupported("complex division with a step outside the range of doubles")
    return tuple(out)


# (parts between these: a product of three of them, or a ratio times one, is far inside the range of doubles)
_LOW, _HIGH = 2.0 ** -300, 2.0 ** 300


def _smith(a, b, c, d):
    if abs(d) <= abs(c):
        r = d / c
        den = c + d * r
        return _q(a + b * r, den), _q(b - a * r, den)
    r = c / d
    den = c * r + d
    return _q(a * r + b, den), _q(b * r - a, den)


def _round53(q):
    """A fraction rounded to 53 bits, half to even, with no limit on the exponent."""
    if q == 0:
        return q
    import fractions
    n, d = abs(q.numerator), q.denominator
    e = n.bit_length() - d.bit_length() - 53
    while True:
        num, den = (n, d << e) if e >= 0 else (n << -e, d)
        k, rem = divmod(num, den)
        bits = k.bit_length()
        if bits == 53:
            break
        e += 1 if bits > 53 else -1
    if 2 * rem > den or 2 * rem == den and k & 1:
        k += 1
    v = fractions.Fraction(k << e) if e >= 0 else fractions.Fraction(k, 1 << -e)
    return v if q > 0 else -v


def _unlimited(a, b, c, d, regroup=None):
    """_smith's operations in the same order, each rounded to 53 bits without limits on the exponent, then the two
    divisions rounded to doubles; for each part whether its product was below every double, and whether it is exactly
    0.  The sum of two numbers that cancel is +0, that of two zeros -0 only when both are, as doubles add."""
    import fractions

    neg = lambda v: math.copysign(1.0, v) < 0

    def double(q, both):
        if q == 0:
            return -0.0 if both != neg(large) else 0.0
        try:
            return float(q)
        except OverflowError:
            return math.inf if q > 0 else -math.inf

    swap = abs(d) > abs(c)
    small, large = (c, d) if swap else (d, c)
    if regroup is None:
        # (figure 5, p. 11: where the ratio is 0 in doubles, small * (b / large) for b * (small / large))
        regroup = small != 0 and small / large == 0
    ratio, a0, b0 = neg(small) != neg(large), a, b
    a, b, s, l = map(fractions.Fraction, (a, b, small, large))
    r = _round53(s / l)
    den = _round53(l + _round53(s * r))
    if regroup:
        ar, br = _round53(s * _round53(a / l)), _round53(s * _round53(b / l))
    else:
        ar, br = _round53(a * r), _round53(b * r)
    # (both: whether both numbers of a sum are -0)
    if swap:
        x, y, u, v = _round53(ar + b), _round53(br - a), ar, br
        both = (neg(a0) != ratio and neg(b0), neg(b0) != ratio and not neg(a0))
    else:
        x, y, u, v = _round53(a + br), _round53(b - ar), br, ar
        both = (neg(a0) and neg(b0) != ratio, neg(b0) and neg(a0) == ratio)
    both = (x == 0 and u == 0 and both[0], y == 0 and v == 0 and both[1])
    lost = [0 < abs(t) < fractions.Fraction(1, 1 << 1074) for t in (u, v)]
    return double(x / den, both[0]), double(y / den, both[1]), lost, (x == 0, y == 0)


def _cpow(a, b, c, d):
    """(a+bi)^(c+di).  To the power 0, 1 (?Arithmetic: y^0 is 1), even for NA; 0 to a power with an imaginary part
    NaN+NaNi (?complex: 0^1i is a complex NaN), to an NA or NaN power that part and 0, else 0 or Inf+0i.  "z^n for
    integer n and complex z is more accurate now if |n| <= 65536" (R's NEWS, 2.10.0): there by multiplication, right to left
    (Menezes, van Oorschot and Vanstone, Handbook of Applied Cryptography, 1996, algorithm 14.76), a negative power
    1 / z^|n|, which is what it means (rill-tests/arith/test_9.R, cx-whole-power-digits; past it other digits:
    cx-whole-power-past-65536).  Otherwise cexp((c+di) clog(a+bi)) (C11, G.6.4.1), an NA part read as NaN (Inf^1i is
    NaN+NaNi)."""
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
    if not ((a == 0 or b == 0) and not 0.5 <= abs(a + b) < 2) and all(map(math.isfinite, (c, d, lx, ly))):
        # (the power is e^x (cos y + i sin y), x = c lx - d ly, y = c ly + d lx.  A product's relative error is that of its
        # logarithm or angle, up to 2 * 2^-52, and R's last digits differ there: from a product of 2^25 on they show in
        # the first seven digits, 2^25 * 2 * 2^-52 being 1.5e-8, also where the two products of x nearly cancel.  But e^x
        # is 0 below -745.2 and infinite above 709.8 whatever they are.  Of a number with one part 0 the logarithm is a
        # real number's and the angle a multiple of pi/2, the same digits as R's (68,000 numbers below 1/2 or from 2 on, beside R 4.5.3):
        # rill-tests/arith/test_9.R, cx-power-*)
        size, x = max(abs(c * lx), abs(d * ly)), c * lx - d * ly
        sure = 750 + size * 2.0 ** -50
        if not x < -sure and (max(abs(c * ly), abs(d * lx)) > 2.0 ** 25 or size > 2.0 ** 25 and not x > sure):
            raise NotSupported("a complex power with parts this large")
    return _cexp(*_cmul(c, d, lx, ly))


def _clog(x, y):
    """C's complex log, log|z| + i arg(z), with C's values at the infinities and NaNs (C11, G.6 and G.6.3.2).  log|z|
    is log(hypot(x, y)), but
    - from a larger part of 2^1023 on hypot could overflow: log|z/2| + log 2;
    - with a larger part below 2^-1022, |z| would be subnormal, with fewer digits: log|2^52 z| - 52 log 2, 2^52 being
      the least factor that makes 2^-1074 normal;
    - for |z|^2 between 1/2 and 4, log1p(|z|^2 - 1) / 2, its argument exact and then rounded once.  A relative error u
      in |z| becomes u / |log|z|| in the logarithm, without bound towards 1; log1p(t) multiplies its argument's by
      t / ((1 + t) log(1 + t)), at most 1 / log 2 for t > -1/2, which log(hypot) reaches from |z| = 2 on.
    The last digit differs from R's in places (design/rill.md)."""
    if math.isinf(x) or math.isinf(y):
        return math.inf, (math.nan if x != x or y != y else math.atan2(y, x))
    if x != x or y != y:
        return math.nan, math.nan
    big, im = max(abs(x), abs(y)), math.atan2(y, x)
    if big == 0:
        return -math.inf, im
    if big >= 2.0 ** 1023:
        return math.log(math.hypot(x / 2, y / 2)) + math.log(2), im
    if big < 2.0 ** -1022:
        return math.log(math.hypot(x * 2.0 ** 52, y * 2.0 ** 52)) - 52 * math.log(2), im
    if 0.5 < big < 2:
        (p, q), (r, s) = x.as_integer_ratio(), y.as_integer_ratio()
        num, one = (p * s) ** 2 + (r * q) ** 2, (q * s) ** 2
        if one < 2 * num < 8 * one:
            return 0.5 * math.log1p((num - one) / one), im
    return math.log(math.hypot(x, y)), im


def _cexp(x, y):
    """C's complex exp: e^x cos y + i e^x sin y (C11, G.6), with C's values at the
    infinities and NaNs (C11, G.6.3.1)."""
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
        return _past(x, math.cos(y)), _past(x, math.sin(y))
    return m * math.cos(y), m * math.sin(y)


def _past(x, f):
    """e^x f where e^x alone overflows, a product that can still be a double: by e^(x/4), x/4 being exact, four times
    (|f| is at least 2^-1074, or 0, so past x = 1455 the product overflows).  R 4.5.3's last digits can differ
    (design/rill.md), and so whether a product next to the largest double overflows: refused there."""
    if f == 0:
        return f
    if x > 1456:
        return math.copysign(math.inf, f)
    h = math.exp(x / 4)
    # (the size of e^x f / 2^1024, by factors that neither overflow nor lose digits)
    if abs((abs(f) * h * h) * 2.0 ** -500 * h * h * 2.0 ** -524 - 1) < 2.0 ** -40:
        raise NotSupported("exp() of a complex number whose value is next to the largest double")
    return f * h * h * h * h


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
    is >= 0 (-0 too) and pi for a negative one (R 4.5.3).  ?complex gives them as the modulus and the argument of the
    number's polar form: C's hypot, which neither overflows nor loses digits as sqrt(x^2 + y^2) does, and atan2
    (rill-tests/arith/test_9.R, cx-mod-arg-digits)."""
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
