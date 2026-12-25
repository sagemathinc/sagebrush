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

_POLY_RINGS = ("PolynomialRing_", "MPolynomialRing_", "PolynomialRing_ff_", "PolynomialRing_nf_", "PolynomialRingInexact")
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
    if t in ("IntegerModRing_", "FiniteField_ext"):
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


def _numbers(P):
    """The ring of numbers under a ring of polynomials."""
    while _s._tower(P) or _is_poly_ring(P):
        P = P.base_ring()
    return P


def _shares(F, P):
    """Whether F is a fraction field like Frac(ZZ['x,y']) with an outer variable of P = ZZ['x']['y']."""
    return _is_fraction_field(F) and _s._tower(P) and not _s._tower(F._R) and not set(_vars(F)).isdisjoint(_s._names(P))


def unmet(f, o):
    """The error for a series f over fractions, Frac(ZZ['x,y']), and o of a ring like QQ['x']['y'] that has
    a variable in common with them but isn't contained in them: no common ring is available.  Else None.

    EXAMPLES::

        sage: Y = PowerSeriesRing(Frac(ZZ['x,y']), 't')(Frac(ZZ['x,y']).gen(1)); y = ZZ['x']['y'].gen()
        sage: Y == y, y/Y, Y == QQ['x']['y'].gen(), Y == GF(5)['x']['y'].gen()
        (True, 1, True, True)
        sage: x = ZZ['x'].gen(); X = PowerSeriesRing(Frac(QQ['x']), 't')(x); X == ZZ['x']['y'](x)  # sagebrush only
        True
        sage: 6*Y == GF(5)['x']['y'].gen()  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: a common ring of ...
        sage: QQ['x']['y'].gen()*Y  # sagebrush only
        Traceback (most recent call last):
        ...
        NotImplementedError: a common ring of ...
    """
    F, P = f._R._base, o._R._base if isinstance(o, _s.Series) else _s._sa().parent(o)
    if not _shares(F, P):
        return None
    if set(_vars(P.base_ring())) <= set(_vars(F)) and coerces(_numbers(P), F._R.base_ring()):
        return None
    return _missing(F, P)


# ---- the common ring

def common_ring(A, B, nested=False):
    """The common ring of two coefficient rings: QQ and RR meet in RR, QQ
    and ZZ['a'] in QQ['a'], QQ['a'] and QQ['b'] nowhere (None).  nested:
    for the coefficients of polynomials, which convert by no embedding."""
    if _s._same_ring(A, B):
        return A
    if _s._series_base(A) or _s._series_base(B):
        return _common_series_ring(A, B)
    if (_s._tower(A) or _s._tower(B)) and not any(_is_fraction_field(C) and _s._tower(C._R) for C in (A, B)):
        P, C = (A, B) if _s._tower(A) else (B, A)
        k, names = P.base_ring(), _s._names(P)
        if _s._names(C) == names if _s._tower(C) or _is_poly_ring(C) else False:
            T = common_ring(k, C.base_ring(), True)
        elif _s._tower(C) or _is_poly_ring(C) and not set(_s._names(C)) <= set(_vars(k)):
            raise Undecided
        elif _is_fraction_field(C) and not set(_vars(C)).isdisjoint(names):
            # (Frac(ZZ['x,y']) is no ring of constants beside ZZ['x']['y']: they share a variable.  It takes
            # those elements by conversion)
            if P is A:
                raise _missing(A, B)
            raise Undecided
        else:
            T = common_ring(k, C, True)  # (a constant)
        return T if T is None else P if T == k else _s._sa().PolynomialRing(T, *names)
    if _is_fraction_field(A) or _is_fraction_field(B):
        for P, C in ((A, B),) if _is_fraction_field(A) else ((B, A),):
            if C is _s._sa().QQ and P._R.base_ring() is _s._sa().ZZ:
                return P
            if set(_vars(P)) < set(_vars(C)):
                raise _missing(A, B)  # (QQ(a)['b'] for the fractions in a and QQ['a,b'])
        T = common_ring(*(P._R if _is_fraction_field(P) else P for P in (A, B)))
        T = T if T is None else _s._frac(T)
        if _is_poly_ring(T) or type(T).__name__ == "PolynomialRing_padic_":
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
            k = common_ring(A.base_ring(), B.base_ring(), True)
        else:
            P, C = (A, B) if pa else (B, A)
            k = common_ring(P.base_ring(), C, True)
        if k is None:
            return None
        return P if k is P.base_ring() or k == P.base_ring() else P.change_ring(k)
    ka, kb = _kind(A), _kind(B)
    if ka is None or kb is None:
        raise Undecided
    if ka != kb and {ka, kb} <= {"nf", "algebraic", "inexact"}:
        T = _embedding_ring(A, B)
        if nested and T is not None:
            raise _missing(A, B)
        return T
    if ka == kb == "nf" and not nested:
        return _number_fields(A, B)
    if "padic" in (ka, kb) and {ka, kb} & {"finite", "inexact", "algebraic"}:
        return None
    if type(A).__name__ == type(B).__name__ == "IntegerModRing_":
        g = gcd(int(A.characteristic()), int(B.characteristic()))
        fits = [R for R in (A, B) if g == R.characteristic()]
        # (GF(7) before Z/7, its equal as a ring)
        return None if g == 1 else next((R for R in fits if R._is_gf), fits[0]) if fits else _s._sa().Zmod(g)
    for P, C in ((A, B), (B, A)):
        if type(P).__name__ == "FiniteField_ext" and type(C).__name__ == "IntegerModRing_":
            return P if int(C.characteristic()) % int(P.characteristic()) == 0 else None
    for P, C in ((A, B), (B, A)):
        if C is _s._sa().QQ and _s._is_padic(P):
            return _s._frac(P)
    # (the elements' own arithmetic has the rule)
    try:
        T = _s._sa().parent(A(1) + B(1))
    except TypeError:
        return None
    return A if T == A else B if T == B else T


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
    """The common ring for a Laurent series ring over L and a power series ring over W, as Sage's
    coercion finds it: with polynomials in L or W only when it is L, or the two have the same
    variables, or L's are the last of W's (QQ['b'] and QQ['a,b']), or both are series in one variable; else None."""
    l, w = _vars(L), _vars(W)
    if l == w or l and _is_poly_ring(W) and w[-len(l):] == l or _s._series_base(L) and _s._series_base(W) and L._name == W._name:
        return common_ring(L, W)
    try:
        T = common_ring(L, W)
    except NotImplementedError:
        return None
    return T if T is not None and _s._same_ring(T, L) else None


def _series_and_others(R, N):
    """Whether the polynomial ring N has the series variable of the power series ring R first, and
    other variables, none of them R's: x in QQ[[x]] is the x of QQ['x,y'], in QQ[[x]]['y']."""
    n = _s._names(N)
    return not R._laurent and len(n) > 1 and n[0] == R._name and not set(n[1:]) & set(_vars(R._base))


def target(R, o):
    """(base, laurent) of the common series ring of R and o's parent: o a
    series over another ring, a polynomial or a fraction of polynomials, or
    a number of a field.  A TypeError where there is none, Undecided where
    this module has no rule."""
    B, laurent = R._base, R._laurent
    if isinstance(o, _s.Series):
        P = o._R
        T = (common_ring(B, P._base) if laurent == P._laurent else
             _laurent_common_ring(B, P._base) if laurent else _laurent_common_ring(P._base, B))
        laurent = laurent or P._laurent
    else:
        P = _s._inexact_parent(o) or _parents.parent_of(o)
        N = P._R if _is_fraction_field(P) else P
        own = N is P and _is_poly_ring(N) and _s._names(N) == (R._name,)
        if _s._tower(B) and _is_fraction_field(P) and N == B:
            T = P  # (1/y)
        elif _s._tower(B) and (own or _s._finite_scalar_ring(o) is not None or _is_poly_ring(N)
                               and set(_s._names(N)) <= set(_vars(B.base_ring())) - {R._name, *_s._names(B)}):
            # (a constant: ZZ['x']['y'] with GF(5)(1), a polynomial in x or 1/x; or a polynomial in the series variable)
            T = common_ring(B, N.base_ring() if own else P, True)
            if own and laurent and T is not B:
                T = None
        elif _s._tower(B) and N is P and _is_poly_ring(N) and set(_s._names(N)) <= {*_vars(B.base_ring()), *_s._names(B)} and len(_s._names(N)) > 1:
            raise _missing(B, P)  # (ZZ['x']['y'] and ZZ['x,y'] meet in the latter)
        elif _s._tower(N) and _s._names(N) == (R._name,):
            # (1/t over QQ['p'][['t']] beside a series in t over ZZ: a series in t too, not a coefficient)
            T = common_ring(B, N.base_ring())
            if T is not None and N is not P:
                T, laurent = _s._frac(T), True
            elif laurent and T != B:
                T = None  # (Sage has none for QQ((t)) and QQ['p'][['t']])
        elif _s._tower(N) and N is not P and not _polynomials(B) and set(_s._names(N)).isdisjoint(_vars(B)):
            T = None  # (1/t is a series: no coefficient of one in y)
        elif not _is_poly_ring(N) and type(N).__name__ != "PolynomialRing_padic_":
            if _is_poly_ring(B):
                k, K = _kind(P), B.base_ring()
                if _kind(K) == "inexact" and k is not None and k != "rational":
                    c = common_ring(K, P, k == "nf")  # (GF(5)(1) is no real number)
                    if c is None:
                        raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (R, P))
                    if c is K or c == K:
                        raise Undecided
                    return B.change_ring(c), laurent
                if k in ("padic", "algebraic", "inexact") and common_ring(B.base_ring(), P, k == "inexact") is None:
                    raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (R, P))
                if k in ("padic", "algebraic"):
                    raise _missing(B, P)
                if k != "finite" or _kind(K) != "finite":
                    raise Undecided  # (Series._poly_target)
                # (GF(25)['x'] with GF(5)(1), Zmod(6)['x'] with Zmod(4)(1))
            T = common_ring(B, P)
        elif _is_poly_ring(B) and _kind(B.base_ring()) != "inexact" and N is P and type(N).__name__ not in ("PolynomialRingInexact", "PolynomialRing_padic_"):
            raise Undecided  # (Series._poly_target)
        elif (_polynomials(B) or _s._series_base(B)) and set(_s._names(N)) <= set(_vars(B)):
            T = common_ring(B, P)  # (1/a times a series over QQ['a'] is over its fraction field)
        elif _s._names(N) == (R._name,) and type(N).__name__ != "MPolynomialRing_":
            if _s._is_padic(B) and _s._is_padic(N.base_ring()):
                raise Undecided
            exact = _kind(N.base_ring()) in ("rational", "nf")
            if laurent and (N is not P and _is_poly_ring(B) or _polynomials(B) and not exact
                            and N.base_ring() is not (B._R if _is_fraction_field(B) else B).base_ring()
                            and not (_is_poly_ring(B) and _kind(B.base_ring()) == "inexact")):
                # (a Laurent series over polynomials or their fractions meets no polynomial over a larger
                # real, complex or algebraic field, in Sage, and one over polynomials no fraction)
                raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (R, P))
            if N is P and N.base_ring() is _s._sa().AA and _is_poly_ring(B) and _kind(B.base_ring()) == "inexact":
                return B, laurent  # (AA is in every real and complex field)
            T = common_ring(B, N.base_ring())
            if ((N is not P or _is_fraction_field(B)) and T is None and N.base_ring() is _s._sa().QQ and _polynomials(B)
                    and _s._coef_pushout(_s._sa().QQ, (B._R if _is_fraction_field(B) else B).base_ring())):
                T = B  # (GF(5)['a'] with QQ, as for a polynomial)
            if N is not P and T is not None:
                # (a fraction may have a pole at 0: a Laurent series over a field)
                T = _s._frac(T)
                if _is_poly_ring(T):
                    raise NotImplementedError("the fraction field of %s is not available in sagebrush yet" % (T,))
                laurent = True
            elif laurent and _is_poly_ring(B) and T != B:
                T = None
        elif not _polynomials(B) and not _s._series_base(B) and _kind(B) is None:
            raise Undecided
        elif _series_and_others(R, N) and common_ring(B, N.base_ring()) is not None:
            raise NotImplementedError("polynomials over %s are not available in sagebrush yet" % (R,))
        else:
            T = None  # (another variable: x*y was x^2)
    if T is None:
        raise TypeError("unsupported operand parent(s): '%r' and '%r'" % (R, P))
    return B if _s._same_ring(T, B) else T, laurent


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
    """f == o in the common parent, for o from another one: False when there is none, None when f's
    own ring decides."""
    if _s._is_padic(f._R._base) and isinstance(o, _s.Series) and _s._is_padic(o._R._base) and o._R._base.prime() != f._R._base.prime():
        return False
    if isinstance(o, _s.Series) and _s._tower(f._R._base) and _shares(o._R._base, f._R._base):
        return o == f
    e = unmet(f, o)
    if e is not None:
        # (equal in f's ring: equal in every common one.  Unequal there decides it only for ZZ and QQ)
        try:
            h = f._coerce(o)
        except (TypeError, ValueError):
            h = None
        if h is not None and f == h:
            return True
        if h is not None and _numbers(o._R._base if isinstance(o, _s.Series) else o.parent()) is _s._sa().QQ:
            return False
        raise e
    try:
        if _s._tower(f._R._base) and type(o).__name__ == "MFraction" and _vars(o.parent()) == (*_vars(f._R._base.base_ring()), *_s._names(f._R._base)):
            # (o of Frac(ZZ['x,y']) and ZZ['x']['y'], whose fractions are the same: f == n/d where f*d == n)
            B = f._R._base
            K = common_ring(B.base_ring(), o.parent()._R.base_ring(), True)
            if K is None:
                return False
            T = B if K == B.base_ring() else _s._sa().PolynomialRing(K, *_s._names(B))
            return f._over(T) * T(o.denominator()) == T(o.numerator())
        f._check_var(o, "==")
        if type(o).__name__ == "MPolynomial" and _series_and_others(f._R, o.parent()):
            return _equal_polynomial(f, o)
        lifted = f._lift_base(o, "+")
        if lifted is not f:
            return lifted == o
        g = o if isinstance(o, _s.Series) else None
        if (g is not None and _s._number_field(g._R._base) and embeds(f._R._base)
                or type(o).__name__ == "NumberFieldElement" and o._K is not f._R._base and embeds(f._R._base)):
            h = f._coerce(o)
            return None if h is None else f == h
    except TypeError:
        return False
    except NotImplementedError:
        # (no common ring here, or no value in it)
        eq = _equal_without_ring(f, o)
        if eq is None:
            raise
        return eq
    return None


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
    """f == o for a polynomial o in the series variable and others, which f does not have."""
    T = common_ring(f._R._base, o.parent().base_ring())
    if T is None:
        return False
    up = converter(o.parent().base_ring(), T)
    d = {}
    for e, c in o.dict().items():
        c = up(c)
        if _s._is_zero(c):
            continue
        if any(e[1:]):
            return False
        d[int(e[0])] = c
    if f._prec is not None:
        d = {e: c for e, c in d.items() if e < f._prec}
    g = f if T is f._R._base else f._over(T)
    top = g._v + len(g._c)
    if any(e >= top for e in d):
        return False
    return g == _s.Series(g._R, 0, [d.get(e, g._R._zero()) for e in range(top)], None)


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
    if _is_poly_ring(P) or type(P).__name__ == "PolynomialRing_padic_":
        if R._name not in _s._names(P):
            return P, {} if _s._is_zero(o) else {0: o}, None  # (a coefficient)
        if len(_s._names(P)) != 1 or not hasattr(o, "list"):
            return None
        return P.base_ring(), {i: c for i, c in enumerate(o.list()) if not _s._is_zero(c)}, None
    return P, {} if _s._is_zero(o) else {0: o}, None


def _equal_without_ring(f, o):
    """f == o without the common ring or the embeddings into it, None when that does not decide.
    Coercions of fields are injective: a coefficient that is zero on one side only decides it, and
    rational ones compare in any ring (but two number fields may have no common one; and a real
    number stands for all that round to it, sqrt(2) == RR(sqrt(2)): not taken as rational)."""
    B = f._R._base
    if _s._tower(B) and type(o).__name__ == "MPolynomial":
        # (o of ZZ['x,y'] read in ZZ['x']['y'], which is the same ring to ==)
        N, M = (*_vars(B.base_ring()), *_s._names(B)), _s._names(o.parent())
        if N != M and set(N) == set(M) and not _is_fraction_field(B.base_ring()) and B.base_ring().base_ring() == o.parent().base_ring():
            return False  # (ZZ['y,x'] and ZZ['x']['y'] have no common parent in Sage, ZZ['y,x'] and QQ['x']['y'] do)
        K = common_ring(B.base_ring(), o.parent().base_ring(), True)
        if K is None:
            return False
        T = B if K == B.base_ring() else _s._sa().PolynomialRing(K, *_s._names(B))
        return f._over(T) == T(o)
    S = _s._finite_scalar_ring(o)
    if S is not None and _s._tower(f._R._base) and type(S).__name__ == "IntegerModRing_":
        # (Zmod(6)['x']['y'] is not available: ZZ['x']['y'] modulo 6)
        d, n = [f - int(o)], int(S.characteristic())
        while d and hasattr(d[0], "list"):
            d = [c for t in d for c in t.list()]
        if all(isinstance(c, int) for c in d):
            return all(c % n == 0 for c in d)
        return None
    a, b = _coefficients(f, f._R), _coefficients(o, f._R)
    if a is None or b is None:
        return None
    (A, a, p), (B, b, q) = a, b
    p = _s._minp(p, q)
    if p is not None:
        a, b = ({e: c for e, c in d.items() if e < p} for d in (a, b))
    if a.keys() != b.keys():
        return False
    if _kind(A) == _kind(B) == "nf":
        return None
    for d, h, K in ((a, b, A), (b, a, B)):
        K = K.base_ring() if _is_poly_ring(K) else K
        q = {} if _kind(K) == "inexact" else {e: _rational(c) for e, c in d.items()}
        if len(q) == len(d) and None not in q.values():
            return all(bool(h[e] == c) for e, c in q.items())
    return False if any(_differ(a[e], b[e]) for e in a) else None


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
        return None if type(P).__name__ == "PolynomialRing_padic_" else (True, c)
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


def tower_inverse(B, o):
    """1/o in Sage's ring of the quotients by o of a series over B = ZZ['x']['y']: over QQ['x']['y'] for a
    number, over the fractions in x for a polynomial in x; None for the others, in the fraction field of B."""
    k, bottom = B.base_ring(), B
    while hasattr(bottom, "base_ring") and (_s._tower(bottom) or _polynomials(bottom)):
        bottom = bottom.ring() if _is_fraction_field(bottom) else bottom.base_ring()
    P = None if isinstance(o, int) else o.parent()
    if P is None or P is bottom or _kind(P) is not None:
        K = _s._frac(bottom)
    elif P == k or _is_poly_ring(P) and set(_s._names(P)) <= set(_vars(k)) and P != B:
        K = _s._frac(k)
    else:
        return None
    c = K(o)
    if _s._is_zero(c):
        raise ZeroDivisionError("division by zero")
    return common_ring(B, K)(K(1) / c)
