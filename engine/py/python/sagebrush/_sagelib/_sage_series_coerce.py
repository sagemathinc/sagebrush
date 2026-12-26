"""Mixed operands of power and Laurent series: the common coefficient ring.

A series meets another series, a polynomial in the series variable or a
number over the common ring of the two coefficient rings.  Conversion (R(f))
is more liberal and must not decide it: x over QQ plus x over RR was over
QQ, and x times the y of QQ['y'] was x^2.

(In its own module, imported at the first such operation.)
"""

import cmath
from math import gcd, isqrt, lcm

import _parents
import _sage_series as _s

_POLY_RINGS = ("PolynomialRing_", "MPolynomialRing_", "PolynomialRing_ff_", "PolynomialRing_nf_", "PolynomialRingInexact", "PolynomialRing_padic_",
               "_PolynomialRingOverRing")
_REAL = ("_RealField", "RealField_", "RealDoubleField_")
_INEXACT = _REAL + ("ComplexField_", "ComplexDoubleField_")


class Undecided(Exception):
    """No rule here for these rings: the caller converts, as for any other."""


def _is_poly_ring(P):
    return type(P).__name__ in _POLY_RINGS


def _is_fraction_field(P):
    return type(P).__name__ == "_FractionField"


def _polynomials(P):
    return _is_poly_ring(P) or _is_fraction_field(P)


def _vars(P):
    """The variables of a polynomial ring or its fraction field, or of a ring of series and its
    coefficients, () for other rings."""
    if _s._series_base(P):
        return (P._name,) + _vars(P._base)
    return _s._names(P._R if _is_fraction_field(P) else P) if _polynomials(P) else ()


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
    if _s._finite(B):
        return "finite"
    return None


def _missing(A, B):
    return NotImplementedError("a common ring of %s and %s is not available in sagebrush yet" % (A, B))


# ---- number fields and their embeddings

def _embedded_real(K):
    """Whether the generator of the number field K is embedded as a real number; None when K has no
    embedding."""
    n = getattr(K, "_cyclotomic_order", None)
    if n is not None:
        return n <= 2
    e = getattr(K, "_emb", None)
    if not e:
        return None
    # (the text of the image can be another field's generator, named I or i)
    return "I" not in str(e) if K._embedding_key is None else K._real_embedding()


def _complexified(F):
    """The complex field of the precision of the real field F (F itself if complex)."""
    sa = _s._sa()
    if type(F).__name__ not in _REAL:
        return F
    if F is sa.RR:
        return sa.CC
    return sa.CDF if F is sa.RDF else sa.ComplexField(int(F.precision()))


def _embedding_ring(A, B):
    """The common ring of a number field or AA or QQbar with an inexact field, or of a number field
    with AA or QQbar: None when the number field has no embedding, or a complex one and B is AA."""
    sa = _s._sa()
    if _kind(A) == "inexact" or _kind(B) == "nf":
        A, B = B, A
    real = _embedded_real(A) if _kind(A) == "nf" else A is sa.AA
    if real is None:
        return None
    if _kind(B) == "algebraic":
        return B if real or B is sa.QQbar else None
    return B if real else _complexified(B)


def _order(K):
    return getattr(K, "_cyclotomic_order", None)


def _quadratic(K):
    """(a, b, D, e) for a quadratic field K whose generator is embedded as (-b + e sqrt(D))/(2 a),
    e = 1 or -1, sqrt(D) positive or i times a positive number; else None."""
    if K._n != 2 or _embedded_real(K) is None:
        return None
    d = lcm(*[int(t.denominator) for t in K._uf])
    c, b, a = (int(t * d) for t in K._uf)
    D = b * b - 4 * a * c
    if _order(K):
        e = 1  # (exp(2 pi i/n))
    else:
        e = 1 if (K._embedding_key is None or K._embedding_key[1] == 1) == (a > 0) else -1
    return a, b, D, e


def _generator_image(A, T):
    """The image of the generator of the number field A in the number field T that contains it, both
    embedded in the complex numbers: None when there is none, a NotImplementedError for fields this
    has no rule for (cyclotomic and quadratic fields, and copies of a field, have one)."""
    if _embedded_real(A) is None or _embedded_real(T) is None or T._n % A._n:
        return None
    m, n = _order(A), _order(T)
    if n:
        # (zeta_w, w = 2n for odd n, is -zeta_n^((n+1)/2))
        w = n if n % 2 == 0 else 2 * n
        zeta = lambda k: (T.gen() if w == n else -T.gen() ** ((n + 1) // 2)) ** (w // k)
        if m:
            return zeta(m) if w % m == 0 else None
    if not m and not n and A._uf == T._uf and A._n > 2 and A._chosen_root() == T._chosen_root():
        return T.gen()
    p, q = _quadratic(A), _quadratic(T)
    if p is None or q is None and not n:
        raise _missing(A, T)
    a, b, D, e = p
    if q is not None:
        a2, b2, D2, e2 = q
        t = D * D2
        if t < 0 or isqrt(t) ** 2 != t:
            return None  # (another quadratic field)
        root = (2 * a2 * T.gen() + b2) * _s._sa().QQ(e2 * isqrt(t)) / abs(D2)
    else:
        # (Q(sqrt(d)), d its discriminant, is in Q(zeta_n) if d divides n: sqrt(d) is a Gauss sum)
        d = int(A.discriminant())
        if w % d:
            return None
        z = zeta(abs(d))
        root = sum((T(int(_s._sa().kronecker(d, k))) * z ** k for k in range(abs(d))), T(0)) * isqrt(D // d)
    return (root * e - b) / (2 * a)


def _number_fields(A, B):
    """The common field of two number fields, which must contain the other."""
    try:
        # (the elements' own arithmetic: relative extensions)
        return _s._sa().parent(A(1) + B(1))
    except (TypeError, NotImplementedError):
        pass
    if B._n <= A._n:
        if _generator_image(B, A) is not None:
            return A
        return None
    return B if _generator_image(A, B) is not None else None


def embeds(T):
    """Whether converter() has the rule for elements of number fields in T."""
    return _kind(T) in ("nf", "algebraic", "inexact")


def converter(A, T):
    """The coercion of the coefficient ring A into T, a function.  For a number field A: rational
    elements, and all of them into a number field containing A (_generator_image); a
    NotImplementedError for the others (their values under the embedding)."""
    if T is A or not _s._number_field(A) or not embeds(T):
        return T
    image = None
    if _s._number_field(T):
        try:
            image = _generator_image(A, T)
        except NotImplementedError:
            pass

    def f(c):
        try:
            return T(_s._sa().QQ(c))
        except (TypeError, ValueError):
            pass
        if image is not None:
            s = T(0)
            for t in reversed(c.list()):
                s = s * image + T(t)
            return s
        if _s._number_field(T):
            try:
                return T(c)
            except (TypeError, ValueError):
                pass
        raise NotImplementedError("the value of %s in %s is not available in sagebrush yet" % (c, T))

    return f


def convert(c, T):
    return converter(c.parent(), T)(c)


# ---- the common ring

def common_ring(A, B):
    """The ring where the coefficient rings A and B meet by coercion, or None when there is none.  Undecided
    for the symbolic ring and kinds of rings not known here; a NotImplementedError where a
    common ring may exist that this program can't name.

    rewritten from public sources: Sage's reference manual (Coercion), printed answers of Sage 10.10.

    EXAMPLES::

        sage: from _sage_series_coerce import common_ring  # sagebrush only
        sage: common_ring(ZZ, GF(5)), common_ring(QQ, GF(5)), common_ring(QQ['a'], RR)  # sagebrush only
        (Finite Field of size 5, None, Univariate Polynomial Ring in a over Real Field with 53 bits of precision)
        sage: common_ring(Frac(QQ['a']), ZZ['a'])  # sagebrush only
        Fraction Field of Univariate Polynomial Ring in a over Rational Field
    """
    if _s._same_ring(A, B):
        return A
    import _sage_common_ring as _r
    if _r.involved(A) or _r.involved(B):
        try:
            return _r.common_parent(A, B)
        except _r.NoCommonRing:
            return None
    if _s._series_base(A) or _s._series_base(B):
        return _common_series_ring(A, B)
    if _r._poly(A) or _r._poly(B):
        if "_TowerRing" in (type(A).__name__, type(B).__name__) or "padic" in (_bottom_kind(A), _bottom_kind(B)):
            # (polynomials nested in one another: the order of the variables decides; beside K[x,y] nested
            # polynomials in x and y are written as elements of K[x,y], whichever comes first)
            try:
                return _r.common_parent(*(A, B) if type(B).__name__ == "_TowerRing" else (B, A))
            except _r.NoCommonRing:
                return None
        from _sage_mpoly import _common_base
        return _common_base(A, B)
    a, b = _kind(A), _kind(B)
    if a is None or b is None:
        raise Undecided
    if "padic" in (a, b):
        return _padic_ring(A, B) if a == "padic" else _padic_ring(B, A)
    if "finite" in (a, b):
        T = _s._residue_ring(A, B)
        return None if T is False else T
    if a == b == "rational":
        return _s._sa().QQ
    if "rational" in (a, b):
        return B if a == "rational" else A
    if a == b == "nf":
        return _number_fields(A, B)
    if a == b == "inexact":
        return _s._sa().parent(A(1) + B(1))
    if a == b:
        return _s._sa().QQbar
    return _embedding_ring(A, B)


def _padic_ring(X, B):
    """The common ring of the p-adic ring X with ZZ, QQ or another p-adic ring for the same p, else None."""
    sa = _s._sa()
    if B is sa.ZZ or B is sa.QQ and X._field:
        return X
    if B is sa.QQ:
        return X.fraction_field()
    if not _s._is_padic(B) or X.prime() != B.prime():
        return None  # (Qp has no map to or from a number field, the real numbers or a finite field)
    from _sage_padic import _series_pushout
    return _series_pushout(X, B)


def coerces(A, B):
    """Whether A is a coefficient ring that B contains, by the common ring of the two."""
    try:
        T = common_ring(A, B)
    except (Undecided, NotImplementedError):
        return False
    return T is not None and _s._same_ring(T, B)


def _series_over(P, base, laurent):
    """The series ring P with other coefficients, a Laurent series ring if asked; P when it has them."""
    if _s._same_ring(base, P._base) and laurent == P._laurent:
        return P
    return (_s.LaurentSeriesRing if laurent else _s.PowerSeriesRing)(base, P._name, P._dp, sparse=P._sparse)


def _common_series_ring(A, B):
    """common_ring where A or B is a ring of series: in the same variable, over the common ring of
    the coefficients; a ring of numbers, or one in the coefficients' own variables, meets the
    coefficients.  QQ[[s]] and RR meet in RR[[s]], QQ[[s]] and QQ['a'] nowhere.

    EXAMPLES::

        sage: S.<s> = QQ[[]]; R.<y> = PowerSeriesRing(S); f = R([s, 1], 3)
        sage: f + 0.5, f*QQ['s'].gen(), f + 1/QQ['s'].gen()
        (0.500000000000000 + 1.00000000000000*s + 1.00000000000000*y + O(y^3), s^2 + s*y + O(y^3), s^-1 + s + y + O(y^3))
        sage: for g in (QQ['a'].gen(), PowerSeriesRing(QQ['a'], 'y')([QQ['a'].gen()])):
        ....:     try: print(f + g)
        ....:     except TypeError: print('TypeError')
        TypeError
        TypeError
    """
    if _s._series_base(A) and _s._series_base(B) and A._name == B._name:
        if A._laurent == B._laurent:
            T = common_ring(A._base, B._base)
        else:
            T = _laurent_common_ring(A._base, B._base) if A._laurent else _laurent_common_ring(B._base, A._base)
        P = B if T is not None and _s._same_ring(T, B._base) else A
        return None if T is None else _series_over(P, T, A._laurent or B._laurent)
    for P, C in ((A, B), (B, A)):
        if not _s._series_base(P):
            continue
        if _polynomials(C) and _vars(C) == (P._name,) and P._name not in _vars(P._base):
            N = C._R if _is_fraction_field(C) else C
            T = common_ring(P._base, N.base_ring())
            if N is not C and T is not None:
                T = _s._frac(T)
                if _is_poly_ring(T):
                    raise NotImplementedError("the fraction field of %s is not available in sagebrush yet" % (T,))
            return None if T is None else _series_over(P, T, P._laurent or N is not C)
        if set(_vars(C)) <= set(_vars(P._base)):
            T = common_ring(P._base, C)
            return None if T is None else _series_over(P, T, P._laurent)
    return None


def _laurent_common_ring(L, W):
    """The common ring for a Laurent series ring over L and a power series ring (or polynomials in the series
    variable) over W, as printed answers of Sage 10.10 have it: it must be L, or the outermost variables of L
    and W are the same (QQ['b'] and QQ['a,b']), none in both included; else None."""
    import _sage_common_ring as _r
    outer = lambda R: str(_r._all_names(R)[-1]) if _r._poly(R) or _s._series_base(R) else None
    try:
        T = common_ring(L, W)
    except NotImplementedError:
        if outer(L) == outer(W):
            raise
        return None
    return T if T is not None and (_s._same_ring(T, L) or outer(L) == outer(W)) else None


def target(R, o):
    """(ring of coefficients, whether of Laurent series) of the common ring of the series ring R and the
    operand o, None when there is none; Undecided where the caller has a rule of its own or converts, as for
    p-adic numbers, for the residues that act on series over QQ, and for coefficients that are polynomials
    beside a polynomial or a number.

    rewritten from public sources: Sage's reference manual (Coercion, Power Series Rings), printed answers
    of Sage 10.10.

    EXAMPLES::

        sage: from _sage_series_coerce import target  # sagebrush only
        sage: R = QQ[['t']]; target(R, LaurentSeriesRing(ZZ, 't').gen()), target(R, RR(2)), target(R, QQ['a'].gen())  # sagebrush only
        ((Rational Field, True), (Real Field with 53 bits of precision, False), None)
    """
    import _sage_common_ring as _r
    B, P = R._base, _r._parent(o)
    if P is None:
        raise Undecided
    if _bottom(P) is _s._sa().SR and _bottom(B) is not _s._sa().SR:
        return None  # (a symbolic expression, 3 too, is no element beside other coefficients, as Sage)
    if beside_quotient(B, P):
        return None
    alone = _r.by_numbers(R, P)
    if alone == "apart":
        return None
    if alone == "quotient":
        T = _r.common_parent(R, P)
        return (T._base, T._laurent) if _s._series_base(T) else None
    N = P.ring() if _is_fraction_field(P) else P
    if B is _s._sa().SR and _r._poly(N) and N.base_ring() is B and _s._names(N) == (R._name,):
        return B, R._laurent or N is not P  # (SR['t'] and its fractions beside a series in t)
    if _s._symbolic_base(B) and not _s._series_base(P):
        raise Undecided  # (every polynomial and fraction is a symbolic constant)
    if _r.involved(R) or _r.involved(P):
        T = common_ring(R, P)
        return None if T is None else (T._base, T._laurent) if _s._series_base(T) else _no_series(R, P)
    if _s._series_base(P):
        if _kind(B) == "padic" and _kind(P._base) == "padic" and P._name == R._name:
            if B.prime() != P._base.prime():
                return None
            raise Undecided  # (Series._target_base: of Zp and Qp with other precisions, the one that takes the other)
        T = None if _vars(P)[0] != R._name else _common_series_ring(R, P)
        return None if T is None else (T._base, T._laurent)
    if type(P).__name__ == "_SymbolicRing" or _s._symbolic_base(B):
        raise Undecided
    if not _r._poly(P):
        if _s._poly_base(B) and _kind(P) in ("rational", "finite", "nf"):
            raise Undecided  # (Series._poly_target)
        if _kind(P) == "finite" and (_bottom(B) is _s._sa().QQ or _kind(B) == "rational") or _kind(P) in ("rational", "finite") and _kind(B) == "finite":
            raise Undecided  # (Series._residue_target: QQ and GF(p) meet in products alone)
        T = common_ring(B, P)
        return None if T is None else (T, R._laurent)
    names, k = [str(n) for n in _r._all_names(P)], P.base_ring()
    inner = [str(n) for n in _r._all_names(B)] if _r._poly(B) or _s._series_base(B) else []
    if _rational_and_finite(B, P) and _s._poly_base(B) and _s._poly_base(P):
        raise Undecided  # (Series._poly_target: QQ and GF(p) meet in products alone)
    if R._name in names and R._name not in inner:
        if _s._names(P) == (R._name,):
            # (a polynomial in t is a series in t, its coefficients polynomials in others or not)
            T = _laurent_common_ring(B, k) if R._laurent else common_ring(B, k)
            if type(T).__name__ == "ResidueField" and T is not B:
                T = None  # (only another series brings its residue field in: Series._residue_target)
        elif R._laurent and names[-1] in inner:
            # (a Laurent series takes a polynomial whose outermost variable is one of its coefficients' for a
            # coefficient, one in its own variable too)
            T = common_ring(B, P)
        elif _outer_variables(R, P):
            T = common_ring(B, _bottom(P))
            return None if T is None else _no_series(R, P)
        else:
            T = None
    elif not inner:
        T = None  # (QQ[[t]] and QQ['a'])
    elif set(names) <= set(inner):
        if _s._poly_base(B) and _s._poly_base(P):
            raise Undecided  # (Series._poly_target)
        T = common_ring(B, P)
    elif _s._series_base(B):
        T = None
    else:
        # (new variables: where the rule for the order of the variables finds one place for them)
        try:
            T = _r.common_parent(R, P)._base
        except _r.NoCommonRing:
            T = None
    return None if T is None else (T, R._laurent)


def beside_quotient(B, P):
    """Whether P is a quotient of a ring of polynomials, QQ['x']/(x^2 + 1), and the series over B have no common
    ring with it: P is not the ring of numbers of B, and B has not the variable x (_sage_common_ring.by_quotient).
    Then not even series over QQ or ZZ meet it, and a constant of P is no number of B.

    EXAMPLES::

        sage: x = QQ['x'].gen(); A = QQ['x'].quotient(x^2 + 1); t = QQ[['t']].gen(); t == A(1), A[['t']].gen() + A.gen()
        (False, xbar + t)
        sage: try: t + A(1)
        ....: except TypeError: print("TypeError")
        TypeError
    """
    if type(P).__name__ != "QuotientRing_" or _s._same_ring(_bottom(B), P):
        return False
    import _sage_common_ring as _r
    if not _r.is_quotient(P) or _bottom(B) is _s._sa().SR:
        return True
    try:
        _r.with_quotient(B, P)
        return False
    except _r.NoCommonRing:
        return True


def interval_base(B, P, op):
    """The ring of coefficients where series over B meet the field P of real intervals: P for coefficients in ZZ
    and QQ; for real and complex floating-point numbers, which have no map into P, P in the product or quotient
    by one interval alone (op "*" or "/"); None when there is none, Undecided for other coefficients."""
    if B is P or _kind(B) == "rational":
        return P
    if _kind(B) == "inexact":
        if op not in ("*", "/"):
            return None
        if type(B).__name__ not in _REAL:
            raise NotImplementedError("intervals of complex numbers are not available in sagebrush yet")
        return P
    if _kind(B) in ("finite", "padic"):
        return None
    raise Undecided


def _outer_variables(R, P):
    """Whether P is a ring of polynomials in the series variable of R and, outside it, others, over numbers: they
    meet in a ring of polynomials over a ring of series (_no_series), as Sage's do.  Power series can have other
    polynomials or series as coefficients, in none of P's variables (QQ['a'][['x']] and QQ['x,y']), but for a
    variable of Laurent series; Laurent series meet nested polynomials alone, and over numbers.

    rewritten from public sources: printed answers of Sage 10.10.

    EXAMPLES::

        sage: x = QQ[['y']][['x']].gen(); x == QQ['x,z'].gen(0), x == QQ['x,y'].gen(0), x == QQ['z,x'].gen(1)
        (True, False, False)
        sage: LaurentSeriesRing(QQ, 'y')[['x']].gen() == QQ['x,y'].gen(0)
        True
    """
    import _sage_common_ring as _r
    B = R._base
    if not _r._poly(P) or _bottom_kind(P) is None or _s._names(P) == (R._name,):
        return False
    if _kind(B) is None and (R._laurent or not (_r._poly(B) or _s._series_base(B)) or _bottom_kind(B) is None or _bound(B) & set(_vars_under(P))):
        return False
    return str(_r._all_names(P)[0]) == R._name and not (R._laurent and _s._names(P)[0] == R._name)


def _bound(B):
    """The variables of the polynomials and power series in the ring B, not those of its Laurent series."""
    out = set()
    while _s._series_base(B) or _polynomials(B) or type(B).__name__ == "_TowerRing":
        if not (_s._series_base(B) and B._laurent):
            out.update(str(n) for n in ((B._name,) if _s._series_base(B) else _s._names(B.ring() if _is_fraction_field(B) else B)))
        B = B.ring() if _is_fraction_field(B) else B.base_ring()
    return out


def _rational_and_finite(A, B):
    """Whether one of the rings is over QQ and the other over a ring of residues: they meet in no sum, but
    for some of them QQ acts on the other's elements."""
    k = _bottom(A), _bottom(B)
    return _s._sa().QQ in k and "finite" in map(_kind, k)


def _bottom(B):
    """The ring of numbers under B."""
    while _s._series_base(B) or _polynomials(B) or type(B).__name__ == "_TowerRing":
        B = B.ring() if _is_fraction_field(B) else B.base_ring()
    return B


def _bottom_kind(B):
    """The kind of the ring of numbers under B."""
    return _kind(_bottom(B))


def _no_series(R, P):
    raise NotImplementedError("%r and %r meet in a ring of polynomials over a ring of series; this is not available in sagebrush yet" % (R, P))


def scalar_kind(o, B):
    """The kind of the field or ring of numbers that o is from when that is not the base B, else
    None."""
    P = _s._inexact_parent(o)
    if P is None:
        try:
            P = _parents.parent_of(o)
        except Exception:
            return None
    k = None if P is B else _kind(P)
    return None if k == "rational" else k


def argument_base(f, x):
    """The coefficient ring of f(x), x a series over another ring than f's."""
    B, C = f._R._base, x._R._base
    if _s._is_padic(B) and _s._is_padic(C) and B.prime() == C.prime():
        # (Zp's series in one over Qp; the argument's precision cap stays when they are both of a kind)
        return C if C._field or not B._field else C.fraction_field()
    try:
        T = common_ring(C, B)
    except Undecided:
        return C
    except NotImplementedError:
        # (two number fields: rational coefficients of the one lie in the other)
        if _kind(B) == _kind(C) == "nf":
            for g, K in ((f, C), (x, B)):
                if g._R._base._n <= K._n and all(_rational(c) is not None for c in g._c):
                    return K
        raise
    if T is None:
        if f._prec is not None:
            raise ValueError("Cannot substitute this value")
        raise TypeError("no common canonical parent for objects with parents: '%r' and '%r'" % (B, x._R))
    return T


# ---- equality

def _rational(c):
    """The rational number that an exact coefficient is, else None."""
    QQ = _s._sa().QQ
    try:
        if type(c).__name__ == "FractionFieldElement":
            return QQ(c.numerator()) / QQ(c.denominator())
        return QQ(c)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        return None


def equal(f, o):
    """f == o in the common ring, for a series f and an operand o of another ring: False when there is no
    common ring, None where target() leaves the rule to the caller.  Where this program can't name the common
    ring the coefficients are compared one by one, and what that leaves open is a NotImplementedError.

    EXAMPLES::

        sage: R.<t> = ZZ[[]]; t == RR['t'].gen(), t == QQ['t,y'].gen(0), t/1 == LaurentSeriesRing(GF(5), 't').gen()
        (True, True, False)
    """
    P = _s._inexact_parent(o) or _parents.parent_of(o)
    if _outer_variables(f._R, P):
        try:
            return _equal_polynomial(f, o)
        except NotImplementedError:
            r = _equal_residues(f, o, P)
            if r is None:
                raise
            return r
    if not isinstance(P, type) and (_rational_and_finite(f._R, P) or _coprime(f._R, P)):
        return False
    try:
        t = target(f._R, o)
    except Undecided:
        if _s._poly_base(f._R._base) and ("finite" in (_bottom_kind(f._R), _bottom_kind(P)) or _is_poly_ring(P)):
            # (in the ring where they meet: 8 over ZZ['x'] is GF(5)(3), and 1 over ZZ['x,y'] is not y/2)
            try:
                T = f._poly_target(o, "==")
            except TypeError:
                return False
            if not _s._same_ring(T, f._R._base):
                return f._over(T) == o
        return None
    except NotImplementedError:
        r = _equal_residues(f, o, P)
        if r is None:
            r = _equal_without_ring(f, o)
        if r is None:
            raise
        return r
    if t is None:
        return False
    try:
        g = f._lift_base(o)
        if g is not f:
            return g == o
        f._coerce(o)  # (whether the value of o in the ring is known)
        return None
    except NotImplementedError:
        # (the common ring is known, but not the values in it: i in CC)
        r = _equal_without_ring(f, o)
        if r is None:
            raise
        return r


def _descent(B, laurent):
    """(the ring of numbers below the series over B, whether an interval that overlaps a number is equal to it,
    whether a zero is never equal to an interval but 0): Sage compares the coefficients of a Laurent series by != and
    those of a power series, or of a polynomial in several variables, by ==."""
    strict, multi = not laurent, False
    loose = laurent
    while _kind(B) is None and B is not _s._sa().SR and type(B).__name__ != "RealIntervalField_":
        t = type(B).__name__
        if t == "QuotientRing_":
            return None, False, False
        if isinstance(B, _s.SeriesRing_):
            strict = strict or not B._laurent
            loose = not strict
        elif t == "MPolynomialRing_":
            loose, multi = False, True
        A = B.ring() if _is_fraction_field(B) else B.base_ring()
        if A is B:
            break
        B = A
    return B, loose and B is not _s._sa().SR, multi


def _constant_number(c, strict):
    """The number that c is, for a coefficient c of a series: a number, or a constant polynomial, series or fraction;
    None for another.  strict: below a power series, where an uncertain coefficient is equal to nothing."""
    t = type(c).__name__
    if t == "Expression":
        return c
    if t in ("FractionFieldElement", "MFraction"):
        n, d = _constant_number(c.numerator(), strict), _constant_number(c.denominator(), strict)
        return None if n is None or d is None else n / d
    if isinstance(c, _s.Series):
        return _constant_term(c, strict)
    if callable(getattr(c, "constant_coefficient", None)) and callable(getattr(c, "degree", None)):
        return _constant_number(c.constant_coefficient(), strict) if c.degree() <= 0 else None
    return c


def _constant_term(f, strict):
    """The number that the series f is, up to its precision, or None."""
    strict = strict or not f._R._laurent
    interval = type(f._R._base).__name__ == "RealIntervalField_"
    r = 0
    for k, c in enumerate(f._c, f._v):
        if f._prec is not None and k >= f._prec:
            break
        series = isinstance(c, _s.Series)
        nested = series and isinstance(c._R._base, _s.SeriesRing_)
        known = not series or c._prec is None
        if strict and f._prec is None and not known and not (nested and not c._R._base._laurent):
            return None  # (1 + O(u^3) as a coefficient of a power series known exactly)
        if (k or not interval) and not (c != 0 if interval and not strict else not _s._vanishes(c)):
            if series and known and _constant_term(c, strict) is None:
                return None  # (O(u^2)*w, a power series in w known exactly)
            continue
        n = _constant_number(_s._out(c), strict) if series or not k else None
        if series and c._R._laurent and not strict and (k or f._prec is not None) and type(n).__name__ == "RealIntervalElement" and not n != 0:
            continue  # (an interval with 0 in it, as the coefficient of a Laurent series)
        if k or n is None:
            return None
        r = n
    return r


def equal_interval(f, i):
    """Whether the series f and the real interval i may be equal, as Sage's comparison over the common ring:
    f is a constant whose interval overlaps i (for a power series, and over symbolic expressions, polynomials in
    several variables or power series: is i, a single number), over an exact ring that maps to the real numbers or
    over intervals.

    EXAMPLES::

        sage: R.<t> = LaurentSeriesRing(QQ); R(1) == RIF(1, 2), RIF(1) == R(1), R(3) == RIF(1, 2), 1 + t == RIF(1)
        (True, True, False, False)
        sage: 1 + O(t) == RIF(1), LaurentSeriesRing(RR, 't')(1) == RIF(1)
        (True, False)
        sage: S = QQ[['t']]; S(1) == RIF(1), S(1) == RIF(1, 2)
        (True, False)
        sage: L = LaurentSeriesRing(SR, 't'); L(1) == RIF(1), L(1) == RIF(1, 2), L(pi) == RIF(1)
        (True, False, False)
        sage: U.<u> = QQ[[]]; c = 1 + O(u^3); PowerSeriesRing(U, 't')(c) == RIF(1), LaurentSeriesRing(U, 't')(c) == RIF(1)
        (False, True)

    A constant term that is unknown may be any number::

        sage: t = S.gen(); f = 1 + O(t); (f - 1)/t, (f - 1)/t == RIF(1)
        (O(t^0), True)
    """
    B, loose, multi = _descent(f._R._base, f._R._laurent)
    if B is None or B is not _s._sa().SR and type(B).__name__ != "RealIntervalField_" and (B.characteristic() or not B.is_exact()):
        return False
    if _s._number_field(B):
        from _sage_nf import _nf_embedded
        if not _nf_embedded(B):
            return False
    c = _constant_term(f, False)
    if c is None:
        return False
    if f._prec is not None and f._prec <= 0:
        return True  # (O(t^0): nothing is known of the constant term)
    if type(c).__name__ == "Expression":
        if c.is_numeric() and (i._lo != i._hi if i._lo <= 0 <= i._hi and not f._R._laurent else not i._lo <= 0 <= i._hi):
            from _sage_expr import _call
            if _call("number", c._s)[0] not in ("q", "z"):
                # (as Sage: there is no sum of the two; an interval is not taken for a number that was rounded)
                raise TypeError("unsupported operand parent(s) for +: '%s' and '%s'" % (i.parent(), _s._sa().parent(c.pyobject())))
        return i._lo == i._hi and bool(c == _s._sa().QQ(i._lo))
    if type(c).__name__ == "NumberFieldElement" and c._is_rational():
        c = c._c[0]
    try:
        x = i.parent()(c)
        return not i != x if loose and not (multi and x == 0) else i == x
    except (TypeError, ValueError):
        return False  # (a number that is not real)


def _equal_polynomial(f, o):
    """f == o for a polynomial o in the series variable and others, which f does not have: by the terms of
    o, numbers times powers of the variables."""
    P = o.parent()
    N = _bottom(P)
    T = common_ring(f._R._base, N)
    if T is None:
        return False
    up = converter(N, T)
    d = {}
    for e, c in _number_terms(o, P):
        c = up(c)
        if _s._is_zero(c):
            continue
        if set(e) - {f._R._name}:
            return False
        d[e.get(f._R._name, 0)] = c
    if f._prec is not None:
        d = {e: c for e, c in d.items() if e < f._prec}
    g = f if T is f._R._base else f._over(T)
    top = g._v + len(g._c)
    if any(e >= top or e < g._v for e in d):
        return False
    return g == _s.Series(g._R, 0, [d.get(e, g._R._zero()) for e in range(max(top, 0))], None)


def _number_terms(x, P):
    """The terms of the polynomial x of P: ({variable: exponent > 0}, number)."""
    import _sage_common_ring as _r
    names, K = [str(n) for n in _s._names(P)], P.base_ring()
    out = []
    for e, c in _r._terms(x, len(names)):
        here = {n: k for n, k in zip(names, e) if k}
        out += [({**d, **here}, a) for d, a in _number_terms(c, K)] if _r._poly(K) else [(here, c)]
    return out


def _coefficients(o, R):
    """(ring of coefficients, {exponent: nonzero coefficient}, precision) of a series, a
    polynomial in one variable, a number, or a fraction (one in the variable of the series ring R
    as its series over its own field); None where there is no rule."""
    if isinstance(o, _s.Series):
        return o._R._base, {o._v + i: c for i, c in enumerate(o._c) if not _s._is_zero(c)}, o._prec
    P = _s._inexact_parent(o) or _parents.parent_of(o)
    if _is_fraction_field(P):
        if R._name not in _vars(P):
            return P, {} if _s._is_zero(o) else {0: o}, None
        if len(_vars(P)) != 1 or _is_poly_ring(P._R.base_ring()):
            return None
        S = _s.LaurentSeriesRing(_s._frac(P._R.base_ring()), R._name, R._dp)
        return _coefficients(S(o.numerator()) / S(o.denominator()), R)
    if _is_poly_ring(P):
        if R._name not in _s._names(P):
            return P, {} if _s._is_zero(o) else {0: o}, None  # (a coefficient)
        if len(_s._names(P)) != 1 or not hasattr(o, "list"):
            return None
        return P.base_ring(), {i: c for i, c in enumerate(o.list()) if not _s._is_zero(c)}, None
    return P, {} if _s._is_zero(o) else {0: o}, None


def _coprime(A, B):
    """Whether the numbers under both rings are residues that no ring but the zero ring holds together."""
    a, b = _bottom(A), _bottom(B)
    return _kind(a) == _kind(b) == "finite" and _s._residue_ring(a, b) is None


def _equal_residues(f, o, P):
    """f == o when the numbers under the two rings meet in a ring of residues, by the terms of both with their
    numbers taken there: the ring of polynomials over it need not have been built.  None for fractions, series
    among the coefficients, and other numbers.

    EXAMPLES::

        sage: R = PowerSeriesRing(ZZ['x']['y'], 't'); x = ZZ['x'].gen(); t = R.gen()
        sage: R(8) == Zmod(6)(2), R(8) == Zmod(4)(2), 6*x*t + 1 == Zmod(6)(1), x*t + 1 == Zmod(6)(1)
        (True, False, True, False)
    """
    import _sage_common_ring as _r
    T = _s._residue_ring(_bottom(f._R), _bottom(P))
    if not T or f._R._name in _vars_under(f._R._base):
        return None
    sides, p = [], None
    for x, Q in ((f, f._R), (o, P)):
        series = isinstance(x, _s.Series)
        if _r.involved(Q) or _r._nested(Q) or series and Q._name != f._R._name:
            return None
        if series:
            p = _s._minp(p, x._prec)
            terms = [({Q._name: e, **d} if e else d, a) for e, c in enumerate(x._c, x._v) for d, a in _terms_of(c, Q._base)]
        else:
            terms = _terms_of(x, Q)
        sides.append([(d, T(a)) for d, a in terms])
    a, b = ({frozenset(d.items()): c for d, c in s if not _s._is_zero(c) and (p is None or d.get(f._R._name, 0) < p)} for s in sides)
    return a.keys() == b.keys() and all(a[k] == b[k] for k in a)


def _vars_under(B):
    import _sage_common_ring as _r
    return [str(n) for n in _r._all_names(B)] if _r._poly(B) or _s._series_base(B) else []


def _terms_of(x, R):
    """_number_terms for an element of a ring of polynomials or a number."""
    import _sage_common_ring as _r
    return _number_terms(R(x), R) if _r._poly(R) else [({}, x)]


def _equal_without_ring(f, o):
    """f == o for coefficient rings whose common ring isn't known here, by what holds in any of them: a
    coefficient that is 0 on one side only differs, two rational ones are compared, and others may be known
    to differ (_differ).  None when that does not decide it."""
    a, b = _coefficients(f, f._R), _coefficients(o, f._R)
    if a is None or b is None:
        return None
    p = _s._minp(a[2], b[2])
    known = True
    for e in set(a[1]) | set(b[1]):
        if p is not None and e >= p:
            continue
        if e not in a[1] or e not in b[1]:
            return False
        x, y = a[1][e], b[1][e]
        q, r = _rational(x), _rational(y)
        if q is not None and r is not None:
            if q != r:
                return False
        elif _differ(x, y):
            return False
        else:
            known = False
    return True if known else None


def _constant(c):
    """(True, c as a number) for a number, or a constant polynomial or fraction; (False, None) for
    one that has a variable; None when that is not known."""
    P = _s._inexact_parent(c) or _parents.parent_of(c)
    if _is_fraction_field(P):
        n, d = _constant(c.numerator()), _constant(c.denominator())
        if n is None or d is None or _kind(P._R.base_ring()) == "inexact":
            return None
        return (True, n[1] / d[1]) if n[0] and d[0] else (False, None)  # (in lowest terms)
    if not _is_poly_ring(P):
        return True, c
    if _is_poly_ring(P.base_ring()):
        return None
    if c.degree() > 0:
        return False, None
    return True, c.constant_coefficient()


def _differ(a, b):
    """Whether two coefficients of rings without a common one here are known to differ: one has a
    variable and the other has none, or their values are far apart."""
    try:
        a, b = _constant(a), _constant(b)
    except (TypeError, ValueError, ArithmeticError, AttributeError, NotImplementedError):
        return False
    if a is None or b is None:
        return False
    return _far(a[1], b[1]) if a[0] and b[0] else a[0] != b[0]


def _value(c):
    """(a complex number near c, the size of the terms it is a sum of) for c in a real or complex
    field, AA, QQbar or an embedded cyclotomic or quadratic field; else None."""
    P = _s._inexact_parent(c) or _parents.parent_of(c)
    if _kind(P) != "nf":
        z = complex(_s._sa().CC(c))
        return z, abs(z)
    n = _order(P)
    if n:
        g = cmath.exp(2j * cmath.pi / n)
    else:
        a, b, D, e = _quadratic(P)
        g = (-b + e * cmath.sqrt(D)) / (2 * a)
    ts = [float(t) * g ** i for i, t in enumerate(c.list())]
    return sum(ts), sum(map(abs, ts))


def _far(a, b):
    """Whether two numbers differ by much more than rounding, in the complex numbers."""
    try:
        (x, r), (y, s) = _value(a), _value(b)
        return abs(x - y) > 1e-6 * (r + s)
    except (TypeError, ValueError, ArithmeticError, AttributeError, NotImplementedError):
        return False


def from_symbolic(e, B):
    """The symbolic expression e as an element of B, as Sage converts it: a polynomial or series
    ring takes its own variable first and has its base convert the coefficients, so q*t in
    QQ['t'][[q]] is t*q, and a variable that no ring on the way has is refused (a TypeError; it was
    read as the ring's own). Over the symbolic ring every expression is a constant."""
    if type(B).__name__ == "_SymbolicRing":
        return B(e)
    if _is_fraction_field(B):
        P = B._R
        if _s._symbolic_base(B):
            return B(from_symbolic(e, P))
        try:
            return B(from_symbolic(e, P))
        except TypeError:
            d = e.denominator()
            if not d._names():
                raise
            return B(from_symbolic(e.numerator(), P)) / B(from_symbolic(d, P))
    series = isinstance(B, _s.SeriesRing_)
    if not (series or _is_poly_ring(B) or type(B).__name__ == "_TowerRing"):
        if not set(e._names()) <= set(_letters(B)):
            # (the x of QQ[x]/(x^2 + 1), whose elements are written in i, is not one of them)
            raise TypeError("unable to convert %s to an element of %r" % (e, B))
        try:
            return B(e)
        except TypeError:
            if e._names():
                raise
            return B(_s._sa().QQ(e))  # (GF(9)(SR(1/2)) goes by QQ)
    k = B.base_ring()
    names = _s._names(B)
    own = type(e).__name__ == "_SeriesExpr" and series and str(e._var) == names[0] and e._at.is_trivial_zero()
    if own and not (B._laurent and _s._symbolic_base(B)) or type(e).__name__ == "_SeriesExpr" and not _s._symbolic_base(B):
        # (a truncated series in the ring's variable, by its coefficients and with its precision; over
        # the symbolic ring a Laurent series ring takes it as one coefficient, as Sage does)
        if not own:
            raise TypeError("unable to convert %s to an element of %r" % (e, B))
        N, cs = e._laurent()
        if N and not B._laurent:
            raise ValueError("cannot return dense coefficient list with negative valuation")
        return _s.Series(B, -N, [from_symbolic(c, k) for c in cs], e._order)
    if len(names) > 1:
        terms = {(0,) * len(names): e}
        if not _s._symbolic_base(B):
            for i, name in enumerate(names):
                terms = {m[:i] + (j,) + m[i + 1:]: c for m, a in terms.items() for j, c in enumerate(_in_powers(a, name, B))}
        return B({m: from_symbolic(c, k) for m, c in terms.items()})
    try:
        cs = [e] if _s._symbolic_base(B) else _in_powers(e, names[0], B)
    except TypeError:
        if not series:
            raise
        # (a quotient that is a polynomial, (t^2 - 1)/(t - 1) is t + 1, or the polynomial ring's error)
        return B(_s._sa().PolynomialRing(k, names[0])(e))
    cs = [from_symbolic(c, k) for c in cs]
    return _s.Series(B, 0, cs, None) if series else B(cs)


def _letters(R):
    """The variables a ring's elements are written in, those of its coefficients included; () for a ring of numbers."""
    if not (hasattr(R, "variable_names") or hasattr(R, "variable_name")):
        return ()
    k = R.base_ring() if hasattr(R, "base_ring") else R  # (none over Zp and Qp)
    if type(k).__name__ == "_FractionField":
        k = k.ring()
    return _s._names(R) + (() if k is R else _letters(k))


def _in_powers(e, name, B):
    """The coefficients of e as a polynomial in the variable called name, a TypeError if it isn't one."""
    if name not in e._names():
        return [e]
    try:
        return e.list(name)
    except ValueError:
        raise TypeError("unable to convert %s to an element of %r" % (e, B)) from None
