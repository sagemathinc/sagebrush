"""Mixed operands of power and Laurent series: the common coefficient ring.

A series meets another series, a polynomial in the series variable or a
number over the common ring of the two coefficient rings.  Conversion (R(f))
is more liberal and must not decide it: x over QQ plus x over RR was over
QQ, and x times the y of QQ['y'] was x^2.

(In its own module, imported at the first such operation.)
"""

from math import gcd

import _sage_series as _s

_POLY_RINGS = ("PolynomialRing_", "MPolynomialRing_", "PolynomialRing_ff_", "PolynomialRing_nf_", "PolynomialRingInexact")
_INEXACT = ("_RealField", "RealField_", "RealDoubleField_", "ComplexField_", "ComplexDoubleField_")


class Undecided(Exception):
    """No rule here for these rings: the caller converts, as for any other."""


def _is_poly_ring(P):
    return type(P).__name__ in _POLY_RINGS


def _is_fraction_field(P):
    return type(P).__name__ == "_FractionField"


def _kind(B):
    """What a coefficient ring is, or None."""
    sa, t = _s._sa(), type(B).__name__
    if B is sa.ZZ or B is sa.QQ:
        return "rational"
    if t in _INEXACT:
        return "inexact"
    if B is sa.AA or B is sa.QQbar:
        return "algebraic"
    if _s._number_field(B):
        return "nf"
    if _s._is_padic(B):
        return "padic"
    if t in ("IntegerModRing_", "FiniteField_ext"):
        return "finite"
    return None


def common_ring(A, B):
    """The common ring of two coefficient rings: QQ and RR meet in RR, QQ
    and ZZ['a'] in QQ['a'], QQ['a'] and QQ['b'] nowhere (None)."""
    if A is B or A == B:
        return A
    if _is_fraction_field(A) or _is_fraction_field(B):
        for P, C in ((A, B),) if _is_fraction_field(A) else ((B, A),):
            if C is _s._sa().QQ and P._R.base_ring() is _s._sa().ZZ:
                return P
        T = common_ring(*(P._R if _is_fraction_field(P) else P for P in (A, B)))
        T = T if T is None else _s._frac(T)
        if _is_poly_ring(T):
            raise NotImplementedError("the fraction field of %s is not available in sagebrush yet" % (T,))
        return A if T == A else B if T == B else T
    pa, pb = _is_poly_ring(A), _is_poly_ring(B)
    if pa or pb:
        if pa and pb:
            na, nb = _s._names(A), _s._names(B)
            if set(nb) <= set(na):
                P = A
            elif set(na) <= set(nb):
                P = B
            else:
                return None
            k = common_ring(A.base_ring(), B.base_ring())
        else:
            P, C = (A, B) if pa else (B, A)
            k = common_ring(P.base_ring(), C)
        if k is None:
            return None
        return P if k is P.base_ring() or k == P.base_ring() else P.change_ring(k)
    ka, kb = _kind(A), _kind(B)
    if ka is None or kb is None:
        raise Undecided
    if ka != kb and {ka, kb} <= {"nf", "algebraic", "inexact"}:
        # (they meet by an embedding, which the elements' arithmetic does not have)
        raise NotImplementedError("a common ring of %s and %s is not available in sagebrush yet" % (A, B))
    if type(A).__name__ == type(B).__name__ == "IntegerModRing_":
        g = gcd(int(A.characteristic()), int(B.characteristic()))
        return None if g == 1 else A if g == A.characteristic() else B if g == B.characteristic() else _s._sa().Zmod(g)
    for P, C in ((A, B), (B, A)):
        if C is _s._sa().QQ and _s._is_padic(P):
            return _s._frac(P)
    # (the elements' own arithmetic has the rule)
    try:
        T = _s._sa().parent(A(1) + B(1))
    except TypeError:
        return None
    return A if T == A else B if T == B else T


def target(R, o):
    """(base, laurent) of the common series ring of R and o's parent: o a
    series over another ring, a polynomial or a fraction of polynomials, or
    a number of a field.  A TypeError where there is none, Undecided where
    this module has no rule."""
    B, laurent = R._base, R._laurent
    if isinstance(o, _s.Series):
        P = o._R
        T = common_ring(B, P._base)
    else:
        P = o.parent()
        N = P._R if _is_fraction_field(P) else P
        if not _is_poly_ring(N):
            if _is_poly_ring(B):
                raise Undecided  # (Series._poly_target)
            T = common_ring(B, P)
        elif N is not P and (_is_poly_ring(B) or _is_fraction_field(B)) and set(_s._names(N)) <= set(_s._names(B._R if _is_fraction_field(B) else B)):
            T = common_ring(B, P)  # (1/a times a series over QQ['a'] is over its fraction field)
        elif _is_poly_ring(B) or _is_fraction_field(B):
            raise Undecided  # (Series._poly_target, and the base's own conversion)
        elif _s._names(N) == (R._name,):
            T = common_ring(B, N.base_ring())
            if N is not P and T is not None:
                # (a fraction may have a pole at 0: a Laurent series over a field)
                T, laurent = _s._frac(T), True
        elif _kind(B) is None:
            raise Undecided
        else:
            T = None  # (another variable: x*y was x^2)
    if T is None:
        raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (R, P))
    return B if T == B else T, laurent


def is_scalar(o, B):
    """Whether o is a number of a field, or a fraction of polynomials, that
    may move the coefficients out of the base B."""
    t = type(o).__name__
    if t == "FractionFieldElement":
        return True
    if t in ("NumberFieldElement", "AlgebraicNumber", "AlgebraicReal") or t == "pAdicCappedRelativeElement" and not _s._is_padic(B):
        return o.parent() is not B
    I = _s._inexact_parent(o)
    return I is not None and I is not B


def argument(f, x):
    """The series x over the common ring of its coefficients and f's: the
    ring of f(x)."""
    B, C = f._R._base, x._R._base
    if B is C:
        return x
    if _s._is_padic(B) and _s._is_padic(C) and B.prime() == C.prime():
        # (Zp's series in one over Qp; the argument's precision cap stays when they are both of a kind)
        return x if C._field or not B._field else x._over(C.fraction_field())
    try:
        T = common_ring(C, B)
    except Undecided:
        return x
    if T is None:
        if f._prec is not None:
            raise ValueError("Cannot substitute this value")
        raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (B, x._R))
    return x if T is C else x._over(T)


def equal_rational(f, o):
    """f == o when the exact one of the two has rational coefficients, which
    compare in any ring (without the embedding); None otherwise."""
    for g, h in ((f, o), (o, f)):
        P = g._R._base if isinstance(g, _s.Series) else g.parent()
        if _kind(P) not in ("nf", "algebraic") and not _is_fraction_field(P):
            continue
        try:
            g = g._over(_s._sa().QQ) if isinstance(g, _s.Series) else _s._sa().QQ(g)
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            continue
        return g == h if isinstance(g, _s.Series) else h == g
    return None
