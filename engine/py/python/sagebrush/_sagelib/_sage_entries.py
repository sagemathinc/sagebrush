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
    if hasattr(x, "parent"):
        if x.parent() is P:
            return x
        if type(P).__name__ == "SeriesRing_" and type(x.parent()).__name__ == "_FractionField":
            from _sage_join import _added
            return _added(x, P)
    return P(x)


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
        sage: vector(RIF, [CyclotomicField(4).gen()])
        Traceback (most recent call last):
        ...
        ValueError: an imaginary quadratic element has no real interval

    sqrt(2) in a tower over a field embedded in the reals (Sage refuses it)::

        sage: K = QuadraticField(2, 's'); L = K.extension(polygen(K)^2 - 3, 'v'); matrix(L, [[sqrt(2), 0]]), vector(L, [sqrt(2)])[0]^2
        ([s 0], 2)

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
    if type(R).__name__ in _QUOTIENTS and R is not P and ff._characteristic(P) and not (
            type(P).__name__ in _QUOTIENTS and (ff._characteristic(R) or R.cover_ring().base_ring() is _sm._sa().ZZ)) and not _goes(R, P, ff):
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
        if isinstance(e, ValueError) and (type(P).__name__ == "PolynomialRing_ff_" or type(P).__name__ == "RealIntervalField_" and ff._ring_class(R) == "nf"):
            raise  # (1/t, and a number that isn't real, as Sage)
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
    y = P(P(N(x.numerator())) / d)
    # (a pole only from polynomials over P's own coefficients: P(1/x) is refused for x of ZZ['x'] and P over QQ)
    return y if y.valuation() >= 0 or N.base_ring() == P.base_ring() else None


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
    if type(R).__name__ != "SeriesRing_" or type(K).__name__ in _OVER_A_RING | _QUOTIENTS or _sm._is_sr(K):
        return None
    if _no_series_with(R, K):
        return None
    sa, C = _sm._sa(), common(R.base_ring(), K)
    return None if C is None else (sa.LaurentSeriesRing if R._laurent else sa.PowerSeriesRing)(C, R.variable_name(), default_prec=R.default_prec())


def _no_series_with(R, K):
    """Whether K is a tower of number fields whose numbers have no sum with the series of R, as in Sage: a root above its
    lowest field was chosen by embedding=.

    TESTS::

        sage: x = polygen(QQ); V = NumberField([x^2 - 3, x^2 - 2], names='v,u', embedding=[2, 1]); W = NumberField([x^2 - 3, x^2 - 2], names='v,u')
        sage: t = QQ[['t']].gen(); matrix([[W.gen(), t]])
        [v t]
        sage: matrix([[t, V.gen()]])
        Traceback (most recent call last):
        ...
        TypeError: unable to find a common ring for all elements
    """
    if type(R).__name__ != "SeriesRing_" or not _sm._ffmat()._tower(K):
        return False
    from _sage_series_coerce import beside_tower
    return not beside_tower(R, K)


def _beyond(R, S):
    """Whether numbers of R (of a field without rounding) and S meet in a ring
    that can't be made here: polynomials, or classes of them, over the ring
    where S's coefficients meet R, and complex intervals."""
    ff, sa = _sm._ffmat(), _sm._sa()
    if not (type(R).__name__ == "RealIntervalField_" or ff._tower(R) or ff._ring_class(R) in ("nf", "AA", "QQbar")):
        return False
    if type(S).__name__ in _OVER_A_RING | _QUOTIENTS:
        if _no_series_with(S, R):
            return False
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
    if _sm._is_sr(T):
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


def over_held(R, rows, ncols):
    """The matrix over R, a ring of polynomials, of series, of intervals or
    the like (_takes_entries), with the entries of rows converted into R. A
    tower of number fields has the matrices of number fields."""
    ncols = _sm._even(rows, ncols)
    if _sm._ffmat()._tower(R):
        return _sm._ffmat().FFMatrix(R, [list(r) for r in rows], ncols)
    M = _sm.Matrix(_sm._sa().SR, [], ncols)
    M._rows = [[assigned(R, x) for x in r] for r in rows]
    if _sm._poly_parent(R):
        M._poly = R
    elif not M._rows or not ncols:
        M._base = R  # (no entry tells it)
    return M


def held_entry(M, R, first, x):
    """x as an entry of M, whose entries are in R (_held_ring) or, over SR,
    where x or M's first entry is an interval."""
    if R is not None:
        return assigned(R, x)
    SR = _sm._sa().SR
    if type(x).__name__ != "RealIntervalElement":
        return _sm._symbolic_entry(SR(x))  # (1/3 in SR, not a number that the interval beside it would take in)
    if sum(type(y).__name__ == "Expression" for r in M._rows for y in r) < 2:
        # (this matrix would be one over RIF)
        raise NotImplementedError("an interval in place of the only symbolic entry of a matrix over %s is not available in sagebrush yet" % (SR,))
    return x


def empty_product_ring(A, B):
    """The ring where the matrices or vectors A and B meet, for a product
    without terms: its zeros are in it, though no entry tells it. None for
    the rings whose zero is the number 0.

    TESTS::

        sage: T = GF(5)[['t']]; M = matrix(T, 1, 0)*matrix(ZZ, 0, 1); M[0, 0].parent() is T, M[0, 0] + 7
        (True, 2)
        sage: (matrix(T, 2, 0)*vector(T, [])).base_ring() is T, (vector(T, [])*vector(T, [])).parent() is T
        (True, True)
    """
    R, S = A.base_ring(), B.base_ring()
    if not (_sm._takes_entries(R) or _sm._takes_entries(S)):
        return None
    P = common(R, S)
    if P is None:
        raise TypeError("unsupported operand parent(s) for *: '%s' and '%s'" % (A.parent(), B.parent()))
    return P if _sm._takes_entries(P) and not _sm._ffmat()._tower(P) else None


def without_entries(A, B, op, m, n):
    """The m x n matrix A op B, m or n 0, where A or B has no entries and
    is over a ring that only entries tell otherwise: over the
    ring where both meet; None for any other A and B.  B may be a number too,
    for * and /.

    TESTS::

        sage: T = QQ[['t']]; B = matrix(T, 1, 0); Z = matrix(ZZ, 1, 0); I = matrix(ZZ, [[1]])
        sage: {M.base_ring() for M in (B + Z, Z + B, B - Z, Z - B, I*B, B.transpose()*I, B/2, B*(1/2), T.gen()*Z)} == {T}
        True
        sage: M = matrix([[T.gen()]]); {A.base_ring() for A in (M*Z, Z.transpose()*M, M*B, B.transpose()*M)} == {T}
        True
        sage: (matrix(ZZ[['t']], 0, 1) - matrix(QQ, 0, 1)).base_ring()
        Power Series Ring in t over Rational Field
        sage: (matrix(QQ['x'], 0, 0)^2).base_ring()
        Univariate Polynomial Ring in x over Rational Field
        sage: (matrix(GF(5)[['t']], 1, 0)/2).base_ring()
        Power Series Ring in t over Finite Field of size 5
        sage: matrix(GF(5)[['t']], 1, 0) + matrix(QQ, 1, 0)
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: 'Full MatrixSpace of 1 by 0 dense matrices over Power Series Ring in t over Finite Field of size 5' and 'Full MatrixSpace of 1 by 0 dense matrices over Rational Field'
    """
    R, sa = A.base_ring(), _sm._sa()
    if isinstance(B, _sm.Matrix):
        S = B.base_ring()
    elif op == "/" and isinstance(B, int) and _sm._ffmat()._characteristic(R):
        R(1)/R(B)  # (ZeroDivisionError for a multiple of the characteristic, as with entries)
        S = R
    else:
        S = sa.ZZ if isinstance(B, int) and op == "*" else sa.QQ if isinstance(B, (int, _sm._F)) else _sm._ffmat()._scalar_parent(B)
        if S is None:
            return None
    P = _ring_of_none(R, S, not isinstance(B, _sm.Matrix))
    if P is None:
        raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, A.parent(), B.parent() if isinstance(B, _sm.Matrix) else S))
    return over_held(P, [[] for _ in range(m)], n)


def _ring_of_none(R, S, scalar):
    """The ring of what has no entries, from the rings R and S (S a scalar's: scalar); None when they don't meet. SR beside
    intervals: no interval has to come into it. A matrix over QQ, or series over it, by a scalar over GF(p): over GF(p)."""
    sa, ff = _sm._sa(), _sm._ffmat()
    if _sm._is_sr(R) and type(S).__name__ == "RealIntervalField_" or _sm._is_sr(S) and type(R).__name__ == "RealIntervalField_":
        return sa.SR
    P = common(R, S)
    if P is not None or not scalar:
        return P
    series = [X for X in (R, S) if type(X).__name__ == "SeriesRing_"]
    B, F = (X.base_ring() if X in series else X for X in (R, S))
    if ff._characteristic(R) or not series or B not in (sa.ZZ, sa.QQ) or not ff._characteristic(F) or not F.is_field() or len({X.variable_name() for X in series}) > 1:
        return None
    return (sa.LaurentSeriesRing if any(X._laurent for X in series) else sa.PowerSeriesRing)(F, series[0].variable_name(), default_prec=series[-1].default_prec())


def beside_none(a, o, op, left):
    """a op o (o op a when left) when one of them is a matrix without entries and either is over series, a quotient ring or
    intervals: of the ring where entries of both would meet. None for any other two, and where the shapes don't fit.

    TESTS::

        sage: K = QuadraticField(5, 's'); T = QQ[['t']]; F = GF(5)[['t']]; t = T.gen(); u = F.gen(); Q = QQ['z'].quotient(polygen(QQ, 'z')^2 + 1, 'w')
        sage: E = lambda R: matrix(R, 1, 0)
        sage: (E(QQ)*u).base_ring(), (u*E(QQ)).base_ring(), (E(T)*GF(5)(2)).base_ring(), (E(T)*u).base_ring()
        (Power Series Ring in t over Finite Field of size 5, Power Series Ring in t over Finite Field of size 5, Power Series Ring in t over Finite Field of size 5, Power Series Ring in t over Finite Field of size 5)
        sage: {x.base_ring() for x in (E(SR)*RIF(2), E(RIF)*SR(2), E(RIF)/SR(2), E(SR) + E(RIF), E(RIF) - E(SR), E(SR)*matrix(RIF, 0, 1), matrix(SR, 0, 1)*vector(RIF, [1]))}
        {Symbolic Ring}
        sage: {(x.dimensions(), x.base_ring()) for M in (matrix(RIF, 0, 3), matrix(RIF, 3, 0)) for N in [matrix(SR, *M.dimensions())] for x in (M + N, N + M, M - N, N - M, M*pi, pi*M, M*SR(2), M*sqrt(2), M/pi)} == {((0, 3), SR), ((3, 0), SR)}
        True
        sage: [{(M/2).base_ring(), (M/1).base_ring(), (M/QQ(2)).base_ring()} == {P} for R, P in ((ZZ[['t']], T), (LaurentSeriesRing(ZZ, 't'), LaurentSeriesRing(QQ, 't')), (ZZ['z'].quotient(polygen(ZZ, 'z')^2, 'w'), QQ['z'].quotient(polygen(QQ, 'z')^2, 'w'))) for M in (E(R), matrix(R, 0, 1))]
        [True, True, True, True, True, True]
        sage: (E(F)/2).base_ring() is F, (E(F)/1).base_ring() is F, (E(ZZ[['t']])*2).base_ring() is ZZ[['t']]
        (True, True, True)
        sage: a = (2/3).numerator; [(E(R)*a).base_ring() is R and (a*E(R)).base_ring() is R for R in (F, ZZ[['t']], T, Q)], (E(ZZ[['t']])/a).base_ring() is T, (E(F)/a).base_ring() is F
        ([True, True, True, True], True, True)
        sage: E(ZZ[['t']])/0
        Traceback (most recent call last):
        ...
        ZeroDivisionError: rational division by zero
        sage: E(F)/5
        Traceback (most recent call last):
        ...
        ZeroDivisionError: Can't divide by something indistinguishable from 0
        sage: (E(F)*QQ(2)).base_ring()
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for *: 'Full MatrixSpace of 1 by 0 dense matrices over Power Series Ring in t over Finite Field of size 5' and 'Rational Field'
        sage: {x.base_ring() for x in (E(K)*t, t*E(K), E(K) + E(T), E(T) - E(K), E(K)*matrix(T, 0, 1), matrix(K, 0, 1)*vector(T, [1]), matrix(T, 0, 1)*vector(K, [1]))}
        {Power Series Ring in t over Number Field in s with defining polynomial x^2 - 5 with s = 2.236067977499790?}
        sage: {x.base_ring() for x in (E(K)*RIF(2), E(RR)*RIF(2), E(AA)*RIF(2), E(K) + E(RIF), E(RIF)*matrix(AA, 0, 1), matrix(RIF, 0, 1)*vector([1]), vector(QQ, [1])*matrix(RIF, 1, 0))}
        {Real Interval Field with 53 bits of precision}
        sage: a = RIF(2); {x.base_ring() for R in (RR, RDF, QQ, K) for M in (E(R), matrix(R, 0, 1)) for x in (M*a, a*M, M/a)}
        {Real Interval Field with 53 bits of precision}
        sage: def refused(f):
        ....:     try: return f().base_ring()
        ....:     except (TypeError, NotImplementedError) as e: return type(e).__name__
        sage: [{refused(f) for f in (lambda: E(R)*a, lambda: a*E(R), lambda: E(R)/a)} for R in (CC, CDF)]
        [{'NotImplementedError'}, {'NotImplementedError'}]
        sage: {refused(f) for R in (RR, RDF, CC, CDF) for f in (lambda: E(R) + E(RIF), lambda: E(RIF) + E(R), lambda: E(RIF)*R(2))}
        {'TypeError'}
        sage: E(CC)*a
        Traceback (most recent call last):
        ...
        NotImplementedError: a matrix over the Complex Interval Field with 53 bits of precision is not available in sagebrush yet
        sage: (matrix(F, 0, 1)*vector(QQ['x'], [1])).base_ring()
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for *: 'Full MatrixSpace of 0 by 1 dense matrices over Power Series Ring in t over Finite Field of size 5' and 'Ambient free module of rank 1 over the principal ideal domain Univariate Polynomial Ring in x over Rational Field'
        sage: (matrix(T, 0, 1)*vector(QQ, [1])).base_ring(), (vector(ZZ, [1])*matrix(Q, 1, 0)).base_ring() is Q, E(K)*matrix(T, 0, 1)
        (Power Series Ring in t over Rational Field, True, [0])
        sage: E(F) + E(QQ)
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: 'Full MatrixSpace of 1 by 0 dense matrices over Power Series Ring in t over Finite Field of size 5' and 'Full MatrixSpace of 1 by 0 dense matrices over Rational Field'
    """
    ff, sa = _sm._ffmat(), _sm._sa()
    A, B = (o, a) if left else (a, o)
    matrix, vector = [isinstance(x, _sm.Matrix) or getattr(x, "_is_ffmatrix", False) for x in (A, B)], [isinstance(x, _sm.Vector) or _sm._is_ffvector(x) for x in (A, B)]
    both = all(m or v for m, v in zip(matrix, vector))
    if both:
        R, S = A.base_ring(), B.base_ring()
    else:
        x = B if matrix[0] else A
        if isinstance(x, _sm._SEQUENCES) or isinstance(x, bool) or op in "+-":
            return None
        c = sa.ZZ if type(x) is int else sa.QQ if isinstance(x, _sm._F) else ff._scalar_parent(x)
        if op == "/" and c is sa.ZZ:
            c = sa.QQ
        R, S = (A.base_ring(), c) if matrix[0] else (c, B.base_ring())
    if R is None or S is None or not any(type(X).__name__ in _sm._APART or type(X).__name__ == "SeriesRing_" for X in (R, S)):
        return None
    if not both:
        if op == "/" and (left or x == 0 or isinstance(x, (int, _sm._F)) and ff._characteristic(R)):
            return None
        m, n = (A if matrix[0] else B).dimensions()
    elif op in "+-":
        if not all(matrix) or A.dimensions() != B.dimensions():
            return None
        m, n = A.dimensions()
    elif op == "*" and (A.ncols() if matrix[0] else len(A)) == (B.nrows() if matrix[1] else len(B)):
        m, n = A.nrows() if matrix[0] else None, B.ncols() if matrix[1] else None
    else:
        return None
    M, N = (R, S) if matrix[0] else (S, R)
    if M is sa.AA and (op in "+-" or not both) and type(N).__name__ != "RealIntervalField_" or N is sa.AA and op in "+-" and type(M).__name__ != "RealIntervalField_":
        # (as Sage: a matrix over AA and one of series have a product, no sum, nor a product with a series)
        P = None
    elif not both and type(N).__name__ == "RealIntervalField_" and ff._num_kind(M) is not None:
        if "Complex" in type(M).__name__:
            # (Sage: over CIF)
            raise NotImplementedError("a matrix over the Complex Interval Field with %d bits of precision is not available in sagebrush yet" % _lower(M, N).precision())
        P = _lower(M, N) if ff._ring_class(M) == "num" and "Real" in type(M).__name__ else None
    else:
        P = _ring_of_none(M, N, not both)
    if P is None:
        raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, *(repr(x.parent() if hasattr(x, "parent") else X) for x, X in zip((A, B), (R, S)))))
    if m is None or n is None:
        ff._admit_size(P, 1, m if n is None else n)
        return sa.vector(P, [0]*(m if n is None else n))
    ff._admit_size(P, m, n)
    return over_held(P, [[0]*n for _ in range(m)], n) if _sm._takes_entries(P) else sa.matrix(P, m, n)


def _lower(R, S):
    """The intervals of the lower precision of R, of numbers with a precision or of intervals, and S, of intervals."""
    return S if R.precision() >= S.precision() else _sm._sa().RealIntervalField(R.precision())


def by_interval(M, a, op, left):
    """M*a, a*M (left) or M/a for a matrix or vector M and an interval a, where the entries of M go into intervals as numbers;
    None where they don't, for M*a and M/a. A quotient is the product with 1/a.

    TESTS::

        sage: a = RIF(1/3); K = QuadraticField(5, 's')
        sage: L = [(R, make(R)) for R in (ZZ, QQ, RR, RDF, RealField(100), AA, K, RIF) for make in (lambda R: matrix(R, [[2, 3]]), lambda R: vector(R, [2, 3]))]
        sage: all((x.base_ring() is RIF, [y.endpoints() for y in x.list()]) == (True, [(RIF(n)*b).endpoints() for n in (2, 3)]) for R, M in L for x, b in ((M*a, a), (a*M, a), (M/a, 1/a)))
        True
        sage: b = RealIntervalField(90)(1/3); L = [M*c for R, c in ((RealField(20), a), (RealField(20), b), (RR, b), (RDF, b), (RealIntervalField(90), a), (RIF, b)) for M in (matrix(R, [[3]]), vector(R, [3]), matrix(R, 1, 0))]
        sage: [x.base_ring().precision() for x in L]
        [20, 20, 20, 20, 20, 20, 53, 53, 53, 53, 53, 53, 53, 53, 53, 53, 53, 53]
        sage: [tuple(str(e) for e in L[k][0, 0].endpoints()) for k in (0, 6)], (b*matrix(RR, [[3]])).base_ring() is RIF
        ([('0.99999', '1.0001'), ('0.999999999999999', '1.00000000000001')], True)
        sage: x = RR(1/3); (matrix([[x]])*RIF(3))[0, 0].endpoints() == (RIF(x)*3).endpoints()
        True
        sage: a*matrix(K, [[K.gen()]]), a*vector(AA, [AA(2).sqrt()]), RIF(2)*matrix(RealField(100), [[1/3]])
        ([0.745355992499930?], (0.471404520791032?), [0.6666666666666667?])
        sage: def refused(f):
        ....:     try: return f() and False
        ....:     except (TypeError, NotImplementedError) as e: return type(e).__name__
        sage: [{refused(f) for M in (matrix(R, 1, 1, [1]), vector(R, [1])) for f in (lambda: M*a, lambda: a*M, lambda: M/a)} for R in (CC, CDF, GF(5))]
        [{'NotImplementedError'}, {'NotImplementedError'}, {'TypeError'}]
        sage: matrix(CC, [[1]])*a
        Traceback (most recent call last):
        ...
        NotImplementedError: a matrix over the Complex Interval Field with 53 bits of precision is not available in sagebrush yet
    """
    ff, sa, R, S = _sm._ffmat(), _sm._sa(), M.base_ring(), a.parent()
    if "Complex" in type(R).__name__ and ff._num_kind(R) is not None:
        raise NotImplementedError("a %s over the Complex Interval Field with %d bits of precision is not available in sagebrush yet" % ("matrix" if hasattr(M, "nrows") else "vector", _lower(R, S).precision()))
    if R is sa.SR or type(R).__name__ == "SeriesRing_" or type(R).__name__ in _QUOTIENTS or _sm._polynomials_ring(M) is not None:
        if left:
            raise NotImplementedError("the product of an interval and a matrix or vector over %s is not available in sagebrush yet" % (R,))
        return None
    if ff._num_kind(R) is not None or type(R).__name__ == "RealIntervalField_":
        S = _lower(R, S)
        a = S(a)
    elif common(R, S) is not S:
        raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, *((S, M.parent()) if left else (M.parent(), S))))
    if op == "/":
        a = 1/a
    if hasattr(M, "nrows"):
        return over_held(S, [[S(x)*a for x in r] for r in M.rows()], M.ncols())
    return sa.vector(S, [S(x)*a for x in M])


def ring_beside_numbers(A, B, product):
    """The ring of the product of A and B, a matrix and a vector, when one is
    over ZZ or QQ and the other over a quotient ring, intervals or a Laurent
    series ring that takes the numbers, or when symbolic numbers and
    intervals gave intervals only; else None.

    TESTS::

        sage: Q = QQ['z'].quotient(polygen(QQ)^2 + 1, 'w'); A = matrix(QQ, [[1, 2], [3, 4]]); v = vector(Q, [1, 2]); w = vector([RIF(1), 2])
        sage: {(A*v).base_ring(), (v*A).base_ring()} == {Q}, {(A*w).base_ring(), (w*A).base_ring()} == {RIF}
        (True, True)
        sage: (A.change_ring(RIF)*vector([pi, 1])).base_ring()
        Real Interval Field with 53 bits of precision
        sage: w = vector([ZZ[['t']].gen()])*matrix(QQ, [[1]]); w.base_ring(), w[0].parent() is w.base_ring()
        (Power Series Ring in t over Rational Field, True)
        sage: (vector([LaurentSeriesRing(ZZ, 't').gen()])*matrix([[1]])).base_ring()
        Laurent Series Ring in t over Integer Ring
    """
    def held(x):
        R = _sm._apart_ring(x) or (x._ring or x.base_ring() if isinstance(x, _sm.Vector) else x._held())
        return R if type(R).__name__ in _sm._APART or type(R).__name__ == "SeriesRing_" else None
    for x, y in ((A, B), (B, A)):
        R = held(x)
        if R is not None and (S := y.base_ring()) in (_sm._sa().ZZ, _sm._sa().QQ):
            return common(R, S)
        if type(R).__name__ == "RealIntervalField_" and _sm._is_sr(S) and all(type(x).__name__ == "RealIntervalElement" for x in list.__iter__(product)):
            return R
    return None


def met(a, o, op, left, R):
    """a and o, one of them a matrix or vector over R (_apart_ring), as they
    meet: TypeError where a class meets the series, or classes, of a ring
    without it, or intervals a vector over RR; a vector over AA comes into R.

    TESTS::

        sage: Q = QQ['z'].quotient(polygen(QQ)^2 + 1, 'w'); t = GF(5)[['t']].gen(); M = matrix([[RIF(2), 1]])
        sage: def refused(f):
        ....:     try: return f() and False
        ....:     except TypeError: return True
        sage: A = matrix(Q, [[1, 2]]); B = matrix([[t, 2]]); v = vector([t, 1])
        sage: [refused(f) for f in (lambda: A + B, lambda: B - A, lambda: A*t, lambda: t*A, lambda: A*v, lambda: B*Q(2), lambda: Q(2)*v, lambda: M*vector(RR, [1, 2]), lambda: vector(RDF, [1])*M)]
        [True, True, True, True, True, True, True, True, True]
        sage: (M*vector(AA, [1, 2])).base_ring()
        Real Interval Field with 53 bits of precision
        sage: K = QuadraticField(2, 's'); v = vector(K, [K.gen(), 1]); w = vector(RIF, [1, 1/3])
        sage: v + w, w + v
        ((2.414213562373095?, 1.333333333333334?), (2.414213562373095?, 1.333333333333334?))
        sage: v - w, w - v
        ((0.414213562373095?, 0.6666666666666667?), (-0.414213562373095?, -0.6666666666666667?))
        sage: v*w, w*v, v.dot_product(w), w.dot_product(v)
        (1.747546895706429?, 1.747546895706429?, 1.747546895706429?, 1.747546895706429?)
        sage: {x.base_ring() for x in (v + w, w - v)} == {RIF}
        True
    """
    ff = _sm._ffmat()
    rings = [x.base_ring() if isinstance(x, (_sm.Matrix, _sm.Vector)) or _sm._is_ffvector(x) or getattr(x, "_is_ffmatrix", False) else ff._scalar_parent(x) for x in (a, o)]
    if type(R).__name__ == "RealIntervalField_":
        k = 0 if _sm._is_ffvector(a) else 1 if _sm._is_ffvector(o) else None
        if k is None:
            return a, o
        if common(*rings) is R:
            v = _sm._sa().vector(R, list((a, o)[k]))
            return (v, o) if k == 0 else (a, v)
    elif not _of_classes(*rings):
        return a, o
    names = [repr(x.parent() if hasattr(x, "parent") else P) for x, P in zip((a, o), rings)]
    raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, *(names[::-1] if left else names)))


def meets_rationals(A, B, op="*"):
    """TypeError for matrices or vectors A and B over QQ and a ring of
    positive characteristic, series over GF(5) say: 1/2 is in it, but QQ
    doesn't map there (matrix(GF(5)[['t']], A) converts it).

    TESTS::

        sage: A = matrix(QQ, [[1, 2]]); B = A.change_ring(GF(5)[['t']]); A == B, B in [A], matrix(ZZ, [[1, 2]]) == B
        (False, False, True)
        sage: A + B
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for +: 'Full MatrixSpace of 1 by 2 dense matrices over Rational Field' and 'Full MatrixSpace of 1 by 2 dense matrices over Power Series Ring in t over Finite Field of size 5'
    """
    QQ, R, S = _sm._sa().QQ, A.base_ring(), B.base_ring()
    if R is not S and (R is QQ and _apart(S) or S is QQ and _apart(R) or _of_classes(R, S)):
        raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, A.parent(), B.parent()))


def _apart(R):
    return _sm._takes_entries(R) and _sm._ffmat()._characteristic(R)


def _of_classes(R, S):
    """Whether one of R and S is a quotient ring, the other a ring of series
    or a quotient ring, and there is none that takes both."""
    names = {type(R).__name__, type(S).__name__}
    return bool(names & _QUOTIENTS) and names <= _QUOTIENTS | {"SeriesRing_"} and common(R, S) is None


def from_constants(f, A, args, kw):
    """The method f of the matrix A over a quotient ring whose entries are
    rational numbers: its value for the matrix over QQ, taken into the ring,
    where the units of QQ stay units.

    TESTS::

        sage: Q = QQ['z'].quotient(polygen(QQ)^2 + 1, 'w'); A = matrix(QQ, [[1, 2], [3, 4]]).change_ring(Q)
        sage: P, L, U = A.LU(); P*L*U == A, U.base_ring() is Q, A.elementary_divisors()
        (True, True, [1, 1])
    """
    import _sage_matrix_sr
    R = A._held()
    B = _sage_matrix_sr.over_constants(A, R)
    if f.__name__ == "jordan_form" and (args or kw.get("base_ring") is not None):
        raise TypeError("the entries of the matrix are in %r: change_ring gives one over another ring" % (R,))
    if B is None or B.base_ring() is not _sm._sa().QQ:
        raise NotImplementedError("%s of a matrix over %r is not available in sagebrush yet" % (f.__name__, R))
    if f.__name__ == "LU" and not args and kw.get("pivot") is None:
        kw = dict(kw, pivot="nonzero")  # (as Sage in a ring without an order)

    def into(x):
        if isinstance(x, _sm.Matrix):
            C = x.change_ring(R)
            C._subdiv = x._subdiv
            return C
        return type(x)(map(into, x)) if isinstance(x, (list, tuple)) else R(x)
    return into(f(B, *args, **kw))


def base_extend(obj, R):
    """The matrix or space obj over R, where its ring maps into R.

    TESTS::

        sage: M = matrix(QQ, [[1, 2]]).change_ring(QQ[['t']]); M.base_extend(QQ[['t']]) == M
        True
        sage: M.base_extend(LaurentSeriesRing(QQ, 't')).base_ring()
        Laurent Series Ring in t over Rational Field
        sage: M.base_extend(QQ)
        Traceback (most recent call last):
        ...
        TypeError: no base extension defined
    """
    # (obj._base is SR for a matrix over many another ring; SR and the padics don't implement the parents' map API)
    B = obj.base_ring()
    if R is B or R == B:
        return obj
    if not _sm._is_sr(R) and (_sm._takes_entries(R) or _sm._takes_entries(B) or _sm._is_padic(R) or _sm._is_padic(B)):
        if not _goes(B, R, _sm._ffmat()):
            raise TypeError("no base extension defined")
        return obj.change_ring(R)
    return _sm._base_extend(obj, R)


# ---- == where the two rings meet in one that no matrix here has: Sage compares the images of both sides in the ring
# where they meet, and has them unequal where there is none. That ring has a basis over its numbers: the powers of the
# variables (below the degree of the modulus, for classes), so the coefficients tell, compared where they meet.

_CLASSES = ("ZZ", "QQ", "SR", "nf", "rel", "AA", "QQbar", "num", "mod")


def _number_sort(R):
    """What numbers R has: a class of _ring_class, "padic", "interval", or None for a ring of others."""
    c = _sm._ffmat()._ring_class(R)
    return c if c in _CLASSES else "interval" if type(R).__name__ == "RealIntervalField_" else "padic" if _sm._is_padic(R) else None


def _built(R):
    """(sort, ring of the coefficients, names of the variables) of a ring of "poly"nomials, "fractions" of them,
    "series" or "classes" of polynomials; of "numbers" without names; a "tower" is polynomials over series; None for another."""
    if _number_sort(R) is not None:
        return "numbers", R, ()
    N, t = _sm._ffmat()._numerators(R), type(R).__name__
    if t in _QUOTIENTS:
        N = R.cover_ring()
    elif not (type(N).__name__ in _POWERS):
        return None
    names = tuple(map(str, N.gens())) if type(N).__name__ == "MPolynomialRing_" else (str(N.variable_name()),)
    if type(N).__name__ in ("_TowerRing", "_SeriesPolynomialRing") and (C := _built(N.base_ring())) is not None and C[0] in ("numbers", "poly", "series"):
        return "tower" if C[0] == "series" else "fractions" if N is not R else "poly", C[1], (str(N.variable_name()), *C[2])
    sort = "classes" if t in _QUOTIENTS else "fractions" if N is not R else "series" if t == "SeriesRing_" else "poly"
    return (sort, N.base_ring(), names) if _number_sort(N.base_ring()) is not None else None


_POWERS = frozenset(("PolynomialRing_", "PolynomialRing_nf_", "PolynomialRing_ff_", "PolynomialRingInexact", "PolynomialRing_padic_", "MPolynomialRing_", "SeriesRing_", "_TowerRing", "_SeriesPolynomialRing"))


def _numbers_meet(A, B):
    """Whether a ring takes the numbers of A and of B: True, False, or None where that isn't known here."""
    ff, a, b = _sm._ffmat(), _number_sort(A), _number_sort(B)
    if A is B or A == B or "ZZ" in (a, b):
        return True
    if "padic" in (a, b):
        # (no canonical map between p-adic and real, algebraic or symbolic numbers, nor into Z/n)
        return A._p == B._p if a == b else "QQ" in (a, b)
    if "mod" in (a, b):
        return a == b and ff._vector_pushout(A, B) is not None
    if "rel" in (a, b):
        # (a tower K(b) over K, which has no embedding here)
        T, K = (A, B) if a == "rel" else (B, A)
        return b == a and None or "QQ" in (a, b) or (None if _number_sort(K) == "nf" or ff._embedded(T.base_field()) else False)
    if "interval" in (a, b):
        # (a rounded number is no interval, _goes)
        K = B if a == "interval" else A
        return False if "num" in (a, b) else True if _number_sort(K) != "nf" or ff._embedded(K) else None
    if {a, b} == {"nf", "num"}:
        return ff._embedded(A if a == "nf" else B)
    try:
        return ff._vector_pushout(A, B) is not None
    except NotImplementedError:
        return None


def _numbers_below(R):
    """The numbers from which R is made: the ring of its coefficients' coefficients, and so on."""
    while _number_sort(R) is None:
        N = R.cover_ring() if type(R).__name__ in _QUOTIENTS else _sm._ffmat()._numerators(R)
        N = N.base_ring() if N is R else N
        if N is R:
            return _sm._sa().ZZ
        R = N
    return R


def _rings_meet(R, S, kind):
    """Whether matrices, or vectors (kind), over R and S have a common ring: True, False, or None."""
    X, Y = _built(R), _built(S)
    if X is None or Y is None:
        return None if _numbers_meet(_numbers_below(R), _numbers_below(S)) is not False else False
    if X[0] == "numbers":
        R, S, X, Y = S, R, Y, X
    (s, A, names), (t, B, others), sa = X, Y, _sm._sa()
    if s == "numbers":
        return _numbers_meet(A, B)
    m = _numbers_meet(A, B)
    if m is False:
        return False
    if t != "numbers" and not set(names) & set(others) and sa.SR not in (A, B):
        return False  # (polynomials in x and in y)
    if _sm._is_sr(B) and s in ("classes", "series") and not _sm._is_sr(A) and t != "series" or _sm._is_sr(A) and t in ("classes", "series") and not _sm._is_sr(B) and s != "series":
        return False  # (a class or a series has no symbolic value)
    if "tower" in (s, t):
        return m if t == "numbers" else None
    if kind == "vector" and sa.AA in (A, B):
        return False  # (Sage has no vectors over a ring made from AA, but matrices)
    if "classes" in (s, t):
        return m and _classes_meet(R, S, X, Y, kind) if s == "classes" else m and _classes_meet(S, R, Y, X, kind)
    if t == "numbers":
        # (K without an embedding: Sage has a ring for its matrices beside intervals, none for those of K['x'])
        return False if m is None and _number_sort(B) == "interval" else m
    if names != others or "fractions" in (s, t) and not {_number_sort(A), _number_sort(B)} <= {"ZZ", "QQ", "padic"}:
        return None
    return m


def _classes_meet(R, S, X, Y, kind):
    """_rings_meet for a quotient ring R, whose numbers meet those of S."""
    (_, A, names), (t, B, others) = X, Y
    b = {_number_sort(A), _number_sort(B)}
    if t == "fractions":
        return False  # (1/f, for the modulus f)
    if hasattr(R, "defining_ideal"):
        # (in several variables Sage has such classes only over numbers of fields that aren't towers, and no vectors)
        if b & {"rel", "AA", "QQbar", "num", "padic", "interval"} or t == "series" or t == "classes" and A is not B and not hasattr(S, "defining_ideal"):
            return False
        if kind == "vector" and B is not _sm._sa().ZZ:
            return None
        if t == "classes":
            ff = _sm._ffmat()
            if hasattr(S, "defining_ideal"):
                return _goes(S, R, ff) or _goes(R, S, ff)
            # (where the modulus is in the ideal, Sage's answers follow no rule that we know)
            return None if set(others) <= set(names) and bool(R(R.cover_ring()(S.modulus())) == 0) else False
        return True if set(others) <= set(names) else None
    if hasattr(S, "defining_ideal"):
        return _classes_meet(S, R, Y, X, kind)
    if t == "series":
        return False
    if "interval" in b:
        return False  # (intervals, whose sums and products don't distribute, have no classes)
    if "padic" in b and not _squarefree(R):
        return False  # (a double root isn't told by the digits)
    if any((_sm._ffmat()._num_kind(Q) or (True,))[:2] == (False, False) for Q in (A, B)):
        return None  # (RR, where Sage has no ring though it has one over RDF and CC)
    if t != "classes":
        return True if t == "numbers" or set(names) <= set(others) else None
    g = _common_modulus(R, S, A, B)
    return None if g is None else g != 1


def _squarefree(R):
    """Whether the modulus of R, over ZZ or QQ, has no double root; False over other numbers."""
    f = R.modulus()
    if _number_sort(R.cover_ring().base_ring()) not in ("ZZ", "QQ"):
        return False
    f = _sm._sa().QQ["x"](f.list())
    return f.gcd(f.derivative()).degree() == 0


def _common_modulus(R, S, A, B):
    """The greatest common divisor of the moduli of two quotient rings of polynomials in one variable, over the field
    that has both rings' numbers: their classes meet in the classes by it (1 where they don't meet). None where that
    field is another than QQ and GF(p), and for coprime moduli over ZZ and QQ that have a common root modulo a prime."""
    QQ, a, b = _sm._sa().QQ, _number_sort(A), _number_sort(B)
    F = QQ if {a, b} <= {"ZZ", "QQ"} else A if a == "mod" and b in ("ZZ", "mod") else B if b == "mod" and a == "ZZ" else None
    if F is None or F is not QQ and not F.is_field():
        return None
    P = F["x"]
    f, g = (P([F(c) for c in X.modulus().list()]) for X in (R, S))
    d = f.gcd(g)
    if F is QQ and a != b and not d.degree() and all(QQ(c).denominator() == 1 for h in (f, g) for c in h.list()) and abs(f.resultant(g)) != 1:
        return None
    return d if d.degree() else 1


def _terms(x):
    """(coefficients by monomial, precision, denominator's coefficients) of an element, a monomial being the exponents
    of its variables; the precision and the denominator are None where x is exact and whole."""
    t = type(x).__name__
    if t in ("QuotientElement", "QuotientRingElement"):
        return _terms(x.lift())
    if t in ("FractionFieldElement", "MFraction"):
        (n, _, _), (d, _, _) = _terms(x._num), _terms(x._den)
        if set(d) <= {()}:
            c = d[()]
            return {m: _sm._sa().QQ(v) / c if isinstance(v, (int, _sm._F)) else v / c for m, v in n.items()}, None, None
        return n, None, d
    if t == "Series":
        P, v, p = x.parent(), x.valuation(), x.prec()
        v = int(v) if isinstance(v, int) else 0  # (or +Infinity, of 0)
        name = str(P.variable_name())
        return {_power(name, i): c for i, c in enumerate(x.list(), v if P._laurent else 0)}, int(p) if isinstance(p, int) else None, None
    if t == "MPolynomial":
        names = [str(g) for g in x.parent().gens()]
        return {tuple(sorted((n, int(e)) for n, e in zip(names, es) if e)): c for es, c in x.dict().items()}, None, None
    if t in _sm._POLYNOMIALS or t == "Polynomial_padic":
        name = str(x.parent().variable_name())
        out = {}
        for i, c in x.dict().items() if hasattr(x, "dict") else enumerate(x.list()):
            inner, p, _ = _terms(c) if type(c).__name__ in _sm._POLYNOMIALS or type(c).__name__ == "Series" else ({(): c}, None, None)
            if p is not None:
                raise ArithmeticError("the terms aren't all known")
            for m, d in inner.items():
                out[tuple(sorted((*_power(name, int(i)), *m)))] = d
        return out, None, None
    return {(): x}, None, None


def _power(name, i):
    return ((name, i),) if i else ()


def _same_number(c, d, A, B):
    """Whether c of A and d of B, rings of numbers that meet, are equal where they meet; None if that isn't known."""
    rational = lambda x: isinstance(x, (int, _sm._F)) or type(x).__name__ in ("Integer", "Rational")
    a, b, sa = _number_sort(A), _number_sort(B), _sm._sa()
    if rational(d) and not rational(c):
        c, d, A, B, a, b = d, c, B, A, b, a
    try:
        if rational(d):
            P = A if a == "mod" else B if b == "mod" else sa.QQ
            return bool(P(c) == P(d))
        if rational(c):
            return bool((B.fraction_field() if b == "padic" and not B._field else B)(c) == d) if type(d).__name__ != "Expression" else bool(sa.SR(c) == d)
        if a == b and a in ("padic", "interval"):
            return bool(c == d)
        if "interval" in (a, b):
            # (an interval equals a number only as a point, which no irrational number has; of a symbolic one we can't tell)
            if a == "interval":
                c, a, d = d, b, c
            if a == "SR" and _rational(c) is None and not c.variables():
                return bool(c == sa.QQ(d.lower())) if d.lower() == d.upper() else None
            q = _rational(c)
            return q is not None and bool(d.parent()(q) == d)
        return bool(sa.vector(A, [c]) == sa.vector(B, [d]))
    except _FAILS:
        return None


def _rational(x):
    try:
        return _sm._sa().QQ(x)
    except _FAILS:
        return None


def _same_entry(u, v, A, B, f):
    """Whether the entries u and v, over the numbers A and B, are equal where they meet, f the modulus there of
    classes in one variable (its coefficients and the variable) or None. None if that isn't known."""
    try:
        (U, p, x), (V, q, y) = _terms(u), _terms(v)
    except _FAILS:
        return None
    if x or y:
        if x and y or x and set(V) <= {()} and q is None or y and set(U) <= {()} and p is None:
            return None if x and y else False
        if not {_number_sort(A), _number_sort(B)} <= {"ZZ", "QQ"}:
            return None
        if y:
            U, V, p, q, x = V, U, q, p, y
        (name,) = {n for m in (*x, *V) for n, _ in m}
        low = min((e for m in V for _, e in m), default=0) if q is None else 0
        if low < 0 or any(e < 0 for m in V for _, e in m):
            return None
        W = {}
        for m, c in V.items():
            for n, d in x.items():
                k = _power(name, sum(e for _, e in (*m, *n)))
                W[k] = W.get(k, 0) + c * d
        V = W
    if f is not None:
        U, V = _reduced(U, *f), _reduced(V, *f)
        if U is None or V is None:
            return None
    n, known = min((k for k in (p, q) if k is not None), default=None), True
    for m in {**U, **V}:
        if n is None or sum(e for _, e in m) < n:
            e = _same_number(U.get(m, 0), V.get(m, 0), A, B)
            if e is False:
                return False
            known = known and e
    return True if known else None


def _reduced(U, f, name):
    """The coefficients U of a polynomial modulo f, a list of rational or modular numbers, in the variable name."""
    n, U = len(f) - 1, dict(U)
    if max((e for m in U for v, e in m if v == name), default=0) > 4096:
        return None
    try:
        while True:
            m = max(U, key=lambda m: dict(m).get(name, 0), default=())
            k = dict(m).get(name, 0)
            if k < n:
                return U
            c = U.pop(m)
            for j in range(n):
                w = tuple(sorted((*(p for p in m if p[0] != name), *_power(name, k - n + j))))
                U[w] = U.get(w, 0) - c * f[j]
    except _FAILS:
        return None


def _same_class(u, v, R, S, I):
    """Whether u of R and v of S are equal as classes by an ideal of polynomials, which R (0 in I) or S (1 in I) has."""
    k = 0 if len(I) == 1 and I[0] == 0 or len(I) == 2 and _goes(S, R, _sm._ffmat()) else 1
    T, w, z = (R, v, u) if k == 0 else (S, u, v)
    try:
        w = T(T.cover_ring()(w.lift() if hasattr(w, "lift") and type(w).__name__.startswith("Quotient") else w))
        return bool(T(z) == w)
    except _FAILS:
        return None


def _class_and_series(R, A, B, kind, rows, others):
    """Whether matrices or vectors (kind) over R, classes of polynomials in x, and over a ring of power series in x are
    equal, or None; A and B are their rings of numbers. The series over a field that has both, by the modulus f of R, are
    0 unless f(0) = 0; there Sage takes a class for its representative, so that only 0 is 0. Where f(0) = 0 it says
    False of all but zero matrices, as we always did; that isn't explained by the mathematics."""
    sorts, unit = {_number_sort(A), _number_sort(B)}, R.modulus()[0] != 0
    zero = lambda M: all(x == 0 for r in M for x in list.__iter__(r))
    if unit and sorts <= {"ZZ", "QQ", "nf", "mod", "padic", "AA"}:
        return zero(rows)
    if unit and ("num" in sorts or kind == "vector"):
        return None
    if kind == "vector" and sorts & {"num", "interval"}:
        # (with rounded numbers some are equal: none that differ at x = 0)
        try:
            same = all(x.lift()[0] - y[0] == 0 for r, s in zip(rows, others) for x, y in zip(list.__iter__(r), list.__iter__(s)))
        except _FAILS:
            same = True
        return None if same else False
    return False if not (zero(rows) and zero(others)) else kind == "matrix" or None


def equal_apart(x, y, missing):
    """x == y for matrices or vectors, or a matrix and a number, over rings whose common ring has no matrices here:
    by the coefficients of the entries. Where it isn't known whether there is such a ring, unequal entries tell that
    x and y are unequal, with one or without; else the error missing.

    EXAMPLES::

        sage: Z.<z> = ZZ['z'].quotient(polygen(ZZ, 'z')^2 - 2); W.<w> = QQ['w'].quotient(polygen(QQ, 'w')^2 + 1); I2 = identity_matrix(QQ, 2)
        sage: M = matrix([[z, 1], [0, 1]]); O = z^0*matrix(Z, I2); M == 1/2, M == I2, O == I2, O == matrix(W, I2), M in [I2.change_ring(RR), M]
        (False, False, True, False, True)
        sage: O == I2.change_ring(GF(7)), O == I2.change_ring(QuadraticField(3)), M == I2.change_ring(SR)
        (True, True, False)
        sage: x = polygen(QQ, 'x'); K = Qp(5); matrix([[x, 1], [0, 1]]) == I2.change_ring(K), matrix(QQ['x'], I2) == I2.change_ring(K)
        (False, True)
        sage: t = QQ[['t']].gen(); matrix([[t, 1], [0, 1]]) == 0.5
        False
        sage: C = GF(5)['x'].quotient(polygen(GF(5))^2 + 3); vector(C, [1, 0]) == vector(GF(5)[['x']], [1, 0]), vector(C, [0, 0]) == vector(GF(5)[['x']], [1, 0])
        (False, True)
    """
    ff = _sm._ffmat()
    shape = lambda v: ("matrix", v.base_ring(), v._rows, v.ncols()) if type(v).__name__ == "PadicMatrix" else ff._shape(v)
    a, b = shape(x), shape(y)
    if a is None or b is None or a[0] == "scalar":
        raise missing
    kind, R, rows, ncols = a
    S, others = b[1], b[2]
    if b[0] != "scalar" and (kind, len(rows), ncols) != (b[0], len(others), b[3]) or b[0] == "scalar" and (kind == "vector" or len(rows) != ncols):
        raise missing
    X, Y = _built(R), _built(S)
    if (X is None or Y is None) and _rings_meet(R, S, kind) is False:
        return False
    if X is None or Y is None or X[0] == Y[0] == "numbers" and not {_number_sort(R), _number_sort(S)} & {"interval", "padic"}:
        raise missing
    known = _rings_meet(R, S, kind)
    A, B, f = X[1], Y[1], None
    Q = [T for T, (s, *_) in ((R, X), (S, Y)) if s == "classes" and not hasattr(T, "defining_ideal")]
    if Q and "series" in (X[0], Y[0]) and X[2] == Y[2]:
        # (Sage has a ring for the two, 0 mostly, where the classes' numbers are a field and the series have no 1/x)
        m, AA, SR = _numbers_meet(A, B), _sm._sa().AA, _sm._sa().SR
        if m is False or any(getattr(T, "_laurent", False) for T in (R, S)):
            return False
        if b[0] == "scalar":
            if A is B:
                return False
            raise missing
        if not Q[0].cover_ring().base_ring().is_field() or A is not B and AA in (A, B) or kind == "matrix" and SR in (A, B):
            return False
        same = _class_and_series(Q[0], A, B, kind, *((rows, others) if X[0] == "classes" else (others, rows)))
        if same is None or same and m is None:
            raise missing
        return same
    if Q and set(X[2]) & set(Y[2]):
        f = _common_modulus(*Q, A, B) if len(Q) == 2 else Q[0].modulus()
        if f is None or f == 1 and b[0] == "scalar" and S.cover_ring().base_ring() is _sm._sa().ZZ:
            raise missing  # (nor is it known beside a number that is a class by a coprime modulus)
    if known is False:
        return False
    if f is not None:
        f = f.list()
        if f[-1] != 1:
            f = [(_sm._sa().QQ(c) if isinstance(c, (int, _sm._F)) else c) / f[-1] for c in f]
        f = f, str(Q[0].cover_ring().variable_name())
    I = [k for k, T in enumerate((R, S)) if hasattr(T, "defining_ideal")]
    for i, r in enumerate(rows):
        s = others[i] if b[0] != "scalar" else [y if i == j else 0 for j in range(ncols)]
        for u, v in zip(list.__iter__(r), list.__iter__(s)):
            e = _same_class(u, v, R, S, I) if I and X[2] and Y[2] else None
            if e is None and (not I or len(I) == 1 and set(_terms((v, u)[I[0]])[0]) <= {()}):
                e = _same_entry(u, v, A, B, f)
            if e is False:
                return False
            known = known and e
    if known:
        return True
    raise missing
