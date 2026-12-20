"""Directed elementary functions for real intervals.

Finite endpoints are exact fractions. Series use integer fixed point with
explicit tail and truncation bounds. Only the final conversion to the
destination precision rounds the enclosure's endpoints to that field.
"""

import math
import sys
from fractions import Fraction as _F

_INF = math.inf


def _is_symbolic(other, include_i=False):
    module = sys.modules.get("_sage_expr")
    return module is not None and isinstance(other, module.Expression) and (include_i or other is not module.I)


class _Enclosure:
    """Use one common parent for both operands, in either order.

    Explicit conversions between balls, intervals and floating point are
    useful, but are not implicit coercions. Within a family, use the lower
    precision and promote real coordinates to complex when necessary.
    """
    __slots__ = ()
    _complex = False
    _ball = False

    def is_zero(self):
        return not self

    def is_exact(self):
        if self._complex:
            return self._x.is_exact() and self._y.is_exact()
        return self._lo == self._hi

    def _pair(self, other):
        field = self._F_
        if isinstance(other, _Enclosure):
            if field is other._F_:
                return self, other
            if self._ball != other._ball:
                raise TypeError("no common parent for intervals and balls")
            if self._complex == other._complex:
                if other._F_._prec < field._prec:
                    field = other._F_
            else:
                from _sage_balls import ComplexBallField, ComplexIntervalField
                field = (ComplexBallField if self._ball else ComplexIntervalField)(
                    min(field._prec, other._F_._prec))
        elif not isinstance(other, (int, _F)):
            from _sage_real import _is_algebraic
            if _is_algebraic(other):
                from _sage_qqbar import QQbar
                promote = other.parent() is QQbar
            elif other is getattr(sys.modules.get("_sage_expr"), "I", None) and other is not None:
                promote = True
            else:
                raise TypeError("no common enclosure parent")
            if promote:
                from _sage_balls import ComplexBallField, ComplexIntervalField
                field = (ComplexBallField if self._ball else ComplexIntervalField)(field._prec)
        return (self if field is self._F_ else field(self)), field(other)

    def __add__(self, other):
        if _is_symbolic(other):
            return NotImplemented
        a, b = self._pair(other)
        return a._add(b)

    __radd__ = __add__

    def __sub__(self, other):
        if _is_symbolic(other):
            return NotImplemented
        a, b = self._pair(other)
        return a._add(-b)

    def __rsub__(self, other):
        a, b = self._pair(other)
        return b._add(-a)

    def __mul__(self, other):
        if _is_symbolic(other):
            return NotImplemented
        if type(other).__name__ in ("FFMatrix", "FFVector"):
            return NotImplemented
        a, b = self._pair(other)
        return a._mul(b)

    __rmul__ = __mul__

    def __truediv__(self, other):
        if _is_symbolic(other):
            return NotImplemented
        a, b = self._pair(other)
        return a._div(b)

    def __rtruediv__(self, other):
        a, b = self._pair(other)
        return b._div(a)

    def _relation(self, op, other):
        from _sage_expr import _EnclosureExpression
        return _EnclosureExpression(self)._rel(op, other)

    def __eq__(self, other):
        if _is_symbolic(other):
            return self._relation("==", other)
        try:
            a, b = self._pair(other)
        except (TypeError, ValueError):
            return False
        if a._complex:
            return a._x == b._x and a._y == b._y
        return a._lo == a._hi == b._lo == b._hi

    def __ne__(self, other):
        """Overlapping enclosures are not certainly unequal.

        EXAMPLES::

            sage: RIF(0, 2) != RIF(1, 3), RIF(0, 1) != RIF(2, 3), RIF(0, 2) != 1
            (False, True, False)
            sage: CIF(2, 3) == CIF(2, 3), CBF(0) != CBF(RBF(0, 1))
            (True, False)
        """
        if _is_symbolic(other):
            return self._relation("!=", other)
        try:
            a, b = self._pair(other)
        except (TypeError, ValueError):
            return True
        if a._complex:
            return a._x != b._x or a._y != b._y
        return a._hi < b._lo or b._hi < a._lo

    def __hash__(self):
        if self._complex:
            return hash(self._x) if not self._y else hash((self._x, self._y))
        return hash((self._lo, self._hi))

    def _ordered(self, other):
        a, b = self._pair(other)
        if a._complex:
            raise TypeError("complex enclosures are unordered")
        return a, b

    def __lt__(self, other):
        if _is_symbolic(other):
            return self._relation("<", other)
        if self._complex:
            return NotImplemented
        a, b = self._ordered(other)
        return a._hi < b._lo

    def __le__(self, other):
        if _is_symbolic(other):
            return self._relation("<=", other)
        if self._complex:
            return NotImplemented
        a, b = self._ordered(other)
        return a._hi <= b._lo

    def __gt__(self, other):
        if _is_symbolic(other):
            return self._relation(">", other)
        if self._complex:
            return NotImplemented
        a, b = self._ordered(other)
        return a._lo > b._hi

    def __ge__(self, other):
        if _is_symbolic(other):
            return self._relation(">=", other)
        if self._complex:
            return NotImplemented
        a, b = self._ordered(other)
        return a._lo >= b._hi


class _RealEnclosure(_Enclosure):
    __slots__ = ()

    def real(self):
        return self

    def imag(self):
        return self._F_.zero()


def _admit(bits):
    import _capacity
    import _memguard
    need = 48 * ((bits + 7) // 8)
    allowance = _capacity.heap_figure() // 4
    if need > allowance:
        raise _memguard.memory_guard("interval arithmetic", need, allowance, "one number")


def _magnitude(q):
    """floor(log2(abs(q))) for a nonzero rational."""
    a, b = abs(q.numerator), q.denominator
    k = a.bit_length() - b.bit_length()
    return k - int((a << max(0, -k)) < (b << max(0, k)))


def _round(q, p, mode):
    from _sage_real import _round_q
    if isinstance(q, float):
        if math.isfinite(q):
            raise ArithmeticError("unexpected finite float endpoint")
        return q
    m, e = _round_q(q.numerator, q.denominator, p, mode)
    return _F(m << e) if e >= 0 else _F(m, 1 << -e)


def _root(q, p, up):
    if q != q or q == _INF or not q:
        return q
    if q < 0:
        raise ValueError("square root of a negative interval endpoint")
    unit = _F(2) ** (_magnitude(q) // 2 + 1 - p)
    v = q / (unit * unit)
    n = math.isqrt(v.numerator // v.denominator)
    return (n + int(up and n * n < v)) * unit


def _series(kind, x, w):
    """Bounds at scale 2^w for x >= 0. For atan/atanh x <= 1/2,
    for sin/cos x <= 1 and for exp x <= 1/2. Each next unsigned
    term contracts by at least 1/2. Thus truncating a recurrence to
    integers loses < 2 units per term and, at the first zero term,
    the whole remaining tail is < 4 units.
    """
    one = 1 << w
    a, b = x.numerator, x.denominator
    odd = kind in ("sin", "atan", "atanh")
    n = int(odd)
    t = one * a // b if odd else one
    if kind != "exp":
        a, b = a * a, b * b
    s, sign = 0, 1
    while t:
        s += sign * t
        if kind == "exp":
            n += 1
            t = t * a // (b * n)
        elif kind in ("atan", "atanh"):
            t = t * a * n // (b * (n + 2))
            n += 2
        else:
            t = t * a // (b * (n + 1) * (n + 2))
            n += 2
        if kind not in ("atanh", "exp"):
            sign = -sign
    err = 2 * n + 4
    return s - err, s + err


def _pi_bounds(field, w):
    # Machin's formula. Keep only the last reduction precision per field.
    cached = getattr(field, "_pi_cache", None)
    if cached is None or cached[0] != w:
        a, b = _series("atan", _F(1, 5), w)
        c, d = _series("atan", _F(1, 239), w)
        field._pi_cache = (w, _F(16*a - 4*d, 1 << w), _F(16*b - 4*c, 1 << w))
    return field._pi_cache[1:]


def _exp(x, p):
    if x != x:
        return x, x
    if x in (_INF, -_INF):
        return (_INF, _INF) if x > 0 else (_F(0), _F(0))
    if not x:
        return _F(1), _F(1)
    s = max(0, _magnitude(x) + 2)
    # Resolve the distance from the tangent 1+x even near zero.
    w = p + s + p.bit_length() + 24 + max(0, -_magnitude(x))
    _admit(w + 2 * math.ceil(abs(x)))
    a, b = _series("exp", abs(x) / (1 << s), w)
    for _ in range(s):
        a, b = a * a >> w, -((-b * b) >> w)
    if x < 0:
        return _F(1 << w, b), _F(1 << w, a)
    return max(1 + x, _F(a, 1 << w)), _F(b, 1 << w)


def _log(x, field):
    if x != x or x == _INF:
        return x, x
    if not x:
        return -_INF, -_INF
    if x == 1:
        return _F(0), _F(0)
    cached = getattr(field, "_log_cache", None)
    if cached is not None and x == cached[0]:
        return cached[1]
    k = _magnitude(x)
    f = x / _F(2) ** k
    p = field._prec
    # Near 1 the quadratic term determines the directed rounding.
    w = p + p.bit_length() + 24 + 2 * max(0, -_magnitude(x - 1))
    _admit(w)
    a, b = _series("atanh", (f - 1) / (f + 1), w)
    if k:
        if getattr(field, "_ln2_bits", None) != w:
            field._ln2 = _series("atanh", _F(1, 3), w)
            field._ln2_bits = w
        c, d = field._ln2
        a += k * (c if k > 0 else d)
        b += k * (d if k > 0 else c)
    result = _F(a, 1 << (w - 1)), _F(b, 1 << (w - 1))
    field._log_cache = (x, result)
    return result


def _trig(v, cosine):
    field, lo, hi = v._F_, v._lo, v._hi
    if lo != lo or hi != hi or (isinstance(lo, float) and lo == hi):
        return field(math.nan)
    if isinstance(lo, float) or isinstance(hi, float) or hi - lo >= 7:
        return field(-1, 1)
    p = field._prec
    w = 2 * p + 24 + max([-_magnitude(x) for x in (lo, hi) if x] + [0])
    mag = max(0, _magnitude(max(abs(lo), abs(hi)) or _F(1)))
    _admit(w + mag)
    a, b = _pi_bounds(field, w + mag)
    # Both endpoints and every possible interior extremum. Reducing by
    # the same quadrant with either bound on pi leaves at most |k|(b-a)/2
    # error in the argument, hence also in the result (Lipschitz 1).
    def point(x):
        if not x:
            return _F(int(cosine)), _F(int(cosine))
        k = math.floor(2 * x / a + _F(1, 2))
        r = x - k * a / 2
        if abs(r) > 1:
            return _F(-1), _F(1)
        quadrant = (k + int(cosine)) % 4
        u, t = _series("cos" if quadrant % 2 else "sin", abs(r), w)
        if (quadrant >= 2) != (quadrant % 2 == 0 and r < 0):
            u, t = -t, -u
        err = abs(k) * (b - a) / 2
        l, h = _F(u, 1 << w) - err, _F(t, 1 << w) + err
        if not cosine:  # |sin x| <= |x|, tight at tiny dyadic inputs
            l, h = max(l, -abs(x)), min(h, abs(x))
        return l, h

    l, h = point(lo)
    if lo != hi:
        u, t = point(hi)
        l, h = min(l, u), max(h, t)
    first = math.ceil(2 * lo / (a if lo < 0 else b)) + int(cosine)
    last = math.floor(2 * hi / (b if hi < 0 else a)) + int(cosine)
    if first + (1 - first) % 4 <= last:
        h = _F(1)
    if first + (3 - first) % 4 <= last:
        l = _F(-1)
    return field._mk(max(-1, l), min(1, h))


def _det(rows, field):
    """Division-free determinant. For nonnegative entries all matrix
    powers are monotone. Compute their columns with integer dot products
    on a common dyadic grid, rounding out after each dot product.
    """
    from _sage_ffmat import _det_sage_real
    n = len(rows)
    if n <= 3 or getattr(field, "_complex", False) or any(
            isinstance(x._lo, float) or x._lo < 0 or isinstance(x._hi, float) for row in rows for x in row):
        return _det_sage_real(rows, field)
    # Allow log2(n) additional bits for accumulated dot-product error.
    # A power through n and the characteristic coefficients grow by
    # at most n factors of the row sum (plus the coefficient sums).
    bounds = [[(x._lo, x._hi) for x in r] for r in rows]
    # A product of n dyadics can use n times as many fractional
    # bits. Keep that grid for point inputs so powers stay exact.
    bits = max(q.denominator.bit_length() for r in bounds for pair in r for q in pair) - 1
    if all(a == b for r in bounds for a, b in r):
        bits *= n
    else:
        bits += n.bit_length()
    peak = max(hi for r in bounds for _, hi in r)
    growth = n * (n.bit_length() + max(0, _magnitude(peak) + 1 if peak else 0) + 2)
    _admit((bits + growth) * n * n)
    scale = 1 << bits
    L = [[a.numerator * (scale // a.denominator) for a, _ in r] for r in bounds]
    H = [[b.numerator * (scale // b.denominator) for _, b in r] for r in bounds]
    F = [(0, 0)] * n
    for t in range(n):
        indices = range(t + 1)
        u, v = [r[t] for r in L[:t + 1]], [r[t] for r in H[:t + 1]]
        A = [(u[t], v[t])]
        for _ in range(t):
            low, high = [], []
            for i in indices:
                a, b = L[i], H[i]
                l = h = 0
                for j in indices:
                    l += a[j] * u[j]
                    h += b[j] * v[j]
                low.append(l >> bits)
                high.append(-(-h >> bits))
            u, v = low, high
            A.append((u[t], v[t]))
        for i in indices:
            l, h = F[i]
            l, h = l - A[i][1], h - A[i][0]
            for j in range(i):
                a, b = A[j]
                c, d = F[i - j - 1]
                l += (-b if d > 0 else -a) * d >> bits
                h -= (a if c > 0 else b) * c >> bits
            F[i] = l, h
    l, h = F[-1]
    if n % 2:
        l, h = -h, -l
    return field._mk(_F(l, scale), _F(h, scale))
