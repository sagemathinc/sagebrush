"""Ranges and the [1,2,..,n] notation of Sage mode for all numbers but ints, loaded on first use: how many numbers
a range has, which parent they get, and the errors.

Rewritten from public sources: Sage 10.10's Reference Manual ("Ranges and the [1,2,..,n] notation"), Sage's printed
answers, and elementary counting."""

import math as _m
from fractions import Fraction as _Fraction

from _sage_lang import RealNumber, _common, _is_inexact, _same, _sums, _zero

_NOT_COUNTED = ("RealInterval", "ComplexInterval", "RealBall", "ComplexBall", "Decimal")
_POLYNOMIALS = ("Polynomial", "MPolynomial", "_TowerPolynomial")
_DEFAULT_TOLERANCE = _Fraction(1, 10**5)
_ENDLESS = "cannot convert float infinity to integer"
_UNKNOWN = "cannot convert float NaN to integer"
_NOT_REAL = "floor is not defined for complex quadratic number field"


def _boundless(v):
    """Whether v is oo or -oo.  (An infinity of RR, RDF or float is a number like any other of its kind.)"""
    return type(v).__name__ == "Expression" and str(v) in ("+Infinity", "-Infinity")


def _poly(v):
    return type(v).__name__.startswith(_POLYNOMIALS)


# kinds whose sums with an int are known: r, d floating-point, q rational, x polynomials, s symbolic
_KNOWN = {"RealNumber": "r", "_RealLiteral": "r", "float": "d", "Rational": "q", "Polynomial": "x", "Expression": "s"}
_NUMBERS = (*_KNOWN, "int", "AlgebraicReal")
_EPS = 2.0**-50


def _near(v, deep=9):
    """(x, u) with |v - x| <= u, for a symbolic v made of rationals, pi and e by sums, products and powers of positive
    numbers with a rational exponent; None for others and for deeply nested ones.  Every operation of doubles counts with
    4 times its rounding."""
    s = str(v)
    if s == "pi" or s == "e":                           # (they may be names of variables)
        return None if v.variables() else (_m.pi, _EPS * 4) if s == "pi" else (_m.e, _EPS * 4)
    try:
        c = v.pyobject()
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        c = None
    try:
        if c is not None:
            if type(c) is not int and type(c).__name__ != "Rational":
                return None
            x, u = float(c), 0.0
            u = abs(x) * _EPS
        else:
            op = getattr(v.operator(), "__name__", "")
            if not op.startswith(("add", "mul", "pow")):
                return None
            parts = v.operands()
            near = []
            for w in parts:
                w = _near(w, deep - 1) if deep else None
                if w is None:
                    return None
                near.append(w)
            if op[0] == "a":
                x = sum(y for y, _ in near)
                u = sum(t + abs(y) * _EPS * len(near) for y, t in near)
            elif op[0] == "m":
                x, u = 1.0, 0.0
                for y, t in near:
                    x, u = x * y, (abs(x) * t + abs(y) * u + u * t) * 1.001 + abs(x * y) * _EPS
            else:
                if len(near) != 2:
                    return None
                (y, t), (z, _) = near
                c = parts[1].pyobject()                 # (TypeError: no number)
                if y <= 0 or t > y * 1e-6 or abs(z) > 100:
                    return None
                x = y**z                                # (z is rounded: the logarithm of y counts)
                u = x * ((t / y * 1.001 + _EPS) * (abs(z) + 1) + abs(z * _m.log(y)) * _EPS) * 1.1
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        return None
    return (x, u) if x == 0 == u or 1e-200 < abs(x) < 1e200 else None


def _count(q, u):
    """_place for a q known to u with the tolerance 1/100000; None at its border, or if q is large."""
    if not -1e9 < q < 1e9:
        return None
    k = _m.floor(q + 0.5)
    f = abs(q - k)                                      # (exact for |q| >= 1/2, and for k = 0)
    if abs(f - 1e-5) <= u + 1e-12:
        return None
    if f < 1e-5:
        return (k, True) if k >= 0 else (0, False)
    return max(0, _m.floor(q) + 1), False


def _part_at_once(start, end, step, tolerance):
    """_part for three numbers of a kind known well, None where more is to be asked."""
    kind = _KNOWN.get(type(step).__name__) if type(step) is not int else "q"
    if kind is None or kind == "x":
        return None
    for v in (start, end):
        if (_KNOWN.get(type(v).__name__) if type(v) is not int else "q") != kind:
            return None
    if kind == "q":
        (a, b), (c, d), (n, m) = (v.as_integer_ratio() for v in (start, end, step))
        n, m = (c * b - a * d) * m, b * d * n
        if not m:
            return None
        k = n // m
        return (0, False) if k < 0 else (k, True) if k * m == n else (k + 1, False)
    if type(tolerance) is not float or tolerance != 1e-5:
        return None
    if kind == "s":
        a, e, s = _near(start), _near(end), _near(step)
        if not (a and e and s) or abs(s[0]) <= 1e6 * s[1]:
            return None
        x = abs(s[0])
        q = (e[0] - a[0]) / s[0]
        return _count(q, ((a[1] + e[1] + (abs(a[0]) + abs(e[0])) * _EPS) / x + abs(q) * (s[1] / x + _EPS)) * 1.1)
    if step == 0:
        return None
    q = float((end - start) / step)
    return _count(q, 0.0)


def _symbolic(vals):
    return any(type(v).__name__ == "Expression" and not _boundless(v) for v in vals)


def _parts(v):
    """(a, b) if v is a symbolic a + b*i with numbers a, b, else None."""
    if type(v).__name__ != "Expression" or v.variables():
        return None
    try:
        return v.real_part().pyobject(), v.imag_part().pyobject()
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        return None


def _imaginary(v):
    """_parts(v) if b != 0: such a number counts as one of QQ(i) or of a complex field, as it is no symbol in Sage."""
    ab = _parts(v) if type(v).__name__ == "Expression" and "I" in str(v) else None
    return ab if ab and ab[1] != 0 else None


def _floating(v):
    """(complex, bits, double) for a floating-point number, double for float, RDF and CDF; None for other values."""
    kind = type(v).__name__
    if kind in ("ComplexNumberMP", "RealNumberMP"):
        return kind[0] == "C", v.parent().precision(), False
    if kind in ("ComplexNumber", "ComplexDoubleElement"):
        return True, 53, kind != "ComplexNumber"
    return (False, 53, not isinstance(v, RealNumber)) if isinstance(v, float) or kind == "RealDoubleElement" else None


def _joined(a, b):
    """The format of two kinds together: the lower precision counts, of two like ones the first.  "I" is a number of
    QQ(i), "R" an exact irrational real one, "Q" one of QQbar."""
    if a is None or a == b:
        return b
    exact = [k for k in (a, b) if type(k) is str]
    if len(exact) == 2:
        if "Q" not in exact:
            raise TypeError("no common parent of a real and an imaginary number")
        return "Q"
    if exact:
        k = b if type(a) is str else a
        return k if exact == ["R"] else (True,) + k[1:]
    if a[0] == b[0]:
        return b if b[1] < a[1] else a
    c, x = (a, b) if a[0] else (b, a)
    return (True, x[1], False) if x[1] < c[1] else c


def _beside_polynomials(vals, symbol, i):
    """Whether a symbol, or I (i) where the ring is one over polynomials, takes polynomials among vals into SR."""
    rings = [v.parent() for v in vals if _poly(v)
             and (symbol or i and type(v).__name__ == "_TowerPolynomial")]
    return bool(rings) and not any(P.characteristic() for P in rings)


def _in_complex_field(vals):
    """vals in the complex field, in QQbar, or beside polynomials in SR, as they have it in common; None where that is not
    the question."""
    pairs = [_imaginary(v) for v in vals]
    kinds = [_floating(v) for v in vals]
    import sage_all
    symbol = any(p is None and type(v).__name__ == "Expression" for v, p in zip(vals, pairs))
    if _beside_polynomials(vals, symbol, any(pairs)) or symbol and any(k and k[0] for k in kinds):
        try:
            return tuple(map(sage_all.SR, vals))
        except TypeError:                               # (of QQ['x,y']['t'] our SR takes no element)
            return None
    if symbol:
        return None
    has_i, known, late = any(pairs), None, []
    for v, p, k in zip(vals, pairs, kinds):
        kind = type(v).__name__
        if p:
            late += [(True,) + f[1:] for f in map(_floating, p) if f]
            k = "I"
        elif k is None:
            if kind == "AlgebraicNumber":
                k = "Q"
            elif kind == "AlgebraicReal":
                k = "R"
            elif has_i and (kind.startswith("NumberField") or "OrderElement" in kind):
                try:                                    # (by the field's embedding: a real one, a complex one or none)
                    k = "I" if complex(v.parent().gen() if hasattr(v.parent(), "gen") else v).imag else "R"
                except (TypeError, ValueError):
                    return None
            elif isinstance(v, (int, _Fraction)) and not kind.startswith("IntegerMod"):
                continue
            else:
                return None
        known = _joined(known, k)
    for k in late:                                      # (the format of 1.5 + I, unless the others have one as coarse)
        if type(known) is str or k[1] < known[1]:
            known = _joined(known, k)
    if known == "Q" and has_i:
        return tuple(map(sage_all.QQbar, vals))
    if type(known) is not tuple or not known[0]:
        return None
    F = sage_all.CDF if known[2] else sage_all.CC if known[1] == 53 else sage_all.ComplexField(known[1])
    return tuple(F(*p) if p else F(v) for v, p in zip(vals, pairs))


def _real(v):
    """Whether v is a number of a real kind, known by its sign beside oo."""
    kind = type(v).__name__
    if isinstance(v, str) or kind.startswith(("IntegerMod", "Complex", "Expression", "AlgebraicNumber") + _POLYNOMIALS):
        return False
    try:
        float(v)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        return isinstance(v, (int, _Fraction))
    return True


def _late(vals):
    """Whether oo and a real number both stand before the first value of another kind.  (Sage has turned the number into
    its sign then, and that has no place in SR.)"""
    far = [_boundless(v) for v in vals]
    if any(far):
        for i, v in enumerate(vals):
            if not far[i] and not _real(v):
                return any(far[:i]) and not all(far[:i])
    return False


def _not_beside_infinity():
    return NotImplementedError("a range to or from infinity with real numbers before symbolic or complex ones")


def _lifted(v):
    import sage_all
    try:
        return sage_all.SR(v)
    except NotImplementedError:                         # (AA(2).sqrt() stays as it is)
        return v


def _symbols_to_infinity(vals):
    """Beside oo: (vals, True) in SR if one of them has its place there, unlike a real number; (vals, False) if they are
    real, None if they have nothing in common with oo."""
    near = [v for v in vals if not _boundless(v)]
    if all(map(_real, near)):
        return vals, False
    try:
        if any(_zero(v) is None for v in near):
            return None
        if any(map(_imaginary, near)) and not _symbolic([v for v in near if not _imaginary(v)]):
            _in_complex_field(near)                     # (TypeError for I beside AA)
        return tuple(v if _boundless(v) else _lifted(v) for v in vals), True
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        return None


def _settled(v, zero):
    """v in zero's parent.  (Of RR and RDF the first one counts, so v + zero may still be in v's own.)"""
    P = getattr(zero, "parent", None)
    return v if type(zero) is int or not callable(P) or _same(v, zero) else P()(v)


def _not_written(vals):
    """Whether a symbol stands beside an algebraic number, which our SR can't hold in general."""
    return _symbolic(vals) and any(type(v).__name__.startswith("Algebraic") for v in vals)


def _at_once(vals):
    """_together(vals) for ints beside numbers of one kind that is known well, None where more is to be asked."""
    first = kind = None
    for v in vals:
        if type(v) is not int:
            k = _KNOWN.get(type(v).__name__)
            if k is None or k != (kind or k):
                return None
            if k == "x" and kind and not _same(first, v) or k == "s" and not _near(v):
                return None
            kind, first = k, v
    if kind is None:
        return tuple(vals)
    if all(type(v) is not int for v in vals):
        return tuple(vals)
    if kind == "s":
        import sage_all
        return tuple(sage_all.SR(v) if type(v) is int else v for v in vals)
    if kind == "x":
        zero = 0
        for v in vals:
            if type(v) is not int:
                zero = zero + (v - v)
    else:
        zero = first - first
        if zero != zero:                                # (inf - inf)
            return None
    try:
        return tuple(v + zero if type(v) is int else v for v in vals)
    except ArithmeticError:                             # (10^400 + 0.0)
        return None


def _together(vals):
    """(vals in one parent, True), or (vals, False) if they have none.  oo is left as it is, and so are bools alone."""
    quick = _at_once(vals)
    if quick is not None:
        return quick, True
    if all(type(v) is bool for v in vals):
        return tuple(vals), True
    vals = tuple(int(v) if type(v) is bool else v for v in vals)
    far = [_boundless(v) for v in vals]
    near = [v for v, f in zip(vals, far) if not f]
    if not near:
        return vals, True
    if any(_zero(v) is None for v in near):
        return vals, False
    try:
        there = None if any(far) else _in_complex_field(near)
        if there:
            return there, True
        convert = _common(near)
        zero = convert(0)
        if type(zero).__name__.startswith("Algebraic"):     # (1 + (sqrt(2) - sqrt(2)) is 1, but isn't written so)
            plain = zero.parent()
            near = [plain(v) if isinstance(v, (int, _Fraction)) else _settled(convert(v), zero) for v in near]
        else:
            near = [_settled(convert(v), zero) for v in near]
    except NotImplementedError:
        return vals, False
    except (TypeError, ValueError, ArithmeticError):
        return vals, False
    near = iter(near)
    return tuple(v if f else next(near) for v, f in zip(vals, far)), True


def _counted(vals):
    """For srange: vals converted, or as they are if they have no common parent; None for ints."""
    for v in vals:
        if type(v) is not int:
            break
    else:
        return None
    quick = _at_once(vals)
    if quick is not None:
        return quick
    if any(map(_boundless, vals)):
        lifted = _symbols_to_infinity(vals)
        if lifted and lifted[1]:
            if _late(vals):
                raise _not_beside_infinity()
            return lifted[0]
        if lifted:
            _beside_infinity(*vals)
    return _together(vals)[0]


def _ratio(r):
    """An int or a rational number as a Fraction (numerator is a method of some of them)."""
    n, d = r.numerator, r.denominator
    return _Fraction(int(n() if callable(n) else n), int(d() if callable(d) else d))


def _endless(*vals):
    """The error where one of vals is NaN or infinite and no number of steps comes out."""
    for v in vals:
        if isinstance(v, RealNumber) or type(v).__name__ == "RealNumberMP" and v.parent().precision() <= 53:
            return ValueError("Calling ceil() on infinity or NaN")
    return ValueError(_UNKNOWN) if any(_m.isnan(float(v)) for v in vals) else OverflowError(_ENDLESS)


def _binary(x):
    """The exact value of a real floating-point number."""
    if not x - x == 0:
        raise _endless(x)
    if isinstance(x, float) or type(x).__name__ == "RealDoubleElement":
        y = float(x)
        if not _m.isinf(y) and (y or x == 0):           # (RR has larger and smaller numbers than the doubles)
            return _Fraction(*y.as_integer_ratio())
    return _ratio(x.exact_rational())


def _allowance(tolerance, q):
    """The tolerance as a Fraction: its exact value; for 1e-5, a double, what its digits say, 1/100000, and for a number of
    RR or RDF the larger of the two.  (q is for the error only.)"""
    if type(tolerance) is float and tolerance == 1e-5:
        return _DEFAULT_TOLERANCE
    kind = type(tolerance).__name__
    if not isinstance(tolerance, float) and kind != "RealDoubleElement":
        if isinstance(tolerance, str) or kind.startswith(_NOT_COUNTED + ("IntegerMod",)):
            raise TypeError("the tolerance must be a number")
        if isinstance(tolerance, (int, _Fraction)):
            return _ratio(tolerance)
        if _boundless(tolerance):
            raise OverflowError(_ENDLESS)
        if kind != "RealNumberMP":
            tolerance = float(tolerance)
    if not tolerance - tolerance == 0:
        raise _endless(tolerance, q)
    if kind == "RealNumberMP":
        return _binary(tolerance)
    t, x = float(tolerance), None if type(tolerance) is float else _binary(tolerance)
    if t < 0:                                           # (see _place: rounded once, after the subtraction)
        return x if x is not None else _Fraction(*t.as_integer_ratio())
    return x if _m.isinf(t) or x and not t else _Fraction(repr(t)) if x is None else max(x, _Fraction(repr(t)))


def _rounded(q, bits):
    """The Fraction q rounded to a floating-point number of that precision, half to even."""
    if not q:
        return q
    shift = bits - abs(q.numerator).bit_length() + q.denominator.bit_length()
    if abs(q) * _Fraction(2) ** shift >= 2**bits:
        shift -= 1
    unit = _Fraction(2) ** shift
    return round(q * unit) / unit


def _place(q, tol, bits=53):
    """(n, hit) for the rational q = (end - start)/step: n numbers of the range lie before the end, and hit says
    whether number n is the end, that is, whether an integer n >= 0 lies within tol of q (the least such one).
    With tol < 0 nothing is hit, and the numbers are those with an index below q - tol, some of them past the end; that is
    a difference of numbers of so many bits, as Sage's: 0.9 + 0.1 is 1, and 1 isn't below it."""
    if tol < 0:
        return max(0, _m.ceil(_rounded(_rounded(q, bits) - _rounded(tol, bits), bits))), False
    k = _m.ceil(q - tol)
    if k <= q + tol:
        return (k, True) if k >= 0 else (0, False)
    return max(0, _m.floor(q) + 1), False


def _cancelled(q):
    """The number that a symbolic q with variables is after all: (3x - 3)/(x - 1) is 3; an irrational one only if no sum
    is cancelled, (pi*x - x)/x.  Otherwise an error."""
    import sage_all
    ab = _parts(q)
    if ab and abs(ab[1]) <= abs(ab[0]) * _EPS:          # (3.5/1.5 in CDF has a small i in our SR)
        return ab[0]
    if not q.variables() or not q.denominator().variables():
        raise TypeError("unable to simplify to float approximation")
    k = q.simplify_rational()
    if getattr(q.denominator().operator(), "__name__", "").startswith("add"):
        return sage_all.QQ(k)
    if k.variables():                                   # (term by term: (3*sqrt(2)*x - x)/x)
        k = q.expand()
    return sage_all.QQ(k) if k.variables() else k


def _bits(*numbers):
    """The least precision among the floating-point numbers; 53 if there are none."""
    of = [x.parent().precision() if hasattr(x, "exact_rational") else 53
          for x in numbers if isinstance(x, float) or type(x).__name__ == "RealDoubleElement" or hasattr(x, "exact_rational")]
    return min(of, default=53)


def _place_symbolic(q, tol, bits):
    import sage_all
    try:
        return _place(_ratio(sage_all.QQ(q)), tol, bits)
    except (TypeError, ValueError, ArithmeticError):
        pass
    # an enclosure, until both its ends say the same.  They go on differing only if q is n - tol or n + tol in a form
    # not recognized; "within" includes that, so it is a hit.
    at = 64
    while at <= 4096:
        try:
            around = sage_all.RealIntervalField(at)(q)
            low, high = _place(_binary(around.lower()), tol, bits), _place(_binary(around.upper()), tol, bits)
        except (TypeError, ValueError, ArithmeticError, AttributeError, NotImplementedError):
            break
        if low == high:
            return low
        at *= 2
    else:
        return low if low[1] else high
    try:
        x = float(q)
    except TypeError:
        return _place_symbolic(_cancelled(q), tol, bits)
    return _place(_binary(x), tol, bits)


def _place_algebraic(q):
    if type(q).__name__ != "AlgebraicReal":             # (that has a floor in any case)
        import sage_all
        try:
            return _place(_ratio(sage_all.QQ(q)), 0)
        except (TypeError, ValueError, ArithmeticError):
            pass
    if type(q).__name__ == "AlgebraicNumber":
        from _sage_qqbar import AA
        q = AA(q)                                       # (ValueError if it isn't real)
    try:
        n = int(q.floor())
    except (AttributeError, TypeError):                 # (a field without a real embedding)
        if q.parent().degree() == 2:
            raise ValueError(_NOT_REAL) from None
        raise TypeError("ceil not uniquely defined since no real embedding is specified") from None
    if q == n:
        return (n, True) if n >= 0 else (0, False)
    return max(0, n + 1), False


def _constant(k):
    """The integer that the polynomial k is; TypeError, over AA and QQbar also ValueError, if it is none."""
    import sage_all
    if type(k).__name__ != "MPolynomial" and k.degree() > 0:
        raise TypeError("cannot convert nonconstant polynomial")
    while type(k).__name__ == "_TowerPolynomial":       # (constant in the last variable, perhaps not in the others)
        k = k[0]
    return int(sage_all.ZZ(k))


def _begun(d, step):
    """How many multiples of step are begun in d, both of ZZ['a,b']: the quotient of the coefficients at step's monomial,
    rounded up: 2 multiples of 3 in 5, 2 of 2b + 1 in 3b.  None if step has more than one monomial beside a constant."""
    if len([m for m in step.monomials() if not m.is_constant()]) > 1:
        return None
    lead, by, n = tuple(step.lm().exponents()[0]), int(step.lc()), 0
    for at, c in d.dict().items():
        at = tuple(at)
        if at == lead:
            n = -(-int(c) // by)
        elif -(-int(c) // by) and all(i >= j for i, j in zip(at, lead)):
            raise TypeError("cannot convert nonconstant polynomial")
    return max(0, n)


def _place_polynomial(d, step):
    """The multiple k*step that division with remainder in the ring finds in d is counted, k an integer: k numbers, and
    a hit if nothing remains.  In ZZ['t'] there is one number more if the coefficients at step's degree leave a remainder,
    in ZZ['a,b'] see _begun."""
    import sage_all
    P = d.parent()
    try:
        exact = P.is_exact()
    except NotImplementedError:
        exact = False
    except AttributeError:
        exact = "padic" not in type(d).__name__
    if not exact:
        raise TypeError("the steps of a range of polynomials with inexact coefficients can't be counted")
    if P.base_ring() is not sage_all.QQ:
        d / step                                        # (TypeError if the coefficients have divisors of zero)
    try:
        k = d // step
    except (ZeroDivisionError, NotImplementedError):
        raise TypeError("the steps of a range of these polynomials can't be counted") from None
    many = type(d).__name__ == "MPolynomial" and P.base_ring() is sage_all.ZZ
    if k * step == d:
        n = _constant(k)
        return (n, True) if n >= 0 else (0, False)
    if many and (n := _begun(d, step)) is not None:
        return n, False
    n = _constant(k)
    if n > 0 and type(d).__name__ == "Polynomial" and P.base_ring() is sage_all.ZZ:
        n += d[step.degree()] % step.leading_coefficient() != 0
    return max(0, n), False


def _place_fraction(q):
    """A quotient of polynomials: an integer, or TypeError."""
    if q.parent().characteristic():
        raise TypeError("the steps of a range in a function field over a finite field can't be counted")
    try:
        import sage_all
        n = int(sage_all.ZZ(q))
    except (ValueError, ArithmeticError, NotImplementedError):
        raise TypeError("the number of steps isn't an integer") from None
    return (n, True) if n >= 0 else (0, False)


def _place_of(q, tolerance):
    """_place for q of any kind; the tolerance is looked at for floating-point and symbolic q only."""
    kind = type(q).__name__
    if type(q) is complex or kind.startswith(_NOT_COUNTED) or "Series" in kind:
        raise TypeError("the steps of a range of %s can't be counted" % kind)
    if kind.startswith("IntegerMod"):                   # (first: it may be a kind of int)
        return int(q), True
    if isinstance(q, (int, _Fraction)) or kind in ("Integer", "Rational"):
        return _place(_ratio(q), 0)
    if type(tolerance) is int and (kind == "Expression" or kind.startswith("Complex")):
        float(tolerance)                                # (OverflowError)
    if kind.startswith("Complex"):
        r, i = q.real(), q.imag()
        if r != r and kind != "ComplexDoubleElement":
            raise ValueError(_UNKNOWN)
        if i != 0 or r - r != 0:
            raise TypeError("a range in the complex numbers needs a real number of steps")
        return _place_of(r, tolerance)
    if isinstance(q, float) or kind == "RealDoubleElement" or hasattr(q, "exact_rational"):
        return _place(_binary(q), _allowance(tolerance, q), _bits(q, tolerance))
    if kind == "Expression":
        return _place_symbolic(q, _allowance(tolerance, q), _bits(tolerance))
    if kind in ("AlgebraicReal", "AlgebraicNumber") or kind.startswith("NumberField") or "OrderElement" in kind:
        return _place_algebraic(q)
    if kind in ("FractionFieldElement", "MFraction"):
        return _place_fraction(q)
    q = float(q)
    return _place(_binary(q), _allowance(tolerance, q))


def _quotient(d, step):
    """d/step; of two vectors in one direction, their ratio."""
    if isinstance(d, int) and isinstance(step, int) and not type(d).__name__.startswith("IntegerMod"):
        return _Fraction(int(d), int(step))             # (int / int may round)
    if "Vector" not in type(d).__name__:
        try:
            return d / step
        except TypeError:
            if type(d).__name__ != "AlgebraicReal":
                raise
            import sage_all
            F = sage_all.RealField(200)                 # (our SR has no place for the quotient)
            return F(d) / F(step)
    pairs = list(zip(d, step))
    ratios = [_quotient(u, v) for u, v in pairs if v != 0]
    if len(d) != len(step) or any(r != ratios[0] for r in ratios) or any(v == 0 and u != 0 for u, v in pairs):
        raise ArithmeticError("the vectors of a range must have one direction")
    return ratios[0]


def _sign_error(text):
    import sage_all
    far = sage_all.oo
    try:
        far - far
    except ArithmeticError as e:                        # (its class, SignError)
        return type(e)(text)
    return ArithmeticError(text)


def _side(v):
    """1 or -1 for an infinite v, 0 for others."""
    if _boundless(v) or _is_inexact(v) and _real(v) and v == v and not v - v == 0:
        return 1 if float(v) > 0 else -1
    return 0


def _infinite_part(start, end, step):
    """_part where oo is one of the three and the step isn't 0: Sage's answers and kinds of errors.  With an infinite step
    between numbers there is no number before the end, and (end - start)/step = 0 hits it."""
    a, e, s = map(_side, (start, end, step))
    plain = all(_real(v) for v, i in zip((start, end, step), (a, e, s)) if not i)
    if a and a == e or s and (a or e):
        raise _sign_error("cannot add or multiply these infinities") if plain else RuntimeError("indeterminate infinity")
    if s:
        return 0, True
    if _poly(step):
        if step.degree() > 0:
            raise RuntimeError("the sign of the step is not known")
    elif not plain:
        if type(step).__name__ == "Expression" and step.variables():
            raise RuntimeError("the sign of the step is not known")
        try:
            float(step)
        except (TypeError, ValueError):
            raise TypeError("the step is no real number") from None
    if step != step:
        raise ValueError("step argument must not be zero")
    raise OverflowError(_ENDLESS)


def _gaussian(start, end, step, beside):
    """(end - start)/step for symbolic a + b*i with rational a, b: in Sage they are of QQ(i), and exact.  None if
    another number is there or among beside, those converted with them."""
    pairs = [_parts(v) if type(v).__name__ == "Expression" else (v, 0) for v in (start, end, step, *beside)]
    if not all(p and all(isinstance(c, (int, _Fraction)) and not type(c).__name__.startswith("IntegerMod") for c in p) for p in pairs):
        return None
    (a, b), (c, d), (u, v) = (map(_ratio, p) for p in pairs[:3])
    c, d, n = c - a, d - b, u * u + v * v
    if d * u != c * v:
        raise ValueError(_NOT_REAL)
    return (c * u + d * v) / n


def _parallel(start, end, d, step, prec):
    """Whether d = end - start and step have one direction but for rounding, as 0.3 + 6*I and 0.1 + 2*I: the cross product
    is no larger than what half a unit in the last place of each part of the operands and of each result makes of a 0.  (In
    a field of few bits that is much: the caller takes a hundredth of a step at most.)"""
    (a, b), (u, v), (x, y), (c, e) = ((z.real(), z.imag()) if "Complex" in type(z).__name__ else (z, 0) for z in (start, end, d, step))
    p, q = y * c, x * e
    return abs(p - q) * 2**prec < (abs(a) + abs(u)) * abs(e) + (abs(b) + abs(v)) * abs(c) + 3 * (abs(p) + abs(q))


def _part(start, end, step, tolerance, beside=()):
    """(n, hit) for one part, as _place gives it."""
    quick = _part_at_once(start, end, step, tolerance)
    if quick:
        return quick
    for v in (start, end, step):
        if type(v).__name__ not in _NUMBERS and _zero(v) is None and not _boundless(v):
            raise TypeError("a range needs numbers, not %s" % type(v).__name__)
    if not _boundless(step) and bool(step == _zero(step)):
        raise ValueError("step argument must not be zero")
    if any(map(_boundless, (start, end, step))):
        if any(type(v).__name__.startswith("IntegerMod") or _poly(v)
               and v.parent().characteristic() or "Vector" in type(v).__name__ for v in (start, end, step)):
            raise TypeError("the direction of the step is not known")
        return _infinite_part(start, end, step)
    has_i = any(map(_imaginary, (start, end, step)))
    if has_i and any(
            type(v).__name__.startswith(("AlgebraicReal", "NumberField", "RealInterval")) for v in (start, end, step)):
        raise TypeError("no common parent of a real and an imaginary number")
    try:
        q = _gaussian(start, end, step, beside) if has_i else None
        if q is not None:
            return _place(q, 0)
        d = end - start
        if _poly(d) or _poly(step):
            if not _same(d, step):                      # (srange with coerce=False)
                if _poly(d) and d.degree() > 0 and isinstance(step, (int, _Fraction)):
                    raise TypeError("cannot convert nonconstant polynomial")
                d, step = _together((d, step))[0]
            if _poly(d) and _same(d, step):
                return _place_polynomial(d, step)
        q = d if type(d).__name__ == "AlgebraicReal" and step == 1 else _quotient(d, step)
        if type(q).__name__ in ("ComplexNumber", "ComplexNumberMP", "_WideComplex") and 0 < abs(q.imag()) < 0.01 \
                and _parallel(start, end, d, step, q.parent().precision()):
            q = q.real()
    except NotImplementedError:
        if _not_written((start, end, step)):
            raise
        raise TypeError("the steps of a range of %s can't be counted" % type(start).__name__) from None
    return _place_of(q, tolerance)


def _unending(x, step):
    while True:
        yield x
        x = x + step


def _run(start, end, step, n, last, room):
    """n numbers from start on, then the end if last."""
    if room is not None:
        room.take(n + last, start)
    if type(start) is type(end) is type(step) is int:
        return range(start, start + (n + last) * step, step)
    return _sums(start, step, n, (end,) if last else ())


def _beside_infinity(start, end, step):
    """Beside oo Sage knows only the signs of real numbers: the errors of a part between two, if nothing is symbolic."""
    if _side(start) or _side(end) or start == 0 and end == 0:
        return
    if start != 0 and end != 0 and bool(start > 0) == bool(end > 0):
        raise _sign_error("cannot add positive finite value to negative finite value")
    if not _side(step):
        raise TypeError("the steps of a range can't be counted beside an infinity")


def _pieces(args, step, room):
    """What ellipsis_range(*args, step=step) consists of, piece by piece in order; room is None for the iterator."""
    places = [i for i, v in enumerate(args) if v is Ellipsis]
    values = [v for v in args if v is not Ellipsis]
    first = places[0] if places else None
    if first == 0:
        raise IndexError("a range can't begin with an ellipsis")
    at, computed = None if first is None else first - 1, False
    if step is None:
        values = [int(v) if type(v) is bool else v for v in values]
        if first is not None and first > 1:             # (the difference before the numbers are converted)
            at, computed, pair = first - 2, True, values[first - 2:first]
            if type(pair[0]) is not type(pair[1]) and _symbolic(pair):
                pair = _in_complex_field(pair) or pair          # (CC(2, 1) - I is 2.0 in CC)
            step = pair[1] - pair[0]
            if _parts(step) and all(map(_imaginary, pair)):
                step = _parts(step)[0] if not _imaginary(step) else step        # (I + 1 - I is 1, no symbol)
        elif first == 1:
            step = 1
    values = beside = tuple(values) if step is None else (*values, step)
    quick, one_parent, plain, late = _at_once(values), True, False, False
    far = quick is None and any(map(_boundless, values))
    if far:
        lifted = _symbols_to_infinity(values)
        plain = bool(lifted) and not lifted[1]
        one_parent = False
        if lifted:
            late = lifted[1] and _late(values)
            values, one_parent = lifted if lifted[1] else _together(values)
    elif quick is None:
        values, one_parent = _together(values)
    else:
        values = quick
    if step is not None:
        step = values[-1]
    values, beside = iter(values), beside if one_parent else ()     # (as they were given: 0*t is no number of QQ(i))
    args = [v if v is Ellipsis else next(values) for v in args]

    def given(some):
        if room is not None and some:
            room.take(len(some), some[0])
        return some

    if not places:
        yield given(args)
        return
    yield given(args[:at])
    start, again = args[at], False                      # again: start was the last number given
    second = args[first - 1] if computed else None
    for here, after in zip(places, places[1:] + [len(args)]):
        if here + 1 == len(args):
            if room is not None:
                raise IndexError("a list needs an end after its last ellipsis; (n..) is an endless iterator")
            if late and (_boundless(start) or _boundless(step)):
                raise _not_beside_infinity()
            if here == first and second is not None:    # (the second number as it was written)
                yield given([start])
                yield _unending(second, step)
            else:
                yield _unending(start + step if again else start, step)
            return
        if after == here + 1:
            raise TypeError("two ellipses with no number between them")
        end, by = args[here + 1], step
        if not one_parent:
            start, end, by = _together((start, end, by))[0]
        if far and any(map(_boundless, (start, end, by))):
            if late:
                raise _not_beside_infinity()
            if not plain and all(map(_boundless, (start, end, by))):
                raise RuntimeError("indeterminate infinity")
        n, hit = _part(start, end, by, 1e-5, beside)
        if plain:
            _beside_infinity(start, end, by)
        if not again:
            yield _run(start, end, by, n, hit, room)
        elif n > 0:
            yield _run(start + by, end, by, n - 1, hit, room)
        elif hit and not start == end:                  # (the part is the end alone, and that isn't given yet)
            yield given([end])
        more = args[here + 2:after]
        if after == len(args):
            yield given(more)
        elif more:
            yield given(more[:-1])
            start, again = more[-1], False
        else:
            start, again = end, hit
