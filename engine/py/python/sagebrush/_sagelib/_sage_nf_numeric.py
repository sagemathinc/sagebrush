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
    """a^e for an inexact exponent e: the power of a's image in AA (in QQbar where its field is not real).

    EXAMPLES::

        sage: K.<a> = QuadraticField(2); L.<i> = QuadraticField(-1)
        sage: a^RR(1.5), i^RealField(20)(1.5), a^RDF(0.5), K(4)^float(0.5), a^RR(0)
        (1.68179283050743, -0.70711 + 0.70711*I, 1.189207115002721, 2.0, 1)
    """
    from _sage_nf_more import _algebraic, _nf_real
    from _sage_matrix import _inexact_parent
    from _sage_qqbar import _complex_like, _exact_of_inexact
    from sage_all import AA, QQbar
    n = e
    if type(e).__module__ == "numpy":
        n = complex(e) if type(e).__name__.startswith("complex") else float(e)
    z = _exact_of_inexact(n)
    if not _complex_like(n) and z is not False and z._q().denominator == 1:
        if not z:
            return a._K(1)
        raise NotImplementedError("use an exact integer for an integral real exponent")
    _target(a._K, _inexact_parent(n))
    return (AA if _nf_real(a._K) else QQbar)(_algebraic(a))._inexact_pow(e)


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
