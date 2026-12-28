"""Definite integrals to many digits: the double exponential rule, on first use.

H. Takahasi and M. Mori, Double exponential formulas for numerical integration, Publ. RIMS Kyoto Univ. 9 (1974).
D. H. Bailey, K. Jeyabalan and X. S. Li, A comparison of three high-precision quadrature schemes, Experimental
Mathematics 14 (2005): the step is halved until the changes say that the digits are there.

The integral of f from a to b is the integral of f(x(t)) x'(t) over all t, by the trapezoidal rule, which converges very fast
where that function is analytic and dies out double exponentially:

    a, b finite       x = a + (b - a) r and x = b - (b - a) r,  r = q/(1 + q),  q = exp(-pi sinh|t|)
    from a to oo      x = a + r,  r = exp(pi/2 sinh t)
    from -oo to oo    x = r,      r = sinh(pi/2 sinh t)

Each sample is f of an exact number, a plus or minus an exact distance r, enclosed by ball arithmetic: neither a singular end
nor cancellation in f costs digits.

What comes out is an estimate, not a proof. It is given only if two runs, with other nodes and at another precision, and the
double precision value agree. Otherwise the answer is an error.
"""

import functools


_INF = float("inf")


class NoValue(ValueError):
    """The digits asked for can't be had; the message says why."""


@functools.lru_cache(maxsize=4096)
def _node(kind, n, k, shift, w):
    """The node t = n/2^k + 1/shift: the distance r and the weight, each as (m, e) of w bits."""
    from _sage_real import RealField
    R = RealField(w)
    t = R(n * shift + (1 << k)) / (shift << k)
    if kind == "finite":
        t = abs(t)
    e = t.exp()
    c = R.pi() * (e + 1 / e) / 2
    s = R.pi() * (e - 1 / e) / 2
    if kind == "finite":
        q = (-s).exp()
        r = q / (1 + q)
        weight = c * r / (1 + q)
    elif kind == "half":
        r = (s / 2).exp()
        weight = c / 2 * r
    else:
        q = (s / 2).exp()
        r = (q - 1 / q) / 2
        weight = c * (q + 1 / q) / 4
    return (r._m, r._e), (weight._m, weight._e)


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
        v = m << (e - low) if e >= low else (m + (1 << (low - e - 1))) >> (low - e)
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
        if self.kind == "line":
            return r
        if self.kind == "finite":
            r = self.width * r
            return self.a + r if n * self.shift + (1 << k) < 0 else self.b - r
        return self.a + r if self.b is None else self.b - r

    def __call__(self, n, k):
        r, weight = _node(self.kind, n, k, self.shift, self.w)
        parts = _enclosed(self.f.subs({self.x: self.point(n, k, r)}), self.w)
        return tuple((m * weight[0], e + weight[1]) for m, e in parts)


def _enclosed(value, w):
    """The number value's real and imaginary parts as (m, e), each to about w bits."""
    from _sage_expr import _call
    bits = w
    while True:
        box = _call("enclose_ball", value._s, str(bits), "")
        if box[0] == "base":
            raise NoValue("the integrand has a function that is known in double precision only")
        if box[0] in ("inf", "-inf", "nan", "complex_nan"):
            raise NoValue("the integrand has no finite value at %s" % value)
        if box[0] != "retry":
            ends = [(int(box[i], 16), int(box[i + 1])) for i in range(0, 8, 2)]
            parts, sizes, errors = [], [], []
            for lo, hi in (ends[:2], ends[2:]):
                e = min(lo[1], hi[1])
                p, q = lo[0] << (lo[1] - e), hi[0] << (hi[1] - e)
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
            raise NoValue("the integrand cannot be computed to the digits asked for at a sample")
        bits *= 2


def _run(f, x, a, b, kind, shift, bits, w):
    """((real part, imaginary part), lost): the integral to about bits bits under the size of its value, from nodes of w bits;
    lost says how many bits the sum lost to cancellation."""
    sample = _Samples(f, x, a, b, kind, shift, w)
    k = 2
    terms, tops, ends = [], [], []
    # how far the nodes go: past the last term that matters, on each side
    for step in (-1, 1):
        n, small = (0 if step > 0 else -1), 0
        while small < 4 or abs(n) < 8:
            if abs(n) > 40:
                raise NoValue("the integrand does not die out at an end of the interval, or too slowly")
            v = sample(n, k)
            terms.append(v)
            s = max((_size(p) for p in v if p[0]), default=None)
            if s is not None:
                tops.append(s)
            small = small + 1 if s is None or s < max(tops) - w else 0
            n += step
        ends.append(n)
    if not tops:
        raise NoValue("every sample of the integrand is 0")
    before, change, slow = None, None, 0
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
                return value, max(sizes) - top if top is not None else w
            lost = max(sizes) - top if top is not None else w
            if lost > w - bits - 12 and (d is None or max(sizes) - d >= w - 12):
                return value, lost  # (all that w bits can say)
            # (halving the step doubles the digits of an analytic function; near a kink or a pole it doesn't)
            slow = slow + 1 if change is not None and now < min(1.3 * change + 2, bits + 8) else 0
            if k >= 6 and slow >= 2:
                raise NoValue("halving the step does not bring the digits: a kink, a pole or a fast oscillation inside")
            change = now
        before = value
        k += 1
        terms.extend(sample(n, k) for n in range((ends[0] << k - 2) + 1, ends[1] << k - 2, 2))


def integral(f, x, a, b, bits):
    """The integral of f over x from a to b, an element of RealField(bits), or of ComplexField(bits) if it isn't real; NoValue
    if the digits can't be had."""
    from _sage_real import ComplexField, ComplexNumberMP, RealField, RealNumberMP, _round_int
    ends = float(a), float(b)
    if ends == (-_INF, _INF):
        kind, a, b = "line", None, None
    elif ends[0] == -_INF or ends[1] == _INF:
        kind, a, b = "half", None if ends[0] == -_INF else a, None if ends[1] == _INF else b
    else:
        kind = "finite"
    values, w = [], bits + 32
    # The error of a step h is a sum of terms F(2 pi j/h) cos(2 pi j t0/h) if f is even. Nodes from t0 = 1/3 or 1/5 on
    # keep each cosine away from 0 at every h = 2^-k. With t0 = 3/64 the first one is 0 at h = 1/16, and the sums for 1/16 and
    # 1/32 agree on a wrong value.
    for shift in (3, 5):
        for _ in range(4):
            value, lost = _run(f, x, a, b, kind, shift, bits, w)
            if lost <= w - bits - 12:
                break
            w = bits + lost + 32
        else:
            raise NoValue("the value is 0 or too close to it for a number of correct digits")
        values.append(value)
        w += 64
    top = max(_size(v) for v in values[1] if v[0])
    for v, u in zip(*values):
        d = _size(_minus(u, v))
        if d is not None and d > top - bits - 4:
            raise NoValue("two runs with different nodes don't agree")
    if kind == "finite":
        width, = [p for p in _enclosed(b - a, w)[:1]]
        values[1] = [(m * width[0], e + width[1]) for m, e in values[1]]
        top = max(_size(v) for v in values[1] if v[0])
    R = RealField(bits)
    # (a part that is only the rounding of the other is 0)
    re, im = (RealNumberMP(R, *_round_int(m, e, bits, "RNDN")) if m and _size((m, e)) > top - bits - 4 else R(0) for m, e in values[1])
    return ComplexField(bits)(re, im) if im else re


def _minus(u, v):
    (m, e), (p, q) = u, v
    low = min(e, q)
    return (m << (e - low)) - (p << (q - low)), low
