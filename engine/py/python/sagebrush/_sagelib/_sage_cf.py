"""Continued fractions, the parts loaded on demand: periodic ones, comparison, real intervals, and the simplest
rational near a real number.  The classes of finite and lazy continued fractions are sage_all's."""

import math as _math
from fractions import Fraction as _F

import sage_all as _sa


# How many equal quotients of two different infinite continued fractions, one of them not known to be algebraic, are
# compared before the comparison is refused: nothing decides equality then.
_CMP_QUOTIENTS = 1000


def simplest_closed(lo, hi):
    """The rational of least denominator, then least absolute numerator, in [lo, hi]."""
    if lo <= 0 <= hi:
        return _sa.QQ(0)
    if hi < 0:
        return -_sa._simplest_in(-hi, -lo, True, True)
    return _sa._simplest_in(lo, hi, True, True)


def nearby_rational(x, max_error=None, max_denominator=None):
    """x.nearby_rational: exact arithmetic on x's binary value, so that the result is within max_error of x at any
    precision (Sage rounds x - max_error and x + max_error in x's field: RealField(3)(5/8) and 1/13 give it 1/2, 1/8
    away).

    EXAMPLES::

        sage: RR(0.1234).nearby_rational(max_denominator=5), RealField(100)(1/3).nearby_rational(max_error=1/10)
        (1/5, 1/3)
        sage: q = RealField(3)(5/8).nearby_rational(max_error=1/13); q, abs(q - 5/8) <= 1/13  # sagebrush only
        (2/3, True)
    """
    if (max_error is None) == (max_denominator is None):
        raise ValueError("Must specify exactly one of max_error or max_denominator in nearby_rational()")
    q = _sa._real_qq(x)
    if not q:
        return q
    if max_denominator is not None:
        n = int(_sa.ZZ(max_denominator))
        if n == 0:
            raise ZeroDivisionError("Integer division by zero")
        if n < 0:
            raise ValueError("max_denominator must be positive")
        r = _F(abs(q)).limit_denominator(n)
        return _sa._q(-r if q < 0 else r)
    if _sa._real_kind(max_error) is not None:
        e = _sa._real_qq(max_error)
    else:
        try:
            e = _sa.QQ(max_error)
        except (TypeError, ValueError):
            e = _sa._real_qq(x.parent()(max_error))
    e = abs(e)
    return simplest_closed(q - e, q + e)


def numeric_constant(x):
    """The rational or real number a numeric symbolic constant holds (SR(RR(0.1))), or None."""
    try:
        v = x.pyobject()
    except (TypeError, ValueError, AttributeError, NotImplementedError):
        return None
    return v if _sa._real_kind(v) is not None else None


def of_interval(x):
    """The continued fraction whose quotients every number of the real interval x has (all of them for a point).

    EXAMPLES::

        sage: continued_fraction(RIF(1/2)), continued_fraction(RIF(pi))
        ([0; 2], [3; 7, 15, 1, 292, 1, 1, 1, 2, 1, 3, 1, 14])
        sage: continued_fraction(RIF(1, 2))
        Traceback (most recent call last):
        ...
        ValueError: continued fraction can not represent infinity
    """
    try:
        lo, hi = _F(x._lo), _F(x._hi)
    except (TypeError, ValueError, OverflowError):
        raise ValueError("the continued fraction of an unbounded interval") from None
    out = []
    while True:
        a = _math.floor(lo)
        if a != _math.floor(hi):
            break
        out.append(a)
        lo -= a
        hi -= a
        if not lo or not hi:
            break
        lo, hi = 1 / hi, 1 / lo
    return _sa.continued_fraction(out)


def compare(a, b):
    """-1, 0, 1 as the value of a is below, equal to or above b's.

    EXAMPLES::

        sage: continued_fraction(([], [2])) == continued_fraction(([2], [2, 2]))
        True
        sage: continued_fraction(sqrt(2)) == continued_fraction(([1], [2])), continued_fraction(1/2) < continued_fraction(2/3)
        (True, True)
    """
    if a is b:
        return 0
    A, B = isinstance(a, tuple), isinstance(b, tuple)
    limit = None
    if not A and not B:
        # (two infinite ones: equality is decided first, as equal quotients never end)
        if a._periodic is not None and b._periodic is not None:
            if a._periodic == b._periodic:
                return 0
        elif getattr(a, "_x", None) is not None and getattr(a._x, "_s", 0) == getattr(getattr(b, "_x", None), "_s", 1):
            return 0  # (the same expression)
        else:
            u, v = a._algebraic(), b._algebraic()
            if u is not None and v is not None:
                return u[0]._cmp(v[0])
            if u is None and v is None:
                limit = _CMP_QUOTIENTS
    # Different numbers have a first different quotient (a finite one ends with an infinite quotient), and the larger
    # quotient makes the larger number at an even index, the smaller one at an odd index.
    i = 0
    while True:
        p = tuple.__getitem__(a, i) if A and i < len(a) else None if A else a.quotient(i)
        q = tuple.__getitem__(b, i) if B and i < len(b) else None if B else b.quotient(i)
        if p != q:
            above = p is None or (q is not None and p > q)
            return 1 if above == (i % 2 == 0) else -1
        if p is None:
            return 0
        i += 1
        if limit is not None and i >= limit:
            raise NotImplementedError("comparing two continued fractions that agree in their first %d quotients" % limit)


def periodic(pre, period):
    """continued_fraction((pre, period)); with an empty period, the finite one."""
    return Periodic(pre, period) if period else _sa.continued_fraction(list(pre))


class Periodic(_sa._ContinuedFractionReal):
    """The continued fraction with a preperiod and a period, both kept canonical (the shortest), so that equal
    numbers have equal representations.

    EXAMPLES::

        sage: continued_fraction(([1], [2])), continued_fraction(([], [2, 2])), continued_fraction(([1, 2], [3, 2]))
        ([1; (2)*], [(2)*], [1; (2, 3)*])
        sage: continued_fraction(([1], [2])).value(), continued_fraction(([1, 2], [])).value()
        (sqrt(2), 3/2)
    """

    def __init__(self, pre, period):
        pre = [_sa._cf_int(a, "an integer quotient") for a in pre]
        period = [_sa._cf_int(a, "an integer quotient") for a in period]
        if any(a <= 0 for a in period):
            raise ValueError("the elements of the period cannot be negative")
        if any(a <= 0 for a in pre[1:]):
            raise ValueError("all quotient except the first must be positive")
        # Find the shortest repeating block using the lengths of matching
        # prefixes and suffixes, as in the Knuth–Morris–Pratt algorithm.
        prefix = [0] * len(period)
        for i in range(1, len(period)):
            j = prefix[i - 1]
            while j and period[i] != period[j]:
                j = prefix[j - 1]
            prefix[i] = j + (period[i] == period[j])
        size = len(period) - prefix[-1]
        if len(period) % size == 0:
            period = period[:size]
        offset = 0
        while pre and pre[-1] == period[offset - 1]:
            pre.pop()
            offset = (offset - 1) % len(period)
        self._periodic = pre, period[offset:] + period[:offset]

    def __repr__(self):
        pre, period = self._periodic
        repeat = "(" + ", ".join(map(str, period)) + ")*"
        if not pre:
            return "[" + repeat + "]"
        return "[%d; %s]" % (pre[0], ", ".join([*map(str, pre[1:]), repeat]))

    def _algebraic(self):
        if not hasattr(self, "_aa"):
            from _sage_qqbar import AA
            a = AA(self.value())
            self._aa = a, [_F(c) for c in a.minpoly().list()]
        return self._aa

    def value(self):
        pre, period = self._periodic
        from _capacity import heap_figure
        from _memguard import memory_guard
        # Every matrix coefficient has at most the sum of the bit lengths
        # of (|q| + 1), and the discriminant uses products of two coefficients.
        need = 8 * sum((abs(q) + 1).bit_length() for q in pre + period)
        limit = heap_figure() // 4
        if need > limit:
            raise memory_guard("Evaluating a continued fraction period", need, limit, "one continued fraction")
        a, b, c, d = 1, 0, 0, 1
        for q in period:
            a, b, c, d = a * q + b, a, c * q + d, c
        # the purely periodic y = (a y + b)/(c y + d) > 1, so y = (P + r)/Q with r = sqrt(D)
        P, Q, D = a - d, 2 * c, (a - d) ** 2 + 4 * b * c
        a, b, c, d = 1, 0, 0, 1
        for q in pre:
            a, b, c, d = a * q + b, a, c * q + d, c
        # (a y + b)/(c y + d) = (u + a r)/(v + c r), rationalized
        u, v = a * P + b * Q, c * P + d * Q
        norm = v * v - c * c * D
        return _sa._q(_F(u * v - a * c * D, norm)) + _sa._q(_F(a * v - u * c, norm)) * _sa.sqrt(_sa.ZZ(D))

    def preperiod(self):
        return tuple(self._periodic[0])

    def period(self):
        return tuple(self._periodic[1])
