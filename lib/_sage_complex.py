# Rewritten from public sources: NIST DLMF chapter 4 (4.2, 4.21, 4.23, 4.28, 4.35, 4.37); W. Kahan, "Branch Cuts for Complex
# Elementary Functions" (1987); ISO/IEC 9899:TC3 draft N1256 (C99), Annex G; R. P. Brent and P. Zimmermann, "Modern Computer
# Arithmetic", 3.1.8, 3.2, 3.4.2, 3.5, 4.3, 4.4; A. Baker, "Transcendental Number Theory", ch. 1 and 2.
# Proofs: design/real-complex/complexfield.md.
"""ComplexField(p): correctly rounded complex arithmetic, powers and elementary functions, in Python integers only.

NUMBERS (the same as in _sage_log.py)
  finite, non-zero   (s, m, e) = s * m * 2^e with s = 1 or -1, m > 0, e any integer
  signed zero        (1, 0, 0) or (-1, 0, 0)
  special            INF, NINF, NAN (the strings 'inf', '-inf', 'nan')
  A non-zero finite result has exactly p bits in m, and |x| = 0.1... * 2^E with |E| <= EMAX = 2^62 - 1: a larger result is
  an infinity, a smaller one a zero or the smallest number.
COMPLEX NUMBERS z, w are pairs (re, im) of such numbers. p >= 1 is the precision of the field.
OPERANDS  The functions of one variable, and the base of a power, first round their argument to p bits; for an element of
  the field nothing changes. + - * / norm and the exponent of a power take operands of any length as they are.
TICK  None, or a callable tick(work) that may raise. It is called once in each pass of a precision loop, and inside long
  computations (series, pi, log 2). Nothing is stored here; _sage_log.py stores only complete constants.

real numbers (-> real)
  round_real(x, p)   from_int(n, p)   from_ratio(n, d, p)   from_float(f, p)      nearest number, ties to even
  from_enclosure(make, p, tick)   the nearest number to an irrational value; make(W) -> (mid, rad, F) says
                                  |value - mid 2^-F| <= rad 2^-F, with a relative radius of about 2^-W
  to_float(x)                     the nearest Python float
arithmetic (-> complex)
  make(re, im, p)    neg(z)    conjugate(z)
  add(z, w, p)  sub(z, w, p)  mul(z, w, p)  div(z, w, p)  inv(z, p)               [inv is ~z]
to the reals (-> real)
  norm(z, p)  absolute(z, p)  arg(z, p, tick)                                     [absolute is abs]
roots and powers (-> complex)
  sqrt(z, p)                      The principal root, -pi/2 < arg <= pi/2 (DLMF 4.2); an imaginary part -0 counts as +0,
                                  so sqrt(-4 - 0i) = 2i.
  sqrt_all(z, p)                  [s, -s], or [0]
  power_int(z, n, p, tick)        n any integer
  power_ratio(z, n, d, p, tick)   z^(n/d), d > 0; the exponent is not rounded
  power(z, w, p, tick)            w a complex number, taken exactly.  z^w = exp(w log z), where -0 is the lower side of the cut
                                  of log, so (-4 - 0i)^(1/2) = -2i: sqrt(z) and z^(1/2) differ if Re z < 0 and Im z is -0.
  nth_root(z, n, p, tick)         z^(1/n), n >= 1
  nth_root_all(z, n, p, tick)     |z|^(1/n) exp(i (arg z + 2 pi k)/n), k = 0, ..., n - 1; one entry for z = 0
elementary functions f(z, p, tick) (-> complex)
  exp  sin cos tan cot sec csc  sinh cosh tanh coth sech csch
  arcsin arccos arctan arccot arcsec arccsc  arcsinh arccosh arctanh arccoth arcsech arccsch
  log(z, p, tick)    log_base(z, b, p, tick), b a complex number                  [both from _sage_log.py]

ERRORS  NotImplementedError if an angle has to be reduced modulo pi and is 2^(2^24) or more, and from log_base if a part of
  a log to a negative or complex base cannot be separated from 0 (_sage_log.py); ValueError for nth_root with n < 1;
  ZeroDivisionError for from_ratio with d = 0. Poles, infinities and NaN give special values, never an exception: complexfield.md 9.
ACCURACY  Each part is the exact value rounded once, to nearest, ties to even. For z^n this is guaranteed when |n| <= 8, and
  whenever z^|n| is short (complexfield.md 8.2). For other powers and for roots the loop stops at a precision of 8p + 512 bits (and the bits
  lost); the error is then at most (1/2 + 2^-32) ulp. Such inputs exist: exact ties, which are rounded to even, and
  (1 + iy)^c with tiny y where c y is a tie. A part that is exactly 0 is always found: (-1)^(1/2) = I, (-4)^(3/2) = -8*I.
  log_base with a negative or complex base has the bound given in _sage_log.py.
  The range is judged from the exact value too, not from the rounded one: |v| > m/2 gives the smallest number m, |v| <= m/2 gives 0.
  Only a power that stops at its cap beside m/2 can take the other one of the two (complexfield.md 8.4).
SPECIAL VALUES follow C99 Annex G, with these differences:
  - Branch cuts of the inverse functions: a zero part has no sign there, and the cut belongs to the side that is reached last when
    its finite end is circled counter-clockwise (Kahan): arcsin(2 + 0i) = arcsin(2 - 0i) = 1.57... - 1.31...i.
  - sqrt counts an imaginary part -0 as +0. log, arg and powers keep -0 as the lower side of the cut. So for z = -4 - 0i
    sqrt(z) = 2i, but z^(1/2) = -2i. For every other finite z the two are equal (a zero part may differ in sign).
  - Signs that Annex G leaves open are +, except arccos(inf + NaN i) = NaN - inf i.
  - z^c for real c takes the angle of an infinite z exactly (a multiple of pi/4), and is the limit where the other part of z is
    finite and not 0: (inf + 0i)^2 = inf + 0i, (2 + inf i)^2 = -inf + inf i.
"""
from math import isqrt as _isqrt, comb as _comb, factorial as _factorial, copysign as _copysign, frexp as _frexp, ldexp as _ldexp

import _sage_log as _lg
from _sage_log import INF, NINF, NAN, PZERO, NZERO

EMAX = (1 << 62) - 1
REDUCE = 1 << 24                   # arguments below 2^REDUCE are reduced modulo pi
_CHUNK = 1 << 22
_ONE = (1, 1, 0)
_NANS = (NAN, NAN)


# ================================================================ rounding

def _range(s, q, e, p, above):
    """Overflow and underflow. s*q*2^e, q of p bits, |0.1..*2^E| with E = e + p, is an exact value v already rounded to p bits.
    m = 2^(-EMAX-1) is the smallest number, and v goes to m if |v| > m/2, to 0 if |v| <= m/2. If q*2^e is not m/2, it is on the
    same side of m/2 as |v|. If it is m/2, only v itself can tell: above says |v| > m/2. complexfield.md 4.7."""
    E = e + p
    if E > EMAX:
        return INF if s > 0 else NINF
    if E < -EMAX:
        if E == -EMAX - 1 and (above or q != 1 << (p - 1)):
            return s, 1 << (p - 1), e + 1
        return s, 0, 0
    return s, q, e


def _rn(n, e, p):
    """The integer n times 2^e, rounded to nearest, ties to even. 0 gives +0."""
    if n > 0:
        s = 1
    elif n:
        s = -1
        n = -n
    else:
        return PZERO
    sh = n.bit_length() - p
    if sh > 0:
        q = n >> (sh - 1)
        if q & 1 and (q & 2 or n != q << (sh - 1)):
            q = (q >> 1) + 1
            if q >> p:
                q >>= 1
                sh += 1
        else:
            q >>= 1
        e += sh
    elif sh:
        q = n << -sh
        e += sh
    else:
        q = n
    if -EMAX <= e + p <= EMAX:
        return s, q, e
    return _range(s, q, e, p, sh > 0 and n > q << sh)


def _rn_beside(n, e, t, p):
    """_rn of n*2^e + t*tiny, t in (-1, 0, 1), where the tiny part reaches no other number of p+1 bits."""
    if t:
        k = max(0, p + 3 - n.bit_length()) + 2
        return _rn((n << k) + t, e - k, p)
    return _rn(n, e, p)


def _rn_ratio(a, b, e, p):
    """a/b*2^e, integers, b > 0, rounded to nearest."""
    k = p + 3 + b.bit_length() - a.bit_length()
    if k < 0:
        k = 0
    q, r = divmod(a << k, b)                                       # floor: for a < 0 the odd bit still says "above q"
    return _rn(q + q + 1 if r else q + q, e - k - 1, p)


def _rn_root(n, e, t, p):
    """sqrt(n*2^e + t*tiny), n > 0; the tiny part reaches no other number of 2p+2 bits (squares of breakpoints)."""
    k = max(0, 2 * p + 6 - n.bit_length())
    if (e - k) & 1:
        k += 1
    n <<= k
    q = _isqrt(n)
    if q * q != n:
        t = 1
    return _rn_beside(q, (e - k) >> 1, t, p)


def _shift(n, k):
    """floor(n * 2^k); a right shift by a huge count is cheap."""
    if k >= 0:
        return n << k
    if -k > n.bit_length():
        return -1 if n < 0 else 0
    return n >> -k


# ================================================================ exact sums (complexfield.md 4.1)

def _sparse(T, P):
    """The sum of the terms (n, e) = n*2^e, n any integer, as (A, e, t): the sum is A*2^e + rest, t the sign of the rest, and
    the rest reaches no number of P+1 bits (A itself apart). A = 0 only if the sum is 0. Huge gaps of exponents cost nothing."""
    T = [t for t in T if t[0]]
    if not T:
        return 0, 0, 0
    lo = min(e for n, e in T)
    if max(e for n, e in T) - lo <= 4 * P + 256:
        A = 0
        for n, e in T:
            A += n << (e - lo)
        return A, lo, 0
    T.sort(key=lambda t: t[0].bit_length() + t[1], reverse=True)
    A = ea = 0
    for i, (n, e) in enumerate(T):
        if A:
            # |rest| < 2^top
            top = n.bit_length() + e + (len(T) - i).bit_length()
            if top <= ea and top <= A.bit_length() + ea - P - 4:
                r = _sparse(T[i:], 1)[0]
                return A, ea, (r > 0) - (r < 0)
            if e < ea:
                A = (A << (ea - e)) + n
                ea = e
            else:
                A += n << (e - ea)
        else:
            A, ea = n, e
    return A, ea, 0


def _int(x):
    """(signed mantissa, exponent) of a finite number."""
    return x[0] * x[1], x[2]


# ================================================================ conversions

def round_real(x, p):
    if x.__class__ is str or not x[1]:
        return x
    return _rn(x[0] * x[1], x[2], p)


def make(re, im, p):
    return round_real(re, p), round_real(im, p)


def _field(z, p):
    """z with parts of at most p bits."""
    x, y = z
    if x.__class__ is not str and x[1] >> p:
        x = _rn(x[0] * x[1], x[2], p)
    if y.__class__ is not str and y[1] >> p:
        y = _rn(y[0] * y[1], y[2], p)
    return x, y


def from_int(n, p):
    return _rn(n, 0, p)


def from_ratio(n, d, p):
    if not d:
        raise ZeroDivisionError('denominator is 0')
    if not n:
        return PZERO
    return _rn_ratio(n, d, 0, p) if d > 0 else _rn_ratio(-n, -d, 0, p)


def from_float(f, p):
    f = float(f)
    if f != f:
        return NAN
    if f in (float('inf'), float('-inf')):
        return INF if f > 0 else NINF
    m, e = _frexp(f)
    if not m:
        return NZERO if _copysign(1.0, f) < 0 else PZERO
    return _rn(int(_ldexp(m, 53)), e - 53, p)


def from_enclosure(make, p, tick=None):
    def one(W):
        mid, rad, F = make(W)
        return ((mid, rad, -F),)
    return _loop(one, p, tick)[0]


def to_float(x):
    if x.__class__ is str:
        return float(x)
    s, m, e = x
    E = m.bit_length() + e
    if not m or E < -1080:
        return s * 0.0
    if E > 1025:
        return s * float('inf')
    s, m, e = _rn(s * m, e, max(1, min(53, E + 1074)) if E > -1074 else 1)
    if m.bit_length() + e > 1024:
        return s * float('inf')
    if E <= -1074:                                                 # below the smallest: 2^-1074 or 0
        half = x[1] == 1 << (x[1].bit_length() - 1)
        return s * (5e-324 if E == -1074 and not half else 0.0)
    return s * _ldexp(float(m), e)


# ================================================================ special values of + - * / ~ abs norm sqrt ^n (complexfield.md 9.2, 9.3)
# All of them are here, for every precision, 53 too: _xadd is + and -, part by part; _mul_special, _div_special, _inv_special,
# _abs_special, _sqrt_special; _power_special_real is z^c for every real c, integers included, but c = 0 (1), 1 (z) and -1 (~z).

def _cls(x):
    """(sign, class): 0 zero, 1 finite, 2 infinite, 3 NaN."""
    if x.__class__ is str:
        return (1, 3) if x == NAN else (1, 2) if x == INF else (-1, 2)
    return x[0], (1 if x[1] else 0)


def _signed(s, x):
    """x with its sign multiplied by s = 1 or -1."""
    if s > 0:
        return x
    if x.__class__ is str:
        return NAN if x == NAN else NINF if x == INF else INF
    return -x[0], x[1], x[2]


def _xmul(a, b):
    """The exact product of two real numbers, by the rules of IEEE 754 for special ones."""
    sa, ca = _cls(a)
    sb, cb = _cls(b)
    s = sa * sb
    if ca == 3 or cb == 3 or ca + cb == 2 and ca != 1:
        return NAN
    if ca == 2 or cb == 2:
        return INF if s > 0 else NINF
    if not ca or not cb:
        return s, 0, 0
    return s, a[1] * b[1], a[2] + b[2]


def _xadd(a, b, p):
    """a + b rounded to p bits, by the rules of IEEE 754 for special ones."""
    sa, ca = _cls(a)
    sb, cb = _cls(b)
    if ca == 3 or cb == 3 or ca == cb == 2 and sa != sb:
        return NAN
    if ca == 2:
        return a
    if cb == 2:
        return b
    A, e, t = _sparse((_int(a), _int(b)), p)
    if A:
        return _rn_beside(A, e, t, p)
    return NZERO if ca == cb == 0 and sa == sb == -1 else PZERO


def _xsign(a, b):
    """a + b, a finite sum replaced by +-1 or +-0 with its sign: no rounding, no overflow."""
    if _cls(a)[1] > 1 or _cls(b)[1] > 1:
        return _xadd(a, b, 1)
    A = _sparse((_int(a), _int(b)), 1)[0]
    if A:
        return (1 if A > 0 else -1), 1, 0
    return _zero_sum(a, b), 0, 0


def _zero_sum(a, b):
    """The sign of a + b where the sum is an exact zero."""
    return -1 if not a[1] and not b[1] and a[0] == b[0] == -1 else 1


def _box(x):
    """An infinity becomes +-1, anything else +-0 (G.5.1)."""
    s, c = _cls(x)
    return s, (1 if c == 2 else 0), 0


def _mul_special(z, w, p):
    (a, b), (c, d) = z, w
    re = _xadd(_xmul(a, c), _signed(-1, _xmul(b, d)), p)
    im = _xadd(_xmul(a, d), _xmul(b, c), p)
    if re == NAN and im == NAN:
        iz, iw = INF in z or NINF in z, INF in w or NINF in w
        if iz or iw:
            # a NaN beside an infinity counts as 0
            a, b = (_box(a), _box(b)) if iz else [PZERO if t == NAN else t for t in z]
            c, d = (_box(c), _box(d)) if iw else [PZERO if t == NAN else t for t in w]
            re = _xmul(INF, _xsign(_xmul(a, c), _signed(-1, _xmul(b, d))))
            im = _xmul(INF, _xsign(_xmul(a, d), _xmul(b, c)))
    return re, im


def _div_special(z, w, p):
    """At least one part is not finite, or w = 0."""
    (a, b), (c, d) = z, w
    ka, kb, kc, kd = _cls(a)[1], _cls(b)[1], _cls(c)[1], _cls(d)[1]
    k = _xsign(_xmul(a, c), _xmul(b, d)), _xsign(_xmul(b, c), _signed(-1, _xmul(a, d)))
    if not kc and not kd:                                          # z/0
        if ka == kb == 3:
            return _NANS
        i = INF if c[0] > 0 else NINF
        return _xmul(i, a), _xmul(i, b)
    if kc < 2 and kd < 2:                                          # z is not finite; dividing by |w|^2 changes nothing
        if k == _NANS and 2 in (ka, kb):
            a, b = _box(a), _box(b)
            return (_xmul(INF, _xsign(_xmul(a, c), _xmul(b, d))),
                    _xmul(INF, _xsign(_xmul(b, c), _signed(-1, _xmul(a, d)))))
        return k
    if 2 in (kc, kd) and ka < 2 and kb < 2:                        # a zero
        c, d = _box(c), _box(d)
        return (_xmul(PZERO, _xsign(_xmul(a, c), _xmul(b, d))),
                _xmul(PZERO, _xsign(_xmul(b, c), _signed(-1, _xmul(a, d)))))
    return _NANS


def _inv_special(z):
    """~z for z = 0, infinite or with a NaN. The numerator is 1 without an imaginary part, so the zeros have the signs of c, -d."""
    if INF in z or NINF in z:
        return (_cls(z[0])[0], 0, 0), (-_cls(z[1])[0], 0, 0)
    if NAN in z:
        return _NANS
    return (INF if z[0][0] > 0 else NINF), NAN


def _abs_special(x, y):
    """abs and norm: an infinity beside a NaN counts (hypot)."""
    return INF if x in (INF, NINF) or y in (INF, NINF) else NAN


def _sqrt_side(x, y):
    """DECISION D2: the sign of Im sqrt(x + iy). A zero y of either sign counts as +0: the principal value (DLMF 4.2)."""
    s, k = _cls(y)
    return s if k else 1


def _sqrt_special(x, y, side):
    """Annex G.6.4.2."""
    if y in (INF, NINF):
        return INF, y
    if x == INF:
        return INF, (NAN if y == NAN else (side, 0, 0))
    if x == NINF:
        return (NAN if y == NAN else PZERO), _signed(side, INF)
    return _NANS


def _direction(x, y):
    """A finite point with the argument that Annex G gives to a zero or infinite x + iy without NaN."""
    kx, ky = _cls(x)[1], _cls(y)[1]
    if kx == 2 or ky == 2:
        return (_signum(x), int(kx == 2), 0), (_signum(y), int(ky == 2), 0)
    return ((x[0], 1, 0), y) if not kx and not ky else (x, y)


def _power_special_real(x, y, c, turns, p, tick):
    """z^c, c real and not 0, z zero, infinite or with a NaN (complexfield.md 8.6, 9.3)."""
    pos = c[0] > 0
    if NAN in (x, y):
        if INF in (x, y) or NINF in (x, y):                        # exp(c (inf + i NaN))
            return (INF, NAN) if pos else (PZERO, PZERO)
        return _NANS
    if _finite((x, y)):
        return (PZERO, PZERO) if pos else (INF, NAN)
    a, b = _direction(x, y)
    j = _octant(a, b) + 8 * turns
    ss, S, cs, C = _turned(c, j, 24, tick)
    t = 1 if turns else _zero_sign(a, b, c)
    r = INF if pos else PZERO
    zero = PZERO
    if pos and (_cls(x)[1] == 1 or _cls(y)[1] == 1):
        # z = R + iy, y != 0 finite, R -> inf (or another half-axis): the angle is off by dT ~ 1/R, so where F = c T makes a part 0,
        # it is c |z|^c dT (-sin F or cos F) ~ R^(c-1): infinite for c > 1, a zero with this sign for c < 1
        dT = a[0] * b[0] if a[1] else -a[0] * b[0]
        t = dT * (cs if C[0] else -ss)
        if _sparse(((c[0], c[2]), (-c[1], 0)), 1)[0] > 0:
            zero = INF
    return _signed(cs, r) if C[0] else _signed(t, zero), _signed(ss, r) if S[0] else _signed(t, zero)


# ================================================================ + - * / (complexfield.md 4.2 - 4.4)

def neg(z):
    return _signed(-1, z[0]), _signed(-1, z[1])


def conjugate(z):
    return z[0], _signed(-1, z[1])


def _add_real(a, b, p):
    try:
        s, m, e = a
        t, n, f = b
        d = e - f
    except (TypeError, ValueError):                                # an infinity or NaN
        return _xadd(a, b, p)
    if m and n:
        if 0 <= d < 512:
            return _rn((s * m << d) + t * n, f, p)
        if -512 < d < 0:
            return _rn(s * m + (t * n << -d), e, p)
        return _xadd(a, b, p)
    if m:
        return _rn(s * m, e, p)
    if n:
        return _rn(t * n, f, p)
    return NZERO if s < 0 and t < 0 else PZERO


def add(z, w, p):
    return _add_real(z[0], w[0], p), _add_real(z[1], w[1], p)


def sub(z, w, p):
    return _add_real(z[0], _signed(-1, w[0]), p), _add_real(z[1], _signed(-1, w[1]), p)


def mul(z, w, p):
    try:
        (s, a, i), (t, b, j) = z
        (u, c, k), (v, d, l) = w
        g = i + k - j - l
        h = i + l - j - k
    except (TypeError, ValueError):
        return _mul_special(z, w, p)
    if a and b and c and d and -512 < g < 512 and -512 < h < 512:
        a *= s
        b *= t
        c *= u
        d *= v
        if g >= 0:
            re = _rn((a * c << g) - b * d, j + l, p)
        else:
            re = _rn(a * c - (b * d << -g), i + k, p)
        if h >= 0:
            return re, _rn((a * d << h) + b * c, j + k, p)
        return re, _rn(a * d + (b * c << -h), i + l, p)
    # a zero part, or far apart exponents
    s *= u
    t *= v
    return (_add_real((s, a * c, i + k), (-t, b * d, j + l), p),
            _add_real((s * u * v, a * d, i + l), (t * u * v, b * c, j + k), p))


def div(z, w, p):
    try:
        (s, a, i), (t, b, j) = z
        (u, c, k), (v, d, l) = w
        g = i - j
        h = k - l
    except (TypeError, ValueError):
        return _div_special(z, w, p)
    if a and b and c and d and -512 < g < 512 and -512 < h < 512:
        a *= s
        b *= t
        c *= u
        d *= v
        if g >= 0:
            a <<= g
            i = j
        else:
            b <<= -g
        if h >= 0:
            c <<= h
            k = l
        else:
            d <<= -h
        n = c * c + d * d
        i -= k
        re = a * c + b * d
        im = b * c - a * d
        return _rn_ratio(re, n, i, p) if re else PZERO, _rn_ratio(im, n, i, p) if im else PZERO
    if not c and not d:
        return _div_special(z, w, p)
    x, y = z
    c, d = w
    n = [_int(_xmul(c, c)), _int(_xmul(d, d))]
    res = []
    for q, r in ((_xmul(x, c), _xmul(y, d)), (_xmul(y, c), _signed(-1, _xmul(x, d)))):
        res.append(_far_ratio([_int(q), _int(r)], n, p) or (_zero_sum(q, r), 0, 0))
    return tuple(res)


def _far_ratio(num, den, p):
    """The quotient of two sums of terms (n, e), the denominator > 0, rounded; None if it is 0. complexfield.md 4.4."""
    P = p + 24
    A, ea, ta = _sparse(num, P)
    if not A:
        return None
    B, eb, tb = _sparse(den, P)
    if not ta and not tb and A.bit_length() + B.bit_length() < 16 * P:
        return _rn_ratio(A, B, ea - eb, p)
    s = 1 if A > 0 else -1
    A = abs(A)
    k = max(0, P + 1 + B.bit_length() - A.bit_length())
    q = (A << k) // B
    e = ea - eb - k
    # A and B are off by less than 2^-(P+3), q by less than 2^-P: 2^-(P-1) in all
    r = _accept(s * q, (q >> (P - 1)) + 1, e, p)
    if r is not None:
        return r
    if _near_half(q, (q >> (P - 1)) + 1, e):                       # above m/2?
        t = _sparse([(s * n, f) for n, f in num] + [(-n, f - EMAX - 2) for n, f in den], 1)[0]
        return _range(s, 1 << (p - 1), -EMAX - 1 - p, p, t > 0)
    # one breakpoint M is left: which side of it?
    sh = q.bit_length() - p
    M = 2 * (q >> sh) + 1
    e += sh - 1
    t = _sparse([(s * n, f) for n, f in num] + [(-M * n, f + e) for n, f in den], 1)[0]
    return _rn_beside(s * M, e, s * ((t > 0) - (t < 0)), p)


def inv(z, p):
    """1/z = (c - id)/(c^2 + d^2); the zeros have the signs of c and -d."""
    try:
        (s, c, k), (t, d, l) = z
        h = k - l
    except (TypeError, ValueError):
        return _inv_special(z)
    if c and d and -512 < h < 512:
        if h >= 0:
            c <<= h
            k = l
        else:
            d <<= -h
        n = c * c + d * d
        return _rn_ratio(s * c, n, -k, p), _rn_ratio(-t * d, n, -k, p)
    if not c and not d:
        return _inv_special(z)
    if not d:
        return _rn_ratio(s, c, -k, p), (-t, 0, 0)
    if not c:
        return (s, 0, 0), _rn_ratio(-t, d, -l, p)
    n = (c * c, 2 * k), (d * d, 2 * l)
    return _far_ratio(((s * c, k),), n, p), _far_ratio(((-t * d, l),), n, p)


# ================================================================ norm, abs (complexfield.md 4.5)

def norm(z, p):
    x, y = z
    if x.__class__ is str or y.__class__ is str:
        return _abs_special(x, y)
    A, e, t = _sparse(((x[1] * x[1], 2 * x[2]), (y[1] * y[1], 2 * y[2])), p)
    return _rn_beside(A, e, t, p)


def absolute(z, p):
    x, y = z
    if x.__class__ is str or y.__class__ is str:
        return _abs_special(x, y)
    a, b, d = x[1], y[1], x[2] - y[2]
    if a and b and -512 < d < 512:
        if d >= 0:
            a <<= d
            return _rn_root(a * a + b * b, 2 * y[2], 0, p)
        b <<= -d
        return _rn_root(a * a + b * b, 2 * x[2], 0, p)
    if not a or not b:
        x = x if a else y
        return _rn(x[1], x[2], p)
    A, e, t = _sparse(((a * a, 2 * x[2]), (b * b, 2 * y[2])), 2 * p + 2)
    return _rn_root(A, e, t, p)


# ================================================================ relative enclosures
# A "float" (m, e, k) stands for a real number t >= 0 with |log(t/(m 2^e))| <= k u, u = 2^-W; m = 0 is an exact zero.
# In this logarithmic measure the counts of products, quotients and roots add without second-order terms, and a sum of
# positive terms has the larger count of the two. Mantissas are cut to N = W + 1 bits: one more unit.
# A "ball" (mid, rad, e) stands for |t - mid 2^e| <= rad 2^e.

def _fmul(a, b, N):
    m = a[0] * b[0]
    if not m:
        return 0, 0, 0
    sh = m.bit_length() - N
    if sh > 0:
        return m >> sh, a[1] + b[1] + sh, a[2] + b[2] + 1
    return m, a[1] + b[1], a[2] + b[2]


def _fdiv(a, b, N):
    if not a[0]:
        return 0, 0, 0
    sh = N + 1 + b[0].bit_length() - a[0].bit_length()
    if sh < 0:
        sh = 0
    return (a[0] << sh) // b[0], a[1] - b[1] - sh, a[2] + b[2] + 1


def _fsqrt(a, N):
    m, e, k = a
    if not m:
        return 0, 0, 0
    sh = 2 * N - m.bit_length()
    if sh < 0:
        sh = 0
    if (e - sh) & 1:
        sh += 1
    return _isqrt(m << sh), (e - sh) >> 1, (k + 1 >> 1) + 1


def _fadd(a, b, N):
    m, e, k = a
    n, f, l = b
    if not m:
        return b
    if not n:
        return a
    d = m.bit_length() + e - n.bit_length() - f
    if d < 0:
        m, e, k, n, f, l, d = n, f, l, m, e, k, -d
    if d > N + 1:                                                  # n 2^f < 2^-(N-1+1) m 2^e
        return m, e, k + 1
    if l > k:
        k = l
    if e >= f:
        m = (m << (e - f)) + n
        e = f
    else:
        m += n << (f - e)
    sh = m.bit_length() - N
    if sh > 0:
        return m >> sh, e + sh, k + 1
    return m, e, k


def _fsum(T, N):
    """(sign, float) of an exact sum of terms (n, e)."""
    A, e, t = _sparse(T, N)
    s = 1
    if A < 0:
        s, A = -1, -A
    sh = A.bit_length() - N
    if sh > 0:
        return s, (A >> sh, e + sh, 2)
    return s, (A, e, 1 if t else 0)


def _fball(ball, W):
    """A ball (mid, rad, F) of _sage_log.py, mid > rad, as a float."""
    mid, rad, F = ball
    if not rad:
        return mid, -F, 0
    if mid <= rad:
        raise ArithmeticError('enclosure too wide')
    return mid, -F, (rad << W) // (mid - rad) + 1


def _accept(mid, rad, e, p):
    """mid*2^e rounded, if every number of the ball rounds to the same one; else None."""
    if mid < 0:
        s = -1
        mid = -mid
    else:
        s = 1
    sh = mid.bit_length() - p
    # below a power of 2 the gaps are half as wide: 4 rad < half a unit covers it
    if sh < 4 or rad >> (sh - 3):
        return None
    low = mid & ((1 << sh) - 1)
    d = low - (1 << (sh - 1))
    if -rad <= d <= rad:
        return None
    q = mid >> sh
    if d > 0:
        q += 1
        if q >> p:
            q >>= 1
            sh += 1
    e += sh
    if -EMAX <= e + p <= EMAX:
        return s, q, e
    above = False
    if e + p == -EMAX - 1 and q == 1 << (p - 1):                   # rounded to m/2: the ball must be on one side of it
        d = mid - (q << sh)
        above = d > rad
        if not above and d > -rad:
            return None
    return _range(s, q, e, p, above)


def _near_half(mid, rad, e):
    """Does the narrow ball mid*2^e, rad*2^e contain m/2 or -m/2, half of the smallest number?"""
    mid = abs(mid)
    k = -EMAX - 2 - e
    if k < 0 or abs(k - mid.bit_length()) > 2 or 4 * rad > mid:
        return False
    return abs(mid - (1 << k)) <= rad


def _ball(s, f, W):
    """The ball of s times a float; None if the count is too large to say anything."""
    m, e, k = f
    if k.bit_length() > W - 3:
        return s * m, m, e
    # exp(k u) - 1 <= k u + (k u)^2
    return s * m, (m * (k + (k * k >> W) + 1) >> W) + 1, e


def _loop(parts, p, tick, capped=False, half=None):
    """The precision loop. parts(W) gives for each part a ball, or (s, None) for an exact zero of sign s. A part that has been
    accepted is kept. capped: stop at W = 8p + 512 + (bits lost).
    half(i), asked if the ball of part i contains +-m/2, m the smallest number: is |part i| > m/2? It decides exactly where the part
    can be m/2 times (1 + tiny), so that no enclosure of a sensible size would tell (complexfield.md 4.7)."""
    W = p + 20
    got = None
    first = True
    while True:
        if tick is not None:
            tick(1 + (W >> 6) ** 2)
        P = parts(W)
        if got is None:
            got = [None] * len(P)
        lost = 0
        for i, b in enumerate(P):
            if got[i] is None:
                if b[1] is None:
                    got[i] = b[0], 0, 0
                    continue
                r = _accept(b[0], b[1], b[2], p)
                if r is None and half is not None and _near_half(b[0], b[1], b[2]):
                    r = _range(1 if b[0] > 0 else -1, 1 << (p - 1), -EMAX - 1 - p, p, half(i))
                elif r is None:
                    # bits that the enclosure has less than expected
                    n = W - max(0, abs(b[0]).bit_length() - b[1].bit_length())
                    if capped and W >= 8 * p + 512 + n:
                        # rounded midpoint; a breakpoint inside is taken for the value, ties to even
                        t = _lg._round(1 if b[0] > 0 else -1, abs(b[0]), b[2], p + 1, 'N')
                        r = _rn(t[0] * t[1], t[2], p)
                    elif n > lost:
                        lost = n
                got[i] = r
        if None not in got:
            return tuple(got)
        W = W + max(32, lost) if first else 2 * W
        first = False


def _part(s, f, W):
    """What _loop wants for s times a float."""
    return _ball(s, f, W) if f[0] else (s, None)


# ================================================================ real kernels (complexfield.md 5.3)

def _every(bits):
    w = (bits >> 6) + 1
    return max(1, _CHUNK // (2 * w * w))


def _exp(s, m, e, W, tick):
    """exp(s*m*2^e) as a float, m > 0.
    Units 2^-Q. The reduced t has an error <= 3; the terms t^n/n! errors 3, 4, 2, 2, ...; N terms and the tail <= 2N + 7;
    the sum is >= 1, and each of j squarings doubles the relative error and adds less than a unit: (2N + 8) 2^j in all."""
    top = m.bit_length() + e
    if top > 64:                                                   # out of the range whatever the factor is: 5.4
        return 1 << W, s << 66, 1
    if top < -W - 2:
        return 1 << W, -W, 1
    J = _isqrt(W) * 3 // 4
    j = J + top if top < 0 else J
    if j < 0:
        j = 0
    Q = W + j + J.bit_length() + 4
    kb = top + 2 if top > 0 else 2
    F = Q + kb
    k, r = divmod(_shift(s * m, e + F), _lg.ln2_ball(F, tick)[0])
    t = r >> (kb + j)
    S = (1 << Q) + t
    a = t
    n = 1
    step = _every(Q) if tick is not None else 0
    while a:
        n += 1
        a = a * t // (n << Q)
        S += a
        if step and not n % step:
            tick(_CHUNK)
    for i in range(j):
        S = S * S >> Q
        if step and not (i + 1) % step:
            tick(_CHUNK)
    return S, k - Q, ((2 * n + 8 << j) >> (Q - W)) + 2


def _versine(R, L, Q, g, tick):
    """r = R 2^-(L+Q), 2^(Q-1) <= R < 2^Q, L >= 0, error of R <= 2 units. Returns (B, C, k): with g = -1 sin r = B 2^-(L+Q) and
    cos r = C 2^-Q, with g = 1 sinh r and cosh r; k relative units 2^-Q for each.
    v = 1 - cos t (cosh t - 1) from its series in t = r/2^j, then v(2t) = 2v(2 -+ v). V = v 4^(remaining doublings) 4^L
    stays in [1/9, 0.55], so an error is not enlarged: slope 1 - v, or 1 + v with product < 1.2 in all.
    U = r^2: 5 units; series 1.2 N + 2; V <= 5 + N, then 1 per doubling: errV <= 2 (4 + N + 2j).
    B^2 = V (2 -+ v): slope <= 3.1, value >= 1/5, so B has a relative error <= 8 errV + 8, and C less than that."""
    j = (_isqrt(Q) >> 1) - L
    if j < 0:
        j = 0
    sh = 2 * (L + j)
    U = R * R >> Q
    t = U >> sh if sh < Q else 0
    G = a = 1 << Q
    n = 1
    step = _every(Q) if tick is not None else 0
    while True:
        a = a * t // ((2 * n + 1) * (2 * n + 2) << Q)
        if not a:
            break
        G += a if g > 0 or not n & 1 else -a
        n += 1
        if step and not n % step:
            tick(_CHUNK)
    V = U * G >> (Q + 1)
    for i in range(j):
        d = V * V >> (Q + 1 + sh)
        V = V + d if g > 0 else V - d
        sh -= 2
        if step and not (i + 1) % step:
            tick(_CHUNK)
    v = V >> sh if sh < Q else 0
    two = 2 << Q
    B = _isqrt(V * (two + v if g > 0 else two - v))
    C = (1 << Q) + v if g > 0 else (1 << Q) - v
    return B, C, 16 * (4 + n + 2 * j) + 8


def _vers_bits(W):
    """Guard bits that make the count of _versine small."""
    return 9 + (_isqrt(W) >> 3).bit_length()


def _sincos(m, e, W, tick):
    """sin and cos of x = m*2^e, m > 0: (sign, float, sign, float). No float is 0."""
    top = m.bit_length() + e
    Q = W + _vers_bits(W)
    if top < 0:
        q = 0
        s = 1
        L = -top
        R = _shift(m, Q - m.bit_length())
    else:
        if top > REDUCE:
            raise NotImplementedError("the sine and cosine of a number of 2^(2^24) or more are not available in sagebrush yet")
        F = Q + top + 16
        while True:
            if F > 1 << 16 and tick is not None:
                tick((F >> 6) ** 2)                                # before pi is computed; it ticks inside, too
            P = _lg.pi_ball(F, tick)[0]
            X = _shift(m, e + F + 1)                               # x/(pi/2) = X/P, both in units 2^-(F+1)
            q = (2 * X + P) // (2 * P)
            r = X - q * P                                          # error <= 1 + 2q <= 2^(top+3) units
            s = 1
            if r < 0:
                s, r = -1, -r
            b = r.bit_length()
            if b >= Q + top + 3:
                break
            F += Q + top + 11 - b
        L = F + 1 - b
        R = r >> (b - Q)
    B, C, k = _versine(R, L, Q, -1, tick)
    k = (k >> (Q - W)) + 2
    a = (B, -L - Q, k)
    c = (C, -Q, k)
    q &= 3
    if not q:
        return s, a, 1, c
    if q == 1:
        return 1, c, -s, a
    if q == 2:
        return -s, a, -1, c
    return -1, c, s, a


def _sinhcosh(m, e, W, tick):
    """sinh and cosh of x = m*2^e, m > 0, as floats."""
    top = m.bit_length() + e
    if top > 0:                                                    # x >= 1: exp(x) -+ exp(-x), coth 1 < 4/3
        a = _exp(1, m, e, W, tick)
        E, f, k = a
        if top > 64:
            return a, a
        b = E.bit_length()
        d = 2 * (b + f - 1)                                        # exp(-2x) <= 2^-d
        if d > W + 2:
            a = (E, f - 1, k + 1)
            return a, a
        i = (1 << 2 * b) // E                                      # exp(-x) = i 2^(-2b-f)
        g = b + b + f + f                                          # exp(x) = E 2^g in the units of i
        E <<= g
        return (E - i, -2 * b - f - 1, (4 * k + 2) // 3 + 3), (E + i, -2 * b - f - 1, k + 2)
    Q = W + _vers_bits(W)
    B, C, k = _versine(_shift(m, Q - m.bit_length()), -top, Q, 1, tick)
    k = (k >> (Q - W)) + 2
    return (B, top - Q, k), (C, -Q, k)


# ================================================================ above half of the smallest number? (complexfield.md 4.7)
# m = 2^(-EMAX-1). A polynomial is a list of terms (n, e) = n*2^e, as in _sparse.

def _times(A, B):
    return [(a * b, e + f) for a, e in A for b, f in B]


def _signs(T, R):
    """The sign of the sum of T, where the rest left out of it is at most the sum of |t|, t in R; 0 if that does not tell."""
    R = [(abs(n), e) for n, e in R]
    if _sparse(T + [(-n, e) for n, e in R], 1)[0] > 0:
        return 1
    return -1 if _sparse(T + R, 1)[0] < 0 else 0


def _above_square(A, B, C, g):
    """A - S B + S^2 C > 0? S = sin(m/2)^2 for g = -1, sinh(m/2)^2 for g = 1: the sum of -(-1)^j m^(2j)/(2 (2j)!), or of
    m^(2j)/(2 (2j)!), j >= 1. The rest after k terms is less than twice the next term."""
    k = 2
    while True:
        F = 2 * _factorial(2 * k + 2)
        S = [((g if not j & 1 else 1) * (F // (2 * _factorial(2 * j))), -2 * j * (EMAX + 1)) for j in range(1, k + 1)]
        one = [(F, 0)]
        T = _times(_times(one, one), A) + _times(_times(S, S), C) + [(-n, e) for n, e in _times(_times(one, S), B)]
        # |d/dS| <= |B| + |C|, as 2S + rest < 1
        t = _signs(T, _times([(2 * F, -2 * (k + 1) * (EMAX + 1))], B + C))
        if t:
            return t > 0
        k += 1


def _above_tangent(U, V, g):
    """U cos m - V sin m > 0 for g = -1, U cosh m - V sinh m > 0 for g = 1? The rests of both series after the terms j <= k are
    less than twice the next term m^(2k+2)/(2k+2)! of the first one."""
    k = 1
    while True:
        F = _factorial(2 * k + 2)
        c = [((g if j & 1 else 1) * (F // _factorial(2 * j)), -2 * j * (EMAX + 1)) for j in range(k + 1)]
        s = [((-g if j & 1 else -1) * (F // _factorial(2 * j + 1)), -(2 * j + 1) * (EMAX + 1)) for j in range(k + 1)]
        t = _signs(_times(U, c) + _times(V, s), _times([(2, -2 * (k + 1) * (EMAX + 1))], U + V))
        if t:
            return t > 0
        k += 1


# ================================================================ exp, circular and hyperbolic functions (complexfield.md 5)

def _finite(z):
    return z[0].__class__ is not str and z[1].__class__ is not str


def _times_i(z):
    return _signed(-1, z[1]), z[0]


def _times_minus_i(z):
    return z[1], _signed(-1, z[0])


def exp(z, p, tick=None):
    x, y = z = _field(z, p)
    if not _finite(z):
        return _exp_special(x, y, p, tick)

    def parts(W):
        E = _exp(x[0], x[1], x[2], W, tick) if x[1] else (1 << W, -W, 0)
        if not y[1]:
            return _ball(1, E, W), (y[0], None)
        ss, S, cs, C = _sincos(y[1], y[2], W, tick)
        N = W + 1
        return _ball(cs, _fmul(E, C, N), W), _ball(ss * y[0], _fmul(E, S, N), W)
    return _loop(parts, p, tick)


def _circular(kind, x, y, p, tick):
    """The six circular functions at x + iy, finite, not a pole. s = sin x, c = cos x, S = sinh y, C = cosh y."""
    def parts(W):
        N = W + 1
        if x[1]:
            ss, s, cs, c = _sincos(x[1], x[2], W, tick)
        else:
            ss, s, cs, c = 1, (0, 0, 0), 1, (1 << W, -W, 0)
        S, C = _sinhcosh(y[1], y[2], W, tick) if y[1] else ((0, 0, 0), (1 << W, -W, 0))
        ss *= x[0]
        sy = y[0]
        if kind == 'sin':
            return _part(ss, _fmul(s, C, N), W), _part(cs * sy, _fmul(c, S, N), W)
        if kind == 'cos':
            return _part(cs, _fmul(c, C, N), W), _part(-ss * sy, _fmul(s, S, N), W)
        a = c if kind in ('tan', 'sec') else s
        D = _fadd(_fmul(a, a, N), _fmul(S, S, N), N)
        if kind == 'tan' or kind == 'cot':
            return (_part(ss * cs, _fdiv(_fmul(s, c, N), D, N), W),
                    _part(sy if kind == 'tan' else -sy, _fdiv(_fmul(S, C, N), D, N), W))
        if kind == 'sec':
            return (_part(cs, _fdiv(_fmul(c, C, N), D, N), W), _part(ss * sy, _fdiv(_fmul(s, S, N), D, N), W))
        return (_part(ss, _fdiv(_fmul(s, C, N), D, N), W), _part(-cs * sy, _fdiv(_fmul(c, S, N), D, N), W))

    if (kind == 'cos' or kind == 'sec') and x[1] and y[1] and (
            x[1].bit_length() + x[2] < -p - 4 and y[1].bit_length() + y[2] < -p - 4):
        # the imaginary part is -+xy (1 + tiny), and xy can be a breakpoint or m/2: complexfield.md 5.4
        t = _sparse(((y[1], y[2]), (-x[1], x[2])), 1)[0]
        t = -1 if not t else 1 if (t > 0) == (kind == 'cos') else -1
        s = x[0] * y[0] if kind == 'sec' else -x[0] * y[0]
        im = _rn_beside(s * x[1] * y[1], x[2] + y[2], s * t, p)
        return _loop(lambda W: parts(W)[:1], p, tick)[0], im
    return _loop(parts, p, tick)


def _make_direct():
    # hyperbolic from circular (DLMF 4.28.8-13): name -> circular name, what is done to f(iz)
    same = lambda z: z
    table = {'sin': ('sin', same, same), 'cos': ('cos', same, same), 'tan': ('tan', same, same),
             'cot': ('cot', same, same), 'sec': ('sec', same, same), 'csc': ('csc', same, same),
             'sinh': ('sin', _times_i, _times_minus_i), 'cosh': ('cos', _times_i, same),
             'tanh': ('tan', _times_i, _times_minus_i), 'coth': ('cot', _times_i, _times_i),
             'sech': ('sec', _times_i, same), 'csch': ('csc', _times_i, _times_i)}

    def one(name):
        kind, into, back = table[name]
        poles = kind in ('cot', 'csc')

        def f(z, p, tick=None):
            z = _field(z, p)
            if not _finite(z):
                return _direct_special(name, z, p, tick)
            if poles and not z[0][1] and not z[1][1]:
                return inv(z, p)
            x, y = into(z)
            return back(_circular(kind, x, y, p, tick))
        f.__name__ = f.__qualname__ = name
        f.__doc__ = name + '(z) for a complex z, both parts correctly rounded.'
        return f
    return [one(name) for name in table]


sin, cos, tan, cot, sec, csc, sinh, cosh, tanh, coth, sech, csch = _make_direct()


def _cis(r, y, p, tick):
    """r cis y for r = INF or a zero and finite y: only signs."""
    if not y[1]:
        return r, (y if r == INF else (y[0], 0, 0))
    ss, S, cs, C = _sincos(y[1], y[2], 24, tick)
    return _signed(cs, r), _signed(ss * y[0], r)


def _exp_special(x, y, p, tick):
    """Annex G.6.3.1."""
    kx, ky = _cls(x)[1], _cls(y)[1]
    if kx == 2:
        r = INF if x == INF else PZERO
        if ky < 2:
            return _cis(r, y, p, tick)
        return (INF, NAN) if x == INF else (PZERO, (_cls(y)[0], 0, 0))
    if kx == 3 and ky == 0:
        return NAN, y
    return _NANS


def _hyp_special(name, x, y, p, tick):
    """sinh, cosh, tanh for x, y with sign +, not both finite (Annex G.6.2.4-6)."""
    kx, ky = _cls(x)[1], _cls(y)[1]
    if name == 'tanh':
        if kx == 2:
            if ky < 2 and y[1]:                                    # 1 + i 0 sin 2y
                ss, S, cs, C = _sincos(y[1], y[2], 24, tick)
                return _rn(1, 0, p), (ss * cs, 0, 0)
            return _rn(1, 0, p), PZERO
        return (NAN, y) if kx == 3 and not ky else _NANS
    if kx == 2:
        return _cis(INF, y, p, tick) if ky < 2 else (INF, NAN)
    if name == 'sinh':
        return (PZERO, NAN) if not kx else (NAN, y) if not ky else _NANS
    return (NAN, PZERO) if not kx or not ky else _NANS


def _direct_special(name, z, p, tick):
    if name in ('sinh', 'cosh', 'tanh'):
        # f(conj z) = conj f(z), f odd or even
        sx, sy = _cls(z[0])[0], _cls(z[1])[0]
        a, b = _hyp_special(name, _signed(sx, z[0]), _signed(sy, z[1]), p, tick)
        if name == 'cosh':
            return a, _signed(sx * sy, b)
        return _signed(sx, a), _signed(sy, b)
    if name == 'cos':
        return _direct_special('cosh', _times_i(z), p, tick)
    if name in ('sin', 'tan'):
        return _times_minus_i(_direct_special(name + 'h', _times_i(z), p, tick))
    g = {'coth': 'tanh', 'sech': 'cosh', 'csch': 'sinh', 'cot': 'tan', 'sec': 'cos', 'csc': 'sin'}[name]
    return inv(_direct_special(g, z, p, tick), p)


# ================================================================ arg and log (complexfield.md 6)

def _signum(x):
    return _cls(x)[0]


def arg(z, p, tick=None):
    x, y = _field(z, p)
    if NAN in (x, y):
        return NAN
    x, y = _direction(x, y)
    if not y[1] and x[0] > 0:
        return y

    def parts(W):
        return (_ball(y[0], _fball(_lg.arg_ball(x, y, W + 2, tick), W), W),)

    def half(i):                                                   # x > 0; |y| > x m/2 is more than x tan(m/2), too
        return _sparse(((y[1], y[2]), (-x[1], x[2] - EMAX - 2)), 1)[0] > 0
    return _loop(parts, p, tick, False, half)[0]


def _in_range(z, p, f, *args):
    """z = f(*args, p, 'N'), numbers of p bits without a range, put into the range. If a part is m/2, mode 'A', the same value rounded
    away from zero, says whether the value is above m/2: just then it is another number."""
    x, y = z
    if x.__class__ is not str and y.__class__ is not str and -EMAX <= x[2] + p <= EMAX and -EMAX <= y[2] + p <= EMAX:
        return z
    res = []
    for i, t in enumerate(z):
        if t.__class__ is not str and t[1] and not -EMAX <= t[2] + p <= EMAX:
            above = t[2] + p == -EMAX - 1 and t[1] == 1 << (p - 1) and f(*args, p, 'A')[i] != t
            t = _range(t[0], t[1], t[2], p, above)
        res.append(t)
    return tuple(res)


def log(z, p, tick=None):
    if NAN in z and (INF in z or NINF in z):                       # G.6.3.2
        return INF, NAN
    z = _field(z, p)
    return _in_range(_lg.complex_log(z, p, 'N', tick), p, _lg.complex_log, z)


def log_base(z, b, p, tick=None):
    return exact_log_base(_field(z, p), _field(b, p), p, tick)


def exact_log_base(z, b, p, tick=None):
    """log_base of the numbers themselves, not rounded to the field first."""
    return _in_range(_lg.complex_log_base(z, b, p, 'N', tick), p, _lg.complex_log_base, z, b)


# ================================================================ sqrt (complexfield.md 4.6)

def sqrt(z, p):
    x, y = z = _field(z, p)
    side = _sqrt_side(x, y)
    if not _finite(z):
        return _sqrt_special(x, y, side)
    if not y[1]:
        if not x[1]:
            return PZERO, PZERO
        r = _rn_root(x[1], x[2], 0, p)
        return (r, (side, 0, 0)) if x[0] > 0 else (PZERO, _signed(side, r))

    def parts(W):
        N = W + 1
        r = _fsqrt(_fsum(((x[1] * x[1], 2 * x[2]), (y[1] * y[1], 2 * y[2])), N)[1], N)
        m, e, k = _fadd(r, (x[1], x[2], 0), N)
        U = _fsqrt((m, e - 1, k), N)
        V = _fdiv((y[1], y[2] - 1, 0), U, N)
        if x[0] < 0:
            U, V = V, U
        return _ball(1, U, W), _ball(side, V, W)

    def half(i):                                                   # V > M = m/2: (y/2V)^2 - V^2 = |x| falls with V
        return _sparse(((y[1] * y[1], 2 * y[2]), (-x[1], x[2] - 2 * EMAX - 2), (-1, -4 * EMAX - 6)), 1)[0] > 0
    return _loop(parts, p, None, False, half)


def sqrt_all(z, p):
    s = sqrt(z, p)
    return [s, neg(s)] if _cls(s[0])[1] or _cls(s[1])[1] else [s]


# ================================================================ inverse functions (complexfield.md 7)

def _cut_side(kind, x, y, on_cut):
    """DECISION D1: the sign that stands for the sign of Im w when an inverse function is evaluated at w = x + iy.
    Off the cuts the sign of y, of a zero too. On a cut (y = +-0) the zero has no sign, and the cut belongs to the side that is
    reached last when its finite end is circled counter-clockwise (Kahan, counter-clockwise continuity):
    kind 'sin' (arcsin, arccos, arctanh, cuts x < -1 and x > 1): below for x > 0, above for x < 0; so also arccoth = arctanh(1/w).
    kind 'cosh' (arccosh, cut x < 1): above."""
    s, k = _cls(y)
    if k or not on_cut:
        return s
    return 1 if kind == 'cosh' else -_signum(x)


def _above_one(x):
    """|x| > 1, for any x without NaN."""
    k = _cls(x)[1]
    if k != 1:
        return k == 2
    t = x[1].bit_length() + x[2]
    return t > 1 or t == 1 and x[1] != 1 << (x[1].bit_length() - 1)


def _flog1p(t, W, tick):
    """log(1 + t) of a float t > 0. The condition number of log(1 + t) in t is below 1."""
    m, e, k = t
    if m.bit_length() + e < 0:
        a, b, c = _fball(_lg.log1p_ball(m, -e, W + 3, tick), W)
        return a, b, c + k
    m, e, l = _fadd((1, 0, 0), (m, e, 0), W + 1)                   # rounding 1 + t >= 3/2: at most 1/(log 3/2) < 3 each
    a, b, c = _fball(_lg.log_ball(m, e, W + 3, tick), W)
    return a, b, c + k + 3 * l


def _fatan2(y, sx, x, W, tick):
    """The angle in [0, pi] of the point sx*x + iy, floats >= 0, not both 0. Condition number <= 1."""
    if not y[0] and sx > 0:
        return 0, 0, 0
    a, b, c = _fball(_lg.arg_ball((sx, x[0], x[1] if x[0] else 0), (1, y[0], y[1] if y[0] else 0), W + 2, tick), W)
    return a, b, c + x[2] + y[2]


def _asin_kernel(x, y, by_norm, W, tick):
    """complexfield.md 7.1, 7.4. w = x + iy, or |Re w| = x/n, |Im w| = y/n with n = x^2 + y^2; x, y >= 0 as (m, e), finite, w not infinite.
    Returns floats (h, x, q): h = log(alpha + sqrt(alpha^2 - 1)), and q with |beta|/sqrt(1 - beta^2) = x/q."""
    N = W + 1
    X, Y = (x[0], x[1], 0), (y[0], y[1], 0)
    if by_norm:
        one = [(x[0] * x[0], 2 * x[1]), (y[0] * y[0], 2 * y[1])]
        n = _fsum(one, N)[1]
    else:
        one = [(1, 0)]
        n = (1, 0, 0)
    X1 = _fsum(one + [x], N)[1]
    s, X2 = _fsum(one + [(-x[0], x[1])], N)
    if y[0]:
        y2 = _fmul(Y, Y, N)
        a = _fdiv(y2, _fadd(_fsqrt(_fadd(_fmul(X1, X1, N), y2, N), N), X1, N), N)
        b = _fadd(_fsqrt(_fadd(_fmul(X2, X2, N), y2, N), N), X2, N)
        c = _fdiv(y2, b, N)
    else:
        a = c = (0, 0, 0)
        b = (X2[0], X2[1] + 1, X2[2])
    if s < 0:                                                      # x > 1
        b, c = c, b
    m = _fadd(a, c, N)
    d = _fadd(a, b, N)
    m = (m[0], m[1] - 1, m[2])
    d = (d[0], d[1] - 1, d[2])
    q = _fsqrt(_fmul(d, _fadd(_fadd(n, m, N), X, N), N), N)
    if not m[0]:
        return (0, 0, 0), X, q
    if by_norm:
        m = _fdiv(m, n, N)
    t = _fadd(m, _fsqrt(_fmul(m, _fadd(m, (1, 1, 0), N), N), N), N)
    return _flog1p(t, W, tick), X, q


def _asin_values(x, y, by_norm, p, tick, want):
    """For w = x + iy, or w = (x + iy)/|x + iy|^2 if by_norm: the pair (angle, h), h = |Im arcsin w|, angle = |Re arcsin w| if
    want = 'sin', Re arccos w if want = 'cos'; both >= 0 and rounded. y >= 0 is |y|, x keeps its sign. No NaN."""
    kx, ky = _cls(x)[1], _cls(y)[1]
    size = max(kx, ky)
    if size != 1:
        if (size == 2) != by_norm:                                 # w is infinite: the angle is that of its direction
            h = INF
            a, b = _direction(x, y)
        else:                                                      # w = 0
            h = PZERO
            a, b = PZERO, _ONE
        if want == 'sin':
            a, b = b, (1, a[1], a[2])
        return arg((a, b), p, tick), h
    X, Y = (x[1], x[2]), (y[1], y[2])

    def parts(W):
        h, u, q = _asin_kernel(X, Y, by_norm, W, tick)
        t = _fatan2(u, 1, q, W, tick) if want == 'sin' else _fatan2(q, x[0], u, W, tick)
        return _part(1, t, W), _part(1, h, W)

    def half(i):
        # w is on the hyperbola with the angle, and on the ellipse with h; by_norm multiplied by n^2: complexfield.md 4.7
        one = [(1, 0)]
        xx, yy = [(X[0] * X[0], 2 * X[1])], [(Y[0] * Y[0], 2 * Y[1])]
        n = xx + yy
        nn = _times(n, n) if by_norm else one                      # n^2 and n^2 |w|^2
        minus = [(-1, 0)]
        if not i and want == 'sin':
            return _above_square(xx, nn + n, nn, -1)
        if not i:
            return _above_square(yy, n + _times(minus, nn), _times(minus, nn), -1)
        return _above_square(yy, nn + _times(minus, n), _times(minus, nn), 1)
    return _loop(parts, p, tick, False, half)


def _reciprocal(z):
    """The point (x, -y) with the direction of 1/z; a NaN beside an infinity becomes 0, as 1/z = 0 then."""
    x, y = z
    if INF in z or NINF in z:
        x, y = [(1, 0, 0) if t == NAN else t for t in z]
    return x, _signed(-1, y)


def _w_above_one(x, y, by_norm):
    """On the real axis (y = +-0): |Re w| > 1?"""
    if not by_norm:
        return _above_one(x)
    k = _cls(x)[1]
    return not k or k == 1 and not _above_one(x) and not _is_one(x)


def _is_one(x):
    return x[1].bit_length() + x[2] == 1 and x[1] == 1 << (x[1].bit_length() - 1)


def _arcsin_w(x, y, by_norm, p, tick):
    side = _cut_side('sin', x, y, _w_above_one(x, y, by_norm))
    a, h = _asin_values(x, _signed(_signum(y), y), by_norm, p, tick, 'sin')
    return _signed(_signum(x), a), _signed(side, h)


def _arccos_w(x, y, by_norm, p, tick):
    side = _cut_side('sin', x, y, _w_above_one(x, y, by_norm))
    a, h = _asin_values(x, _signed(_signum(y), y), by_norm, p, tick, 'cos')
    return a, _signed(-side, h)


def _arccosh_w(x, y, by_norm, p, tick):
    side = _cut_side('cosh', x, y, _signum(x) < 0 or not _w_above_one(x, y, by_norm) and not _one_w(x, y))
    a, h = _asin_values(x, _signed(_signum(y), y), by_norm, p, tick, 'cos')
    return h, _signed(side, a)


def _one_w(x, y):
    return _finite((x, y)) and _is_one(x)


def _nan_inverse(name, x, y):
    """arcsinh, arccosh, arctanh with a NaN part (Annex G.6.2.1-3), for a sign + of the other part."""
    kx, ky = _cls(x)[1], _cls(y)[1]
    if name == 'arctanh':
        if ky == 3 and (kx == 0 or kx == 2):
            return PZERO, NAN
        return (PZERO, 'pi/2') if ky == 2 else _NANS
    if kx == 2 or ky == 2:
        return INF, NAN
    if name == 'arcsinh' and not ky:
        return NAN, PZERO
    return _NANS


def _nan_arc(name, z, p, tick):
    x, y = z
    sx, sy = _signum(x), _signum(y)
    a, b = _nan_inverse(name, _signed(sx, x), _signed(sy, y))
    if b == 'pi/2':
        b = arg((PZERO, _ONE), p, tick)
    return (a if name == 'arccosh' else _signed(sx, a)), _signed(sy, b)


def _arctanh_w(x, y, by_norm, p, tick):
    """arctanh(w), or arctanh(1/w) if by_norm (with (x, y) = (x, -y) of w). complexfield.md 7.2, 7.3."""
    kx, ky = _cls(x)[1], _cls(y)[1]
    sx = x[0] if kx < 2 else _signum(x)
    side = _cut_side('sin', x, y, _w_above_one(x, y, by_norm))
    size = max(kx, ky)
    if size == 2 or not size:
        if (size == 2) != by_norm:                                 # w infinite: +-0 +- i pi/2
            return (sx, 0, 0), _signed(side, arg((PZERO, _ONE), p, tick))
        return (sx, 0, 0), (side, 0, 0)
    if not ky and _is_one(x):
        return _signed(sx, INF), (side, 0, 0)
    X, Y = (x[1], x[2]), (y[1], y[2])
    xx, yy = (X[0] * X[0], 2 * X[1]), (Y[0] * Y[0], 2 * Y[1])
    g = -1 if by_norm else 1

    def parts(W):
        N = W + 1
        if kx:
            D = _fsum([(1, 0), (-2 * X[0], X[1]), xx, yy], N)[1]
            a, b, c = _flog1p(_fdiv((X[0], X[1] + 2, 0), D, N), W, tick)
            re = _ball(sx, (a, b - 2, c), W)
        else:
            re = (sx, None)
        s, d = _fsum([(g, 0), (-g * xx[0], xx[1]), (-g * yy[0], yy[1])], N)
        if not d[0]:
            d = (0, 0, 0)
        a, b, c = _fatan2((Y[0], Y[1] + 1, 0) if ky else (0, 0, 0), s, d, W, tick)
        return re, _part(side, (a, b - 1, c), W)

    def half(i):                                                   # tanh(2 Re) = 2x/(1 + n), tan(2 Im) = 2y/(g (1 - n)): 4.7
        if not i:
            return _above_tangent([(X[0], X[1] + 1)], [(1, 0), xx, yy], 1)
        return _above_tangent([(Y[0], Y[1] + 1)], [(g, 0), (-g * xx[0], xx[1]), (-g * yy[0], yy[1])], -1)
    return _loop(parts, p, tick, False, half)


def _has_nan(z):
    return NAN in z


def arcsinh(z, p, tick=None):
    z = _field(z, p)
    if _has_nan(z):
        return _nan_arc('arcsinh', z, p, tick)
    x, y = _times_minus_i(z)
    return _times_i(_arcsin_w(x, y, False, p, tick))


def arcsin(z, p, tick=None):
    z = _field(z, p)
    if _has_nan(z):
        return _times_minus_i(arcsinh(_times_i(z), p, tick))
    return _arcsin_w(z[0], z[1], False, p, tick)


def arccosh(z, p, tick=None):
    z = _field(z, p)
    if _has_nan(z):
        return _nan_arc('arccosh', z, p, tick)
    return _arccosh_w(z[0], z[1], False, p, tick)


def arccos(z, p, tick=None):
    x, y = z = _field(z, p)
    if _has_nan(z):
        # G.6.1.1
        if y == NAN and _cls(x)[1] == 0:
            return arg((PZERO, _ONE), p, tick), NAN
        if x == NAN and _cls(y)[1] == 2:
            return NAN, _signed(-1, y)
        if y == NAN and _cls(x)[1] == 2:
            return NAN, NINF
        return _NANS
    return _arccos_w(x, y, False, p, tick)


def arctanh(z, p, tick=None):
    z = _field(z, p)
    if _has_nan(z):
        return _nan_arc('arctanh', z, p, tick)
    return _arctanh_w(z[0], z[1], False, p, tick)


def arctan(z, p, tick=None):
    return _times_minus_i(arctanh(_times_i(z), p, tick))


def _of_reciprocal(name, f):
    def g(z, p, tick=None):
        x, y = _reciprocal(_field(z, p))
        if NAN in (x, y):
            return _NANS
        return f(x, y, True, p, tick)
    g.__name__ = g.__qualname__ = name
    g.__doc__ = name + '(z) = arc function of 1/z, both parts correctly rounded; 1/z itself is not rounded.'
    return g


arccoth = _of_reciprocal('arccoth', _arctanh_w)
arcsech = _of_reciprocal('arcsech', _arccosh_w)
arccsc = _of_reciprocal('arccsc', _arcsin_w)
arcsec = _of_reciprocal('arcsec', _arccos_w)


def arccsch(z, p, tick=None):
    """arcsinh(1/z) = i arccsc(iz)"""
    if z[0] in (PZERO, NZERO) and z[1] in (PZERO, NZERO):          # the zeros of iz are not those of a turned z
        return _signed(z[0][0], INF), _signed(-1, z[1])
    return _times_i(arccsc(_times_i(z), p, tick))


def arccot(z, p, tick=None):
    """arctan(1/z) = i arccoth(iz)"""
    if z[0] in (PZERO, NZERO) and z[1] in (PZERO, NZERO):
        return _signed(z[0][0], arg((PZERO, _ONE), p, tick)), _signed(-1, z[1])
    return _times_i(arccoth(_times_i(z), p, tick))


# ================================================================ powers (complexfield.md 8)
# A real exponent c is (num, den, exp) = num/den * 2^exp, den > 0.

def _octant(x, y):
    """j with arg(x + iy) = j pi/4 (y = -0 is below the cut), or None. Finite, not both 0."""
    if not y[1]:
        return 0 if x[0] > 0 else 4 * y[0]
    if not x[1]:
        return 2 * y[0]
    m, e = x[1], x[2]
    n, f = y[1], y[2]
    if m.bit_length() + e != n.bit_length() + f:
        return None
    d = m.bit_length() - n.bit_length()
    if m != n << d if d >= 0 else m << -d != n:
        return None
    return y[0] * (1 if x[0] > 0 else 3)


def _zero_sign(x, y, c):
    """The sign of a zero part of z^c, x + iy on an axis: that of the first-order term c z0^(c-1) times the zero part of z, where
    this is real or imaginary (c an integer, or x > 0); else +."""
    num, den, ex = c
    s = 1 if num > 0 else -1
    if not y[1] and x[0] > 0:
        return s * y[0]
    if den != 1 or ex < 0 and num & ((1 << min(-ex, num.bit_length())) - 1) or x[1] and y[1]:
        return 1
    n = _shift(num, min(ex, 2)) & 3                                # c mod 4
    if not y[1]:
        return s * y[0] if n & 1 else -s * y[0]                    # x < 0: x^(c-1)
    if n & 1:
        return s * x[0] if n == 1 else -s * x[0]                   # (iy)^(c-1)
    return s * x[0] * y[0] if n == 2 else -s * x[0] * y[0]


def _unit(x, y):
    """|x + iy| = 1? For dyadic numbers only at 1, -1, i, -i."""
    return not y[1] and _is_one(x) or not x[1] and _is_one(y)


def _quarter_turns(c, j):
    """F = c j pi/4 for an integer j as (q, a, b): F = 2 pi N + q pi/2 + (a/b) pi/2, 0 <= q < 4, |a/b| <= 1/2.
    If c is tiny b would be huge: then (0, None, None)."""
    num, den, ex = c
    num *= j
    ex -= 1
    if not num:
        return 0, 0, 1
    if ex >= 0:
        a = num * pow(2, ex, 4 * den) % (4 * den)
    else:
        if num.bit_length() - den.bit_length() + ex < -4096:
            return 0, None, None
        a = num
        den <<= -ex
    q = (2 * a + den) // (2 * den)
    return q & 3, a - q * den, den


def _turned(c, j, W, tick):
    """sin and cos of c j pi/4: (sign, float, sign, float), exact zeros found."""
    q, a, b = _quarter_turns(c, j)
    N = W + 1
    if a is None:
        num, den, ex = c
        s = 1 if num * j > 0 else -1
        r = _fdiv((abs(num * j), ex - 2, 0), (den, 0, 0), N)
    elif not a:
        zero, one = (0, 0, 0), (1 << W, -W, 0)
        return ((1, zero, 1, one), (1, one, 1, zero), (1, zero, -1, one), (-1, one, 1, zero))[q]
    else:
        s = 1 if a > 0 else -1
        r = _fdiv((abs(a), -1, 0), (b, 0, 0), N)
    r = _fmul(r, _fball(_lg.pi_ball(W + 4, tick), W), N)
    # the condition numbers x cot x and x tan x are <= 1 for x <= pi/4
    s1, S, s2, C = _sincos(r[0], r[1], W, tick)
    S = (S[0], S[1], S[2] + r[2])
    C = (C[0], C[1], C[2] + r[2])
    s1 *= s
    return ((s1, S, s2, C), (s2, C, -s1, S), (-s1, S, -s2, C), (-s2, C, s1, S))[q]


def _scale(ball, c, g):
    """c times a ball (mid, rad, e), quotients to g more bits."""
    num, den, ex = c
    mid, rad, e = ball
    mid *= num
    rad *= abs(num)
    if den != 1:
        k = g + den.bit_length()
        mid = (mid << k) // den
        rad = (rad << k) // den + 2
        e -= k
    return mid, rad, e + ex


def _plus(a, b, W):
    """The sum of two balls; what is 2^-W below the larger one goes into the radius."""
    if not a[0] and not a[1]:
        return b
    if not b[0] and not b[1]:
        return a
    e = max(max(abs(t[0]), t[1]).bit_length() + t[2] for t in (a, b)) - W - 8
    e = max(e, min(a[2], b[2]))
    mid = rad = 0
    for t in (a, b):
        d = t[2] - e
        mid += _shift(t[0], d)
        rad += _shift(t[1], d) + (2 if d < 0 else 0)
    return mid, rad, e


def _top(c):
    """|c| < 2^top"""
    return c[0].bit_length() + c[2] - c[1].bit_length() + 1 if c[0] else None


def _log_size(x, y):
    """|log|x + iy|| < 2^size"""
    t = [abs(v[1].bit_length() + v[2]) + 1 for v in (x, y) if v[1]]
    return max(t).bit_length()


def _exp_ball(b, W, tick):
    """exp of a ball as a float: an error in the exponent is one in the logarithm of the value."""
    mid, rad, e = b
    if not mid:
        E, f, k = 1 << W, -W, 0
    else:
        E, f, k = _exp(1 if mid > 0 else -1, abs(mid), e, W, tick)
        if abs(mid).bit_length() + e > 64:
            return E, f, k
    return E, f, k + _shift(rad, W + e) + (1 if rad else 0)


def _power(x, y, c, d, turns, p, tick):
    """z^(c + id) with z finite and not 0, c real exponent, d a finite real number, and for turns = k the angle arg z + 2 pi k.
    E = c L - d T, F = c T + d L. Exact zeros of cos F, sin F: only if (d = 0 and T is a multiple of pi/4) or z is a unit (8.4)."""
    j = _octant(x, y)
    dd = (d[0] * d[1], 1, d[2])
    if j is not None and (not d[1] or _unit(x, y)):
        jj = j + 8 * turns
        zero = 1 if turns or not c[0] or d[1] else _zero_sign(x, y, c)
        unit = _unit(x, y)

        def parts(W):
            ss, S, cs, C = _turned(c, jj, W, tick)
            if not S[0]:
                ss = zero
            if not C[0]:
                cs = zero
            if unit:
                if d[1] and jj:                                    # E = -d T
                    h = max(0, min(66, _top(dd) + 3))
                    b = _lg.pi_ball(W + h + 4, tick)
                    E = _exp_ball(_scale((b[0], b[1], -b[2] - 2), (-dd[0] * jj, 1, dd[2]), 0), W, tick)
                else:
                    E = (1 << W, -W, 0)
            else:
                h = max(0, min(66, _top(c) + _log_size(x, y)))
                E = _exp_ball(_scale(_log_part(x, y, W + h + 4, tick), c, W + h + 4), W, tick)
            N = W + 1
            return _part(cs, _fmul(E, C, N), W), _part(ss, _fmul(E, S, N), W)
        return _loop(parts, p, tick, True)
    h = max(2, _log_size(x, y))
    h = max([0] + [_top(t) + h for t in (c, dd) if t[0]])
    if h > REDUCE:
        raise NotImplementedError("the sine and cosine of a number of 2^(2^24) or more are not available in sagebrush yet")

    def parts(W):
        return _power_parts(_logs(x, y, W + h + 4, tick), c, dd, turns, W, h, tick)
    return _loop(parts, p, tick, True)


def _log_part(x, y, V, tick):
    b = _lg.log_abs_ball(x, y, V, tick)
    return b[0], b[1], -b[2]


def _logs(x, y, V, tick):
    b = _lg.arg_ball(x, y, V, tick)
    return _log_part(x, y, V, tick), (y[0] * b[0], b[1], -b[2])


def _power_parts(LT, c, dd, turns, W, h, tick):
    L, T = LT
    V = W + h + 4
    if turns:
        b = _lg.pi_ball(V + 2, tick)
        T = _plus(T, (2 * turns * b[0], 2 * turns * b[1], -b[2]), V + turns.bit_length())
    E = _scale(L, c, V) if c[0] else (0, 0, 0)
    F = _scale(T, c, V) if c[0] else (0, 0, 0)
    if dd[0]:
        E = _plus(E, _scale(T, (-dd[0], 1, dd[2]), 0), V)
        F = _plus(F, _scale(L, dd, 0), V)
    R = _exp_ball(E, W, tick)
    mid, rad, e = F
    if abs(mid) <= rad:                                            # nothing is known about sin F yet; 1 - cos F <= 2 (rad 2^e)^2
        unknown = 0, 2 * R[0] + 1, R[1]
        return (_ball(1, (R[0], R[1], R[2] + 1), W) if 2 * (rad.bit_length() + e) < -W - 1 else unknown), unknown
    s = 1 if mid > 0 else -1
    ss, S, cs, C = _sincos(abs(mid), e, W, tick)
    N = W + 1
    out = []
    for g, f in ((cs, C), (ss * s, S)):
        # an error r of the angle changes sin and cos by at most r
        r = _shift(rad << (W + 2), e - f[1]) // f[0] + 2
        out.append(_ball(g, _fmul(R, (f[0], f[1], f[2] + r), N), W))
    return out


def _power_exact(x, y, n, p):
    """z^n, n != 0, correctly rounded from the exact value, if that is short (complexfield.md 8.2); else None."""
    N = abs(n)
    limit = 8 * p + 512
    if N > limit:
        return None
    a, b = x[0] * x[1], y[0] * y[1]
    i, j = x[2], y[2]
    if a:
        t = (a & -a).bit_length() - 1
        a >>= t
        i += t
    else:
        i = j + (b & -b).bit_length() - 1
    if b:
        t = (b & -b).bit_length() - 1
        b >>= t
        j += t
    else:
        j = i
    e = min(i, j)
    big = max(a.bit_length() + i, b.bit_length() + j) - e
    if N * big <= limit:
        a <<= i - e
        b <<= j - e
        u, v = 1, 0
        for bit in bin(N)[2:]:
            u, v = (u - v) * (u + v), 2 * u * v
            if bit == '1':
                u, v = u * a - v * b, u * b + v * a
        if n > 0:
            return _rn(u, e * N, p), _rn(v, e * N, p)
        D = u * u + v * v
        return (_rn_ratio(u, D, -e * N, p) if u else PZERO), (_rn_ratio(-v, D, -e * N, p) if v else PZERO)
    if N > 64 or N * max(a.bit_length(), b.bit_length()) > limit:
        return None
    # far apart exponents: the terms of the binomial formula
    if n < 0:
        b = -b
    T = [], []
    for k in range(N + 1):
        t = _comb(N, k) * a ** (N - k) * b ** k
        T[k & 1].append((-t if k & 2 else t, (N - k) * i + k * j))
    if n > 0:
        res = []
        for t in T:
            A, f, s = _sparse(t, p)
            res.append(_rn_beside(A, f, s, p))
        return tuple(res)
    D = [(_comb(N, k) * a ** (2 * (N - k)) * b ** (2 * k), 2 * ((N - k) * i + k * j)) for k in range(N + 1)]
    return tuple([_far_ratio(t, D, p) or PZERO for t in T])


def _power_binary(x, y, n, p, tick):
    """z^n by squarings (complexfield.md 8.2), z not on an axis or diagonal, its parts not far apart. One block exponent; each product
    has a relative error < u = 2^-W in norm, so z^|n| one of < |n| u."""
    N = abs(n)
    e = min(x[2], y[2])
    a = x[0] * x[1] << (x[2] - e)
    b = y[0] * y[1] << (y[2] - e)
    digits = bin(N)[3:]

    def parts(W):
        W += N.bit_length()
        M = W + 2
        u, v, f = a, b, e
        for bit in digits:
            if tick is not None and W > 1 << 16:
                tick((W >> 6) ** 2)
            u, v, f = (u - v) * (u + v), 2 * u * v, 2 * f
            if bit == '1':
                u, v, f = u * a - v * b, u * b + v * a, f + e
            sh = max(u.bit_length(), v.bit_length()) - M           # bit_length ignores the sign
            if sh > 0:
                u >>= sh
                v >>= sh
                f += sh
        r = 6 * N + 1                                              # sqrt(2) 2^M * N 2^-W < 6 N
        if n < 0:
            D = u * u + v * v
            sh = M + D.bit_length() - max(u.bit_length(), v.bit_length()) - 1
            u, v, f = (u << sh) // D, (-v << sh) // D, -f - sh
            r = 6 * (N + 2) + 1
        return (u, r, f), (v, r, f)
    return _loop(parts, p, tick, True)


def _power_real(x, y, c, turns, p, tick):
    """z^c for a real exponent c != 0, z finite and not 0."""
    num, den, ex = c
    if den == 1 and not turns and num.bit_length() + ex <= 64:
        t = (num & -num).bit_length() - 1
        if ex + t >= 0:
            n = num << ex if ex >= 0 else num >> -ex
            j = _octant(x, y)
            r = _power_exact(x, y, n, p)
            if r is not None:
                if x[1] and y[1]:
                    return r
                # on an axis one part is exactly 0; the other may have underflowed
                t = _zero_sign(x, y, c), 0, 0
                return (t, r[1]) if not x[1] and n & 1 else (r[0], t)
            if n == 2:
                return mul((x, y), (x, y), p)
            if j is None and -32 < x[1].bit_length() + x[2] - y[1].bit_length() - y[2] < 32:
                return _power_binary(x, y, n, p, tick)
    return _power(x, y, c, PZERO, turns, p, tick)


def _short(z):
    """Neither 0 nor special?"""
    return _finite(z) and (z[0][1] or z[1][1])


def _real_exponent(z, c, turns, p, tick):
    x, y = z = _field(z, p)
    if not c[0]:
        return _rn(1, 0, p), PZERO
    if _short(z):
        return _power_real(x, y, c, turns, p, tick)
    return _power_special_real(x, y, c, turns, p, tick)


def power_int(z, n, p, tick=None):
    if n == 1:
        return make(z[0], z[1], p)
    if n == -1:
        return inv(_field(z, p), p)
    return _real_exponent(z, (n, 1, 0), 0, p, tick)


def power_ratio(z, n, d, p, tick=None):
    if d <= 0:
        raise ValueError('the denominator must be positive')
    if not n % d:
        return power_int(z, n // d, p, tick)
    return _real_exponent(z, (n, d, 0), 0, p, tick)


def power(z, w, p, tick=None):
    c, d = w
    if _finite(w):
        if not d[1]:
            if not c[1]:
                return _rn(1, 0, p), PZERO
            if _is_one(c):
                return power_int(z, c[0], p, tick)
            return _real_exponent(z, (c[0] * c[1], 1, c[2]), 0, p, tick)
        x, y = z = _field(z, p)
        if _short(z):
            return _power(x, y, (c[0] * c[1], 1, c[2]), d, 0, p, tick)
        if _finite(z):                                             # 0^w
            if not c[1]:
                return _NANS
            return (PZERO, PZERO) if c[0] > 0 else (INF, NAN)
    # exp(w log z) by the rules for special values
    return exp(mul(w, log(z, p, tick), p), p, tick)


def nth_root(z, n, p, tick=None):
    if n < 1:
        raise ValueError('n must be a positive integer')
    return power_ratio(z, 1, n, p, tick)


def nth_root_all(z, n, p, tick=None):
    if n < 1:
        raise ValueError('n must be a positive integer')
    x, y = z = _field(z, p)
    if n == 1:
        return [make(x, y, p)]
    if _finite(z) and not x[1] and not y[1]:
        return [(PZERO, PZERO)]
    c = (1, n, 0)
    if not _short(z) or _octant(x, y) is not None:
        res = []
        for k in range(n):
            if tick is not None:
                tick(1)
            res.append(_real_exponent(z, c, k, p, tick))
        return res
    h = max(2, _log_size(x, y))
    cache = {}

    def logs(W):
        if W not in cache:
            cache[W] = _logs(x, y, W + h + 4, tick)
        return cache[W]
    return [_loop(lambda W: _power_parts(logs(W), c, (0, 1, 0), k, W, h, tick), p, tick, True) for k in range(n)]
