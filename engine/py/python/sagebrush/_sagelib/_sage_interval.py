# Rewritten from public sources: Sage's manual, "Arbitrary precision real intervals using MPFI" (prose and examples); the
# manuals of MPFI 1.5.4 and of MPFR; Revol and Rouillier, "Motivations for an arbitrary precision interval arithmetic and the
# MPFI library" (2005); printed answers of Sage 10.10. design/real-complex/intervals.md gives the source and the proof of each step.
"""Real intervals: construction, diameters, membership, `!=`, bool.

A finite end is (m, e), two integers, with the value m*2**e.  Special ends: "+inf", "-inf", "nan" and "-0", a zero with a
minus sign (its value is 0; only the sign of a zero diameter depends on it).  An interval is a pair (lo, hi) of ends.
Other numbers are given as int or Fraction.  A floating-point number is given as its exact (m, e).

p is the precision in bits.  emin and emax, if given, are exponent limits as in MPFR's manual, 4.2 and 4.6: a nonzero
number is f*2**E with 1/2 <= |f| < 1 and emin <= E <= emax.  Without them exponents are unbounded.

Reversed ends (lo > hi) raise ValueError, what is not a number TypeError.
"""
from fractions import Fraction

__all__ = ["interval", "absolute_diameter", "relative_diameter", "diameter", "contains", "differ", "truth"]

_ZERO = (0, 0)
_SPECIAL = ("+inf", "-inf", "nan", "-0")
_NAN = ("nan", "nan")
_NEAR = 4096    # exponents at most this far apart are aligned directly; farther ones go through the lemmas of design/real-complex/intervals.md


# ---- exact comparison (intervals.md 2) ----

def _cmp(a, b):
    """Sign of a - b for two (m, e), exact.  Shifts only when both have the same leading exponent."""
    m, e = a
    n, f = b
    if e == f:
        return (m > n) - (m < n)
    s = (m > 0) - (m < 0)
    t = (n > 0) - (n < 0)
    if s != t:
        return 1 if s > t else -1
    if not s:
        return 0
    d = m.bit_length() + e - n.bit_length() - f
    if d:
        return s if d > 0 else -s
    if e > f:
        m <<= e - f
    else:
        n <<= f - e
    return (m > n) - (m < n)


def _cmp_end(a, b):
    """The same for ends that may be "-0" or infinite, not "nan"."""
    if type(a) is tuple and type(b) is tuple:
        return _cmp(a, b)
    if a == "-0":
        a = _ZERO
    if b == "-0":
        b = _ZERO
    if a == b:
        return 0
    if a == "+inf" or b == "-inf":
        return 1
    if a == "-inf" or b == "+inf":
        return -1
    return _cmp(a, b)


def _is_int(x):
    return isinstance(x, int)


def _is_end(x):
    if type(x) is tuple:
        return len(x) == 2 and _is_int(x[0]) and _is_int(x[1])
    return type(x) is str and x in _SPECIAL


def _reversed():
    return ValueError("the lower end of the interval is greater than its upper end")


def _checked(lo, hi):
    """True for an interval of numbers, False for a NaN interval; errors for anything else."""
    if not (_is_end(lo) and _is_end(hi)):
        raise TypeError("an end of an interval must be (m, e), '+inf', '-inf', '-0' or 'nan'")
    if lo == "nan" or hi == "nan":
        return False
    if _cmp_end(lo, hi) > 0:
        raise _reversed()
    return True


# ---- directed rounding (MPFR's manual, 4.4) ----

def _round(m, e, p, up, emin=None, emax=None):
    """m*2**e rounded once to p bits, up or down; zero keeps the sign of the exact value (MPFR's manual, 4.4)."""
    if not m:
        return _ZERO
    s = m.bit_length() - p
    if s > 0:
        m = -(-m >> s) if up else m >> s
        e += s
    t = (m & -m).bit_length() - 1
    if t:
        m >>= t
        e += t
    if emin is not None or emax is not None:
        return _limit(m, e, p, up, emin, emax)
    return m, e


def _limit(m, e, p, up, emin, emax):
    """Exponent limits, judged after rounding (MPFR's manual, 4.6)."""
    E = m.bit_length() + e
    if emax is not None and E > emax:
        if (m > 0) == up:                               # rounded away from zero: infinite
            return "+inf" if up else "-inf"
        big = (1 << p) - 1                              # towards zero: the largest number
        return (big if m > 0 else -big), emax - p
    if emin is not None and E < emin:
        if (m > 0) == up:                               # away from zero: the smallest number
            return (1 if m > 0 else -1), emin - 1
        return _ZERO if m > 0 else "-0"
    return m, e


def _round_quotient(n, d, e, p, up, emin=None, emax=None):
    """(n/d)*2**e, d > 0, rounded once: floor(floor(x)/2**s) = floor(x/2**s), and the same for ceilings."""
    if not n:
        return _ZERO
    s = p + d.bit_length() - n.bit_length()             # |n/d|*2**s lies between 2**(p-1) and 2**(p+1)
    if s > 0:
        n <<= s
    else:
        d <<= -s
    return _round(-(-n // d) if up else n // d, e - s, p, up, emin, emax)


def _precision(p):
    if not _is_int(p):
        raise TypeError("the precision must be an integer")
    if p < 1:
        raise ValueError("the precision must be at least 1 bit")


# ---- construction (intervals.md 3) ----

def _number(x):
    """A real number as a special end or as (n, d, e) for (n/d)*2**e."""
    if _is_int(x):
        return int(x), 1, 0
    if isinstance(x, Fraction):
        return x.numerator, x.denominator, 0
    if _is_end(x):
        if x == "-0":
            return 0, 1, 0
        return x if type(x) is str else (x[0], 1, x[1])
    raise TypeError("cannot make a real interval from an object of type %s" % type(x).__name__)


def _cmp_number(a, b):
    if type(a) is str or type(b) is str:
        return _cmp_end(a if type(a) is str else _ZERO, b if type(b) is str else _ZERO)
    return _cmp((a[0] * b[1], a[2]), (b[0] * a[1], b[2]))


def _is_interval(x):
    return type(x) is tuple and len(x) == 2 and not _is_int(x[0])


def interval(a, b=None, p=53, *, emin=None, emax=None):
    """The smallest interval with p-bit ends that contains a and b, given in either order; or a alone.

    Either order: MPFI's manual, 5.10 (mpfi_interv_*).  Outward rounding: Revol and Rouillier, section 3.  An argument may
    be an interval: then the convex hull (printed answers).  NaN gives a NaN interval (printed answers).
    An upper end 0 is "-0" (MPFI's manual, 4.1), but (0, 0) when a and b are two int or two Fraction (printed answers).
    """
    _precision(p)
    plain = b is not None and type(a) is type(b) and type(a) in (int, Fraction)
    lo = hi = None
    nan = False
    for x in ((a,) if b is None else (a, b)):
        if _is_interval(x):
            nan |= not _checked(*x)
            u, v = _number(x[0]), _number(x[1])
            zero = "-0" if x[1] == "-0" else _ZERO      # an interval keeps the sign of its own upper zero
        else:
            u = v = _number(x)
            zero = _ZERO if plain else "-0"
        if u == "nan" or v == "nan":
            nan = True
        if nan:
            continue                                    # go on, so that a wrong second argument is still an error
        if lo is None or _cmp_number(u, lo) < 0:
            lo = u
        if hi is None or _cmp_number(v, hi) > 0:
            hi, hi_zero = v, zero
    if nan:
        return _NAN
    if type(lo) is not str:
        lo = _round_quotient(*lo, p, False, emin, emax)
    if type(hi) is not str:
        hi = _round_quotient(*hi, p, True, emin, emax) if hi[0] else hi_zero
    return lo, hi


# ---- diameters (intervals.md 4 to 6) ----

def _zero_diameter(lo, hi):
    """hi - lo for two zeros: -0 for [+0, -0], the limit from below (MPFR's manual, 4.5), otherwise +0."""
    return "-0" if hi == "-0" and lo != "-0" else _ZERO


def _far_sum(a, b, p):
    """(m, e) that rounds up to p bits as the positive a + b does: exact, or by Lemma A when b is far below a."""
    if not b[0]:
        return a
    if not a[0]:
        return b
    if a[0].bit_length() + a[1] < b[0].bit_length() + b[1]:
        a, b = b, a
    m, e = a
    n, f = b
    c = min(e, m.bit_length() - 1 + e - p - 2)
    if n.bit_length() - 1 + f < c:                      # |b| < 2**c: only its sign matters
        return (m << (e - c + 1)) + (1 if n > 0 else -1), c - 1
    k = min(e, f)
    return (m << (e - k)) + (n << (f - k)), k


def absolute_diameter(lo, hi, p, *, emin=None, emax=None):
    """hi - lo, rounded up once to p bits (Sage's manual, absolute_diameter; MPFI's manual, 5.4, mpfi_diam_abs)."""
    if type(lo) is tuple and type(hi) is tuple:
        m, e = lo
        n, f = hi
        d = f - e
        if -_NEAR <= d <= _NEAR:
            if d > 0:
                n <<= d
            elif d:
                m <<= -d
                e = f
            m = n - m
            if m < 0:
                raise _reversed()
            return _round(m, e, p, True, emin, emax)
    if not _checked(lo, hi):
        return "nan"
    if lo == "-inf" or hi == "+inf":
        return "nan" if lo == hi else "+inf"            # Inf - Inf is NaN (MPFR's manual, 4.2)
    x = _ZERO if lo == "-0" else lo
    y = _ZERO if hi == "-0" else hi
    if not _cmp(x, y):
        return _ZERO if x[0] else _zero_diameter(lo, hi)
    m, e = _far_sum(y, (-x[0], x[1]), p)
    return _round(m, e, p, True, emin, emax)


def relative_diameter(lo, hi, p, *, emin=None, emax=None):
    """(hi - lo) / |(lo + hi)/2|, rounded up once to p bits.

    Sage's manual, relative_diameter; the absolute value of the center: MPFI's manual, 5.4 (mpfi_diam_rel), and printed
    answers.  Center 0: "+inf", and "nan" for the point 0 (0/0: MPFR's manual, 4.2).  An infinite end: "nan" (printed).
    """
    if type(lo) is tuple and type(hi) is tuple:
        m, e = lo
        n, f = hi
        d = f - e
        if -_NEAR <= d <= _NEAR:
            if d > 0:
                n <<= d
            elif d:
                m <<= -d
            d = n - m
            if d < 0:
                raise _reversed()
            s = abs(m + n)
            if not s:
                return "+inf" if d else "nan"
            return _round_quotient(d, s, 1, p, True, emin, emax)
    if not _checked(lo, hi) or lo in ("+inf", "-inf") or hi in ("+inf", "-inf"):
        return "nan"
    m, e = x = _ZERO if lo == "-0" else lo
    n, f = y = _ZERO if hi == "-0" else hi
    if not m or not n:
        return _round(2, 0, p, True, emin, emax) if m or n else "nan"
    if abs(m.bit_length() + e - n.bit_length() - f) >= p + 2:   # Lemma R
        if (m > 0) == (n > 0):
            return _round(2, 0, p, True, emin, emax)
        return _round((1 << p) + 2, 1 - p, p, True, emin, emax)     # 2 + 2**(2 - p)
    k = min(e, f)
    m <<= e - k
    n <<= f - k
    if m == -n:
        return "+inf"
    return _round_quotient(n - m, abs(m + n), 1, p, True, emin, emax)


def diameter(lo, hi, p, *, emin=None, emax=None):
    """The absolute diameter if 0 is in the interval, otherwise the relative one (Sage's manual, diameter)."""
    if type(lo) is tuple and type(hi) is tuple:
        zero = lo[0] <= 0 <= hi[0]
    else:
        zero = _checked(lo, hi) and _cmp_end(lo, _ZERO) <= 0 <= _cmp_end(hi, _ZERO)
    return (absolute_diameter if zero else relative_diameter)(lo, hi, p, emin=emin, emax=emax)


# ---- membership, != and bool (intervals.md 7 and 8) ----

def contains(lo, hi, y):
    """Is y, a number or an interval, in [lo, hi]?  Exact, nothing is rounded.

    The set {x : lo <= x <= hi} of Sage's manual, infinite ends included (printed answers).  NaN on either side: False
    (MPFI's manual, 5.11).
    """
    t = type(y)
    if t is int:
        y = (y, 0)
    elif t is Fraction:
        n, d = y.numerator, y.denominator
        if type(lo) is tuple:                           # both sides times d > 0
            lo = (lo[0] * d, lo[1])
        if type(hi) is tuple:
            hi = (hi[0] * d, hi[1])
        y = (n, 0)
    elif _is_interval(y):
        u, v = y
        if type(lo) is type(hi) is type(u) is type(v) is tuple:
            if _cmp(lo, hi) > 0 or _cmp(u, v) > 0:
                raise _reversed()
            return _cmp(lo, u) <= 0 <= _cmp(hi, v)
        ok = _checked(lo, hi)
        return _checked(*y) and ok and _cmp_end(lo, y[0]) <= 0 <= _cmp_end(hi, y[1])
    elif not _is_end(y):
        if not isinstance(y, (int, Fraction)):
            raise TypeError("cannot decide membership of an object of type %s" % t.__name__)
        return contains(lo, hi, int(y) if _is_int(y) else Fraction(y))
    if type(lo) is tuple and type(hi) is tuple and type(y) is tuple:
        if _cmp(lo, y) <= 0 <= _cmp(hi, y):
            return True                                 # so lo <= hi as well
        if _cmp(lo, hi) > 0:
            raise _reversed()
        return False
    return _checked(lo, hi) and y != "nan" and _cmp_end(lo, y) <= 0 <= _cmp_end(hi, y)


def differ(x, y, *, is_float=False):
    """x != y for an interval x: True only if x and y have no common value (Sage's manual, COMPARISONS).

    y is an interval or an exact number; nothing is rounded.  To get Sage's answer for an int or Fraction pass interval(y, p=p);
    for intervals of two precisions pass both rounded outward to the lower one.
    is_float=True says that y is a floating-point number (of any type or precision, infinite and NaN too): always True,
    because intervals and floating-point numbers have no common parent (printed answers).
    y = "+inf" or "-inf" is the element of the infinity ring; x goes to +inf if its upper end is infinite, to -inf if only its
    lower end is (Sage's manual, the same section).  A NaN interval differs from no interval or finite number, but from both
    infinities (printed answers).
    """
    lo, hi = x
    if is_float:
        _checked(lo, hi)
        return True
    if type(y) is tuple and type(y[0]) is not int and len(y) == 2:
        u, v = y
        if type(lo) is type(hi) is type(u) is type(v) is tuple:
            if _cmp(lo, hi) > 0 or _cmp(u, v) > 0:
                raise _reversed()
            return _cmp(hi, u) < 0 or _cmp(v, lo) < 0
        ok = _checked(lo, hi)
        return _checked(u, v) and ok and (_cmp_end(hi, u) < 0 or _cmp_end(v, lo) < 0)
    ok = _checked(lo, hi)
    if y == "nan":
        return True
    if y == "+inf" or y == "-inf":
        if not ok:
            return True
        return y != ("+inf" if hi == "+inf" else "-inf" if lo == "-inf" else None)
    return not contains(lo, hi, y) and ok


def truth(x):
    """bool(x): False only for the point 0 (printed answers); a NaN interval is True."""
    lo, hi = x
    return not (_checked(lo, hi) and (lo == "-0" or lo[0] == 0) and (hi == "-0" or hi[0] == 0))
