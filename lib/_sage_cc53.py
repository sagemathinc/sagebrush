# Rewritten from public sources: IEEE 754-2019, 4.3.1; J.-M. Muller et al., "Handbook of Floating-Point Arithmetic", 2nd ed. 2018,
# ch. 4 (2Sum, Fast2Sum, the products of Dekker and Veltkamp) and the chapter on double words; A. Ziv, ACM TOMS 17 (1991) (rounding
# test); NIST DLMF 1.9.7, 1.9.15, 1.9.16, 4.2. Everything else is _sage_complex.py, see its sources.
# Proofs: design/real-complex/cc.md.
"""Complex and real numbers of 53 bits with exponents far beyond a double's (CC and RR), and powers in CDF, correctly rounded.

PARTS  A number of RR is one part, a number of CC a pair (re, im) of parts. A part is
  a Python float          if the number is exactly a double: zeros with their sign, infinities, NaN and subnormal numbers too;
  a wide number (s, m, e) otherwise: s * m * 2^e with s = 1 or -1 and 2^52 <= m < 2^53, as in _sage_complex.py.
  Every result follows this rule, so no value has two forms. Operands may break it: any number of _sage_complex.py is taken, one of
  more than 53 bits as _sage_complex.py takes it. A number that is neither (an int, say) is not an operand: use from_double.
  Largest number (1 - 2^-53) 2^(2^62 - 1), smallest 2^(-2^62), no subnormal numbers (those of the doubles are ordinary here).
PROMISE  Each part of a result is the exact part rounded once, to nearest, ties to even, with the accuracy, special values, branch
  cuts and errors that _sage_complex.py states: the results are those of _sage_complex.py at p = 53.
TICK  None or a callable tick(work) that may raise, as there. Nothing is stored here.

conversions
  part(x)          any number of _sage_complex.py, rounded to 53 bits, in the form above
  wide(x)          a part as a number of _sage_complex.py
  to_double(x)     the nearest double (ties to even, infinities, subnormal numbers)
  from_double(f)   a float, or what float() accepts, as a part
RR
  real_add  real_sub  real_mul  real_div (x, y)    special values by IEEE 754: x/0 is an infinity, 0/0 NaN
  real_sqrt(x)     NaN for x < 0, where the caller wants CC; -0 for -0
CC
  neg(z)  conjugate(z)  add  sub  mul  div (z, w)  inv(z)                         a real number r is the pair (r, 0.0)
  norm(z)  absolute(z)  arg(z, tick)                                              -> one part
  sqrt(z)  sqrt_all(z)
  power_int(z, n, tick)  power_ratio(z, n, d, tick)  power(z, w, tick)  nth_root(z, n, tick)  nth_root_all(z, n, tick)
  exp  sin cos tan cot sec csc  sinh cosh tanh coth sech csch                     (z, tick)
  arcsin arccos arctan arccot arcsec arccsc  arcsinh arccosh arctanh arccoth arcsech arccsch
  log(z, tick)  log_base(z, b, tick)
CDF
  cdf_power_int(z, n, tick)  cdf_power_ratio(z, n, d, tick)  cdf_power(z, w, tick)  cdf_log_base(z, b, tick)
                   z a pair of floats, the result too: each part is the exact value rounded once to a double, subnormal results
                   included. If a part agrees with the middle of two doubles to 9216 bits it is taken for the middle: ties to even.

FAST WAYS  In doubles, only where a test proves the result (cc.md sections 2 to 4), else _sage_complex.py. u = 2^-53.
  One rounding (Lemma 1): a finite sum of doubles is right, 5e-324 included; a product or quotient r is right if
    2^-1022 < |r| <= the largest double, or if a factor is 0; the square root of a double always.
  More roundings: the value v as a double word h + l, h = RN(h + l), error <= E; if h + (l + E) and h + (l - E) both give h, then h is
    v rounded (Lemma 2). A number that the errors are measured against lies in [2^-900, 2^1000], so no lost low part of a product
    counts (Lemma 3). An infinity or NaN in between fails every comparison.
"""
from math import copysign as _copysign, frexp as _frexp, inf as _inf, ldexp as _ldexp, nan as _nan, sqrt as _dsqrt

import _sage_complex as _C
from _sage_complex import PZERO as _PZERO

_LEAST = 2.0 ** -1022              # Lemma 1(b): results strictly above
_MOST = 2.0 ** 1023 * (2 - 2.0 ** -52)
_LOW = 2.0 ** -900                 # Lemma 3
_HIGH = 2.0 ** 1000
_SPLIT = 134217729.0               # 2^27 + 1
_UU = 2.0 ** -106


# ================================================================ conversions

def part(x):
    if x.__class__ is tuple:
        s, m, e = x
        if m >> 52 != 1:
            if not m:
                return s * 0.0
            x = _C.round_real(x, 53)
            if x.__class__ is str:
                return float(x)
            s, m, e = x
        if -1074 <= e <= 971 or -1126 <= e < -1074 and not m & ((1 << (-1074 - e)) - 1):
            return _ldexp(s * m, e)
        return x
    return float(x)


def wide(x):
    if x.__class__ is float:
        if x and x - x == 0:
            m, e = _frexp(x)
            m = int(m * 9007199254740992.0)
            return (1, m, e - 53) if m > 0 else (-1, -m, e - 53)
        return _C.from_float(x, 53)
    return x


def to_double(x):
    return x if x.__class__ is float else _C.to_float(x)


def from_double(f):
    return float(f)


def _wide2(z):
    return wide(z[0]), wide(z[1])


def _part2(z):
    return part(z[0]), part(z[1])


# ================================================================ RR
# In a "try" below two operands that are not both floats give a TypeError, at the latest in the test.

def real_add(x, y):
    try:
        r = x + y
        if r - r == 0:
            return r
    except TypeError:
        pass
    return part(_C.add((wide(x), _PZERO), (wide(y), _PZERO), 53)[0])


def real_sub(x, y):
    return real_add(x, _neg(y))


def real_mul(x, y):
    try:
        r = x * y
        if _LEAST < abs(r) <= _MOST or not x or not y:
            return r
    except TypeError:
        pass
    return _real(_C.mul, lambda a, b: a * b, x, y)


def real_div(x, y):
    try:
        r = x / y
        if _LEAST < abs(r) <= _MOST or not x:
            return r
    except (TypeError, ZeroDivisionError):
        pass
    return _real(_C.div, _ieee_div, x, y)


def _ieee_div(a, b):
    if b:
        return a / b
    return a * _copysign(_inf, b)                                  # 0 * inf = NaN


def _real(f, op, x, y):
    a, b = _sample(x), _sample(y)
    if abs(a) == abs(b) == 1:
        return part(f((wide(x), _PZERO), (wide(y), _PZERO), 53)[0])
    return op(a, b)


def _sample(x):
    """1 or -1 for a finite number that is not 0, else x itself: the class and sign of a product or quotient depend on no more."""
    x = part(x)
    if x.__class__ is tuple:
        return float(x[0])
    return _copysign(1.0, x) if x and x - x == 0 else x


def real_sqrt(x):
    if x.__class__ is float:
        return _dsqrt(x) if x >= 0 else _nan
    x = part(x)
    if x.__class__ is float:
        return real_sqrt(x)
    return part(_C.sqrt((x, _PZERO), 53)[0]) if x[0] > 0 else _nan


# ================================================================ CC: + - * / ~ norm abs sqrt

def _neg(x):
    if x.__class__ is float:
        return -x
    x = part(x)
    return -x if x.__class__ is float else (-x[0], x[1], x[2])


def neg(z):
    return _neg(z[0]), _neg(z[1])


def conjugate(z):
    return part(z[0]), _neg(z[1])


def add(z, w):
    try:
        x = z[0] + w[0]
        y = z[1] + w[1]
        if (x - x) + (y - y) == 0:
            return x, y
    except TypeError:
        pass
    return _part2(_C.add(_wide2(z), _wide2(w), 53))


def sub(z, w):
    try:
        x = z[0] - w[0]
        y = z[1] - w[1]
        if (x - x) + (y - y) == 0:
            return x, y
    except TypeError:
        pass
    return _part2(_C.sub(_wide2(z), _wide2(w), 53))


def mul(z, w):
    try:
        r = _mul(z, w)
    except TypeError:
        r = None
    return r or _part2(_C.mul(_wide2(z), _wide2(w), 53))


def _mul(z, w):
    """The product, if doubles prove it, else None."""
    a, b = z
    c, d = w
    if not (a and b and c and d):
        # a zero part: each of the two sums has a term that is an exact zero
        x = a * c - b * d
        y = a * d + b * c
        if ((_LEAST < abs(x) <= _MOST or not x and not (a and c) and not (b and d)) and
                (_LEAST < abs(y) <= _MOST or not y and not (a and d) and not (b and c))):
            return x, y
        return None
    t = _SPLIT * a
    a1 = t - (t - a)
    a2 = a - a1
    t = _SPLIT * b
    b1 = t - (t - b)
    b2 = b - b1
    t = _SPLIT * c
    c1 = t - (t - c)
    c2 = c - c1
    t = _SPLIT * d
    d1 = t - (t - d)
    d2 = d - d1
    # each part: 2 products with their errors, 2Sum, Fast2Sum; error <= 3uu P, P = |p| + |q|
    p = a * c
    q = b * d
    h = p - q
    t = h - p
    l = ((p - (h - t)) - (q + t)) + (((a1 * c1 - p) + a1 * c2 + a2 * c1 + a2 * c2) - ((b1 * d1 - q) + b1 * d2 + b2 * d1 + b2 * d2))
    x = h + l
    l -= x - h
    E = 8 * _UU * (abs(p) + abs(q))
    if not (x + (l + E) == x == x + (l - E) and _LOW <= abs(x) <= _HIGH):
        if x or l or not _LOW <= abs(p) <= _HIGH:
            return None
        x = 0.0                                                    # the products and their errors are equal: an exact zero
    p = a * d
    q = b * c
    h = p + q
    t = h - p
    l = ((p - (h - t)) + (q - t)) + (((a1 * d1 - p) + a1 * d2 + a2 * d1 + a2 * d2) + ((b1 * c1 - q) + b1 * c2 + b2 * c1 + b2 * c2))
    y = h + l
    l -= y - h
    E = 8 * _UU * (abs(p) + abs(q))
    if not (y + (l + E) == y == y + (l - E) and _LOW <= abs(y) <= _HIGH):
        if y or l or not _LOW <= abs(p) <= _HIGH:
            return None
        y = 0.0
    return x, y


def _norm(a, b):
    """a^2 + b^2 = h + l, error <= 3uu h. The caller tests the range of h."""
    t = _SPLIT * a
    a1 = t - (t - a)
    a2 = a - a1
    t = _SPLIT * b
    b1 = t - (t - b)
    b2 = b - b1
    p = a * a
    q = b * b
    h = p + q
    t = h - p
    l = ((p - (h - t)) + (q - t)) + (((a1 * a1 - p) + 2 * (a1 * a2) + a2 * a2) + ((b1 * b1 - q) + 2 * (b1 * b2) + b2 * b2))
    x = h + l
    return x, l - (x - h)


def _root(h, l):
    """The square root of h + l as a double word, own error <= 4.3uu."""
    s = _dsqrt(h)
    t = _SPLIT * s
    s1 = t - (t - s)
    s2 = s - s1
    p = s * s
    l = (((h - p) - ((s1 * s1 - p) + 2 * (s1 * s2) + s2 * s2)) + l) / (s + s)
    x = s + l
    return x, l - (x - s)


def _quotient(h, l, n, k, E):
    """(h + l)/(n + k), n > 0, rounded; own error 13uu. E bounds the error of the quotient. None if there is no proof."""
    q = h / n
    t = _SPLIT * n
    n1 = t - (t - n)
    n2 = n - n1
    t = _SPLIT * q
    q1 = t - (t - q)
    q2 = q - q1
    p = q * n
    l = (((h - p) - ((q1 * n1 - p) + q1 * n2 + q2 * n1 + q2 * n2)) + l - q * k) / n
    x = q + l
    l -= x - q
    if x + (l + E) == x == x + (l - E) and _LOW <= abs(x) <= _HIGH:
        return x


def div(z, w):
    try:
        r = _div(z, w)
    except (TypeError, ZeroDivisionError):
        r = None
    return r or _part2(_C.div(_wide2(z), _wide2(w), 53))


def _div(z, w):
    """The quotient, if doubles prove it, else None."""
    a, b = z
    c, d = w
    if d:
        if not c:
            return None
        n, k = _norm(c, d)
        if not _LOW <= n <= _HIGH:
            return None
        res = []
        for a, b, c, d in ((a, c, b, d), (b, c, -a, d)):           # (ac + bd)/n, (bc - ad)/n
            t = _SPLIT * a
            a1 = t - (t - a)
            a2 = a - a1
            t = _SPLIT * b
            b1 = t - (t - b)
            b2 = b - b1
            t = _SPLIT * c
            c1 = t - (t - c)
            c2 = c - c1
            t = _SPLIT * d
            d1 = t - (t - d)
            d2 = d - d1
            p = a * b
            q = c * d
            h = p + q
            t = h - p
            l = (((p - (h - t)) + (q - t)) +
                 (((a1 * b1 - p) + a1 * b2 + a2 * b1 + a2 * b2) + ((c1 * d1 - q) + c1 * d2 + c2 * d1 + c2 * d2)))
            x = h + l
            if not _LOW <= abs(x) <= _HIGH:
                return None
            x = _quotient(x, l - (x - h), n, k, 32 * _UU * ((abs(p) + abs(q)) / n))
            if x is None:
                return None
            res.append(x)
        return tuple(res)
    # a real divisor: a/c and b/c; a zero has the sign of the zero ac + bd or bc - ad
    if not c:
        return None
    x = a / c if a else a * c + b * d
    y = b / c if b else b * c - a * d
    if (_LEAST < abs(x) <= _MOST or not a) and (_LEAST < abs(y) <= _MOST or not b) and (x - x) + (y - y) == 0 == c - c:
        return x, y


def inv(z):
    try:
        r = _inv(z)
    except (TypeError, ZeroDivisionError):
        r = None
    return r or _part2(_C.inv(_wide2(z), 53))


def _inv(z):
    c, d = z
    if c and d:
        n, k = _norm(c, d)
        if _LOW <= n <= _HIGH and abs(c) >= _LOW and abs(d) >= _LOW:
            x = _quotient(c, 0.0, n, k, 32 * _UU * (abs(c) / n))
            y = _quotient(-d, 0.0, n, k, 32 * _UU * (abs(d) / n))
            if x is not None and y is not None:
                return x, y
        return None
    x = 1 / c if c else c
    y = -1 / d if d else -d
    if (c or d) and (_LEAST < abs(x) <= _MOST or not c) and (_LEAST < abs(y) <= _MOST or not d):
        return x, y


def norm(z):
    try:
        h, l = _norm(*z)
        E = 8 * _UU * h
        if h + (l + E) == h == h + (l - E) and _LOW <= h <= _HIGH:
            return h
    except TypeError:
        pass
    return part(_C.norm(_wide2(z), 53))


def absolute(z):
    try:
        h, l = _norm(*z)
        if _LOW <= h <= _HIGH:
            h, l = _root(h, l)
            E = 10 * _UU * h
            if h + (l + E) == h == h + (l - E):
                return h
    except TypeError:
        pass
    return part(_C.absolute(_wide2(z), 53))


def sqrt(z):
    try:
        r = _sqrt(z)
    except TypeError:
        r = None
    return r or _part2(_C.sqrt(_wide2(z), 53))


def _sqrt(z):
    """The square root, if doubles prove it, else None: t = sqrt((|z| + |a|)/2), o = |b|/(2t)."""
    a, b = z
    if not b:
        if a - a == 0:                                             # -0 counts as +0
            return (_dsqrt(a), 0.0) if a > 0 else (0.0, _dsqrt(-a)) if a else (0.0, 0.0)
        return None
    h, l = _norm(a, b)
    o = abs(b)
    if not (_LOW <= h <= _HIGH and o >= _LOW):
        return None
    h, l = _root(h, l)                                             # |z|, error <= 5.8uu
    q = abs(a)
    s = h + q
    t = s - h
    l += (h - (s - t)) + (q - t)
    h = s + l                                                      # |z| + |a|, <= 7.8uu
    l -= h - s
    h, l = _root(h / 2, l / 2)                                     # t, <= 8.2uu
    E = 16 * _UU * h
    if not h + (l + E) == h == h + (l - E):
        return None
    o = _quotient(o / 2, 0.0, h, l, 40 * _UU * (o / 2 / h))        # <= 8.2 + 13
    if o is None:
        return None
    if a < 0:
        h, o = o, h
    return h, _copysign(o, b)


def sqrt_all(z):
    s = sqrt(z)
    return [s, neg(s)] if s[0] or s[1] else [s]


# ================================================================ CC: everything else is _sage_complex.py

def arg(z, tick=None):
    return part(_C.arg(_wide2(z), 53, tick))


def _function(name):
    f = getattr(_C, name)

    def g(z, tick=None):
        return _part2(f(_wide2(z), 53, tick))
    g.__name__ = g.__qualname__ = name
    return g


exp, log = _function('exp'), _function('log')
sin, cos, tan, cot, sec, csc = map(_function, ('sin', 'cos', 'tan', 'cot', 'sec', 'csc'))
sinh, cosh, tanh, coth, sech, csch = map(_function, ('sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch'))
arcsin, arccos, arctan, arccot, arcsec, arccsc = map(_function, ('arcsin', 'arccos', 'arctan', 'arccot', 'arcsec', 'arccsc'))
arcsinh, arccosh, arctanh, arccoth, arcsech, arccsch = map(
    _function, ('arcsinh', 'arccosh', 'arctanh', 'arccoth', 'arcsech', 'arccsch'))


def log_base(z, b, tick=None):
    return _part2(_C.log_base(_wide2(z), _wide2(b), 53, tick))


def _square(z):
    """z^2, if doubles prove it, else None. With a zero part the signs of zeros are those of power_int, not of z*z."""
    try:
        return _mul(z, z) if z[0] and z[1] else None
    except TypeError:
        return None


def power_int(z, n, tick=None):
    return n == 2 and _square(z) or _part2(_C.power_int(_wide2(z), n, 53, tick))


def power_ratio(z, n, d, tick=None):
    return _part2(_C.power_ratio(_wide2(z), n, d, 53, tick))


def power(z, w, tick=None):
    return w[0] == 2 and w[1] == 0 and _square(z) or _part2(_C.power(_wide2(z), _wide2(w), 53, tick))


def nth_root(z, n, tick=None):
    return _part2(_C.nth_root(_wide2(z), n, 53, tick))


def nth_root_all(z, n, tick=None):
    return [_part2(t) for t in _C.nth_root_all(_wide2(z), n, 53, tick)]


# ================================================================ powers in CDF (cc.md 8)
# f(p) is the power rounded to p bits. Rounded again to a double this is the exact value rounded once, unless f(p) is the middle M
# of two doubles. Proof: for p > 53, and for p = 53 below 2^-1022, every M has at most p bits, so a value beside M is rounded to its
# own side of M or onto M. For p = 53 above 2^-1022 the first rounding is that of the doubles, and the second changes nothing.

_STEPS = 53, 128, 640, 2304, 9216


def _once(f, far, enough=None):
    """far: begin with 2304 bits. enough(): with so many bits f is exact, so a middle is a tie."""
    got = [None, None]
    top = _inf
    for p in _STEPS[3:] if far else _STEPS:
        z = f(p)
        if p == 53:
            x, y = _part2(z)
            if x.__class__ is y.__class__ is float:                # doubles, so not a middle
                return x, y
        if enough:
            top = enough()
        for i in (0, 1):
            if got[i] is None and (p >= top or p == _STEPS[-1] or not _middle(z[i])):
                got[i] = _C.to_float(z[i])
        if None not in got:
            break
    return tuple(got)


def _middle(x):
    """Is the number x of _sage_complex.py the middle of two neighbouring doubles (0 and 2^1024 among them)?"""
    if x.__class__ is str or not x[1]:
        return False
    m, e = x[1], x[2]
    k = (m & -m).bit_length() - 1
    bits = m.bit_length() - k
    e += k
    return e == -1075 and bits <= 54 or bits == 54 and -1075 < e <= 970


def _size(x):
    return x[1].bit_length() + x[2]


def _far(z):
    """Parts so far apart that a power may be nearer to a tie than the precision at which _sage_complex.py stops (complexfield.md 8.4)."""
    x, y = z
    return (x.__class__ is not str and y.__class__ is not str and x[1] and y[1] and abs(_size(x) - _size(y)) > 300) or False


def cdf_power_int(z, n, tick=None):
    r = n == 2 and _square(z)
    if r:
        return r
    z = _wide2(z)

    def enough():
        t = [(_size(x), x[2] + (x[1] & -x[1]).bit_length() - 1) for x in z if x.__class__ is not str and x[1]]
        return n * (max(t)[0] - min([b for a, b in t]) + 1) if n > 0 and t else _inf
    # for |n| <= 17 the first step is always right (complexfield.md 8.2)
    return _once(lambda p: _C.power_int(z, n, p, tick), abs(n) > 17 and _far(z), enough)


# Integer powers of a zero in CDF, from public sources: ISO C99 Annex F.9.4.4 (= IEEE 754-2019 9.2.1), IEEE 754-2019 7.2
# (0/0 is invalid: NaN), and printed answers of Sage 10.10, which alone show which rule applies when.
# n = 1: z itself. n = -1: 1/z = (x - y*I)/(x^2 + y^2), both parts 0/0.
# Else: (pow(x, double(n)), +0), y ignored. F.9.4.4: pow(+-0, n) is +-0 (n > 0) or +-inf (n < 0) with
# x's sign for odd n, else +0 or +inf. Every double from 2^53 on is even, so an odd n beyond counts as even.
def cdf_zero_power(x, y, n):
    """(re, im) of (x + y*I)^n for x, y = +-0.0 and a Python int n != 0, of any size, as floats."""
    if n == 1:
        return x, y
    if n == -1:
        return _nan, _nan
    size = 0.0 if n > 0 else _inf
    odd = n % 2 == 1 and abs(n) < 2**53
    return (_copysign(size, x) if odd else size), 0.0


def cdf_power_ratio(z, n, d, tick=None):
    if d > 0 and not n % d:
        return cdf_power_int(z, n // d, tick)
    z = _wide2(z)
    return _once(lambda p: _C.power_ratio(z, n, d, p, tick), _far(z))


def cdf_log_base(z, b, tick=None):
    """log z/log b, each part the exact value rounded once to a double; b is a pair of floats or of exact numbers of _sage_complex.py."""
    z, b = _wide2(z), _wide2(b)
    return _once(lambda p: _C.exact_log_base(z, b, p, tick), False)


def cdf_power(z, w, tick=None):
    c, d = _part2(w)
    if d == 0 and c.__class__ is float and c - c == 0 and c == int(c):
        return cdf_power_int(z, int(c), tick)
    z = _wide2(z)
    w = _wide2(w)
    # a small imaginary part of the exponent may hide a tie, too
    return _once(lambda p: _C.power(z, w, p, tick), _far(z) or w[1].__class__ is tuple and w[1][1] and _size(w[1]) < -250)
