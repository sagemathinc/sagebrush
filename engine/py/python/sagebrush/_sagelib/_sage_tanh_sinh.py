"""Definite integrals to many digits: the double exponential rule, on first use.

H. Takahasi and M. Mori, Double exponential formulas for numerical integration, Publ. RIMS Kyoto Univ. 9 (1974).
D. H. Bailey, K. Jeyabalan and X. S. Li, A comparison of three high-precision quadrature schemes, Experimental
Mathematics 14 (2005): the step is halved until the changes say that the digits are there.

The integral of f from a to b is the integral of f(x(t)) x'(t) over all t, by the trapezoidal rule, which converges very fast
where that function is analytic and dies out double exponentially:

    a, b finite       x = a + (b - a) r and x = b - (b - a) r,  r = q/(1 + q),  q = exp(-pi sinh|t|)
    from a to oo      x = a + r,  r = exp(pi/2 sinh t)
    from -oo to oo    x = r,      r = sinh(pi/2 sinh t)

An integrand that dies out exponentially at oo needs no double exponential there, and fewer nodes with

    from a to oo      x = a + r,  r = exp(t - exp(-t))
    from -oo to oo    x = r,      r = sinh t

Each sample is f of an exact number, a plus or minus an exact distance r, enclosed by ball arithmetic: neither a singular end
nor cancellation in f costs digits.

What comes out is an estimate, not a proof. It is given only if two runs, with other nodes and at another precision, and the
double precision value agree (three runs, where double precision has no value). Otherwise the answer is an error.
"""

import functools
import math


_INF = float("inf")


class _NoValue(ValueError):
    """The digits asked for can't be had; the message says why."""


def _exp(m, e, w):
    """e^(m*2^e) as (m, e), to w bits."""
    from _sage_real import RealField, RealNumberMP, _round_int
    R = RealField(w)
    v = RealNumberMP(R, *_round_int(m, e, w, "RNDN")).exp() if m else R(1)
    return v._m, v._e


def _fixed(v, p):
    # the number m*2^e in units of 2^-p
    m, e = v
    return m << (e + p) if e + p >= 0 else m >> (-e - p)


@functools.lru_cache(maxsize=16)
def _constants(shift, p):
    """pi and e^(1/shift), in units of 2^-p."""
    from _sage_real import RealField
    pi = RealField(p + 8).pi()
    return _fixed((pi._m, pi._e), p), _fixed(_exp((1 << p + 8) // shift, -p - 8, p + 8), p)


@functools.lru_cache(maxsize=4096)
def _power(n, k, p):
    """e^(n/2^k) in units of 2^-p, by products of earlier ones."""
    if n and k and n % 2 == 0:
        return _power(n // 2, k - 1, p)
    if k and n != 1:
        return _power(n - 1, k, p) * _power(1, k, p) >> p
    return _fixed(_exp(n, -k, p + 8), p)


@functools.lru_cache(maxsize=4096)
def _node(kind, n, k, shift, w):
    """The node t = n/2^k + 1/shift: the distance r and the weight, each as (m, e) of w bits."""
    p = w + 40  # (the hyperbolic functions in units of 2^-p: t is small)
    pi, first = _constants(shift, p)
    grown = _power(n, k, p) * first >> p
    inverse = (1 << 2 * p) // grown
    if kind == "line fast":
        return _cut((grown - inverse, -p - 1), w), _cut((grown + inverse, -p - 1), w)
    if kind == "half fast":
        m, e = _exp(-inverse, -p, w + 40)
        m *= grown
        return _cut((m, e - p), w), _cut((m * ((1 << p) + inverse), e - 2 * p), w)
    c, s = pi * (grown + inverse) >> p + 1, pi * (grown - inverse) >> p + 1
    if kind == "finite":
        m, e = _exp(-abs(s), -p, w + 8)
        below = (1 << p) + _fixed((m, e), p)
        m = (m << p) // below
        r, weight = (m, e), (c * m // below, e)
    else:
        m, e = _exp(abs(s) if kind == "line" else s, -p - 1, p)
        if kind == "half":
            r, weight = (m, e), (c * m, e - p - 1)
        else:
            inverse = (1 << -2 * e) // m if e <= 0 else 0
            r, weight = (m - inverse if s >= 0 else inverse - m, e - 1), (c * (m + inverse), e - p - 2)
    return _cut(r, w), _cut(weight, w)


def _cut(v, w):
    m, e = v
    more = abs(m).bit_length() - w
    return (m >> more, e + more) if more > 0 else v


def _size(v):
    # (the exponent of the number m*2^e; None for 0)
    m, e = v
    return abs(m).bit_length() + e if m else None


def _total(terms, w):
    """The sum of the numbers (m, e), to w bits under the largest, and the exponent of the sum of their sizes."""
    tops = [_size(v) for v in terms if v[0]]
    if not tops:
        return (0, 0), None
    low = max(tops) - w
    total = sizes = 0
    for m, e in terms:
        if e >= low:
            v = m << (e - low)
        elif abs(m).bit_length() + e < low:
            continue
        else:
            v = (m + (1 << (low - e - 1))) >> (low - e)
        total += v
        sizes += abs(v)
    return (total, low), sizes.bit_length() + low


class _Samples:
    """f(x(t)) x'(t) for the nodes of one run."""

    def __init__(self, f, x, a, b, kind, shift, w):
        self.f, self.x, self.a, self.b, self.kind, self.shift, self.w = f, x, a, b, kind, shift, w
        self.width = b - a if kind == "finite" else None

    def point(self, n, k, r):
        from _sage_expr import _expr, _Fraction
        m, e = r
        r = _expr(_Fraction(m << e) if e >= 0 else _Fraction(m, 1 << -e))
        if self.kind[:4] == "line":
            return r
        if self.kind == "finite":
            r = self.width * r
            return self.a + r if n * self.shift + (1 << k) < 0 else self.b - r
        return self.a + r if self.b is None else self.b - r

    def __call__(self, n, k):
        r, weight = _node(self.kind, n, k, self.shift, self.w)
        parts = _at(self.f, self.x, self.point(n, k, r), self.w)
        return tuple((m * weight[0], e + weight[1]) for m, e in parts)


def _at(f, x, point, w, most=None):
    """f at the point, as _enclosed; an exponential too small to be written is 0."""
    from _sage_expr import Expression, _one
    value = _one("subs", f._s, x._s, point._s)
    try:
        # (not for long: a tiny exponential beside other terms takes much time, and is 0 below)
        return _enclosed(value, w, 4 * w)
    except (_NoValue, ArithmeticError):
        rules, todo = [], [f]
        while todo:
            t = todo.pop()
            op = t._op()
            if op[:2] == ["pow", "ce"] and t._names():
                g = _enclosed(_one("subs", op[2], x._s, point._s), 64)[0]
                if g[0] < 0 and _size(g) > 30:
                    rules.extend((t._s, "n0/1;"))
                    continue
            todo.extend(Expression(u) for u in op[1:] if op[0] != "symbol")
        if not rules:
            return _enclosed(value, w, most)
        return _enclosed(_one("subs", _one("subs", f._s, *rules)._s, x._s, point._s), w, most)


def _enclosed(value, w, most=None):
    """The number value's real and imaginary parts as (m, e), each to about w bits; ArithmeticError if that takes more than most bits."""
    from _sage_expr import _call
    bits = w
    while True:
        if most is not None and bits > most:
            raise ArithmeticError("more bits than allowed")
        box = _call("enclose_ball", value._s, str(bits), "")
        if box[0] == "base":
            raise _NoValue("the integrand has a function that is known in double precision only")
        if box[0] in ("inf", "-inf", "nan", "complex_nan"):
            raise _NoValue("the integrand has no finite value at %s" % value)
        if box[0] != "retry":
            ends = [(int(box[i], 16), int(box[i + 1])) for i in range(0, 8, 2)]
            parts, sizes, errors = [], [], []
            for lo, hi in (ends[:2], ends[2:]):
                e = min(lo[1] if lo[0] else hi[1], hi[1] if hi[0] else lo[1])
                p, q = (end[0] << (end[1] - e) if end[0] else 0 for end in (lo, hi))
                parts.append((p + q, e - 1))
                sizes.append(_size((p + q, e - 1)))
                errors.append(_size((q - p, e - 1)))
            top = max((s for s in sizes if s is not None), default=None)
            wrong = max((s for s in errors if s is not None), default=None)
            if wrong is None or top is not None and wrong <= top - w + 8:
                return parts
            if wrong < -64 * w:
                return [(0, 0), (0, 0)]  # (zero, or too small to matter to any sum)
        if bits > 64 * w:
            raise _NoValue("the integrand cannot be computed to the digits asked for at a sample")
        bits *= 2


def _more_beyond(sample, ends, k, enough, w):
    """Whether f(r) r, at distances r beyond the last nodes, comes back to a size that matters."""
    for side, n in zip((-1, 1), ends):
        far = _size(_node(sample.kind, n, k, sample.shift, w)[0])
        if far is None:
            continue
        way = 1 if far > 0 else -1
        for j in range(abs(far) + 8, 10000, w // 2):
            r = (side if sample.kind[:4] == "line" else 1, way * j)
            try:
                size = max((_size(v) for v in _at(sample.f, sample.x, sample.point(n, k, r), 64, 4096) if v[0]), default=None)
            except (ValueError, ArithmeticError):
                break  # (as a rule too small to be written, or a sine so far out that it says nothing)
            if size is not None and size + way * j > enough:
                return True
    return False


def _run(f, x, a, b, kind, shift, bits, w):
    """((real part, imaginary part), lost, k): the integral to about bits bits under the size of its value, from nodes of w bits;
    lost says how many bits the sum lost to cancellation, k that the last step was 2^-k."""
    sample = _Samples(f, x, a, b, kind, shift, w)
    k = 2
    terms, tops, ends = [], [], []
    # how far the nodes go: past the last term that matters, on each side
    for step in (-1, 1):
        n, small = (0 if step > 0 else -1), 0
        while small < 4 or abs(n) < 8:
            if abs(n) > (40 if kind in ("finite", "half", "line") else 160):
                raise _NoValue("the integrand does not die out at an end of the interval, or too slowly")
            v = sample(n, k)
            terms.append(v)
            s = max((_size(p) for p in v if p[0]), default=None)
            if s is not None:
                tops.append(s)
            small = small + 1 if s is None or s < max(tops) - w else 0
            n += step
        ends.append(n)
    if tops and _more_beyond(sample, ends, k, max(tops) - w + 16, w):
        raise _NoValue("the integrand has a part far out, beyond the nodes, or the integral diverges")
    if not tops:
        raise _NoValue("every sample of the integrand is 0")
    before, change, gain, slow = None, None, None, 0
    while True:
        sums = [_total([v[i] for v in terms], w) for i in (0, 1)]
        value = [(m, e - k) for (m, e), _ in sums]
        sizes = [s - k for _, s in sums if s is not None]
        top = max((s for s in map(_size, value) if s is not None), default=None)
        if before is not None:
            differences = [_size(_minus(u, v)) for u, v in zip(value, before)]
            d = max((s for s in differences if s is not None), default=None)
            now = w if d is None else max(top - d, 0) if top is not None else 0
            # (each halving doubles the digits: a longer jump may be an accident, and one more step tells)
            if now >= bits + 8 and change is not None and 3 * change >= bits:
                return value, max(sizes) - top if top is not None else w, k
            lost = max(sizes) - top if top is not None else w
            if lost > w - bits - 12 and (d is None or max(sizes) - d >= w - 20):
                return value, lost, k  # (all that w bits can say)
            # (halving the step doubles the digits of an analytic function; near a kink or a pole it doesn't)
            # (counted from the size of the terms: a value near 0 has none of its digits until late)
            good = w if d is None else max(sizes) - d
            slow = slow + 1 if gain is not None and good < min(1.3 * gain + 2, w - 20) else 0
            if k >= 8 and slow >= 2:
                raise _NoValue("halving the step does not bring the digits: a kink, a pole or a fast oscillation inside")
            change, gain = now, good
        before = value
        k += 1
        terms.extend(sample(n, k) for n in range((ends[0] << k - 2) + 1, ends[1] << k - 2, 2))


def _dies_fast(f, x, a, b, kind):
    """Whether f seems to die out exponentially at the infinite ends: from 2^12 to 2^16 a power x^-p loses a third more bits."""
    sides = ([(a, 1)] if a is not None else [(b, -1)]) if kind == "half" else [(0, 1), (0, -1)]
    for end, side in sides:
        try:
            near, far = (max((_size(v) for v in _enclosed(f.subs({x: end + side * 2 ** k}), 64) if v[0]), default=-_INF) for k in (12, 16))
        except _NoValue:
            continue  # (exp(-exp(x)), too small to be written: nearer nodes tell)
        if not far < min(2 * near, -32) and far > -_INF:
            return False
    return True


def _spread(kind, p, lo, hi):
    """How far apart the nodes are at p, a number inside the interval, divided by the step."""
    if kind == "finite":
        r = min(p - lo, hi - p) / (hi - lo)
        return math.pi * math.hypot(1, math.log((1 - r) / r) / math.pi) * r * (1 - r) * (hi - lo)
    line = kind[:4] == "line"
    r = p if line else p - lo if hi == _INF else hi - p
    size = math.hypot(1, r) if line else r
    if kind[-4:] == "fast":
        return size if line else r * (1 + max(0.0, -math.log(r)))
    return size * math.hypot(math.pi / 2, math.asinh(r) if line else math.log(r))


def _narrow(f, x, point, scale, first, room, enough, bits):
    """Whether f has a peak at the point that is too narrow for the nodes, which are scale/2^first apart there.

    The central difference of order 12, over its largest coefficient, is what f has at the point beyond the values around
    it. Where f is smooth it dies out with the distance d between the values; for a peak narrower than d it is the peak.
    room: how far the interval goes on. enough: the exponent of the changes of the integral that matter."""
    from _sage_expr import _expr, _Fraction
    w = bits + 64
    point, high = _Fraction(point), math.frexp(scale)[1]

    def at(k, j):
        return _at(f, x, _expr(point + j * _Fraction(scale) / (1 << k)), w)

    def size(parts):
        return max((s for s in map(_size, parts) if s is not None), default=-_INF)
    try:
        middle = at(0, 0)
    except (ValueError, ArithmeticError):
        middle = None  # (a pole; or not, as in sin(x)/x at 0)
    try:
        # A pole there: f(p + d) d does not die out as it does beside a limit, however small it is.
        near, far = (size([v for j in (-1, 1) for v in at(k, j)]) for k in (first + 34, first + 14))
        if near > -_INF and near - 20 >= far - 2 and (middle is None or size(middle) > near):
            return True
        before, k = None, first
        while 6 * scale / 2 ** k >= room:
            k += 1
        while middle is not None:
            around = [(math.comb(12, 6 + j) * (-1) ** abs(j), middle if j == 0 else at(k, j)) for j in range(-6, 7)]
            left = [_total([(c * v[i][0], v[i][1]) for c, v in around], w) for i in (0, 1)]
            now = size([v for v, _ in left]) - 10
            noise = max((s for _, s in left if s is not None), default=0) - w + 8
            if now < noise or now + high - k < enough:
                break
            if before is not None and now >= before - 2:
                return True
            before, k = now, k + 2
    except (ValueError, ArithmeticError):
        pass
    return False


def _definite(f, x, a, b, bits, near=None, points=(), unsure=None, asked=None):
    """The integral of f over x from a to b, an element of RealField(bits), or of ComplexField(bits) if it isn't real; _NoValue
    if the digits can't be had. Its value in double precision, near, has to be the same to 12 digits; without one, a third run
    has to agree. At the points, the integrand must not have a peak that is too narrow for the nodes. A part that may
    be 0 or not is given as 0, and its number, 0 or 1, is put into unsure. asked: the bits that a small part needs, if
    bits is more than that for its sake."""
    from _sage_real import ComplexField, ComplexNumberMP, RealField, RealNumberMP, _round_int
    whole, ends = (a, b), (float(a), float(b))
    if ends == (-_INF, _INF):
        kind, a, b = "line", None, None
    elif ends[0] == -_INF or ends[1] == _INF:
        kind, a, b = "half", None if ends[0] == -_INF else a, None if ends[1] == _INF else b
    else:
        kind = "finite"
    if kind != "finite" and _dies_fast(f, x, a, b, kind):
        kind += " fast"
    values, w = [], bits + 32
    # The error of a step h is a sum of terms F(2 pi j/h) cos(2 pi j t0/h) if f is even. Nodes from t0 = 1/3 or 1/5 on
    # keep each cosine away from 0 at every h = 2^-k. With t0 = 3/64 the first one is 0 at h = 1/16, and the sums for 1/16 and
    # 1/32 agree on a wrong value.
    for shift in (3, 5, 7) if near is None else (3, 5):
        for _ in range(3):
            value, lost, level = _run(f, x, a, b, kind, shift, bits, w)
            if lost <= w - bits - 12:
                break
            w = bits + lost + 32
        else:
            raise _NoValue("the value is 0 or too close to it for a number of correct digits")
        values.append(value)
        w += 64
    last = values[-1]
    top, apart = max(_size(v) for v in last if v[0]), []
    for value in values[:-1]:
        apart.append([_size(_minus(u, v)) for v, u in zip(value, last)])
    worst = [max((d[i] for d in apart if d[i] is not None), default=None) for i in (0, 1)]
    if any(d is not None and d > top - bits - 4 for d in worst):
        raise _NoValue("two runs with different nodes don't agree")
    # Each part by its own size: a small one is right too, or it is asked for with more bits, or it may be 0.
    for i, d in enumerate(worst):
        if d is not None and (not last[i][0] or d > _size(last[i]) - (asked or bits) - 2):
            if last[i][0] and _size(last[i]) > top - bits - 4 and not asked:
                v = _definite(f, x, *whole, bits + top - _size(last[i]) + 8, near, points, unsure, bits)
                return ComplexField(bits)(v)
            if last[i][0] and _size(last[i]) > top - bits - 4:
                raise _NoValue("its %s part is 0 or too close to it for a number of correct digits" % ("real", "imaginary")[i])
            last[i] = (0, 0)
            if unsure is not None:
                unsure.add(i)
    if kind == "finite":
        width = _enclosed(b - a, w)[0]
        if not width[0]:
            raise _NoValue("the ends are too close to each other")
        last = [(m * width[0], e + width[1]) for m, e in last]
        top = max(_size(v) for v in last if v[0])
    R = RealField(bits)
    re, im = (RealNumberMP(R, *_round_int(m, e, bits, "RNDN")) if m else R(0) for m, e in last)
    value = ComplexField(bits)(re, im) if im else re
    # A peak that no node meets shows in none of the runs, but double precision's rule may have met it. Doubles are right to
    # 12 digits as a rule, of the size of the terms.
    allowed = (3e-13 + 1e-14 * 2.0 ** min(lost, 900)) * abs(complex(value))
    if near is not None and abs(complex(value) - near) > allowed:
        raise _NoValue("the value in double precision is another one")
    lo, hi = ends
    for p in points:
        if lo < p < hi and _narrow(f, x, p, _spread(kind, p, lo, hi), level, min(p - lo, hi - p), top - bits, bits):
            raise _NoValue("the integrand has a very narrow peak or a pole at about %s" % p)
    return value


def _minus(u, v):
    (m, e), (p, q) = u, v
    low = min(e, q)
    return (m << (e - low)) - (p << (q - low)), low
