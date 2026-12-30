"""Univariate polynomial rings over inexact fields: RR, RDF, CC, CDF, RealField(p)
and ComplexField(p) (1b stage 1).

A polynomial is a dense list of the field's own elements, so the rounding is the
field's.

rewritten from public sources: printed Sage answers.
"""

import operator as _operator
import sys as _sys
from _parents import polynomial_member as _member
from fractions import Fraction as _F
from math import gcd as _gcd
from functools import reduce as _reduce

import _parents


def _sa():
    import sage_all
    return sage_all


_FIELD_TYPES = ("_RealField", "RealField_", "RealDoubleField_", "ComplexField_", "ComplexDoubleField_")


def is_inexact_field(B):
    """Whether B is RR, RDF, CC, CDF, RealField(p) or ComplexField(p).

    EXAMPLES::

        sage: import _sage_rpoly
        sage: _sage_rpoly.is_inexact_field(RR), _sage_rpoly.is_inexact_field(CDF), _sage_rpoly.is_inexact_field(QQ)
        (True, True, False)
    """
    return type(B).__name__ in _FIELD_TYPES and hasattr(B, "prec")


def _info(B):
    """(double, complex, precision) of an inexact field."""
    n = type(B).__name__
    return (n in ("RealDoubleField_", "ComplexDoubleField_"), n.startswith("Complex"), int(B.prec()))


def _field(double, cplx, prec):
    sa = _sa()
    if double:
        return sa.CDF if cplx else sa.RDF
    import _sage_real
    return _sage_real.ComplexField(prec) if cplx else _sage_real.RealField(prec)


def _rounding(B):
    """The way B rounds: "RNDN", to the nearest, for all but RealField(p, rnd=...)."""
    return getattr(B, "_rnd", "RNDN")


def _scalar(c):
    """What kind of scalar c is: "exact" (an integer or a rational), "I" (the
    imaginary unit), (double, complex, precision) for an inexact number, else None."""
    if isinstance(c, (int, _F)) or type(c).__name__ in ("Integer", "Rational"):
        return "exact"
    if type(c) is float:
        # (a Python float meets as RDF, a Python complex as CDF)
        return (True, False, 53)
    if type(c) is complex:
        return (True, True, 53)
    if type(c).__name__ == "Expression":
        try:
            if c.is_numeric() and c == _sa().I:
                return "I"
        except Exception:
            pass
        return None
    try:
        P = c.parent()
    except Exception:
        return None
    return _info(P) if is_inexact_field(P) else None


def _inexact_parent(c):
    """The field of an inexact number c: RDF for a Python float and CDF for a Python complex,
    whose parents are Python's types; None for another number."""
    if type(c) in (float, complex):
        return _field(*_scalar(c))
    P = _sa().parent(c)
    return P if is_inexact_field(P) else None


def _coarser(A, B):
    """The real field where neither of the real fields A and B is the other's: at the
    coarser precision, to the nearest unless both round another way."""
    r, q = _rounding(A), _rounding(B)
    rnd = "RNDN" if "RNDN" in (r, q) else max(r, q, key=("RNDA", "RNDD", "RNDU", "RNDZ").index)
    return _sa().RealField(min(_info(A)[2], _info(B)[2]), rnd=rnd)


def _meet_scalar(B, s, P=None):
    """The base field of B[t] times (plus, ...) a scalar of P, of kind s, as Sage.

    A field that rounds down, up, to zero or away from zero keeps its rounding, also
    at the precision of a coarser number that rounds one of these ways::

        sage: t = RealField(30, rnd='RNDD')['t'].gen(); (t*RR(1)).base_ring(), t + 1/3 + RDF(1/3)
        (Real Field with 30 bits of precision and rounding RNDD, t + 0.66666666)
        sage: (RealField(53, rnd='RNDU')['t'].gen()*RealField(30, rnd='RNDD')(1)).base_ring()
        Real Field with 30 bits of precision and rounding RNDU
    """
    if s == "exact":
        return B
    d, c, p = _info(B)
    if s == "I":
        return _field(d, True, p)
    sd, sc, sp = s
    cplx = c or sc
    if cplx == c and sp >= p and _rounding(B) != "RNDN":
        return B
    if sp < p:
        return _field(False, True, sp) if cplx else _coarser(B, P)
    if d and not c and sc and not sd:
        # (RDF[t] with an element of CC is over CC)
        return _field(False, True, p)
    return B if cplx == c else _field(d, cplx, p)


_SAGE_CLASSES = ("sage.rings.polynomial.polynomial_real_mpfr_dense.PolynomialRealDense", "PolynomialRing_field_with_category.element_class",
                 "sage.rings.polynomial.polynomial_integer_dense_flint.Polynomial_integer_dense_flint",
                 "sage.rings.polynomial.polynomial_rational_flint.Polynomial_rational_flint")


def _sage_class(p):
    """The class Sage names for p when it refuses p / q: a polynomial over an inexact
    field, ZZ or QQ, or a Python complex; None for anything else."""
    if type(p) is complex:
        return "complex"
    if isinstance(p, PolynomialInexact):
        d, c, _ = _info(p._ring._base)
        # (dense RR and RealField(p) polynomials are Sage's MPFR class; sparse ones, RDF, CC, CDF and ComplexField(p) the generic one)
        return _SAGE_CLASSES[0] if not d and not c and not p._ring._sparse else _SAGE_CLASSES[1]
    if type(p).__name__ == "Polynomial":
        S = _sa()
        B = p.base_ring()
        if B is S.ZZ:
            return _SAGE_CLASSES[2]
        if B is S.QQ:
            return _SAGE_CLASSES[3]
    return None


def _refuse_types(a, b):
    """Raise Sage's TypeError for a / b when both classes are known."""
    ca, cb = _sage_class(a), _sage_class(b)
    if ca is not None and cb is not None:
        raise TypeError("unsupported operand type(s) for /: '%s' and '%s'" % (ca, cb))


# Sage's polynomial classes over Zmod(n) and the finite fields, which it names when it
# refuses p / q (probed: GF(2) and Zmod(2); prime fields and Zmod(n) below 2^64; prime
# fields and Zmod(p) from 2^64; composite Zmod(n) from 2^64; GF(p^k) for k >= 2)
_FF_CLASSES = ("sage.rings.polynomial.polynomial_gf2x.Polynomial_GF2X", "sage.rings.polynomial.polynomial_zmod_flint.Polynomial_zmod_flint",
               "sage.rings.polynomial.polynomial_modn_dense_ntl.Polynomial_dense_mod_p",
               "sage.rings.polynomial.polynomial_modn_dense_ntl.Polynomial_dense_modn_ntl_ZZ",
               "sage.rings.polynomial.polynomial_zz_pex.Polynomial_ZZ_pEX")


def _foreign(x):
    """(is_polynomial, base) for a polynomial over, or an element of, Zmod(n), a finite
    field or a number field; None for anything else."""
    ff, nfp, nf = _sys.modules.get("_sage_ff"), _sys.modules.get("_sage_nfpoly"), _sys.modules.get("_sage_nf")
    if ff is not None:
        if isinstance(x, ff.Polynomial_ff):
            return True, x.base_ring()
        if isinstance(x, (ff.IntegerMod, ff.FiniteFieldElement)):
            return False, x.parent()
    if nfp is not None and isinstance(x, nfp.Polynomial_nf):
        return True, x.base_ring()
    if nf is not None and isinstance(x, nf.NumberFieldElement):
        return False, x.parent()
    return None


def _number_field(B):
    nf = _sys.modules.get("_sage_nf")
    return nf is not None and isinstance(B, nf.NumberField_absolute)


def _embedded(B):
    """Whether B is a number field with an embedding (QuadraticField(2), a cyclotomic
    field): Sage computes with those and RR, CC, ..."""
    return _number_field(B) and getattr(B, "_emb", None) is not None


def _embedded_beside(B, F):
    """Whether numbers of the number field B have a place beside the inexact field F. An
    embedding into the complex numbers with a real image has none beside a real field."""
    if not _embedded(B):
        return False
    if _info(F)[1] or B._real_embedding():
        return True
    return not B._chosen_root()._is_real()


def _place_beside(B, F):
    """The field where numbers of the number field B meet those of the inexact field F, by B's
    embedding: F, or the complex numbers of F's precision when the embedding is not a real one;
    None where the two do not meet. Arithmetic, evaluation and substitution all ask here, so
    that one refuses what the others refuse.

    EXAMPLES::

        sage: from _sage_rpoly import _place_beside
        sage: x = polygen(QQ, 'x'); K = NumberField(x^2 - 3, 'a', embedding=CC(1.73))
        sage: _place_beside(QuadraticField(3), RDF), _place_beside(QuadraticField(-1), RR), _place_beside(K, RR), _place_beside(K, CC)
        (Real Double Field, Complex Field with 53 bits of precision, None, Complex Field with 53 bits of precision)
    """
    if not _embedded_beside(B, F):
        return None
    if _info(F)[1] or B._real_embedding():
        return F
    from _sage_ffmat import _complexified
    return _complexified(F)


def apart(A, B):
    """Whether one of the rings A and B is an embedded number field and the other an inexact
    field, and the two do not meet."""
    return any(is_inexact_field(F) and _embedded(C) and _place_beside(C, F) is None for C, F in ((A, B), (B, A)))


def image(c, F):
    """The number of the inexact field F nearest to c, an element of an embedded number field
    (for a field that rounds down, up or to zero: rounded that way), for an F from _place_beside.
    Every coefficient that goes from a number field to an inexact field goes through here.

    EXAMPLES::

        sage: from _sage_rpoly import image
        sage: K.<w> = QuadraticField(2)
        sage: image(w, RR), image((w - 1)^50, RR), image(10^400*w, RDF)  # sagebrush only
        (1.41421356237310, 7.26466735693482e-20, +infinity)
    """
    try:
        return F(c) if c else F(0)
    except OverflowError:
        if not _info(F)[0]:
            raise
        # (RDF and CDF have infinities)
        return F(_field(False, _info(F)[1], 53)(c))


# Up to this many bits of the point's power an exact value costs less than the conversion of the
# coefficients (value_at).
_EXACT_VALUE_BITS = 1 << 16


def value_at(f, b):
    """f(b) for a polynomial f over an embedded number field K and an inexact number b (a Python
    float in RDF, a complex in CDF); None where K and b's field do not meet.

    The number b is a fraction with a power of 2 below, so that f(b) is computed in K (in K + K*I
    for a complex b) without rounding, and rounded once: no digits are lost where the terms cancel.
    Where the powers of b are too long for that, and for an infinity or a NaN, each coefficient is
    rounded, and Horner's rule goes from the leading one to the constant one.

    EXAMPLES::

        sage: from _sage_rpoly import value_at
        sage: K.<b> = NumberField(polygen(QQ)^3 - 2, embedding=1.26); y = K['y'].gen()
        sage: f = 10^20*y^2 - 10^20*y + 1
        sage: f(RR(1)), f(CDF(1)), f(RealField(20)(1)), f(1.0r)
        (1.00000000000000, 1.0, 1.0000, 1.0)
        sage: J.<j> = QuadraticField(-1); (J['z'].gen()^2 - j)(CC(1, 1)), (b*y + 1)(CC(0, 2))
        (1.00000000000000*I, 1.00000000000000 + 2.51984209978975*I)
    """
    K = f.base_ring()
    F = _place_beside(K, _inexact_parent(b))
    if F is None:
        return None
    v = _exact_value(f._c, K, _inexact_parent(b)(b))
    return PolynomialInexact(PolynomialRing_inexact(F, "t"), [image(c, F) for c in f._c])(b) if v is None else _rounded_sum(*v, F)


def _exact_value(cs, K, b):
    """(u, v) in K with u + v*I the value at the inexact number b of the polynomial with the
    coefficients cs in K; None where value_at does not compute it so."""
    x = []
    from _sage_real import _rr_big_mp
    for p in (b.real(), b.imag()) if _info(b.parent())[1] else (b,):
        if p.is_infinity() or p.is_NaN():
            return None
        if isinstance(p, float) and _rr_big_mp(p) is None:
            # (a double: m/2^-e)
            m, e = p.as_integer_ratio()
            e = 1 - e.bit_length()
        else:
            s, m, e = (int(k) for k in _field(False, False, _info(p.parent())[2])(p).sign_mantissa_exponent())
            m *= s
        k = (m & -m).bit_length() - 1 if m else -e
        x.append((m >> k, e + k))
    e = min(e for _, e in x)
    if (len(cs) - 1) * max(max(m.bit_length() + abs(k) for m, k in x), -e) > _EXACT_VALUE_BITS:
        return None
    # (b = (x + y*I)/q)
    q = 1 << max(-e, 0)
    x, y = [m << k + max(-e, 0) for m, k in x + [(0, 0)]][:2]
    # (each coordinate by itself: b is a number of QQ or QQ(I))
    out = [], []
    for k in range(K._n):
        a = [c._c[k] if type(c._c[k]) is _F else _F(c._c[k]) for c in cs]
        d = 1
        for c in a:
            d = d * c.denominator // _gcd(d, c.denominator)
        r = s = 0
        w = 1
        for c in reversed(a):
            c = c.numerator * (d // c.denominator) * w
            r, s = (r * x - s * y + c, r * y + s * x) if y else (r * x + c, s * x)
            w *= q
        w = d * w // q if a else 1
        out[0].append(_F(r, w))
        out[1].append(_F(s, w))
    return tuple(K._element_class(K, c) for c in out)


def _rounded_sum(u, v, F):
    """u + v*I in F, rounded once, for elements u and v of an embedded number field."""
    if not v:
        return image(u, F)
    K = u._K
    if K._real_embedding() or K._chosen_root()._is_real():
        return F(image(u, F).real(), image(v, F).real())
    # (a complex embedding mixes the parts: Re(u) - Im(v) and Im(u) + Re(v))
    d, _, p = _info(F)
    A, W = _field(d, False, p), p + 64
    if u._is_rational() and v._is_rational():
        return F(_nearest(_F(u._c[0]), A), _nearest(_F(v._c[0]), A))
    from _sage_nf import _more
    if K._n == 2:
        # (each part is a rational number and a rational multiple of one square root)
        from _sage_qqbar import _surd_near
        (a, b, D), (r, s, _) = _more()._quadratic_parts(u), _more()._quadratic_parts(v)
        return F(*(_nearest(_surd_near(_F(x), _F(y), -D, p), A) for x, y in ((a, -s), (r, b))))
    w = _cyclotomic_sum(u, v)
    if w is not None:
        # (each part by itself: CC(w) would go through doubles)
        rnd = lambda q: _nearest(q, A)
        return F(*map(rnd, _more()._algebraic(w, True)._rounded(rnd, p)))
    # (at a growing precision, until both ends of the interval of the error are rounded to the same number)
    exact = [None, None]
    while True:
        a, b = image(u, _field(False, True, W)), image(v, _field(False, True, W))
        r = [_nearest_sum(x, y, W, A, u, v) if q is None else _nearest(q, A)
             for x, y, q in ((a.real(), -b.imag(), exact[0]), (a.imag(), b.real(), exact[1]))]
        if None not in r:
            return F(*r)
        if W == p + 64:
            # (0 or a middle of two numbers is rational, and no precision tells it from the numbers beside it)
            from _sage_nf import QuadraticField
            i = _more()._embedded_image(QuadraticField(-1).gen(), K)
            if i is not None:
                # (u + v*I is an element of K)
                w = u + v * i
                exact = [_rational_real_part(w), _rational_real_part(-i * w)]
            else:
                # (most often a part is rational because Re(u) is and Im(v) = 0, or Re(v) is and Im(u) = 0)
                exact = [_rational_real_part(x) if _more()._algebraic(y, True)._is_real() else None for x, y in ((u, v), (v, u))]
        W *= 2


def _rational_real_part(x):
    """The real part of the element x of an embedded number field where that is a rational number, else None.

    Where Re(x) = m is rational, the conjugate 2m - x is a root of x's polynomial, and so is 2m - z for each root z:
    m is the mean of the roots.  And x - m is i times a real number just when its square is real and it isn't.

    EXAMPLES::

        sage: from _sage_rpoly import _rational_real_part
        sage: K.<a> = NumberField(polygen(QQ)^4 + 10*polygen(QQ)^2 + 1, embedding=CC(0, 3.1))
        sage: [_rational_real_part(x) for x in (a, a + 1/3, a^2, a^2 + a, K(5))]
        [0, 1/3, None, None, 5]
    """
    if x._is_rational():
        return _F(x._c[0])
    from _sage_nf import _more
    m = _F(x.trace()) / x._K._n
    y = x - _sa().QQ(m)
    if _more()._algebraic(y, True)._is_real() or not _more()._algebraic(y * y, True)._is_real():
        return None
    return m


def _cyclotomic_sum(u, v):
    """u + v*I for elements u and v of a cyclotomic field, in the least cyclotomic field with it and I;
    None for another field."""
    from _sage_nf import CyclotomicField, _cyclo_order, _more
    n = _cyclo_order(u._K)
    if n is None:
        return None
    m = 4 * n // _gcd(4, n)
    # (I is the power m/4 of the root of unity)
    terms = [(k * (m // n) + s, _F(a)) for s, x in ((0, u), (m // 4, v)) for k, a in enumerate(x._c) if a]
    L = u._K if m == n else CyclotomicField(m)
    return L._element_class(L, _more()._cyclo_fold([(k % m, a) for k, a in terms], m))


def _nearest(q, A):
    """The rational number q in the real field A (past the doubles an infinity of RDF)."""
    return A(_sa().QQ(q))


def _nearest_sum(x, y, W, A, u, v):
    """x + y in the field A, x and y known to W bits; None if W is too small to tell. The exact sum
    is a part of u + v*I; one closer to 0 or to the middle of two numbers of A than a number of its
    degree and size can be is equal to it (the product of the conjugates of a nonzero algebraic
    integer is at least 1)."""
    x, y = (_F(_fractions(c)[0]) for c in (x, y))
    err = (abs(x) + abs(y)) / (1 << W - 1)
    lo, hi = _nearest(x + y - err, A), _nearest(x + y + err, A)
    if lo == hi:
        return hi
    K = u._K
    n = K._n
    size = lambda q: max(q.numerator.bit_length() - q.denominator.bit_length() + 1, 0)
    lcm = lambda qs: _reduce(lambda a, q: a * q.denominator // _gcd(a, q.denominator), qs, 1)
    f, cs = [_F(c) for c in K._f], [_F(c) for c in (*u._c, *v._c)]
    # (den*x + den*y is an algebraic integer, its conjugates are below 2^top)
    den = 2 * lcm(cs) * lcm(f) ** (n - 1)
    top = den.bit_length() + max(map(size, cs)) + (n - 1) * (max(map(size, f)) + 1) + (4 * n).bit_length()
    degree = 2 * n * (n - 1)
    m = _F(0) if abs(x + y) <= err else (_fractions(lo)[0] + _fractions(hi)[0]) / 2
    k = m.denominator.bit_length()
    if W < (degree - 1) * (top + k + 2) + k + den.bit_length() + size(abs(x) + abs(y)) + 2:
        return None
    return _nearest(m, A)


def _foreign_class(B):
    """The class Sage names for a polynomial over B (Zmod(n), a finite field or a
    number field without an embedding) in a refusal of p / q; None if not probed."""
    if _number_field(B):
        return _SAGE_CLASSES[1]
    n, p = int(B.order()), int(B.characteristic())
    if n != p:
        return _FF_CLASSES[4]
    if n == 1:
        return None
    if n == 2:
        return _FF_CLASSES[0]
    if n < 2 ** 64:
        return _FF_CLASSES[1]
    return _FF_CLASSES[2] if B.is_field() else _FF_CLASSES[3]


def _parent_repr(x, foreign):
    """repr(x.parent()) as Sage prints it: its polynomial rings over Zmod(n) and GF(p)
    from n = 2^64 say "(using NTL)"."""
    r = repr(x.parent())
    is_poly, B = foreign
    if is_poly and int(B.characteristic()) >= 2 ** 64 and B.order() == B.characteristic() and not r.endswith(" (using NTL)"):
        r += " (using NTL)"
    return r


def at_place(x, F, *, scale=False):
    """x, an element of or a polynomial over a number field, by the field's embedding
    where it meets the inexact field F: over F, or over the complex numbers of F's
    precision when the embedding is not a real one. x itself for anything else, and
    where the two do not meet. When scaling a polynomial by a real number,
    a real root given exactly in QQbar also allows the coefficients to go to F.

    EXAMPLES::

        sage: K.<w> = QuadraticField(3); R.<t> = RR[]; S.<u> = K[]
        sage: w*t, S(w*u + 1) + RR(2), S(u - w) * RDF(2), QuadraticField(-1).gen() + t
        (1.73205080756888*t, 1.73205080756888*u + 3.00000000000000, 2.0*u - 3.4641016151377544, t + I)
        sage: CyclotomicField(3).gen() * RealField(40)['t'].gen(), CDF['u'].gen() - w*u
        ((-0.50000000000 + 0.86602540378*I)*t, -0.7320508075688772*u)
        sage: NumberField(polygen(QQ)^2 - 3, 'n').gen() * t
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for *: 'Number Field in n with defining polynomial x^2 - 3' and 'Univariate Polynomial Ring in t over Real Field with 53 bits of precision'
    """
    f = _foreign(x)
    if f is None:
        return x
    is_poly, B = f
    B = B if is_poly else getattr(x, "_K", B)  # (an element of an order: its field)
    target = _place_beside(B, F)
    if target is None and scale and is_poly and _embedded(B):
        # Only a real image in a complex field can be apart from F here.
        if B._embedding_key and B._embedding_key[0] == "AlgebraicNumber":
            target = F
    if target is None:
        return x
    F = target
    if is_poly:
        P = PolynomialRing_inexact(F, x.variable_name(), x.parent().is_sparse())
        return PolynomialInexact(P, [image(c, F) for c in x._c])
    return image(x, F)


def _algebraic_base(x):
    """AA or QQbar if x is a polynomial over it, else None."""
    if type(x).__name__ == "Polynomial_ff" and type(x.base_ring()).__name__ in ("_AlgebraicRealField", "_AlgebraicField"):
        return x.base_ring()
    return None


def _constant_power(p, n):
    """The power of a constant polynomial in its own ring."""
    if n < 0 and not p:
        raise ZeroDivisionError("0 has no inverse")
    return p._ring([p[0] ** n])


def _refuse_foreign(P, other, rev, sym):
    """Raise as Sage for P (a polynomial over an inexact field) OP other, other from
    Zmod(n), a finite field or a number field; return if other is not one of those."""
    f = _foreign(other)
    if f is None:
        return
    is_poly, B = f
    mine, theirs = repr(P._ring), _parent_repr(other, f)
    a, b = (theirs, mine) if rev else (mine, theirs)
    if sym == "/" and is_poly:
        c = _foreign_class(B)
        if c is None:
            raise TypeError("sagebrush does not divide polynomials over %r and over %r" % ((B, P._ring._base) if rev else (P._ring._base, B)))
        ca, cb = (c, _sage_class(P)) if rev else (_sage_class(P), c)
        raise TypeError("unsupported operand type(s) for /: '%s' and '%s'" % (ca, cb))
    raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (sym, a, b))


def _refuse_foreign_value(K, x, f):
    """Raise as Sage for p(x), p over K and x from (a polynomial over) Zmod(n), a finite
    field or a number field, or x over an inexact field and p over K, one of those."""
    theirs = _parent_repr(x, f) if f is not None else repr(x.parent())
    raise TypeError("no common canonical parent for objects with parents: '%r' and '%s'" % (K, theirs))


def refuse_value(g, x):
    """For Polynomial_ff and Polynomial_nf: g(x), x a polynomial over an inexact field."""
    h = at_place(g, x._ring._base)
    if h is not g:
        return h(x)
    _refuse_foreign_value(g.base_ring(), x, None)


def is_inexact_polynomial(x):
    return isinstance(x, PolynomialInexact)


def _refused_exponent(n):
    """True if Sage refuses n as the exponent of a polynomial ("non-integral exponents
    not supported"), False if it takes n (an integer value of another type)."""
    if isinstance(n, _F):
        return type(n) is _F or n.denominator != 1
    if type(n) is complex:
        return True
    s = _scalar(n)
    if isinstance(s, tuple):
        if s[1]:
            # (an element of CC or CDF, even CC(2))
            return True
        if n != n:
            raise ValueError("cannot convert float NaN to integer")
        return not n.is_integer()
    if type(n).__name__ in ("Expression", "Rational"):
        return not n.is_integer()
    return False


def _meet_rings(A, B):
    """The base field of A[t] + B[t] (A the left operand's), as Sage."""
    if A is B:
        return A
    if not is_inexact_field(A):
        return B
    if not is_inexact_field(B):
        return A
    (ad, ac, ap), (bd, bc, bp) = _info(A), _info(B)
    if ap != bp:
        d, c, p = (ad, ac, ap) if ap < bp else (bd, bc, bp)
        if d and not c and (ac or bc):
            # (RDF[t] with ComplexField(p)[t] is over CC, as RDF[t] with CC)
            return _field(False, True, p)
        F = A if ap < bp else B
        # (the coarser field itself, with its rounding, unless the other one is complex)
        return F if c == (ac or bc) else _field(d, True, p)
    if ac != bc:
        return A if ac else B
    return A


def _meet_dense(A, B):
    """The base field where a dense polynomial over A meets a sparse one over B, in either
    order, as Sage: the dense one's kind of numbers comes first.

    EXAMPLES::

        sage: s = PolynomialRing(RR, 'x', sparse=True).gen(); x = RDF['x'].gen(); (s + x).parent(), (x + s).parent()
        (Univariate Polynomial Ring in x over Real Double Field, Univariate Polynomial Ring in x over Real Double Field)
        sage: (RR['x'].gen() + PolynomialRing(CDF, 'x', sparse=True).gen()).base_ring()
        Complex Field with 53 bits of precision
    """
    F = _meet_rings(A, B)
    d, c, p = _info(F)
    return _field(False, c, p) if d and not _info(A)[0] else F


def _conv(F, x):
    """x in the field F: an element of another field by its value (ComplexField(30)
    takes an element of CDF by its parts). A real field takes no imaginary part."""
    try:
        return F(x)
    except TypeError:
        z = complex(x)
        if _info(F)[1]:
            return F(z.real, z.imag)
        if z.imag:
            raise TypeError("unable to convert %s to an element of %r" % (x, F)) from None
        return F(z.real)


def _admit(n, what):
    """Refuse, before any coefficient list is built, a dense polynomial of n coefficients that
    the memory left cannot hold, as _sage_poly does (examples: the ring's __call__).
    """
    import _sage_poly
    _sage_poly._admit_terms(n, what, _sage_poly._EACH_NEW)


def _one(B):
    return B(1)


def _nonzero(c):
    try:
        return bool(c)
    except Exception:
        return c != 0


_RINGS = {}


def PolynomialRing_inexact(base, name, sparse=False):
    """The polynomial ring over an inexact field in one variable, cached as Sage's.

    EXAMPLES::

        sage: R.<t> = PolynomialRing(RR); R
        Univariate Polynomial Ring in t over Real Field with 53 bits of precision
        sage: RDF['t'] is PolynomialRing(RDF, 't')
        True
    """
    key = (id(base), name, sparse)
    R = _RINGS.get(key)
    if R is None:
        R = _RINGS[key] = PolynomialRingInexact(base, name, sparse)
    return R


class PolynomialRingInexact:
    """Univariate Polynomial Ring in t over an inexact field.

    EXAMPLES::

        sage: CDF['z'], latex(RR['t']), latex(CC['y_2'])
        (Univariate Polynomial Ring in z over Complex Double Field, \\Bold{R}[t], \\Bold{C}[y_{2}])
    """

    def random_element(self, degree=(-1, 2), monic=False, *args, **kwds):
        """A random polynomial of a given degree or degree range."""
        from _sage_poly import _random_polynomial
        return _random_polynomial(self, degree, monic, args, kwds)

    def __init__(self, base, name, sparse=False):
        self._base = base
        self._name = name
        self._complex = _info(base)[1]
        self._sparse = sparse

    def is_sparse(self):
        """Whether this parent was requested as sparse.

        EXAMPLES::

            sage: PolynomialRing(RR, 'v', sparse=True).is_sparse()
            True
            sage: PolynomialRing(CC, 'v', sparse=True).gen()^2
            1.00000000000000*v^2
        """
        return self._sparse

    def __repr__(self):
        prefix = "Sparse " if self._sparse else ""
        return "%sUnivariate Polynomial Ring in %s over %r" % (prefix, self._name, self._base)

    def __contains__(self, x):
        return _member(self, x)

    def _latex_(self):
        from _sage_poly import _latex_variable_name
        return "%s[%s]" % (_sa().latex(self._base), _latex_variable_name(self._name))

    def __eq__(self, other):
        return other is self

    def __hash__(self):
        return hash((self._name, repr(self._base), self._sparse))

    def zero(self):
        """The polynomial 0.

        EXAMPLES::

            sage: P = RR['t']; P.zero(), P.one()
            (0, 1.00000000000000)
        """
        return self(0)

    def one(self):
        """The polynomial 1."""
        return self(1)

    def base_ring(self):
        """The field of coefficients.

        EXAMPLES::

            sage: RDF['t'].base_ring()
            Real Double Field
        """
        return self._base

    base = base_ring

    def change_ring(self, R):
        """The polynomial ring over R in the same variable.

        EXAMPLES::

            sage: RR['t'].change_ring(CDF)
            Univariate Polynomial Ring in t over Complex Double Field
        """
        return _sa().PolynomialRing(R, self._name, sparse=self._sparse)

    def variable_name(self):
        """The name of the variable.

        EXAMPLES::

            sage: RR['t'].variable_name()
            't'
        """
        return self._name

    def variable_names(self):
        """The names of the variables (a 1-tuple).

        EXAMPLES::

            sage: RDF['t'].variable_names()
            ('t',)
        """
        return (self._name,)

    def gen(self, i=0):
        """The variable.

        EXAMPLES::

            sage: RR['t'].gen()
            t
        """
        if i != 0:
            raise IndexError("generator n not defined")
        return PolynomialInexact(self, [self._base(0), self._base(1)])

    def gens(self):
        """The variables (a 1-tuple).

        EXAMPLES::

            sage: CC['t'].gens()
            (t,)
        """
        return (self.gen(),)

    def ngens(self):
        """The number of variables: 1.

        EXAMPLES::

            sage: CDF['t'].ngens()
            1
        """
        return 1

    def _first_ngens(self, n):
        return self.gens()[:n]

    def is_field(self):
        """False: a polynomial ring is not a field.

        EXAMPLES::

            sage: RR['t'].is_field()
            False
        """
        return False

    def is_exact(self):
        """False: the coefficients are inexact.

        EXAMPLES::

            sage: RDF['t'].is_exact()
            False
        """
        return False

    def characteristic(self):
        """The characteristic: 0.

        EXAMPLES::

            sage: RR['t'].characteristic()
            0
        """
        return 0

    def __getitem__(self, names):
        """The polynomial ring over this ring, and with double brackets the power series ring.

        EXAMPLES::

            sage: RR['x'][['y']]
            Power Series Ring in y over Univariate Polynomial Ring in x over Real Field with 53 bits of precision
        """
        import _sage_poly
        return _sage_poly._bracket_ring(self, names)

    def fraction_field(self):
        from _sage_frac import FractionField_
        return FractionField_(self)

    def __call__(self, x=0):
        """Convert a list of coefficients (constant first), a number, a polynomial
        (by its coefficients) or a polynomial expression into the ring.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: R([1, 1/3, 2]), R(QQ['t']([1, 1/3])), R(SR.var('t')^2 + 1/3), R('t^2 + 1')
            (2.00000000000000*t^2 + 0.333333333333333*t + 1.00000000000000, 0.333333333333333*t + 1.00000000000000, t^2 + 0.333333333333333, t^2 + 1.00000000000000)
            sage: RealField(100)['t'](pi*SR.var('t') + 1)
            3.1415926535897932384626433833*t + 1.0000000000000000000000000000

        A polynomial is admitted before its coefficients are built, as _sage_poly's
        conversion::

            sage: R.<t> = RR[]
            sage: try:  # sagebrush only
            ....:     R(SR.var('t')^(2^40))
            ....: except MemoryError as e:
            ....:     print(str(e).splitlines()[1].split(",")[0])
            Converting an expression of degree 1099511627776 to a dense polynomial needs about 35185 GB
            sage: R(SR.var('t')^2 + 1)
            t^2 + 1.00000000000000
            sage: R(QQ[['t']].gen()/2 + 1)
            0.500000000000000*t + 1.00000000000000

        Growing operations are admitted before their coefficients are built: a shift and a power
        past the memory, and (with the memory taken for almost none, for the example) a product and a square::

            sage: def refused(f):  # sagebrush only
            ....:     try:
            ....:         f()
            ....:     except MemoryError as e:
            ....:         return str(e).splitlines()[1].split(" needs")[0]
            sage: refused(lambda: t.shift(2^40)), refused(lambda: (t + 1)^(2^40))  # sagebrush only
            ('Shifting a polynomial of degree 1 by 1099511627776', 'A power of degree 1099511627776 of a polynomial')
            sage: import _sage_poly, _capacity; asked, room = _sage_poly._TERMS_ASKED, _capacity.room  # sagebrush only
            sage: _sage_poly._TERMS_ASKED = 11; _capacity.room = lambda: 100  # sagebrush only
            sage: f, g = t^5 + 1, t^6 + 1  # sagebrush only
            sage: refused(lambda: f*g), refused(lambda: g*g), f*f  # sagebrush only
            ('A product of polynomials of degrees 5 and 6', 'A square of a polynomial of degree 6', t^10 + 2.00000000000000*t^5 + 1.00000000000000)
            sage: _sage_poly._TERMS_ASKED, _capacity.room = asked, room  # sagebrush only
        """
        B = self._base
        if type(x).__name__ == "MPolynomial":
            from _sage_poly import _mpoly_coeffs
            x = _mpoly_coeffs(x, self._name)
        if isinstance(x, dict):
            from _sage_poly import _dict_coeffs
            return PolynomialInexact(self, _dict_coeffs(B, x, indexed=True))
        if isinstance(x, PolynomialInexact):
            return PolynomialInexact(self, [B(c) for c in x._c])
        if hasattr(x, "_c") and hasattr(x, "_ring") and hasattr(x, "variable_name"):
            return PolynomialInexact(self, [B(c) for c in x._c])
        from _sage_poly import _numbers, _symbolic_poly
        if isinstance(x, (list, tuple)):
            return PolynomialInexact(self, [B(c) for c in _numbers(x, B)])
        if isinstance(x, str):
            # (its numbers exact: 1/3 is the base's, not the float's)
            from _sage_ff import _eval_str
            return self(_eval_str(x, self._name, self.gen(), _sa().QQ, decimals="exact", implied=True))
        if type(x).__name__ == "Series":
            # (the known coefficients of a power series, as over QQ)
            from _sage_poly import _series_list
            return self(_series_list(x, self))
        p = _symbolic_poly(x, self)
        if p is not None:
            return p
        if type(x).__name__ == "FractionFieldElement" and x._num.parent() == self and x._den.degree() == 0:
            return x._num * (B(1) / x._den[0])
        return PolynomialInexact(self, [B(x)])


def _num(e):
    """A numeric symbolic expression as a Python or Sage number (exact if it is)."""
    try:
        return e.pyobject()
    except Exception:
        try:
            return float(e)
        except TypeError:
            return complex(e)


class PolynomialInexact:
    """An element of RR[t], RDF[t], CC[t], CDF[t], RealField(p)[t] or ComplexField(p)[t].

    EXAMPLES::

        sage: R.<t> = RR[]
        sage: f = 1.5*t^2 - 2*t + 1; f
        1.50000000000000*t^2 - 2.00000000000000*t + 1.00000000000000
        sage: f(2), f.derivative(), (t - 1.0)*(t + 1.0)
        (3.00000000000000, 3.00000000000000*t - 2.00000000000000, t^2 - 1.00000000000000)
        sage: S.<z> = CDF[]
        sage: (z + CDF(1, 2))^2
        z^2 + (2.0 + 4.0*I)*z - 3.0 + 4.0*I
    """

    __slots__ = ("_ring", "_c")

    def __init__(self, ring, coeffs):
        c = list(coeffs)
        # (a zero coefficient keeps its signs, as Sage: CDF['u']([1, CDF(-0.0,
        # -0.0), 2]).list()[1] is -0.0 - 0.0*I; only the top zeros are dropped)
        while c and not _nonzero(c[-1]):
            c.pop()
        self._ring = ring
        self._c = c

    # ---- data
    __float__, __int__, __complex__ = _parents._constant_float, _parents._constant_int, _parents._constant_complex

    def parent(self):
        """The polynomial ring.

        EXAMPLES::

            sage: R.<t> = RDF[]
            sage: (t + 1).parent()
            Univariate Polynomial Ring in t over Real Double Field
        """
        return self._ring

    def base_ring(self):
        return self._ring._base

    def variable_name(self):
        return self._ring._name

    def variables(self):
        """The variable, if the polynomial is not constant.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: (t^2).variables()
            (t,)
        """
        return (self._ring.gen(),) if len(self._c) > 1 else ()

    def degree(self):
        """The degree (-1 for the zero polynomial).

        EXAMPLES::

            sage: R.<t> = RDF[]
            sage: (t^3 + 1).degree(), R([1, 2, 0.0]).degree(), R(0.0).degree()
            (3, 1, -1)
        """
        return len(self._c) - 1

    def list(self):
        """The coefficients, constant term first; inner zeros are kept.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: ((t - 1)*(t + 1)).list()
            [-1.00000000000000, 0.000000000000000, 1.00000000000000]
        """
        return list(self._c)

    def coefficients(self, sparse=True):
        """The nonzero coefficients (sparse=False: all of them), constant term first.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: (1.5*t^3 + 1).coefficients()
            [1.00000000000000, 1.50000000000000]
        """
        return [c for c in self._c if _nonzero(c)] if sparse else self.list()

    def dict(self):
        """The nonzero coefficients by exponent.

        EXAMPLES::

            sage: R.<t> = RDF[]
            sage: (1.5*t^3 + 1).dict()
            {0: 1.0, 3: 1.5}
        """
        return {i: c for i, c in enumerate(self._c) if _nonzero(c)}

    def exponents(self):
        """The exponents of the nonzero terms.

        EXAMPLES::

            sage: R.<t> = RDF[]
            sage: (1.5*t^3 + 1).exponents()
            [0, 3]
        """
        return [i for i, c in enumerate(self._c) if _nonzero(c)]

    def leading_coefficient(self):
        """The leading coefficient.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: (1.5*t^3 + 1).leading_coefficient()
            1.50000000000000
        """
        return self._c[-1] if self._c else self._ring._base(0)

    lc = leading_coefficient

    def constant_coefficient(self):
        """The constant term.

        EXAMPLES::

            sage: R.<t> = RDF[]
            sage: (t^2 + 1).constant_coefficient()
            1.0
        """
        return self._c[0] if self._c else self._ring._base(0)

    def valuation(self, p=None):
        """The exponent of the lowest term; with a polynomial p of this ring, the largest k with p^k dividing self.

        EXAMPLES::

            sage: x = RR['x'].gen(); (x^3 + x^2).valuation(x), (x^3 + x^2).valuation(), (x + 1).valuation(x)
            (2, 2, 0)
        """
        from _sage_polyops import _valuation

        def quotient(g, h):
            try:
                q, r = g.quo_rem(h)
            except ArithmeticError:
                return None
            return None if r else q
        return _valuation(self, p, "division by zero polynomial", quotient)

    def map_coefficients(self, f, new_base_ring=None):
        """Apply f to the nonzero coefficients."""
        from _sage_poly import PolynomialRing
        if new_base_ring is None and callable(getattr(f, "codomain", None)):
            new_base_ring = f.codomain()
        R = self._ring if new_base_ring is None else PolynomialRing(new_base_ring, self._ring._name)
        B = R.base_ring()
        return R([B(f(c)) if _nonzero(c) else B(0) for c in self._c])

    def __getitem__(self, i):
        if isinstance(i, slice):
            from _sage_poly import _polynomial_slice
            return _polynomial_slice(self, i)
        i = _parents.coefficient_index(i)
        return self._c[i] if 0 <= i < len(self._c) else self._ring._base(0)

    def __iter__(self):
        return iter(self.list())

    def is_zero(self):
        """Whether the polynomial is 0.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: R(0.0).is_zero(), (t - t).is_zero(), t.is_zero()
            (True, True, False)
        """
        return not self._c

    def __bool__(self):
        return bool(self._c)

    def is_monic(self):
        """Whether the leading coefficient is 1.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: (t^2).is_monic()
            True
        """
        return bool(self._c) and self._c[-1] == 1

    def is_square(self, root=False):
        """Whether the polynomial is a square in its ring; with root=True also a square root, or None.

        EXAMPLES::

            sage: RR['x'](2).is_square(root=True), RR['x'](-1).is_square()
            ((True, 1.41421356237310), False)
        """
        import _sage_nt_more
        return _sage_nt_more.polynomial_is_square(self, root)

    def is_unit(self):
        """Whether the polynomial has an inverse in its ring.

        EXAMPLES::

            sage: R.<x> = RR[]; R(2).is_unit(), x.is_unit(), R(0).is_unit()
            (True, False, False)
        """
        from _sage_polyops import _is_unit
        return _is_unit(self)

    def is_constant(self):
        """Whether the degree is at most 0.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: R(3).is_constant(), t.is_constant()
            (True, False)
        """
        return len(self._c) <= 1

    def __hash__(self):
        from _sage_poly import poly_hash
        n = self._ring._name
        return poly_hash({((n, i),) if i else (): _chash(c) for i, c in enumerate(self._c) if _nonzero(c)})

    # ---- printing
    def __repr__(self):
        if not self._c:
            return "0"
        n, cplx = self._ring._name, self._ring._complex
        out = []
        for i in range(len(self._c) - 1, -1, -1):
            c = self._c[i]
            if not _nonzero(c):
                continue
            x = str(c)
            if cplx and i > 0:
                y = x[1:] if x.startswith("-") else x
                if "+" in y or "-" in y:
                    x = "(%s)" % x
            out.append(x if i == 0 else "%s*%s" % (x, n) if i == 1 else "%s*%s^%d" % (x, n, i))
        s = " + ".join(out).replace(" + -", " - ")
        if self._ring._sparse:
            return s
        # (the coefficient 1 is dropped from 1*t, and from 1*I inside a coefficient)
        one = str(_one(self._ring._base)) + "*"
        if s.startswith(one):
            s = s[len(one):]
        elif s.startswith("-" + one):
            s = "-" + s[len(one) + 1:]
        for p in (" ", "(", "-"):
            s = s.replace(p + one, p)
        return s

    __str__ = __repr__

    def _latex_(self):
        if not self._c:
            return "0"
        from _sage_poly import _latex_variable_name
        latex = _sa().latex
        v = _latex_variable_name(self._ring._name)
        one = str(latex(_one(self._ring._base)))
        out = []
        for i in range(len(self._c) - 1, -1, -1):
            # (every coefficient, zeros too, as Sage's latex)
            x = str(latex(self._c[i]))
            if self._ring._complex and i > 0:
                y = x[1:] if x.startswith("-") else x
                if "+" in y or "-" in y:
                    x = "\\left(%s\\right)" % x
            mono = "" if i == 0 else v if i == 1 else "%s^{%d}" % (v, i)
            if mono and x == one:
                out.append(mono)
            elif mono and x == "-" + one:
                out.append("-" + mono)
            else:
                out.append(x + (" " + mono if mono else ""))
        return " + ".join(out).replace(" + -", " - ")

    # ---- arithmetic
    def _ring_over(self, B):
        R = self._ring
        return R if B is R._base else PolynomialRing_inexact(B, R._name, R._sparse)

    def _in(self, R):
        return self if R is self._ring else PolynomialInexact(R, [_conv(R._base, c) for c in self._c])

    def _refuse_parents(self, other, rev, sym):
        a, b = (other.parent(), self._ring) if rev else (self._ring, other.parent())
        raise TypeError("unsupported operand parent(s) for %s: '%r' and '%r'" % (sym, a, b))

    def _placed(self, other):
        """at_place(other), but a polynomial in another variable as it is."""
        if isinstance(other, PolynomialInexact):
            return other
        f = _foreign(other)
        return other if f is None or f[0] and other.variable_name() != self._ring._name else at_place(other, self._ring._base)

    def _placed_beside(self, other, rev):
        """_placed(other) for a fraction: refused, as in Sage, for a sparse polynomial over an inexact field and a
        dense one over a number field, and for one over a real field and one over a field that is not real."""
        o = self._placed(other)
        if o is not other and isinstance(o, PolynomialInexact) and (self._ring._sparse and not o._ring._sparse or o._ring._base is not self._ring._base):
            _refuse_foreign(self, other, rev, "/")
        return o

    def _operands(self, other, rev, sym="=="):
        """(a, b) in a common ring, a the left operand; None if other is not one of ours."""
        R = self._ring
        other = self._placed(other)
        if isinstance(other, PolynomialInexact):
            if other._ring._name != R._name:
                self._refuse_parents(other, rev, sym)
            if R._sparse != other._ring._sparse:
                S = self._ring_over(_meet_dense(*(P._base for P in ((other._ring, R) if R._sparse else (R, other._ring)))))
            else:
                S = self._ring_over(_meet_rings(other._ring._base, R._base) if rev else _meet_rings(R._base, other._ring._base))
            if S._sparse and not other._ring._sparse:
                S = PolynomialRing_inexact(S._base, S._name)
            a, b = self._in(S), other._in(S)
            return (b, a) if rev else (a, b)
        if _algebraic_base(other) is not None:
            a, b = self._meeting(other, sym)
            return (b, a) if rev else (a, b)
        if hasattr(other, "_c") and hasattr(other, "_ring") and hasattr(other, "variable_name") and type(other).__name__ == "Polynomial":
            if other.variable_name() != R._name:
                self._refuse_parents(other, rev, sym)
            from _sage_poly import _dense_beside
            S = _dense_beside(R, other)
            a, o = self._in(S), S(other)
            return (o, a) if rev else (a, o)
        _refuse_foreign(self, other, rev, sym)
        s = _scalar(other)
        if s is None:
            return None
        S = self._ring_over(_meet_scalar(R._base, s, _inexact_parent(other)))
        o = PolynomialInexact(S, [_conv(S._base, other)] if s != "I" else [S._base(0, 1)])
        a = self._in(S)
        return (o, a) if rev else (a, o)

    def _symbolic(self, other, op, rev):
        if type(other).__name__ != "Expression":
            return NotImplemented
        if _scalar(other) == "I":
            return None
        me = _sa().SR(self)
        return op(other, me) if rev else op(me, other)

    def _bin(self, other, rev, f, op, sym):
        r = self._symbolic(other, op, rev)
        if r is not None and r is not NotImplemented:
            return r
        p = self._operands(other, rev, sym)
        if p is None:
            return NotImplemented
        return f(*p)

    def __add__(self, other):
        return self._bin(other, False, _add, lambda a, b: a + b, "+")

    def __radd__(self, other):
        return self._bin(other, True, _add, lambda a, b: a + b, "+")

    def __sub__(self, other):
        return self._bin(other, False, _sub, lambda a, b: a - b, "-")

    def __rsub__(self, other):
        return self._bin(other, True, _sub, lambda a, b: a - b, "-")

    def __mul__(self, other):
        if other is self:
            return _square(self)
        return self._bin(other, False, _mul, lambda a, b: a * b, "*")

    def __rmul__(self, other):
        return self._bin(other, True, _mul, lambda a, b: a * b, "*")

    def __neg__(self):
        return PolynomialInexact(self._ring, [-c for c in self._c])

    def __pos__(self):
        return self

    def __truediv__(self, other):
        """Division by a number: the product with its inverse, so that every coefficient is
        multiplied by the same number and p/c is p*(1/c). An element of a number field is inverted
        there, before it is rounded.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: (t + 1)/3, (t + 1)/CC(1, 2)
            (0.333333333333333*t + 0.333333333333333, (0.200000000000000 - 0.400000000000000*I)*t + 0.200000000000000 - 0.400000000000000*I)
        """
        r = self._symbolic(other, lambda a, b: a / b, False)
        if r is not None and r is not NotImplemented:
            return r
        o = self._placed_beside(other, False)
        if o is not other and not isinstance(o, PolynomialInexact):
            # (a division by a number is the product with its inverse, here the exact one: the image
            # of a small number can be 0 and that of a big one infinite where the inverse has a value)
            return self * (1 / other)
        other = o
        if isinstance(other, PolynomialInexact) or type(other).__name__ == "Polynomial" or _algebraic_base(other) is not None:
            if other.variable_name() != self._ring._name:
                _refuse_types(self, other)
            a, b = self._operands(other, False, "/")
            if isinstance(other, PolynomialInexact) and b._ring is not other._ring:
                # (of two fields of one precision, the divisor's, as Sage)
                B = _meet_rings(other._ring._base, self._ring._base)
                if not _info(B)[0]:
                    # (over RDF, which has no fractions here yet, the dividend's: RR[t]/RDF[t] over RR)
                    S = self._ring_over(B)
                    a, b = self._in(S), other._in(S)
            return a.parent().fraction_field()(a, b)
        _refuse_foreign(self, other, False, "/")
        s = _scalar(other)
        if s is None:
            return NotImplemented
        if type(other) is complex and not self._complex_divides():
            _refuse_types(self, other)
        S = self._ring_over(_meet_scalar(self._ring._base, s, _inexact_parent(other)))
        F = S._base
        if s not in ("I", "exact") and s[2] < _info(self._ring._base)[2] and _nonzero(other):
            # (the inverse in the coarser number's own field, with its rounding)
            P = _inexact_parent(other)
            return self._in(S)._scale(_conv(F, _inverse(P, _conv(P, other))))
        c = F(0, 1) if s == "I" else _conv(F, other)
        if S._complex and not self._ring._complex and s not in ("I", "exact") and c and _inexact_parent(other) is not F:
            # (a polynomial over the reals by a complex number of another field: its inverse is rounded once)
            x, y = (_sa()._real_qq(v) for v in (c.real(), c.imag()))
            n = x * x + y * y
            return self._in(S)._scale(F(x / n, -y / n))
        return self._in(S)._divide(c)

    def _complex_divides(self):
        # (as Sage: RR[t], RDF[t] and ComplexField(100)[t] refuse t/complex(1, 2) and complex(1, 2)/t)
        return self._ring._complex and _info(self._ring._base)[2] <= 53

    def __rtruediv__(self, other):
        if type(other) is complex and not self._complex_divides():
            _refuse_types(other, self)
        if type(other).__name__ == "Polynomial" and other.variable_name() != self._ring._name:
            _refuse_types(other, self)
        other = self._placed_beside(other, True)
        if _algebraic_base(other) is None:
            _refuse_foreign(self, other, True, "/")
        p = self._operands(other, True, "/")
        if p is None:
            return NotImplemented
        a, b = p
        return a.parent().fraction_field()(a, b)

    def _quo_rem(self, divisor):
        """Long division at the coefficient precision, dropping the
        leading slot at each step even if its inverse was rounded."""
        if not divisor:
            raise ZeroDivisionError("polynomial division by zero")
        r = self.list()
        n = len(divisor._c)
        q = [None] * (len(r) - n + 1)
        # (by the inverse of the leading coefficient, as / does)
        inverse = _inverse(self._ring._base, divisor._c[-1])
        for i in reversed(range(len(q))):
            q[i] = r.pop() * inverse
            for j in range(n - 1):
                r[i+j] -= q[i] * divisor._c[j]
        return PolynomialInexact(self._ring, q), PolynomialInexact(self._ring, r)

    def quo_rem(self, other):
        """(q, r) with self = q*other + r and r of smaller degree than other, up to rounding.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: (t^2 + 1).quo_rem(t - 1), (t^3 + 2*t + 1).quo_rem(3*t^2 + 1), R(3).quo_rem(2)
            ((t + 1.00000000000000, 2.00000000000000), (0.333333333333333*t, 1.66666666666667*t + 1.00000000000000), (1.50000000000000, 0))
            sage: (t^2 + 1) // (t - 1), (t^2 + 1) % (t - 1), t // 2, 5 % t
            (t + 1.00000000000000, 2.00000000000000, 0.500000000000000*t, 5.00000000000000)
            sage: t // R(0)
            Traceback (most recent call last):
            ...
            ZeroDivisionError: other must be nonzero
        """
        r = self._divided(other, False, "quo_rem")
        if r is NotImplemented:
            _refuse_types(self, other)
            raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (self.parent(), _sa().parent(other)))
        return r

    def divides(self, other):
        """Whether the remainder of other by self is 0, as computed.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: R(2).divides(t), t.divides(R(3)), t.divides(R(0)), R(0).divides(t)
            (True, False, True, False)
            sage: (t - 1).divides(t^2 - 1)  # sagebrush only (Sage: AttributeError)
            True
        """
        p = self._operands(other, False, "divides")
        if p is None:
            _refuse_types(self, other)
            raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (self.parent(), _sa().parent(other)))
        a, b = p
        return not b if not a else not b._quo_rem(a)[1]

    def _divided(self, other, rev, sym):
        """(q, r) of the division by other (rev: of other by self); NotImplemented for what is no such operand."""
        if type(other).__name__ == "Expression" and _scalar(other) != "I":
            return NotImplemented
        if type(other).__name__ in ("AlgebraicReal", "AlgebraicNumber"):
            p = self._meeting(other, sym)
            p = p[::-1] if rev else p
        else:
            p = self._operands(other, rev, sym)
        if p is None:
            return NotImplemented
        double, cplx, _ = _info(self._ring._base)
        if sym == "//" and not rev and (double or cplx) and _scalar(other) is not None:
            # (as Sage: over RDF, CDF and the complex fields the quotient by a number stays in the dividend's ring,
            # whatever the number's precision is; over RDF and CDF each coefficient is divided)
            if _scalar(other) == "I" and not cplx:
                return NotImplemented
            c = p[1]._c[0] if _scalar(other) == "I" else self._ring._base(other)
            if double and c:
                return PolynomialInexact(self._ring, [x / c for x in self._c]), self._ring(0)
            p = self, self._ring(c)
        if not p[1]:
            raise ZeroDivisionError("other must be nonzero")
        return p[0]._quo_rem(p[1])

    def __floordiv__(self, other):
        r = self._divided(other, False, "//")
        return r if r is NotImplemented else r[0]

    def __rfloordiv__(self, other):
        r = self._divided(other, True, "//")
        return r if r is NotImplemented else r[0]

    def __mod__(self, other):
        r = self._divided(other, False, "%")
        return r if r is NotImplemented else r[1]

    def __rmod__(self, other):
        r = self._divided(other, True, "%")
        return r if r is NotImplemented else r[1]

    def __divmod__(self, other):
        return self._divided(other, False, "divmod")

    def __rdivmod__(self, other):
        return self._divided(other, True, "divmod")

    def _scale(self, c):
        return PolynomialInexact(self._ring, [x * c for x in self._c])

    def _divide(self, c):
        """Each coefficient times the inverse of c, as Sage."""
        return self._scale(_inverse(self._ring._base, c))

    def __pow__(self, n, mod=None):
        """A power by a nonnegative integer (Sage's binary powering; a constant by its
        coefficient's power). With a modulus as power_mod, but a constant's power
        is the constant, in its own ring, whatever the modulus.

        EXAMPLES::

            sage: R.<t> = RDF[]
            sage: (1.1*t + 1)^3
            1.3310000000000004*t^3 + 3.630000000000001*t^2 + 3.3000000000000003*t + 1.0
            sage: pow(t + 1, 3, t^2 + 1), pow(t, 2, 0*t + 3), pow(R(2), 3, R(2))
            (2.0*t - 2.0, 0, 8.0)

        A negative power is one of the inverse modulo mod (Sage 10.10 ignores the modulus there)::

            sage: pow(t, -1, t^2 + 1)  # sagebrush only
            -t
        """
        if mod is not None:
            if _refused_exponent(n):
                raise TypeError("non-integral exponents not supported")
            from _sage_frac_more import polynomial_power_mod
            a, m = self._meeting(mod, "%")
            n = int(_sa().Integer(n))
            if m and len(self._c) < 2:
                return _constant_power(self, n)
            return polynomial_power_mod(a, n, m)
        if type(n).__name__ == "Expression" or not (isinstance(n, int) or type(n).__name__ == "Integer" or (isinstance(n, _F) and type(n) is not _F and n.denominator == 1)):
            if _refused_exponent(n):
                raise TypeError("non-integral exponents not supported")
            # (Sage takes an integer value of another type: RR(2), SR(2), Mod(2, 5))
            raise NotImplementedError("a power of a polynomial over %r by %r is not available in sagebrush yet" % (self._ring._base, n))
        n = int(n)
        if n < 0:
            return self._ring.fraction_field()(1, self ** -n)
        R = self._ring
        if n == 0:
            return PolynomialInexact(R, [R._base(1)])
        if n == 1:
            return self
        if len(self._c) <= 1:
            return PolynomialInexact(R, [self._c[0] ** n] if self._c else [])
        _admit((len(self._c) - 1) * n + 1, "A power of degree %d of a polynomial" % ((len(self._c) - 1) * n))
        if self._c[-1] == 1 and not any(self._c[:-1]) and not any(map(_negative_zero, self._c)):
            # (t^d: no rounding, no zero with a sign, and no product of long lists of zeros)
            return PolynomialInexact(R, [R._base(0)] * ((len(self._c) - 1) * n) + [R._base(1)])
        r, b = None, self
        while n:
            if n & 1:
                r = b if r is None else _mul(b, r)
            n >>= 1
            if n:
                b = _square(b)
        return r

    def __xor__(self, other):
        raise RuntimeError("Use ** for exponentiation, not '^', which means xor\nin Python, and has the wrong precedence.")

    def _order(self, other, op):
        return _parents.polynomial_order(self, other, op)

    __lt__, __le__, __gt__, __ge__ = _parents.order_methods()

    def __eq__(self, other):
        if type(other) is bool:
            other = int(other)
        ff, qq = _sys.modules.get("_sage_ff"), _sys.modules.get("_sage_qqbar")
        if (ff is not None and ff.is_generic_polynomial(other)
                or type(other).__name__ == "Polynomial_nf"):
            return self._order(other, _parents._op.eq)
        if qq is not None and isinstance(other, qq.AlgebraicNumber):
            return self._order(other, _parents._op.eq)
        if _parents._is_a(other, _parents._NUMBER_FIELD):
            # (a constant, by the element's embedding: CC['x'](i) == i)
            c = self.list()
            return len(c) <= 1 and bool(other == c[0] if c else other == 0)
        try:
            p = self._operands(other, False)
        except TypeError:
            return False
        if p is None:
            return _parents.left_of_several(self, other)
        a, b = p
        return len(a._c) == len(b._c) and all(x == y for x, y in zip(a._c, b._c))

    def __ne__(self, other):
        r = self.__eq__(other)
        return r if r is NotImplemented else not r

    def __invert__(self):
        """1/self, in the field of fractions.

        EXAMPLES::

            sage: R.<t> = RR[]; ~t, ~(2*t)
            (1.00000000000000/t, 1.00000000000000/(2.00000000000000*t))
        """
        return self._ring.fraction_field()(self._ring(1), self)

    def nth_root(self, n):
        """The n-th root, a ValueError where there is none.  Its lowest
        coefficient is 1 when self's is, else the root that the ring of coefficients gives.

        EXAMPLES::

            sage: R.<t> = RR[]; (4*(t + 1)^2).nth_root(2), (-t^3).nth_root(3)
            (2.00000000000000*t + 2.00000000000000, -t)
        """
        import _sage_nthroot
        return _sage_nthroot.dense_root(self, n)

    def monic(self):
        """self divided by its leading coefficient (times its inverse, as Sage).

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: (2*t + 1).monic()
            t + 0.500000000000000
        """
        if not self._c:
            # (the zero polynomial is its own monic, as Sage)
            return self
        return self._divide(self._c[-1])

    # ---- evaluation and calculus
    def __call__(self, *args, **kwds):
        """The value at a point, by Horner's rule (in the field of the point's and the
        coefficients' parents), or at a polynomial, a matrix or a symbolic expression.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: f = 1.5*t^2 - 2*t + 1
            sage: f(1/3), f(CC(0, 1)), f(SR.var('x')), f(t + 1)
            (0.500000000000000, -0.500000000000000 - 2.00000000000000*I, 1.50000000000000*x^2 - 2.00000000000000*x + 1.00000000000000, 1.50000000000000*t^2 + t + 0.500000000000000)
            sage: g = polygen(RealField(100), 't'); h = (g - 1)*(g^2 + 1/3); h(RR(1)) == 0, h.subs({g: 1}), h(complex(1))
            (True, 0.00000000000000000000000000000, 0.0)
            sage: from fractions import Fraction; f(Fraction(1, 3)), h(Fraction(1, 1))  # sagebrush only (a TypeError in Sage)
            (0.500000000000000, 0.00000000000000000000000000000)
        """
        # (as Sage: a value given by position wins over the real fields and is refused
        # beside the variable's keyword over RDF and the complex ones, other keywords are
        # ignored, and with no value f() is f)
        if len(args) > 1:
            raise TypeError("Wrong number of arguments")
        placed = bool(args)
        if placed and self._ring._name in kwds and any(_info(self._ring._base)[:2]):
            raise TypeError("unsupported mix of keyword and positional arguments")
        if not args:
            if self._ring._name not in kwds:
                return self
            args = (kwds[self._ring._name],)
        x = args[0]
        if x is None:
            # (Sage: f(None) is f, a constant or not)
            return self
        if isinstance(x, complex) and hasattr(x, "dtype") and type(self._ring._base).__name__ == "RealField_":
            x = complex(x)  # (NumPy's complex128, which a RealField(p) number doesn't multiply)
        from _sage_poly import _common_value
        r = _common_value(self, x)
        if r is not None:
            return r
        f = _foreign(x)
        if f is not None:
            y = at_place(x, self._ring._base)
            if y is x:
                _refuse_foreign_value(self._ring._base, x, f)
            x = y
        if type(x).__name__ == "Expression" and not x.is_numeric():
            r = 0
            for i, c in enumerate(self._c):
                if _nonzero(c):
                    r = r + c * x ** i
            # (the zero polynomial at x is the field's zero in SR, as Sage)
            return r if self._c else _sa().SR(self._ring._base(0))
        s = _scalar(x)
        if s is not None and s != "I":
            # (the field of a value is as for two polynomials, the coefficients' on the
            # left: RealField(100)[t] at RDF(2) is in RDF, RR[t] at RDF(2) in RR)
            F = self._ring._base if s == "exact" else _meet_rings(self._ring._base, _inexact_parent(x))
            if placed and self._c and not any(_info(self._ring._base)[:2]) and not any(_info(F)[:2]):
                v = _placed(self._c, x, self._ring._base, F)
                if v is not None:
                    return v
            x = _conv(F, x)
            cs = [_conv(F, c) for c in self._c]
        else:
            cs = self._c
        if not cs:
            if s is None:
                # (a matrix or a polynomial: the zero of its codomain, times x^0 as Sage's,
                # the zero matrix, or 0 in CDF['u'], not a number; the hardening review EVAL-1)
                return self._ring._base(0) * x ** 0
            return (F if s != "I" else self._ring._base)(0)
        if s is None and hasattr(x, "nrows"):
            # (a matrix: the coefficients times its identity, as Sage)
            one = x ** 0
            r = cs[-1] * one
            for c in reversed(cs[:-1]):
                r = r * x + c * one
            return r
        r = cs[-1]
        for c in reversed(cs[:-1]):
            r = r * x + c
        return r

    def subs(self, in_dict=None, **kwds):
        """The value at a point: f.subs(t=3) is f(3).  As in Sage, f.subs(0) is f: a zero
        given by position is no value.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: (t^2 + 1).subs(t=3)
            10.0000000000000
            sage: (t+1).subs({t:ZZ['x,y'].gen()})
            x + 1.00000000000000
            sage: (t + 1).subs(0), (t + 1).subs({t: 0}), (t + 1).subs(t=0)
            (t + 1.00000000000000, 1.00000000000000, 1.00000000000000)
            sage: (RDF['t'].gen() + 1).subs(2, t=None)
            3.0
        """
        if kwds.get(self._ring._name, self) is None:
            del kwds[self._ring._name]  # (no value)
        if not in_dict or isinstance(in_dict, dict):
            # (keywords alone also through _univariate_subs: f.subs(u=1/p) is in the fraction field of p's ring)
            from _sage_poly import _univariate_subs
            return _univariate_subs(self, (in_dict,) if in_dict else (), kwds)
        return self(in_dict, **kwds)

    substitute = subs

    def derivative(self, *args):
        """The derivative.

        EXAMPLES::

            sage: R.<t> = CC[]
            sage: (1.5*t^3 - 2*t + 1).derivative()
            4.50000000000000*t^2 - 2.00000000000000
        """
        from _sage_poly import _derivative_count
        k = _derivative_count(args, self._ring.gen(), self._ring._name)
        f = self
        for _ in range(k):
            f = PolynomialInexact(f._ring, [c * i for i, c in enumerate(f._c)][1:])
        return f

    diff = differentiate = derivative

    def integral(self, var=None):
        """The antiderivative with constant term 0.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: (t^2 + 1).integral()
            0.333333333333333*t^3 + t
        """
        F = self._ring._base
        d, cplx, _ = _info(F)
        if cplx:
            # (CDF, CC, ComplexField(p): by the inverse, as Sage)
            cs = [c * _inverse(F, F(i + 1)) for i, c in enumerate(self._c)]
        else:
            cs = [c / (i + 1) for i, c in enumerate(self._c)]
        return PolynomialInexact(self._ring, [F(0)] + cs if cs else [])

    def _coordinates(self, ring, quadratics=False):
        from _sage_matrix import _root_coordinates
        exact = _sa()._real_qq
        re = [exact(c.real()) for c in self._c]
        im = [exact(c.imag()) for c in self._c] if self._ring._complex else []
        return _root_coordinates(re, im, ring, quadratics)

    def roots(self, ring=None, multiplicities=True):
        """Roots at the requested precision, using the stored coefficients exactly
        (CDF over CDF: numerical companion roots, as Sage).

        EXAMPLES::

            sage: t = polygen(RR)
            sage: ((t - 1)^2 * (t + 2)).roots()
            [(-2.00000000000000, 1), (1.00000000000000, 2)]
            sage: (t^2 + 1).roots(CC, multiplicities=False)
            [-1.00000000000000*I, 1.00000000000000*I]
            sage: u, v = QQ['u,v'].gens()
            sage: CDF['v'](3*v^2+2).list()
            [2.0, 0.0, 3.0]
            sage: CDF['v'](0).roots(), [m for z,m in CDF['v']((v-1)^2).roots()]
            ([], [1, 1])
        """
        sa = _sa()
        base = self.base_ring()
        R = base if ring is None else ring
        if not self:
            if not is_inexact_field(R):
                raise NotImplementedError("root finding for this polynomial not implemented")
            if _info(base)[0]:
                return []
            from _sage_numfun import PariError
            raise PariError("zero polynomial in roots")
        if base is sa.CDF and R is sa.CDF:
            # CDF uses numerical companion roots. Count equal doubles,
            # including exact zeroes, after rounding, not before solving.
            import numpy as np
            counts = {}
            # (Sagebrush's np.roots refines the roots; another NumPy's, under CPython, gives the eigenvalues itself)
            companion = getattr(np, "_companion_roots", np.roots)
            for z in companion([complex(c) for c in reversed(self._c)]).tolist():
                z = complex(z)
                counts[z] = counts.get(z, 0) + 1
            order = sorted(counts, key=lambda z: (bool(z.imag), z.real, z.imag))
            out = [(R(z.real, z.imag), sa.Integer(counts[z])) for z in order]
            return out if multiplicities else [z for z, _ in out]
        if R is sa.QQ:
            if self._ring._complex:
                raise NotImplementedError(("embedding of {} into {} has no implemented section", R, base))
            return self.change_ring(R).roots(multiplicities=multiplicities)
        if not is_inexact_field(R):
            raise NotImplementedError("roots in %s are not available in sagebrush yet" % R)
        from _sage_matrix import _collect_roots
        out = _collect_roots(self._coordinates(R), R)
        return out if multiplicities else [r for r, _ in out]

    def _component(self, part):
        double, _, p = _info(self.base_ring())
        P = PolynomialRing_inexact(_field(double, False, p), self.variable_name())
        return P([getattr(c, part)() for c in self._c])

    def real(self):
        """The polynomial of real parts of the coefficients.

        EXAMPLES::

            sage: CC['u']([CC(2, 3), CC(0, 2)]).real()  # sagebrush only
            2.00000000000000
        """
        return self._component("real")

    def imag(self):
        """The polynomial of imaginary parts of the coefficients.

        EXAMPLES::

            sage: CC['u']([CC(2, 3), CC(0, 2)]).imag()  # sagebrush only
            2.00000000000000*u + 3.00000000000000
        """
        return self._component("imag")

    def factor(self):
        """Monic factors in coefficient order, with leading coefficient as unit.

        EXAMPLES::

            sage: t = polygen(RealField(16), 't')
            sage: ((t^2 + 2)*(t - 3)^2).factor()
            (t - 3.000)^2 * (t^2 + 2.000)
        """
        from _sage_poly import PolyFactorization
        if not self:
            raise ArithmeticError("factorization of 0 is not defined")
        B = self.base_ring()
        P = self._ring
        items = []
        if P._complex:
            # (the certified roots over CDF as well, where roots() is numerical)
            from _sage_matrix import _collect_roots
            for z, e in _collect_roots(self._coordinates(B), B):
                items.append((P([B(0) - z, 1]), e))  # (0 - z: a zero without a sign, as Sage's)
        else:
            roots = self._coordinates(B, quadratics=True)
            for x, norm, e in roots:
                items.append((P([norm, B(0) - 2*x, 1] if norm else [B(0) - x, 1]), e))

        def key(item):
            f, _ = item
            return (f.degree(), [(c.real(), c.imag()) for c in reversed(f._c)])

        return PolyFactorization(items, self._c[-1], field=True, sort_key=key)

    def change_ring(self, R):
        """The polynomial over R, coefficient by coefficient.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: (1.5*t^2 + 1).change_ring(QQ), (1.5*t^2 + 1/3).change_ring(RDF)
            (3/2*t^2 + 1, 1.5*t^2 + 0.3333333333333333)
        """
        P = self._ring.change_ring(R)
        return P([R(c) for c in self._c])

    def truncate(self, n):
        """The terms of degree below n.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: (t^3 + 2*t + 1).truncate(2)
            2.00000000000000*t + 1.00000000000000
        """
        return PolynomialInexact(self._ring, self._c[:max(int(n), 0)])

    def shift(self, n):
        """self times t^n (n < 0: the terms of degree n and up, divided by t^n).

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: (t^3 + 2*t + 1).shift(1)
            t^4 + 2.00000000000000*t^2 + t
        """
        n = int(n)
        if n >= 0:
            if self._c:
                _admit(len(self._c) + n, "Shifting a polynomial of degree %d by %d" % (len(self._c) - 1, n))
            return PolynomialInexact(self._ring, [self._ring._base(0)] * n + self._c if self._c else [])
        return PolynomialInexact(self._ring, self._c[-n:])

    def reverse(self):
        """The coefficients in reverse order.

        EXAMPLES::

            sage: R.<t> = RR[]
            sage: (t^3 + 2*t).reverse()
            2.00000000000000*t^2 + 1.00000000000000
        """
        return PolynomialInexact(self._ring, self._c[::-1])

    # ---- exact in the coefficients as they stand, rounded at the end; see _Gauss
    def _meeting(self, other, name):
        """self and other in the ring where they meet."""
        if isinstance(other, PolynomialInexact):
            return self._operands(other, False, name)
        if hasattr(other, "variable_name") and hasattr(other, "list"):
            # (a polynomial over ZZ, QQ, AA, QQbar: its coefficients in the common field)
            if other.variable_name() != self._ring._name:
                self._refuse_parents(other, False, name)
            if other.base_ring().characteristic():
                raise TypeError("no conversion of %r to %r" % (other, self._ring))
            S, B = self._ring, other.base_ring()
            nf = _sys.modules.get("_sage_nf")
            if _number_field(B) or nf is not None and nf._is_tower_field(B):
                F = _place_beside(B, S._base)
                if F is None:
                    raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (S, other.parent()))
                S = self._ring_over(F)
            elif type(B).__name__ == "_AlgebraicField":
                S = self._ring_over(_meet_scalar(S._base, "I", None))
            from _sage_poly import _dense_beside
            S = _dense_beside(S, other)
            return self._in(S), S([_conv(S._base, c) for c in other.list()])
        if type(other).__name__ in ("AlgebraicReal", "AlgebraicNumber"):
            # (+, *, / and == with these are theirs, _sage_qqbar)
            S = self._ring if type(other).__name__ == "AlgebraicReal" else self._ring_over(_meet_scalar(self._ring._base, "I"))
            return self._in(S), S([_conv(S._base, other)])
        f = _foreign(other)
        if f is not None and _number_field(f[1]) and _place_beside(f[1], self._ring._base) is None:
            raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (self._ring, f[1]))
        p = None if isinstance(other, (str, type(None))) or type(other).__name__ == "Expression" else self._operands(other, False, name)
        if p is None:
            raise TypeError("no conversion of %r to %r" % (other, self._ring))
        return p

    def gcd(self, other):
        """The monic greatest common divisor. The coefficients are taken as
        the rational numbers that they are; only the result is rounded.

        EXAMPLES::

            sage: x = RR['x'].gen(); f = (x - 1)^2*(x - 2); f.gcd(f.derivative()), f.is_squarefree()
            (x - 1.00000000000000, False)
            sage: (x^2 - 2).gcd(x - sqrt(2.0))  # sqrt(2.0)^2 isn't 2
            1.00000000000000
        """
        f, g = self._meeting(other, "gcd")
        A, B = _integral(f)[0], _integral(g)[0]
        return _monic(f._ring, _common(A, B)) if A or B else f

    def lcm(self, other):
        """The monic least common multiple, computed as gcd is."""
        f, g = self._meeting(other, "lcm")
        A, B = _integral(f)[0], _integral(g)[0]
        if not A or not B:
            return f._ring.zero()
        return _monic(f._ring, _times(A, _quotient(_primitive(B), _common(A, B))))

    def xgcd(self, other):
        """(g, s, t) with g = s*self + t*other the monic greatest common
        divisor, computed as gcd is.

        EXAMPLES::

            sage: x = RR['x'].gen(); ((x - 1)*(x - 3)).xgcd(x^2 - 1)
            (x - 1.00000000000000, -0.250000000000000, 0.250000000000000)
        """
        f, g = self._meeting(other, "xgcd")
        S, K = f._ring, f._ring._base
        (A, c), (B, d) = _integral(f), _integral(g)
        if not A or not B:
            C, e = (A, c) if A else (B, d)
            one = S([_rounded(K, C[-1] ** 0, C[-1], 1 / e)]) if C else S.zero()
            return (_monic(S, C) if C else f, one, S.zero()) if A or not B else (_monic(S, C), S.zero(), one)
        if len(A) >= len(B):
            _, G, s, t = _subresultants(A, B, True)
        else:
            _, G, t, s = _subresultants(B, A, True)
        return (_monic(S, G), S([_rounded(K, x, G[-1], 1 / c) for x in s]), S([_rounded(K, x, G[-1], 1 / d) for x in t]))

    def resultant(self, other):
        """The resultant, computed as gcd is.

        EXAMPLES::

            sage: x = RR['x'].gen(); ((x - 1)^2*(x - 2)).resultant(x - 1), (x^2 - 5*x + 6).resultant(CC['x'].gen() - CC.gen())
            (0.000000000000000, 5.00000000000000 - 5.00000000000000*I)
        """
        f, g = self._meeting(other, "resultant")
        K = f._ring._base
        (A, c), (B, d) = _integral(f), _integral(g)
        if not A or not B:
            return K(0)
        m, n = len(A) - 1, len(B) - 1
        r = _subresultants(A, B)[0] if m >= n else _subresultants(B, A)[0]
        return _rounded(K, -r if m < n and m * n % 2 else r, r ** 0, c ** n * d ** m)

    def discriminant(self):
        """The discriminant, computed as gcd is.

        EXAMPLES::

            sage: x = RR['x'].gen(); (x^2 - 3*x + 1).discriminant(), ((x - 1)^2*(x - 2)).discriminant()
            (5.00000000000000, 0.000000000000000)
        """
        A, c = _integral(self)
        n = len(A) - 1
        if n < 1:
            return self._ring._base(0) if A else self
        r = _subresultants(A, _derived(A))[0]
        return _rounded(self._ring._base, -r if n * (n - 1) // 2 % 2 else r, A[-1], c ** (2 * n - 2))

    def is_squarefree(self):
        """Whether no square of a polynomial of positive degree divides self,
        decided as in gcd."""
        A = _integral(self)[0]
        return len(A) < 2 or len(_common(A, _derived(A))) == 1

    def radical(self):
        """self without its repeated factors, computed as gcd is.

        EXAMPLES::

            sage: x = RR['x'].gen(); (3*(x - 1)^2*(x - 2)).radical()
            3.00000000000000*x^2 - 9.00000000000000*x + 6.00000000000000
        """
        A, c = _integral(self)
        if not A:
            raise ZeroDivisionError("the radical of 0 is not defined")
        A = _primitive(A)
        w = _quotient(A, _common(A, _derived(A)))
        return self._scaled(w)

    def _scaled(self, w):
        """The polynomial w with self's leading coefficient."""
        A, c = _integral(self)
        return self._ring([_rounded(self._ring._base, x * A[-1], w[-1], c) for x in w])

    def squarefree_decomposition(self):
        """The factorization of self into powers of squarefree polynomials,
        computed as gcd is. The leading coefficient is in the part of exponent
        1 if there is one, as in Sage.

        EXAMPLES::

            sage: x = RR['x'].gen(); f = 2*(x - 1)^2*(x - 3); F = f.squarefree_decomposition(); F, F.value() == f
            ((2.00000000000000*x - 6.00000000000000) * (x - 1.00000000000000)^2, True)
        """
        from _sage_poly import PolyFactorization
        S, A = self._ring, _integral(self)[0]
        if not A:
            raise ValueError("square-free decomposition of 0 is not defined")
        if len(A) == 1:
            return PolyFactorization([], self._c[0], field=True)
        items = [(self._scaled(P) if i == 1 else _monic(S, P), i) for P, i in _squarefree_parts(A)]
        return PolyFactorization(items, S.one() if items[0][1] == 1 else S([self._c[-1]]), field=True, by_exponent=True)

    def number_of_terms(self):
        """The number of coefficients that are not 0."""
        return _sa().Integer(sum(1 for c in self._c if _nonzero(c)))

    def valuation(self, p=None):
        """The multiplicity of the root 0, or of the polynomial p in self, decided
        as in gcd; for p = infinity minus the degree.

        EXAMPLES::

            sage: x = RR['x'].gen(); f = (x - 1)^2*x; f.valuation(), f.valuation(x - 1), f.valuation(infinity)
            (1, 2, -3)
        """
        sa = _sa()
        if not self._c:
            return sa.infinity
        if p is None:
            return sa.Integer(next(i for i, c in enumerate(self._c) if _nonzero(c)))
        if p is sa.infinity:
            return sa.Integer(-self.degree())
        if isinstance(p, str):
            raise AttributeError("%r is no polynomial" % (p,))
        if not hasattr(p, "degree"):
            raise TypeError("%r is no polynomial" % (p,))
        f, g = self._meeting(p, "valuation")
        A, B = _integral(f)[0], _integral(g)[0]
        if not B:
            raise ZeroDivisionError("the valuation at 0 is not defined")
        if len(B) < 2:
            raise ArithmeticError("the polynomial must have positive degree")
        B, n = _primitive(B), 0
        while True:
            A = _quotient(A, B)
            if A is None:
                return sa.Integer(n)
            n += 1

    def items(self):
        """The pairs (exponent, coefficient) of the terms."""
        return self.dict().items()

    def padded_list(self, n=None):
        """The first n coefficients, with zeros after the last one (without n all of them).

        EXAMPLES::

            sage: x = RDF['x'].gen(); (x^2 + 3).padded_list(4), (x^2 + 3).padded_list(1)
            ([3.0, 0.0, 1.0, 0.0], [3.0])
        """
        if n is None:
            return list(self._c)
        n = int(_sa().Integer(n))
        if n < 0:
            raise ValueError("the length must not be negative")
        return (self._c + [self._ring._base(0)] * (n - len(self._c)))[:n]

    def trailing_coefficient(self):
        """The coefficient of the lowest term."""
        for c in self._c:
            if _nonzero(c):
                return c
        raise ValueError("0 has no trailing coefficient")

    def monomial_coefficient(self, m):
        """The coefficient at the degree of the polynomial m."""
        if not hasattr(m, "variable_name"):
            raise TypeError("%r is no polynomial" % (m,))
        m = self._ring(m)
        return self[m.degree()] if m else self._ring._base(0)

    def is_one(self):
        return self == 1

    def is_term(self):
        """Whether self has exactly one term.

        EXAMPLES::

            sage: x = RR['x'].gen(); [(f.is_term(), f.is_monomial(), f.is_gen()) for f in (2*x^3, x^3, x, x + 1)]
            [(True, False, False), (True, True, False), (True, True, True), (False, False, False)]
        """
        return self.number_of_terms() == 1

    def is_monomial(self):
        return self.is_term() and self._c[-1] == 1

    def is_gen(self):
        return len(self._c) == 2 and self.is_monomial()

    def is_irreducible(self):
        """Whether self is irreducible: of degree 1, or real of degree 2
        with a negative discriminant, whose sign is decided as in gcd.

        EXAMPLES::

            sage: x = RR['x'].gen(); [f.is_irreducible() for f in (x - 1/3, x^2 + 1, x^2 - 2*x + 1, x^4 + 1, 5*x^0)]
            [True, True, False, False, False]
        """
        A = _integral(self)[0]
        return len(A) == 2 or len(A) == 3 and not self._ring._complex and A[1] ** 2 < 4 * A[0] * A[2]

    def multiplication_trunc(self, other, n):
        """The terms of self*other of degree below n (all of them for n < 0).

        EXAMPLES::

            sage: x = RR['x'].gen(); (x^2 + x + 1).multiplication_trunc(x - 2, 2)
            -x - 2.00000000000000
        """
        f, g = self._meeting(other, "multiplication_trunc")
        n = int(_sa().Integer(n))
        return f * g if n < 0 else (f.truncate(n) * g.truncate(n)).truncate(n)

    def pseudo_quo_rem(self, other):
        """(q, r) with l^k*self = q*other + r, l the leading coefficient of
        other and k = deg(self) - deg(other) + 1, computed as gcd is.

        EXAMPLES::

            sage: x = RR['x'].gen(); (x^2 + 1).pseudo_quo_rem(3*x - 1), x.pseudo_quo_rem(x^2)
            ((3.00000000000000*x + 1.00000000000000, 10.0000000000000), (0, x))
        """
        f, g = self._meeting(other, "pseudo_quo_rem")
        if not g:
            raise ZeroDivisionError("pseudo-division by zero")
        S = f._ring
        k = len(f._c) - len(g._c) + 1
        if not f or k == 0:
            return S.zero(), f
        (A, c), (B, d) = _integral(f), _integral(g)
        if k < 0:
            return S.zero(), S([_rounded(S._base, x, B[-1] ** -k, c / d ** -k) for x in A])
        Q, R, m = _pseudo_quo_rem(A, B)
        return tuple(S([_rounded(S._base, x, m ** 0, e) for x in C]) for C, e in ((Q, c * d ** (k - 1)), (R, c * d ** k)))

    def sylvester_matrix(self, other, variable=None):
        """The Sylvester matrix. (variable is for polynomials in several
        variables; there is only one here.)

        EXAMPLES::

            sage: x = RDF['x'].gen(); (x^2 + 3).sylvester_matrix(2*x - 1)
            [ 1.0  0.0  3.0]
            [ 2.0 -1.0  0.0]
            [ 0.0  2.0 -1.0]
        """
        f, g = self._meeting(other, "sylvester_matrix")
        if not f or not g:
            raise ValueError("the Sylvester matrix is not defined for 0")
        m, n, z = f.degree(), g.degree(), f._ring._base(0)
        rows = [[z] * i + h._c[::-1] + [z] * (k - 1 - i) for h, k in ((f, n), (g, m)) for i in range(k)]
        return _sa().matrix(f._ring._base, m + n, m + n, [c for r in rows for c in r])

    def subresultants(self, other):
        """The subresultants that are not 0, the lowest first, computed as gcd is.

        EXAMPLES::

            sage: x = RR['x'].gen(); (x^3 + 2*x + 1).subresultants(x^2 + 1), (x^2 - 1).subresultants(x - 1)
            ([2.00000000000000, x + 1.00000000000000], [])
        """
        # (L. Ducos, Optimizations of the subresultant algorithm, J. Pure Appl. Algebra 145, 2000)
        f, g = self._meeting(other, "subresultants")
        if not f or not g:
            raise ZeroDivisionError("pseudo-division by zero")
        if len(f._c) < len(g._c):
            f, g = g, f
        S, m, n = f._ring, f.degree(), g.degree()
        (A, c), (B, d) = _integral(f), _integral(g)
        r = []

        def found(i, C):  # (the i-th has degree n - i in A's coefficients and m - i in B's)
            r.append(S([_rounded(S._base, x, s ** 0, c ** (n - i) * d ** (m - i)) for x in C]))

        def remainder(A, B):
            C = _pseudo_quo_rem(A, B)[1]
            return C if (len(A) - len(B)) % 2 else [-x for x in C]

        if n:
            s = B[-1] ** (m - n)
            A, B = B, remainder(A, B)
            while B:
                k = len(A) - len(B)
                found(len(A) - 2, B)
                C = B
                if k > 1:
                    C = [x * B[-1] ** (k - 1) // s ** (k - 1) for x in B]
                    found(len(B) - 1, C)
                if len(B) == 1:
                    break
                e = s ** k * A[-1]
                A, B = C, [x // e for x in remainder(A, B)]
                s = A[-1]
        return r[::-1]

    def inverse_mod(self, m):
        """The inverse modulo m, computed as gcd is.

        EXAMPLES::

            sage: x = RR['x'].gen(); x.inverse_mod(x^2 + 2), power_mod(x + 1, 3, x^2 + 2)
            (-0.500000000000000*x, x - 5.00000000000000)
            sage: (x - 1).inverse_mod(x^2 - 1)
            Traceback (most recent call last):
            ...
            ValueError: x - 1.00000000000000 is not invertible modulo x^2 - 1.00000000000000
        """
        f, g = self._meeting(m, "inverse_mod")
        if not g:
            raise ZeroDivisionError("the modulus is 0")
        if len(g._c) == 1:
            raise ArithmeticError("the modulus must have positive degree")
        d, s, _ = f.xgcd(g)
        if not d or d.degree():
            raise ValueError("%s is not invertible modulo %s" % (f, g))
        if len(g._c) == 2:
            # (a constant: in the ring of self, unless it is not real)
            try:
                return s._in(self._ring)
            except TypeError:
                pass
        return s if len(s._c) < len(g._c) else s % g

    def _symbolic_(self, R=None):
        return _sa().SR(self)


def _power_trunc(self, n, prec):
    """The power n without the terms from x^prec on, with the field's rounding."""
    from _sage_ff import PolynomialRing_ff
    S = self._ring
    return S(PolynomialRing_ff(S._base, S._name)(self.list()).power_trunc(n, prec).list())


PolynomialInexact.power_trunc = _power_trunc


# ---- the methods that ask whether numbers are 0
#
# The coefficients of a polynomial over an inexact field are rational numbers
# (over a complex field Gaussian rationals).  gcd, resultant, ... are computed
# with these numbers exactly, by subresultants over ZZ or ZZ[i] (H. Cohen, A
# Course in Computational Algebraic Number Theory, 3.3), and only the result is
# rounded into the field.

class _Gauss:
    """a + b*i with integers a and b."""

    __slots__ = ("a", "b")

    def __init__(self, a, b=0):
        self.a, self.b = a, b

    def __bool__(self):
        return bool(self.a or self.b)

    def __eq__(self, o):
        return self.a == o.a and self.b == o.b

    __hash__ = None

    def __add__(self, o):
        return _Gauss(self.a + o.a, self.b + o.b)

    def __sub__(self, o):
        return _Gauss(self.a - o.a, self.b - o.b)

    def __neg__(self):
        return _Gauss(-self.a, -self.b)

    def __mul__(self, o):
        return _Gauss(self.a * o.a - self.b * o.b, self.a * o.b + self.b * o.a)

    def __pow__(self, n):
        r = _Gauss(1)
        for bit in bin(n)[2:]:
            r = r * r
            if bit == "1":
                r = r * self
        return r

    def __floordiv__(self, o):
        """The nearest quotient: the quotient where the division is exact."""
        n = o.a * o.a + o.b * o.b
        return _Gauss((2 * (self.a * o.a + self.b * o.b) + n) // (2 * n), (2 * (self.b * o.a - self.a * o.b) + n) // (2 * n))


def _fractions(c):
    """The real and the imaginary part of a coefficient."""
    r = []
    for x in (c,) if isinstance(c, float) or hasattr(c, "exact_rational") else (c.real(), c.imag()):
        try:
            r.append(_F(x.exact_rational()) if hasattr(x, "exact_rational") else _F(*float(x).as_integer_ratio()))
        except (ValueError, OverflowError):
            raise ValueError("the coefficients must be finite, not %s" % (c,)) from None
    return r[0], r[1] if len(r) > 1 else _F(0)


def _content(A):
    """A greatest common divisor of integers or Gaussian integers."""
    if type(A[0]) is int:
        return _gcd(*A)
    n = _gcd(*(x for c in A for x in (c.a, c.b)))
    g = _Gauss(0)
    for c in A:
        c = _Gauss(c.a // n, c.b // n)
        while c:
            g, c = c, g - (g // c) * c
    return _Gauss(g.a * n, g.b * n)


def _primitive(A):
    c = _content(A)
    return [x // c for x in A]


def _integral(f):
    """(A, c): the coefficients of f are those of A, integers or Gaussian
    integers, times the rational number c."""
    parts = [_fractions(x) for x in f._c]
    d = 1
    for p in parts:
        for x in p:
            d = max(d, x.denominator)  # (powers of 2)
    ints = [(int(x * d), int(y * d)) for x, y in parts]
    n = _gcd(*(x for p in ints for x in p)) or 1
    if f._ring._complex:
        return [_Gauss(x // n, y // n) for x, y in ints], _F(n, d)
    return [x // n for x, _ in ints], _F(n, d)


def _strip(A):
    while A and not A[-1]:
        A.pop()
    return A


def _pseudo_quo_rem(A, B):
    """(Q, R, m) with m*A = Q*B + R, m = lc(B)^(deg A - deg B + 1)."""
    l, n, k = B[-1], len(B), len(A) - len(B) + 1
    m, R, Q = l ** k, list(A), [None] * k
    for i in range(k - 1, -1, -1):
        c = R.pop()
        Q[i] = c * l ** i
        R = [x * l for x in R]
        for j in range(n - 1):
            R[i + j] = R[i + j] - c * B[j]
    return Q, _strip(R), m


def _times(A, B):
    r = [A[0] - A[0]] * (len(A) + len(B) - 1) if A and B else []
    for i, a in enumerate(A):
        if a:
            for j, b in enumerate(B):
                r[i + j] = r[i + j] + a * b
    return r


def _minus(A, B):
    n = max(len(A), len(B))
    z = (A or B)[0] - (A or B)[0] if n else 0
    return _strip([(A[i] if i < len(A) else z) - (B[i] if i < len(B) else z) for i in range(n)])


def _subresultants(A, B, cofactors=False):
    """(resultant, G, s, t) for A and B, not 0, deg A >= deg B: the last
    remainder G that isn't 0 is s*A + t*B (None without cofactors)."""
    one = A[-1] ** 0
    g = h = one
    negative = False
    a, b = ([one], []), ([], [one])
    while len(B) > 1:
        k = len(A) - len(B)
        if len(A) % 2 == 0 == len(B) % 2:
            negative = not negative
        Q, R, m = _pseudo_quo_rem(A, B)
        if not R:
            return one - one, B, *(b if cofactors else (None, None))
        e = g * h ** k
        if cofactors:
            a, b = b, tuple([x // e for x in _minus([m * x for x in u], _times(Q, v))] for u, v in zip(a, b))
        A, B = B, [x // e for x in R]
        g = A[-1]
        if k:
            h = g ** k // h ** (k - 1)
    k = len(A) - 1
    r = B[0] ** k // h ** (k - 1) if k else one
    return -r if negative else r, B, *(b if cofactors else (None, None))


# a prime that is 1 modulo 4, and a root of -1
_P, _ROOT = 2**61 - 31, 583529827753931384


def _coprime_mod_p(A, B):
    """True only for coprime A and B: their images modulo a prime are, and
    one of them has kept its degree."""
    n = len(A), len(B)
    A, B = (_strip([c % _P if type(c) is int else (c.a + c.b * _ROOT) % _P for c in C]) for C in (A, B))
    if len(A) < n[0] and len(B) < n[1]:
        return False
    while B:
        v = pow(B[-1], -1, _P)
        while len(A) >= len(B):
            c, k = A[-1] * v % _P, len(A) - len(B)
            for i, x in enumerate(B):
                A[k + i] = (A[k + i] - c * x) % _P
            _strip(A)
        A, B = B, A
    return len(A) == 1


def _common(A, B):
    """A primitive greatest common divisor of A and B, not both 0."""
    if not A or not B:
        return _primitive(A or B)
    if len(A) < len(B):
        A, B = B, A
    if len(B) == 1 or _coprime_mod_p(A, B):
        return [B[-1] ** 0]
    G = _subresultants(_primitive(A), _primitive(B))[1]
    return _primitive(G) if len(G) > 1 else [G[0] ** 0]


def _quotient(A, B):
    """A/B, or None where B doesn't divide A, for a primitive B."""
    R, n, Q = list(A), len(B), []
    while len(R) >= n:
        c = R[-1] // B[-1]
        Q.append(c)
        k = len(R) - n
        if R[-1] - c * B[-1]:
            return None
        for i in range(n):
            R[k + i] = R[k + i] - c * B[i]
        R.pop()
    return None if any(R) else Q[::-1]


def cancelled(f, g):
    """f and g, not 0, without their common factor: the quotients are exact in the
    coefficients as they stand and rounded once; f and g themselves if they are coprime.

    EXAMPLES::

        sage: from _sage_rpoly import cancelled; x = RR['x'].gen(); g = 7*x - 10^6  # sagebrush only
        sage: cancelled(g*x^4, g), cancelled(3*x^2 - 3, 2*x + 2)  # sagebrush only
        ((x^4, 1.00000000000000), (3.00000000000000*x - 3.00000000000000, 2.00000000000000))
    """
    if not f or not g:
        return f, g
    (A, c), (B, d) = _integral(f), _integral(g)
    C = _common(A, B)
    if len(C) < 2:
        return f, g
    S = f._ring
    return tuple(S([_rounded(S._base, x, x ** 0, e) for x in _quotient(P, C)]) for P, e in ((A, c), (B, d)))


def _derived(A):
    return [_Gauss(i * c.a, i * c.b) if type(c) is _Gauss else i * c for i, c in enumerate(A)][1:]


def _squarefree_parts(A):
    """[(P, i)]: A is a constant times the product of the P^i, the P
    primitive, squarefree and coprime."""
    A = _primitive(A)
    c, i, r = _common(A, _derived(A)), 1, []
    w = _quotient(A, c)
    while len(w) > 1:
        y = _common(w, c)
        if len(y) < len(w):
            r.append((_quotient(w, y), i))
        w, c, i = y, _quotient(c, y), i + 1
    return r


def _rounded(K, c, d, scale=1):
    """scale*c/d, for integers or Gaussian integers c and d, in the field K."""
    QQ = _sa().QQ
    if type(c) is int:
        return K(QQ(scale * _F(c, d)))
    n = d.a * d.a + d.b * d.b
    return K(QQ(scale * _F(c.a * d.a + c.b * d.b, n)), QQ(scale * _F(c.b * d.a - c.a * d.b, n)))


def _monic(S, A):
    """The polynomial A in the ring S, divided by its leading coefficient."""
    return S([_rounded(S._base, c, A[-1]) for c in A])


def _chash(c):
    """A coefficient's hash, as Sage hashes an element of RR, CC, RealField(p) or
    ComplexField(p): through its double (Sage 10.10: hash(RealField(100)(1/3)) is
    hash(float(...)), so RealField(100)['t']([2^60 + 1]) and ZZ['t']([2^60 + 1])
    are equal with different hashes, and ComplexField(100)['t']([1/3]) hashes as
    RealField(100)['t']([1/3]); a complex number with imaginary part 0 hashes as its
    real part, as Python's)."""
    if hasattr(c, "imag") and callable(getattr(c, "imag", None)):
        return hash(complex(c))
    if isinstance(c, complex):
        return hash(c.real) if c.imag == 0 else hash(c)
    return hash(c)


def _inverse(F, c):
    """1/c in F, as Sage's polynomials take it: CDF's own inverse (GSL's); over CC and
    ComplexField(p) the conjugate over the norm x^2 + y^2, each step rounded (so 1/0.1
    is 9.999999999999998 in CC); over a real field 1/c."""
    d, cplx, _ = _info(F)
    if d and cplx:
        return ~c
    if cplx:
        x, y = c.real(), c.imag()
        n = x * x + y * y
        return F(x / n, -y / n)
    return F(1) / c


def _reciprocal(c):
    """1/c in the number c's own field (QQ for an integer), or None for 0 and for what is
    no real or complex number."""
    s = _scalar(c)
    if s is None or s == "I" or not c:
        return None
    if s == "exact":
        return _sa().QQ(1) / c
    P = _inexact_parent(c)
    return ~P(c) if s[1] else P(1) / P(c)


def _placed(cs, x, A, F):
    """The value at the real number x, given by position, of the polynomial with the coefficients
    cs in the real field A, in the field F: at F's precision, each step rounded once and the way A
    rounds, as Sage.  At 1 the coefficients are added up from the constant one, at -1 the even ones,
    from which the odd ones are taken: a root there is found also where Horner's rule leaves a
    rounding error, as (t - 1)*(t^2 + 1/3) over RealField(100) at RR(1).  None where Horner's rule
    in F gives the same, and for an infinity or a NaN."""
    P = _inexact_parent(x)
    near = F is A and (P is None or P is A or _info(P)[0])
    if near:
        # (an integer, a rational and an element of RDF or a Python float are taken into A first,
        # where 1 + 2^-60 is 1)
        x = A(x)
    unit = 1 if x == 1 else -1 if x == -1 else 0
    if near and not unit:
        return None
    if any(c.is_infinity() or c.is_NaN() for c in (x, *cs)):
        return None
    prec, way = int(F.precision()), _rounding(A)
    # (a number n*2^e as (sign, n, e), with the sign of a zero)
    parts = lambda c: [int(k) for k in c.sign_mantissa_exponent()]
    x, cs = parts(x), [parts(c) for c in cs]

    def rounded(s, n, e):
        k = n.bit_length() - prec
        if k <= 0:
            return s, n, e
        q, r = n >> k, n & ((1 << k) - 1)
        if way == "RNDN":
            up = r > 1 << k - 1 or r == 1 << k - 1 and q & 1
        else:
            up = r and (way == "RNDA" or way == "RNDU" and s > 0 or way == "RNDD" and s < 0)
        return s, q + 1 if up else q, e + k

    def add(a, c, sign=1):
        (s, n, e), (u, m, f) = a, c
        u *= sign
        if n and m:
            # (a number far below the other's last bit: a bit well below it rounds the same way)
            low = max(e, f) - prec - 64
            if e + n.bit_length() < low:
                n, e = 1, low
            elif f + m.bit_length() < low:
                m, f = 1, low
        else:
            e, f = (e, e) if n else (f, f)
        g = min(e, f)
        t = s * (n << e - g) + u * (m << f - g)
        # (0 is -0 from two of them, and from opposite numbers where the field rounds down)
        return rounded((1 if t > 0 else -1) if t else s if s == u and not n else -1 if way == "RNDD" else 1, abs(t), g)

    v = rounded(*(cs[0] if unit else cs[-1]))
    if unit == 1:
        for c in cs[1:]:
            v = add(v, c)
    elif unit:
        for c in cs[2::2]:
            v = add(v, c)
        for c in cs[1::2]:
            v = add(v, c, -1)
    else:
        for c in reversed(cs[:-1]):
            v = add(rounded(v[0] * x[0], v[1] * x[1], v[2] + x[2]), c)
    r = F(v[1]) * F(2) ** v[2]
    return r if v[0] > 0 else -r


def _add(a, b):
    n, m = len(a._c), len(b._c)
    c = [a._c[i] + b._c[i] for i in range(min(n, m))]
    c += a._c[m:] if n > m else b._c[n:]
    return PolynomialInexact(a._ring, c)


def _sub(a, b):
    n, m = len(a._c), len(b._c)
    c = [a._c[i] - b._c[i] for i in range(min(n, m))]
    c += a._c[m:] if n > m else [-x for x in b._c[n:]]
    return PolynomialInexact(a._ring, c)


def _negative_zero(c):
    """Whether c, a real or complex number, has -0.0 as its real or imaginary part."""
    import math
    return any(not x and math.copysign(1.0, float(x)) < 0 for x in (c.real(), c.imag()))


def _mul(a, b):
    """The product, as Sage's: coefficient k is the sum over i ascending of a_i b_(k-i),
    from its first term."""
    x, y = a._c, b._c
    if not x or not y:
        return PolynomialInexact(a._ring, [])
    n, m = len(x), len(y)
    _admit(n + m - 1, "A product of polynomials of degrees %d and %d" % (n - 1, m - 1))
    r = []
    for k in range(n + m - 1):
        s = None
        for i in range(max(0, k - m + 1), min(k, n - 1) + 1):
            p = x[i] * y[k - i]
            s = p if s is None else s + p
        r.append(s)
    return PolynomialInexact(a._ring, r)


def _square(a):
    """a*a, as Sage's: over RR and RealField(p) the product; over RDF, CDF, CC and
    ComplexField(p), for i descending, a_i^2 into coefficient 2i, then 2 a_i a_j (j > i)
    added to coefficient i + j, which starts at 0."""
    x = a._c
    d, cplx, _ = _info(a._ring._base)
    if not x:
        return a
    n = len(x)
    _admit(2 * n - 1, "A square of a polynomial of degree %d" % (n - 1))
    if not d and not cplx:
        return _mul(a, a)
    z = a._ring._base(0)
    r = [z] * (2 * n - 1)
    for i in range(n - 1, -1, -1):
        r[2 * i] = x[i] * x[i]
        for j in range(i + 1, n):
            # (doubled part by part, p + p: the signs of zero parts are Sage's)
            p = x[i] * x[j]
            r[i + j] = r[i + j] + (p + p)
    return PolynomialInexact(a._ring, r)


# (the classes of the inexact numbers an exact polynomial lifts to, and of
# their fields, by module and name: a module not loaded has no instances)
_LIFT_NUMBERS = (("_sage_lang", ("RealNumber", "_RealLiteral", "_RealDigits", "_RealBig")),
                 ("_sage_real", ("RealNumberMP", "_RealLiteralMP", "ComplexNumberMP")),
                 ("_sage_rdf", ("RealDoubleElement", "ComplexDoubleElement")),
                 ("_sage_matrix", ("ComplexNumber",)))
_LIFT_FIELDS = (("_sage_lang", ("_RealField",)), ("_sage_real", ("RealField_", "ComplexField_")),
                ("_sage_rdf", ("RealDoubleField_", "ComplexDoubleField_")), ("_sage_matrix", ("ComplexField_",)))


def _known(t, table):
    """Whether the class t is one of table's, by identity (no hook of t or
    of its metaclass runs)."""
    for mod, names in table:
        m = _sys.modules.get(mod)
        if m is not None:
            d = m.__dict__
            for name in names:
                if d.get(name) is t:
                    return True
    return False


_REAL_COMPLEX = _LIFT_NUMBERS + (("_sage_real", ("RealIntervalElement", "_WideComplex")),
                                 ("_sage_qqbar", ("AlgebraicNumber", "AlgebraicReal")))
_DOUBLES = (("_sage_rdf", ("RealDoubleElement", "ComplexDoubleElement")),)
_FINITE = (("_sage_ff", ("IntegerMod", "IntegerMod_int", "IntegerMod_int64", "IntegerMod_gmp", "FiniteFieldElement")),)


def equals_number(coeffs, other, op=_operator.eq, univariate=True):
    """Whether the polynomial over ZZ or QQ with these coefficients (an
    iterator, the constant term first) equals other, a number of another
    parent (op _operator.ne: differs from it); None where other isn't one.
    They compare in the polynomials over other's parent, as in Sage, each
    coefficient converted first: over RDF and CDF (a Python float or complex
    too) one that underflows is 0 and drops out, and ZZ[t] meets GF(p) by its
    residues.  A NaN imaginary part is no difference, and a NaN is 0 as a
    coefficient over CDF, as in Sage.

    EXAMPLES::

        sage: R.<t> = QQ[]
        sage: R(1/2) == 0.5, R(1/3) == RR(1/3), CC(1) == R(1), t == 0.0
        (True, True, True, False)
        sage: 1 + t/10^400 == RDF(1), 1 + t/10^400 == RR(1)
        (True, False)
        sage: S.<x,y> = ZZ[]
        sage: S(6) == GF(5)(1), 5*x + 1 == GF(5)(1), S(1) == QQbar(1)
        (True, True, True)
    """
    t = type(other)
    finite = _known(t, _FINITE)
    if not (finite or t is float or t is complex or _known(t, _REAL_COMPLEX)):
        return None
    sa = _sa()
    c = next(coeffs, 0)
    ne = op is _operator.ne
    if finite:
        P = other.parent()
        return (bool(P(sa.Integer(c)) == other) and all(P(sa.Integer(a)) == 0 for a in coeffs)) != ne
    if t is float or t is complex or _known(t, _DOUBLES):
        double = sa._q_double
        if any(double(a) != 0 for a in coeffs):
            return ne
        c = double(c)
        if t is float or t.__name__ == "RealDoubleElement":
            return (c == float(other)) != ne
        z = complex(other)
        x, y = z.real, z.imag
        real = y == 0 or y != y
        if c == 0 or real and (x == 0 or x != x):
            return (c == 0 and real and (x == 0 or x != x)) != ne
        return (real and x == c) != ne
    if any(a != 0 for a in coeffs):
        return ne
    if t.__name__ in ("ComplexNumber", "ComplexNumberMP") and other.imag() != other.imag():
        if c == 0 and not univariate:
            # (no term of a multivariate polynomial, against one with a nonzero coefficient)
            return ne
        other = other.parent()(other.real())
    # (a rational, not an integer: it rounds to other's field)
    return bool(op(sa.QQ(c), other))


def lift(p, other):
    """An exact polynomial p (ZZ[t], QQ[t]) as one over the field of an inexact scalar
    other, as Sage's coercion (QQ[t] times RR(1.5) is over RR), else None.

    other is classified by the identity of its class (a Python float or
    complex, or one of Sagebrush's real and complex number classes, its
    parent read through that class's own method): no hook of an untrusted
    operand runs, and a subclass is declined."""
    t = type(other)
    if t is float:
        # (a Python float meets as RDF, a Python complex as CDF)
        s = (True, False, 53)
    elif t is complex:
        s = (True, True, 53)
    elif _known(t, _LIFT_NUMBERS):
        P = t.parent(other)
        if not _known(type(P), _LIFT_FIELDS):
            return None
        if _rounding(P) != "RNDN":
            # (a field that rounds up, down or to zero rounds the coefficients so too)
            return PolynomialRing_inexact(P, p.variable_name())(p)
        s = _info(P)
    else:
        return None
    d, c, prec = s
    B = _field(d, c, prec)
    return PolynomialRing_inexact(B, p.variable_name())(p)
