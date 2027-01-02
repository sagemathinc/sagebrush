"""The field of algebraic numbers QQbar and the real algebraic numbers AA, as
in Sage: exact elements (a polynomial with rational coefficients in a chosen
root of an irreducible integer polynomial), printed as Sage prints them, with
an interval and a question mark: 1.414213562373095?, -1.732050807568878?*I.

Each element carries, besides its exact value, the 64-bit interval Sage would
display, computed the way Sage computes it (interval arithmetic at 64 bits
on the intervals of the operands, rounded outward to 53 bits for printing),
so that printed digits agree with Sage.  Arithmetic between elements of the
same field is polynomial arithmetic modulo the defining polynomial; between
different fields the minimal polynomial of the result is a factor of the
characteristic polynomial of a Kronecker product of companion matrices,
identified by intersecting certified disks at increasing precision."""

import cmath
import math
import operator
import sys as _sys
from fractions import Fraction as _F


def _sa():
    import sage_all
    return sage_all


PREC = 64  # bits of Sage's default QQbar intervals


# ------------------------------------------------------------------ intervals

def _rnd(q, up, bits=PREC):
    """q rounded to a binary number with `bits` significant bits, toward
    +infinity (up) or -infinity."""
    if q == 0:
        return _F(0)
    q = _F(q)
    n, d = abs(q.numerator), q.denominator
    e = n.bit_length() - d.bit_length()
    if (n << max(0, -e)) < (d << max(0, e)):
        e -= 1
    s = bits - 1 - e
    num, den = (n << s, d) if s >= 0 else (n, d << -s)
    m, r = divmod(num, den)
    if r and (up == (q > 0)):
        m += 1
    v = _F(m, 1 << s) if s >= 0 else _F(m << -s)
    return v if q > 0 else -v


def _sa_RDF():
    import sage_all
    return sage_all.RDF


def _sa_mod():
    import sage_all
    return sage_all


def _double(q):
    """The double nearest the rational q; past the largest one, an infinity (IEEE's rounding to nearest)."""
    try:
        return float(q)
    except OverflowError:
        return math.inf if q > 0 else -math.inf


class _Iv:
    """A real interval [lo, hi] with endpoints of PREC bits."""
    __slots__ = ("lo", "hi")

    def __init__(self, lo, hi):
        self.lo, self.hi = lo, hi

    @staticmethod
    def _of(q):
        """The tightest interval around the rational q."""
        q = _F(q)
        lo, hi = _rnd(q, False), _rnd(q, True)
        return _Iv(lo, hi)

    @staticmethod
    def _around(v, err):
        """The interval around an approximation v with error at most err."""
        return _Iv(_rnd(v - err, False), _rnd(v + err, True))

    def _is_point(self):
        return self.lo == self.hi

    def _is_zero(self):
        return self.lo == 0 and self.hi == 0

    def __add__(self, o):
        return _Iv(_rnd(self.lo + o.lo, False), _rnd(self.hi + o.hi, True))

    def __neg__(self):
        return _Iv(-self.hi, -self.lo)

    def __sub__(self, o):
        return self + (-o)

    def __mul__(self, o):
        if self._is_zero() or o._is_zero():
            return _Iv(_F(0), _F(0))
        p = [self.lo * o.lo, self.lo * o.hi, self.hi * o.lo, self.hi * o.hi]
        return _Iv(_rnd(min(p), False), _rnd(max(p), True))

    def _sq(self):
        """The interval of x^2 for x in self: from 0 when self contains 0
        (the product self * self had a negative lower bound, so the norm
        re^2 + im^2 of a complex interval could contain 0 when its real
        part excluded it: astra's CORR-F30-1)."""
        if self.lo <= 0 <= self.hi:
            m = max(-self.lo, self.hi)
            return _Iv(_F(0), _rnd(m * m, True))
        return self * self

    def _inv(self):
        if self.lo <= 0 <= self.hi:
            raise ZeroDivisionError("interval contains 0")
        return _Iv(_rnd(1 / self.hi, False), _rnd(1 / self.lo, True))


_ZERO = _Iv(_F(0), _F(0))


class _CIv:
    """A complex interval re + im*I."""
    __slots__ = ("re", "im")

    def __init__(self, re, im=_ZERO):
        self.re, self.im = re, im

    def __add__(self, o):
        return _CIv(self.re + o.re, self.im + o.im)

    def __sub__(self, o):
        return _CIv(self.re - o.re, self.im - o.im)

    def __neg__(self):
        return _CIv(-self.re, -self.im)

    def __mul__(self, o):
        if self.im._is_zero() and o.im._is_zero():
            return _CIv(self.re * o.re)
        return _CIv(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)

    def _inv(self):
        if self.im._is_zero():
            return _CIv(self.re._inv())
        n = self.re._sq() + self.im._sq()
        ni = n._inv()
        return _CIv(self.re * ni, -(self.im * ni))


def _civ_has0(c):
    """Whether the complex interval c may contain 0 (the inverse of an
    interval that does is not bounded)."""
    def has0(iv):
        return iv.lo <= 0 <= iv.hi
    return has0(c.re) and (c.im._is_zero() or has0(c.im))


def _civ_narrow(c):
    """Whether the complex interval c shows about 14 significant digits in
    each part (an interval widened by long interval arithmetic printed as
    0.?e32 for an entry equal to 1)."""
    def narrow(iv):
        w = iv.hi - iv.lo
        return w == 0 or w * 2 ** 48 <= max(abs(iv.lo), abs(iv.hi))
    return narrow(c.re) and narrow(c.im)


def _civ_rational(q):
    return _CIv(_Iv._of(q))


# ------------------------------------------------------------------ printing

def _floor_log10(q):
    """floor(log10 q) for a positive rational, exactly (a float logarithm
    fails at 10^-400 and overflows at 10^400: the systematic review's ROOT-F4)."""
    q = _F(q)
    e = len(str(q.numerator)) - len(str(q.denominator))
    while _F(10) ** e > q:
        e -= 1
    while _F(10) ** (e + 1) <= q:
        e += 1
    return e


def _str_interval(lo, hi, bits=53):
    """An interval printed as Sage's RealIntervalField(bits) prints it: the
    most digits (at most ceil(bits log10 2) + 1, 17 for 53 bits) such that,
    in units of the last digit, the interval lies within the printed value
    plus or minus 1."""
    lo, hi = _rnd(lo, False, bits), _rnd(hi, True, bits)
    cap = int(math.ceil(bits * 0.30102999566398119521 - 1e-12)) + 1
    if lo == hi:
        if lo.denominator == 1 and abs(lo) < 2 ** bits:
            return str(lo.numerator)
    if lo < 0 < hi:
        # straddles 0: 0 plus or minus one unit of the least scale 10^k that
        # covers both ends (0.? or 0.?e<k>)
        k = _floor_log10(max(-lo, hi))
        while math.floor(lo / _F(10) ** k) < -1 or math.ceil(hi / _F(10) ** k) > 1:
            k += 1
        while math.floor(lo / _F(10) ** (k - 1)) >= -1 and math.ceil(hi / _F(10) ** (k - 1)) <= 1:
            k -= 1
        return _zero_q(k)
    # one sign (an end may be 0): the most digits m at a scale 10^k with the
    # interval within (m - 1, m + 1) 10^k, m rounded away from 0 when two fit
    # ([0, 1] is 1.?, [0, 4] is 1.?e1, as Sage prints them)
    neg = hi <= 0
    a1, a2 = (-hi, -lo) if neg else (lo, hi)
    E = _floor_log10(a2)
    best = None
    for d in range(1, cap + 1):
        k = E - d + 1
        u = _F(10) ** k
        L, H = math.floor(a1 / u), math.ceil(a2 / u)
        if H - L > 2:
            break
        best = (-((-(L + H)) // 2), k)
    if best is None:
        # wider than its magnitude: one digit at a coarser scale
        k = E + 1
        while True:
            u = _F(10) ** k
            L, H = math.floor(a1 / u), math.ceil(a2 / u)
            if H - L <= 2:
                best = (-((-(L + H)) // 2), k)
                break
            k += 1
    m, k = best
    ds = str(m)
    e10 = len(ds) - 1 + k
    sign = "-" if neg else ""
    if m == 0:
        return _zero_q(k)
    if k > 0 or e10 >= 6 or e10 <= -6:
        # (the uncertain digit is left of the units: scientific, -1.?e1 for
        # [-8, -1], not -10.?, which would mean [-11, -9])
        return sign + ds[0] + "." + ds[1:] + "?e%d" % e10
    if k == 0:
        return sign + ds + ".?"
    if -k >= len(ds):
        return sign + "0." + "0" * (-k - len(ds)) + ds + "?"
    return sign + ds[:k] + "." + ds[k:] + "?"


def _zero_q(k):
    """0 plus or minus one unit of 10^k, as Sage prints it: 0.?, 0.000? down
    to 10^-5, else 0.?e<k>."""
    if k == 0:
        return "0.?"
    if -5 <= k < 0:
        return "0." + "0" * (-k) + "?"
    return "0.?e%d" % k


def _str_civ(c):
    re, im = c.re, c.im
    if im._is_zero():
        return _str_interval(re.lo, re.hi)
    neg = im.hi < 0
    si = _str_interval(-im.hi, -im.lo) if neg else _str_interval(im.lo, im.hi)
    if re._is_zero():
        return ("-" if neg else "") + si + "*I"
    return "%s %s %s*I" % (_str_interval(re.lo, re.hi), "-" if neg else "+", si)


def _str_rational(q):
    q = _F(q)
    return str(q.numerator) if q.denominator == 1 else "%d/%d" % (q.numerator, q.denominator)


# ------------------------------------------------------------------ polynomials over QQ (lists, constant first)

def _trim(a):
    a = list(a)
    while a and a[-1] == 0:
        a.pop()
    return a


def _pmul(a, b):
    if not a or not b:
        return []
    r = [_F(0)] * (len(a) + len(b) - 1)
    for i, x in enumerate(a):
        if x:
            for j, y in enumerate(b):
                r[i + j] += x * y
    return _trim(r)


def _pmod(a, g):
    a = [_F(x) for x in a]
    n = len(g) - 1
    lc = _F(g[-1])
    while len(a) > n:
        c = a[-1] / lc
        if c:
            off = len(a) - 1 - n
            for i in range(n + 1):
                a[off + i] -= c * g[i]
        a.pop()
        a = _trim(a)
        if not a:
            break
    return _trim(a)


def _pdivmod(a, b):
    a = [_F(x) for x in a]
    b = _trim(b)
    q = [_F(0)] * max(len(a) - len(b) + 1, 1)
    while len(a) >= len(b) and a:
        c = a[-1] / b[-1]
        off = len(a) - len(b)
        q[off] = c
        for i in range(len(b)):
            a[off + i] -= c * b[i]
        a.pop()
        a = _trim(a)
    return _trim(q), a


def _pinv(a, g):
    """a^-1 modulo g (g irreducible)."""
    r0, r1 = [_F(x) for x in g], _trim(a)
    s0, s1 = [], [_F(1)]
    while len(r1) > 1:
        q, r = _pdivmod(r0, r1)
        r0, r1 = r1, r
        s0, s1 = s1, _psub(s0, _pmul(q, s1))
    if not r1:
        raise ZeroDivisionError("division by zero in a number field")
    c = r1[0]
    return _pmod([x / c for x in s1], g)


def _psub(a, b):
    n = max(len(a), len(b))
    return _trim([(a[i] if i < len(a) else 0) - (b[i] if i < len(b) else 0) for i in range(n)])


def _padd(a, b):
    n = max(len(a), len(b))
    return _trim([(a[i] if i < len(a) else 0) + (b[i] if i < len(b) else 0) for i in range(n)])


def _primitive(f):
    """The primitive integer polynomial with positive leading coefficient
    proportional to f."""
    f = [_F(x) for x in _trim(f)]
    d = 1
    for x in f:
        d = d * x.denominator // math.gcd(d, x.denominator)
    c = [int(x * d) for x in f]
    g = 0
    for x in c:
        g = math.gcd(g, x)
    c = [x // g for x in c]
    if c[-1] < 0:
        c = [-x for x in c]
    return c


def _factor(f):
    """The irreducible factors of an integer polynomial (with exponents)."""
    from _sagebrush_lib import poly
    if len(f) == 2:
        return [(list(f), 1)]
    _, fs = poly.factor([int(x) for x in f])
    return [(_primitive(g), e) for g, e in fs]


# ------------------------------------------------------------------ numerics

def _cpow_eval(f, z, bits):
    """f(z) for f a list of rationals, z = (re, im) Fractions, truncated to
    `bits` bits after each step."""
    re, im = _F(0), _F(0)
    s = 1 << bits
    for c in reversed(f):
        re, im = re * z[0] - im * z[1] + c, re * z[1] + im * z[0]
        re = _F(round(re * s), s)
        im = _F(round(im * s), s)
    return re, im


def _surd_near(a, b, D, p):
    """A rational number that every rounding to p bits (to nearest, down, up or to zero) maps where it maps
    a + b sqrt(D), for rational a and b and an integer D > 0; a + b sqrt(D) itself where that is rational.

    With N the integer below 2^k (a + b sqrt(D)), of more than p + 1 bits, the irrational number lies strictly
    between N/2^k and (N + 1)/2^k.  No number of p bits and no middle of two of them lies there, so that any
    number between the two is rounded as it is: the one in the middle is taken.  The size of a difference is
    known from (a^2 - b^2 D)/(a - b sqrt(D)), so that k is right at once where the terms cancel.

    EXAMPLES::

        sage: from _sage_qqbar import _surd_near
        sage: [RealField(20, rnd=r)(_surd_near(QQ(0), QQ(-1), 2, 20)) for r in ('RNDN', 'RNDD', 'RNDU', 'RNDZ')]
        [-1.4142, -1.4143, -1.4142, -1.4142]
        sage: RR(_surd_near(QQ(99), QQ(-70), 2, 53)), RR(99 - 70*AA(2).sqrt()), _surd_near(QQ(1), QQ(1/2), 9, 53)
        (0.00505063388334907, 0.00505063388334907, 5/2)
    """
    r = math.isqrt(D)
    if not b or r * r == D:
        return a + b * r
    d = a.denominator * b.denominator
    m, n = a.numerator * b.denominator, b.numerator * a.denominator
    n, minus = n * n * D, n < 0
    # (a + b sqrt(D) = (m +- sqrt(n))/d)
    low = abs(m) + math.isqrt(n)
    if m and (m < 0) != minus:
        # (its size is |m^2 - n|/(|m| + sqrt(n)))
        k = (low + 1).bit_length() - abs(m * m - n).bit_length() + 1
    else:
        k = 1 - low.bit_length()
    # (2^-k <= |m +- sqrt(n)|)
    k = max(k + d.bit_length() + p + 2, 0)
    r = math.isqrt(n << 2 * k)
    return _F(2 * (((m << k) + (-r - 1 if minus else r)) // d) + 1, 2 << k)


class _Gen:
    """A root of g pinned by one of its disjoint certified disks z."""
    __slots__ = ("g", "z", "digits", "civ", "real", "_cache", "combined", "phase", "_place")

    def __init__(self, g, z, digits=40, phase=None):
        self.g = g
        # (made by _combine, for an operation on numbers of different
        # fields: these cost several times a root's memory, _heap_units)
        self.combined = False
        self.phase = phase  # (t for the root of unity e^(2 pi i t), before _display asks for more digits)
        self.z = z
        self.digits = digits
        self.real = z[1] == 0
        self._cache = {}
        self._place = 0
        self.civ = self._display()

    def _disk(self, digits):
        if digits <= self.digits:
            return self.z
        if digits not in self._cache and self.phase is not None and len(self.g) > 3:
            self._cache[digits] = _unity_disk(self.phase, digits)
        if digits not in self._cache:
            # The disk of this same root must meet its original disk.
            hits = [r for r in _roots(self.g, digits) if _meets(r, self.z)]
            if len(hits) != 1:
                raise ArithmeticError("could not refine the isolating disk")
            self._cache[digits] = hits[0]
        return self._cache[digits]

    def _approx(self, digits):
        return self._disk(digits)[:2]

    def _quadratic_place(self):
        """1 or -1: whether this root of the quadratic polynomial g is the larger (the upper) one of the two."""
        if not self._place:
            # (the roots are m - s and m + s for m = -g1/(2 g2), s or s/I positive.  The disk z holds this root and not
            # the other one: its middle is closer to this one, so it lies on this one's side of m, however small s is)
            re, im, _ = self.z
            self._place = 1 if (im or re + _F(self.g[1], 2 * self.g[2])) > 0 else -1
        return self._place

    def _display(self):
        g = self.g
        d = len(g) - 1
        if self.real:
            re, im = self._approx(60)
            return _CIv(_Iv._around(re, _F(1, 10 ** 55)))
        if d == 2:
            # r +- s I, r = -b/2a.  Sage's interval Newton step keeps the
            # real part the exact point r when f(m) is computed with an
            # exactly zero imaginary part at the midpoint m = r + s_f I
            # (s_f the double nearest s), i.e. when r s_f is a double
            c, b, a = g
            r = _F(-b, 2 * a)
            s2 = _F(4 * a * c - b * b, 4 * a * a)  # s^2, s = |imaginary part|
            sq = _rational_sqrt(s2)
            z = self._approx(60)
            exact_re = r == 0
            if not exact_re:
                try:
                    sf = _F(float(abs(z[1])))
                    exact_re = _F(float(r)) == r and _F(float(abs(r) * sf)) == abs(r) * sf
                except OverflowError:
                    pass  # the double display shortcut is optional
            ire = _Iv(r, r) if exact_re and _rnd(r, True) == r else _Iv._around(z[0], _F(1, 10 ** 55))
            if sq is not None:
                iim = _Iv._of(sq)
            else:
                iim = _Iv._around(abs(z[1]), _F(1, 10 ** 55))
            if z[1] < 0:
                iim = -iim
            return _CIv(ire, iim)
        z = self._approx(60)
        if _is_pure_imaginary(g, self):
            ire = _ZERO
        else:
            ire = _Iv._around(z[0], _F(1, 10 ** 55))
        return _CIv(ire, _Iv._around(z[1], _F(1, 10 ** 55)))


def _rational_sqrt(q):
    q = _F(q)
    if q < 0:
        return None
    a, b = math.isqrt(q.numerator), math.isqrt(q.denominator)
    if a * a == q.numerator and b * b == q.denominator:
        return _F(a, b)
    return None


def _is_pure_imaginary(g, gen):
    """Whether the root of the irreducible g that gen holds has real part
    exactly 0: then g(-x) = +-g(x), so -conj(z) is a root too, and it is the
    same root (identified exactly: a real part of 10^-41 is not 0, the
    systematic review's ROOT-F1)."""
    if gen.phase is not None:
        return gen.phase.denominator == 4
    if any(g[i] for i in range(len(g)) if (i % 2) != ((len(g) - 1) % 2)):
        return False

    def reflected(d):
        x, y, r = gen._disk(d)
        return -x, y, r
    return _same_root(g, gen._disk, reflected)


def _meets(a, b):
    """Intersection of closed disks, exactly (including tangency)."""
    return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 <= (a[2] + b[2]) ** 2


def _roots(g, digits):
    """One enclosing disk (re, im, radius) per root of the irreducible g."""
    if len(g) == 2:
        return [(_F(-g[0], g[1]), _F(0), _F(0))]
    from _sagebrush_lib import nf
    # complex_roots (classgroup/src/api.rs) isolates to radius < 2^-p
    # and shifts each coordinate by < 2^-p, p >= floor(3.33 D) + 40.
    # Rounding to D = digits + 5 significant digits costs at most
    # 10^(1-D) times each returned magnitude. Thus even the sum of
    # these errors is covered below. The rounded disks can overlap.
    out = []
    scale = _F(1, 10 ** digits)
    try:
        for re, im, _ in nf.complex_roots([int(x) for x in g], digits + 5):
            x, y = _F(re), _F(im)
            out.append((x, y, scale * max(1, abs(x) + abs(y))))
    except ValueError as exc:
        raise ArithmeticError("could not isolate the roots: %s" % exc) from exc
    if len(out) != len(g) - 1:
        raise ArithmeticError("incomplete set of root disks")
    return out


def _separated_roots(g, digits=40):
    """Disjoint disks, each real-centered or clear of the real axis.
    A real-centered disk contains its root's conjugate, hence a real root."""
    d = digits
    while d <= 6000:
        rs = _roots(g, d)
        if all((not r[1] or abs(r[1]) > r[2]) and
               not any(_meets(r, s) for s in rs[i + 1:]) for i, r in enumerate(rs)):
            return rs, d
        d *= 2
    raise ArithmeticError("could not separate the roots")


def _identify(f, *balls):
    """Identify known roots of f in the same set of isolating disks."""
    d = 40
    while d <= 6000:
        rs, d = _separated_roots(f, d)
        roots = []
        for ball in balls:
            a = ball(d)
            if a is None:
                break
            hits = [r for r in rs if _meets(a, r)]
            if len(hits) != 1:
                break
            roots.append(hits[0])
        else:
            return roots, d
        d *= 2
    raise ArithmeticError("could not identify the root")


def _sorted_roots(g, digits=40):
    """(roots, d): the roots of g as Sage orders them (the real roots
    increasing, then the others by real part, then imaginary part), to d
    digits, separated (_separated_roots).

    The two roots of a conjugate pair get the same real part and radius.
    The real parts of two pairs count as equal where their disks don't tell
    them apart: the engine gives a real part 0 as 0 or as 10^-70.

    EXAMPLES::

        sage: from _sage_qqbar import _sorted_roots
        sage: [r[1] > 0 for r in _sorted_roots([10^17 + 7, 0, 1])[0]]
        [False, True]
        sage: [round(float(r[1]), 3) for r in _sorted_roots([3, 0, 5, 0, 1])[0]]
        [-2.074, -0.835, 0.835, 2.074]
    """
    rs, d = _separated_roots(g, digits)
    real = sorted(r for r in rs if r[1] == 0)
    column, columns = [], []
    # (left to right; a column is the pairs with one real part, as far as their disks can tell)
    for x, y, r in sorted(r for r in rs if r[1] > 0):
        if column and x - r > max(a + e for a, _, e in column):
            columns.append(column)
            column = []
        column.append((x, y, r))
    columns.append(column)
    # (the disk of a root, mirrored in the real axis, is one of its conjugate)
    return real + [z for c in columns for z in sorted(((x, s * y, r) for x, y, r in c for s in (1, -1)), key=lambda z: z[1])], d


# ------------------------------------------------------------------ the fields

from _parents import ParentMethods as _ParentMethods, member as _member, _constant_float, _constant_number, _embedded, _is_a, _layer, _NUMBER_FIELD  # Sage's generic parent methods (defaults)
_DEFAULT_ZETA = object()


class _AlgebraicField(_ParentMethods):
    """QQbar, the field of algebraic numbers.

    EXAMPLES::

        sage: QQbar
        Algebraic Field
        sage: QQbar(2).sqrt(), QQbar(-3).sqrt()
        (1.414213562373095?, 1.732050807568878?*I)
        sage: sqrt(3) in QQbar
        True
    """

    _is_generic_field = True
    _use_generic_polynomials = True
    _real = False

    def __repr__(self):
        return "Algebraic Field"

    def _latex_(self):
        return r"\overline{\QQ}"

    def __getitem__(self, names):
        """The polynomial ring in the given variables over this field.

        EXAMPLES::

            sage: AA['s,t'].gens(), QQbar['u,v'].gens()
            ((s, t), (u, v))
            sage: AA[['y']]
            Power Series Ring in y over Algebraic Real Field
        """
        if isinstance(names, list):
            import _sage_series
            return _sage_series._series_ring_from_list(self, names)
        import _sage_poly
        return _sage_poly._bracket_ring(self, names)

    def __call__(self, x=0):
        """Convert a number or an exact symbolic expression.

        EXAMPLES::

            sage: QQbar(1/2), QQbar(I), QQbar(sqrt(2) + 1)
            (1/2, I, 2.414213562373095?)
        """
        if self._real and type(x) is AlgebraicReal:
            return x  # (an element of AA itself, not a copy, as QQbar's)
        if getattr(type(x), "__float__", None) is _constant_float:
            x = _constant_number(x)
        if type(x).__name__ in ("NumberFieldElement", "_RelativeElement", "_TowerElement") and x._is_rational():
            # (a rational element converts from any field; it coerces from one with an embedding)
            x = _F(x._rational_())
        if type(x).__name__ == "Expression" and x._s == "ce":
            raise ValueError("The exponential constant is transcendental.")
        a = _from_expr(x, real_radicals=True) if self._real and hasattr(x, "_s") else _convert(x)
        if self._real:
            if not a._is_real():
                raise ValueError("Cannot coerce algebraic number with non-zero imaginary part to algebraic real")
            # (a real number: (z + 1/z)/2 for a root of unity z has a tiny interval for its imaginary part)
            return AlgebraicReal(a._gen, a._c, a._civ if a._civ.im._is_zero() else _CIv((a._display_civ() or a._civ).re))
        if type(a) is AlgebraicReal:
            return AlgebraicNumber(a._gen, a._c, a._civ, a._gauss)
        return a

    def zeta(self, n=_DEFAULT_ZETA):
        """The principal primitive n-th root of unity (default I, or -1 in AA).

        EXAMPLES::

            sage: QQbar.zeta(7)^7 == 1
            True
        """
        if n is _DEFAULT_ZETA:
            n = 2 if self._real else 4
        if self._real:
            if n not in (1, 2):
                raise ValueError("no n-th root of unity in algebraic reals")
            return self(1 if n == 1 else -1)
        n = 0 if n is None else int(_sa().ZZ(n))
        if n < 0:
            raise ValueError("n (=%d) must be a positive integer" % n)
        if not n:
            raise AttributeError("'UniversalCyclotomicField_with_category' object has no attribute 'polynomial'")
        return self.gen() if n == 4 else _root_of_unity(n)

    def __contains__(self, x):
        if type(x).__name__ == "Expression" and not x.is_relational() and not x.variables():
            try:
                value = _symbolic_value(x)
            except NotImplementedError:
                from _sage_expr import _quick_signs
                if self._real and _quick_signs(x)[1]:
                    return False
                raise
            return value is not None and (not self._real or value._is_real())
        c = x if _is_a(x, _NUMBER_FIELD) else _layer(x)[1] if hasattr(x, "degree") else None
        if _is_a(c, _NUMBER_FIELD):
            return _embedded(c, self._real)
        try:
            return _member(self, x)
        except NotImplementedError:
            return False

    def zero(self):
        """0.

        EXAMPLES::

            sage: QQbar.zero(), AA.one()
            (0, 1)
        """
        return self(0)

    def one(self):
        """1.

        EXAMPLES::

            sage: QQbar.one()
            1
        """
        return self(1)

    def gen(self, n=0):
        """The generator I (QQbar), or 1 (AA).

        EXAMPLES::

            sage: QQbar.gen()
            I
        """
        return self(1) if self._real else _gaussian(0, 1)

    def polynomial_root(self, polynomial, interval, multiplicity=1):
        """The root of a polynomial (over ZZ, QQ, or with rational coefficients) in a real interval that isolates it.
        ValueError unless the interval holds exactly one distinct root, and of the given multiplicity.

        EXAMPLES::

            sage: x = QQ['x'].gen(); AA.polynomial_root(x^2 - 2, RIF(1, 2)), QQbar.polynomial_root(x^2 - 2, RIF(-2, -1)).parent()
            (1.414213562373095?, Algebraic Field)
            sage: AA.polynomial_root((x - 1)^2*(x - 2), RIF(0, 3), multiplicity=2)
            Traceback (most recent call last):
            ...
            ValueError: Refining interval that does not bound unique root!
        """
        from _sage_real import RealIntervalElement
        if not isinstance(interval, RealIntervalElement):
            if self._real:
                raise ValueError("interval argument of .polynomial_root on algebraic real field must be real")
            raise NotImplementedError("polynomial_root requires a real isolating interval")
        lo, hi = AA(interval._lo), AA(interval._hi)
        roots = [(r, m) for r, m in polynomial.roots(AA) if lo <= r <= hi]
        if len(roots) != 1:
            raise ValueError("Refining interval that does not bound unique root!")
        r, m = roots[0]
        if m != multiplicity:
            raise ValueError("the root in the interval has multiplicity %d, not %s" % (m, multiplicity))
        return self(r)

    def characteristic(self):
        """0.

        EXAMPLES::

            sage: QQbar.characteristic()
            0
        """
        return _sa().Integer(0)

    def has_coerce_map_from(self, S):
        """Whether S coerces in: as the parent defaults decide, and a number
        field with an embedding (QuadraticField, CyclotomicField) too, into
        QQbar always and into AA when the embedding is real.

        EXAMPLES::

            sage: QQbar.has_coerce_map_from(QuadraticField(-1, 'i')), AA.has_coerce_map_from(QuadraticField(-1, 'i'))
            (True, False)
            sage: AA.has_coerce_map_from(QuadraticField(2, 'a')), QQbar.has_coerce_map_from(NumberField(x^2 - 2, 'b'))
            (True, False)
        """
        from _sage_nf import NumberField_absolute
        if isinstance(S, NumberField_absolute):
            from _sage_series_coerce import _embedded_real
            real = _embedded_real(S)
            return real is not None and (self is QQbar or real)
        return _ParentMethods.has_coerce_map_from(self, S)

    def base_ring(self):
        """AA, for both QQbar and AA.

        EXAMPLES::

            sage: QQbar.base_ring(), AA.base_ring()
            (Algebraic Real Field, Algebraic Real Field)
        """
        return AA

    def is_field(self, proof=True):
        """True.

        EXAMPLES::

            sage: QQbar.is_field(), AA.is_exact(), QQbar.is_finite()
            (True, True, False)
        """
        return True

    def is_exact(self):
        """True: the elements are exact.

        EXAMPLES::

            sage: AA.is_exact()
            True
        """
        return True

    def is_finite(self):
        """False.

        EXAMPLES::

            sage: QQbar.is_finite()
            False
        """
        return False

    def order(self):
        """+Infinity.

        EXAMPLES::

            sage: QQbar.order()
            +Infinity
        """
        return _sa().infinity

    def __eq__(self, o):
        return type(o) is type(self)

    def __hash__(self):
        return hash(repr(self))


class _AlgebraicRealField(_AlgebraicField):
    """AA, the field of real algebraic numbers.

    EXAMPLES::

        sage: AA
        Algebraic Real Field
        sage: AA(2)^(1/2), AA(2)^(1/3)
        (1.414213562373095?, 1.259921049894873?)
    """

    _real = True

    def __repr__(self):
        return "Algebraic Real Field"

    def _latex_(self):
        return r"\mathbf{A}"


QQbar = _AlgebraicField()
AA = _AlgebraicRealField()


# ------------------------------------------------------------------ elements

# The most digits _rounded asks for: nf.complex_roots refuses more than
# 100000, and _roots asks it for 5 more
_ROUND_MAX_DIGITS = 99995


class AlgebraicNumber:
    """An algebraic number: c(z) for z a root of an irreducible integer
    polynomial (gen None: a rational number c[0]).

    EXAMPLES::

        sage: a = QQbar(2).sqrt(); a, a + 1, a^2, 1/a
        (1.414213562373095?, 2.414213562373095?, 2.000000000000000?, 0.7071067811865475?)
        sage: a.minpoly(), a^2 == 2
        (x^2 - 2, True)
    """

    __slots__ = ("_gen", "_c", "_interval", "_gauss", "_explicit_unit", "_sr_name")

    def __init__(self, gen, c, civ=None, gauss=False):
        if gen is not None and len(_trim(c)) <= 1:
            gen = None
        self._gen = gen
        self._c = _trim([_F(x) for x in c]) if gen is not None else ([_F(c[0])] if c and c[0] else [])
        self._civ = civ
        self._gauss = gauss
        self._explicit_unit = False

    # ---- structure
    @property
    def _civ(self):
        # (made when it is asked for: n products of intervals, 0.3 seconds in Q(zeta_256))
        if self._interval is None:
            self._interval = self._embed()
        return self._interval

    @_civ.setter
    def _civ(self, civ):
        self._interval = civ

    def _q(self):
        """The rational value (gen None)."""
        return self._c[0] if self._c else _F(0)

    def _is_rational(self):
        return self._gen is None

    def _is_real(self):
        if self._gen is None or self._gen.real:
            return True
        # exactly (equal to its conjugate): an imaginary part that rounds to
        # 0 at a fixed precision (I / 10^100) is not 0
        if self._c == [0, 1] or len(self._gen.g) == 3 and len(self._c) == 2:
            return False  # the generator itself, isolated off the real axis, or a + b times one of degree 2
        d, most = 20, self._cancelling_digits()
        while True:
            _, im, err = self._ball(d)
            if abs(im) > err:
                return False  # (certified: the exact test takes seconds in Q(zeta_101))
            if d >= most or self._gen.phase is not None:
                return self._exact_is_real()
            d *= 2

    def _cancelling_digits(self):
        """About twice the digits of the longest coordinate: where the terms of c(z) cancel, so many digits are needed
        to see the number, and exact tests take longest.  (Less than half of the root engine's most.)"""
        return min(int(2 * max(q.numerator.bit_length() + q.denominator.bit_length() for q in self._c) * 0.30103), 40000)

    def _exact_is_real(self):
        g = self._gen
        if g is not None and g.phase is not None and g.g[-1] == 1:
            # (c(1/z) = c(z), in the coordinates on the powers of the root of unity z)
            return self._unity_part(1) == 0
        return self == self.conjugate()

    def _unity_part(self, i):
        """The real (i = 0) or imaginary (i = 1) part of c(z), z a primitive n-th root of unity, where that is
        rational; None where it is not."""
        from _sage_nf import _more
        n = self._gen.phase.denominator
        c, D = _more()._over_denominator(self._c)
        s = -1 if i else 1
        t = _more()._cyclo_fold([(k, a) for k, a in enumerate(c)] + [(-k % n, s * a) for k, a in enumerate(c)], n)
        if not any(t):
            return _F(0)
        if i:
            if n % 4:
                return None  # (I is not in the field)
            t = _more()._cyclo_fold([((k - n // 4) % n, a) for k, a in enumerate(t)], n)
        if any(t[1:]):
            return None
        # (z^(n/4) is I or -I)
        return _F(t[0], 2 * D) * (-1 if i and (self._gen.phase * n) % 4 == 3 else 1)

    def _embed(self):
        """The display interval of c(z): Horner on the generator's interval."""
        if self._gen is None:
            return _civ_rational(self._q())
        z = self._gen.civ
        acc = None
        for c in reversed(self._c + [_F(0)] * (len(self._gen.g) - 1 - len(self._c))):
            ci = _civ_rational(c)
            acc = ci if acc is None else acc * z + ci
        return acc if acc is not None else _civ_rational(0)

    def _civ_nonzero(self):
        """An interval for this nonzero number that excludes 0: its own, or
        one from a ball refined until it does.  An interval from interval
        arithmetic can be too wide to show that the number is nonzero:
        dividing by a nonzero pivot in an elimination over AA (the right
        kernel of a 24 x 24 matrix of rank 5) raised "interval contains 0"."""
        c = self._civ
        d = 20
        while _civ_has0(c):
            if d > _ROUND_MAX_DIGITS:
                raise ArithmeticError("the approximation did not converge within %d digits" % _ROUND_MAX_DIGITS)
            re, im, err = self._ball(d)
            c = _CIv(_Iv._around(re, err), _ZERO if self._is_real_gen() else _Iv._around(im, err))
            d *= 2
        return c

    def _exactified(self):
        """This number with the exact interval of its rational value when it
        is rational, as Sage's elements are after the zero tests of an
        elimination (their rational entries print exactly); else itself."""
        if self._gen is None and not self._exact_rational():
            return self._new(None, self._c, None, self._gauss)
        return self

    def _display_civ(self):
        """The interval to print: the cached one when it is narrow; else,
        for a rational value, None (printed exactly), and otherwise one from
        a ball refined until it is narrow (up to 200 digits)."""
        c = self._civ
        if _civ_narrow(c):
            return c
        if self._gen is None:
            return None
        d = 20
        while True:
            re, im, err = self._ball(d)
            real = self._is_real_gen() or abs(im) <= err and self._is_real()
            c = _CIv(_Iv._around(re, err), _ZERO if real else _Iv._around(im, err))
            if _civ_narrow(c) or d >= 200:
                return c
            d *= 2

    def _approx(self, digits):
        """The value (re, im) to about `digits` digits."""
        if self._gen is None:
            return (self._q(), _F(0))
        z = self._gen._approx(digits + 5)
        bits = int((digits + 10) * 3.33)
        return _cpow_eval(self._c, z, bits)

    def _ball(self, digits):
        """(re, im, err): c(z) evaluated exactly at an approximation z of the
        generator with certified radius delta, and for the true root z*,
        err >= |c(z*) - c(z)|: sum k |c_k| delta (|z| + delta)^(k-1).  Decisions read from
        a ball are certified; a fixed number of digits is not (10^50 sqrt(2)
        - isqrt(2 10^100) compared not < 1: the systematic review's ROOT-F2)."""
        if self._gen is None:
            return (self._q(), _F(0), _F(0))
        zr, zi, delta = self._gen._disk(digits)
        if self._gen.phase is not None and len(self._c) > 4:
            return self._unity_ball(zr, zi, delta)
        re, im = _F(0), _F(0)
        for c in reversed(self._c):
            re, im = re * zr - im * zi + c, re * zi + im * zr
        r = abs(zr) + abs(zi) + delta
        err, rk = _F(0), _F(1)
        for k in range(1, len(self._c)):
            err += k * abs(self._c[k]) * delta * rk
            rk *= r
        return (re, im, err)

    def _unity_ball(self, zr, zi, delta):
        """_ball for a root of unity z, with |z - zr - zi I| <= delta: Horner's rule in integers over 2^w.

        With A the sum of the integers |a_k|, a_k = D c_k, every partial sum is at most A + 1 in size.  A step
        adds (A + 1) (delta + 2^(1-w)) for the error of z and 2^(1-w) for the roundings, and multiplies the
        error before it by 1 + delta + 2^(1-w): at most 2 in all n steps."""
        from _sage_nf import _more
        a, D = _more()._over_denominator(self._c)
        n, A = len(a), sum(abs(k) for k in a)
        w = (_F(1) / delta).numerator.bit_length() + n.bit_length() + 8
        x, y = (zr.numerator << w) // zr.denominator, (zi.numerator << w) // zi.denominator
        re = im = 0
        for k in reversed(a):
            re, im = (re * x - im * y >> w) + (k << w), re * y + im * x >> w
        err = 2 * n * (A + 2) * (delta + _F(4, 1 << w))
        return _F(re, D << w), _F(im, D << w), err / D

    def _complex(self):
        re, im = self._rounded(_double, 53)
        return complex(_double(re), _double(im))

    def _rounded(self, rnd, p):
        """(re, im): rationals that rnd (a rounding to nearest at p bits, such
        as float or RealField(p)) maps to the correctly rounded real and
        imaginary parts.  Ziv's test on certified balls: a part is accepted
        when both ends of its ball round alike, otherwise the digits are
        doubled.  A part that is rational (0 included) is found exactly, so
        a midpoint or a 0 never loops.  (A fixed 20 or p + 10 digits gave
        wrong digits, 0, or the wrong sign after cancellation:
        RealField(100)(sqrt(2) - q) for q the 60-digit truncation was
        -4.3e-50.)"""
        if self._gen is None:
            q = self._q()
            return (q, _F(0))
        real = self._is_real()
        exact = [None, _F(0) if real else None]
        tried = [False, real]
        d0 = d = int(p * 0.30103) + 10
        while True:
            # (checked before _ball(d) asks the root engine for d digits:
            # its own maximum is 100000, and RealField(10^7)(sqrt(2)) leaked
            # its ValueError, the hardening review's HARD-883-1)
            if d > _ROUND_MAX_DIGITS:
                raise ArithmeticError("the approximation did not converge within %d digits" % _ROUND_MAX_DIGITS)
            if len(self._gen.g) == 3 and len(self._c) == 2:
                # (a + b sqrt(D): no search)
                g0, g1, g2 = self._gen.g
                D = g1 * g1 - 4 * g0 * g2
                a, b = self._c
                a, b = a - b * g1 / (2 * g2), b * self._gen._quadratic_place() / (2 * abs(g2))
                return (_surd_near(a, b, D, p), _F(0)) if D > 0 else (a, _surd_near(_F(0), b, -D, p))
            re, im, err = self._ball(d)
            ok = True
            for i, v in ((0, re), (1, im)):
                if exact[i] is not None:
                    continue
                if abs(v) > err and rnd(v - err) == rnd(v + err):
                    continue
                if not tried[i] and d >= 4 * d0:
                    if self._gen.phase is not None and self._gen.g[-1] == 1:
                        tried[i] = True
                        exact[i] = self._unity_part(i)
                        ok = ok and exact[i] is not None
                        continue
                    # For a purely imaginary generator, odd powers contribute
                    # nothing to the real part. Avoid a compositum just to
                    # recover the constant coefficient at a rounding boundary.
                    if i == 0 and not real and not any(self._c[2::2]) and _is_pure_imaginary(self._gen.g, self._gen):
                        exact[0] = self._c[0]
                        continue
                    # (long coordinates that cancel need as many digits first, and their minimal polynomial takes
                    # longest: 10 seconds for 100 digits in degree 4)
                    if d < d0 + self._cancelling_digits():
                        ok = False
                        continue
                    tried[i] = True
                    w = self.real() if i == 0 else self.imag()
                    m = w._minpoly_coeffs()
                    if len(m) == 2:
                        exact[i] = _F(-m[0], m[1])
                        continue
                ok = False
            if ok:
                break
            if d >= _ROUND_MAX_DIGITS:
                raise ArithmeticError("the approximation did not converge within %d digits" % _ROUND_MAX_DIGITS)
            d = min(2 * d, _ROUND_MAX_DIGITS)
        return (re if exact[0] is None else exact[0], im if exact[1] is None else exact[1])

    def parent(self):
        """QQbar (AA for algebraic reals).

        EXAMPLES::

            sage: QQbar(2).sqrt().parent(), AA(2).sqrt().parent()
            (Algebraic Field, Algebraic Real Field)
        """
        return QQbar

    def _gaussian_coords(self):
        """[a, b] with this number a + b*I when its field is Q(sqrt(-c)) for a
        rational square c, a Gaussian rational that Sage prints exactly
        (I + 1, 1/2*I + 1/3); else None.  sqrt(-1) and sqrt(-1/4) printed
        1*I and 0.50000000000000000?*I."""
        g = self._gen.g
        if len(g) != 3 or g[1] != 0 or g[0] * g[2] <= 0:
            return None
        c = _F(g[0], g[2])
        rn, rd = math.isqrt(c.numerator), math.isqrt(c.denominator)
        if rn * rn != c.numerator or rd * rd != c.denominator:
            return None
        s = _F(rn, rd) if self._gen.z[1] > 0 else -_F(rn, rd)
        a = self._c[0] if self._c else _F(0)
        b = self._c[1] if len(self._c) > 1 else _F(0)
        return [a, b * s]

    def _new(self, gen, c, civ, gauss=False):
        return type(self)(gen, c, civ, gauss)

    # ---- printing
    def _exact_rational(self):
        """Whether this is a rational number that Sage prints exactly (its
        interval is the rational's own, not the result of interval
        arithmetic: sqrt(2)^2 prints as 2.000000000000000?)."""
        if self._gen is not None:
            return False
        rc = _civ_rational(self._q())
        c = self._civ
        return c.im._is_zero() and c.re.lo == rc.re.lo and c.re.hi == rc.re.hi

    def __repr__(self):
        if self._gen is None:
            if self._exact_rational():
                return _str_rational(self._q())
            c = self._display_civ()
            return _str_rational(self._q()) if c is None else _str_civ(c)
        if self._gauss:
            if self._explicit_unit and not self._c[0]:
                return _str_rational(self._c[1]) + "*I"
            return _str_gaussian(self._c)
        gc = self._gaussian_coords()
        if gc is not None:
            return _str_gaussian(gc)
        return _str_civ(self._display_civ())

    __str__ = __repr__

    def _latex_(self):
        return repr(self).replace("*I", " i").replace("?", "?")

    # ---- arithmetic
    def _coerce(self, o):
        if isinstance(o, AlgebraicNumber):
            return o
        K = getattr(o, "_K", None)
        if K is not None and getattr(K, "_emb", K) is None:
            return None  # (a number field without an embedding: QQbar(j) converts, j + QQbar(I) has no common parent, as in Sage)
        try:
            c = _convert(o)
        except (TypeError, ValueError, NotImplementedError):
            return None
        # (a rational number joins an element of AA in AA, as in Sage: 1/AA(2), AA(2) + 1 and 2*AA(2) stay real;
        # only an element of QQbar itself makes the result one)
        # (and so does an element of a real embedded number field: AA(2) + k for k = sqrt(2) of QuadraticField(2))
        if type(self) is AlgebraicReal and type(c) is not AlgebraicReal and (c._gen is None or c._is_real()):
            return AlgebraicReal(c._gen, list(c._c), c._civ, c._gauss)
        return c

    def _result_type(self, o):
        return AlgebraicReal if type(self) is AlgebraicReal and type(o) is AlgebraicReal else AlgebraicNumber

    def _inexact_symbolic(self, o, op, rev):
        """self op o (o op self when rev) for an inexact number o of SR, as
        Sage's SR(self) op o: rounded to o's field, except that adding or
        subtracting an inexact zero leaves self exact; else NotImplemented.

        TESTS::

            sage: s = AA(2).sqrt(); A = matrix(SR, [[s, 0], [2, s]]); B = matrix(RR, [[0, 1], [0, 0]])
            sage: (A + B).rank(), (B + A).rank(), (A + zero_matrix(RR, 2))[0, 0]^2 == 2, (A - B)[0, 0]
            (1, 1, True, 1.414213562373095?)
        """
        if type(o).__name__ != "Expression":
            return NotImplemented
        try:
            v = o.pyobject()
        except TypeError:
            return NotImplemented
        from _sage_matrix import _inexact_parent, _ffmat, _sa
        P = _inexact_parent(v)
        if P is None:
            return NotImplemented
        if op == "**" and not rev:
            if not v or self == 1:
                return _sa().SR(1)
            if not self:
                return _zero_power(v)
        if not v:
            if op in "+-":
                return -self if rev and op == "-" else self
            if op == "/" and not rev:
                raise ZeroDivisionError("symbolic division by zero")
        P = _ffmat()._meet_ring(self.parent(), P)
        a, b = (P(v), P(self)) if rev else (P(self), P(v))
        return _sa().SR(_apply(op, a, b, False))

    def _elsewhere(self, o, op, rev):
        """self op o (o op self when rev) where the result is not an algebraic number, else NotImplemented:
        with a constant of SR in SR (AA(2) + SR(4), #11062) unless it is a + b*I with b != 0, as the I of
        Sagebrush is one of SR and Sage's of QQbar; with a number of RR, RDF or RealField(p) in that field, or
        its complex field for an element of QQbar; with a polynomial in the polynomials over AA or QQbar.  An
        irrational coefficient in SR keeps its exact value.

        EXAMPLES::

            sage: AA(2) + sqrt(2), (AA(2) + SR(4)).parent(), (SR(4) * AA(2)).parent(), (QQbar(2) + I).parent()
            (sqrt(2) + 2, Symbolic Ring, Symbolic Ring, Algebraic Field)
            sage: AA(2) + 1.5, AA(2) * RDF(1.5), (QQbar(2) + 1.5).parent(), 1.5 - AA(2)
            (3.50000000000000, 3.0, Complex Field with 53 bits of precision, -0.500000000000000)
            sage: t = QQ['t'].gen(); (t + AA(2)).parent(), 2*t + QQbar(3).sqrt()
            (Univariate Polynomial Ring in t over Algebraic Real Field, 2*t + 1.732050807568878?)
        """
        if type(o).__name__ == "Expression":
            if hasattr(o._s, "atoms"):
                return _apply(op, _sa().SR(self), o, rev)
            r = self._inexact_symbolic(o, op, rev)
            if r is not NotImplemented or o._s[:1] == "z" and op != "**":
                return r
            e = self._symbolic_()
            if e is None:
                # (AA(2).sqrt() - SR(2) is in SR, as SR(2) - AA(2).sqrt(): its cube root is the principal one, not AA's.
                # A power with a rational exponent in SR is there too, as the exact number, the principal one)
                x = None if type(self) is not AlgebraicReal or op == "**" and rev else self._coerce(o)
                if x is None or not (x._is_rational() if op == "**" else x._is_real()):
                    return NotImplemented
                if op == "**":
                    q = x._q()
                    b = self if q.denominator == 1 or self > 0 else AlgebraicNumber(self._gen, list(self._c), self._civ)
                    return _sa().SR(b ** q)
                return _apply(op, _sa().SR(self), o, rev)
            import _sage_expr
            return _apply(op, _sage_expr._expr(e), o, rev)
        if type(o) is float and type(self) is AlgebraicReal:
            return _apply(op, float(self), o, rev)
        if type(o) is complex:
            return _apply(op, complex(self), o, rev)
        from _sage_matrix import _inexact_parent, _poly_scalar
        P = _inexact_parent(o)
        if P is None:
            if type(o).__name__ == "PolynomialInexact":
                P = self._field_beside(o.parent().base_ring())
                P = None if P is None else P[o.parent().variable_name()]
                if P is not None and op == "/" and rev:
                    # (1/self is exact and rounded once, where Sage rounds self, inverts and rounds again; t/AA(0) is
                    # +infinity*t + NaN, as in Sage)
                    if not self and type(self) is not AlgebraicReal and "Complex" not in str(o.parent().base_ring()):
                        raise ZeroDivisionError("complex division by zero")
                    return P(o) * P(1 / (self if self else P.base_ring()(self)))
                return NotImplemented if P is None else _apply(op, P(self), P(o), rev)
            if not _poly_scalar(o):
                return NotImplemented
            P = o.parent()
            if op == "/" and rev and self:
                op, self = "*", 1 / self  # (t/AA(2) is t*AA(1/2), a polynomial)
        elif isinstance(o, complex) or type(P).__name__.startswith("Complex"):
            return NotImplemented  # (the complex number's own operation)
        P = self._field_beside(P)
        return NotImplemented if P is None else _apply(op, P(self), P(o), rev)

    def _field_beside(self, P):
        """The ring where self meets the ring P.  With directed rounding an element of AA joins P, and one of QQbar
        the complex field of P's precision, which rounds to nearest, as in Sage.

        EXAMPLES::

            sage: R = RealField(10, rnd='RNDU'); AA(1/10) + R(1), (QQbar(2) + R(1)).parent(), R['t'].gen() + AA(2).sqrt()
            (1.2, Complex Field with 10 bits of precision, t + 1.5)
        """
        if getattr(P, "_rnd", "RNDN") != "RNDN":
            return P if type(self) is AlgebraicReal else _sa().ComplexField(P.precision())
        from _sage_matrix import _ffmat
        return _ffmat()._meet_ring(self.parent(), P)

    def _beside_symbol(self, o, op, rev):
        if type(o).__name__ != "Expression" or o.is_relational():
            return NotImplemented
        return _apply(op, _sa().SR(self), o, rev)

    def _binop(self, o, op, rev=False):
        if not isinstance(o, (int, _F, AlgebraicNumber)):
            r = self._elsewhere(o, op, rev)
            if r is not NotImplemented:
                return r
        c, o = o, self._coerce(o)
        if o is None:
            return self._beside_symbol(c, op, rev)
        a, b = (o, self) if rev else (self, o)
        T = a._result_type(b)
        civ = {"+": lambda: a._civ + b._civ, "-": lambda: a._civ - b._civ,
               "*": lambda: a._civ * b._civ, "/": lambda: a._civ * b._civ_nonzero()._inv()}[op]
        if op == "/" and not b:
            raise ZeroDivisionError("division by zero in algebraic field")
        gauss = a._gauss_like() and b._gauss_like() and (a._gauss or b._gauss)
        gen = a._gen if a._gen is not None else b._gen
        if a._gen is None or b._gen is None or a._gen is b._gen:
            g = gen.g if gen is not None else None
            x, y = a._c, b._c
            if op == "+":
                c = _padd(x, y)
            elif op == "-":
                c = _psub(x, y)
            elif op == "*":
                c = _pmul(x, y) if g is None else _pmod(_pmul(x, y), g)
            else:
                if g is None:
                    c = [a._q() / b._q()]
                else:
                    c = _pmod(_pmul(x, _pinv(y, g)), g)
            exact = a._exact_rational() and b._exact_rational()
            if gauss:
                exact = True  # Gaussian rationals stay exact, as in Sage
            return T(gen, c, None if exact else civ(), gauss)
        if op == "-" and a._equal_value(b) or op == "+" and a._equal_value(-b):
            return T(None, [0], None)  # (no field of both generators)
        return _combine(a, b, op, T, civ())

    def _gauss_like(self):
        return self._gen is None or self._gauss

    def __add__(self, o): return self._binop(o, "+")
    def __radd__(self, o): return self._binop(o, "+", True)
    def __sub__(self, o): return self._binop(o, "-")
    def __rsub__(self, o): return self._binop(o, "-", True)
    def __mul__(self, o): return self._binop(o, "*")
    def __rmul__(self, o): return self._binop(o, "*", True)
    def __truediv__(self, o): return self._binop(o, "/")
    def __rtruediv__(self, o): return self._binop(o, "/", True)

    def __neg__(self):
        return self._new(self._gen, [-x for x in self._c], -self._civ, self._gauss)

    def __pos__(self):
        return self

    def __invert__(self):
        """1/self, in the same field.

        EXAMPLES::

            sage: ~AA(4), (~AA(2).sqrt()).parent(), (1/AA(4)).parent(), (AA(2)^-1).parent(), (2*AA(2).sqrt() + 1).parent()
            (1/4, Algebraic Real Field, Algebraic Real Field, Algebraic Real Field, Algebraic Real Field)
        """
        return self._new(None, [_F(1)], _civ_rational(_F(1))) / self

    def __pow__(self, e, mod=None):
        if mod is not None:
            # (Sage's TypeError: the modulus was dropped, pow(AA(2), 3, 5) was 8; audit B1876)
            raise TypeError("pow() with a modulus is not supported for algebraic numbers")
        if type(e).__name__ == "Expression" and e._s not in ("c+", "c-"):
            # (in SR where self has a form there, 2^pi, or both are numbers: AA(2)^SR(4), AA(2)^SR(1.5))
            if not self and e._s[:1] == "z":
                return _zero_power(e)
            v = self._elsewhere(e, "**", False)
            if v is not NotImplemented:
                return v
            e = _coerced_exponent(e)
            if type(self) is AlgebraicReal and self < 0:
                # (a power in SR is the principal one: (-AA(2).sqrt())^SR(1/3) isn't real; the power with an integer
                # exponent is real and stays in AA)
                try:
                    whole = _F(e).denominator == 1
                except (TypeError, ValueError):
                    whole = False
                if not whole:
                    self = AlgebraicNumber(self._gen, list(self._c), self._civ)
        r = self._inexact_pow(e)
        if r is not NotImplemented:
            return r
        e = _F(e) if not isinstance(e, AlgebraicNumber) else e
        if isinstance(e, AlgebraicNumber):
            if not e._is_rational():
                raise TypeError("exponent must be rational")
            e = e._q()
        if e.denominator != 1:
            r = self.nth_root(e.denominator)
            return r ** e.numerator
        n = int(e)
        if n < 0:
            return (1 / self) ** (-n)
        r = self._new(None, [1], _civ_rational(1))
        b = self
        while n:
            if n & 1:
                r = r * b
            n >>= 1
            if n:
                b = b * b
        return r

    def _inexact_pow(self, e):
        """self^e for an inexact number e (NotImplemented for any other), rounded once where e is rational: in e's
        field, in the complex field of its precision for an element of QQbar or for a negative base and a fractional
        e, or a Python number for a Python number.  As Sage, a power past the doubles is an infinity in RDF and CDF
        and an OverflowError for a Python number.

        EXAMPLES::

            sage: AA(-2)^RealField(30, rnd='RNDD')(1/2), QQbar(2)^RealField(30, rnd='RNDU')(1/2)
            (1.4142136*I, 1.4142136)
            sage: AA(2)^RDF(1100), AA(2)^float(-1100), type(AA(2)^complex(3, 0)) is complex
            (+infinity, 0.0, True)
            sage: AA(2)^float(1100)
            Traceback (most recent call last):
            ...
            OverflowError: (34, 'Numerical result out of range')
            sage: AA(-2)^RDF(1/2)
            Traceback (most recent call last):
            ...
            ValueError: negative number cannot be raised to a fractional power
        """
        from _sage_matrix import _inexact_parent
        sa = _sa()
        P = _inexact_parent(e)
        if P is None:
            return NotImplemented
        z = _exact_of_inexact(e)
        real = type(self) is AlgebraicReal
        native = type(e) is complex or type(e) is float and real
        if not real:
            P = self._field_beside(P)
        if z is False or not self or not z._is_rational():
            if z is not False and self and P is sa.CDF and not 1e-300 < max(map(abs, self._rounded(_double, 53))) < 1e300:
                # (a base past the doubles, though the power may be in their range: in CC, whose exponents are wider)
                value = P(sa.CC(self) ** sa.CC(e))
            elif native:
                from _sage_real import _cpow
                return complex(self) ** e if type(e) is complex else _cpow(float(self), e)
            else:
                return P(self) ** P(e)
        else:
            q = z._q()
            if q.denominator > 1 and real and not _complex_like(e) and self < 0:
                if P is sa.RDF and type(e) is not float:
                    raise ValueError("negative number cannot be raised to a fractional power")
                P = sa.CDF if P is sa.RDF else sa.ComplexField(P.precision())
            value = _round_power(self, q, P)
        if not native:
            return value
        if P is sa.RDF:
            value = float(value)
            if math.isinf(value) and math.isfinite(float(self)):
                raise OverflowError(34, "Numerical result out of range")
            return value
        value = complex(value)
        if cmath.isinf(value):
            raise OverflowError("complex exponentiation")
        return value

    def __rpow__(self, b):
        """b^self for a real number b of a fixed precision, in its field (its complex field for an element of
        QQbar), as Sage.

        EXAMPLES::

            sage: 1.5^AA(2).sqrt(), (1.5^QQbar(2)).parent()
            (1.77431468418219, Complex Field with 53 bits of precision)
        """
        from _sage_matrix import _inexact_parent
        if type(b).__name__ == "Expression":
            if self and b.is_numeric() and not b:
                return _zero_power(self)  # (SR(0)^sqrt(2) and SR(0.0)^sqrt(2) are 0)
            return self._inexact_symbolic(b, "**", True)
        return NotImplemented if _inexact_parent(b) is None else self._elsewhere(b, "**", True)

    def __abs__(self):
        return self.abs()

    def __bool__(self):
        return bool(self._c)

    def is_zero(self):
        """Test the reduced coordinates exactly, even when the interval contains zero."""
        return not self._c

    def is_one(self):
        """Whether this is 1, exactly.

        EXAMPLES::

            sage: AA(1).is_one(), QQbar(2).is_one(), (QQbar(2).sqrt()^2/2).is_one()
            (True, False, True)
        """
        return self._gen is None and self._q() == 1

    def is_unit(self):
        """Whether this is invertible: every algebraic number but 0.

        EXAMPLES::

            sage: AA(2).sqrt().is_unit(), QQbar(0).is_unit()
            (True, False)
        """
        return bool(self._c)

    def simplify(self):
        """Reduce to the field generated by this value and refresh its display in place.

        EXAMPLES::

            sage: a = AA(5).sqrt()^2; a.simplify(); a
            5
        """
        if self._gen is None:
            self._civ = _civ_rational(self._q())
        # Already in Q(i) with exact Gaussian coordinates. A new generator
        # for the same field would lose the exact display of a + b*I.
        elif not self._gauss and self._gaussian_coords() is None:
            a = _from_root(self._minpoly_coeffs(), self._ball, type(self))
            self._gen, self._c, self._civ = a._gen, a._c, a._civ

    # ---- comparison
    def __eq__(self, o):
        if type(self) is type(o) and (type(self) is AlgebraicReal or type(self) is AlgebraicNumber):
            return self._equal_value(o)
        if type(o) is _F:
            return False
        if type(o).__name__ == "Expression":
            from _sage_order import symbolic
            return symbolic(self, o, operator.eq)
        if _is_a(o, _NUMBER_FIELD):
            from _sage_order import field_order
            return field_order(o, self, operator.eq)
        if getattr(o, "_is_ffmatrix", False):
            return NotImplemented  # (the matrix compares: a == A as A == a)
        rp = _sys.modules.get("_sage_rpoly")
        if rp is not None and rp.is_inexact_polynomial(o):
            return NotImplemented  # (the polynomial over RR, CC, ... compares its constant)
        from _sage_ff import _inexact
        if _inexact(o):
            import _parents
            return _parents.complex_order(self, o, operator.eq)
        o = self._coerce(o)
        if o is None:
            return NotImplemented
        return self._equal_value(o)

    def _equal_value(self, o):
        if self._gen is None and o._gen is None:
            return self._q() == o._q()
        if self._gen is o._gen:
            return self._c == o._c
        if (self._gen is None) != (o._gen is None):
            return False
        if self._gen.phase is not None and o._gen.phase is not None:
            a, b = self._polar(), o._polar()
            if a is not None and b is not None:
                return a == b
        if not _meets(self._ball(20), o._ball(20)):
            return False
        if self._minpoly_coeffs() != o._minpoly_coeffs():
            return False
        return _same_root(self._minpoly_coeffs(), self._ball, o._ball)

    def __ne__(self, o):
        if type(o).__name__ == "Expression":
            from _sage_order import symbolic
            return symbolic(self, o, operator.ne)
        r = self.__eq__(o)
        return r if r is NotImplemented else not r

    def __hash__(self):
        # the minimal polynomial alone: equal numbers hash equal (rounded
        # approximations need not, and overflow at 10^400); conjugates
        # collide.  A rational number's too, not the rational's own hash: 1
        # and AA(1) are equal, and two keys of a dictionary, as in Sage.
        m = tuple(self._minpoly_coeffs())
        if len(m) == 3 and (s := 4 * m[0] * m[2] - m[1] ** 2) > 0 and math.isqrt(s) ** 2 == s:
            # (a + b*I: the sign of b tells it from its conjugate, in the number fields that hold it too)
            ab = self._gaussian_coords()
            return hash(("QQbar", m, (ab[1] if ab is not None else self.imag()) > 0))
        return hash(("QQbar", m))

    def _cmp(self, o):
        """-1, 0, 1: by real part, then imaginary part (as Sage orders QQbar)."""
        o = self._coerce(o)
        if o is None:
            raise TypeError("cannot compare")
        if self == o:
            return 0
        # self != o exactly, so certified balls separate a differing part
        # eventually; equal real parts are recognised exactly
        both_real = self._is_real() and o._is_real()
        same_re = None
        digits = 30
        while digits <= 40000:
            a, b = self._ball(digits), o._ball(digits)
            e = a[2] + b[2]
            if abs(a[0] - b[0]) > e:
                return 1 if a[0] > b[0] else -1
            if not both_real and digits >= 120:
                if same_re is None:
                    same_re = self.real() == o.real()
                if same_re and abs(a[1] - b[1]) > e:
                    return 1 if a[1] > b[1] else -1
            digits *= 2
        raise ArithmeticError("comparison did not converge")

    def _order(self, o):
        """Return the certified sign, or None for an unordered floating pair.

        EXAMPLES::

            sage: r = AA(2).sqrt(); r < r + 2^-1000
            True
            sage: QQbar(-1).sqrt() < QQbar(1)
            True
        """
        if type(self) is type(o) and (type(self) is AlgebraicReal or type(self) is AlgebraicNumber):
            return self._cmp(o)
        if type(self) is AlgebraicReal and (type(o) is int or
                type(o) is getattr(_sys.modules.get("sage_all"), "Rational", None)):
            if self._gen is None:
                q = self._q()
                return (q > o) - (q < o)
            # For the generator, its isolating disk is already the required ball.
            if self._c == [0, 1]:
                re, _, err = self._gen._disk(30)
            else:
                re, _, err = self._ball(30)
            if re - err > o:
                return 1
            if re + err < o:
                return -1
            return self._cmp(o)
        import _parents
        from _sage_ff import _inexact
        if o is None:
            return 1
        if _inexact(o):
            return _parents.complex_order(self, o, None)
        if _is_a(o, _NUMBER_FIELD):
            if not _parents._has_embedding(o._K) or isinstance(self, AlgebraicReal) and not _convert(o)._is_real():
                return NotImplemented
        if _parents.is_exact_number(o):
            return self._cmp(o)
        return NotImplemented

    def _order_constant(self, o):
        """_order for a constant o of SR that is not a + b*I: pi, sqrt(2), oo, SR(1.5)."""
        if o._s in ("c+", "c-"):
            return None if not self._is_real() else -1 if o._s == "c+" else 1
        try:
            v = o.pyobject()
        except TypeError:
            v = None
        if v is not None and type(v).__name__ != "Expression":
            return self._order(v)
        c = self._coerce(o)
        import _sage_expr
        if _sage_expr._sum_with_i(o):
            # sqrt(2) + I, pi + I: no order beside an element of AA; an element of QQbar by real part, then
            # imaginary part, as in Sage
            if type(self) is AlgebraicReal:
                raise TypeError("no order between a real algebraic number and %s" % (o,))
            if c is not None:
                return self._cmp(c)
            for a, p in ((self.real(), o.real()), (self.imag(), o.imag())):
                r = a._order_constant(p)
                if r != 0:
                    return r  # (None and NotImplemented too)
            return 0
        if not self._is_real() or c is not None and not c._is_real():
            return 0 if c is not None and self == c else None
        if c is not None:
            return self._cmp(c)
        return self._separated(o)

    def _separated(self, o):
        """_order of a real number with a transcendental constant o of SR, or one of unknown nature: decided where
        approximations of up to 3200 bits separate the two, or by o's sign when self is 0, else NotImplemented; None
        for a nonreal o.

        TESTS::

            sage: a = 10^90*AA(2).sqrt(); r = a - floor(a)
            sage: r < 1, r < pi, r > pi, bool(QQbar(I) < pi + I), bool(QQbar(I) + 4 < pi + I)
            (True, True, False, True, False)
            sage: AA(2).sqrt()/10^50 < pi/10^50, AA(2).sqrt()*10^50 < pi*10^50, bool(QQbar(I) < pi*I + I)
            (True, True, True)
        """
        from _sage_expr import _is_positive
        q = None
        for bits in (200, 800, 3200):
            v = o.n(bits)
            if type(v).__name__ != "RealNumberMP":
                return None if isinstance(v, complex) or type(v).__name__ == "ComplexNumberMP" else NotImplemented
            old, q = q, _F(v.exact_rational())
            if old is not None and abs(old - q) > tol:
                return NotImplemented
            # (o.n(bits) is taken to be right to bits - 60 bits, or to that many places below 1)
            tol = max(1, abs(q)) * _F(1, 2 ** (bits - 60))
            a, _, err = self._ball(bits // 3)
            if abs(a - q) > tol + err:
                return 1 if a > q else -1
            if not self and bits == 200:
                if _is_positive(o, sage=True) or _is_positive(-o, sage=True):
                    return -1 if _is_positive(o, sage=True) else 1
        return NotImplemented

    def _ordered(self, o, test):
        if type(o) is _F:
            raise TypeError("Convert the fraction to QQ before comparing algebraic numbers")
        c = self._order(o)
        if c is NotImplemented:
            from _sage_order import unsupported
            return unsupported(self, o, test)
        return c is not None and test(c, 0)

    def __lt__(self, o): return self._ordered(o, operator.lt)
    def __le__(self, o): return self._ordered(o, operator.le)
    def __gt__(self, o): return self._ordered(o, operator.gt)
    def __ge__(self, o): return self._ordered(o, operator.ge)

    # ---- conversions
    def __float__(self):
        if not self._is_real():
            raise ValueError("Cannot coerce algebraic number with nonzero imaginary part to algebraic real")
        return _double(self._rounded(_double, 53)[0])

    def __round__(self, n=None):
        """round(self, n) for n digits, in RDF; an integer only for a number
        of AA, as Sage.

        EXAMPLES::

            sage: round(QQbar(3).sqrt(), 2), round(AA(3).sqrt())
            (1.73, 2)
            sage: round(QQbar(3).sqrt())
            Traceback (most recent call last):
            ...
            TypeError: type AlgebraicNumber doesn't define __round__ method
        """
        if n is None or n == 0:
            raise TypeError("type AlgebraicNumber doesn't define __round__ method")
        if not self._is_real():
            raise ValueError("Cannot coerce algebraic number with nonzero imaginary part to algebraic real")
        return self._round_digits(operator.index(n))

    def _round_digits(self, n):
        """This real number rounded to n decimal digits, in RDF: to the nearest decimal, decided by the number itself.
        One exactly halfway between two (1/200 for 2 digits) goes where its nearest double goes, as in Sage."""
        if n < -400 or n > 400:
            # (past every double, or finer than any)
            return _sa().RDF(round(float(self), n))
        s, digits = _F(10) ** n, 20 + abs(n)
        while True:
            re, _, err = self._ball(digits)
            a, b = math.floor((re - err) * s + _F(1, 2)), math.floor((re + err) * s + _F(1, 2))
            if a == b:
                break
            digits *= 2
        if self._gen is None and (2 * re * s).denominator == 1 and (2 * re * s).numerator % 2:
            return _sa().RDF(round(float(self), n))
        if a or not self:
            return _sa().RDF(_double(a / s))
        while abs(re) <= err:  # (0.0 or -0.0: the sign of the number itself, which is not 0)
            digits *= 2
            re, _, err = self._ball(digits)
        return _sa().RDF(0.0 if re > 0 else -0.0)

    def __complex__(self):
        return self._complex()

    def __int__(self):
        if self._gen is None:
            return int(self._q())
        raise TypeError("not an integer")

    def _rational_(self):
        if self._gen is None:
            return self._q()
        if not self._is_real():
            raise ValueError("Cannot coerce algebraic number with nonzero imaginary part to algebraic real")
        raise ValueError("Cannot coerce irrational Algebraic Real %s to Rational" % self.real())

    def n(self, prec=None, digits=None):
        """A numerical approximation (53 bits by default), correctly rounded.
        (Sage 10.10 prints 1.41421356237309 here: its 53-bit value of sqrt(2)
        is one ulp below the nearest double, which RR(2).sqrt() gives.)

        EXAMPLES::

            sage: QQbar(2).sqrt().n(), QQbar(-2).sqrt().n()
            (1.41421356237310, 1.41421356237310*I)
        """
        sa = _sa()
        # each part correctly rounded to p bits (53 by default), from
        # certified balls (_rounded); a part is 0 only exactly.  (A fixed
        # number of digits lost small parts: (sqrt(2)/10^100).n(prec=100)
        # was 0, the systematic review's ROOT-F3; and n() read the centre of
        # the display interval, a 60-digit approximation, so sqrt(2) - q for
        # q its 19-digit truncation gave 0 and for 15 digits 4.8789e-17,
        # not 4.88017e-17)
        if prec is not None or digits is not None:
            import _sage_real
            p = int(_sage_real._asked_prec(prec, digits))
            R = sa.RealField(p)
            re, im = self._rounded(R, p)
            if self._is_real() or im == 0:
                return R(re)
            return sa.ComplexField(p)(re, im)
        re, im = self._rounded(sa.RR, 53)
        # (RR and CC: a number past the doubles, 2^1024 or 2^-1075, keeps its exponent)
        return sa.RR(re) if self._is_real() else sa.CC(re, im)

    numerical_approx = N = n

    def _sym(self):
        re = self._approx(60)[0]
        return _sa().Rational._from_coprime_ints(re.numerator, re.denominator) if re.denominator != 1 else _sa().Integer(re.numerator)

    def _symbolic_(self, R=None):
        """SR(self): a rational number or a Gaussian rational a + b*I exactly,
        for simplification. Other algebraic numbers have no such image.

        EXAMPLES::

            sage: SR(AA(1/5)), SR(QQbar(1 + 2*I))
            (1/5, 2*I + 1)
        """
        import _sage_expr
        if self._gen is None:
            return self._q()
        gc = self._gaussian_coords()
        if gc is None:
            gc = self._gaussian_value()
            if gc is None:
                return None
        return _sage_expr._expr(gc[0]) + _sage_expr._expr(gc[1]) * _sage_expr.I

    def _gaussian_value(self):
        """[a, b] with this number a + b*I for rationals a, b, from its
        minimal polynomial, whatever its generator (QQbar(2*I).sqrt() is
        1 + I); else None.  A Gaussian rational with b != 0 has minimal
        polynomial m2 x^2 + m1 x + m0 with -disc a rational square, and is
        the one of a +- s I whose imaginary part has its sign."""
        g = self._gen
        if g is None or g.real:
            # (its value is rational, or real and irrational)
            return None
        try:
            m = self._minpoly_coeffs()
            if len(m) == 2:
                return [_F(-m[0], m[1]), _F(0)]
            if len(m) != 3:
                return None
            m0, m1, m2 = m
            s = _rational_sqrt(_F(4 * m0 * m2 - m1 * m1, 4 * m2 * m2))
            if s is None or s == 0:
                return None
            # (the sign of the imaginary part: this number minus its real part
            # is +-s I, in its own generator, and its certified enclosure
            # away from 0 has the sign; imag() combines this number with its
            # conjugate, which could not identify the minimal polynomial of
            # 1 + I/10^200 written in a degree-4 generator)
            a = _F(-m1, 2 * m2)
            return [a, s if (self - a)._civ_nonzero().im.lo > 0 else -s]
        except ArithmeticError:
            # (not identified: no exact form, so an operation with an
            # expression falls to the number's own arithmetic)
            return None

    # ---- algebra
    def _minpoly_coeffs(self):
        """The minimal polynomial over QQ, primitive integral, constant first."""
        if self._gen is None:
            q = self._q()
            return [-q.numerator, q.denominator]
        g = self._gen.g
        if self._c == [_F(0), _F(1)]:
            return list(g)
        ab = self._gaussian_coords()
        if ab is not None and ab[1]:  # (a + b*I: x^2 - 2 a x + a^2 + b^2)
            t, n = -2 * ab[0], ab[0] * ab[0] + ab[1] * ab[1]
            d = math.lcm(t.denominator, n.denominator)
            return [int(n * d), int(t * d), d]
        cp = _charpoly(_mult_matrix(self._c, g))
        fs = _factor(_primitive(cp))
        return fs[0][0] if len(fs) == 1 else _select(fs, self._ball)

    def minpoly(self, var="x"):
        """The minimal polynomial over QQ (monic).

        EXAMPLES::

            sage: (QQbar(2).sqrt() + QQbar(3).sqrt()).minpoly()
            x^4 - 10*x^2 + 1
        """
        f = self._minpoly_coeffs()
        from _sage_poly import PolynomialRing
        return PolynomialRing(_sa().QQ, var)([_F(c, f[-1]) for c in f])

    minimal_polynomial = minpoly

    def degree(self):
        """The degree of the minimal polynomial.

        EXAMPLES::

            sage: QQbar(2).sqrt().degree()
            2
        """
        return _sa().Integer(len(self._minpoly_coeffs()) - 1)

    def conjugate(self):
        """The complex conjugate.

        EXAMPLES::

            sage: QQbar(-3).sqrt().conjugate()
            -1.732050807568878?*I
        """
        if self._is_real_gen():
            return self
        civ = _CIv(self._civ.re, -self._civ.im)
        if self._gauss:
            return self._new(self._gen, [self._c[0] if self._c else 0, -(self._c[1] if len(self._c) > 1 else 0)], civ, True)

        if self._gen.phase is not None and self._gen.g[-1] == 1:
            from _sage_nf import _more
            n = self._gen.phase.denominator
            c, D = _more()._over_denominator(self._c)
            return self._new(self._gen, [_F(a, D) for a in _more()._cyclo_fold([(-k % n, a) for k, a in enumerate(c)], n)], civ)

        # In a cyclotomic field complex conjugation sends z to 1/z.
        # Reciprocity alone does not imply |z| = 1: identify both roots
        # before substituting, keeping the result in this same field.
        g = self._gen.g
        if g == g[::-1]:
            inv = self._new(self._gen, _pinv([_F(0), _F(1)], g), None)

            def conjugate_root(d):
                x, y, r = self._gen._disk(d)
                return x, -y, r

            if _same_root(g, inv._ball, conjugate_root):
                c = []
                for a in reversed(self._c):
                    c = _padd(_pmod(_pmul(c, inv._c), g), [a])
                return self._new(self._gen, c, civ)

        def conjugated(d):
            x, y, r = self._ball(d)
            return x, -y, r
        return _from_root(self._minpoly_coeffs(), conjugated, type(self), civ)

    def _is_real_gen(self):
        return self._gen is None or self._gen.real

    def real(self):
        """The real part, an element of AA.

        EXAMPLES::

            sage: QQbar(-3).sqrt().real(), (1 + QQbar(-3).sqrt()).real()
            (0, 1)
        """
        if self._is_real_gen():
            return AlgebraicReal(self._gen, self._c, self._civ)
        if len(self._gen.g) == 3:
            _, b, a = self._gen.g
            q = self._c[0] - self._c[1] * _F(b, 2 * a)
            return AlgebraicReal(None, [q], _CIv(self._civ.re))
        r = (self + self.conjugate()) / 2
        civ = _CIv(self._civ.re)
        return AlgebraicReal(r._gen, r._c, civ) if r._is_real_gen() else _as_real(r, civ)

    real_part = real

    def imag(self):
        """The imaginary part, an element of AA.

        EXAMPLES::

            sage: QQbar(-3).sqrt().imag()
            1.732050807568878?
        """
        if self._is_real_gen():
            return AlgebraicReal(None, [0], _civ_rational(0))
        i = _gaussian(0, 1)
        r = (self - self.conjugate()) / (2 * i)
        civ = _CIv(self._civ.im)
        return AlgebraicReal(r._gen, r._c, civ) if r._is_real_gen() else _as_real(r, civ)

    imag_part = imag

    def _polar(self):
        """(radius, turns) for a rational multiple of a known root of unity."""
        if self._gen is None or self._gen.phase is None:
            return None
        phase = self._gen.phase
        # Multiplication by the generator rotates through every power,
        # including powers represented by several nonzero coefficients.
        c = self._c
        for k in range(phase.denominator):
            if not any(c[:-1]):
                t = (len(c) - 1 - k) * phase + (_F(1, 2) if c[-1] < 0 else 0)
                return abs(c[-1]), t % 1
            c = _pmod([0] + c, self._gen.g)
        return None

    def rational_argument(self):
        """Principal argument in turns, or None if it is not rational.

        EXAMPLES::

            sage: (-QQbar.zeta(5)).rational_argument()
            -3/10

        Sagebrush also recognizes the eighth turn below, for which
        Sage 10.10 returns None::

            sage: (1+QQbar.gen()).rational_argument()  # sagebrush only
            1/8
        """
        if not self:
            return None
        if self._is_real_gen():
            return _sa().QQ(0 if self > 0 else _F(1, 2))
        polar = self._polar()
        if polar is not None:
            t = polar[1]
        else:
            u = self / abs(self)
            if u._is_real_gen():
                return u.rational_argument()
            f = u._minpoly_coeffs()
            roots = _roots_of(f)
            if roots[0]._gen.phase is None:
                return None
            t = next(r._gen.phase for r in roots if r == u)
        return _sa().QQ(t - 1 if t > _F(1, 2) else t)

    def abs(self):
        """The absolute value, an element of AA.

        EXAMPLES::

            sage: QQbar(1 + I).abs()
            1.414213562373095?
        """
        if self._is_real_gen():
            return AlgebraicReal(self._gen, self._c, self._civ) if self >= 0 else AlgebraicReal(self._gen, [-x for x in self._c], -self._civ)
        polar = self._polar()
        if polar is not None:
            return AA(polar[0])
        n = self * self.conjugate()
        n = _as_real(n, None) if not n._is_real_gen() else AlgebraicReal(n._gen, n._c, n._civ)
        return n.sqrt()

    def norm(self):
        """|self|^2.

        EXAMPLES::

            sage: QQbar(1 + 2*I).norm()
            5
        """
        if self._is_real_gen():
            n = self * self
            return AlgebraicReal(n._gen, n._c, n._civ, n._gauss)
        n = self * self.conjugate()
        return _as_real(n, None) if not n._is_real_gen() else AlgebraicReal(n._gen, n._c, n._civ)

    def sqrt(self, all=False, extend=True):
        """The square root (principal branch; real for nonnegative reals), or with all=True the distinct square roots
        (one for 0). A negative element of AA has its square roots in QQbar; with extend=False it has none: refused,
        or [] with all=True, as Sage's.

        EXAMPLES::

            sage: QQbar(2).sqrt(), AA(4).sqrt(), QQbar(-4).sqrt()
            (1.414213562373095?, 2, 2*I)
            sage: AA(4).sqrt(all=True), QQbar(0).sqrt(all=True), AA(-1).sqrt(all=True, extend=False)
            ([2, -2], [0], [])
            sage: AA(-1).sqrt(extend=False)
            Traceback (most recent call last):
            ...
            ValueError: -1 is not a square in AA, being negative. Use extend = True for a square root in QQbar.
        """
        if not extend and type(self) is AlgebraicReal and self < 0:
            if all:
                return []
            raise ValueError("%s is not a square in AA, being negative. Use extend = True for a square root in QQbar." % (self,))
        r = self.nth_root(2)
        if not all:
            return r
        return [r] if not r else [r, -r]

    def nth_root(self, n, all=False):
        """The principal n-th root (for AA: the real root, when there is one); for a negative n, the reciprocal of the
        principal (-n)-th root.  With all=True (n > 0): the n roots in QQbar, the principal one times the powers of
        e^(2 pi i/n), as Sage lists them.

        EXAMPLES::

            sage: AA(2).nth_root(3), AA(-8).nth_root(3)
            (1.259921049894873?, -2)
            sage: QQbar(-1).nth_root(-2), AA(4).nth_root(-2), QQbar(1).nth_root(4, all=True)
            (-I, 1/2, [1, I, -1, -I])
            sage: QQbar(4).nth_root(QQ(3)/2)
            Traceback (most recent call last):
            ...
            TypeError: no conversion of this rational to integer
        """
        from _sage_poly import _admit_terms
        n = int(_sa().ZZ(n))
        if n == 0:
            raise ZeroDivisionError("rational division by zero")
        if all:
            if n < 0:
                raise ValueError("n (=%d) must be a positive integer" % n)
            _admit_terms(n + 1, "The polynomial for the roots")
            z = AlgebraicNumber(self._gen, list(self._c), self._civ) if type(self) is AlgebraicReal else self
            if not z:
                return [z] * n
            r, zeta = z.nth_root(n), _root_of_unity(n)
            out = [r]
            for _ in range(n - 1):
                out.append(out[-1] * zeta)
            return out
        if n < 0:
            # (one of self's own field over the root: 1/r would leave AA)
            return self if not self else self._new(None, [_F(1)], _civ_rational(_F(1))) / self.nth_root(-n)
        if self._gen is None:
            q = self._q()
            if q >= 0 or n % 2 == 1:
                a, b = _int_root(abs(q.numerator), n), _int_root(q.denominator, n)
                if a is not None and b is not None and (q >= 0 or n % 2):
                    v = _F(a, b) * (1 if q >= 0 else -1)
                    if q >= 0 or type(self) is AlgebraicReal:
                        return self._new(None, [v], _civ_rational(v))
            if q < 0 and n == 2:
                s = _rational_sqrt(-q)
                if s is not None:
                    return AlgebraicNumber(_gaussian_gen(), [0, s], None)
        f = self._minpoly_coeffs()
        degree = (len(f) - 1) * n
        _check_degree(degree, "an algebraic number")
        _admit_terms(degree + 1, "The polynomial for a root")
        h = []
        for i, c in enumerate(f):
            h += [c] + [0] * (n - 1) if i < len(f) - 1 else [c]
        real = type(self) is AlgebraicReal and (n % 2 == 1 or self >= 0)
        T = AlgebraicReal if real else AlgebraicNumber
        return _root_near(_factor(h), T, self, n)

    def is_integer(self):
        """Whether this is a rational integer.

        EXAMPLES::

            sage: AA(4).sqrt().is_integer(), AA(2).sqrt().is_integer()
            (True, False)
        """
        return self._gen is None and self._q().denominator == 1

    def is_square(self):
        """True in QQbar, where every algebraic number is a square; in AA, whether it is nonnegative.

        EXAMPLES::

            sage: QQbar(-2).is_square(), AA(-1).is_square(), AA(2).is_square()
            (True, False, True)
        """
        return type(self) is not AlgebraicReal or self >= 0


def _isolate_pair(left, right):
    """Display intervals for two rational roots of a square-free quadratic.

    Near a double root the derivative of the monic quadratic is the
    separation, so the residual at working precision can cost up to
    half the bits. Keep the exact rational values for all arithmetic.
    """
    a, b = left._q(), right._q()
    gap = b - a
    scale = min(abs(a), abs(b))
    if not scale or gap >= scale:
        return
    # Round the scale down to a power of two for dyadic subdivision.
    exponent = scale.numerator.bit_length() - scale.denominator.bit_length()
    unit = _F(2)**exponent
    if unit > scale:
        unit /= 2
    width = unit / 2**(PREC // 2)
    if gap > width:
        # Scale the residual by the inverse derivative. At a power of
        # two the spacing immediately below the lower root is halved,
        # reducing one of the three half-ulp errors for the upper root.
        ulp = unit * unit / (2**PREC * gap)
        left._isolation = _Iv._around(a, 3*ulp/2)
        right._isolation = _Iv._around(b, ulp + (ulp/4 if a == unit else ulp/2))
        return
    # Subdivide by two bits at a time. Once more than half the
    # remaining precision has been spent separating the roots, use
    # the exact rationals to refine the last few display digits.
    roundoff = scale / 2**PREC
    threshold = width * roundoff
    while width > 2 * gap:
        width /= 4
    if width**2 < threshold:
        radius = min(roundoff, gap/4)
        left._isolation = _Iv._around(a, radius)
        right._isolation = _Iv._around(b, radius)
    else:
        left._isolation = _Iv._around(a, width/4)
        right._isolation = _Iv(_rnd(a + width/2, False), _rnd(a + 2*width, True))


def _apply(op, a, b, rev):
    """a op b, or b op a when rev."""
    if rev:
        a, b = b, a
    return a + b if op == "+" else a - b if op == "-" else a * b if op == "*" else a / b if op == "/" else a ** b


def _complex_like(o):
    """Whether o is a complex number of a fixed precision."""
    return isinstance(o, complex) or type(o).__name__ in _INEXACT_COMPLEX or type(o).__name__ == "ComplexDoubleElement"


def _zero_power(e):
    """0^e in SR for a number e other than 0: 0 where the real part of e is positive, else ValueError, as in Sage."""
    r = e.real()
    if r > 0:
        return _sa().SR(0)
    if type(e).__name__ != "Expression" and r != r:
        return _sa().SR(e)  # (NaN)
    raise ValueError("power::eval(): division by zero")


def _coerced_exponent(e):
    """The number that the constant e of SR holds (4, 1/2, 1.5), else e."""
    try:
        return e.pyobject()
    except TypeError:
        return e


class AlgebraicReal(AlgebraicNumber):
    """A real algebraic number (an element of AA).

    EXAMPLES::

        sage: AA(2).sqrt() < AA(3).sqrt(), AA(2).sqrt().parent()
        (True, Algebraic Real Field)
    """
    __slots__ = ("_isolation",)

    def __repr__(self):
        # Linear square-free parts have a point interval for dyadic
        # rationals. Roots isolated together display an enclosing
        # interval even for exact nonzero integers. Keep the exact
        # value and its arithmetic interval unchanged.
        if hasattr(self, "_isolation"):
            return _str_interval(self._isolation.lo, self._isolation.hi)
        return super().__repr__()

    __str__ = __repr__

    def __round__(self, n=None):
        if n is not None and operator.index(n) != 0:
            return self._round_digits(operator.index(n))
        # the nearest integer, halves to the even one (as Sage), exactly
        if self._gen is None:
            return _sa().Integer(round(self._q()))
        return (self + AlgebraicReal(None, [_F(1, 2)], None)).floor()

    def floor(self):
        """The greatest integer at most self (real).

        EXAMPLES::

            sage: AA(2).sqrt().floor(), (-AA(2).sqrt()).floor()
            (1, -2)
            sage: QQbar(-2).sqrt().floor()
            Traceback (most recent call last):
            ...
            AttributeError: 'AlgebraicNumber' object has no attribute 'floor'
        """
        if not self._is_real():
            # (the floor of its real part was returned: floor(QQbar(-2).sqrt()) was 0, #11473)
            raise TypeError("%s is not real" % (self,))
        # from a certified ball (a float start overflowed at 10^400 and
        # stepped 10^34 times at 10^50), corrected exactly
        d = 20
        while True:
            re, _, err = self._ball(d)
            if err < _F(1, 2):
                break
            d *= 2
        f = math.floor(re)
        while AlgebraicReal(None, [f + 1], None) <= self:
            f += 1
        while AlgebraicReal(None, [f], None) > self:
            f -= 1
        return _sa().Integer(f)

    def ceil(self):
        """The least integer at least self (real).

        EXAMPLES::

            sage: AA(2).sqrt().ceil()
            2
        """
        return -((-self).floor())

    def round(self):
        """The nearest integer, a half to the even one.

        EXAMPLES::

            sage: AA(2).sqrt().round(), AA(1/2).round(), AA(3/2).round(), AA(-7/4).round()
            (1, 0, 2, -2)
        """
        return self.__round__()

    def trunc(self):
        """The integer part: rounded toward 0.

        EXAMPLES::

            sage: AA(7).sqrt().trunc(), (-AA(7).sqrt()).trunc()
            (2, -2)
        """
        return self.floor() if self >= 0 else self.ceil()

    def sign(self):
        """-1, 0 or 1.

        EXAMPLES::

            sage: AA(2).sqrt().sign(), AA(0).sign(), (1 - AA(2).sqrt()).sign()
            (1, 0, -1)
        """
        return self._cmp(AlgebraicReal(None, [], None))

    def parent(self):
        """AA.

        EXAMPLES::

            sage: AA(3).sqrt().parent()
            Algebraic Real Field
            sage: u = QQ['u'].gen()
            sage: ((u-1)*(u-1-1/2^20)).roots(AA, multiplicities=False)
            [1.0000000000000?, 1.0000009536743?]
        """
        return AA


def _int_root(n, k):
    from _sage_integer import nth_root
    if 1 < n and k >= n.bit_length():
        return None
    r, exact = nth_root(n, k, truncate_mode=True)
    return r if exact else None


def _unity_disk(phase, digits):
    """A disk of radius 10^-digits (of 1/n^2, if that is less) around e^(2 pi i phase): the other n-th roots of
    unity are 4/n away or more."""
    digits = max(digits, 2 * len(str(phase.denominator)))
    R = _sa().RealField(4 * digits + 40)  # (an ulp is less than 10^-(digits + 10))
    t = 2 * R.pi() * _sa().QQ(phase)
    return _F(t.cos().exact_rational()), _F(t.sin().exact_rational()), _F(1, 10 ** digits)


def _root_of_unity(n):
    """e^(2 pi i/n), in QQbar."""
    if n <= 2:
        return AlgebraicNumber(None, [_F(1 if n == 1 else -1)], _civ_rational(_F(1 if n == 1 else -1)))
    if n == 4:
        return _gaussian(0, 1)
    from _sage_poly import _admit_terms
    _admit_terms(n + 1, "The polynomial for a root of unity")
    if n not in (3, 4, 6):
        # (its polynomial and its place are known: no root to look for among phi(n) ones, 3 seconds for n = 101)
        from _sage_nf import _cyclotomic
        gen = _Gen([int(c) for c in _cyclotomic(n)], _unity_disk(_F(1, n), 60), 60, _F(1, n))
        return AlgebraicNumber(gen, [0, 1], gen.civ)
    z = _root_near(_factor([-1] + [0] * (n - 1) + [1]), AlgebraicNumber)
    z._gen.phase = _F(1, n)
    # Project the isolating disk onto both axes for the displayed root.
    re, im, err = z._gen.z
    z._civ = _CIv(_Iv._around(re, err), _Iv._around(im, err))
    return z


# ------------------------------------------------------------------ helpers

_GAUSS_GEN = None


def _gaussian_gen():
    global _GAUSS_GEN
    if _GAUSS_GEN is None:
        _GAUSS_GEN = _Gen([1, 0, 1], (_F(0), _F(1), _F(0)))
    return _GAUSS_GEN


def _gaussian(a, b):
    a, b = _F(a), _F(b)
    if b == 0:
        return AlgebraicNumber(None, [a], None)
    return AlgebraicNumber(_gaussian_gen(), [a, b], None, True)


def _str_gaussian(c):
    a = c[0] if c else _F(0)
    b = c[1] if len(c) > 1 else _F(0)
    if b == 1:
        s = "I"
    elif b == -1:
        s = "-I"
    else:
        s = _str_rational(b) + "*I"
    if a == 0:
        return s
    return "%s %s %s" % (s, "-" if a < 0 else "+", _str_rational(abs(a)))


def _mult_matrix(c, g):
    """The matrix of multiplication by c(z) on the basis 1, z, ..., z^(d-1)."""
    d = len(g) - 1
    rows = []
    for i in range(d):
        v = _pmod(_pmul(c, [0] * i + [1]), g)
        rows.append([v[j] if j < len(v) else _F(0) for j in range(d)])
    # rows[i] = coordinates of c z^i; the matrix acting on columns is the transpose
    return [[rows[j][i] for j in range(d)] for i in range(d)]


def _charpoly(m):
    from _sagebrush_lib import linalg
    return [_F(x) for x in linalg.charpoly(m)]


def _companion(f):
    """Companion matrix of the integer polynomial f (constant first)."""
    d = len(f) - 1
    lc = _F(f[-1])
    m = [[_F(0)] * d for _ in range(d)]
    for i in range(1, d):
        m[i][i - 1] = _F(1)
    for i in range(d):
        m[i][d - 1] = -_F(f[i]) / lc
    return m


def _kron(a, b):
    n, m = len(a), len(b)
    return [[a[i // m][j // m] * b[i % m][j % m] for j in range(n * m)] for i in range(n * m)]


def _eye(n):
    return [[_F(int(i == j)) for j in range(n)] for i in range(n)]


def _select(fs, ball):
    """The irreducible factor vanishing at the enclosed number."""
    # The characteristic polynomial annihilates the number, so some
    # factor has it as a root. Its disk MUST meet a disk of that factor:
    # both contain the root. Thus one surviving factor proves the choice.
    # Multiplicities don't matter: _factor lists each irreducible once.
    # Likewise _identify requires just one surviving disk of that factor.
    for digits in (30, 60, 120, 250, 500):
        a = ball(digits)
        if a is None:
            continue
        hits = [f for f, _ in fs if any(_meets(a, r) for r in _roots(f, digits))]
        if len(hits) == 1:
            return hits[0]
    raise ArithmeticError("could not identify the minimal polynomial")


def _from_root(f, ball, T=AlgebraicNumber, civ=None, combined=False):
    """The root of the irreducible f enclosed by ball(d)."""
    if len(f) == 2:
        q = _F(-f[0], f[1])
        return T(None, [q], civ if civ is not None else _civ_rational(q))
    (z,), d = _identify(f, ball)
    gen = _Gen(f, z, d)
    gen.combined = combined
    return T(gen, [0, 1], civ if civ is not None else gen.civ)


def _heap_units(x, seen):
    """The heap the algebraic number x takes in a matrix, in the units of
    _sage_ffmat's budget (bytes, with an operation's working copies): its
    own coordinates, and its field's generator when no earlier entry (ids in
    seen, updated) shares it.  Measured in a 96 MiB heap as the largest n x
    n matrix whose entries were built and added to themselves (Oct 16 2026):
    a rational 890, an element of a shared field 1440, an element with a
    root of its own 2290 (degree 2) to 3250 (degrees 3 to 6), and one of a
    field _combine made for numbers of different fields 8250 (degree 4) to
    9300 (degree 6)."""
    # (twice the measured figures: they are where a 96 MiB heap was already
    # spending most of its time in garbage collection, and a build refused
    # at 1/4 of a 64 MiB heap by them still ran it out once, the correctness review's report
    # on addca792; the runtime's own memory does not shrink with the heap)
    u = 680 + 1100 * max(1, len(x._c))
    g = x._gen
    if g is not None and id(g) not in seen:
        seen.add(id(g))
        d = len(g.g) - 1
        if g.combined:
            u += max(16000, 2800 * d)
        else:
            u += 1700 if d <= 2 else 3620 + 300 * max(0, d - 6)
    return u


def _mul_ball(a, b):
    x, y, r = a
    u, v, s = b
    # Bound both linear perturbations and their product by the triangle inequality.
    return x * u - y * v, x * v + y * u, (abs(x) + abs(y)) * s + (abs(u) + abs(v) + s) * r


def _power_ball(z, n):
    if n == 1:
        return z
    w = _power_ball(_mul_ball(z, z), n // 2)
    return _mul_ball(w, z) if n % 2 else w


def _root_near(fs, T, a=None, n=None):
    """The principal n-th root of a, or exp(2 pi i/n) for x^n - 1."""
    d = 40
    while d <= 6000:
        candidates = []
        target = a._ball(d) if a is not None else None
        for f, _ in fs:
            rs, prec = _separated_roots(f, d)
            for z in rs:
                if target is None:
                    if z[1] <= 0:
                        continue
                elif not _meets(_power_ball(z, n), target):
                    continue
                candidates.append((f, z, prec))
        # f_min(x^n) includes all n distinct n-th roots of nonzero a.
        # None can be discarded by the intersection test. Exactly n
        # survivors therefore certify the whole fibre, even if the roots
        # of other conjugates were very close. All have the same modulus.
        if target is None or len(candidates) == n:
            if T is AlgebraicReal:
                # The real odd root, or the positive even root.
                candidates = [c for c in candidates if not c[1][1] and (n % 2 or c[1][0] > c[1][2])]
            elif target is not None and abs(target[1]) <= target[2] and a._is_real():
                # At the negative real cut take the upper of the tied pair.
                candidates = [c for c in candidates if c[1][1] >= 0]
            # Smallest absolute argument = largest real part. For unity
            # we took only the open upper half-plane, hence argument 2 pi/n.
            if candidates:
                candidates.sort(key=lambda c: c[1][0])
                f, z, prec = candidates.pop()
                if all(z[0] - z[2] > w[0] + w[2] for _, w, _ in candidates):
                    if len(f) == 2:
                        return T(None, [z[0]], _civ_rational(z[0]))
                    gen = _Gen(f, z, prec)
                    return T(gen, [0, 1], gen.civ)
        d *= 2
    raise ArithmeticError("could not identify the principal root")


# The largest degree a conversion may build, or None for no cap: QQ[a] sets
# it while converting a (the hardening review's HARD-EC1-1: nested radicals double the
# degree at each level, and degree 32 took 8 s and 250 MB).
_degree_cap = None


def _check_degree(d, what):
    if _degree_cap is not None and d > _degree_cap:
        raise NotImplementedError("%s of degree up to %d (more than %d) is not available in sagebrush yet" % (what, d, _degree_cap))


_meter = None  # (_sage_eigen.closed_echelon's function that is told the size of each step below)


def _combine(a, b, op, T, civ):
    """a op b for elements of different fields: the minimal polynomial is a
    factor of the characteristic polynomial of a Kronecker combination."""
    fa, fb = a._minpoly_coeffs(), b._minpoly_coeffs()
    # (checked before the Kronecker matrix is built)
    _check_degree((len(fa) - 1) * (len(fb) - 1), "an algebraic number")
    if _meter is not None:
        _meter((len(fa) - 1) * (len(fb) - 1))
    if op == "/":
        fb = list(reversed(fb))  # the minimal polynomial of 1/b
    A, B = _companion(fa), _companion(fb)
    if op in "+-":
        if op == "-":
            B = [[-x for x in r] for r in B]
        M = [[x + y for x, y in zip(r, s)] for r, s in zip(_kron(A, _eye(len(B))), _kron(_eye(len(A)), B))]
    else:
        M = _kron(A, B)
    cp = _primitive(_charpoly(M))
    fs = _factor(cp)

    def ball(digits):
        x, y, r = a._ball(digits)
        u, v, s = b._ball(digits)
        if op == "+":
            return x + u, y + v, r + s
        if op == "-":
            return x - u, y - v, r + s
        if op == "/":
            # |1/b - 1/c| <= s / (|c| (|c|-s)) for centre c = u+iv.
            m = max(abs(u), abs(v))
            if m <= s:
                return None  # refine before inverting
            norm = u * u + v * v
            u, v, s = u / norm, -v / norm, s / (m * (m - s))
        return _mul_ball((x, y, r), (u, v, s))

    f = fs[0][0] if len(fs) == 1 else _select(fs, ball)
    return _from_root(f, ball, T, civ, combined=True)


def _same_root(f, a, b):
    """Compare two roots of f in a common set of isolating disks."""
    (za, zb), _ = _identify(f, a, b)
    return za == zb


def _as_real(r, civ):
    """r (known to be real) as an element of AA."""
    return _from_root(r._minpoly_coeffs(), r._ball, AlgebraicReal, civ)


def _same_gen_elements(rows):
    return rows


# ------------------------------------------------------------------ conversion

_INEXACT_REAL = ("RealNumberMP", "RealNumber", "_RealLiteral", "_RealLiteralMP", "RealDoubleElement")
_INEXACT_COMPLEX = ("ComplexNumberMP", "ComplexNumber", "ComplexDoubleElement")


def _rational_parts(x):
    """(re, im) for an algebraic number x with rational parts, else None."""
    if x._gen is None:
        return x._q(), _F(0)
    parts = [y if isinstance(y, AlgebraicNumber) else _convert(y) for y in (x.real(), x.imag())]
    return tuple(y._q() for y in parts) if all(y._gen is None for y in parts) else None


def _equals_dyadic(q, c):
    """Whether the rational q is the binary value of the real c (a float or an element of RR, ...), exactly."""
    from math import isfinite
    if isinstance(c, float) and type(c).__name__ not in _INEXACT_REAL or type(c).__name__ == "RealDoubleElement":
        return isfinite(float(c)) and _F(float(c)) == q
    if c.is_infinity() or c.is_NaN():
        return False
    if q.denominator & (q.denominator - 1):
        return False
    # (by size first: the exact value of RR(2)^(10^9) has 10^9 bits)
    k = q.numerator.bit_length() + q.denominator.bit_length() + 2
    if c == 0:
        return q == 0
    if abs(c) > 2 ** k or abs(c) * 2 ** k < 1:
        return False
    return _F(c.exact_rational()) == q


def equals_inexact(x, c):
    """Whether the algebraic number x and c, a number of RR, CC, RDF, CDF, ... or a
    Python float or complex, are the same number: c's exact binary value, as Sage
    compares constants over AA and QQbar with those over an inexact field.

    EXAMPLES::

        sage: from _sage_qqbar import equals_inexact  # sagebrush only
        sage: equals_inexact(AA(1/4), RR(1/4)), equals_inexact(AA(1/3), RR(1/3)), equals_inexact(QQbar(I), CC(I))  # sagebrush only
        (True, False, True)
    """
    parts = _rational_parts(x)
    if parts is None:
        return False
    t = type(c).__name__
    if isinstance(c, complex) and t not in _INEXACT_COMPLEX:
        re, im = c.real, c.imag
    elif t in _INEXACT_COMPLEX or t == "ComplexDoubleElement":
        re, im = c.real(), c.imag()
    else:
        re, im = c, 0.0
    return _equals_dyadic(parts[0], re) and _equals_dyadic(parts[1], im)


def _power_box(a, q, bits):
    """An enclosure of the principal dyadic power, or None to refine."""
    from _sage_real import RealIntervalField
    from _sage_matrix import _allocation_allowance, _check_allocation
    I = RealIntervalField(bits)

    def sqrt_end(x, up):
        # Scale by an even power of two. Integer square root of the
        # quotient rounded down gives the exact lower endpoint.
        if x <= 0:
            return _F(0)
        shift = bits - (x.numerator.bit_length() - x.denominator.bit_length()) // 2
        t = x * _F(4) ** shift
        m = math.isqrt(t.numerator // t.denominator)
        if up and m*m*t.denominator != t.numerator:
            m += 1
        return m * _F(2) ** -shift

    def sqrt(x):
        return I._mk(sqrt_end(x._lo, False), sqrt_end(x._hi, True))

    def mul(u, v):
        x, y = u
        r, s = v
        # Real interval endpoints are stored as fractions, including
        # the entire exponent. Allow for the products before allocating.
        size = max(t.numerator.bit_length() + t.denominator.bit_length()
                   for w in (x, y, r, s) for t in (w._lo, w._hi))
        _check_allocation("Dyadic power", 16 * size, _allocation_allowance(), "one enclosure")
        return x*r - y*s, x*s + y*r

    r, s, err = a._ball(bits // 3 + 5)
    x = I._mk(r-err, r+err)
    y = I(0) if a._is_real() else I._mk(s-err, s+err)
    if y.contains_zero() and (y._hi != y._lo or x.contains_zero()):
        return None
    for _ in range(q.denominator.bit_length() - 1):
        # First root fixes the side of the cut. Later roots remain
        # in the same half plane. Avoid subtracting close magnitudes.
        if y._lo == y._hi == 0:
            if x._hi < 0:
                x, y = I(0), sqrt(-x)
            else:
                x = sqrt(x)
        else:
            norm = sqrt(x*x + y*y)
            if x._lo >= 0:
                x = sqrt((norm+x)/2)
                if x.contains_zero():
                    return None
                y = y/(2*x)
            else:
                y = sqrt((norm-x)/2) * (-1 if y._hi < 0 else 1)
                x = sqrt((norm+x)/2)
    if q < 0:
        d = x*x + y*y
        if d.contains_zero():
            return None
        x, y = x/d, -y/d
    u, v = (I(1), I(0)), (x, y)
    n = abs(q.numerator)
    while n:
        if n & 1:
            u = mul(u, v)
        n >>= 1
        if n:
            v = mul(v, v)
    return u


def _round_power(a, q, P):
    """The principal a^q (a a nonzero algebraic number, q a dyadic rational) correctly rounded in P (each part of a
    complex P), with P's overflow and underflow.  A small power by an enclosure of the whole power (_power_box); any
    other by exp(q log a) with the binary exponent kept apart (_round_power_log), at a cost that grows with the bits
    of q and P's precision, never with the size of q.

    EXAMPLES::

        sage: AA(2)^RR(1e18), AA(1/2)^RDF(-1e9), QQbar(I)^RR(1e18), AA(4)^RR(10^6 + 0.5)  # sagebrush only
        (1.63583273508510e301029995663981195, +infinity, 1.00000000000000, 1.96045987541391e602060)
        sage: (QQbar(1 + I)^RDF(1e9)).parent(), AA(2).sqrt()^RR(2^60), RealField(10)(AA(3)^RR(1e9))
        (Complex Double Field, 2.41969581976150e173531977766354910, 5.2e477121254)
    """
    n = abs(q.numerator)
    if n <= 64:
        # (|log2 |a|| <= bits, from bit lengths only: of a rational a, or of the ends of a's cached display interval,
        # which bound |a| above and, for an interval clear of 0, below)
        if a._gen is None:
            x = a._q()
            bits = abs(x.numerator.bit_length() - x.denominator.bit_length()) + 1
        else:
            c = a._civ
            ivs = [iv for iv in (c.re, c.im) if not iv.lo <= 0 <= iv.hi]
            ends = [x for iv in (c.re, c.im) for x in (iv.lo, iv.hi) if x] + [min(abs(iv.lo), abs(iv.hi)) for iv in ivs]
            bits = max(abs(x.numerator.bit_length() - x.denominator.bit_length()) for x in ends) + 2 if ivs else None
        if bits is not None and n * bits <= 64 * q.denominator:
            return _round_power_box(a, q, P)
    return _round_power_log(a, q, P)


def _fr(x):
    """The exact value of a finite RealNumberMP, a Fraction."""
    return _F(x._m) * _F(2) ** x._e if x._m else _F(0)


def _abs_root_form(a):
    """(r, D) with |a| = r^(1/D), r > 0 rational, when |a| has such a form (D its degree), else None.  If |a|^n is
    rational for some n, so is |a|^d for the least such d, and x^d - |a|^d is then irreducible (Vahlen-Capelli: Lang,
    Algebra VI.9.1; neither |a|^d is a p-th power for p | d, as |a|^(d/p) would be rational, nor of the form -4b^4,
    being positive), so it is the minimal polynomial of |a|."""
    if a._is_rational():
        return abs(a._q()), 1
    f = a.abs()._minpoly_coeffs()
    return None if any(f[1:-1]) else (_F(-f[0], f[-1]), len(f) - 1)


def _unity_turn(a):
    """s with a/|a| = e^(i pi s) exactly, s rational in (-1, 1], when a/|a| is a root of unity, else None: then
    a/conj(a) = e^(2 pi i s) is one, of order m with phi(m) its degree (m <= 2 deg^2, as phi(m) >= sqrt(m/2)), and s is
    the multiple of 1/m nearest the angle of a ball, certified within 1/(4m)."""
    from _sage_nf import _cyclotomic
    from _sage_integer import euler_phi
    u = a / a.conjugate()
    f = u._minpoly_coeffs()
    d = len(f) - 1
    m = next((m for m in range(1, 2 * d * d + 3) if int(euler_phi(m)) == d and [int(c) for c in _cyclotomic(m)] == [int(c) for c in f]), None)
    if m is None:
        return None
    t, e = _angle(a, 8 * m.bit_length() + 40)
    i = round(t * m)
    if abs(t * m - i) + e * m >= _F(1, 4):
        return None
    return _F(i, m) if i != -m else _F(1)


def _angle(a, G):
    """(t, e): the angle of a over pi within e, from a ball with relative radius 2^-G."""
    from _sage_real import RealField_
    d = int(G * 0.302) + 10
    while True:
        re, im, err = a._ball(d)
        if (re * re + im * im) >= (err * err) * _F(4) ** G and (re > 0 or abs(im) > err):
            break
        d *= 2
    R = RealField_(G + 8)
    pi0 = _fr(R.pi())
    th, eth = _arg(re, im, R, pi0)
    eth += 2 * _F(1, 2 ** G)
    return th / pi0, (eth + abs(th) * _F(1, 2 ** (G + 6))) / 3


def _arg(re, im, R, pi0):
    """(theta0, e): the principal angle of re + im I (re > 0 or im != 0) within e, by R's arctangent (correctly
    rounded): the conversion of t moves the arctangent by |t| 2^-H at most (its derivative is at most 1), its rounding
    by |A| 2^-H, and pi0 (pi rounded to H bits) is within 4 2^-H of pi."""
    u = _F(1, 2 ** R._prec)
    if abs(im) <= abs(re):
        t = im / re
        A = _fr(R(t).arctan())
        th = A if re > 0 else A + pi0 if im >= 0 else A - pi0
        return th, u * (abs(t) + abs(A) + (0 if re > 0 else 4))
    t = re / im
    A = _fr(R(t).arctan())
    return (pi0 if im > 0 else -pi0) / 2 - A, u * (abs(t) + abs(A) + 2)


def _round_power_log(a, q, P):
    """a^q = 2^E M (cos phi + i sin phi), E an integer, M and phi from a ball of a at working precision W, each with
    a rigorous bound on its error; accepted when both ends of every part round alike (Ziv's strategy: Muller,
    Elementary Functions, 3rd ed., section 12.3), else W doubles.

    The loop ends for every a and q.  The intervals shrink to the exact parts, so only a part that is 0 or a rounding
    boundary (a number of p + 1 bits, or a power of 2 at the ends of the range) can stay open for ever.  From the third
    pass on every open part is decided by itself:
    - a/|a| = e^(i pi s), s rational (a real, a root of a rational, a rational times a root of unity, (1 + I)^n):
      the angle is exact, a part that is 0 is seen as such, and _power_part tells whether another one is a boundary;
    - any other a: q arg(a)/pi is irrational, no part is 0, and _generic_part tells whether it is a boundary.
    The answer is the exact value (the part is done), "later" (its interval still holds 0, which it is not, or is still
    wider than a quarter of the spacing of the boundaries: ended by shrinking), or False: the part is not the only
    boundary its interval may hold, so it is none, and shrinking ends it.  None (it may be one) ends the loop at once,
    by the exact power."""
    from _sage_real import RealField_, RealNumberMP, _round_q, _rr53
    sa = _sa()
    p = int(P.precision())
    complex_result = P is sa.CDF or type(P).__name__.startswith("Complex")
    double = P is sa.RDF or P is sa.CDF
    if double:
        R = None
    elif P is sa.RR or (complex_result and p == 53):
        R = _rr53()
    else:
        R = RealField_(p) if complex_result else P

    def rounded(v, E):
        # v 2^E rounded in P (v a Fraction): a double, or a RealNumberMP of R
        if not v:
            return 0.0 if double else RealNumberMP(R, 0, 0)
        if double:
            b = v.numerator.bit_length() - v.denominator.bit_length() + E
            if b > 1026:
                return math.copysign(math.inf, v)
            if b < -1078:
                return math.copysign(0.0, v)
            return _double(v * _F(2) ** E)
        m, e = _round_q(v.numerator, v.denominator, p, R._rnd, E)
        return RealNumberMP(R, m, e)

    def key(x):
        return x if double else (x._m, x._e, x._special)

    n, k = q.numerator, q.denominator
    nb = abs(n).bit_length()
    real = a._is_real()
    d = 20
    while True:
        re, im, err = a._ball(d)
        if real and abs(re) > err or not real and (re > err or abs(im) > err):
            break
        d *= 2
    # the angle of a over pi, exactly where known (a real), else None
    turn = (_F(0) if re > 0 else _F(1)) if real else None
    exact = {}      # part index -> its exact value (v, E), v 2^E
    plain = set()   # parts shown not to be a rounding boundary
    turned = False  # (whether _unity_turn was asked)
    W = p + 24
    rounds = 0
    while True:
        G = W + nb + 16
        d = int(G * 0.302) + 10
        while True:
            re, im, err = a._ball(d)
            m2 = re * re + im * im
            if m2 >= (err * err) * _F(4) ** G and (re > 0 or abs(im) > err or real):
                break
            d *= 2
        eps = _F(1, 2 ** G) if err else _F(0)
        # ln|a| = ln(m2)/2 + eta, |eta| <= 2 eps
        if m2 == 1 and not err:
            L0, eL = _F(0), _F(0)
        else:
            H = G + 8 + max(1, m2.numerator.bit_length() - m2.denominator.bit_length()).bit_length()
            lm = _fr(RealField_(H)(m2).log())
            L0, eL = lm / 2, 2 * eps + _F(1, 2 ** H) * (1 + abs(lm))
        X0, eX = q * L0, abs(q) * eL
        if X0 or eX:
            H2 = G + 8 + abs(int(X0)).bit_length()
            R2 = RealField_(H2)
            C0 = _fr(R2(2).log())
            E = math.floor(X0 / C0)
            f0 = X0 - E * C0
            ef = eX + abs(E) * C0 * _F(1, 2 ** H2)
            H = G + 8
            M0 = _fr(RealField_(H)(f0).exp())
            rho = ef + _F(3, 2 ** H)
            if rho > _F(1, 4):
                W *= 2
                continue
            Mlo, Mhi = M0 * (1 - rho), M0 * (1 + 2 * rho)
        else:
            E, Mlo, Mhi = 0, _F(1), _F(1)
        # the angle phi in (-pi, pi]: from the turn s (phi = pi (q s mod 2)) or from the ball
        H = G + 8
        RH = RealField_(H)
        if turn is not None:
            sg = (q * turn) % 2
            if sg > 1:
                sg -= 2
            special = {0: (1, 0), 1: (-1, 0), _F(1, 2): (0, 1), _F(-1, 2): (0, -1)}.get(sg)
            if special is None:
                phi0, ephi = sg * _fr(RH.pi()), abs(sg) * _F(4, 2 ** H)
        else:
            special = None
            pi0 = _fr(RH.pi())
            th, eth = _arg(re, im, RH, pi0)
            eth += 2 * eps
            Phi0, ePhi = q * th, abs(q) * eth
            H3 = G + 8 + abs(int(Phi0)).bit_length()
            pi3 = _fr(RealField_(H3).pi())
            j = round(Phi0 / (2 * pi3))
            phi0 = Phi0 - 2 * j * pi3
            ephi = ePhi + 2 * abs(j) * pi3 * _F(1, 2 ** H3)
        if special is not None:
            cs = [(_F(special[0]), _F(0)), (_F(special[1]), _F(0))]
        else:
            # (the conversion of phi0 moves it by |phi0| 2^-H, the rounding of cos and sin is |value| 2^-H at most)
            x = RH(phi0)
            c0, s0 = _fr(x.cos()), _fr(x.sin())
            u = _F(1, 2 ** H)
            cs = [(c0, ephi + u * (abs(phi0) + abs(c0))), (s0, ephi + u * (abs(phi0) + abs(s0)))]
        out, done = [], True
        parts = 2 if complex_result or turn is None or special is None or special[1] else 1
        for i in range(parts):
            c0, ec = cs[i]
            if i in exact:
                out.append(rounded(*exact[i]))
                continue
            if c0 == 0 and ec == 0:
                out.append(rounded(_F(0), 0))
                continue
            corners = [Mlo * (c0 - ec), Mlo * (c0 + ec), Mhi * (c0 - ec), Mhi * (c0 + ec)]
            lo, hi = min(corners), max(corners)
            if lo > 0 or hi < 0:
                x1, x2 = rounded(lo, E), rounded(hi, E)
                if key(x1) == key(x2):
                    out.append(x1)
                    continue
            done = False
            if rounds >= 2 and i not in plain:
                if turn is None and not turned:
                    turned, turn = True, _unity_turn(a)
                    if turn is not None:
                        break  # (once more, with the exact angle)
                v = _power_part(a, q, i, turn, lo, hi, E, p)
                if v is None:
                    return _round_power_exact(a, q, P)
                if v is False:
                    plain.add(i)
                elif v != "later":
                    exact[i] = v
                    out.append(rounded(*v))
                    continue
            out.append(None)
        if done or len(out) == parts and None not in out:
            break
        W *= 2
        rounds += 1
    if len(out) == 1:
        out.append(0.0 if double else RealNumberMP(R, 0, 0))
    if double:
        return P(out[0], out[1]) if complex_result else P(out[0])
    conv = sa.RR if R is _rr53() else (lambda x: x)
    return P(conv(out[0]), conv(out[1])) if complex_result else conv(out[0])


def _power_part(a, q, i, turn, lo, hi, E, p):
    """Whether part i (0 real, 1 imaginary) of a^q, in [lo, hi] 2^E and not 0, is a rounding boundary: its exact value
    (v, e) for v 2^e, False (it is none), "later" (a narrower interval is needed), or None (the exact power decides).

    Once the interval is narrower than a quarter of their spacing, the only boundary c it may hold is the (p+1)-bit
    number nearest its centre.  With the turn s of a, the part is u^q cos(pi t), u = |a|, t = q s (- 1/2) of
    denominator b; let k2 = cos(pi t)^2, of degree phi(b)/2 (b > 2), whose conjugates are distinct and positive.
    - u = r^(1/D), r rational: if the part is c, a power of k2 is rational, so all conjugates of k2 are equal and k2 is
      1, 1/4, 1/2 or 3/4 (Niven); then c is the part exactly when (c^2/k2)^(D 2^k) = r^(2n), by _pow_eq (unique
      factorization, roots no larger than the operands).
    - Else no power of u is rational.  If the part is c, u^(2n) = (c^2/k2)^(2^k), so k2 is irrational and its degree is
      at most u's; and taking conjugates, |u'/u''|^|q| <= b for all conjugates u', u'' of u, as 1/b <= |cos| <= 1.
      Not all |u'| are equal (their product is rational), so this leaves finitely many q for each a: None."""
    from _sage_real import _round_q, _odd2, _pow_eq
    from _sage_integer import euler_phi
    if lo <= 0 <= hi:
        return "later"
    centre = (lo + hi) / 2
    cm, ce = _round_q(abs(centre).numerator, abs(centre).denominator, p + 1, "RNDN")
    if 4 * (hi - lo) >= _F(2) ** ce:
        return "later"
    ce += E
    if turn is None:
        return _generic_part(a, q, i, cm if centre > 0 else -cm, ce)
    b = (q * turn - _F(i, 2)).denominator
    k2 = {1: _F(1), 3: _F(1, 4), 4: _F(1, 2), 6: _F(3, 4)}.get(b)
    form = _abs_root_form(a)
    if form is not None:
        r, D = form
        if k2 is None or not _pow_eq(_odd2(cm * cm * k2.denominator, k2.numerator, 2 * ce), D * q.denominator,
                                     _odd2(r.numerator, r.denominator), 2 * q.numerator):
            return False
        return _F(cm if centre > 0 else -cm), ce
    f = a.abs()._minpoly_coeffs()
    D = len(f) - 1
    if k2 is not None or b > 8 * D * D or int(euler_phi(b)) > 2 * D:  # (phi(b) >= sqrt(b/2))
        return False
    d = 40
    while True:
        sizes = [(x * x + y * y, 2 * e * (abs(x) + abs(y) + e)) for x, y, e in _roots(f, d)]
        top, low = max(m - e for m, e in sizes), min(m + e for m, e in sizes)
        if top > low:
            break
        d *= 2
    # ((top/low)^(|q|/2) > b is certain when |q|/2 (1 - low/top) > log2 b, as ln x >= 1 - 1/x)
    return False if abs(q) * (1 - low / top) > 2 * b.bit_length() else None


def _generic_part(a, q, i, cm, ce):
    """Whether part i of z = a^q may be c = cm 2^ce, for a/|a| not a root of unity: False when it is not, else None.

    q = n/2^k.  If the part is c, z lies in L = QQ(a, conj(a), I): an automorphism over L takes z to w z and conj(z) to
    w' conj(z), w and w' roots of unity, and keeps z + conj(z) = 2c (z - conj(z) = 2Ic), so |w - 1| = |w' - 1|; w' = w
    or conj(w) with w != 1 would make z/conj(z) a root of unity.  With n u + 2^k v = 1 the principal 2^k-th root
    z^u a^v of a is in L too, and so are the principal 2^j-th roots before it: their degree is at most 2 d (d - 1), d
    that of a.  Finitely many numbers of L have a height below a's, so for a large k a root leaves L: at most a few
    square roots are taken.
    Then z = b^n, b of minimal polynomial f.  With M the companion matrix of f modulo a prime l that divides neither end
    of f, h the characteristic polynomial of M^n (roots x^n, x those of f) shares a root with h(2c - T) (or, w^2 = -1
    mod l, with h(T - 2wc)) when the part is c.  So a gcd of 1 disproves it, at log2 |n| products."""
    from _sage_matrix import matrix
    from _sage_ff import GF
    d = len(a._minpoly_coeffs()) - 1
    b, k = AlgebraicNumber(a._gen, list(a._c), a._civ), q.denominator
    while k > 1:
        b, k = b.nth_root(2), k // 2
        if len(b._minpoly_coeffs()) - 1 > 2 * d * (d - 1):
            return False
    f, n = b._minpoly_coeffs(), q.numerator
    if n < 0:
        f, n = f[::-1], -n
    for l in (2 ** 61 - 259, 2 ** 61 - 283, 2 ** 61 - 339):  # (primes = 5 mod 8: 2 is no square, w = 2^((l-1)/4))
        if f[0] % l and f[-1] % l:
            K = GF(l)
            top, m = pow(f[-1], -1, l), len(f) - 1
            M = matrix(K, m, m, lambda x, y: -f[x] * top % l if y == m - 1 else int(x == y + 1))
            h = (M ** n).charpoly("T")
            T, c = h.parent().gen(), 2 * cm * pow(2, ce % (l - 1), l) % l
            g = h(T - c * pow(2, (l - 1) // 4, l) % l) if i else h(c - T)
            if h.gcd(g).degree() == 0:
                return False
    return None


def _round_power_exact(a, q, P):
    """The exact power, rounded: only where _power_part leaves it to decide whether a part is a rounding boundary."""
    from _sage_real import RealField
    from _sage_logforms import _power_budget
    sa = _sa()
    p = int(P.precision())
    complex_result = P is sa.CDF or type(P).__name__.startswith("Complex")
    rnd = _double if P is sa.RDF or P is sa.CDF else RealField(p) if complex_result else P
    root = a.nth_root(q.denominator)
    _power_budget(root, q.numerator)
    exact = root ** q.numerator
    re, im = exact._rounded(rnd, p)
    return P(rnd(re), rnd(im)) if complex_result else P(rnd(re))


def _round_power_box(a, q, P):
    """a^q by an enclosure that holds the whole power (its size grows with |q log a|: small powers only); a power still
    open at four times the first precision (a part may be 0 or a rounding boundary) goes to _round_power_log, which ends."""
    # rewritten from public sources: IEEE 754-2019 §§4.3, 5.4, Lang V §§1–3
    from _sage_real import RealField
    sa = _sa()
    p = int(P.precision())
    complex_result = P is sa.CDF or type(P).__name__.startswith("Complex")
    rnd = _double if P is sa.RDF or P is sa.CDF else RealField(p) if complex_result else P
    bits = start = p + abs(q.numerator).bit_length() + 16
    while True:
        box = _power_box(a, q, bits)
        if box is not None:
            if all(rnd(w._lo) == rnd(w._hi) and (w._lo >= 0 or w._hi < 0) for w in box):
                re, im = [rnd(w._lo) for w in box]
                return P(re, im) if complex_result else P(re)
        if bits >= 4 * start:
            return _round_power_log(a, q, P)
        bits *= 2


def _exact_of_inexact(o):
    def coordinate(x):
        if hasattr(x, "exact_rational"):
            if x.is_NaN() or x.is_infinity():
                return None
            return _F(x.exact_rational())
        return _F(float(x)) if math.isfinite(float(x)) else None

    if _complex_like(o):
        x, y = o.real, o.imag
        a = coordinate(x() if callable(x) else x)
        b = coordinate(y() if callable(y) else y)
        return False if a is None or b is None else _gaussian(a, b)
    if isinstance(o, float) or type(o).__name__ in _INEXACT_REAL:
        q = coordinate(o)
        return False if q is None else AlgebraicReal(None, [q], None)
    return None


def _convert(x):
    """An AlgebraicNumber from x (int, rational, algebraic number, exact
    symbolic expression)."""
    if isinstance(x, AlgebraicNumber):
        return x
    if isinstance(x, bool):
        x = int(x)
    if isinstance(x, int):
        return AlgebraicNumber(None, [x], None)
    if isinstance(x, _F):
        return AlgebraicNumber(None, [x], None)
    if type(x).__name__ in ("Rational", "Integer"):
        return AlgebraicNumber(None, [_F(x)], None)
    if isinstance(x, float):
        raise TypeError("Illegal initializer for algebraic number")
    import _sage_nf
    if isinstance(x, _sage_nf.NumberFieldElement):
        return _from_nf_element(x)
    s = getattr(x, "_s", None)
    if s is not None:
        return _from_expr(x)
    raise TypeError("Illegal initializer for algebraic number")


def _symbolic_value(expr):
    """An exact algebraic image, or None for known exclusions only."""
    try:
        return _from_expr(expr)
    except (TypeError, ValueError):
        if expr._s in ("cp", "ce", "c+", "c-", "cu") or expr.is_numeric():
            return None
        if _transcendental(expr):
            return None
        raise NotImplementedError("Cannot decide if this constant is algebraic. Give an exact radical or root of unity.") from None


def _transcendental(expr):
    """Certify one transcendental operand with algebraic companions."""
    from _sage_expr import Expression
    if expr._s in ("cp", "ce"):
        return True
    op = expr._op()
    if op[0] in ("fun:log", "fun:sin", "fun:cos") and len(op) == 2 and op[1].startswith("n"):
        q = _F(op[1][1:-1])
        return bool(q and (op[0] != "fun:log" or q > 0 and q != 1))
    if op[0] == "pow" and op[2].startswith("n"):
        return bool(_F(op[2][1:-1])) and _transcendental(Expression(op[1]))
    if op[0] not in ("mul", "add"):
        return False
    found = False
    for part in op[1:]:
        term = Expression(part)
        if _transcendental(term):
            if found:
                return False
            found = True
        else:
            try:
                value = _from_expr(term)
            except (TypeError, ValueError):
                return False
            if op[0] == "mul" and not value:
                return False
    return found


def _turns(e):
    """q with 0 <= q < 1 for e = e^(2*pi*I*q), written as a power of e (e^(2/7*I*pi)); None for any other e."""
    import _sage_expr
    op = e._op()
    if op[0] != "pow" or op[1] != "ce":
        return None
    q = _sage_expr.Expression(op[2]) / (_sage_expr.I * _sage_expr.pi)
    return _F(q.pyobject()) / 2 % 1 if q._s.startswith("n") else None


def _from_expr(e, real_radicals=False):
    s = e._s
    if hasattr(s, "atoms") and s in s.atoms:
        return s.atoms[s]
    if s.startswith("n"):
        num, den = s[1:].rstrip(";").split("/")
        return AlgebraicNumber(None, [_F(int(num), int(den))], None)
    op = e._op()
    tag = op[0]
    import _sage_expr
    args = [_sage_expr.Expression(t) for t in op[1:]]
    convert = lambda a: _from_expr(a, real_radicals)
    if tag == "complex":
        body = s[1:].split(";")
        re, im = _F(body[0]), _F(body[1])
        return _gaussian(re, im)
    if tag == "add":
        r = convert(args[0])
        for a in args[1:]:
            r = r + convert(a)
        return r
    if tag == "mul":
        r = convert(args[0])
        for a in args[1:]:
            r = r * convert(a)
        return r
    if tag == "pow":
        q = _turns(e)
        if q is not None:
            return _root_of_unity(q.denominator) ** (q.numerator % q.denominator)
        b, x = convert(args[0]), convert(args[1])
        if not x._is_rational():
            raise TypeError("Illegal initializer for algebraic number")
        q = x._q()
        if q.denominator == 1:
            return b ** int(q)
        if real_radicals and q.denominator % 2 and b._is_real():
            b = AA(b)
        elif not real_radicals and type(b) is AlgebraicReal and b < 0:
            b = AlgebraicNumber(b._gen, list(b._c), b._civ)  # (a power in SR is the principal one)
        return b ** q
    if tag == "neg":
        return -convert(args[0])
    if tag == "fun:abs" and len(args) == 1:
        power = args[0]._op()
        if power[0] == "pow":
            # (|b^q| is |b|^q: no field of b^q and its conjugate)
            b, x = (convert(_sage_expr.Expression(t)) for t in power[1:])
            if x._is_rational():
                return abs(b) ** x._q()
        return abs(convert(args[0]))
    if tag in ("fun:cos", "fun:sin", "fun:tan") and len(args) == 1:
        q = _pi_multiple(args[0])
        if q is not None:
            if tag == "fun:cos":
                return _cos_pi(q)
            s = _cos_pi(_F(1, 2) - q)
            return s if tag == "fun:sin" else s / _cos_pi(q)
    raise TypeError("Illegal initializer for algebraic number")


def _pi_multiple(expr):
    from _sage_real import _tree_q
    if expr._s == "cp":
        return _F(1)
    op = expr._op()
    if op[0] == "mul":
        from _sage_expr import Expression
        q, pi_seen = _F(1), False
        for s in op[1:]:
            if s == "cp" and not pi_seen:
                pi_seen = True
            else:
                a = _tree_q(Expression(s))
                if a is None:
                    return None
                q *= a
        if pi_seen:
            return q
    return None


def _cos_pi(q):
    angle = q / 2
    z = _root_of_unity(angle.denominator) ** (angle.numerator % angle.denominator)
    return (z + ~z) / 2


def _from_nf_element(x, to_round=False):
    """The element x of a number field by the field's embedding (QuadraticField(D), CyclotomicField(n));
    TypeError without one.  With to_round the number is only to be rounded (_rounded), not printed.

    EXAMPLES::

        sage: K.<a> = QuadraticField(2); AA(a + 1), QQbar(CyclotomicField(4).gen()), a*AA(3)
        (2.414213562373095?, I, 4.242640687119285?)
    """
    import _sage_nf
    K = x._K
    if x._is_rational():
        return AlgebraicNumber(None, [x._c[0]], None)
    if type(x) is _sage_nf.NumberFieldElement and list(K._f) == [1, 0, 1] and K._emb is None:
        return _embed_nf(x._c, _gaussian(0, 1))  # (as Sage: x^2 + 1's generator is I without an embedding too)
    n = _sage_nf._cyclo_order(K)
    if not _sage_nf._nf_embedded(K):
        raise ValueError("need a real or complex embedding to convert a non rational element of a number field into an algebraic number")
    if K._n == 2:
        # (p + q sqrt(D), made as a symbolic expression is converted, once for the field)
        w = K.__dict__.get("_root_number")
        if w is None:
            w = K._root_number = _from_expr(_sa().SR(K.gen()))
        if not (to_round or w._gen.real):
            # (off the real axis the root of x itself, not the field's, gives the "?" digits of later results)
            return _from_expr(_sa().SR(x))
        a, b = K._to_user(x._c)
        c, d = w._c
        return AlgebraicNumber(w._gen, [a + b * c, b * d], None, w._gauss)
    z = K._chosen_root()
    if (n is not None or to_round) and z._gen is not None and z._c == [0, 1] and len(z._gen.g) == K._n + 1:
        # (the generator itself: the coordinates are the element's own)
        c = [_F(a) for a in (x._c if n is not None else K._to_user(x._c))]
        while not c[-1]:
            c.pop()
        return AlgebraicNumber(z._gen, c)
    if n is None:
        return _embed_nf(K._to_user(x._c), z)
    r = AlgebraicNumber(None, [0], None)
    for c in reversed(x._c):
        r = r * z + AlgebraicNumber(None, [c], None)
    return r


# ------------------------------------------------------------------ linear algebra over Q[z]/(g)

def _nf_eigen_kernel(rows, g):
    """An echelonized basis of the right kernel of rows - z I over the
    number field Q[z]/(g): vectors of coefficient lists (constant first)."""
    n = len(rows)
    m = [[[_F(rows[i][j])] if rows[i][j] else [] for j in range(n)] for i in range(n)]
    for i in range(n):
        m[i][i] = _psub(m[i][i], [0, 1])
    basis = _nf_kernel(m, g, n)
    if not basis:
        return []
    return _nf_rref(basis, g, n)[0]


def _nf_rref(m, g, ncols):
    m = [list(r) for r in m]
    piv = []
    r = 0
    for c in range(ncols):
        p = next((i for i in range(r, len(m)) if m[i][c]), None)
        if p is None:
            continue
        m[r], m[p] = m[p], m[r]
        inv = _pinv(m[r][c], g)
        m[r] = [_pmod(_pmul(x, inv), g) for x in m[r]]
        for i in range(len(m)):
            if i != r and m[i][c]:
                f = m[i][c]
                m[i] = [_psub(x, _pmod(_pmul(f, y), g)) for x, y in zip(m[i], m[r])]
        piv.append(c)
        r += 1
        if r == len(m):
            break
    return [row for row in m if any(row)], piv


def _nf_kernel(m, g, ncols):
    red = _nf_rref(m, g, ncols)
    rows, piv = red
    free = [j for j in range(ncols) if j not in piv]
    out = []
    for f in free:
        v = [[] for _ in range(ncols)]
        v[f] = [_F(1)]
        for i, p in enumerate(piv):
            v[p] = _psub([], rows[i][f])
        out.append(v)
    return out


# ------------------------------------------------------------------ embedding number field data

def _unity_phases(g, roots):
    """Recognize cyclotomic factors exactly and label their primitive roots.

    A root of unity of order n has degree d = phi(n) >= sqrt(n/2).
    Find the first x^n congruent to 1 modulo g, keeping only d integers.
    The upper half-plane roots in decreasing order of real part then have
    the successive positive exponents coprime to n.
    """
    d = len(g) - 1
    if g[0] != 1 or g[-1] != 1 or g != g[::-1]:
        return {}
    # Reject non-unit roots before taking powers (coefficient growth).
    if any(abs(x*x + y*y - 1) > r * (2 + r) for x, y, r in roots):
        return {}
    c = [1] + [0] * (d - 1)
    for n in range(1, 2*d*d + 1):
        a = c[-1]
        c = [0] + c[:-1]
        if a:
            c = [v - a*b for v, b in zip(c, g)]
            if c[0] == 1 and not any(c[1:]):
                break
    else:
        return {}
    phases = {}
    for sign in (1, -1):
        half = sorted((z for z in roots if sign*z[1] > 0), reverse=True)
        if any(a[0] - a[2] <= b[0] + b[2] for a, b in zip(half, half[1:])):
            raise ArithmeticError("could not order roots of unity")
        exps = (k for k in range(1, n) if math.gcd(k, n) == 1)
        for z, k in zip(half, exps):
            phases[z] = _F(sign*k, n)
    return phases


def _roots_of(f_int, T=AlgebraicNumber, digits=40):
    """The roots of the irreducible integer polynomial f in Sage's order, as
    elements of type T (one generator per root)."""
    if len(f_int) == 2:
        q = _F(-f_int[0], f_int[1])
        return [T(None, [q], None)]
    out = []
    rs, d = _sorted_roots(f_int, digits)
    phases = _unity_phases(f_int, rs)
    for z in rs:
        gen = _Gen(list(f_int), z, d, phases.get(z))
        out.append(T(gen, [0, 1], gen.civ))
    return out


def _gaussian_parts(re, im):
    """Split A + I*B into a common real factor and coprime parts."""
    P = _sa().QQ["x"]
    a, b = P(re), P(im)
    g = a.gcd(b)
    return g, a.quo_rem(g)[0], b.quo_rem(g)[0]


def _polynomial_roots(re, ring, im):
    """Roots of a promoted polynomial with Gaussian rational coefficients."""
    from _sage_matrix import numeric_roots, _collect_roots, _norm_member
    from _sage_real import _cc_mp
    if not any(im):
        if ring is QQbar:
            return _sa().QQ["x"](re).roots(QQbar)
        return numeric_roots(re, ring)
    # Switch algorithms before the degree of the norm makes arithmetic
    # with algebraic numbers expensive.
    small = len(re) - 1 <= 8
    if not small and ring is not QQbar:
        return numeric_roots(re, ring, im)
    g, a, b = _gaussian_parts(re, im)
    out = g.roots(QQbar)
    # Each root of the norm belongs to exactly one conjugate factor.
    norm = a * a + b * b
    if small:
        minus_i = _gaussian(0, -1)
        for r, e in norm.roots(QQbar):
            if a(r) / b(r) == minus_i:
                out.append((r, e))
    else:
        # Pick the embeddings numerically before constructing exact values.
        parts = a.list(), b.list()
        for f, e in _factor(_primitive(norm.list())):
            digits = 60
            while True:
                # (more digits until each root's factor is decided: a root near the real axis,
                # x^8*(x + I/2^196), needs more than 60 (Codex review of #13442))
                rs, d = _separated_roots(f, digits)
                # (each z is a disk (re, im, radius): its center decides, and
                # _norm_member's error 20*max(1,|x|,|y|)/scale covers twice the radius)
                takes = [_norm_member(parts, z[0], z[1], 10**d if not z[2] else
                                      min(10**d, 10 * max(1, abs(z[0]), abs(z[1])) / z[2]))
                         for z in rs]
                if None not in takes or digits > 4000:
                    break
                digits *= 2
            for z, take in zip(rs, takes):
                if take is None:
                    raise ArithmeticError("could not separate conjugate factors")
                if take:
                    gen = _Gen(f, z, d)
                    out.append((AlgebraicNumber(gen, [0, 1], gen.civ), e))
    if ring is QQbar:
        # A root may occur both in the gcd and in the coprime part.
        counts = {}
        for r, e in out:
            counts[r] = counts.get(r, 0) + e
        return sorted(counts.items(), key=lambda t: (not t[0]._is_real_gen(), t[0]))
    roots = []
    for r, e in out:
        v = _cc_mp()(r)
        roots.append((v._re, v._im, e))
    return _collect_roots(roots, ring)


def _root_cmp(a, b):
    """-1, 0, 1 for two roots of rational polynomials, as roots(QQbar) lists them: the real ones first, increasing,
    then the others by real part, then imaginary part, decided on certified disks and not on doubles, however close
    they are.  The real parts of conjugates are equal without any computation.  Other equal real parts are recognised
    exactly when the degrees are small (the real part's polynomial has the product of the degrees); past that,
    real parts that agree to 480 digits are taken as equal: this only orders a list."""
    if a._is_real_gen() or b._is_real_gen():
        if a._is_real_gen() and b._is_real_gen():
            return a._cmp(b)
        return -1 if a._is_real_gen() else 1
    conjugate, d = None, 30
    while d <= 480:
        x, y = a._ball(d), b._ball(d)
        e = x[2] + y[2]
        if abs(x[0] - y[0]) > e:
            return 1 if x[0] > y[0] else -1
        if conjugate is None:
            f = a._minpoly_coeffs()

            def reflected(d):
                re, im, err = b._ball(d)
                return re, -im, err
            conjugate = f == b._minpoly_coeffs() and _same_root(f, a._ball, reflected)
        if conjugate:
            return 1 if a._gen.z[1] > 0 else -1
        d *= 2
    if a._gen.g is b._gen.g and a._gen is b._gen:
        return 0
    if (len(a._gen.g) - 1) * (len(b._gen.g) - 1) <= 16:
        return a._cmp(b)
    return (x[1] > y[1]) - (x[1] < y[1])


def _embed_nf(c, root):
    y = root.parent()(0)
    for a in reversed(c):
        y = y * root + _F(a)
    return y
