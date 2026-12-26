# Rewritten from public sources: DLMF 4.2, 4.6.1, 4.6.4, 4.19.1, 4.24.3, 5.5.1, 5.5.3, 5.11.1, 5.11(ii), 24.9.8;
# R. P. Brent and P. Zimmermann, "Modern Computer Arithmetic", 4.3, 4.4, Algorithm 4.3 (tangent numbers);
# F. Johansson, "Arbitrary-precision computation of the gamma function", arXiv:2109.08392, section 3.
# Proofs: design/real-complex/log.md.
"""Correctly rounded log, log to a base, complex log and real log_gamma, in Python integers only.

NUMBERS
  finite, non-zero   (s, m, e) = s * m * 2^e with s = 1 or -1, m > 0, e any integer
  signed zero        (1, 0, 0) or (-1, 0, 0)
  special            INF, NINF, NAN (the strings 'inf', '-inf', 'nan')
  Arguments may have any number of bits in m. A non-zero finite result has exactly p bits in m.
  Exponents are unbounded; the caller applies the exponent range of its field. Half of the smallest number is a breakpoint of the
  range: if a result is exactly that, the same call with mode 'A' gives another number just when the value is above it.
COMPLEX NUMBERS are pairs (re, im) of such numbers; a -0 imaginary part is the lower side of a cut.
ROUNDING MODES  'N' nearest-even, 'U' up, 'D' down, 'Z' to zero, 'A' away from zero.
TICK  None, or a callable tick(work): called once per pass of the precision loop, and inside a pass after at
  most about 2^22 word products. It may raise; every cache is assigned only when its new content is complete.

PUBLIC FUNCTIONS
  real_log(x, p, mode='N', tick=None)            -> (re, im)
  real_log_base(x, b, p, mode='N', tick=None)    -> (re, im)     x, b real
  complex_log(z, p, mode='N', tick=None)         -> (re, im)     any p; mode is used for both components
  complex_log_base(z, b, p, mode='N', tick=None) -> (re, im)     b a pair
  real_log_gamma(x, p, mode='N', tick=None)      -> (re, im)
  From a real function, im is None if the result belongs to the real field (rounded in the given mode); otherwise the
  result is complex and both components are rounded to nearest, whatever the mode.
  The result is correctly rounded, except that real_log_gamma, and logs to a negative or complex base, stop at a cap
  on the precision (log.md section 6): then the error is at most 1/2 ulp (1 ulp in a directed mode) plus the radius of
  the last enclosure, which is below 2^-(p+8) of the result. If it is not that narrow, NotImplementedError is raised: a part
  is returned as 0 only if that is proved.

ENCLOSURE KERNELS (used by _sage_complex.py). A ball (mid, rad, F) of integers says |value - mid * 2^-F| <= rad * 2^-F; F may be
negative; rad = 0 means exact.
  ln2_ball(F, tick), pi_ball(F, tick)      F >= 0; radius 2 units
  log1p_ball(s, q, W, tick)                log(1 + s/2^q), |s/2^q| <= 1/2, s != 0; relative radius about 2^-W (12k+17 units)
  log_ball(n, e, W, tick)                  log(n * 2^e), n > 0; relative radius about 2^-W; exact (0,0,0) for 1
  atan_ball(y, ey, x, ex, W, tick)         atan(t), t = y 2^ey / (x 2^ex), 0 < t <= 1; relative radius about 2^-W
  log_abs_ball(x, y, W, tick)              log|x + iy|, x, y finite, not both zero; relative radius about 2^-W
  arg_ball(x, y, W, tick)                  |arg(x + iy)| in [0, pi]; relative radius about 2^-W; exact (0,0,0) for y = 0 < x
  round_ball(ball, p, mode)                the rounded number, or None if the ball does not decide it
"""
from math import isqrt as _isqrt

INF, NINF, NAN = 'inf', '-inf', 'nan'
PZERO, NZERO = (1, 0, 0), (-1, 0, 0)
_CHUNK = 1 << 22
_DEEP = 1 << 17                    # the highest precision used because of the size of an exponent (log.md section 6)


def _special(x):
    return isinstance(x, str)


def _every(bits):
    """How many loop steps of a few products of numbers of this size make one chunk of work."""
    w = (bits >> 6) + 1
    return max(1, _CHUNK // (2 * w * w + 64))


# ---------------------------------------------------------------- rounding

def _round(s, n, e, p, mode):
    """s*n*2^e, n > 0, rounded once to p bits."""
    sh = n.bit_length() - p
    if sh <= 0:
        return (s, n << -sh, e + sh)
    q = n >> sh
    rem = n - (q << sh)
    if rem:
        if mode == 'N':
            h = 1 << (sh - 1)
            up = rem > h or (rem == h and q & 1)
        elif mode == 'U':
            up = s > 0
        elif mode == 'D':
            up = s < 0
        else:
            up = mode == 'A'
        if up:
            q += 1
            if q >> p:
                q >>= 1
                sh += 1
    return (s, q, e + sh)


def _round_beside(s, n, e, direction, p, mode):
    """The value beside s*n*2^e: larger (1) or smaller (-1) in absolute value by less than any gap to a breakpoint
    that is not n*2^e itself. Two more bits than any breakpoint has make n 2^k +- 1 stand for it."""
    k = max(0, p + 3 - n.bit_length()) + 2
    return _round(s, (n << k) + direction, e - k, p, mode)


def _round_ratio(s, a, b, e, beside, p, mode):
    """s*(a/b)*2^e, exactly (beside = 0) or a value just below it in absolute value (beside = -1)."""
    k = max(0, p + 4 + b.bit_length() - a.bit_length())
    q, rem = divmod(a << k, b)
    if rem:
        return _round(s, 2 * q + 1, e - k - 1, p, mode)
    if beside:
        return _round_beside(s, q, e - k, beside, p, mode)
    return _round(s, q, e - k, p, mode)


def round_ball(ball, p, mode='N'):
    mid, rad, F = ball
    s = 1
    if mid < 0:
        s, mid = -1, -mid
    if not rad:
        return _round(s, mid, -F, p, mode) if mid else PZERO
    if mid <= rad:
        return None
    # rounding is monotone: if both ends agree, everything between them does
    a = _round(s, mid - rad, -F, p, mode)
    return a if a == _round(s, mid + rad, -F, p, mode) else None


def _shift(n, k):
    """floor(n * 2^k); a right shift by a huge count is cheap."""
    if k >= 0:
        return n << k
    if -k > n.bit_length():
        return -1 if n < 0 else 0
    return n >> -k


def _to(ball, F):
    """The same ball in units 2^-F."""
    mid, rad, G = ball
    d = F - G
    if d >= 0:
        return mid << d, rad << d
    if not mid and not rad:
        return 0, 0
    return _shift(mid, d), _shift(rad, d) + 2


def _loop(make, p, mode, w, capped, exact, tick, deep=None):
    """The precision loop. make(w) gives a ball with relative radius about 2^-w unless something cancels.
    exact(ball), if given, is asked after a failure until it knows: ('yes', result), ('no', None), ('unknown', None), or
    ('wide', None) if the ball is still too wide to name a candidate.
    deep: None, or the arguments of _deep, the bits that the input can make cancel: up to _DEEP of them are added to the cap when
    it is reached."""
    cap = w + 8 * p + 512
    first = True
    while True:
        if tick is not None:
            tick(1 + (w >> 6) ** 2)
        ball = make(w)
        r = round_ball(ball, p, mode)
        if r is not None:
            return r
        if exact is not None:
            verdict, r = exact(ball)
            if verdict == 'yes':
                return r
            if verdict == 'unknown':
                capped = True
            if verdict != 'wide':
                exact = None
        if capped and w >= cap and deep is not None:
            cap += min(_deep(*deep), _DEEP)
            deep = None
        if capped and w >= cap:
            mid = ball[0]
            if abs(mid) <= ball[1] << (p + 8):                     # 0 is possible, but not proved, or digits are missing
                raise NotImplementedError("a part of this logarithm is 0 or so close to 0 that its digits cannot be found "
                                          "with a reasonable precision; this is not available in sagebrush yet")
            return _round(1 if mid > 0 else -1, abs(mid), -ball[2], p, mode)
        if first:
            first = False
            have = max(0, abs(ball[0]).bit_length() - ball[1].bit_length())
            w += max(32, p + 8 - have)
        else:
            w *= 2
        if capped and w > cap:
            w = cap


# ---------------------------------------------------------------- constants

_consts = {}


def _inverse_series(n, G, alternating, tick):
    """atanh(1/n) or atan(1/n) in units 2^-G (4.6.4, 4.24.3); every term is off by less than 2 units."""
    t = (1 << G) // n
    n2 = n * n
    total, j, sign = 0, 1, 1
    step = _CHUNK // ((G >> 6) + 1) + 1
    while t:
        total += sign * (t // j)
        t //= n2
        j += 2
        if alternating:
            sign = -sign
        if tick is not None and j // 2 % step == 0:
            tick(_CHUNK)
    return total


def _const(name, F, tick):
    c = _consts.get(name)
    if c is None or c[0] < F:
        F0 = F + (F >> 3) + 64
        g = F0.bit_length() + 10
        G = F0 + g
        if name == 'ln2':
            # 2 = (27/25)^9 (4800/4802) (8750/8748)^4, and log((n+1)/(n-1)) = 2 atanh(1/n)
            v = (18 * _inverse_series(26, G, False, tick) - 2 * _inverse_series(4801, G, False, tick)
                 + 8 * _inverse_series(8749, G, False, tick))
        else:
            # Machin: pi/4 = 4 atan(1/5) - atan(1/239)
            v = 16 * _inverse_series(5, G, True, tick) - 4 * _inverse_series(239, G, True, tick)
        # at most 28 * 2 * (G/4 + 2) units of error < 2^(g-1); after the rounding shift at most 1 unit
        c = (F0, (v + (1 << (g - 1))) >> g)
        _consts[name] = c
    return c[1] >> (c[0] - F)


def ln2_ball(F, tick=None):
    return _const('ln2', F, tick), 2, F


def pi_ball(F, tick=None):
    return _const('pi', F, tick), 2, F


def _half_log_2pi(F, tick):
    """log(2 pi)/2 as a ball in units 2^-F, F >= 0, radius 2."""
    c = _consts.get('hl2pi')
    if c is None or c[0] < F:
        F0 = F + (F >> 3) + 64
        G = F0 + 20 + F0.bit_length()
        P = _const('pi', G, tick)                                  # off by < 2 units: log changes by < 2^-G
        m, r = _to(log_ball(P, 1 - G, G, tick), F0 + 12)
        if r + 2 >= 1 << 12:
            raise ArithmeticError('log(2 pi) not accurate enough')
        c = (F0, (m + (1 << 12)) >> 13)                            # half of it, 1/2 + 1/2 unit
        _consts['hl2pi'] = c
    return c[1] >> (c[0] - F)


# ---------------------------------------------------------------- kernels

def log1p_ball(s, q, W, tick=None):
    """log.md 3.2. Units: S in 2^-F with F = V + m, ratios in 2^-V; |S| <= 2^-m, so S has at most V bits.
    r = error of S. One halving, with d = 1 + sqrt(1+S) >= 1.70: error of d <= 0.71 (r+1) + 1, so the new error is
    <= r/1.7 + (r+2)/2.8 + 1 <= r + 2. For t = S/(2+S): <= r/1.5 + (r+1)/2.25 + 1 <= 2r + 2 =: r'.
    u = t^2 <= 1/9: error <= r' + 1. Horner for A = sum u^n/(2n+1): <= (2 + 1.13 (r'+1))/(1 - 1/9) + 1 (tail) <= 2r' + 5.
    t A: <= 1.13 r' + 0.67 (2r'+5) + 1 <= 3r' + 5."""
    m = max(1, q - abs(s).bit_length())
    k = max(0, (3 * _isqrt(W) >> 3) - m)
    V = W + k
    F = V + m
    if F >= q:
        S, r = s << (F - q), 0
    else:
        S, r = s >> (q - F), 1
    one = 1 << V
    step = _every(V)
    for j in range(k):
        S = (S << V) // (one + _isqrt((one + (S >> m)) << V))
        if tick is not None and j % step == step - 1:
            tick(_CHUNK)
    r = 2 * (r + 2 * k) + 2
    t = (S << V) // (2 * one + (S >> m))
    u = (t * t) >> (F + m)
    if u:
        n = V // (V - u.bit_length()) + 1
        A = one // (2 * n + 1)
        for j in range(n - 1, -1, -1):
            A = ((A * u) >> V) + one // (2 * j + 1)
            if tick is not None and j % step == step - 1:
                tick(_CHUNK)
        t = (t * A) >> V
    return t, 3 * r + 5, F - k - 1


def log_ball(n, e, W, tick=None):
    """log.md 3.4: n 2^e = c 2^k with 3/4 <= c < 3/2."""
    q = n.bit_length()
    k = e + q
    if q < 2 or n >> (q - 2) != 3:
        q -= 1
        k -= 1
    s = n - (1 << q)
    if not k:
        return log1p_ball(s, q, W, tick) if s else (0, 0, 0)
    # |log x| > 0.28 for k = +-1 and > 2^(kb-2.1) otherwise, kb = bits of k
    kb = abs(k).bit_length()
    F = max(4, W + 3 - kb)
    mid = (k * _const('ln2', F + kb, tick)) >> kb
    rad = 3
    if s:
        m = q - abs(s).bit_length()
        if m > F:
            rad += 1                                               # |log(1+S)| <= 1.5 |S|
        else:
            a, r = _to(log1p_ball(s, q, max(8, F + 6 - m), tick), F)
            mid += a
            rad += r
    return mid, rad, F


def atan_ball(y, ey, x, ex, W, tick=None):
    """log.md 3.3, units as in log1p_ball. Halving: d = 1 + sqrt(1+t^2) >= 2, error of d <= r + 1.5, new error
    <= r/2 + (r+1.5)/4 + 1 <= r + 2, and from r <= 6 also <= 6. After it t <= 1/2: u = t^2 <= 1/4 with error <= 2r + 1,
    A = sum (-u)^n/(2n+1) with error <= (2r+3)/(1-1/4) + 1 <= 3r + 5, t A with error <= r + (3r+5)/2 + 1 <= 3r + 4."""
    m = max(0, x.bit_length() + ex - y.bit_length() - ey - 1)
    k = max(0 if m else 1, (3 * _isqrt(W) >> 3) - m)
    V = W + k
    F = V + m
    d = ey - ex + F
    t = (y << d) // x if d >= 0 else y // (x << -d)
    one = 1 << V
    step = _every(V)
    for j in range(k):
        t = (t << V) // (one + _isqrt((one + ((t * t) >> (F + m))) << V))
        if tick is not None and j % step == step - 1:
            tick(_CHUNK)
    r = 6 if k else 1
    u = (t * t) >> (F + m)
    if u:
        n = V // max(1, V - u.bit_length()) + 1
        A = 0
        for j in range(n, -1, -1):
            A = one // (2 * j + 1) - ((A * u) >> V)
            if tick is not None and j % step == step - 1:
                tick(_CHUNK)
        t = (t * A) >> V
    return t, 3 * r + 4, F - k


def _top(x):
    return x[1].bit_length() + x[2]


def _less(a, b):
    """|a| < |b| for finite non-zero numbers."""
    ta, tb = _top(a), _top(b)
    if ta != tb:
        return ta < tb
    d = a[2] - b[2]
    return a[1] << d < b[1] if d >= 0 else a[1] < b[1] << -d


def _norm(x, y):
    """x^2 + y^2 = n 2^e exactly."""
    e = min(x[2], y[2])
    return (x[1] << (x[2] - e)) ** 2 + (y[1] << (y[2] - e)) ** 2, 2 * e


def _is_one(x):
    return x[1].bit_length() - 1 == -x[2] and x[1] == 1 << -x[2] if x[2] <= 0 else False


def log_abs_ball(x, y, W, tick=None):
    """log.md 3.5: log|z|, no loss near |z| = 1 because x^2 + y^2 - 1 is formed exactly."""
    if not y[1]:
        return log_ball(x[1], x[2], W, tick)
    if not x[1]:
        return log_ball(y[1], y[2], W, tick)
    if _less(x, y):
        x, y = y, x
    gap = 2 * (_top(x) - _top(y) - 1)                              # (y/x)^2 < 2^-gap
    if _is_one(x):
        if gap > W + 4:                                            # y^2/2 - y^4/4 < log|z| < y^2/2
            sh = max(0, W + 2 - 2 * y[1].bit_length())
            n = (y[1] * y[1]) << sh
            return n, _shift(n, -gap) + 1, sh + 1 - 2 * y[2]
    elif gap > W + x[1].bit_length() + 6:                          # |log|x|| >= 2^-(bits of x)
        mid, rad, F = log_ball(x[1], x[2], W, tick)
        return mid, rad + 1, F
    n, e = _norm(x, y)
    mid, rad, F = log_ball(n, e, W, tick)
    return mid, rad, F + 1


def arg_ball(x, y, W, tick=None):
    """log.md 3.6: |arg(x + iy)|, x, y not both zero."""
    if not y[1]:
        return (0, 0, 0) if x[0] > 0 else pi_ball(W, tick)
    if not x[1]:
        mid, rad, F = pi_ball(W + 1, tick)
        return mid, rad, F + 1
    steep = _less(x, y)
    a, b = (x, y) if steep else (y, x)
    if not steep and x[0] > 0:
        return atan_ball(a[1], a[2], b[1], b[2], W, tick)
    F = W + 2
    m = _top(b) - _top(a) - 1
    if m > F:
        t, r = 0, 1
    else:
        t, r = _to(atan_ball(a[1], a[2], b[1], b[2], max(8, F + 4 - m), tick), F)
    if steep:
        mid = _const('pi', F, tick) >> 1
        return (mid - t if x[0] > 0 else mid + t), r + 2, F
    return _const('pi', F, tick) - t, r + 2, F


# ---------------------------------------------------------------- log

def _real_log(x, p, mode, tick):
    """log of a finite x > 0; transcendental unless x = 1, so the loop ends."""
    if _is_one(x):
        return PZERO
    return _loop(lambda w: log_ball(x[1], x[2], w, tick), p, mode, p + 18, False, None, tick)


def _pi_times(n, d, p, mode, tick):
    """n * pi / 2^d for an integer n != 0."""
    b = abs(n).bit_length()

    def make(w):
        P = _const('pi', w, tick)
        return n * P, 2 << b, w + d
    return _loop(make, p, mode, p + 18, False, None, tick)


def real_log(x, p, mode='N', tick=None):
    if _special(x):
        if x == NINF:
            return INF, _pi_times(1, 0, p, 'N', tick)
        return x, None
    if not x[1]:
        return NINF, None
    if x[0] > 0:
        return _real_log(x, p, mode, tick), None
    return _real_log((1, x[1], x[2]), p, 'N', tick), _pi_times(1, 0, p, 'N', tick)


def _arg_special(x, y, p, mode, tick):
    """arg for zero or infinite components (no NaN); (x, y) = (+-0, +-0) is taken as (+-1, +-0)."""
    neg = x == NINF if _special(x) else x[0] < 0
    down = y == NINF if _special(y) else y[0] < 0
    if _special(y):
        n, d = ((3, 2) if neg else (1, 2)) if _special(x) else (1, 1)
    elif neg:
        n, d = 1, 0
    else:
        return NZERO if down else PZERO
    return _pi_times(-n if down else n, d, p, mode, tick)


def _im_log(x, y, p, mode, tick):
    if not y[1]:
        return _arg_special(x, y, p, mode, tick)
    if not x[1]:
        return _pi_times(y[0], 1, p, mode, tick)
    if x[0] > 0:
        P = max(p, x[1].bit_length(), y[1].bit_length())
        if 2 * (_top(x) - _top(y) - 1) > 2 * P + 8:                # t^2 < 2^-(2P+8): atan t is just below t
            return _round_ratio(y[0], y[1], x[1], y[2] - x[2], -1, p, mode)

    def make(w):
        mid, rad, F = arg_ball(x, y, w, tick)
        return mid * y[0], rad, F
    return _loop(make, p, mode, p + 18, False, None, tick)


def _re_log(x, y, p, mode, tick):
    if not x[1] or not y[1]:
        a = x if x[1] else y
        return _real_log((1, a[1], a[2]), p, mode, tick)
    big, small = (y, x) if _less(x, y) else (x, y)
    if _is_one(big):
        P = max(p, small[1].bit_length())
        if -2 * _top(small) > 2 * P + 8:                           # y^2/2, just below
            return _round_beside(1, small[1] ** 2, 2 * small[2] - 1, -1, p, mode)
    return _loop(lambda w: log_abs_ball(x, y, w, tick), p, mode, p + 18, False, None, tick)


def complex_log(z, p, mode='N', tick=None):
    x, y = z
    if x == NAN or y == NAN:
        return NAN, NAN
    if _special(x) or _special(y):
        return INF, _arg_special(x, y, p, mode, tick)
    if not x[1] and not y[1]:
        return NINF, _arg_special(x, y, p, mode, tick)
    return _re_log(x, y, p, mode, tick), _im_log(x, y, p, mode, tick)


# ---------------------------------------------------------------- log to a base

def _quotient(a, b, W):
    am, ar, aF = a
    bm, br, bF = b
    if not am and not ar:
        return 0, 0, 0
    K = max(0, W + 2 + bm.bit_length() - am.bit_length())
    q = (am << K) // bm
    # |a/b - am/bm| <= (ar + |am/bm| br)/(|bm| - br); logs have small relative radius, so |bm| > br
    return q, ((ar << K) + (abs(q) + 1) * br) // (abs(bm) - br) + 2, aF - bF + K


def _odd(n, e):
    v = (n & -n).bit_length() - 1
    return n >> v, e + v


def _power_equal(ox, vx, ob, vb, n, j):
    """Is (ox 2^vx)^(2^j) = (ob 2^vb)^n? ox, ob odd > 0, n != 0, and n odd if j > 0."""
    if vx << j != vb * n:
        return False
    if ox == 1 or ob == 1:
        return ox == ob
    if n < 0:
        return False
    for _ in range(j):                                             # coprime exponents: ox = g^n, ob = g^(2^j)
        r = _isqrt(ob)
        if r * r != ob:
            return False
        ob = r
    b = ob.bit_length()
    if ob == 1 or not (b - 1) * n < ox.bit_length() <= b * n:
        return False
    return ob ** n == ox


def _dyadic(ball, p):
    """The only breakpoint (at most p+1 bits) the ball can contain, as (n, i) = n 2^i, n odd; None if the ball is wide."""
    mid, rad, F = ball
    if abs(mid) <= rad << (p + 3):                                 # else rad < 1/4 of the distance of such numbers
        return None
    s, n, e = _round(1 if mid > 0 else -1, abs(mid), -F, p + 1, 'N')
    n, e = _odd(n, e)
    return s * n, e


def _base_exact(n_of, b, twice, p, mode):
    """Question for _loop: is log(N)/log(b) (divided by 2 if twice) exactly the dyadic number in the ball?
    n_of() gives (odd part, exponent of 2) of N, or None if N is too long to be formed."""
    def exact(ball):
        c = _dyadic(ball, p)
        if c is None:
            return 'wide', None
        n, i = c
        if twice:
            i += 1
        N = n_of()
        if N is None:
            return 'unknown', None
        ob, vb = _odd(b[1], b[2])
        if i > 0:
            m, j = n << i, 0
        else:
            m, j = n, -i
        # ob < 2^bits can be a 2^j-th power of an odd g >= 3 only for small j; for ob = 1 compare exponents
        if j > 0 and ob > 1 and j >= ob.bit_length():
            return 'no', None
        if not _power_equal(N[0], N[1], ob, vb, m, j):
            return 'no', None
        s = 1 if n > 0 else -1
        return 'yes', _round(s, abs(n), c[1], p, mode)
    return exact


def _over_real_base(x, y, b, p, mode, tick, component):
    """re or im of log(x + iy)/log b, b > 0 finite, not 1, z finite and not 0."""
    if component == 'im':
        if not y[1]:
            if x[0] > 0:
                return (y[0] * (1 if _top(b) > 0 else -1), 0, 0)
        num = lambda w: arg_ball(x, y, w, tick)
        sign, exact = y[0], None
    else:
        sign = 1
        num = lambda w: log_abs_ball(x, y, w, tick)
        if not y[1] or not x[1]:
            a = x if x[1] else y
            if _is_one(a):
                return PZERO if _top(b) > 0 else NZERO
            exact = _base_exact(lambda: _odd(a[1], a[2]), b, False, p, mode)
        else:
            def norm():
                size = abs(_top(x) - _top(y)) + x[1].bit_length() + y[1].bit_length()
                return _odd(*_norm(x, y)) if size < 20000 + 64 * p else None
            exact = _base_exact(norm, b, True, p, mode)

    def make(w):
        q, r, F = _quotient(num(w + 3), log_ball(b[1], b[2], w + 3, tick), w)
        return sign * q, r, F
    return _loop(make, p, mode, p + 18, False, exact, tick)


def _sgn(v):
    """(sign, class) of a number, class 0 zero, 1 finite, 2 infinite, 3 NaN."""
    if v == NAN:
        return 1, 3
    if _special(v):
        return (1 if v == INF else -1), 2
    return v[0], (1 if v[1] else 0)


def _ieee_div(a, b):
    """a/b where at least one of the two is zero, infinite or NaN (IEEE 754 rules)."""
    sa, ca = _sgn(a)
    sb, cb = _sgn(b)
    if ca == 3 or cb == 3 or (ca == cb and ca != 1):
        return NAN
    s = sa * sb
    if ca == 0 or cb == 2:
        return PZERO if s > 0 else NZERO
    return INF if s > 0 else NINF


def _log_value(b):
    """log b as a number for b = +-0, 1, +inf, NaN; None for any other b > 0."""
    if b == NAN or b == INF:
        return b
    if not b[1]:
        return NINF
    return PZERO if _is_one(b) else None


def _positive(b):
    return b in (INF, NAN) if _special(b) else (b[0] > 0 or not b[1])


def _positive_base(z, b, p, mode, tick):
    """Both components of log z/log b for a real b >= 0, +inf or NaN; special values by component (log.md 2.2)."""
    x, y = z
    lb = _log_value(b)
    if x == NAN or y == NAN:
        return NAN, NAN
    finite = not (_special(x) or _special(y)) and (x[1] or y[1])
    if lb is None and finite:
        return (_over_real_base(x, y, b, p, mode, tick, 're'), _over_real_base(x, y, b, p, mode, tick, 'im'))
    small = min(p, 8)
    re, im = complex_log(z, small, 'N', tick)                      # signs and classes are all that is needed
    if lb is not None:
        return _ieee_div(re, lb), _ieee_div(im, lb)
    d = PZERO if _top(b) > 0 else NZERO                            # stands for a finite log b with its sign
    re = _ieee_div(re, (d[0], 1, 0))
    if _sgn(im)[1] == 0:
        return re, _ieee_div(im, (d[0], 1, 0))
    # z = +-0 or infinite with a non-zero argument n pi/2^k: a finite quotient
    dx, dy = _direction(x, y)
    return re, _over_real_base(dx, dy, b, p, mode, tick, 'im')


def _direction(x, y):
    """A finite point with the argument that log gives to a zero or infinite z."""
    sx, cx = _sgn(x)
    sy, cy = _sgn(y)
    if cx == 2 and cy == 2:
        return (sx, 1, 0), (sy, 1, 0)
    if cy == 2:
        return PZERO, (sy, 1, 0)
    return (sx, 1, 0), (sy, 0, 0)


def real_log_base(x, b, p, mode='N', tick=None):
    if x == NAN:
        return NAN, None
    pos = _positive(x)
    if _positive(b):
        if not pos:
            return _positive_base((x, PZERO), b, p, 'N', tick)
        return _positive_base((x, PZERO), b, p, mode, tick)[0], None
    return _complex_base((x, PZERO), (b, PZERO), p, 'N', tick)


def complex_log_base(z, b, p, mode='N', tick=None):
    br, bi = b
    if not _special(bi) and not bi[1] and _positive(br):
        return _positive_base(z, br, p, mode, tick)
    return _complex_base(z, b, p, mode, tick)


def _ball_mul(a, b):
    return (a[0] * b[0], abs(a[0]) * b[1] + abs(b[0]) * a[1] + a[1] * b[1], a[2] + b[2])


def _ball_add(a, b, W):
    if not a[0] and not a[1]:
        return b
    if not b[0] and not b[1]:
        return a
    F = W + 8 - max(max(abs(t[0]), t[1]).bit_length() - t[2] for t in (a, b))
    x, r = _to(a, F)
    y, s = _to(b, F)
    return x + y, r + s, F


def _neg(a):
    return -a[0], a[1], a[2]


def _log_balls(z, w, tick):
    x, y = z
    a = arg_ball(x, y, w, tick)
    return log_abs_ball(x, y, w, tick), (_neg(a) if y[0] < 0 else a)


def _complex_base(z, b, p, mode, tick):
    """log z/log b for a b that is not a real number >= 0."""
    x, y = z
    if NAN in (x, y) or NAN in b or _special(b[0]) or _special(b[1]):
        return NAN, NAN
    if _special(x) or _special(y) or not (x[1] or y[1]):
        # log z = +-inf + i A: only the infinite part counts; 0 * inf is NaN
        s = 1 if _special(x) or _special(y) else -1
        c, d = _log_balls(b, 24, tick)
        res = []
        for t in (c, _neg(d)):
            res.append(NAN if not t[0] else (INF if s * t[0] > 0 else NINF))
        return tuple(res)
    state = {}

    def parts(w):
        if state.get('w') != w:
            a = _log_balls(z, w + 6, tick)
            c = _log_balls(b, w + 6, tick)
            den = _ball_add(_ball_mul(c[0], c[0]), _ball_mul(c[1], c[1]), w + 6)
            re = _ball_add(_ball_mul(a[0], c[0]), _ball_mul(a[1], c[1]), w + 6)
            im = _ball_add(_ball_mul(a[1], c[0]), _neg(_ball_mul(a[0], c[1])), w + 6)
            state['v'] = _quotient(re, den, w + 4), _quotient(im, den, w + 4)
            state['w'] = w
        return state['v']

    w = p + 24
    if tick is not None:
        tick(1 + (w >> 6) ** 2)
    re, im = parts(w)
    if abs(im[0]) <= im[1]:
        if _same(z, b):
            return _round(1, 1, 0, p, mode), PZERO
        c = _gauss_ratio(z, b, *parts(max(w, 128)))                # p may be small: decide on a narrow enclosure
        if c is not None:
            n, m = c
            return (_round_ratio(1 if n > 0 else -1, abs(n), m, 0, 0, p, mode) if n else PZERO), PZERO
    deep = (z, b), p
    return (_loop(lambda w: parts(w)[0], p, mode, w, True, None, tick, deep),
            _loop(lambda w: parts(w)[1], p, mode, w, True, None, tick, deep))


def _same(z, b):
    """z = b, part by part, the signs of zeros too?"""
    for s, t in zip(z, b):
        if s[0] != t[0] or bool(s[1]) != bool(t[1]) or s[1] and _odd(s[1], s[2]) != _odd(t[1], t[2]):
            return False
    return True


def _deep(numbers, p):
    """The bits that can cancel in log z/log b, or in log_gamma, because of the size of the exponents or the length of the operands: log.md 6.1."""
    gap = size = 0
    for x, y in numbers:
        size = max(size, x[1].bit_length(), y[1].bit_length())
        if x[1] and y[1]:
            gap = max(gap, abs(_top(x) - _top(y)))
    if gap > _DEEP:                                                # out of reach: do not try
        gap = 0
    return 4 * gap + 8 * max(0, size - p)


def _simplest(lo, hi, den):
    """The fraction with the smallest denominator in [lo/den, hi/den], 0 < lo <= hi, by continued fractions."""
    a, b, c, d = lo, den, hi, den                                  # a/b <= x <= c/d
    h0, h1, k0, k1 = 0, 1, 1, 0
    while True:
        q, r = divmod(a, b)
        if not r:
            return q * h1 + h0, q * k1 + k0
        if c // d > q:
            q += 1
            return q * h1 + h0, q * k1 + k0
        h0, h1, k0, k1 = h1, q * h1 + h0, k1, q * k1 + k0
        a, b, c, d = d, c - q * d, b, r


def _gauss_ratio(z, b, re, im):
    """n/m with log z = (n/m) log b exactly, or None. Proof when found: z^m = b^n holds in Q(i), so m log z - n log b is a
    multiple of 2 pi i, and the enclosures show that it is smaller than 1 in absolute value."""
    if abs(im[0]) > im[1]:
        return None
    mid, rad, F = re
    s = 1
    if mid < 0:
        s, mid = -1, -mid
    if not mid and not rad:
        return 0, 1
    if mid <= rad or F < 0:
        return None
    n, m = _simplest(mid - rad, mid + rad, 1 << F)
    bits = [max(t[0][1].bit_length() + t[1][1].bit_length() + 1, 1) for t in (z, b)]
    if m > 4 * max(bits) + 8:
        return None
    gz, ez = _gauss(z)
    gb, eb = _gauss(b)
    if gz is None or gb is None:
        return None
    if m * _gbits(gz) > 1 << 23 or n * _gbits(gb) > 1 << 23:
        return None
    # size of m log z - n log b = m log b (log z/log b - n/m)
    off = 2 * rad + _shift(abs(im[0]) + im[1], F - im[2]) + 1
    lb = 4 + abs(eb) + _gbits(gb)                                  # >= |log b|
    if m * lb * off >= 1 << F:
        return None
    left, right = _gpow(gz, m), _gpow(gb, n)
    el, er = ez * m, eb * n
    if s < 0:
        left, el = _gmul(left, right), el + er
        right, er = (1, 0), 0
    return (s * n, m) if _gnorm(left, el) == _gnorm(right, er) else None


def _gauss(z):
    x, y = z
    if not y[1]:
        return (x[0] * x[1], 0), x[2]
    if not x[1]:
        return (0, y[0] * y[1]), y[2]
    e = min(x[2], y[2])
    if max(x[2], y[2]) - e > 1 << 17:
        return None, 0
    return (x[0] * x[1] << (x[2] - e), y[0] * y[1] << (y[2] - e)), e


def _gbits(g):
    return max(abs(g[0]).bit_length(), abs(g[1]).bit_length())


def _gmul(a, b):
    return a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]


def _gpow(g, n):
    r = (1, 0)
    while n:
        if n & 1:
            r = _gmul(r, g)
        n >>= 1
        if n:
            g = _gmul(g, g)
    return r


def _gnorm(g, e):
    a = abs(g[0]) | abs(g[1])
    v = (a & -a).bit_length() - 1
    return g[0] >> v, g[1] >> v, e + v


# ---------------------------------------------------------------- log_gamma

_tangent = [0]                     # [0, T_1, T_2, ...]
_stirling = {}                     # precision -> [0, c_1, c_2, ...], c_n = B_2n/(2n(2n-1)) in units 2^-precision, floor
_stirling_size = [0]               # upper bounds of log2|c_n|


def _tangent_numbers(n, tick):
    """T_1 .. T_n at least (Modern Computer Arithmetic, Algorithm 4.3)."""
    global _tangent, _stirling_size
    if len(_tangent) <= n:
        n += (n >> 3) + 16
        T = [0, 1] + [0] * (n - 1)
        for k in range(2, n + 1):
            T[k] = (k - 1) * T[k - 1]
        work = 0
        for k in range(2, n + 1):
            for j in range(k, n + 1):
                T[j] = (j - k) * T[j - 1] + (j - k + 2) * T[j]
            work += (n + 1 - k) * (64 + (n >> 3))
            if tick is not None and work > _CHUNK:
                tick(work)
                work = 0
        size = [0]
        for k in range(1, n + 1):
            size.append(T[k].bit_length() - _stirling_den(k).bit_length() + 1)
        _tangent, _stirling_size = T, size
    return _tangent


def _stirling_den(n):
    """|B_2n| = 2n T_n/(4^n (4^n - 1)), so |c_n| = T_n/((2n-1) 4^n (4^n - 1))."""
    return (2 * n - 1) * ((1 << 2 * n) - 1) << 2 * n


def _stirling_coefficients(V, n, tick):
    """floor(c_k 2^G), k = 1..n at least, and G >= V."""
    G = (V + 63 >> 6 << 6) if V < 1024 else (V + 1023 >> 10 << 10)
    c = _stirling.get(G)
    if c is None or len(c) <= n:
        T = _tangent_numbers(n, tick)
        c = list(c) if c else [0]
        step = _every(G)
        for k in range(len(c), n + 1):
            v = (T[k] << G) // _stirling_den(k)
            c.append(v if k & 1 else -v - 1)
            if tick is not None and k % step == 0:
                tick(_CHUNK)
        if len(_stirling) > 12:
            _stirling.clear()
        _stirling[G] = c
    return c, G


def _sin_pi_ball(n, e, W, tick):
    """sin(pi f), f = n 2^e in (0, 1/2], relative radius about 2^-W. h = pi f/3^k, then k times
    sin 3a = 3 sin a - 4 sin^3 a. Units 2^-F, F = V + m, f <= 2^-m; every argument is <= 1.05 * 2^-m after k >= 1 divisions.
    Error of h <= 3, of the series h (1 - u/6 (1 - u/20 ...)) <= 10 in all; one tripling: 3 err + 3, so 3^k (10 + 3/2)."""
    m = max(1, -(n.bit_length() + e))
    k = max(1, (_isqrt(W) >> 2) - (m >> 1))
    V = W + 2 * k + 6
    F = V + m
    P = _const('pi', V + 4, tick)
    h = _shift(P * n, F + e - V - 4) // 3 ** k
    u = (h * h) >> (F + m)
    one = 1 << V
    A = one
    if u:
        lz = V - u.bit_length()                                    # u <= 0.28, so lz >= 1
        terms = small = 0
        while small < V:                                           # u^terms/(2 terms + 1)! <= 2^-small
            terms += 1
            small += lz + (2 * terms * (2 * terms + 1)).bit_length() - 1
        step = _every(V)
        for j in range(terms, 0, -1):
            A = one - ((A * u) >> V) // (2 * j * (2 * j + 1))
            if tick is not None and j % step == 0:
                tick(_CHUNK)
    s = (h * A) >> V
    for j in range(k):
        s = (s * (3 * one - ((s * s) >> (F + m - 2)))) >> V
    return s, 12 * 3 ** k, F


def _log_gamma_ball(x, F, tick):
    """log|Gamma(x)| in units 2^-F, x finite, not 0, -1, -2, ... (log.md 5). F may be negative."""
    s, M, e = x
    f = max(F, 0)
    # beta of log.md 5.2, measured: 0.375 for few bits, 0.25, and 0.4 where the Bernoulli numbers get expensive
    bound = max(3, 1 + (3 * f >> 3 if f < 200 else f >> 2 if f < 4000 else 2 * f // 5))
    while True:
        r = _try_log_gamma_ball(s, M, e, F, f, bound, tick)
        if r is not None:
            return r
        bound *= 2


def _try_log_gamma_ball(s, M, e, F, f, bound, tick):
    E = M.bit_length() + e
    small = E <= bound.bit_length()
    cut = 0
    if s > 0 and not small:
        r, X, Xe = 0, M, e
    else:
        # z0 = x or 1 - x in fixed point, units 2^-G; cut short only if x has very low bits
        H = f + bound.bit_length() + max(E, 0) + 12
        G = max(0, -e)
        if G > H:
            G = H
            cut = 1
        z = _shift(M, e + G)
        if s < 0:
            z += 1 << G
        r = max(0, bound - (z >> G))
        X, Xe = z + (r << G), -G
    EX = X.bit_length() + Xe
    kb = EX.bit_length()
    # log X, needed with absolute error 2^-(F + EX)
    L = log_ball(X, Xe, max(8, F + EX + kb + 4), tick)
    Lm, Lr, LF = L
    mid, rad = _to(((Lm - (1 << LF)) * X, Lr * X, LF - Xe), F)
    a, b = _to((Lm, Lr, LF + 1), F)
    mid -= a
    rad += b
    if cut:
        rad += 1                                                   # psi(X) < EX <= 2^kb, X off by < 2^-H
    if F > 0:
        mid += _half_log_2pi(F, tick)
        rad += 2
        if EX > F:
            rad += 1                                               # the whole sum is below 1/(12 X)
        else:
            v = _stirling_sum(X, Xe, (Lm - Lr) * 94547 >> LF, F, tick)
            if v is None:
                return None
            mid += v
            rad += 4
    else:
        rad += 2                                                   # log(2 pi)/2 + 1/(12 X) < 2 units
    if not r and s > 0:
        return mid, rad, F
    # logarithm of x(x+1)...(x+r-1), or of pi (1-x)(2-x)...(r-x)/|sin(pi x)|
    V = f + r.bit_length() + 8
    if s > 0:
        sh = max(0, M.bit_length() - V)
        P, Pe, k0 = M >> sh, e + sh, 1
    else:
        P, Pe, k0 = _const('pi', V, tick), -V, 0
    one = 1 << -Xe
    y = z + (one if k0 else 0)
    step = _every(V)
    for j in range(k0, r):
        P *= y
        y += one
        sh = P.bit_length() - V
        if sh > 0:
            P >>= sh
            Pe += sh
        Pe += Xe
        if tick is not None and j % step == step - 1:
            tick(_CHUNK)
    # each factor and each product: relative error < 2^-(V-2), with the other three in all < (r+3) 2^(2-V) <= 2^-(f+4)
    if s < 0:
        n, ne = _fraction(M, e)
        S, Sr, SF = _sin_pi_ball(n, ne, V + 4, tick)
        sh = V + S.bit_length()
        P = (P << sh) // S
        Pe += SF - sh
        rad += ((Sr << f + 2) // S) + 1
    a, b = _to(log_ball(P, Pe, V, tick), F)
    if s > 0:
        return mid - a, rad + b + 1, F
    return a - mid, rad + b + 1, F


def _fraction(M, e):
    """Distance of M 2^e (not an integer) to the nearest integer."""
    q = 1 << -e if -e <= M.bit_length() + 1 else 0
    if not q:
        return M, e                                                # below 1/2 already
    r = M & (q - 1)
    return min(r, q - r), e


def _stirling_sum(X, Xe, lg, F, tick):
    """sum c_n/X^(2n-1) in units 2^-F with the remainder below one unit; lg/2^16 <= log2 X. Radius 4 units.
    None if the terms do not get small enough. Horner in 1/X^2, units 2^-V: each step adds < 2 units."""
    V = F + 4
    limit = (355 * _shift(X, Xe)) // 113 + 1
    n = 1
    goal = -(F << 16)
    size = _stirling_size
    while True:
        if n >= len(size):
            _tangent_numbers(n, tick)
            size = _stirling_size
        if (size[n] << 16) - (2 * n - 1) * lg <= goal:
            break
        n += 1
        if n > limit:
            return None
    if n == 1:
        return 0
    c, G = _stirling_coefficients(V, n - 1, tick)
    d = G - V
    sh = V - 2 * Xe
    X2 = X * X
    v = (1 << sh) // X2 if sh >= 0 else 0
    h = 0
    step = _every(V)
    for k in range(n - 1, 0, -1):
        h = ((h * v) >> V) + (c[k] >> d)
        if tick is not None and k % step == 0:
            tick(_CHUNK)
    h = (h << -Xe) // X if Xe <= 0 else _shift(h, -Xe) // X
    return h >> 4


def _log_gamma_size(x):
    """About log2|log|Gamma(x)||, only to choose the first precision."""
    s, M, e = x
    E = M.bit_length() + e
    if E > 2:
        return E + E.bit_length() - 2
    if E < 0:
        return (-E).bit_length() - 1
    if s < 0:
        return 0
    d = min(abs(M - (1 << -e)), abs(M - (2 << -e))) if e <= 0 else 1
    if not d:
        return 0
    return min(0, d.bit_length() + min(e, 0) - 1)


def real_log_gamma(x, p, mode='N', tick=None):
    if _special(x):
        return (NAN, NAN) if x == NINF else (x, None)
    s, M, e = x
    if not M:
        return INF, None
    integer = e >= 0 or not M & ((1 << -e) - 1) if -e <= M.bit_length() else False
    if s < 0 and integer:
        return NAN, NAN
    if s > 0 and integer and M.bit_length() + e <= 2 and _shift(M, e) in (1, 2):
        return PZERO, None
    size = _log_gamma_size(x)
    re = _loop(lambda w: _log_gamma_ball(x, w - size, tick), p, mode if s > 0 else 'N', p + 14, True, None, tick,
               (((x, PZERO),), p))
    if s > 0:
        return re, None
    return re, _pi_times(-(_shift(M, e) + 1), 0, p, 'N', tick)
