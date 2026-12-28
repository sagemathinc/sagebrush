"""Numerical images of elements of absolute number fields.

rewritten from public sources: Sage 10.10 printed answers, Lang, Algebra V §§1–2, IEEE 754-2019 §§4.3, 5.4.
"""


def meeting_field(K, B):
    """Common numerical field for K and B, or None without an embedding."""
    from _sage_nf import _nf_embedded
    from _sage_nf_more import _nf_real
    if not _nf_embedded(K):
        return None
    if _nf_real(K) or B is complex:
        return B
    from sage_all import RDF, CDF, ComplexField
    if B is float or B is RDF or B is CDF:
        return CDF
    return ComplexField(B.precision())


def _target(K, B):
    P = meeting_field(K, B)
    if P is None:
        raise TypeError("a numerical image requires an embedding of the number field")
    return P


def _native(value, scalar, P):
    if type(scalar) is complex:
        return complex(value)
    if type(scalar) is float:
        from sage_all import RDF
        if P is RDF:
            return float(value)
    return value


def power(a, e):
    from _sage_matrix import _inexact_parent
    from _sage_nf_more import _algebraic
    from _sage_qqbar import _complex_like, _exact_of_inexact, _round_power
    from sage_all import RDF, CDF, ComplexField
    B = _inexact_parent(e)
    z = _exact_of_inexact(e)
    real = not _complex_like(e)
    if real and z is not False and z._q().denominator == 1:
        if not z:
            return a._K(1)
        raise NotImplementedError("use an exact integer for an integral real exponent")
    P = _target(a._K, B)
    x = _algebraic(a)
    if not x and z is not False:
        if z.real() < 0:
            raise ZeroDivisionError("zero cannot be raised to a power with negative real part")
        if z and not z.real():
            raise ValueError("zero to a nonzero imaginary power is undefined")
        return _native(P(0 if z else 1), e, P)
    if z is False or not z._is_rational():
        return _native(P(x) ** P(e), e, P)
    q = z._q()
    if q.denominator != 1 and real and P is B and x.real() < 0:
        if type(e) is float:
            return complex(_round_power(x, q, CDF))
        if B is RDF:
            raise ValueError("a fractional real double power requires a nonnegative base")
        P = ComplexField(B.precision())
    if type(e) is complex:
        # (Python's complex power, as Sage: past the doubles its OverflowError)
        from _sage_qqbar import _python_complex
        return _python_complex(_round_power(x, q, P))
    return _native(_round_power(x, q, P), e, P)


def interval_map(K):
    """A real quadratic also admits the larger root by default."""
    from _sage_nf import _nf_embedded, _cyclo_order
    from _sage_nf_more import _nf_real
    if K._n == 2:
        return K._f[1] ** 2 > 4 * K._f[0]
    return not _cyclo_order(K) and _nf_embedded(K) and _nf_real(K)


def interval_place(K):
    """A place for mixed operations, including a default real quadratic place."""
    from _sage_nf import _cyclo_order, _nf_embedded
    return _cyclo_order(K) not in (1, 2) and (_nf_embedded(K) or interval_map(K))


def interval_value(x):
    from _sage_nf import _nf_embedded
    from _sage_nf_more import _algebraic, _quadratic_parts
    if x._is_rational():
        return x._rational_()
    if not interval_map(x._K):
        if _nf_embedded(x._K) and _algebraic(x)._is_real():
            return _algebraic(x)  # (w + 1/w, for a root of unity w)
        if x._K._n == 2:
            raise ValueError("an imaginary quadratic element has no real interval")
        raise TypeError("a real embedding is required for this interval")
    if _nf_embedded(x._K):
        return _algebraic(x)
    from sage_all import AA
    p, q, d = _quadratic_parts(x)
    return AA(p) + AA(q) * AA(d).sqrt()


def evaluate(f, x, P):
    """f(x) in P, for a polynomial and an argument of which one is over a number field: the coefficients or the argument
    are rounded once, then the operations are P's."""
    from _sage_nf import NumberFieldElement
    from _sage_nf_more import _algebraic
    from _sage_rpoly import PolynomialRing_inexact
    if isinstance(x, NumberFieldElement):
        return f(P(_algebraic(x)))
    g = PolynomialRing_inexact(P, f.variable_name())([_algebraic(c) for c in f._c])
    return _native(g(P(x)), x, P)
