"""The ring of a matrix or vector with entries that are power series, classes
of a quotient ring, intervals or elements of a tower of number fields: the
ring where its entries meet, and every entry taken into it when the matrix is
made or changed. Loaded at the first such entry (_sage_matrix._one_ring)."""
import _sage_matrix as _sm

_FAILS = (TypeError, ValueError, ArithmeticError, AttributeError, NotImplementedError)

# (R, S) by their ids -> (R, S, their common ring): both are held, so that
# their ids stay theirs; emptied when it is full
_COMMON = {}
_COMMON_SIZE = 256


def one_ring(rows):
    """(P, rows over P) for rows with such an entry, P the ring where all of
    them meet, as Sage's matrix(); TypeError when they have none. An interval
    beside a symbolic entry stays as it is (P is None): SR has no intervals.

    EXAMPLES::

        sage: t = GF(5)[['t']].gen(); M = matrix([[t, 7]]); M, M[0, 1] + 1, M.base_ring()
        ([t 2], 3, Power Series Ring in t over Finite Field of size 5)
        sage: matrix([[t, 1/2]])
        Traceback (most recent call last):
        ...
        TypeError: unable to find a common ring for all elements
        sage: matrix([['1', t]])  # nor has '1' or None one
        Traceback (most recent call last):
        ...
        TypeError: unable to find a common ring for all elements
    """
    sa, ff = _sm._sa(), _sm._ffmat()
    P, last, meets = None, one_ring, True  # (last is no ring yet, nor None, that of '1')
    for r in rows:
        for x in r:
            R = sa.ZZ if type(x) is int else sa.QQ if isinstance(x, _sm._F) else ff._scalar_parent(x)
            if R is last:
                continue
            last = R
            if R is None:
                raise TypeError("unable to find a common ring for all elements")
            meets = meets and P is None
            P = R if P is None else common(P, R)
            if P is None:
                if _symbolic_intervals(rows):
                    return None, rows
                raise TypeError("unable to find a common ring for all elements")
    if meets:
        return P, rows
    return P, [[into(P, x) for x in r] for r in rows]


def _symbolic_intervals(rows):
    SR, ff = _sm._sa().SR, _sm._ffmat()
    Ps = [ff._scalar_parent(x) for r in rows for x in r]
    return any(P is SR for P in Ps) and all(type(P).__name__ == "RealIntervalField_" or ff._ring_class(P) in ("ZZ", "QQ", "SR", "nf", "AA", "QQbar", "num") for P in Ps)


def into(P, x):
    """The entry x in P, where its ring maps (the entries met there)."""
    return x if hasattr(x, "parent") and x.parent() is P else P(x)


def assigned(P, x):
    """x as M[i, j] = x and matrix(P, ...) convert it: what P(x) is, None is
    0. TypeError, or P's error, when P doesn't take it.

    EXAMPLES::

        sage: t = GF(5)[['t']].gen(); M = matrix([[t, t]]); M[0, 1] = 7; M[0, 0] = 1/2; M
        [3 2]
        sage: M[0, 1] = pi
        Traceback (most recent call last):
        ...
        TypeError: unable to convert pi to an element of Power Series Ring in t over Finite Field of size 5

    A series and a fraction where they are in P, a continued fraction as the
    number it is, a list as coefficients::

        sage: U = QQ[['z']]; l = LaurentSeriesRing(QQ, 'z').gen(); matrix(U, [[l, continued_fraction(3/2), [1, 2]]])
        [      z     3/2 1 + 2*z]
    """
    if x is None:
        return P(0)
    if type(x) is int:
        return P(x)
    if isinstance(x, (_sm.Matrix, _sm.Vector)) or getattr(x, "_is_ffmatrix", False) or _sm._is_ffvector(x):
        raise _refused(P, x)
    if type(x).__name__ == "_ContinuedFraction":
        return x._element_of(P)
    if type(x) is range and type(P).__name__ != "RealIntervalField_":
        x = _sm._bounded_list(x)
    ff = _sm._ffmat()
    R, series = ff._scalar_parent(x), type(P).__name__ == "SeriesRing_"
    if type(R).__name__ in _QUOTIENTS and R is not P and ff._characteristic(P) and not _goes(R, P, ff):
        # (GF(5)[['t']] takes no class of QQ[z]/(z^2), 7 neither, but it takes 0)
        if series and x == 0:
            return P(0)
        raise _refused(P, x)
    if series and type(R).__name__ == "_FractionField":
        y = _series_quotient(P, R, x, ff)
        if y is None:
            raise _refused(P, x)
        return y
    if series and getattr(R, "_laurent", False) and not P._laurent and not (
            R.variable_name() == P.variable_name() and _goes(R.base_ring(), P.base_ring(), ff) and x.valuation() >= 0):
        # (1/l, and a Laurent series in another variable)
        raise _refused(P, x)
    if type(P).__name__ in _QUOTIENTS and _sm._inexact_parent(x) is not None and not ff._characteristic(P.cover_ring()):
        x = _sm._decimal_in_qq(x)  # (the simplest fraction, as 0.1 is 1/10 in QQ)
    try:
        y = P(x)
    except (TypeError, ValueError, AttributeError) as e:
        if isinstance(e, ValueError) and type(P).__name__ == "PolynomialRing_ff_":
            raise  # (1/t, as Sage)
        raise _refused(P, x) from None
    if y.parent() is not P and y.parent() != P:
        raise _refused(P, x)
    return y


def _refused(P, x):
    return TypeError("unable to convert %s to an element of %r" % (x, P))


def _series_quotient(P, R, x, ff):
    """The fraction x of polynomials (its field is R) as a series of P: its
    numerator over its denominator, a unit at 0 where P has no 1/t. None
    where P(x) has no such meaning: other variables or coefficients.

    TESTS::

        sage: z = QQ['z'].gen(); U = QQ[['z']]; v = vector(U, [1/(1 + z), z/z]); v[0][3], v[1], v[0].parent() is U
        (-1, 1, True)
        sage: matrix(U, [[1/z]])
        Traceback (most recent call last):
        ...
        TypeError: unable to convert 1/z to an element of Power Series Ring in z over Rational Field
    """
    N, sa = ff._numerators(R), _sm._sa()
    if type(N).__name__ == "MPolynomialRing_":
        return None
    if N.variable_name() != P.variable_name() or not _goes(N.base_ring(), P.base_ring(), ff):
        # (Laurent series over QQ take a fraction in any variable, as Sage's)
        return P(x) if P._laurent and N.base_ring() in (sa.ZZ, sa.QQ) and not ff._characteristic(P) else None
    d = P(N(x.denominator()))
    import _sage_series
    if not (d.valuation() == 0 or P._laurent) or not _sage_series._is_unit(d[d.valuation()], P.base_ring()):
        return None
    return P(P(N(x.numerator())) / d)


def common(R, S):
    """The ring where entries of R and of S meet, R's first, or None: that of
    a + b, when both map into it."""
    if R is S:
        return R
    sa = _sm._sa()
    if S is sa.ZZ or S is sa.QQ and R is sa.ZZ:
        return R if S is sa.ZZ else S
    if R is sa.ZZ:
        return S
    key = id(R), id(S)
    got = _COMMON.get(key)
    if got is None:
        if len(_COMMON) >= _COMMON_SIZE:
            _COMMON.clear()
        got = _COMMON[key] = R, S, _find_common(R, S)
    if got[2] is None and (_beyond(R, S) or _beyond(S, R)):
        raise NotImplementedError("a matrix with entries of %s and %s is not available in sagebrush yet" % (R, S))
    return got[2]


def _find_common(R, S):
    ff = _sm._ffmat()
    if R == S:
        return R
    P, Q = ff._order_field(R), ff._order_field(S)
    if P is not R or Q is not S:
        return common(P, Q)
    if type(R).__name__ == type(S).__name__ == "RealIntervalField_":
        # (the lower precision: an interval of the higher one lies in one of it, not the other way)
        return R if R.precision() <= S.precision() else S
    if all(ff._ring_class(X) not in (None, "rel") for X in (R, S)):
        try:
            return ff._vector_pushout(R, S)
        except NotImplementedError:
            return None
    for T in _candidates(R, S, ff):
        if T is not None and _goes(R, T, ff) and _goes(S, T, ff):
            return T
    return None


def _candidates(R, S, ff):
    def element(X):
        # (one that tells X from the rings below it)
        try:
            return X.gen()
        except _FAILS:
            return X(1)
    for f in (lambda: (element(R) + element(S)).parent(), lambda: ff._meet_ring(R, S), lambda: _extended(R, S), lambda: _extended(S, R)):
        try:
            yield f()
        except _FAILS:
            pass


def _extended(R, K):
    """The ring of series R over the ring where its coefficients meet K."""
    if type(R).__name__ != "SeriesRing_" or type(K).__name__ in _OVER_A_RING | _QUOTIENTS or K is _sm._sa().SR:
        return None
    sa, C = _sm._sa(), common(R.base_ring(), K)
    return None if C is None else (sa.LaurentSeriesRing if R._laurent else sa.PowerSeriesRing)(C, R.variable_name(), default_prec=R.default_prec())


def _beyond(R, S):
    """Whether numbers of R (of a field without rounding) and S meet in a ring
    that can't be made here: polynomials, or classes of them, over the ring
    where S's coefficients meet R, and complex intervals."""
    ff, sa = _sm._ffmat(), _sm._sa()
    if not (type(R).__name__ == "RealIntervalField_" or ff._tower(R) or ff._ring_class(R) in ("nf", "AA", "QQbar")):
        return False
    if type(S).__name__ in _OVER_A_RING | _QUOTIENTS:
        N = ff._numerators(S)
        return common(N.cover_ring().base_ring() if type(S).__name__ in _QUOTIENTS else N.base_ring(), R) is not None
    return S is sa.QQbar and type(R).__name__ == "RealIntervalField_"


# (R[x]/(f), and those of polynomials in several variables by an ideal: two classes of one name)
_QUOTIENTS = frozenset(("QuotientRing_", "_QuadraticQuotient"))

# (rings of polynomials, their fractions, and series: each over a ring of coefficients)
_OVER_A_RING = frozenset(("PolynomialRing_", "PolynomialRing_nf_", "PolynomialRing_ff_", "PolynomialRingInexact", "MPolynomialRing_",
                          "_FractionField", "_TowerRing", "_SeriesPolynomialRing", "SeriesRing_"))


def _goes(R, T, ff):
    """Whether R has a canonical map into T. Asked of T; where T can't tell,
    by what is known of the two rings."""
    sa = _sm._sa()
    if R is T or R is sa.ZZ or R == T:
        return True
    if T is sa.SR:
        # (series and quotients have no symbolic value, and our expressions hold no intervals)
        return ff._ring_class(R) not in (None, "mod", "rel") and (ff._ring_class(R) != "nf" or ff._embedded(R))
    kind, num = type(T).__name__, ff._num_kind(R)
    if kind == "RealIntervalField_":
        # (an inexact number has no canonical interval)
        return num is None and (R is sa.QQ or R is sa.AA or ff._ring_class(R) == "nf" and ff._embedded(R))
    if type(R).__name__ == "RealIntervalField_" and ff._num_kind(T) is not None:
        return False
    try:
        if T.has_coerce_map_from(R):
            return True
    except _FAILS:
        pass
    if kind in _OVER_A_RING:
        return _goes_over(R, T, ff)
    if kind in _QUOTIENTS:
        Q = T.cover_ring()
        if type(R).__name__ not in _QUOTIENTS:
            return _goes(R, Q, ff)
        ideal = [hasattr(X, "defining_ideal") for X in (R, T)]
        return ideal[0] == ideal[1] and _goes(R.cover_ring(), Q, ff) and all(
            T(Q(f)) == 0 for f in (R.defining_ideal().gens() if ideal[0] else [R.modulus()]))
    if _sm._is_padic(T):
        return R is sa.QQ and T._field or _sm._is_padic(R) and R._p == T._p and (T._field or not R._field)
    return False


def _goes_over(R, T, ff):
    """Whether R maps into T, polynomials or series over a ring B, or
    fractions of polynomials: when it maps into B, or when it is of T's sort,
    in some of T's variables, over a ring that maps into B."""
    N = ff._numerators(T)
    if _goes(R, N.base_ring(), ff):
        return True
    if type(R).__name__ not in _OVER_A_RING or N is T and ff._numerators(R) is not R:
        return False
    U = ff._numerators(R)
    if (type(U).__name__ == "SeriesRing_") != (type(N).__name__ == "SeriesRing_") or getattr(U, "_laurent", False) != getattr(N, "_laurent", False):
        # (Sage's matrix() has no ring for a power series beside a Laurent series)
        return False
    # (the names of the variables, not the generators: (1 + O(5^4))*t over Qp(5))
    names = lambda X: {str(g) for g in X.gens()} if type(X).__name__ == "MPolynomialRing_" else {X.variable_name()}
    return names(U) <= names(N) and _goes(U.base_ring(), N.base_ring(), ff)
