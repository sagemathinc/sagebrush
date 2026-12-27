"""a:d:b whose step or start is not a whole number: how many elements it has, and what they are, in double and
in single.  (Whole numbers need none of this: lib/_matlab.py and src/jit/matlab-ops.ts count them directly.)

Written from public sources, MathWorks' help pages:
https://www.mathworks.com/help/matlab/ref/double.colon.html ("colon")
  * the elements are "roughly equal to" a, a+d, ..., a+m*d, m = fix((b-a)/d);
  * empty when d == 0, when d > 0 and a > b, when d < 0 and a < b;
  * b is the last element only when the step lands on it, and for steps that
    are not whole, floating point decides.
https://www.mathworks.com/help/matlab/ref/find.html ("find")
  * no element of 0:0.1:1 equals 0.3; the fourth is within 0.001 of it.
https://www.mathworks.com/help/matlab/ref/for.html ("for")
  * the last value of 1.0:-0.2:0.0 is shown as 0.
The pages give no tolerance.  It is Sagebrush's own, derived in design/matlab-ranges.md.

The elements.  Element k is a + k*d in double arithmetic, the product rounded
and then the sum, as the page writes it; for whole a and d it is the
exact value rounded once.  Element 0 is a; a last element that
lands on b by the rule below is b; none is past b.

The count.  Let N0 = floor((b-a)/d), exactly.  Element N0+1 lies past b by
x > 0.  It counts as b itself in two cases.
  * Rounding: x <= max(h(a) + h(b), s) + (N0+1)*h(d) and x < |d|/2, where h(v)
    is half a unit in the last place of v, or 0 if v is a whole number or
    a decimal of up to 15 digits (6 in single) stored exactly, and s is the
    rounding error of b-a (for steps computed as (b-a)/n).  If d is stored
    exactly and a or b is no such number, x <= |d|/10**4 is asked as well.
    In a whole range with such a step, whole ends above 2**53 (2**24) that
    are no short decimals are taken as exact: h = 0.
  * Numbers that were computed: if d is not whole and a, d or b is neither
    whole nor such a decimal, the same with 16*u*|v| for h(v) of those
    (u = 2**-53, in single 2**-24), and x <= |d|/10**4.
"""
import math

import numpy as np

TOO_LARGE = "Maximum variable size allowed by the program is exceeded."

# Every double, and half the spacing of any two, is a multiple of 2**-1075, so
# plan() works with whole multiples of it: no rounding at all.
_UNIT = 1075
_ONE = 1 << _UNIT
_CHUNK = 1 << 15
_PLAIN = 10 ** 4    # an end short by more than |d|/_PLAIN is short on purpose


class Plan:
    """A range: n elements a + k*d, the last one b if end_is_b."""
    __slots__ = ("n", "a", "d", "b", "single", "end_is_b", "integers", "short")

    def __init__(self, n, a, d, b, single, end_is_b=False,
                 integers=False):
        self.n = n
        self.a = a
        self.d = d
        self.b = b
        self.single = single
        self.end_is_b = end_is_b
        self.integers = integers    # k*d may need more than 53 bits
        self.short = None           # a caller's list of a short range's elements

    def __len__(self):
        return self.n

    def __repr__(self):
        return "Plan(n=%d, a=%r, d=%r, b=%r, single=%r)" % (
            self.n, self.a, self.d, self.b, self.single)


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


def _error(x, single):
    """(h, e, short): the rounding error to reckon with in x, in units; that
    of a short computation if x is no short number, else h again; and whether
    x is short: whole, or a decimal of up to 15 (single: 6) digits."""
    half = _half_ulp(x, single)
    if half == 0:
        return 0, 0, True
    decimal = _decimal(x, single)
    if decimal is None:
        return half, max(half, (abs(_units(x)) >> (20 if single else 49)) + 1), False
    j, e = decimal
    p, q = x.as_integer_ratio()
    if e >= 0:
        exact = q == 1 and p == j * 10 ** e
    else:                           # q is a power of 2 and must divide 10**-e
        exact = q.bit_length() - 1 <= -e and p * 10 ** -e == j * q
    if exact:
        half = 0
    return half, half, True


def _difference_error(a, b, exact, single):
    """|fl(b-a) - (b-a)| in units; `exact` is b-a in units."""
    c = b - a
    if single:
        with np.errstate(over="ignore"):
            c = float(np.float32(c))
    return abs(_units(c) - exact) if math.isfinite(c) else 0


def _needs_integers(a, d, b, N, single):
    """Whether a + k*d, k <= N, for whole a and d must be computed in whole
    numbers to be the exact value rounded once.  Decided without rounding."""
    A, D = int(a), int(d)
    if N * (abs(D) // (D & -D)) > 1 << 53:
        return True                 # some k*d is no double
    # Else k*d is exact and the sum rounded once.  In single the caller rounds
    # again, so there the sum must be a double as well.
    grid = (A | D) & -(A | D)
    return single and max(abs(A), abs(int(b))) // grid >= 1 << 53


def _round_whole(x, single):
    """The whole number x as a double, or rounded once to single."""
    extra = abs(x).bit_length() - 24
    if single and extra > 0:        # to nearest, ties to even
        m = abs(x)
        m = (m + (1 << extra - 1) - 1 + (m >> extra & 1)) >> extra << extra
        x = m if x > 0 else -m
    return float(x)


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


def plan(a, d, b, single=False):
    """Describe a:d:b without making its elements.  `.n` is their number.

    With single=True, a, d and b must be values already rounded to single.
    """
    a, d, b = float(a), float(d), float(b)
    # The page's empty cases, which decide for infinite arguments too.
    if d == 0 or (d > 0 and a > b) or (d < 0 and a < b):
        return Plan(0, a, d, b, single)
    if math.isnan(a) or math.isnan(d) or math.isnan(b):
        raise ValueError("The start, step and end of a range must not be NaN.")
    if math.isinf(a) or math.isinf(b):
        if a == b or math.isinf(d):
            raise ValueError("The number of elements of this range is "
                             "undefined: its start, step or end is infinite.")
        raise ValueError(TOO_LARGE)
    if math.isinf(d):               # fix((b-a)/d) = 0: a alone
        return Plan(1, a, d, b, single)

    A, D, B = _units(a), _units(d), _units(b)
    span = B - A
    N, rest = divmod(span, D)       # span and D have the same sign
    rest = abs(rest)                # b lies this far past element N
    step = abs(D)
    ha, ea, a_short = _error(a, single)
    hd, ed, d_short = _error(d, single)
    hb, eb, b_short = _error(b, single)
    if hd == 0 and d == math.floor(d) and a == math.floor(a) \
            and b == math.floor(b):
        # A whole range: ends that are no short decimals are what they are.
        if not a_short:
            ha = ea = 0
        if not b_short:
            hb = eb = 0
    ends = ha + hb
    wide = ea + eb
    if hd:
        s = _difference_error(a, b, span, single)
        ends = max(ends, s)
        wide = max(wide, s)
    all_short = a_short and d_short and b_short
    free = hd or all_short          # else the end must also be close

    end_is_b = False
    past = step - rest              # element N+1 lies this far past b
    if rest and 2 * past < step:
        close = _PLAIN * past <= step
        if ((free or close) and past <= ends + (N + 1) * hd or
                close and not all_short and past <= wide + (N + 1) * ed
                and _half_ulp(d, single)):
            N += 1
            end_is_b = True
    if not end_is_b and N and 2 * rest < step and rest <= ends + N * hd \
            and (free or _PLAIN * rest <= step):
        end_is_b = True
    # Below 2**51 every k*d and every sum of whole numbers is exact anyway.
    integers = max(abs(a), abs(d), abs(b)) >= 2.0 ** 51 and \
        a == math.floor(a) and d == math.floor(d) and \
        _needs_integers(a, d, b, N, single)
    return Plan(N + 1, a, d, b, single, end_is_b, integers)


def element(p, k):
    """Element k = 0, 1, ..., p.n-1: a + k*d, the last one b if it lands."""
    if not 0 <= k < p.n:
        raise IndexError("range element out of bounds")
    a, d, b = p.a, p.d, p.b
    if k == 0:
        return a
    if p.end_is_b and k == p.n - 1:
        return b + 0.0
    if p.integers:
        return _round_whole(int(a) + k * int(d), p.single)
    if k <= 1 << 53:
        t = k * d
    else:                           # k*d rounded once, though k isn't a double
        try:
            t = k * _units(d) / _ONE
        except OverflowError:
            t = math.inf
    if math.isinf(t):               # the same in halves
        x = (a / 2 + k * _units(d) / (2 * _ONE)) * 2
    else:
        x = a + t
    return (min(x, b) if d > 0 else max(x, b)) + 0.0


def array(p):
    """All elements, bit for bit those of element(), as a float64 vector.
    Computed block by block in the result itself."""
    n = p.n
    try:
        out = np.empty(n)
    except (MemoryError, ValueError, OverflowError):
        raise ValueError(TOO_LARGE) from None
    if n == 0:
        return out
    for lo in range(0, n, _CHUNK):
        _part(p, out[lo:lo + _CHUNK], lo)
    return out


def blocks(p, first=_CHUNK):
    """The elements in order, those of array(), as float64 vectors: `first` of them, then twice as many each time,
    up to _CHUNK."""
    lo, size = 0, min(first, _CHUNK)
    while lo < p.n:
        part = np.empty(min(size, p.n - lo))
        _part(p, part, lo)
        yield part
        lo += len(part)
        size = min(2 * size, _CHUNK)


def _part(p, part, lo):
    """Elements lo, lo+1, ... (at most _CHUNK of them) into the vector part."""
    a, d, b, n = p.a, p.d, p.b, p.n
    if p.integers:
        _fill_whole(p, part, lo)
    elif n > 1:
        halves = math.isinf((n - 1) * d)
        if halves:
            a, d = a / 2, d / 2
        with np.errstate(over="ignore", under="ignore"):
            part[:] = np.arange(lo, lo + len(part), dtype=float)
            part *= d
            part += a
            if halves:
                part *= 2
            part[:] = np.minimum(part, b) if d > 0 else np.maximum(part, b)
            part += 0.0
    if p.end_is_b and lo + len(part) == n:
        part[-1] = b + 0.0
    if lo == 0:
        part[0] = p.a


def _fill_whole(p, out, lo):
    """Elements lo, lo+1, ... of a whole range, each the exact value rounded once, into the vector out."""
    m = len(out) - 1
    A, D = int(p.a), int(p.d)
    grid = (A | D) & -(A | D)
    A = A // grid + lo * (D // grid)    # element lo
    D //= grid
    if m and m * abs(D) <= 1 << 53 and (max(abs(A), abs(A + m * D)) <= 1 << 53 if p.single else int(float(A)) == A):
        # (in doubles, as Sagebrush's int64 arrays end at 2**53: A and each k*D are exact, so the sum rounds once; in
        # single the sum is exact as well, and the conversion rounds)
        k = np.arange(m + 1, dtype=float)
        k *= float(D)
        k += float(A)
        out[:] = k.astype(np.float32) if p.single else k
        with np.errstate(over="ignore"):    # a last element past b, which
            out *= float(grid)              # _part() replaces by b
        return
    for k in range(m + 1):
        out[k] = _round_whole((A + k * D) * grid, p.single) \
            if lo + k < p.n - 1 or not p.end_is_b else p.b
