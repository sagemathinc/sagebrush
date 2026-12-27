"""a:d:b whose step or start is not a whole number: how many elements it has, and what they are, in double and
in single.  (Whole numbers need none of this: lib/_matlab.py and src/jit/matlab-ops.ts count them directly.)

Written from public sources: MathWorks, "colon",
https://www.mathworks.com/help/matlab/ref/double.colon.html :
  * the elements are "roughly equal to" a, a+d, ..., a+m*d, m = fix((b-a)/d);
  * empty when d == 0, when d > 0 and a > b, when d < 0 and a < b;
  * b is the last element only when the step lands on it, and for steps that
    are not whole, floating point decides.
"Creating and concatenating matrices" and "Floating-point numbers" (the same
site) say the same of 1:0.2:2.1 and of the spacing of numbers.  No page gives
the rule for the last element: the tolerance and the way an element is
computed are Sagebrush's own, derived below from the rounding errors.

The count.  Let u = 2**-53 (single 2**-24), h(v) half a unit in the last place
of v, and N0 = floor((b-a)/d), exactly.  Element N0+1 lies past b by x > 0.
It counts as b itself when x <= T and x < |d|/2, with
    T = max(h(a) + h(b), s) + (N0+1)*h(d),
s the rounding error of b-a (for steps computed as (b-a)/n), and h(v) = 0 for
whole numbers up to 1/u, which stand for themselves.
Why: a, d and b are the numbers A, D and B that were meant, each rounded once,
so a + N*d - b differs from A + N*D - B by at most h(a) + h(b) + N*h(d); where
d was computed as (b-a)/n it misses b by at most s + n*h(d).  So no element
that was meant is dropped.  And none is added: if A, D, B are multiples of
g = 10**-p, an element past B is past it by at least g, and 2*T < g as long as
the numbers of the range, counted on that grid, have at most 15 digits (6 in
single), since 2*T <= 8*u*M(1 + O(u)), M the largest of them.  Hence the
promise: with at most 15 digits (6 in single) on the grid of the last decimal,
the count is that of the decimals.
A number that is neither whole nor a decimal of up to 15 digits (6 in single)
was evidently computed: if d is not whole, 16*u*|v| takes the place of h(v)
for it.  That is room for three operations on sizes up to 2*|v|: k operations
on k+1 rounded numbers of size S are off by at most (2k+1)*u*S.  It can't tell
an end made smaller on purpose: 0:0.1:1-eps has 11 elements.

The elements.  Element k is a + k*d, computed exactly and rounded once, where
  * decimals of up to 15 digits (6 in single) stand for themselves: 0.1 is
    1/10, not the double next to it;
  * otherwise, if the last element is b to within T, the step is (b-a)/N when
    that is known at least as well as d.
Element 0 is a, and a last element within T of b is b.  Rounding keeps order,
so the elements never go backwards or past b.
"""
from fractions import Fraction
import math

import numpy as np

TOO_LARGE = "Maximum variable size allowed by the program is exceeded."

# Every double, and half the spacing of any two, is a multiple of 2**-1075, so
# plan() and element() work with whole multiples of it: no rounding at all.
_UNIT = 1075
_ONE = 1 << _UNIT
_CHUNK = 1 << 15


class Plan:
    """A range: n elements, element k = (start + k*num) / den."""
    __slots__ = ("n", "a", "b", "single", "start", "num", "den", "end_is_b", "short")

    def __init__(self, n, a, b, single, start=0, num=0, den=_ONE, end_is_b=False):
        self.n = n
        self.a = a
        self.b = b
        self.single = single
        self.start = start
        self.num = num
        self.den = den
        self.end_is_b = end_is_b
        self.short = None           # a caller's list of a short range's elements

    def __len__(self):
        return self.n

    def __repr__(self):
        return "Plan(n=%d, a=%r, b=%r, single=%r)" % (
            self.n, self.a, self.b, self.single)


def _units(x):
    """x as a whole multiple of 2**-1075."""
    p, q = x.as_integer_ratio()
    return p << (_UNIT + 1 - q.bit_length())


def _half_ulp(x, single):
    """The most by which x can differ from the number it was rounded from, in
    units of 2**-1075; 0 for whole numbers up to 2**53 (2**24 in single)."""
    digits, lowest = (24, -149) if single else (53, -1074)
    if abs(x) <= 2.0 ** digits and x == math.floor(x):
        return 0
    return 1 << (max(math.frexp(x)[1] - digits, lowest) - 1 + _UNIT)


def _error(x, half, decimal, single):
    """The error to reckon with in x, in units: `half` for a whole number or
    a short decimal, else that of a short computation, 16*u*|x|."""
    if half == 0 or decimal:
        return half
    return max(half, (abs(_units(x)) >> (20 if single else 49)) + 1)


def _difference_error(a, b, exact, single):
    """|fl(b-a) - (b-a)| in units; `exact` is b-a in units."""
    c = b - a
    if single:
        with np.errstate(over="ignore"):
            c = float(np.float32(c))
    return abs(_units(c) - exact) if math.isfinite(c) else 0


def _decimal(x, single):
    """(j, e) with j*10**e the decimal of at most 15 (single: 6) digits that
    rounds to x, or None.  There is at most one for a normal number: such
    decimals are further apart than the doubles are."""
    if x == 0:
        return 0, 0
    if abs(x) < (2.0 ** -126 if single else 2.0 ** -1022):
        return None
    text = "%.5e" % x if single else "%.14e" % x
    back = float(text)
    if single:
        with np.errstate(over="ignore"):
            back = float(np.float32(back))
    if back != x:
        return None
    digits, e = text.split("e")
    whole, places = digits.split(".")
    places = places.rstrip("0")
    return int(whole + places), int(e) - len(places)


def _as_written(p, q, r, b, n, end_is_b):
    """start, num, den of the range of the decimals a, d, b stand for, or None
    if they don't stand for decimals or these don't fit together.  p, q, r
    are the _decimal() of a, d, b.  A computed b need not be one: it is the
    last element then, and only the one before must not lie past it."""
    if p is None or q is None:
        return None
    e = min(p[1], q[1], 0)
    start, num, den = p[0] * 10 ** (p[1] - e), q[0] * 10 ** (q[1] - e), 10 ** -e
    last = start + (n - 1) * num
    if end_is_b and r:
        f = min(r[1], 0)
        if last * 10 ** -f != r[0] * 10 ** (r[1] - f) * den:
            return None
    else:
        if end_is_b:
            last -= num
        top, bottom = b.as_integer_ratio()
        room = top * den - last * bottom
        if room < 0 if num > 0 else room > 0:
            return None
    return start, num, den


def plan(a, d, b, single=False):
    """Describe a:d:b without making its elements.  `.n` is their number.

    With single=True, a, d and b must be values already rounded to single.
    """
    a, d, b = float(a), float(d), float(b)
    # The page's empty cases, which decide for infinite arguments too.
    if d == 0 or (d > 0 and a > b) or (d < 0 and a < b):
        return Plan(0, a, b, single)
    if math.isnan(a) or math.isnan(d) or math.isnan(b):
        raise ValueError("The start, step and end of a range must not be NaN.")
    if math.isinf(a) or math.isinf(b):
        if a == b or math.isinf(d):
            raise ValueError("The number of elements of this range is "
                             "undefined: its start, step or end is infinite.")
        raise ValueError(TOO_LARGE)
    if math.isinf(d):               # fix((b-a)/d) = 0: a alone
        return Plan(1, a, b, single, _units(a))

    A, D, B = _units(a), _units(d), _units(b)
    span = B - A
    N, rest = divmod(span, D)       # span and D have the same sign
    rest = abs(rest)                # b lies this far past element N
    step = abs(D)
    ha, hd, hb = (_half_ulp(v, single) for v in (a, d, b))
    ends = ha + hb
    if hd:
        ends = max(ends, _difference_error(a, b, span, single))

    p = q = r = None                # the decimals a, d, b stand for
    if ha or hd:
        p, q = _decimal(a, single), _decimal(d, single)

    end_is_b = False
    past = step - rest              # element N+1 lies this far past b
    if rest and 2 * past < step:
        near = past <= ends + (N + 1) * hd
        if hd:
            r = _decimal(b, single)
            if not near and not (p and q and r):
                ea, ed, eb = (_error(a, ha, p, single), _error(d, hd, q, single),
                              _error(b, hb, r, single))
                near = past <= max(ends, ea + eb) + (N + 1) * ed
        if near:
            N += 1
            end_is_b = True
    if not end_is_b and N and 2 * rest < step and rest <= ends + N * hd:
        end_is_b = True

    start, num, den = A, D, _ONE
    # With a and d whole, a + k*d is whole: that is kept.
    if N and (ha or hd):
        if end_is_b and r is None:
            r = _decimal(b, single)
        written = _as_written(p, q, r, b, N + 1, end_is_b)
        if written:
            # Same numbers, as for 0.5: the binary form is quicker.
            if written[0] * _ONE != A * written[2] or \
                    written[1] * _ONE != D * written[2]:
                start, num, den = written
        elif end_is_b and (_error(b, hb, r, single) - _error(a, ha, p, single)
                           <= N * _error(d, hd, q, single)):
            start, num, den = A * N, span, N * _ONE
    return Plan(N + 1, a, b, single, start, num, den, end_is_b)


def element(p, k):
    """Element k = 0, 1, ..., p.n-1: the exact value, rounded once."""
    if not 0 <= k < p.n:
        raise IndexError("range element out of bounds")
    if k == 0:
        return p.a
    if p.end_is_b and k == p.n - 1:
        return p.b + 0.0
    # Python divides whole numbers with one correct rounding, subnormals too.
    return (p.start + k * p.num) / p.den + 0.0


def _two_sum(x, y):
    """x+y rounded, and its error, exact whichever of the two is larger (the
    usual six-operation sum)."""
    s = x + y
    z = s - x
    return s, (x - (s - z)) + (y - z)


def _pair(x):
    """The Fraction x as float hi + float lo, and whether that is exact."""
    hi = float(x)
    left = x - Fraction(hi)
    lo = float(left)
    return hi, lo, left == lo


def _is_exact(p):
    """Can k*d and a + k*d, for all k, be computed without rounding?"""
    if p.den != _ONE:
        return False
    low = p.start | p.num
    grid = low & -low
    reach = max(abs(p.start), abs((p.n - 1) * p.num),
                abs(p.start + (p.n - 1) * p.num))
    return reach <= grid << 53 and reach < _ONE << 1023


def blocks(p, first=_CHUNK):
    """The elements in order, bit for bit those of element(), as float64
    vectors: `first` of them, then twice as many each time, up to _CHUNK."""
    fill = _filler(p)
    lo, size = 0, min(first, _CHUNK)
    while lo < p.n:
        part = np.empty(min(size, p.n - lo))
        _part(p, fill, part, lo)
        yield part
        lo += len(part)
        size = min(2 * size, _CHUNK)


def array(p):
    """All elements, bit for bit those of element(), as a float64 vector.
    Works block by block in the result itself."""
    out = np.empty(p.n)
    if p.n:
        fill = _filler(p)
        for lo in range(0, p.n, _CHUNK):
            _part(p, fill, out[lo:lo + _CHUNK], lo)
    return out


def _part(p, fill, part, lo):
    """Elements lo, lo+1, ... into the vector part."""
    fill(part, lo)
    if lo == 0:
        part[0] = p.a
    if p.end_is_b and lo + len(part) == p.n:
        part[-1] = p.b + 0.0


def _filler(p):
    """fill(part, lo), which writes elements lo, lo+1, ... (at most _CHUNK of
    them) into the vector part, but for the two ends.

    Pairs of doubles: the range is scaled to [1, 2), each block starts at its
    exact first value, and the step is split in pieces of at most 27 bits,
    whose products with j < 2**15 are exact.  What is lost are roundings below
    2**-51, together under 2**-100.  An element is accepted if the sum rounds
    to the same number with 2**-97 more and less; the others (ties, values
    near 0) are taken from element()."""
    if _is_exact(p):
        a, d = p.a, p.num / _ONE

        def fill(part, lo):
            part[:] = np.arange(lo, lo + len(part), dtype=float)
            part *= d
            part += a
            part += 0.0
        return fill
    last = p.start + (p.n - 1) * p.num
    if max(p.den, abs(p.start), abs(last), abs(last - p.start)) <= 1 << 53:
        # Decimals: numerator and denominator are exact in double, so the
        # division is the one rounding.
        start, num, den = float(p.start), float(p.num), float(p.den)

        def fill(part, lo):
            part[:] = np.arange(lo, lo + len(part), dtype=float)
            part *= num
            part += start
            part /= den
            part += 0.0
        return fill
    top = math.frexp(max(abs(p.a), abs(p.b)))[1] - 1
    if top < -900 or p.n < 16:      # near underflow, or not worth the setup
        def fill(part, lo):
            for k in range(len(part)):
                part[k] = element(p, lo + k)
        return fill
    # Scaled so that the larger end is in [1, 2): nothing over- or underflows.
    scale = Fraction(2) ** -top
    start = Fraction(p.start, p.den) * scale
    step = Fraction(p.num, p.den) * scale
    q, q_low, q_exact = _pair(step)
    m, e = math.frexp(q)
    q1 = math.ldexp(round(math.ldexp(m, 26)), e - 26)
    q2 = q - q1                     # q1, q2: at most 27 bits, so j*q1 and
    ramp = np.arange(min(p.n, _CHUNK), dtype=float)     # j*q2 are exact
    back = math.ldexp(1.0, top)
    slack = 2.0 ** -97

    def fill(part, lo):
        j = ramp[:len(part)]
        c, c_low, c_exact = _pair(start + lo * step)
        s, t1 = _two_sum(c, j * q1)
        s, t2 = _two_sum(s, j * q2)
        t, lost = _two_sum(t1, t2)
        if c_low or q_low:
            t += c_low + j * q_low
            sure = False
        elif c_exact and q_exact:
            sure = lost == 0        # s + t is the exact value
        else:
            sure = False
        np.add(s, t, out=part)
        if np.array_equal(s + (t - slack), s + (t + slack)) and np.min(np.abs(part)) >= 2.0 ** -97:
            with np.errstate(over="ignore"):
                part *= back
            part += 0.0
            return
        sure = sure | ((s + (t - slack) == part) & (s + (t + slack) == part))
        sure &= (np.abs(part) >= 2.0 ** -97) | (part == 0)
        with np.errstate(over="ignore"):    # a last element past b, which
            part *= back                    # _part() replaces by b
        part += 0.0
        for i in np.flatnonzero(~sure):
            part[i] = element(p, lo + int(i))
    return fill
