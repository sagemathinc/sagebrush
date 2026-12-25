"""The runtime side of Sage's language (src/sagepre.ts rewrites the syntax):

  ellipsis_range, ellipsis_iter   [a..b], [a,b..c], (a..)
  RealNumber                      1.5 -> 1.50000000000000 (Sage's RR printing)
  symbolic_expression(...).function(x)   f(x) = x^2 -> x |--> x^2
  Sage's Integer methods on Python ints: (12).factor(), 13.is_prime(), ...
"""

import math as _m
import sys as _sys
from fractions import Fraction as _Fraction


# ------------------------------------------------------------------ ellipsis

def _zero(v):
    """0 of v's kind (v - v, but of an infinite v too); None for a v that is no number."""
    try:
        z = v - v
        if z == z:
            return z
        P = getattr(v, "parent", None)
        return P()(0) if callable(P) else type(v)(0)
    except (TypeError, ValueError, ArithmeticError):
        return None


def _same(u, v):
    """Whether u and v are elements of one parent (a literal's, 0.3, is RR)."""
    if type(u) is not type(v):
        return isinstance(u, RealNumber) and isinstance(v, RealNumber)
    P = getattr(u, "parent", None)
    return not callable(P) or P() == v.parent()


_INEXACT = ("RealNumberMP", "RealDoubleElement", "ComplexNumberMP", "ComplexDoubleElement")


def _is_inexact(v):
    return isinstance(v, (float, complex)) or type(v).__name__ in _INEXACT


def _common(vals):
    """The conversion into the type Sage's coercion gives vals together: an int beside a Rational is one, beside a
    real number real.  A value that has the type already is kept as it is (-0.0, True among bools)."""
    if all(type(v) is int for v in vals) or all(_same(vals[0], v) for v in vals):
        return lambda v: v
    zeros = [z for z in map(_zero, vals) if z is not None]
    algebraic = [z for z in zeros if type(z).__name__ in ("AlgebraicReal", "AlgebraicNumber")]
    if algebraic and any(_is_inexact(z) for z in zeros):
        # (beside an inexact number an algebraic one goes to its field, the complex one where it isn't in AA)
        zeros = [z for z in zeros if not any(z is a for a in algebraic)]
        if any(type(z).__name__ == "AlgebraicNumber" for z in algebraic):
            import sage_all
            zeros.append(sage_all.CDF(0) if any(type(z).__name__ == "RealDoubleElement" for z in zeros) else sage_all.CC(0))
    zero = 0
    for z in zeros:
        zero = zero + z

    def convert(v):
        if isinstance(v, str) or _same(v, zero):
            return v
        if _is_inexact(zero) and type(v).__name__ in ("AlgebraicReal", "AlgebraicNumber"):
            P = getattr(zero, "parent", None)
            return P()(v) if callable(P) else type(zero)(v)
        return v + zero
    return convert


def _steps(start, end, step, tolerance):
    """(n, hit): how many of start, start + step, ... are before end, and whether step n is end.  Inexact and
    symbolic counts are taken tolerance short of (end - start)/step, as in Sage; exact ones as they are."""
    if type(step) is int and type(start) is type(end) is int:
        q = _Fraction(end - start, step)
    else:
        q = (end - start) / step
    kind = type(q).__name__
    if type(tolerance).__name__ == "Expression":
        tolerance = float(tolerance)
    if isinstance(q, RealNumber) or kind == "RealNumberMP":
        # (at q's own precision: neither 10^-20 nor 10^400 steps are a double's)
        if q - q != 0:
            raise ValueError("Calling ceil() on infinity or NaN")
        r = q - (q.parent()(tolerance) if kind == "RealNumberMP" else tolerance)
        n = int(r.ceil()) if r - r == 0 else _m.ceil(float(r))
        return n, abs(q - n) <= tolerance
    if kind in ("Polynomial", "FractionFieldElement"):
        # (a universe of polynomials: the count is a constant one)
        import sage_all
        q = sage_all.QQ(q.numerator()) / sage_all.QQ(q.denominator())
    elif kind.startswith("IntegerMod"):
        q = int(q)
    elif kind == "Expression":
        import sage_all
        try:
            q = sage_all.QQ(q) - sage_all.QQ(tolerance)
            n = _m.ceil(q)
            return n, abs(q + sage_all.QQ(tolerance) - n) <= tolerance
        except TypeError:
            pass
    if isinstance(q, (int, _Fraction)) and not isinstance(q, bool) or kind == "AlgebraicReal":
        n = int(q.ceil()) if kind == "AlgebraicReal" else _m.ceil(q)
        return n, q == n
    if kind == "AlgebraicNumber" or kind.startswith("NumberField"):
        if kind == "AlgebraicNumber":
            from _sage_qqbar import AA
            q = AA(q)  # (ceil is a method of the real ones only)
        n = int(q.ceil())
        return n, bool(q == n)
    if kind.startswith("RealInterval"):
        raise TypeError("a range of intervals has no number of steps")
    q = float(q)
    n = _m.ceil(q - tolerance)
    return n, abs(q - n) <= tolerance


_COUNTED = frozenset((
    "ComplexNumber", "ComplexNumberMP", "ComplexDoubleElement", "FiniteFieldElement", "Polynomial", "Polynomial_ff",
    "Polynomial_nf", "Polynomial_padic", "PolynomialInexact", "_TowerPolynomial", "MPolynomial"))


def _counted(vals):
    """vals in their common parent if a complex number, an element of a finite field or of a number field without
    a real order, a polynomial or a symbolic expression with a variable is among them, else None.  These have an
    order that isn't the real line's: counting up until an end is passed may never stop, so the number of steps
    is found first, as in Sage."""
    nf = [v for v in vals if _unordered_nf(v)]
    if not nf and not any(type(v).__name__ in _COUNTED or type(v).__name__ == "Expression" and v.variables() for v in vals):
        return None
    fields = [v.parent() for v in vals if type(v).__name__.startswith("Complex")]
    if any(type(v).__name__ == "Expression" for v in vals):
        # (a + b*I with rational a and b is symbolic here, but in Sage a number that a complex field beside it takes;
        # anything else symbolic makes the range symbolic, so that pi stays pi)
        from sage_all import SR
        if not fields or not all(_is_gaussian(v) for v in vals if type(v).__name__ == "Expression"):
            return [SR(v) for v in vals]
        C = min(fields, key=lambda F: F.precision())
        vals = [C(v) if type(v).__name__ == "Expression" else v for v in vals]
    if fields:
        low = min((v.parent() for v in vals if type(v).__name__ in ("RealNumber", "RealNumberMP")),
                  key=lambda F: F.precision(), default=None)
        if low is not None and low.precision() < min(F.precision() for F in fields):
            from sage_all import ComplexField
            C = ComplexField(low.precision())
            vals = [C(v) for v in vals]
    zero = sum((v * 0 for v in vals[1:]), vals[0] * 0)
    if nf and type(zero).__name__ in ("RealNumber", "RealNumberMP", "RealDoubleElement"):
        return None  # (rational elements beside real numbers: a range of real numbers)
    return [v + zero for v in vals]


def _unordered_nf(x):
    """Whether x is an element of a number field without a real order (see _sage_nf._real_order)."""
    nf = _sys.modules.get("_sage_nf")
    return nf is not None and issubclass(type(x), nf.NumberFieldElement) and not nf._real_order(x._K)


def _is_gaussian(x):
    """Whether the symbolic x is a + b*I with rational a and b."""
    from sage_all import QQ
    try:
        QQ(x.real()), QQ(x.imag())
        return True
    except (TypeError, ValueError, ArithmeticError, RuntimeError):
        return False


def _count(start, stop, step, tolerance=1e-5):
    """(n, hit): (stop - start)/step rounded up, for elements of one parent as _counted gives them, and whether
    start + n*step is stop (up to tolerance steps for complex and symbolic numbers, as in Sage)."""
    if not step:
        raise ValueError("step argument must not be zero")
    name = type(start).__name__
    if name == "Expression":
        q = _symbolic_float((stop - start) / step)
        n = _m.ceil(q - float(tolerance))
        return n, abs(q - n) <= tolerance
    if name.startswith("Complex"):
        q = (stop - start) / step
        re, im = q.real(), q.imag()
        if re != re or im != im or abs(re) == _m.inf:
            raise ValueError("cannot convert %r, the length of the range, to an integer" % (q,))
        if im != 0:
            raise TypeError("unable to convert %r to float; use abs() or real_part() as desired" % (q,))
        tolerance = _Fraction(float(tolerance))
        n = -int((tolerance - _exact(re)) // 1)
        return n, abs(_exact(re) - n) <= tolerance
    R = start.parent()
    if _unordered_nf(start):
        from sage_all import QQ
        q = (stop - start) / step
        if q not in QQ:
            raise (ValueError if start._K.degree() == 2 else TypeError)("cannot convert %r, the length of the range, to an integer" % (q,))
        q = QQ(q)
        n = _m.ceil(q)
        return n, q == n
    if name not in _COUNTED or name in ("FiniteFieldElement", "PolynomialInexact", "Polynomial_padic") or (
            name == "Polynomial_ff" and not R.base_ring().is_field()):
        raise TypeError("a range over %r has no length" % (R,))
    n = -((start - stop) // step)
    if n.degree() > 0:
        raise TypeError("cannot convert nonconstant polynomial")
    from sage_all import ZZ
    n = n.constant_coefficient()
    if type(n).__name__ == "FiniteFieldElement":
        n = _prime_int(n)
    n = int(ZZ(n))
    return n, start + n * step == stop


def _symbolic_float(q):
    """The float of a symbolic number of steps: a TypeError if it isn't a real number, as for t in srange(0, t, pi)."""
    try:
        q = float(q)
    except TypeError:
        q = float(q.simplify_rational())
    if abs(q) == _m.inf:
        raise OverflowError("cannot convert float infinity to integer")
    return q


def _prime_int(x):
    """The least integer n >= 0 that x is in its finite field."""
    c = x.polynomial().list() if x.parent().degree() > 1 else [x]
    if len(c) > 1:
        raise TypeError("not in prime subfield")
    return int(c[0]) if c else 0


def _exact(x):
    """The rational number that a real number is."""
    return _Fraction(x.exact_rational()) if hasattr(x, "exact_rational") else _Fraction(float(x))


class _Room:
    """What a list being made may still take: refused before its elements are made, each about 40 bytes (8 for a small
    int), by a quarter of the heap; 2^27 elements at most."""

    def __init__(self):
        self.count = self.need = 0

    def take(self, n, x):
        import _capacity
        import _memguard
        self.count += n
        self.need += n * (8 if type(x) is int else 40)
        quarter = _capacity.heap_figure() // 4
        what = "A list of %d numbers" % self.count
        if self.need > quarter:
            raise _memguard.memory_guard(what, self.need, quarter, "one list")
        if self.count > 2**27:
            raise _memguard.memory_guard(what, self.need, self.need * 2**27 // self.count, "one list", fixed=True)


def progression(start, end, step, endpoint, room, tolerance=1e-5):
    """start, start + step, ... before end, to iterate over; with endpoint, end too if it is hit.  room: that of the
    list the caller makes of it, or None.  The steps are counted first (_steps), so the sum always ends: a sum of real
    numbers may pass or never reach end.  Values without a real order meet in one parent (_counted).

    EXAMPLES::

        sage: t = ZZ['t'].gen(); srange(0, 3*t, t), srange(CC(0), CC(0, 2), I)
        ([0, t, 2*t], [0.000000000000000, 1.00000000000000*I])
        sage: srange(0, pi*t, t), srange(CC(0), pi, pi/2), [x, 2*x..4*x]
        ([0, t, 2*t, 3*t], [0.000000000000000, 1/2*pi], [x, 2*x, 3*x, 4*x])
        sage: srange(t)
        Traceback (most recent call last):
        ...
        TypeError: cannot convert nonconstant polynomial
    """
    if not step:
        raise ValueError("step argument must not be zero")
    if isinstance(start, int) and isinstance(end, int) and isinstance(step, int):
        r = range(start, end + (1 if step > 0 else -1) if endpoint else end, step)
        # (counted here: len() refuses a range of 2^63)
        n, last = max(0, (r.stop - r.start + step + (-1 if step > 0 else 1)) // step), []
        if type(start) is int:
            if room is not None:
                room.take(n, start)
            return r
        # (srange(False, True, True) is [False])
    else:
        counted = _counted((start, end, step))
        if counted is not None:
            start, end, step = counted
        n, hit = _steps(start, end, step, tolerance) if counted is None else _count(start, end, step, tolerance)
        last = [end] if endpoint and hit and n >= 0 else []
    if room is not None and n > 0:
        room.take(n + len(last), start)
    return _sums(start, step, n, last)


def _sums(x, step, n, last):
    for _ in range(n):
        yield x
        x = x + step
    yield from last


def _ellipsis(args, step, infinite):
    """Sage's semantics (its doctests are in sage-tests/test_language.sage):
    plain values are kept; at each Ellipsis the segment starts at the value
    before it, which is (1) the previous segment's endpoint, then shared and
    not repeated if it was hit, or (2) at the first Ellipsis only, without
    an explicit step, b in `a, b, ..`, which sets the step to b - a, or (3)
    a lone start; later segments inherit the step (so [1..3, 7, 10..13]
    continues by 1 after 10, not by 10 - 7); an empty segment contributes
    nothing.  The values, one at a time."""
    cur = 1 if step is None else step
    typed = args  # (as written: b - a is taken before the numbers get one type, 10^16 + 1 - 10^16 with a real end)
    vals = [a for a in args if a is not Ellipsis] + [cur]
    counted = _counted(vals)
    if counted is None:
        convert = _common(vals)
        args = [a if a is Ellipsis else convert(a) for a in args]
        cur = convert(cur)
    else:
        cur = counted.pop()
        vals = iter(counted)
        typed = args = [a if a is Ellipsis else next(vals) for a in args]

        def convert(v):
            return v
    room = None if infinite else _Room()
    n = len(args)
    hit = False
    first = True  # no Ellipsis processed yet
    i = 0
    while i < n:
        if args[i] is not Ellipsis:
            # (a value before an Ellipsis starts its segment; the one before that may set the step)
            if i + 1 >= n or args[i + 1] is not Ellipsis:
                if not (first and step is None and i + 2 < n and args[i + 2] is Ellipsis):
                    yield args[i]
            i += 1
            continue
        if i == 0:
            raise SyntaxError("an ellipsis range needs a start")
        start = args[i - 1]
        shared = i >= 2 and args[i - 2] is Ellipsis
        if first and step is None and i >= 2:
            cur = typed[i - 1] - typed[i - 2]
            cur = convert(cur) if cur else cur
            start = args[i - 2]
        first = False
        if i + 1 >= n:
            if not infinite:
                raise IndexError("Ellipsis range must have an endpoint, use (n..) for infinite sequence.")
            if shared and hit:
                start = start + cur
            while True:
                yield start
                start = start + cur
        end = args[i + 1]
        last = start if shared and hit else None
        skip = last is not None
        for last in progression(start, end, cur, True, room):
            if not skip:
                yield last
            skip = False
        hit = last is not None and last == end
        i += 2


def ellipsis_range(*args, step=None):
    """[a..b], [a,b..c], [a..b, step=s] as Sage computes them.  All the
    values have one type, as in Sage: a Rational among them makes them all
    Rationals, a real number real.

    EXAMPLES::

        sage: [1..5], [1, 3..11], [10, 8..0]
        ([1, 2, 3, 4, 5], [1, 3, 5, 7, 9, 11], [10, 8, 6, 4, 2, 0])
        sage: [k/2 for k in [1..6/2]], [0, 0.3..0.9]
        ([1/2, 1, 3/2], [0.000000000000000, 0.300000000000000, 0.600000000000000, 0.900000000000000])
        sage: [1, 1..3]
        Traceback (most recent call last):
        ...
        ValueError: step argument must not be zero
    """
    return list(_ellipsis(args, step, False))


def ellipsis_iter(*args, step=None):
    """(a..b), (a,b..), (a..): an iterator, possibly infinite.

    EXAMPLES::

        sage: list((1..4))
        [1, 2, 3, 4]
        sage: next(k for k in (1..10^12) if k^2 > 50)
        8
    """
    return _ellipsis(args, step, True)


# ------------------------------------------------------------------ RealNumber

def _sage_float_layout(sign, digits, e):
    """Sage's layout of the significant digits d1 d2 ... with exponent e."""
    if -5 <= e <= 5:
        if e >= 0:
            if len(digits) <= e + 1:
                digits = digits + "0" * (e + 2 - len(digits))
            return sign + digits[: e + 1] + "." + digits[e + 1:]
        return sign + "0." + "0" * (-e - 1) + digits
    return sign + digits[0] + "." + digits[1:] + "e" + str(e)


def _digits_real(q, digits):
    """The rational q rounded to `digits` significant decimal digits (exact
    arithmetic), as an element of RR printed with those digits: what
    n(q, digits=...) gives in Sage."""
    from fractions import Fraction
    q = Fraction(q)
    if q == 0:
        return RealNumber(0.0)
    sign = "-" if q < 0 else ""
    a = abs(q)
    e = len(str(a.numerator)) - len(str(a.denominator))
    while Fraction(10) ** e > a:
        e -= 1
    while Fraction(10) ** (e + 1) <= a:
        e += 1
    scaled = a * Fraction(10) ** (digits - 1 - e)
    m = scaled.numerator // scaled.denominator
    if 2 * (scaled - m) >= 1:
        m += 1
    if m == 10 ** digits:
        m //= 10
        e += 1
    x = _RealDigits(float(q))
    x._repr = _sage_float_layout(sign, str(m), e)
    return x

# RR past the doubles.  Sage's RR is MPFR at 53 bits with exponents up to
# 2^62; a double holds the same numbers only from 2^-1022 to 2^1024 (and
# below 2^-1022 only those with no bits under 2^-1074).  A RealNumber is a
# double while its value is one; a result past that is an _RealBig, held at
# 53 bits in the MP real field (lib/_sage_real.py), rounded once from the
# exact operands, and turned back into a double when a later result is one.
_NORMAL_MIN = 2.2250738585072014e-308     # 2^-1022, the least normal double
_INF = float("inf")
# math's names for the functions of RR, as RealNumberMP names them
_MP_NAMES = {"atan": "arctan", "asin": "arcsin", "acos": "arccos", "asinh": "arcsinh",
             "acosh": "arccosh", "atanh": "arctanh"}


class RealNumber(float):
    """A 53-bit real, printed as Sage prints elements of RR.

    EXAMPLES::

        sage: x = RR(2); x
        2.00000000000000
        sage: x.sqrt(), x.exp(), x / 3
        (1.41421356237310, 7.38905609893065, 0.666666666666667)

    Past the double range, RR is still Sage's RR (an _RealBig holds the
    value at 53 bits)::

        sage: x = RR(1e308) * 10; x, x.parent(), x > 1e308
        (1.00000000000000e309, Real Field with 53 bits of precision, True)
        sage: x / 10, float(x), RR(2)^-1074 / 3
        (1.00000000000000e308, inf, 1.64688548613749e-324)

    % is the remainder to the nearest quotient (ties to an even one), // is
    refused, divmod is (x / y, 0) and x / 0 is IEEE's, as Sage::

        sage: RR(7) % 2, RR(10)^400 % 3, RR(1) / 0, divmod(RR(7), 2)
        (-1.00000000000000, 0.000000000000000, +infinity, (3.50000000000000, 0.000000000000000))
        sage: RR(2)^1100 // 3
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for //: 'Real Field with 53 bits of precision' and 'Real Field with 53 bits of precision'

    format(x, spec) formats the printed digits as a Decimal (the decimal
    module's rules and current context), not the double's digits::

        sage: x = RR('2.5')
        sage: format(x, '>20'), format(x, 'e'), format(x, '.3f'), f"{RR(0.1):g}"
        ('    2.50000000000000', '2.50000000000000e+0', '2.500', '0.100000000000000')
        sage: format(RR(2.675), '.2f'), format(-RR(oo), '+'), format(RR('NaN'), '08')
        ('2.68', '-Infinity', '     NaN')
        sage: format(RR('99.9995'), '.3n'), format(RR(-0.0), 'z.2f'), len(format(RR('12.5'), '08192,.2f'))
        ('100', '0.00', 8192)
        sage: from decimal import localcontext, ROUND_DOWN
        sage: with localcontext(rounding=ROUND_DOWN, capitals=0): print(format(RR(2.675), '.2f'), format(RR('1e-25'), '.1'))
        2.67 1e-25

    Zeta can return a finite result beyond the double range::

        sage: zeta(RR(-261.5))
        -6.87233763418254e310

    Where sagebrush has no MP value, an error, never a double's infinity or
    zero (Sage has values for these)::

        sage: B = RR(10)^400; SR(B)  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: 1.00000000000000e400, an element of RR past the double range, has no symbolic form in sagebrush yet
        sage: erfc(RR(30))  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: erfc(30.0000000000000): the value in RR, past the double range, is not available in sagebrush yet
        sage: n(erfc(30))  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: the value of erfc(30) in RR (the doubles give 0.0): erfc at more than 53 bits is not available in sagebrush yet
        sage: sin(RR(10)^(10^6))  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: the sine and cosine of a number of magnitude 2^3321929 (above 2^65536) are not available in sagebrush yet
        sage: (-RR(2)^2200)^RR(0.5)  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: -1.84497489401773e662^0.500000000000000: a negative real to a non-integer power is complex, and CC holds doubles; this one, past the double range, is not available in sagebrush yet
        sage: CC(1, 1) * RR(2)^1100  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: CC arithmetic with 1.35829852904939e331, an element of RR past the double range, is not available in sagebrush yet (CC holds doubles)

    In a symbolic expression an element of RR or CC is a double too: where
    the doubles' steps leave them, the value is Sage's (done again in the
    53-bit MP field, Sage's steps) or an error, never an infinity or a lost
    part::

        sage: SR(RR(2^600)) * SR(RR(2^-600)), SR(RR(1.5)) / SR(CC(1e300, 1e300))
        (1.00000000000000, 7.50000000000000e-301 - 7.50000000000000e-301*I)
        sage: SR(RR(2^1000)) * 2^30  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: 1.15052360631188e310, an element of RR past the double range, has no symbolic form in sagebrush yet
        sage: (SR(CC(2^1000, 1)) * 2^30).n()  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: 1.15052360631188e310 + 1.07374182400000e9*I, an element of CC past the double range, has no symbolic form in sagebrush yet
        sage: SR(RR(1000)).exp()  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: exp(1000.00000000000): the value in RR, past the double range, is not available in sagebrush yet
        sage: SR(CC(1000, 1)).exp()  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: exp(1000.00000000000 + 1.00000000000000*I): the value in CC, past the double range, is not available in sagebrush yet
    """

    __slots__ = ()

    def __new__(cls, x=0.0):
        if type(x) is float:
            # (the common case first: arithmetic and functions make these)
            return float.__new__(cls, x)
        if isinstance(x, float):
            # an element of RR: itself when past the doubles (its float
            # would lose its value), or when a literal (it stays one, as in
            # Sage; an ambiguous x + 0 keeps its mark)
            if (isinstance(x, _RealBig) or type(x) is _RealLiteral) and cls is RealNumber:
                return x
            return float.__new__(cls, x)
        if isinstance(x, str) and cls is RealNumber:
            # a literal keeps its decimal digits, for exact conversion into
            # higher precision: RealField(100)(0.1) = 0.1000...0.  One of
            # more than 15 significant digits has more than 53 bits, as in
            # Sage: the bits of 10^digits (1.2345678901234567: 57)
            # (an underscore, the preparser's RealNumber('1_000.5'), counts
            # as a digit there, and is then dropped wherever it is, as in
            # Sage 10.10: 1.234_56789012345 has 54 bits, RealNumber('1__0.5')
            # is 10.5)
            d = _literal_digit_count(x)
            x = x.replace("_", "")
            if d > 15:
                import _sage_real
                return _sage_real._literal_mp(x, (10 ** d).bit_length())
            f = float(x)
            if not _NORMAL_MIN < abs(f) < _INF:
                b = _rr_literal_edge(x, f)
                if b is not None:
                    return b
            r = _RealLiteral(f)
            r._lit = x
            return r
        if isinstance(x, str):
            x = float(x)
        if cls is RealNumber and not isinstance(x, float):
            # an exact number past the doubles (10^400, 1/10^400): rounded
            # once, at 53 bits
            try:
                f = float(x)
            except OverflowError:
                f = None
            if f is None or (not _NORMAL_MIN < abs(f) < _INF and x != 0):
                return _RealField()(x)
            x = f
        return float.__new__(cls, x)

    def __repr__(self):
        x = float(self)
        if x != x:
            return "NaN"
        if x in (float("inf"), float("-inf")):
            return "+infinity" if x > 0 else "-infinity"
        if x == 0:
            return ("-" if _m.copysign(1.0, x) < 0 else "") + "0.000000000000000"
        sign = "-" if x < 0 else ""
        mant, e = ("%.14e" % abs(x)).split("e")
        digits = mant.replace(".", "")  # 15 significant digits, rounded
        e = int(e)
        if -5 <= e <= 5:
            if e >= 0:
                return sign + digits[: e + 1] + "." + digits[e + 1:]
            return sign + "0." + "0" * (-e - 1) + digits
        return sign + digits[0] + "." + digits[1:] + "e" + str(e)

    __str__ = __repr__

    def __format__(self, spec):
        """format(x, spec): Sage's printed digits formatted as a Decimal
        (Python's decimal module, with its current context), not the
        double's; the examples are in the class's docstring."""
        if spec == "":
            return repr(self)
        # (as Sage: Decimal(repr(x)), so a repr that is not a number raises
        # and a subclass's repr gives the digits)
        from decimal import Decimal
        return format(Decimal(repr(self)), spec)

    def _repr_latex_(self):
        return "$" + repr(self) + "$"

    # arithmetic stays in RR: the double result where it is a normal double
    # (IEEE arithmetic rounds it exactly as RR does), else _rr_edge
    def _r(f):
        name = f.__name__
        # (closure constants and float.__new__: this is every operation)
        lo, inf, new = _NORMAL_MIN, _INF, float.__new__
        def g(self, *a):
            if name in ("__pow__", "__rpow__") and len(a) == 2:
                # (pow(x, y, m): Sage's RR ignores the modulus)
                a = a[:1]
            if a and name in ("__pow__", "__rpow__"):
                o = a[0]
                if isinstance(o, float) and type(o) is not float and not isinstance(o, RealNumber) and type(o).__name__ != "RealDoubleElement":
                    # (a user's float subclass: Python float's power, as
                    # Sage, its own value, no __float__ call, CORR-726-1)
                    if name == "__pow__":
                        # (computed here, not NotImplemented: a direct
                        # RR(2).__pow__(F(3)) is 8.0 too, CORR-3FE-2)
                        import _sage_real
                        return _sage_real._cpow(float.__float__(self), float.__float__(o))
                    return float.__float__(o) ** float.__float__(self)
                if isinstance(o, complex) or type(o).__name__ == "ComplexNumberMP":
                    # (a complex operand: the coarser complex field's power)
                    import _sage_real
                    return _sage_real._real_complex_pow(self, 53, o, name == "__rpow__")
            if a and name in ("__pow__", "__rpow__") and not isinstance(a[0], _RealBig) and not isinstance(self, _RealBig):
                s = _rr_pow_special(self, a[0], name == "__rpow__")
                if s is not None:
                    return s
            # (an operand held in the MP field has a lossy backing double:
            # 1e308 * RR('1e-320'), a literal on the left, reaches here)
            if a and isinstance(a[0], _RealBig):
                return _rr_slow(name, self, a)
            if a and name == "__pow__" and type(a[0]).__name__ in ("RealNumberMP", "_RealLiteralMP"):
                p = a[0].parent().precision()
                b, e = float.__float__(self), float(a[0])
                if p < 53 and ((b != b and e != 0) or (e != e and b != 1)):
                    # (no real power: a complex NaN in the coarser field's
                    # complex field, CORR-726-3)
                    import _sage_real
                    return _sage_real.ComplexField(p)(_m.nan, _m.nan)
                # (a power is in the base's field, as Sage: RR(2)^RealField(100)(2))
                return g(self, _RealField()(a[0]))
            if a and isinstance(a[0], _Fraction) and name in _RR_Q_OPS:
                # a rational is converted to RR, as Sage: (float() would
                # lose one past the doubles, and float + Fraction is a float;
                # % and // stay Rational's, Sage's remainder)
                return g(self, _RealField()(a[0]), *a[1:])
            try:
                r = f(float(self), *a)
            except OverflowError:
                return _rr_edge(name, self, a, None)
            except ZeroDivisionError:
                if name not in ("__truediv__", "__rtruediv__"):
                    raise
                # (division by zero: IEEE's, as Sage: +-infinity, NaN for
                # 0/0 or NaN; the zero's sign counts)
                n, d = (float(self), float(a[0])) if name == "__truediv__" else (float(a[0]), float(self))
                return new(RealNumber, n / d if d else (_m.nan if n != n or n == 0 else _m.copysign(inf, n) * _m.copysign(1.0, d)))
            if r != r and name == "__pow__" and float(self) < 0:
                # (a negative base to a NaN power: a complex NaN, as Sage)
                import _sage_matrix
                return _sage_matrix.ComplexNumber(complex(r, r))
            if type(r) is float or isinstance(r, float):
                # (strictly above 2^-1022: a result rounded up to it from
                # below may be a 53-bit RR number that the double lost)
                if lo < r < inf or -inf < r < -lo:
                    return new(RealNumber, r)
                return _rr_edge(name, self, a, r)
            if type(r) is complex and r == r and not (-inf < r.real < inf and -inf < r.imag < inf) \
                    and -inf < float(self) < inf and -inf < float(a[0]) < inf:
                # (a negative base to a real power: CC holds doubles, so a
                # complex value past them is refused, not an infinity)
                raise NotImplementedError("%s ** %s: a complex number past the double range is not available in sagebrush yet" % (self, a[0]))
            if type(r) is complex:
                # (a negative base to a real power: an element of CC)
                import _sage_matrix
                return _sage_matrix.ComplexNumber(r)
            return r
        g.__name__ = name
        return g

    __add__ = _r(float.__add__)
    __radd__ = _r(float.__radd__)
    __sub__ = _r(float.__sub__)
    __rsub__ = _r(float.__rsub__)
    __mul__ = _r(float.__mul__)
    __rmul__ = _r(float.__rmul__)
    __truediv__ = _r(float.__truediv__)
    __rtruediv__ = _r(float.__rtruediv__)
    __pow__ = _r(float.__pow__)
    __rpow__ = _r(float.__rpow__)
    __neg__ = _r(float.__neg__)
    __pos__ = _r(float.__pos__)
    __abs__ = _r(float.__abs__)
    del _r

    # %, // and divmod, as Sage's: % is the remainder to the nearest
    # quotient (ties to an even one), exact; // is refused; divmod is
    # (x / y, 0).  A RealField(p) number or a rational has its own rules.
    def __mod__(self, o): return _rr_divlike(self, o, "%", False)
    def __rmod__(self, o): return _rr_divlike(self, o, "%", True)
    def __floordiv__(self, o): return _rr_divlike(self, o, "//", False)
    def __rfloordiv__(self, o): return _rr_divlike(self, o, "//", True)
    def __divmod__(self, o): return _rr_divlike(self, o, "divmod", False)
    def __rdivmod__(self, o): return _rr_divlike(self, o, "divmod", True)

    def __hash__(self):
        return float.__hash__(self)

    def n(self, prec=None, digits=None):
        """The number itself, or in another precision.

        EXAMPLES::

            sage: RR(2/3).n(), RR(2/3).numerical_approx(), RR(2/3).n(20)
            (0.666666666666667, 0.666666666666667, 0.66667)
            sage: RR(2/3).N()  # sagebrush only
            0.666666666666667
        """
        if prec is None and digits is None:
            # (a decimal literal's n() is a plain number, as in Sage)
            plain = getattr(self, "_lit", None) is None and getattr(self, "_lit_ambiguous", None) is None
            return self if plain else float.__new__(RealNumber, float(self))
        import _sage_real
        p = _sage_real._approx_prec(_sage_real.digits_to_prec(digits) if digits is not None else prec, 53)
        mp = getattr(self, "_mp", None)
        return _sage_real.RealField(p)(mp if mp is not None else float(self))

    numerical_approx = N = n

    # (methods, as Sage's: float's real and imag attributes are not)
    def real(self):
        """The number itself.

        EXAMPLES::

            sage: RR(2).real(), (RR(2)^2000).real()
            (2.00000000000000, 1.14813069527425e602)
        """
        return self

    def imag(self):
        """0, an Integer.

        EXAMPLES::

            sage: RR(2).imag(), (RR(2)^2000).imag()
            (0, 0)
        """
        return 0

    def sqrt(self):
        """The square root.

        EXAMPLES::

            sage: RR(2).sqrt()
            1.41421356237310
        """
        if self >= 0:
            return RealNumber(_m.sqrt(self))
        # (a number of CC, as Sage's, not a Python complex; sqrt(-infinity) is +infinity*I)
        import _sage_real
        return _sage_real.RealField_(53)(self).sqrt()

    def _as_mp(self):
        # (a number past the doubles is its MP value, not the float's infinity or zero)
        mp = getattr(self, "_mp", None)
        if mp is not None:
            return mp
        import _sage_real
        return _sage_real.RealField_(53)(self)

    def sign_mantissa_exponent(self):
        """(sign, mantissa, exponent) with self = sign * mantissa * 2^exponent, the mantissa of 53 bits.

        EXAMPLES::

            sage: RR(3).sign_mantissa_exponent(), RR(0).nextabove().sign_mantissa_exponent()
            ((1, 6755399441055744, -51), (1, 4503599627370496, -4611686018427387956))
        """
        return self._as_mp().sign_mantissa_exponent()

    def nextabove(self):
        """The next number of RR above, as MPFR's (above 0 the smallest positive number, past the doubles).

        EXAMPLES::

            sage: RR(1).nextabove(), RR(-1).nextabove() == -(1 - 2^-53)
            (1.00000000000000, True)
        """
        import sage_all
        return sage_all.RR(self._as_mp().nextabove())

    def nextbelow(self):
        """The next number of RR below, as MPFR's.

        EXAMPLES::

            sage: RR(1).nextbelow() == 1 - 2^-53
            True
        """
        import sage_all
        return sage_all.RR(self._as_mp().nextbelow())

    def ulp(self):
        """The unit in the last place, as MPFR's (for 0 the smallest positive number, +infinity for an infinity).

        EXAMPLES::

            sage: RR(1).ulp() == 2^-52, RR('-infinity').ulp()
            (True, +infinity)
        """
        import sage_all
        return sage_all.RR(self._as_mp().ulp())

    def exp(self):
        """The exponential.

        EXAMPLES::

            sage: RR(1).exp()
            2.71828182845905
        """
        return _rr_fn(self, _m.exp, "exp")

    def log(self, base=None):
        """The natural logarithm (or to a base).

        EXAMPLES::

            sage: RR(10).log(), RR(8).log(2)
            (2.30258509299405, 3.00000000000000)

        Of a negative number, CC's logarithm, as Sage's::

            sage: RR(-2).log(), RR(-8).log(2)
            (0.693147180559945 + 3.14159265358979*I, 3.00000000000000 + 4.53236014182719*I)
        """
        if float.__float__(self) < 0:
            if isinstance(base, _RealBig) or type(base).__name__ == "RealNumberMP":
                # (a base past the doubles or of RealField(p): in the 53-bit
                # field, never its float's infinity or 0)
                from _sage_real import _negative_real_log
                return _negative_real_log(_rr_mp()(self), base)
            import _sage_matrix
            return _sage_matrix.ComplexNumber(float.__float__(self), 0.0).log(base)
        if base is None and float.__float__(self) == 0:
            # (log(+-0) is -infinity, as MPFR's)
            return RealNumber(-_INF)
        if float.__float__(self) < 0:
            # (a negative number's is complex, as Sage's: RR(-1).log() is 3.14159265358979*I, log(-infinity)
            # +infinity + 3.14159265358979*I; to a base, CC's: RR(-1).log(SR(2)) is 4.53236014182719*I, while
            # RR(-1).log(e) is refused, as in Sage)
            if base is not None:
                from _sage_matrix import ComplexNumber
                return ComplexNumber(complex(float.__float__(self))).log(base)
            return self._as_mp().log(base)
        if base is None:
            return RealNumber(_m.log(self))
        x, number = float.__float__(self), isinstance(base, (int, float, _Fraction))
        try:
            b = float(base) if number else 0.0
        except OverflowError:
            b = 0.0
        if not (0 < x < _INF and x != 1 and 0 < b < _INF and b != 1):
            # (0, 1, infinities, NaN, negative bases and bases past the doubles: as MPFR's log(x)/log(base))
            from _sage_nt_more import _edge_log
            y, c = self._as_mp(), _rr_operand(base)
            c = base if c is None else c
            r = _edge_log(y, c)
            if r is not None or number:
                return _rr_from_mp(y.log(c) if r is None else r)
        return RealNumber(_m.log(self, base))

    def floor(self):
        """The floor, an integer.

        EXAMPLES::

            sage: RR(2.7).floor(), RR(-2.7).floor()
            (2, -3)
        """
        return _m.floor(self)

    def ceil(self):
        """The ceiling, an integer.

        EXAMPLES::

            sage: RR(2.2).ceil(), RR(-2.2).ceil()
            (3, -2)
        """
        return _m.ceil(self)

    def __round__(self, ndigits=None):
        # Python's rounding (half to even), as Sage's round(x)
        if ndigits is not None:
            return RealNumber(round(float(self), ndigits))
        return round(float(self))

    def round(self):
        """The nearest integer (halves to even, as Sage's RR).

        EXAMPLES::

            sage: RR(2.5).round(), RR(-2.5).round(), RR(2.4).round()
            (2, -2, 2)
        """
        return round(float(self))

    def parent(self):
        """The real field RR.

        EXAMPLES::

            sage: RR(2).parent()
            Real Field with 53 bits of precision
        """
        return _RealField()

    def factor(self):
        """The factorization: a nonzero element of a field is a unit, so it has
        no prime factors and is its own unit, however integral its value.

        EXAMPLES::

            sage: RR(12).factor(), list(RR(12).factor()), RR(-6).factor().unit()
            (12.0000000000000, [], -6.00000000000000)
        """
        import sage_all
        return sage_all._unit_factorization(self)

    def is_integer(self):
        """Whether the number is an integer.

        EXAMPLES::

            sage: RR(2).is_integer(), RR(2.5).is_integer()
            (True, False)
        """
        return float(self).is_integer()

    def abs(self):
        """The absolute value.

        EXAMPLES::

            sage: RR(-2.5).abs()
            2.50000000000000
        """
        return abs(self)

    def _f(name, doc):
        f = getattr(_m, name)
        mpname = _MP_NAMES.get(name, name)
        def g(self):
            return _rr_fn(self, f, mpname)
        g.__name__ = name
        g.__doc__ = doc
        return g

    sin = _f("sin", """The sine.

        EXAMPLES::

            sage: RR(1).sin(), RR(1).cos(), RR(1).tan()
            (0.841470984807897, 0.540302305868140, 1.55740772465490)
        """)
    cos = _f("cos", """The cosine.

        EXAMPLES::

            sage: RR(pi).cos()
            -1.00000000000000
        """)
    tan = _f("tan", """The tangent.

        EXAMPLES::

            sage: RR(1).tan()
            1.55740772465490
        """)
    arctan = atan = _f("atan", """The arctangent.

        EXAMPLES::

            sage: RR(1).arctan()
            0.785398163397448
        """)
    arcsin = asin = _f("asin", """The arcsine.

        EXAMPLES::

            sage: RR(1/2).arcsin()
            0.523598775598299
        """)
    arccos = acos = _f("acos", """The arccosine.

        EXAMPLES::

            sage: RR(1/2).arccos()
            1.04719755119660
        """)
    sinh = _f("sinh", """The hyperbolic sine.

        EXAMPLES::

            sage: RR(1).sinh(), RR(1).cosh(), RR(1).tanh()
            (1.17520119364380, 1.54308063481524, 0.761594155955765)
        """)
    cosh = _f("cosh", """The hyperbolic cosine.

        EXAMPLES::

            sage: RR(0).cosh()
            1.00000000000000
        """)
    tanh = _f("tanh", """The hyperbolic tangent.

        EXAMPLES::

            sage: RR(0).tanh()
            0.000000000000000
        """)
    arcsinh = _f("asinh", """The inverse hyperbolic sine.

        EXAMPLES::

            sage: RR(1).arcsinh()
            0.881373587019543
        """)
    arccosh = _f("acosh", """The inverse hyperbolic cosine.

        EXAMPLES::

            sage: RR(2).arccosh()
            1.31695789692482
        """)
    arctanh = _f("atanh", """The inverse hyperbolic tangent.

        EXAMPLES::

            sage: RR(1/2).arctanh()
            0.549306144334055
        """)
    del _f

    def log2(self):
        """The logarithm to base 2.

        EXAMPLES::

            sage: RR(8).log2(), RR(1000).log10()
            (3.00000000000000, 3.00000000000000)
        """
        return RealNumber(_m.log2(float(self)))

    def log10(self):
        """The logarithm to base 10.

        EXAMPLES::

            sage: RR(100).log10()
            2.00000000000000
        """
        return RealNumber(_m.log10(float(self)))

    def gamma(self):
        """The gamma function.

        EXAMPLES::

            sage: RR(5).gamma(), RR(1/2).gamma()
            (24.0000000000000, 1.77245385090552)
        """
        g = getattr(_m, "gamma", None)
        if g is not None:
            return _rr_fn(self, g, "gamma")
        import _sage_real
        from fractions import Fraction
        return RealNumber(float(_sage_real.RealField(60)(_sage_real._gamma(Fraction(float(self)), 60))))

    def log_gamma(self):
        """The logarithm of the gamma function; of a negative number, its
        principal branch in CC, as Sage's (not log(gamma(x))).

        EXAMPLES::

            sage: RR(10).log_gamma(), RR(1e308).log_gamma()
            (12.8018274800815, 7.08196208642166e310)
            sage: RR(-2.1).log_gamma()
            1.53171380819509 - 9.42477796076938*I
        """
        x = float.__float__(self)
        if x < 0:
            # (the principal branch, in CC, as Sage's: _sage_real._log_gamma_neg)
            import _sage_real
            return _sage_real.RealField_(53, "RNDN")(x).log_gamma()
        if not x > 0:
            raise NotImplementedError("log_gamma of a real number <= 0 (complex in Sage) is not available for RR elements in sagebrush yet; use log_gamma(x)")
        # (rounded once from the MP value: the C library's loses every digit
        # next to the zeros 1 and 2)
        return _rr_from_mp(_rr_mp()(x).log_gamma())

    def nth_root(self, n):
        """The real n-th root.

        EXAMPLES::

            sage: RR(8).nth_root(3), RR(-8).nth_root(3)
            (2.00000000000000, -2.00000000000000)
            sage: RR(125/2^30).nth_root(3).exact_rational(), RR(32).nth_root(3)
            (5/1024, 3.17480210393640)
        """
        # correctly rounded, as MPFR's root: the 53-bit MP field's nth_root
        # (an exact root exact; its errors for n <= 0 and an even root of a
        # negative number), not the double abs(x) ** (1 / n)
        return _rr_from_mp(_rr_mp()(self).nth_root(n))

    def sign(self):
        """-1, 0 or 1.

        EXAMPLES::

            sage: RR(-2).sign(), RR(0).sign()
            (-1, 0)
        """
        x = float(self)
        return (x > 0) - (x < 0)

    def exact_rational(self):
        """The rational number this double is exactly.

        EXAMPLES::

            sage: RR(0.5).exact_rational(), RR(1/3).exact_rational()
            (1/2, 6004799503160661/18014398509481984)
            sage: RR(-3).exact_rational(), RR(-3).exact_rational().parent()
            (-3, Rational Field)
        """
        from fractions import Fraction
        from _sage_poly import QQ
        x = float(self)
        if x - x != 0:
            raise ValueError("unable to convert %s to a rational number" % self)
        return QQ(Fraction(x))

    def frac(self):
        """The fractional part, with the sign of self even for zero."""
        return _rr_from_mp(_rr_operand(self).frac())

    def nearby_rational(self, max_error=None, max_denominator=None):
        """Approximate self with an error bound or a denominator bound."""
        return _rr_operand(self).nearby_rational(max_error, max_denominator)

    def simplest_rational(self):
        """Return the simplest rational that rounds to this real number.

        EXAMPLES::

            sage: RR(0).simplest_rational().parent()
            Rational Field
            sage: RR(1/3).simplest_rational(), RR(0.1).simplest_rational()
            (1/3, 1/10)
        """
        from _sage_real import _simplest_real
        return _simplest_real(self)

    def zeta(self):
        """Riemann zeta at this real number.

        EXAMPLES::

            sage: (2.0).zeta()
            1.64493406684823
        """
        return _rr_from_mp(_rr_operand(self).zeta())

    def prec(self):
        """53.

        EXAMPLES::

            sage: RR(1).prec()
            53
        """
        return 53

    precision = prec

    def is_zero(self):
        """Whether 0.

        EXAMPLES::

            sage: RR(0).is_zero()
            True
        """
        return float(self) == 0

    def is_infinity(self):
        """Whether +infinity or -infinity.

        EXAMPLES::

            sage: RR(1).is_infinity(), RR('-inf').is_infinity(), RR('nan').is_infinity()
            (False, True, False)

        A finite number past the doubles is not infinite (its float is), as Sage's::

            sage: RealField(53)('+infinity').nextbelow().is_infinity(), RR('-infinity').nextabove().is_negative_infinity()
            (False, False)
        """
        mp = getattr(self, "_mp", None)
        return mp.is_infinity() if mp is not None else _m.isinf(self)

    def is_positive_infinity(self):
        """Whether +infinity.

        EXAMPLES::

            sage: RR('inf').is_positive_infinity(), RR('-inf').is_positive_infinity(), RR(1).is_positive_infinity()
            (True, False, False)
        """
        mp = getattr(self, "_mp", None)
        return mp._special == "+inf" if mp is not None else float(self) == _m.inf

    def is_negative_infinity(self):
        """Whether -infinity.

        EXAMPLES::

            sage: RR('-inf').is_negative_infinity(), RR('inf').is_negative_infinity()
            (True, False)
        """
        mp = getattr(self, "_mp", None)
        return mp._special == "-inf" if mp is not None else float(self) == -_m.inf

    def is_NaN(self):
        """Whether NaN.

        EXAMPLES::

            sage: RR('nan').is_NaN(), RR('inf').is_NaN(), RR(1).is_NaN()
            (True, False, False)
        """
        return _m.isnan(self)

    def str(self, base=10, digits=0, *args, no_sci=None, e=None, truncate=False, skip_zeroes=False):
        """The binary or decimal string (with digits significant digits).

        EXAMPLES::

            sage: RR(1/3).str(), RR(1/3).str(digits=5), RR(1/3).str(10, 5)
            ('0.33333333333333331', '0.33333', '0.33333')
        """
        import _sage_real
        from fractions import Fraction
        if base == 2:
            return _rr_operand(self).str(base, digits, *args, no_sci=no_sci, e=e, truncate=truncate, skip_zeroes=skip_zeroes)
        _sage_real._str_supported("RR", base, e, skip_zeroes, args)
        _sage_real._str_digits(digits, truncate)
        D = int(digits) if digits else (_sage_real._digits(53) if truncate else 17)
        # str() counts the leading zero among the requested digits.
        if not self and not truncate:
            D -= 1
        return _sage_real._format(Fraction(float(self)), D, no_sci)


def _literal_digit_count(lit):
    """The significant digits of a decimal literal as Sage counts them for
    its precision: the digits before any exponent, without the point and
    the leading zeros (trailing zeros count, and so do underscores, as Sage
    10.10 counts them: 1_234_567.890_123_456_789_1 has 87 bits; those
    among the leading zeros don't, so -0.000_000_000_000_000 is the double
    -0.0, its sign kept)."""
    s = lit.strip().lstrip("+-")
    for c in "eE":
        s = s.split(c)[0]
    return len(s.replace(".", "").lstrip("0_"))


def _negated_literal(lit):
    return lit[1:] if lit.startswith("-") else "-" + lit.lstrip("+")


def _literal_identity(x, o, unit):
    """x + 0 or x * 1 (either side) for a decimal literal x: Sage returns x
    itself, still a literal, when 0 or 1 is a Python int (a bool too), and
    a plain number when it is a Sage Integer (found by running Sage).  Under
    CPython the two are told apart; in pyjs they are one type, so the
    result is marked _lit_ambiguous and QQ refuses it (it cannot know which
    rule Sage would follow).  None: not such a case."""
    lit = getattr(x, "_lit", None)
    amb = getattr(x, "_lit_ambiguous", None)
    # (the stored value, int.__int__: no comparison or conversion hook of an
    # int subclass is called, the correctness review's CORR-29F-1)
    if (lit is None and amb is None) or not isinstance(o, int) or int.__int__(o) != unit:
        return None
    import sage_all
    if isinstance(o, bool) or amb is not None:
        return x
    if isinstance(sage_all.Integer, type):
        return None if isinstance(o, sage_all.Integer) else x
    if hasattr(x, "_ambiguous_copy"):
        return x._ambiguous_copy()
    r = _RealLiteral(float(x)) if not isinstance(x, _RealBig) else _rr_from_mp(x._mp)
    r._lit = None
    r._lit_ambiguous = lit
    return r


def _literal_op(name, unit):
    base = getattr(RealNumber, name)

    def op(self, o):
        r = _literal_identity(self, o, unit)
        return r if r is not None else base(self, o)
    op.__name__ = name
    return op


class _RealLiteral(RealNumber):
    """A decimal literal of RR: a 53-bit real that remembers its digits."""

    _lit_ambiguous = None

    def __reduce__(self):
        return (RealNumber, (float(self),))

    # (as in Sage: copies are the literal itself; a pickle is a plain number)
    def __copy__(self):
        return self

    def __deepcopy__(self, memo):
        return self

    def __neg__(self):
        # -1.1 is still the literal, digits and all, as in Sage:
        # RealField(100)(-1.1) is -1.1000...0, not the negated double
        r = _RealLiteral(-float(self))
        if self._lit is not None:
            r._lit = _negated_literal(self._lit)
        else:
            r._lit = None
            r._lit_ambiguous = _negated_literal(self._lit_ambiguous)
        return r

    def __pos__(self):
        return self

    __add__ = _literal_op("__add__", 0)
    __radd__ = _literal_op("__radd__", 0)
    __mul__ = _literal_op("__mul__", 1)
    __rmul__ = _literal_op("__rmul__", 1)


class _RealDigits(RealNumber):
    """An element of RR shown to more digits than 53 bits carry (from
    n(rational, digits=...)); arithmetic on it is in 53 bits."""

    def __repr__(self):
        return self._repr

    __str__ = __repr__


class _RealBig(RealNumber):
    """An element of RR past the doubles (a magnitude of 2^1024 or more, or
    under 2^-1022 with bits below 2^-1074): its 53-bit value _mp, in the MP
    real field, rounded once from the exact operands.  To the user it is a
    RealNumber of RR like any other (parent, printing, comparisons, hash,
    isinstance), and float() gives its double rounding (+-inf, 0.0 or a
    subnormal), as Sage's float(RR(...)) does.  Its arithmetic and functions
    are those of RealNumberMP at 53 bits; a result that is a double again
    becomes a plain RealNumber.
    (Its examples are in RealNumber's docstring.)
    """

    def __new__(cls, x=0.0):
        # (type(B)(1): an element of RR made from x, never an _RealBig
        # without its value; _rr_from_mp makes these with float.__new__)
        return _RealField()(x)

    @property
    def _mpf_(self):
        return self._mp._mpf_

    def __repr__(self):
        return repr(self._mp)

    __str__ = __repr__

    def __format__(self, spec):
        return repr(self) if spec == "" else format(self._mp, spec)

    def _repr_latex_(self):
        return "$" + repr(self) + "$"

    # (Sage hashes RR elements by their float, as RealNumber does here)
    __hash__ = RealNumber.__hash__

    # the digits of a decimal literal past the doubles (1e400), for exact
    # conversion into a higher precision, as Sage's RealLiteral; None for a
    # computed value
    _lit = None
    _lit_ambiguous = None

    # float's methods that would act on the backing double (0.0, inf, a
    # subnormal) instead of the value: the value's, or an explicit refusal.
    # (float(), complex(), math and NumPy conversions round to a double,
    # as intended.)
    def real(self):
        return self

    def imag(self):
        return 0

    def conjugate(self):
        return self

    def as_integer_ratio(self):
        q = self._mp.exact_rational()
        return int(q.numerator()), int(q.denominator())

    def hex(self):
        raise NotImplementedError("hex() of an RR element past the doubles is not available in sagebrush yet")

    # (%, // and divmod: RealNumber's, exact past the doubles too)

    def __reduce__(self):
        return (_rr_from_mp, (self._mp,))

    def __reduce_ex__(self, protocol):
        return self.__reduce__()

    def __copy__(self):
        return self

    def __deepcopy__(self, memo):
        return self

    def __bool__(self):
        return True

    def __int__(self):
        return int(self._mp)

    __trunc__ = __int__

    def __floor__(self):
        return self._mp.floor()

    def __ceil__(self):
        return self._mp.ceil()

    def __round__(self, ndigits=None):
        if ndigits is not None:
            raise NotImplementedError("round(x, ndigits) of an RR element past the doubles is not available in sagebrush yet")
        return self._mp.round()

    def _cmp(op):
        def g(self, o):
            # (a RealField(p)'s number: in the coarser of the two fields)
            m = o if type(o).__name__ in ("RealNumberMP", "_RealLiteralMP") else _rr_operand(o)
            if m is None:
                if isinstance(o, complex) and op in ("__eq__", "__ne__"):
                    if type(o) is complex:
                        # a Python complex: Sage converts to it (doubles), so
                        # RR(2)^-1100 == complex(0), from either side
                        eq = complex(float(self)) == o
                    else:
                        # CC(0) == RR(2)^-1100 is False: by value, not by the
                        # double
                        eq = o.imag == 0 and self._mp == _rr_mp()(o.real)
                    return eq if op == "__eq__" else not eq
                return NotImplemented
            return getattr(self._mp, op)(m)
        g.__name__ = op
        return g

    __eq__ = _cmp("__eq__")
    __ne__ = _cmp("__ne__")
    __lt__ = _cmp("__lt__")
    __le__ = _cmp("__le__")
    __gt__ = _cmp("__gt__")
    __ge__ = _cmp("__ge__")
    del _cmp

    def _bin(op, rev=False):
        def g(self, o):
            if type(o).__name__ in ("RealNumberMP", "_RealLiteralMP") and o.parent().precision() < 53:
                # (a coarser field's number: the result in that field, as Sage)
                return NotImplemented
            m = _rr_operand(o)
            if m is None:
                if isinstance(o, complex):
                    raise NotImplementedError("%s with an RR element past the doubles and a complex number is not available in sagebrush yet (CC holds doubles)" % op)
                return NotImplemented
            return _rr_from_mp(_rr_arith(m, self._mp, op) if rev else _rr_arith(self._mp, m, op))
        return g

    __add__, __radd__ = _bin("+"), _bin("+", True)
    __sub__, __rsub__ = _bin("-"), _bin("-", True)
    __mul__, __rmul__ = _bin("*"), _bin("*", True)
    __truediv__, __rtruediv__ = _bin("/"), _bin("/", True)
    del _bin

    _plain_add, _plain_radd, _plain_mul, _plain_rmul = __add__, __radd__, __mul__, __rmul__

    def __add__(self, o):
        r = _literal_identity(self, o, 0)
        return r if r is not None else self._plain_add(o)

    def __radd__(self, o):
        r = _literal_identity(self, o, 0)
        return r if r is not None else self._plain_radd(o)

    def __mul__(self, o):
        r = _literal_identity(self, o, 1)
        return r if r is not None else self._plain_mul(o)

    def __rmul__(self, o):
        r = _literal_identity(self, o, 1)
        return r if r is not None else self._plain_rmul(o)

    def __pow__(self, o, mod=None):
        # (pow(x, y, m): Sage's RR ignores the modulus)
        if isinstance(o, int) or type(o).__name__ == "Integer" or (isinstance(o, _Fraction) and o.denominator == 1):
            return _rr_from_mp(self._mp ** int(o))
        m = _rr_operand(o)
        if m is None:
            if isinstance(o, complex):
                raise NotImplementedError("** with an RR element past the doubles and a complex number is not available in sagebrush yet (CC holds doubles)")
            return NotImplemented
        return _rr_real_pow(self._mp, m)

    def __rpow__(self, o):
        m = _rr_operand(o)
        if m is None:
            if isinstance(o, complex):
                raise NotImplementedError("** with an RR element past the doubles and a complex number is not available in sagebrush yet (CC holds doubles)")
            return NotImplemented
        return _rr_real_pow(m, self._mp)


    def __neg__(self):
        r = _rr_from_mp(-self._mp)
        if self._lit is not None:
            # (-1e400 is still the literal, as in Sage)
            r._lit = _negated_literal(self._lit)
        elif getattr(self, "_lit_ambiguous", None) is not None:
            r._lit_ambiguous = _negated_literal(self._lit_ambiguous)
        return r

    def __pos__(self):
        return self

    def __abs__(self):
        return _rr_from_mp(abs(self._mp))

    def n(self, prec=None, digits=None):
        if prec is None and digits is None:
            # (a decimal literal's n() is a plain number, as in Sage)
            return self if self._lit is None and getattr(self, "_lit_ambiguous", None) is None else _rr_from_mp(self._mp)
        return self._mp.n(prec, digits)

    numerical_approx = N = n

    def _mpf(name):
        def g(self, *a):
            return _rr_from_mp(getattr(self._mp, name)(*a))
        g.__name__ = name
        return g

    sqrt = _mpf("sqrt")
    exp = _mpf("exp")

    def log(self, base=None):
        if base is not None and self._mp < 0:
            from _sage_real import _negative_real_log
            return _negative_real_log(self._mp, base)
        if self._mp < 0:
            # log|x| + pi I (over log(base)): log|x| is a double for every
            # element of RR
            import _sage_matrix
            re = float(_rr_from_mp((-self._mp).log()))
            return _sage_matrix.ComplexNumber(re, _m.pi)
        return _rr_from_mp(self._mp.log() if base is None else self._mp.log(_rr_operand(base) or base))

    log2 = _mpf("log2")
    log10 = _mpf("log10")
    gamma = _mpf("gamma")
    log_gamma = _mpf("log_gamma")
    nth_root = _mpf("nth_root")
    sin = _mpf("sin")
    cos = _mpf("cos")
    tan = _mpf("tan")
    sinh = _mpf("sinh")
    cosh = _mpf("cosh")
    tanh = _mpf("tanh")
    arctan = atan = _mpf("arctan")
    arcsin = asin = _mpf("arcsin")
    arccos = acos = _mpf("arccos")
    arcsinh, arccosh, arctanh = _mpf("arcsinh"), _mpf("arccosh"), _mpf("arctanh")
    del _mpf

    def floor(self):
        return self._mp.floor()

    def ceil(self):
        return self._mp.ceil()

    def round(self):
        return self._mp.round()

    def is_integer(self):
        return self._mp.is_integer()

    def abs(self):
        return abs(self)

    def sign(self):
        return self._mp.sign()

    def exact_rational(self):
        return self._mp.exact_rational()

    def is_zero(self):
        return False

    def str(self, base=10, digits=0, *args, no_sci=None, e=None, truncate=False, skip_zeroes=False):
        # (the MP real's str checks the arguments, as Sage's)
        return self._mp.str(base, digits, *args, no_sci=no_sci, e=e, truncate=truncate, skip_zeroes=skip_zeroes)


# (it is a RealNumber to the user: the same name in type())
_RealBig.__name__ = _RealBig.__qualname__ = "RealNumber"

_RRMP = None


def _rr_mp():
    """The 53-bit MP real field that holds RR's elements past the doubles
    (its arithmetic keeps MP values: RealField_._rr_internal)."""
    global _RRMP
    if _RRMP is None:
        import _sage_real
        _RRMP = _sage_real.RealField_(53, "RNDN")
        _RRMP._rr_internal = True
    return _RRMP


def _rr_from_mp(v):
    """The element of RR with the value of v (a RealNumberMP, rounded to 53
    bits; anything else is returned as it is): a double when it is exactly
    one, an _RealBig otherwise."""
    import _sage_real
    if not isinstance(v, _sage_real.RealNumberMP):
        return v
    F = _rr_mp()
    if v._R is not F:
        v = F(v)
    if v._special:
        # +-infinity past MPFR's exponent range itself, or NaN
        return RealNumber(float(v))
    if not v._m:
        return RealNumber(-0.0 if v._neg else 0.0)
    f = float(v)
    if f != 0 and -_INF < f < _INF and v._cmpq(f) == 0:
        return RealNumber(f)
    b = float.__new__(_RealBig, f)
    b._mp = v
    return b


def _rr_operand(o):
    """o coerced into RR, as Sage coerces an Integer, a Rational or a float
    (rounded to 53 bits), as a 53-bit MP value; None when o is not a real
    number."""
    if isinstance(o, _RealBig):
        return o._mp
    if isinstance(o, (float, int, _Fraction)) or type(o).__name__ in ("Integer", "Rational", "RealNumberMP", "_RealLiteralMP"):
        return _rr_mp()(o)
    return None


def _rr_arith(a, b, op):
    """a op b (53-bit MP values), rounded once."""
    import _sage_real
    return _sage_real._arith(a, b, op, _rr_mp())


def _rr_pow_special(x, o, rev):
    """x^o (o^x if rev) for RR when a zero, an infinite or a NaN operand
    decides it, as Sage (MPFR's pow, a NaN result Sage's complex NaN); None
    otherwise.  0^-y is +infinity, -0 to an odd negative integer -infinity;
    -infinity^y is real (+-infinity, +-0); x^0 = 1 and 1^y = 1."""
    if not isinstance(o, (int, float)):
        return None
    # (the operands' own values: a float subclass's __float__ is not
    # called, CORR-726-1)
    inf = _INF
    xv = float.__float__(x)
    if isinstance(o, float):
        ov = float.__float__(o)
    elif rev:
        try:
            ov = float(int.__int__(o))
        except OverflowError:
            return None
    else:
        # (an integer exponent: its parity and sign from the integer, no
        # float conversion of a huge one)
        n = int.__int__(o)
        ov = 0.0 if n == 0 else (1.0 if n > 0 else -1.0) * (3.0 if n % 2 else 2.0)
    b, e = (ov, xv) if rev else (xv, ov)
    if e == 0 or b == 1:
        return None
    if isinstance(o, int) and not rev and b == b and b != 0 and b != -inf:
        # (a finite base to an integer: the ordinary path)
        return None
    odd = -inf < e < inf and e == _m.floor(e) and _m.fmod(e, 2) != 0
    if b != b or e != e:
        import _sage_matrix
        return _sage_matrix.ComplexNumber(complex(_m.nan, _m.nan))
    if b == 0:
        neg = _m.copysign(1.0, b) < 0 and odd
        if e < 0:
            return RealNumber(-inf if neg else inf)
        return RealNumber(-0.0 if neg else 0.0)
    if b == -inf:
        if e > 0:
            return RealNumber(-inf if odd else inf)
        return RealNumber(-0.0 if odd else 0.0)
    return None


_RR_PARENT = "'Real Field with 53 bits of precision'"


def _rr_divlike(x, o, op, rev):
    """x % o, x // o or divmod(x, o) (o first if rev) for an RR element x,
    as Sage: the other operand in RR (an integer, a Python float, an RDF
    or RR element); NotImplemented for a RealField(p) number or a rational
    (their own rules: the coarser field, Rational's remainder)."""
    if type(o).__name__ in ("RealNumberMP", "_RealLiteralMP") or isinstance(o, _Fraction) and not isinstance(o, int) and o.denominator != 1:
        return NotImplemented
    if not isinstance(o, (int, float, _Fraction)):
        return NotImplemented
    if rev and type(o).__name__ == "RealDoubleElement":
        # (RDF on the left: RDF's own rules and result conventions)
        r = {"%": o.__mod__, "//": o.__floordiv__, "divmod": o.__divmod__}[op](x)
        if r is not NotImplemented:
            return r
    if op != "%":
        if type(o) in (float, bool):
            # (a Python float or bool: refused by type, as Sage's; a
            # decimal literal is Sage's RealLiteral.  An int is an Integer
            # here, refused by parent below)
            t, me = "'%s'" % type(o).__name__, "'sage.rings.real_mpfr.%s'" % ("RealLiteral" if type(x) is _RealLiteral else "RealNumber")
            raise TypeError("unsupported operand type(s) for //: %s and %s" % ((t, me) if rev else (me, t)))
        if op == "//":
            raise TypeError("unsupported operand parent(s) for //: %s and %s" % (_RR_PARENT, _RR_PARENT))
    y = o if isinstance(o, RealNumber) else _RealField()(o)
    a, b = (y, x) if rev else (x, y)
    if op == "%":
        if isinstance(a, _RealBig) or isinstance(b, _RealBig):
            import _sage_real
            r = _rr_from_mp(_sage_real._mp_remainder(_rr_operand(a), _rr_operand(b), _rr_mp()))
            # (a zero remainder has the sign of a)
            return float.__new__(RealNumber, -0.0) if r == 0 and _m.copysign(1.0, float(a)) < 0 else r
        import _sage_real
        return float.__new__(RealNumber, _sage_real._double_remainder(float(a), float(b)))
    if b == 0:
        raise ZeroDivisionError("")
    return a / b, _RealField()(0)


# (arithmetic and the reflected method of the other operand)
_RR_REFLECT = {"__add__": "__radd__", "__radd__": "__add__", "__sub__": "__rsub__", "__rsub__": "__sub__", "__mul__": "__rmul__", "__rmul__": "__mul__", "__truediv__": "__rtruediv__", "__rtruediv__": "__truediv__"}
# (the operations whose rational operand RealNumber converts to RR)
_RR_Q_OPS = frozenset(("__add__", "__radd__", "__sub__", "__rsub__", "__mul__", "__rmul__", "__truediv__", "__rtruediv__", "__pow__", "__rpow__"))
_RR_EXACT_ZERO_OPS = ("__add__", "__radd__", "__sub__", "__rsub__", "__mod__", "__rmod__")
_RR_OPS = {"__add__": ("+", False), "__radd__": ("+", True), "__sub__": ("-", False), "__rsub__": ("-", True),
           "__mul__": ("*", False), "__rmul__": ("*", True), "__truediv__": ("/", False), "__rtruediv__": ("/", True)}


def _stored_zero(o):
    """Whether o's stored value is zero, without calling a subclass's
    comparison hooks (int.__int__, float.__float__)."""
    if isinstance(o, int):
        return int.__int__(o) == 0
    if isinstance(o, float):
        return float.__float__(o) == 0
    return o == 0


def _rr_edge(name, x, a, r):
    """The result of the RR operation name (x, *a), whose double result r
    (None: it overflowed) is not a normal double: kept where it is exact (a
    NaN; an infinity from an infinite operand; a zero or subnormal sum, an
    exact zero product or quotient; a unary operation of a double), else
    computed in the 53-bit MP field."""
    o = a[0] if a else None
    if r is not None and not isinstance(o, _RealBig):
        if r != r or not a:
            return RealNumber(r)
        xf = float(x)
        of = o if isinstance(o, float) else None
        if r in (_INF, -_INF):
            if xf in (_INF, -_INF) or (of is not None and of in (_INF, -_INF)):
                return RealNumber(r)
        elif name in _RR_EXACT_ZERO_OPS:
            # (a sum or difference that is zero or subnormal is exact, and
            # so is a remainder)
            return RealNumber(r)
        elif r == 0:
            # (o's zero tested on its stored value: an int subclass's __eq__
            # is not called, as in Sage, the correctness review's follow-up to CORR-29F-1)
            if (name in ("__mul__", "__rmul__") and (xf == 0 or _stored_zero(o))) or \
                    (name == "__truediv__" and (xf == 0 or of in (_INF, -_INF))) or \
                    (name == "__rtruediv__" and (_stored_zero(o) or xf in (_INF, -_INF))) or \
                    (name == "__pow__" and xf == 0) or (name == "__rpow__" and _stored_zero(o)):
                return RealNumber(r)
    return _rr_slow(name, x, a)


def _rr_slow(name, x, a):
    """name(x, *a) computed in the 53-bit MP field, x and a[0] coerced into
    RR as Sage does."""
    mx = _rr_operand(x)
    if not a:
        return _rr_from_mp({"__neg__": lambda v: -v, "__pos__": lambda v: v, "__abs__": abs}[name](mx))
    o = a[0]
    if name in _RR_REFLECT and type(o).__name__ in ("RealNumberMP", "_RealLiteralMP") and o.parent().precision() < 53:
        # (a coarser field's number: the result in that field, as Sage)
        return getattr(o, _RR_REFLECT[name])(x)
    if name in ("__pow__", "__rpow__"):
        if name == "__pow__" and (isinstance(o, int) or type(o).__name__ == "Integer"):
            return _rr_from_mp(mx ** int(o))
        m = _rr_operand(o)
        if m is None:
            return NotImplemented
        return _rr_real_pow(mx, m) if name == "__pow__" else _rr_real_pow(m, mx)
    if name in ("__mod__", "__rmod__"):
        raise NotImplementedError("% past the doubles is not available for RR in sagebrush yet")
    m = _rr_operand(o)
    if m is None:
        return NotImplemented
    op, rev = _RR_OPS[name]
    return _rr_from_mp(_rr_arith(m, mx, op) if rev else _rr_arith(mx, m, op))


def _rr_real_pow(mx, my):
    """mx ** my (53-bit MP values) in RR; a negative base to a non-integer
    power is complex, and CC holds doubles: refused when the base is past
    them."""
    if mx._m < 0 and not my._special and not my.is_integer():
        raise NotImplementedError("%s^%s: a negative real to a non-integer power is complex, and CC holds doubles; this one, past the double range, is not available in sagebrush yet" % (_rr_from_mp(mx), _rr_from_mp(my)))
    return _rr_from_mp(mx ** my)


def _rr_fn(x, fn, mpname, *a):
    """The function fn (math's) of the RR element x as RR: the double result
    where it is a normal double, or where x is 0, an infinity or NaN (the
    double functions are exact there); else the 53-bit MP field's mpname
    (an overflow, an underflow, a subnormal result)."""
    xf = float(x)
    try:
        r = fn(xf, *a)
    except OverflowError:
        r = None
    if r is not None:
        if not isinstance(r, float):
            return r
        if _NORMAL_MIN < abs(r) < _INF or xf == 0 or xf != xf or xf in (_INF, -_INF):
            return RealNumber(r)
    return _rr_from_mp(getattr(_rr_mp()(xf), mpname)(*a))


def _rr_literal_edge(lit, f):
    """The RR element of the decimal literal lit whose double f is not a
    normal double: an _RealBig remembering its digits (RealField(100)(1e400)
    is 1e400 to 100 bits), or None to keep the double (a zero, an exact
    subnormal, inf or nan written out)."""
    if f != f or (f in (_INF, -_INF) and any(c.isalpha() and c not in "eE" for c in lit)):
        return None
    try:
        v = _rr_mp()(lit)
    except (ValueError, TypeError):
        return None
    if not v._m and not v._special:
        return None
    b = _rr_from_mp(v)
    if not isinstance(b, _RealBig):
        return None
    b._lit = lit
    return b


from _parents import ParentMethods as _ParentMethods, value_member as _member  # Sage's generic parent methods (defaults)
class _RealField(_ParentMethods):
    """RR, the real field with 53 bits of precision (Python floats).

    EXAMPLES::

        sage: RR, RR is RealField(53)
        (Real Field with 53 bits of precision, True)
    """

    _instance = None
    _is_generic_field = True
    _numeric = True

    def __pow__(self, n):
        from sage_all import VectorSpace
        return VectorSpace(self, n)

    def __getitem__(self, names):
        """The polynomial ring over this field in the given variable(s): RR['t'].

        EXAMPLES::

            sage: RR['t']
            Univariate Polynomial Ring in t over Real Field with 53 bits of precision
        """
        import _sage_poly
        if isinstance(names, list):
            # [['t']]: power series
            import _sage_series
            return _sage_series._series_ring_from_list(self, names)
        return _sage_poly._bracket_ring(self, names)

    def __new__(cls):
        if cls._instance is None:
            cls._instance = object.__new__(cls)
        return cls._instance

    def __repr__(self):
        return "Real Field with 53 bits of precision"

    def _latex_(self):
        return "\\Bold{R}"

    def __call__(self, x=0):
        """Convert x into RR.

        EXAMPLES::

            sage: RR(1/3), RR(2), RR('1.5')
            (0.333333333333333, 2.00000000000000, 1.50000000000000)
        """
        if isinstance(x, _RealBig) or type(x) is _RealLiteral:
            # (a literal stays one, as in Sage: QQ(RR(1e-20)) is QQ(1e-20))
            return x
        if isinstance(x, _Fraction):
            import _sage_real
            _sage_real._rational_bits(x)
        try:
            f = float(x)
        except OverflowError:
            f = None
        if f is not None and getattr(getattr(x, "_R", None), "_rnd", "RNDN") != "RNDN":
            # (float() of a number of a field with directed rounding rounds in that
            # mode, as Sage's mpfr_get_d; RR rounds to nearest: RR of 0.1 rounded down
            # at 100 bits is 0.1, not the double below it, and 1e400 stays 1e400)
            f = None
        if f is not None:
            # (strictly above 2^-1022: (2^53 - 1)/2^1075 is an RR number
            # whose double rounds up to 2^-1022)
            if _NORMAL_MIN < abs(f) < _INF:
                return RealNumber(f)
            if f != f or (isinstance(x, float) and f in (_INF, -_INF)):
                return RealNumber(f)
            if f == 0 and (isinstance(x, (float, int, _Fraction)) or type(x).__name__ in ("Integer", "Rational")) and x == 0:
                return RealNumber(f)
        # past the doubles (10^400, '1e-400', exp(1000), a 100-bit
        # number beyond them): rounded once at 53 bits
        try:
            v = _rr_mp()(x)
        except (TypeError, ValueError):
            if f is None:
                raise
            return RealNumber(f)
        if f is not None and f == 0 and not v._special and not v._m:
            # (an exact zero keeps its sign: RR('-0') is -0, as Sage)
            return RealNumber(f)
        return _rr_from_mp(v)

    def __eq__(self, o):
        return isinstance(o, _RealField)

    def __hash__(self):
        return hash(("RealField", 53, "RNDN"))

    def precision(self):
        """53.

        EXAMPLES::

            sage: RR.precision(), RR.prec()
            (53, 53)
        """
        return 53

    prec = precision

    def is_exact(self):
        """False.

        EXAMPLES::

            sage: RR.is_exact()
            False
        """
        return False

    def is_field(self, proof=True):
        """True.

        EXAMPLES::

            sage: RR.is_field()
            True
        """
        return True

    def characteristic(self):
        """0.

        EXAMPLES::

            sage: RR.characteristic()
            0
        """
        return 0

    def rounding_mode(self):
        """'RNDN'.

        EXAMPLES::

            sage: RR.rounding_mode()
            'RNDN'
        """
        return "RNDN"

    def pi(self):
        """pi.

        EXAMPLES::

            sage: RR.pi()
            3.14159265358979
        """
        return RealNumber(_m.pi)

    def to_prec(self, prec):
        """The real field with another precision.

        EXAMPLES::

            sage: RR.to_prec(100)
            Real Field with 100 bits of precision
        """
        import _sage_real
        return _sage_real.RealField(prec)

    def complex_field(self):
        """CC.

        EXAMPLES::

            sage: RR.complex_field()
            Complex Field with 53 bits of precision
        """
        import sage_all
        return sage_all.CC

    def zero(self):
        """0.

        EXAMPLES::

            sage: RR.zero()
            0.000000000000000
        """
        return RealNumber(0.0)

    def one(self):
        """1.

        EXAMPLES::

            sage: RR.one()
            1.00000000000000
        """
        return RealNumber(1.0)

    def random_element(self, min=-1, max=1):
        """A random element of [min, max].

        EXAMPLES::

            sage: RR.random_element().parent()
            Real Field with 53 bits of precision
        """
        import random as _r
        return RealNumber(_r.uniform(float(min), float(max)))

    def __contains__(self, x):
        return _member(self, x)

    def _name(self):
        return "RealField53_RNDN"


# ------------------------------------------------------------------ f(x) = ...

_NO_VAR = object()  # (SymbolicFunction.gradient: no variable read)


class SymbolicFunction:
    """f(x) = x^2: a callable expression, printed x |--> x^2.  Calling it
    substitutes; its methods (diff, taylor, ...) give callable results.
    A callable may also be vector-valued: r(t) = (cos(t), sin(t)).

    EXAMPLES::

        sage: f(x) = x^2 + 1; f
        x |--> x^2 + 1
        sage: f(3), f.diff(), f(x).integrate(x)
        (10, x |--> 2*x, 1/3*x^3 + x)
        sage: var('t')
        t
        sage: r(t) = (cos(t), sin(t)); r, r.diff(t)
        (t |--> (cos(t), sin(t)), t |--> (-sin(t), cos(t)))
    """

    def __init__(self, expr, args):
        from _sage_expr import _expr
        if isinstance(expr, (list, tuple)):
            from _sage_matrix import Vector
            self._expr = Vector(_expr(e) for e in expr)
            self._vec = True
        else:
            self._expr, self._vec = _expr(expr), False
        self._args = tuple(args)

    def _argstr(self):
        return str(self._args[0]) if len(self._args) == 1 else "(" + ", ".join(map(str, self._args)) + ")"

    def __repr__(self):
        return "%s |--> %s" % (self._argstr(), self._expr)

    __str__ = __repr__

    def _latex_(self):
        a = self._args[0]._latex_() if len(self._args) == 1 else \
            "\\left(%s\\right)" % ", ".join(v._latex_() for v in self._args)
        e = self._expr._latex_() if not self._vec else "\\left(%s\\right)" % ", ".join(x._latex_() for x in self._expr)
        return "%s \\ {\\mapsto}\\ %s" % (a, e)

    def __call__(self, *vals, **kw):
        """Substitute the arguments.

        EXAMPLES::

            sage: f(x, y) = x^2 + y
            sage: f(1, 2), f(x, 3)
            (3, x^2 + 3)
            sage: f(2), f.gradient()(2)
            (y + 4, (4, 1))
            sage: f(1, 2, 3), f(2, y=5), f(1, 2, y=0), f(x=3)
            (3, 9, 1, y + 9)
        """
        # (as in Sage: the values substitute the first arguments, values past
        # the last argument are not used, and a keyword substitutes the
        # variable of its name, over a value given for that argument)
        sub = {a: v for a, v in zip(self._args, vals) if str(a) not in kw}
        if self._vec:
            from _sage_matrix import Vector
            return Vector(e.subs(sub, **kw) for e in self._expr)
        return self._expr.subs(sub, **kw)

    def variables(self):
        """The variables of the expression (not the arguments: g(x) = 1
        has none), as in Sage.

        EXAMPLES::

            sage: f(x, y) = x*y
            sage: f.variables()
            (x, y)
            sage: g(x, y) = x + 1
            sage: g.variables(), g.arguments()
            ((x,), (x, y))
        """
        if not self._vec:
            e = self._expr
            return tuple(e.variables()) if hasattr(e, "variables") else ()
        exprs = self._expr
        seen = {}
        for e in exprs:
            for v in (e.variables() if hasattr(e, "variables") else ()):
                seen[str(v)] = v
        return tuple(seen[k] for k in sorted(seen))

    def arguments(self):
        """The arguments.

        EXAMPLES::

            sage: f(x, y) = x*y
            sage: f.arguments()
            (x, y)
        """
        return self._args

    def expression(self):
        """The expression, as an ordinary symbolic expression.

        EXAMPLES::

            sage: f(x) = sin(x)^2
            sage: f.expression()  # sagebrush only
            sin(x)^2
        """
        return self._expr

    def parent(self):
        """The callable function ring (or the vector space over it).

        EXAMPLES::

            sage: f(x, y) = x*y; f.parent()
            Callable function ring with arguments (x, y)
            sage: x.function().parent()
            Callable function ring with no named arguments
        """
        if not self._args:
            ring = "Callable function ring with no named arguments"
        else:
            ring = "Callable function ring with argument%s %s" % ("" if len(self._args) == 1 else "s", self._argstr())
        if self._vec:
            return _Text("Vector space of dimension %d over %s" % (len(self._expr), ring))
        return _Text(ring)

    def _fast_callable(self, names=None):
        return self._expr._fast_callable(names if names is not None else [str(a) for a in self._args])

    def _wrap(self, r):
        from _sage_expr import Expression
        from _sage_matrix import Vector
        if isinstance(r, Expression) and not r.is_relational():
            return SymbolicFunction(r, self._args)
        if isinstance(r, Vector) and all(isinstance(e, Expression) for e in r):
            return SymbolicFunction(r, self._args)
        return r

    def _each(self, f):
        from _sage_matrix import Vector
        return self._wrap(Vector(f(e) for e in self._expr) if self._vec else f(self._expr))

    def diff(self, *args):
        """The derivative, as a callable expression; without a variable, the
        gradient of a function of several variables (the Jacobian of a
        vector), diff(2) the Hessian.

        EXAMPLES::

            sage: f(x) = x^3
            sage: f.diff(), f.derivative(x, 2), f.differentiate()
            (x |--> 3*x^2, x |--> 6*x, x |--> 3*x^2)
            sage: f.derivative(2)
            x |--> 6*x
            sage: var('y')
            y
            sage: g(x, y) = x^2*y
            sage: g.diff()
            (x, y) |--> (2*x*y, x^2)
            sage: f.diff(0), (x^2).function(y).diff(0)
            (x |--> x^3, y |--> x^2)
        """
        import sage_all as _sa
        n = None
        if len(args) == 1 and isinstance(args[0], int) and not isinstance(args[0], bool):
            n, args = int(args[0]), ()
            if n == 0:
                return self  # (differentiated zero times: the function itself, as in Sage)
        if self._vec:
            if args:
                return self._each(lambda e: e.diff(*args))
            from _sage_matrix import Matrix, _shape
            _shape(len(self._expr), len(self._args))  # (the Jacobian's shape before its cells)
            return Matrix(_sa.SR, [[SymbolicFunction(e.diff(v), self._args) for v in self._args] for e in self._expr])
        if args:
            return self._wrap(self._expr.diff(*args))
        if len(self._args) == 1:
            return self._wrap(self._expr.diff(self._args[0], n or 1))
        if n is None or n == 1:
            return self.gradient()
        if n == 2:
            return self.hessian()
        raise ValueError("diff(%d) of a function of several variables" % n)

    derivative = differentiate = diff

    def gradient(self, vars=None, *, variables=None):
        """The gradient, as a callable vector.

        EXAMPLES::

            sage: var('y')
            y
            sage: f(x, y) = x^2 + x*y
            sage: f.gradient()
            (x, y) |--> (2*x + y, x)
            sage: f.gradient([y]), f.gradient(variables=[x])
            ((x, y) |--> (x), (x, y) |--> (2*x + y))
            sage: g = f.gradient([]); g, g.parent()
            ((), Ambient free module of rank 0 over the principal ideal domain Integer Ring)
        """
        import itertools
        from _sage_matrix import Vector
        # (Sage's keyword is variables=; the earlier name vars stays, the first positional, for calls made with it)
        if variables is None:
            variables = vars
        elif vars is not None:
            raise TypeError("gradient() got values for both 'vars' and 'variables'")
        if self._vec:
            # (a callable vector has no gradient in Sage)
            raise AttributeError("'FreeModule_ambient_field_with_category.element_class' object has no attribute 'gradient'")
        # (only None means all the arguments: an empty list or iterator asks for no
        # derivatives, a plain vector of rank 0 over ZZ, as Expression.gradient gives;
        # else each variable differentiated as it is read, the vector's bounded read)
        it = iter(self._args if variables is None else variables)
        first = next(it, _NO_VAR)
        if first is _NO_VAR:
            from _sage_matrix import vector
            from _sage_poly import ZZ
            return vector(ZZ, [])
        return SymbolicFunction(Vector(self._expr.diff(v) for v in itertools.chain((first,), it)), self._args)

    def hessian(self):
        """The Hessian, a matrix of callable expressions.

        EXAMPLES::

            sage: var('y')
            y
            sage: f(x, y) = x^2*y
            sage: f.hessian()
            [(x, y) |--> 2*y (x, y) |--> 2*x]
            [(x, y) |--> 2*x   (x, y) |--> 0]
        """
        import sage_all as _sa
        from _sage_matrix import Matrix, _shape
        _shape(len(self._args), len(self._args))  # (the Hessian's shape before its cells)
        return Matrix(_sa.SR, [[SymbolicFunction(self._expr.diff(a).diff(b), self._args) for b in self._args] for a in self._args])

    def integral(self, *args, **kw):
        """The integral: callable for an antiderivative, a number for a
        definite integral.

        EXAMPLES::

            sage: f(x) = x^2
            sage: f.integral(x), f.integral(x, 0, 3)
            (x |--> 1/3*x^3, 9)
            sage: f.integral(x, a=0, b=3)  # sagebrush only
            9
        """
        from _sage_expr import _int_options, integrate
        # (algorithm and hold by keyword only, and a bound by position is not
        # completed by one by keyword)
        if len(args) > 3:
            raise TypeError("integral() takes from 1 to 3 positional arguments but %d were given" % len(args))
        if len(args) == 2:
            raise TypeError("only one endpoint was given!")
        v, a = _int_options(args, kw)[:2]
        definite = a is not None or isinstance(v, (tuple, list)) and len(v) == 3
        if self._vec:
            from _sage_matrix import Vector
            r = Vector(integrate(e, *args, **kw) for e in self._expr)
            return r if definite else self._wrap(r)
        r = integrate(self._expr, *args, **kw)
        return r if definite else self._wrap(r)

    integrate = integral

    def _binop(self, other, op, rev=False):
        o = other._expr if isinstance(other, SymbolicFunction) else other
        return self._wrap(op(o, self._expr) if rev else op(self._expr, o))

    def __add__(self, o): return self._binop(o, lambda a, b: a + b)
    def __radd__(self, o): return self._binop(o, lambda a, b: a + b, True)
    def __sub__(self, o): return self._binop(o, lambda a, b: a - b)
    def __rsub__(self, o): return self._binop(o, lambda a, b: a - b, True)
    def __mul__(self, o): return self._binop(o, lambda a, b: a * b)
    def __rmul__(self, o): return self._binop(o, lambda a, b: a * b, True)
    def __truediv__(self, o): return self._binop(o, lambda a, b: a / b)
    def __rtruediv__(self, o): return self._binop(o, lambda a, b: a / b, True)
    def __pow__(self, o): return self._binop(o, lambda a, b: a ** b)
    def __neg__(self): return self._wrap(-self._expr)

    def _rel(self, o, op):
        o = o._expr if isinstance(o, SymbolicFunction) else o
        return op(self._expr, o)

    def __eq__(self, o):
        return self._rel(o, lambda a, b: a == b)

    def __ne__(self, o):
        return self._rel(o, lambda a, b: a != b)

    def __lt__(self, o):
        return self._rel(o, lambda a, b: a < b)

    def __le__(self, o):
        return self._rel(o, lambda a, b: a <= b)

    def __gt__(self, o):
        return self._rel(o, lambda a, b: a > b)

    def __ge__(self, o):
        return self._rel(o, lambda a, b: a >= b)

    def __hash__(self):
        return hash((repr(self),))

    def __iter__(self):
        if self._vec:
            return iter([SymbolicFunction(e, self._args) for e in self._expr])
        raise TypeError("a callable symbolic expression is not iterable")

    def __len__(self):
        if self._vec:
            return len(self._expr)
        raise TypeError("a callable symbolic expression has no length")

    def __getitem__(self, i):
        if self._vec:
            return SymbolicFunction(self._expr[i], self._args)
        raise TypeError("a callable symbolic expression is not subscriptable")

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        if self._vec:
            m = getattr(self._expr, name)
            if not callable(m):
                return m

            def fv(*args, **kw):
                return self._wrap(m(*args, **kw))
            return fv
        m = getattr(self._expr, name)
        if not callable(m):
            return m

        def f(*args, **kw):
            return self._wrap(m(*args, **kw))
        return f


# (Sage's callable expressions are symbolic Expressions: type(f) shows the
# same class as an Expression's, as Expression's own does)
SymbolicFunction.__name__ = SymbolicFunction.__qualname__ = "Expression"
SymbolicFunction.__module__ = "sage.symbolic.expression"
SymbolicFunction._defined_in = "_sage_lang"


class _Text:
    def __init__(self, s):
        self._s = s

    def __repr__(self):
        return self._s

    def __eq__(self, o):
        return isinstance(o, _Text) and o._s == self._s

    def __hash__(self):
        return hash(self._s)


def _evaluate(e, subs):
    """e with the variables named in subs replaced (Sage evaluates)."""
    from _sage_expr import Expression
    if not isinstance(e, Expression):
        return e
    return e.subs(**subs)


def symbolic_expression(e):
    """The symbolic expression of a number or string (a vector of them for
    a list or tuple).

    EXAMPLES::

        sage: symbolic_expression(2) + x
        x + 2
        sage: symbolic_expression(x^2).function(x)
        x |--> x^2
        sage: symbolic_expression((x, x^2))
        (x, x^2)
    """
    from _sage_expr import _expr
    if isinstance(e, (list, tuple)):
        from _sage_matrix import Vector
        return Vector(_expr(x) for x in e)
    if isinstance(e, SymbolicFunction):
        return e._expr
    return _expr(e)


# ------------------------------------------------------------------ Integer methods

class _CallableInt(int):
    """An int that is also a method returning itself: Sage's x.numerator()
    next to Python's x.numerator."""

    __slots__ = ()

    def __call__(self):
        """Sage's numerator() and denominator(): the int called returns itself,
        as an Integer with Sage's methods (under CPython a plain int had none).

        EXAMPLES::

            sage: (3/4).numerator(), (3/4).denominator()
            (3, 4)
            sage: (3/1024).denominator().nbits(), (6/35).denominator().factor()
            (11, 5 * 7)
        """
        import sage_all
        return sage_all.Integer(int(self))


def _int_n(n, prec=None, digits=None):
    """An integer as a real number: 53 bits, or at the precision asked
    (from the exact integer, not a double)."""
    if prec is None and digits is None:
        return RealNumber(n)
    import _sage_real
    p = _sage_real.digits_to_prec(digits) if digits is not None else prec
    return _sage_real.RealField(p)(int(n))


def _install_int_methods(sa):
    """Sage's Integer methods on Python ints, from sage_all's functions (in
    pyjs); under CPython, which cannot extend int, an Integer subclass of
    int with those methods, returned for sage_all.Integer."""

    # (the methods themselves, with their help and examples: _sage_integer)
    import _sage_integer
    methods = dict(_sage_integer.METHODS)
    try:
        import _sbengine
    except ImportError:
        return _integer_class(sa, methods)
    _sbengine.extend_type(int, "numerator", property(lambda n: _CallableInt(n)))
    _sbengine.extend_type(int, "denominator", property(lambda n: _CallableInt(1)))
    for name, f in methods.items():
        _sbengine.extend_type(int, name, f)


def _integer_class(sa, methods):
    """Sage's Integer for CPython: an int with Sage's methods, closed under
    arithmetic; a / b and negative powers give Rationals, as in Sage."""
    import functools

    def wrap(r):
        return Integer(r) if type(r) is int else r

    class Integer(int):
        __slots__ = ()

        def __new__(cls, x=0, base=0):
            # (Sage's conversion: int() truncated 3.5 and 1/2, and refused '0x1f')
            return int.__new__(cls, sa._int_value(x, base))

        def __repr__(self):
            return int.__repr__(self)

        numerator = property(lambda n: _CallableInt(n))
        denominator = property(lambda n: _CallableInt(1))

        def __truediv__(self, other):
            if isinstance(other, int):
                return sa._QQ(int(self), int(other))
            return NotImplemented

        def __rtruediv__(self, other):
            if isinstance(other, int):
                return sa._QQ(int(other), int(self))
            return NotImplemented

        def __invert__(self):
            # (Sage's ~n is the inverse 1/n, not Python's bitwise complement)
            return sa._intdiv(1, int(self))

        def __pow__(self, other, mod=None):
            if mod is None and isinstance(other, int) and other < 0:
                return sa._QQ(1, int(self) ** -int(other))
            r = int.__pow__(self, other, mod)
            return wrap(r) if r is not NotImplemented else r

    for op in ("add", "sub", "mul", "floordiv", "mod", "lshift", "rshift", "and", "or", "xor"):
        for name in ("__%s__" % op, "__r%s__" % op):
            def f(a, b, _g=getattr(int, name)):
                r = _g(a, b)
                return wrap(r) if r is not NotImplemented else r
            f.__name__ = name
            setattr(Integer, name, f)
    # 0 < x is the relation 0 < x (not x > 0), as in Sage; a p-adic is
    # asked with the integer first, as Sage answers by the operand order
    # at unequal precisions
    import operator
    for name in ("__lt__", "__le__", "__gt__", "__ge__"):
        def c(a, b, _g=getattr(int, name), _n=name, _op=getattr(operator, name)):
            v = sa._scalar_cmp_left(a, b)
            if v is not None:
                return _op(v, 0)
            r = _g(a, b)
            if r is NotImplemented and type(b).__name__ == "Expression":
                from _sage_expr import _expr
                return getattr(_expr(int(a)), _n)(b)
            return r
        c.__name__ = name
        setattr(Integer, name, c)
    for name in ("__neg__", "__pos__", "__abs__"):
        def g(a, _g=getattr(int, name)):
            return Integer(_g(a))
        g.__name__ = name
        setattr(Integer, name, g)

    @functools.wraps(methods["str"])
    def int_str(n, base=10):
        return methods["str"](int(n), base)

    def method(f):
        @functools.wraps(f)
        def m(self, *a, **k):
            return wrap(f(int(self), *a, **k))
        return m

    for name, f in methods.items():
        if name == "str":
            continue
        setattr(Integer, name, method(f))
    Integer.str = int_str
    Integer.__module__ = "sagebrush.sage"
    Integer.__qualname__ = Integer.__name__ = "Integer"
    return Integer



# ---------------------------------------------------------------- proof flags

def _make_proof():
    """Sage's global proof flags (sage.structure.proof.all): whether
    results must be proven or may rely on unproven (if overwhelmingly
    likely) steps.  sagebrush consults proof.polynomial() for Groebner
    bases over QQ: without it, the basis of one F4 run over QQ whose
    matrices are reconstructed from their images modulo primes, skipping
    the final exact check.

        sage: proof.polynomial()
        True
        sage: sorted(proof.all().items())
        [('arithmetic', True), ('elliptic_curve', True), ('linear_algebra', True), ('number_field', True), ('other', True), ('polynomial', True)]
        sage: proof.polynomial(False)
        sage: proof.polynomial(), proof.arithmetic()
        (False, True)
        sage: proof.polynomial(True)
        sage: with proof.WithProof('polynomial', False):
        ....:     proof.polynomial()
        False
        sage: proof.polynomial()
        True
    """
    import types as _types
    m = _types.ModuleType("sage.structure.proof.all", _make_proof.__doc__)
    flags = {k: True for k in ("arithmetic", "elliptic_curve", "linear_algebra", "number_field", "polynomial", "other")}

    def flag(name):
        def f(t=None):
            if t is None:
                return flags[name]
            flags[name] = bool(t)
        f.__name__ = f.__qualname__ = name
        f.__doc__ = "Whether %s results must be proven (default True); with an argument, set it." % name.replace("_", " ")
        return f

    for k in flags:
        if k != "other":
            setattr(m, k, flag(k))

    def all(t=None):
        if t is None:
            return dict(flags)
        for k in flags:
            flags[k] = bool(t)
    m.all = all

    class WithProof:
        """A context in which the proof flag `subsystem` is `t`."""

        def __init__(self, subsystem, t):
            self._s, self._t = subsystem, bool(t)

        def __enter__(self):
            self._old = flags[self._s]
            flags[self._s] = self._t

        def __exit__(self, *exc):
            flags[self._s] = self._old
    m.WithProof = WithProof
    m._flags = flags
    import sys as _sys
    _sys.modules.setdefault("sage.structure.proof.all", m)
    return m


proof = _make_proof()
