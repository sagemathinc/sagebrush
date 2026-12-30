"""Matrix work loaded on first use rather than at Sage's start: the
refusals of the generalized eigenproblem A v = lambda B v, exact LLL, the
solves over another ring or over ZZ itself, and Smith reduction."""
import math
from fractions import Fraction
from operator import mul as _mul


def refuse_generalized(m):
    raise NotImplementedError("generalized eigenvector decomposition is implemented for RDF and CDF, but not for %s" % (m.base_ring(),))


def refuse_generalized_numeric():
    raise NotImplementedError("a generalized eigenproblem needs a verified matrix pencil solver")


# ---- exact LLL: the parameters of A.LLL() beyond the engine's (delta, eta) =
# (99/100, 51/100), the unimodular transformation, LLL_gram and is_LLL_reduced.
# Integer arithmetic throughout (A. K. Lenstra, H. W. Lenstra and L. Lovasz,
# Math. Ann. 261 (1982), in the integral form of B. M. M. de Weger, J. Number
# Theory 26 (1987)): d[i] is the determinant of the first i vectors' Gram
# matrix, and mu(k, j) = lam[k][j]/d[j + 1].

_ALGORITHMS = ("fpLLL:wrapper", "fpLLL:heuristic", "fpLLL:fast", "fpLLL:proved", "NTL:LLL", "pari")
_OPTIONS = ("fp", "prec", "early_red", "use_givens", "use_siegel")


def _round_div(a, b):
    """The integer nearest a/b, b > 0."""
    return (2 * a + b) // (2 * b)


def _gram(rows):
    n = len(rows)
    G = [[0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i + 1):
            G[i][j] = G[j][i] = sum(x * y for x, y in zip(rows[i], rows[j]))
    return G


def _gso(G):
    """(d, lam) of the symmetric integer matrix G, or None when a leading
    minor is not positive."""
    n = len(G)
    d, lam = [1], [[0] * n for _ in range(n)]
    for k in range(n):
        lk = lam[k]
        for j in range(k + 1):
            u, lj = G[k][j], lam[j]
            for i in range(j):
                u = (d[i + 1] * u - lk[i] * lj[i]) // d[i]
            if j < k:
                lk[j] = u
            elif u <= 0:
                return None
            else:
                d.append(u)
    return d, lam


def _reduced(d, lam, delta, eta):
    """Whether |mu(k, j)| <= eta and Lovasz's condition for delta hold, exactly."""
    en, ed = eta.numerator, eta.denominator
    dn, dd = delta.numerator, delta.denominator
    for k in range(1, len(lam)):
        if any(ed * abs(lam[k][j]) > en * d[j + 1] for j in range(k)):
            return False
        if dd * (d[k + 1] * d[k - 1] + lam[k][k - 1] ** 2) < dn * d[k] ** 2:
            return False
    return True


def _size_reduced(rows, delta, eta):
    """The independent rows, (delta, eta')-LLL-reduced for some eta' <= 1,
    size-reduced further where a |mu(k, j)| > eta, 1/2 < eta <= 1: a basis
    proved (delta, eta)-reduced, or None when that isn't proved (_reduce then).

    By the Cholesky recurrence r(k, j) = G(k, j) - sum_{i<j} mu(j, i) r(k, i),
    mu(k, j) = r(k, j)/r(j, j), in fixed point with proved error bounds: much
    cheaper than the exact determinants of _gso.  r and mu are integers in
    units of 2^-p.  er[i] and em[i] bound the errors of every r(k, i) and
    mu(k, i).  With |mu| <= eta, proved for each mu before it is used,
    |mu r - mu~ r~| <= eta er[i] + em[i] (eta r(i, i) + er[i]), the same bound
    for every k."""
    n, en, ed = len(rows), eta.numerator, eta.denominator
    p = 3 * n + 64
    rows = [list(r) for r in rows]
    mu, rr, er, em = [], [], [], []
    for k in range(n):
        changed = False
        for attempt in range(4):
            b = rows[k]
            m, r, small = [], [], True
            for j in range(k):
                t = (sum(map(_mul, b, rows[j])) << p) - (sum(map(_mul, mu[j], r)) >> p)
                q = (t << p) // rr[j]
                small = small and ed * (abs(q) + em[j]) <= en << p
                m.append(q)
                r.append(t)
            if small:
                break
            # (subtract the nearest multiples of the earlier rows, and look again)
            changed = True
            for j in range(k - 1, -1, -1):
                q = _round_div(m[j], 1 << p)
                if q:
                    b = [x - q * y for x, y in zip(b, rows[j])]
                    for i, x in enumerate(mu[j]):
                        m[i] -= q * x
            rows[k] = b
        else:
            return None
        t = (sum(map(_mul, b, b)) << p) - (sum(map(_mul, m, r)) >> p)
        e = 2 + sum(-(-(en * er[i] + ((em[i] * (en * (rr[i] + er[i]) + ed * er[i])) >> p) + 1) // ed) + 1 for i in range(k))
        if t <= e:
            return None
        if changed:
            # (mu(k, k - 1) is smaller now: Lovasz's condition again)
            low = Fraction(max(abs(m[-1]) - em[-1], 0), 1 << p)
            if t - e < (delta - low * low) * (rr[-1] + er[-1]):
                return None
        rr.append(t)
        er.append(e)
        em.append(2 * (e << p) // (t - e) + 2)
        mu.append(m)
    return rows


def _reduce(d, lam, vecs, delta, eta):
    """Reduce the vectors vecs, in place, whose integral Gram-Schmidt data are
    d and lam, until _reduced(d, lam, delta, eta)."""
    n = len(vecs)
    en, ed = eta.numerator, eta.denominator
    dn, dd = delta.numerator, delta.denominator

    def size(k, j):
        if ed * abs(lam[k][j]) > en * d[j + 1]:
            q = _round_div(lam[k][j], d[j + 1])
            vecs[k] = [x - q * y for x, y in zip(vecs[k], vecs[j])]
            lam[k][j] -= q * d[j + 1]
            for i in range(j):
                lam[k][i] -= q * lam[j][i]

    k = 1
    while k < n:
        size(k, k - 1)
        l = lam[k][k - 1]
        if dd * (d[k + 1] * d[k - 1] + l * l) < dn * d[k] ** 2:
            vecs[k - 1], vecs[k] = vecs[k], vecs[k - 1]
            for j in range(k - 1):
                lam[k - 1][j], lam[k][j] = lam[k][j], lam[k - 1][j]
            old, new = d[k], (d[k - 1] * d[k + 1] + l * l) // d[k]
            for i in range(k + 1, n):
                a, b = lam[i][k - 1], lam[i][k]
                # (the two coefficients of the later vector against the
                # exchanged pair: Cohen, Algorithm 2.6.7's SWAPI)
                lam[i][k] = (d[k + 1] * a - l * b) // old
                lam[i][k - 1] = (b * new + l * lam[i][k]) // d[k + 1]
            d[k] = new
            k = max(k - 1, 1)
        else:
            for j in range(k - 2, -1, -1):
                size(k, j)
            k += 1


def _parameter(x):
    """Keep a real parameter exact until the reduction bounds are tested."""
    if hasattr(x, "pyobject"):
        try:
            x = x.pyobject()   # (the number a symbolic constant holds)
        except TypeError:
            pass
    if not hasattr(x, "pyobject") and callable(getattr(x, "imag", None)) and x.imag() == 0:
        x = x.real()
    if hasattr(x, "exact_rational"):
        x = x.exact_rational()   # (RealField(p)'s; a ValueError for NaN)
    try:
        return Fraction(x)
    except TypeError:
        pass
    from _sage_matrix import _sa
    try:
        y = _sa().AA(x)
    except (TypeError, ValueError, NotImplementedError):
        if type(x).__name__ == "Expression" and not x.variables():
            return x
        float(x)   # (its own error for what isn't a real number)
        raise NotImplementedError("LLL's parameter %s is not a rational or algebraic number, so it can't be "
                                  "compared exactly: give a rational number near it" % (x,)) from None
    return Fraction(y._rational_()) if y._is_rational() else y


def _bracket(x, k):
    """Rational numbers a <= x <= b: x itself, or 2^-k apart around an
    irrational x."""
    if isinstance(x, Fraction):
        return x, x
    if type(x).__name__ == "Expression":
        from _sage_real import _certified_n
        y = _certified_n(x, k)
        if y is None or not hasattr(y, "exact_rational"):
            raise NotImplementedError("Cannot bound this LLL parameter exactly. Use a real algebraic value.")
        # The parameter is between 1/4 and 1. Widen a correctly rounded
        # result by one unit at 1 and retain the proved parameter bounds.
        q, step = Fraction(y.exact_rational()), Fraction(1, 2 ** k)
        return max(Fraction(1, 4), q - step), min(1, q + step)
    n = int((x * 2 ** k).floor())
    return Fraction(n, 2 ** k), Fraction(n + 1, 2 ** k)


def _parameters(delta, eta):
    """(delta, eta) exactly (see _parameter), checked; the defaults 0.99 and
    0.501."""
    d = Fraction(99, 100) if delta is None else _parameter(delta)
    e = Fraction(501, 1000) if eta is None else _parameter(eta)
    from _sage_matrix import _sa
    QQ = _sa().QQ

    def sign(x):
        if type(x).__name__ == "Expression":
            from _sage_expr import _const_sign
            result = _const_sign(x)
            if result is None:
                raise NotImplementedError("Cannot certify this LLL bound. Use real algebraic parameters.")
            return result
        return (x > 0) - (x < 0)

    a = QQ(d) if isinstance(d, Fraction) else d
    b = QQ(e) if isinstance(e, Fraction) else e
    if sign(a - QQ(1)/4) <= 0:
        raise TypeError("delta must be > 0.25")
    if sign(a - 1) > 0:
        raise TypeError("delta must be <= 1")
    if sign(b - QQ(1)/2) < 0:
        raise TypeError("eta must be >= 0.5")
    if sign(b * b - a) >= 0:
        raise TypeError("eta must be < sqrt(delta)")
    return d, e


def _transformation(rows, L):
    """U, unimodular, with U rows = L, for L a basis of the row lattice of
    rows, zero rows first.  With T rows = H the Hermite form (zero rows last),
    T's last rows are a basis of the relations among the rows, and L's nonzero
    rows are integral combinations of H's: the relations then those
    combinations are a basis of Z^m, as T is."""
    from _sagebrush_lib import nf
    m, n = len(rows), len(rows[0]) if rows else 0
    h = nf.hermite_form([list(r) + [int(i == j) for j in range(m)] for i, r in enumerate(rows)])
    H, T = [r[:n] for r in h], [r[n:] for r in h]
    k = sum(1 for r in H if any(r))
    piv = [next(j for j in range(n) if r[j]) for r in H[:k]]
    U = T[k:]
    if len(U) > 1:
        U = nf.lll(U)   # (short relations; independent, so no zero row)
    for r in L[m - k:]:
        r, c = list(r), [0] * m
        for i, p in enumerate(piv):
            q = r[p] // H[i][p]
            if q:
                r = [x - q * y for x, y in zip(r, H[i])]
                c = [x + q * y for x, y in zip(c, T[i])]
        if any(r):
            raise ArithmeticError("the reduced basis is not in the lattice")
        U.append(c)
    return U


def lll(M, delta=None, eta=None, algorithm=None, transformation=False, options=()):
    """M.LLL(...): see Matrix.LLL."""
    from _sage_matrix import Matrix, _sa, _shape
    from _sagebrush_lib import nf
    ZZ, QQ = _sa().ZZ, _sa().QQ
    base = M._base
    if base is not ZZ and base is not QQ:
        raise AttributeError("a matrix over %s has no attribute 'LLL'" % (base,))
    for k in options:
        if k not in _OPTIONS:
            raise TypeError("LLL() got an unexpected keyword argument '%s'" % k)
    if algorithm is not None and algorithm not in _ALGORITHMS:
        raise TypeError("algorithm %s not supported" % (algorithm,))
    d, e = _parameters(delta, eta)
    # (rational ones at least as strict as irrational ones: still <= 1, >= 1/2)
    d, e = _bracket(d, 64)[1], max(Fraction(1, 2), _bracket(e, 64)[0])
    # (the lattice of den times the rows, divided again: scaling keeps both of
    # LLL's conditions)
    rows, den = _scaled_rows(M)
    n = M.ncols()
    L = nf.lll(rows) if rows and n else [list(r) for r in rows]
    # (the engine's basis is proved (99/100, 51/100)-reduced: anything sharper,
    # the default eta = 501/1000 too, is proved here, or reduced further)
    if d > Fraction(99, 100) or e < Fraction(51, 100):
        z = next((i for i, r in enumerate(L) if any(r)), len(L))
        B = L[z:]
        C = _size_reduced(B, Fraction(99, 100), e) if d <= Fraction(99, 100) and e > Fraction(1, 2) else None
        if C is None:
            g = _gso(_gram(B))
            if not _reduced(g[0], g[1], d, e):
                _reduce(g[0], g[1], B, d, e)
            C = B
        L = L[:z] + C
    out = Matrix(base, L if den == 1 else [[QQ(x) / den for x in r] for r in L], n)
    if not transformation:
        return out
    m = len(rows)
    if not n:
        return out, Matrix(ZZ, [], 0)   # (Sage's, whatever the number of rows)
    _shape(m, n + m)   # (the rows beside an identity, before it is built)
    return out, Matrix(ZZ, _transformation(rows, L), m)


def _scaled_rows(M):
    """The rows of M (over ZZ or QQ) times their common denominator, a
    positive integer: the rows' Gram-Schmidt coefficients are unchanged."""
    from _sage_matrix import _sa
    if M._base is not _sa().ZZ and M._base is not _sa().QQ:
        raise AttributeError("not available for a matrix over %s" % (M._base,))
    from math import lcm
    den = 1
    for r in M._rows:
        for x in r:
            den = lcm(den, int(Fraction(x).denominator))
    return [[int(Fraction(x) * den) for x in r] for r in M._rows], den


def is_reduced(M, delta=None, eta=None):
    """M.is_LLL_reduced(...): see Matrix.is_LLL_reduced."""
    d, e = _parameters(delta, eta)
    rows, _ = _scaled_rows(M)
    # (the zero rows LLL puts first for dependent rows)
    B = rows[next((i for i, r in enumerate(rows) if any(r)), len(rows)):]
    g = _gso(_gram(B))
    if g is None:
        return False
    k = 64
    while True:
        # (irrational bounds: between the two brackets until both agree, which
        # they do, since a rational number is never equal to such a bound)
        (d0, d1), (e0, e1) = _bracket(d, k), _bracket(e, k)
        if _reduced(g[0], g[1], d1, e0):
            return True
        if (d0, e1) == (d1, e0) or not _reduced(g[0], g[1], d0, e1):
            return False
        k *= 2


def lll_gram(M):
    """M.LLL_gram(): see Matrix.LLL_gram."""
    from _sage_matrix import Matrix, _sa
    if not M.is_square():
        raise ArithmeticError("self must be a square matrix")
    G, _ = _scaled_rows(M)
    n = len(G)
    if any(G[i][j] != G[j][i] for i in range(n) for j in range(i)):
        raise ValueError("matrix is not symmetric")
    g = _gso(G)
    if g is None:
        raise ValueError("the matrix is not positive definite")
    U = [[int(i == j) for j in range(n)] for i in range(n)]
    d, e = Fraction(99, 100), Fraction(1, 2)
    if not _reduced(g[0], g[1], d, e):
        _reduce(g[0], g[1], U, d, e)
    return Matrix(_sa().ZZ, [list(c) for c in zip(*U)], n)


# ---- solving

def solve_over(M, B, check=True):
    """M.solve_right(B) for M over ZZ, QQ or SR and B over a ring with
    elements of its own (GF(q), Z/n, RDF, ...): over the ring where they meet."""
    import _sage_ffmat_more as more
    if hasattr(B, "nrows"):
        if B.nrows() != M.nrows():
            raise ValueError("number of rows of self must equal number of rows of right-hand side")
    elif len(B) != M.nrows():
        raise ValueError("number of rows of self must equal degree of right-hand side")
    return more._solve_over(M, B, more._solve_ring(M._base, B.base_ring()), check)


def solve_integral(M, columns):
    """For each column b, an x over ZZ with M x = b (M over ZZ); ValueError
    when there is none.  With T M^t = H the Hermite form of the transpose,
    M T^t = H^t: x = T^t y for a y with H^t y = b, which the pivots of H give
    one entry at a time."""
    from _sagebrush_lib import nf
    from _sage_matrix import _shape
    a, m, n = M._integer_rows(), M.nrows(), M.ncols()
    if not columns:
        return []
    _shape(n, m + n)   # (the transpose beside an identity, before it is built)
    h = nf.hermite_form([[a[i][j] for i in range(m)] + [int(j == t) for t in range(n)] for j in range(n)]) if n else []
    out = []
    for b in columns:
        b, x = [int(v) for v in b], [0] * n
        for r in h:
            p = next((j for j in range(m) if r[j]), None)
            if p is None:
                break
            q, left = divmod(b[p], r[p])
            if left:
                break
            if q:
                b = [u - q * v for u, v in zip(b, r)]
                x = [u + q * v for u, v in zip(x, r[m:])]
        if any(b):
            raise ValueError("matrix equation has no solutions")
        out.append(x)
    return out


def solve_in_polynomials(M, B, R):
    """X over the ring R of polynomials with M X = B, all three over R;
    ValueError when there is none.

    The solution over the fractions is taken if it lies in R, and is the only
    one when M has full column rank.  Otherwise, for one variable over a
    field, the echelon form of the transpose by division with remainder
    gives a solution or shows that there is none.

    EXAMPLES::

        sage: t = polygen(QQ, 't'); x = matrix([[t, t^2 + 1]]).solve_right(vector([1]), extend=False)
        sage: t*x[0] + (t^2 + 1)*x[1], x.base_ring()
        (1, Univariate Polynomial Ring in t over Rational Field)
        sage: matrix([[t]]).solve_right(vector([1]), extend=False)
        Traceback (most recent call last):
        ...
        ValueError: matrix equation has no solutions
    """
    from _sage_matrix import Matrix, Vector, _in_ring, _loose_matrix, _shape
    refused = ValueError("matrix equation has no solutions")
    vec = not isinstance(B, Matrix)

    def inside(x):
        d = x.denominator() if hasattr(x, "_den") else 1
        if d == 1:
            return R(x._num if hasattr(x, "_den") else x)
        q, r = x._num.quo_rem(x._den)
        return None if r else R(q)

    def answer(rows, k):
        if vec:
            return _in_ring(R, Vector([r[0] for r in rows]))
        return _in_ring(R, _loose_matrix(rows, k))

    X = type(M).solve_right.__wrapped__(M, B, True)
    k = 1 if vec else B.ncols()
    try:
        rows = [[inside(x) for x in ([r] if vec else r)] for r in (list.__iter__(X) if vec else X._rows)]
    except (ArithmeticError, NotImplementedError, TypeError, ValueError):
        raise NotImplementedError("solve_right(extend=False) over %r is not available for this matrix in sagebrush yet" % (R,)) from None
    if not any(x is None for r in rows for x in r):
        return answer(rows, k)
    m, n = M.nrows(), M.ncols()
    if not R.base_ring().is_exact():
        raise NotImplementedError("solve_right(extend=False) over %r is not available for this matrix in sagebrush yet" % (R,))
    if int(M.rank()) == n:
        raise refused
    if type(R).__name__ == "MPolynomialRing_" or not (hasattr(R, "variable_name") and R.base_ring().is_field()):
        raise NotImplementedError("solve_right(extend=False) over %r with several solutions over the fractions is not available in sagebrush yet" % (R,))
    _shape(n, m + n)
    h = [[R(M._rows[i][j]) for i in range(m)] + [R(int(j == t)) for t in range(n)] for j in range(n)]
    r, piv = 0, []
    for i in range(m):
        while True:
            left = sorted((k for k in range(r, n) if h[k][i]), key=lambda k: h[k][i].degree())
            if not left:
                break
            h[r], h[left[0]] = h[left[0]], h[r]
            if len(left) == 1:
                piv.append(i)
                r += 1
                break
            for k in range(r + 1, n):
                if h[k][i]:
                    q = h[k][i].quo_rem(h[r][i])[0]
                    h[k] = [x - q * y for x, y in zip(h[k], h[r])]
    cols = []
    for j in range(1 if vec else B.ncols()):
        b = [R(x) for x in (list.__iter__(B) if vec else [s[j] for s in B._rows])]
        x = [R(0)] * n
        for p, row in zip(piv, h):
            q, left = b[p].quo_rem(row[p])
            if left:
                raise refused
            b = [u - q * v for u, v in zip(b, row)]
            x = [u + q * v for u, v in zip(x, row[m:])]
        if any(b):
            raise refused
        cols.append(x)
    return answer([[c[i] for c in cols] for i in range(n)], len(cols))


def _clearing(p, q):
    """((a, b), (c, d)) of determinant 1 with a p + b q = g and c p + d q = 0,
    g the greatest common divisor of the polynomials p and q != 0: p itself
    when it divides q, q for p = 0."""
    one, zero = p.parent()(1), p.parent()(0)
    if not p:
        return (zero, one), (-one, zero)
    z, rem = q.quo_rem(p)
    if not rem:
        return (one, zero), (-z, one)
    if not p.parent().base_ring().is_field():
        z, rem = p.quo_rem(q)
        if rem:
            raise NotImplementedError("no Smith form over %r is known here: neither %s nor %s divides the other" % (p.parent(), p, q))
        return (zero, one), (-one, z)
    g, s, t = p.xgcd(q)
    return (s, t), (-(q // g), p // g)


def polynomial_smith(M, R, n, transforms=False, budget=None):
    """(d, U, V) for the rows M of a matrix over a ring R of polynomials in one
    variable over a field: U M V is diagonal with the entries d, each dividing
    the next; U and V, lists of rows of determinant a unit, are None unless
    asked for.  Every nonzero divisor has the leading coefficient 1, over
    ZZ[t] a positive one.  Over ZZ[t], which has matrices without a Smith
    form, it takes only the steps where one entry divides another.

    Row and column operations of determinant 1 clear the row and the column of
    each diagonal entry; its degree falls whenever it changes, so that this
    ends.  Then diag(a, b) with g = x a + y b becomes diag(g, a b/g) by the rows
    (x, y), (-b/g, a/g) and the columns (1, 1), (-y b/g, x a/g), for the last
    diagonal entries first (Dummit and Foote, Abstract Algebra, 12.1)."""
    from _sage_matrix import _shape, _allocation_allowance, _check_allocation
    m = len(M)
    _shape(m, n)
    if type(R).__name__ not in ("PolynomialRing_", "PolynomialRing_ff_", "PolynomialRing_nf_") or not (
            R.base_ring().is_field() or R.base_ring() is _ZZ()):
        raise NotImplementedError("polynomial Smith reduction requires a univariate polynomial ring over a field")
    limit = _allocation_allowance() if budget is None else budget
    A = [[R(x) for x in row] for row in M]
    U = V = None
    if transforms:
        _shape(m, m)
        _shape(n, n)
        # (V by its columns)
        U, V = ([[R(int(i == j)) for j in range(k)] for i in range(k)] for k in (m, n))

    def admit():
        terms = sum(max(1, int(f.degree()) + 1) for X in (A, U or (), V or ()) for row in X for f in row)
        _check_allocation("Polynomial Smith reduction", 128 * terms, limit, "one matrix")

    def combine(X, i, j, T):
        (a, b), (c, d) = T
        X[i], X[j] = [a * x + b * y for x, y in zip(X[i], X[j])], [c * x + d * y for x, y in zip(X[i], X[j])]

    def rows(i, j, T):
        combine(A, i, j, T)
        if U:
            combine(U, i, j, T)

    def columns(i, j, T):
        (a, b), (c, d) = T
        for r in A:
            if r[i] or r[j]:
                r[i], r[j] = a * r[i] + b * r[j], c * r[i] + d * r[j]
        if V:
            combine(V, i, j, T)

    admit()
    size, one = min(m, n), R(1)
    for k in range(size):
        if not A[k][k] and not any(A[k][k:]) and not any(r[k] for r in A[k:]):
            # (the next entry that isn't 0 comes to the diagonal)
            i, j = next(((i, j) for i in range(k, m) for j in range(k, n) if A[i][j]), (k, k))
            if i == k:
                break
            rows(k, i, _clearing(A[k][k], one))
            columns(k, j, _clearing(A[k][k], one))
        while True:
            for i in range(k + 1, m):
                if A[i][k]:
                    rows(k, i, _clearing(A[k][k], A[i][k]))
            for j in range(k + 1, n):
                if A[k][j]:
                    columns(k, j, _clearing(A[k][k], A[k][j]))
            admit()
            # (a column operation may have put entries below the diagonal)
            if not any(A[i][k] for i in range(k + 1, m)):
                break

    for start in reversed(range(size)):
        for j in range(start + 1, size):
            k = j - 1
            a, b = A[k][k], A[j][j]
            if not b:
                break
            (x, y), (c, d) = T = _clearing(a, b)
            if not y:
                break
            # (c = -b/g, d = a/g)
            A[k][k], A[j][j] = x * a + y * b, d * b
            if U:
                combine(U, k, j, T)
                combine(V, k, j, ((one, one), (y * c, x * d)))
        admit()
    for k in range(size):
        # (the unit that makes the leading coefficient 1, over ZZ[t] positive)
        if A[k][k]:
            c = A[k][k].leading_coefficient()
            q = one.quo_rem(R(c))[0] if R.base_ring().is_field() else -one if c < 0 else one
            if q != one:
                A[k][k] = q * A[k][k]
                if U:
                    U[k] = [q * x for x in U[k]]
    return [A[i][i] for i in range(size)], U, [list(r) for r in zip(*V)] if V else V


def _ZZ():
    from _sage_matrix import _sa
    return _sa().ZZ


def polynomial_divisors(M, R, n, budget=None):
    """The elementary divisors of the rows M of a matrix over a ring R of
    polynomials in one variable over a field, each dividing the next: units
    are 1, the others have the leading coefficient 1 (over ZZ[t] a positive
    one)."""
    return polynomial_smith(M, R, n, budget=budget)[0]


def _wide_row_order(A):
    # For a wide matrix choose independent rows by fraction-free
    # elimination from the right, preferring small nonzero pivots.
    from math import gcd
    from _sage_matrix import _HnfPairsAdmit
    B = [r[:] for r in A]
    m, n = len(B), len(B[0]) if B else 0
    order = list(range(m))
    charge = _HnfPairsAdmit(B, (m, n))
    k = 0
    for j in reversed(range(n)):
        pivot = min((i for i in range(k, m) if B[i][j]), key=lambda i: abs(B[i][j]), default=None)
        if pivot is None:
            continue
        B[pivot], B[k] = B[k], B[pivot]
        order[pivot], order[k] = order[k], order[pivot]
        for i in range(k + 1, m):
            a, b = B[k][j], B[i][j]
            if b:
                d = gcd(a, b)
                old = B[i]
                u, v = a // d, b // d
                B[i] = [u*x - v*y for x, y in zip(old, B[k])]
                content = gcd(*B[i])
                if content > 1:
                    B[i] = [x // content for x in B[i]]
                charge.step((old,), (B[i],))
        k += 1
        if k == m:
            break
    return order


def smith_from_columns(A):
    # rewritten from public sources: Cohen, A Course in Computational Algebraic Number Theory §2.4
    from _sagebrush_lib import linalg
    m, n = len(A), len(A[0])
    if m >= n:
        return linalg._smith_form(A)[:3]
    order = _wide_row_order(A)
    D, U, V, _ = linalg._smith_form([A[i] for i in order])
    # The engine reduced P A. Undo the permutation on columns of U.
    inverse = [0] * m
    for i, j in enumerate(order):
        inverse[j] = i
    return D, [[row[i] for i in inverse] for row in U], V


def _kwd_dims(args, nr, nc):
    """matrix's arguments with nrows=nr and ncols=nc (either may be None)
    made positional, as Sage reads them: the data after the ring, if any,
    is the entries (a scalar, rows, or entries filled in by rows), and a
    dimension the entries do not fill is Sage's ValueError; the dimensions
    given both ways, Sage's TypeError."""
    from _sage_matrix import _bounded_list, _dim, _ffmat, _is_ffvector, _is_matrix_row, _is_parent, _is_sr_scalar, _sa
    data_like = lambda a: isinstance(a, (list, tuple, range, dict, int)) or _is_ffvector(a)
    sa = _sa()
    head = args[:1] if args and not data_like(args[0]) and (args[0] is sa.SR or _ffmat()._is_ff(args[0]) or _is_parent(args[0])) else ()
    rest = args[len(head):]
    if len(rest) > 1:
        raise TypeError("too many arguments in matrix constructor")
    nr, nc = [None if d is None else _dim(d) for d in (nr, nc)]
    if rest and any(k.__name__ == "GenericGraph" for k in type(rest[0]).__mro__):
        # (a graph's adjacency matrix, whose dimensions must be the given ones)
        return head + tuple(d for d in (nr, nc) if d is not None) + rest
    if not rest or not _is_matrix_row(rest[0]) or _is_sr_scalar(rest[0]) or isinstance(rest[0], dict):
        if isinstance(rest[0] if rest else None, dict) or nr is None and nc is None:
            raise NotImplementedError("matrix(..., nrows=, ncols=) with these entries is not available in sagebrush yet")
        # (a scalar, or none: that multiple of the identity, or zero; a
        # dimension not given is the other's)
        nr = nc if nr is None else nr
        nc = nr if nc is None else nc
        return head + (nr, nc) + rest
    data = rest[0]
    ent = data if isinstance(data, (list, tuple, range)) or _is_ffvector(data) else _bounded_list(data)
    if len(ent) and _is_matrix_row(ent[0]):
        # rows: the dimensions must be theirs
        if (nr is not None and nr != len(ent)) or (nc is not None and any(len(r) != nc for r in ent)):
            raise ValueError("the entries do not fill a matrix of the given dimensions")
        return head + (ent,)
    n = len(ent)
    if nr is not None and nc is not None:
        if nr * nc != n:
            raise ValueError("entries has the wrong length")
    else:
        d = nr if nr is not None else nc
        if d == 0 and n == 0:
            nr = nc = 0  # (no entries and a dimension 0: 0 x 0, as Sage)
        elif d == 0 or n % d:
            raise ValueError("entries has the wrong length")
        else:
            nr, nc = (d, n // d) if nr is not None else (n // d, d)
    return head + (nr, nc, ent)


def _sr_entry(x, keep=True):
    """x as an entry over SR, as Sage converts it. keep (a matrix, or
    vector(SR, ...)): a Python float or complex stays one (0.1, inf,
    (1+2j)), one with a nan part is SR's NaN; else (vector(list) over SR): a
    finite float stays one, another is SR's NaN, +infinity or -infinity, and
    a complex is SR's complex number (1.0 + 2.0*I). An element of a quadratic
    field with its standard embedding is c + d*sqrt(D); an element of AA or
    QQbar is _symbolic_entry's; an element of a number field without an
    embedding is a TypeError, as in Sage; one that SR has no exact form for
    here is NotImplementedError."""
    from _sage_matrix import _F, _is_symbolic_function, _sa, _symbolic_entry
    sa = _sa()
    if _is_symbolic_function(x):
        return x._expr
    if type(x) in (float, complex):
        import _sage_expr
        if type(x) is complex and not keep:
            import _sage_rdf
            return sa.SR(_sage_rdf.CDF(x))
        if x != x or (not keep and x - x != 0):
            return sa.SR(x if x == x else float("nan"))
        return _sage_expr._ObjectExpression(x)
    import _sage_nf
    if isinstance(x, _sage_nf.NumberFieldElement):
        K = x.parent()
        uf, emb = getattr(K, "_uf", ()), str(getattr(K, "_emb", None) or "")
        if len(uf) == 3 and uf[1] == 0 and uf[2] == 1 and _F(uf[0]).denominator == 1 and emb and not emb.lstrip().startswith("-"):
            c = x.list()
            return sa.SR(c[0]) + sa.SR(c[1]) * sa.SR(-int(uf[0])).sqrt()
        known = _sage_nf._nf_embedded(K)  # (by the field's embedding: CyclotomicField(5)'s zeta5)
    else:
        return _symbolic_entry(x)
    if known:
        try:
            return sa.SR(x)
        except (TypeError, NotImplementedError):
            pass
    else:
        raise TypeError("%r has no place in the symbolic ring: an embedding of %r must be specified" % (x, K))
    raise NotImplementedError("%r in the symbolic ring is not available in sagebrush yet" % (x,))


def _sqrt_content(e):
    """sqrt(e) with the rational content of the sum e taken out
    (sqrt(9/16*a + 4) = 1/4*sqrt(9*a + 64))."""
    from _sage_matrix import _F, _sa
    sa = _sa()
    from _sage_expr import _expr
    e = _expr(e).expand()
    try:
        ops = e.operands() if e._op()[0] == "add" else [e]
        dens, nums = [], []
        for t in ops:
            c = t
            for f in (t.operands() if t._op()[0] == "mul" else [t]):
                if f.is_numeric():
                    c = f
                    break
            else:
                c = 1
            q = _F(c._rational_() if hasattr(c, "_rational_") else c)
            dens.append(q.denominator)
            nums.append(q.numerator)
        import math
        d = 1
        for x in dens:
            d = d * x // math.gcd(d, x)
        g = 0
        for x, y in zip(nums, dens):
            g = math.gcd(g, abs(x * d // y))
        # sqrt(g/d * (d/g e)): take out the square part of g/d
        c = _F(g, d)
        sq = sa.sqrt(_expr(c))
        return sq * sa.sqrt((e / c).expand())
    except Exception:
        return sa.sqrt(e)


def called(A, args, kw):
    """A(*args, **kw): the entries at a point."""
    import _sage_matrix
    if A._poly is not None and (args or kw) and A._rows and A.ncols():
        return _sage_matrix._mp()._called(A, args, kw)
    if A._held() is not None:
        # (a series at a point; without one, the matrix)
        return _sage_matrix._sa().matrix([[e(*args, **kw) for e in r] for r in A._rows]) if args or kw else A.__copy__()
    from _sage_expr import _expr
    rows = []
    for r in A._rows:
        row = []
        for e in r:
            x = getattr(_sage_matrix._plain(e), "_value", None)
            if isinstance(x, (_sage_matrix.Matrix, _sage_matrix._ffmat().FFMatrix)):
                row.append(_sage_matrix._plain(e))  # (a matrix as an entry is a constant, as in Sage)
            elif _sage_matrix._is_symbolic_function(e):
                row.append(e(*args, **kw))
            else:
                ex = _expr(e)
                if args:
                    names = sorted(ex._names())
                    row.append(ex.subs(**dict(zip(names, args))) if names else ex)
                else:
                    row.append(ex.subs(**kw))
        rows.append(row)
    sa = _sage_matrix._sa()
    try:
        return _sage_matrix.Matrix(sa.QQ, rows, A.ncols()) if all(Fraction(x) is not None for r in rows for x in r) else _sage_matrix.Matrix(sa.SR, rows, A.ncols())
    except (TypeError, ValueError):
        return _sage_matrix.Matrix(sa.SR, rows, A.ncols())


def apply_map(A, phi, R):
    """A.apply_map(phi, R)."""
    import _sage_matrix
    if not A.nrows() or not A.ncols():
        # (as Sage: nothing to map, whatever R is)
        return A.change_ring(A.base_ring())
    out, whole = A._out, _sage_matrix._zz_entry
    rows = [[phi(whole(out(e))) for e in r] for r in A._rows]
    M = _sage_matrix._sa().matrix(rows) if R is None else _sage_matrix._sa().matrix(R, rows)
    if A._subdiv is not None:
        M.subdivide(*[list(p) for p in A._subdiv])
    return M


# ---- maxspin: the span of the vectors v, v A, v A^2, ... so far

def _entry_bytes(x):
    """About the memory an entry of a vector takes: that of the integers in it."""
    if isinstance(x, int):
        return 32 + x.bit_length() // 8
    if isinstance(x, Fraction):
        return 96 + (x.numerator.bit_length() + x.denominator.bit_length()) // 8
    kind = type(x).__name__
    if "Polynomial" in kind and hasattr(x, "list"):
        parts = x.list()
    elif "Fraction" in kind:
        parts = [x.numerator(), x.denominator()]
    elif kind == "Expression":
        return 64 + 16 * len(str(x))
    else:
        parts = getattr(x, "_c", ())
        parts = parts if isinstance(parts, (list, tuple)) else ()
    return 64 + sum(map(_entry_bytes, parts))


def _span_for(A, v, w):
    """An empty span for the vectors v, w = v A, v A^2, ...: over the field of fractions of w's ring, where the matrix
    and the vector meet; with rounded numbers there, over the exact values of these."""
    from _sage_matrix import _ffmat, _sa
    sa, ff = _sa(), _ffmat()
    S, P = v.base_ring(), w.base_ring()
    B = P.ring() if type(P).__name__ == "_FractionField" else P
    B = B.base_ring() if type(B).__name__ in ("PolynomialRing_", "PolynomialRing_ff_", "PolynomialRing_nf_", "PolynomialRingInexact", "MPolynomialRing_") else B
    if P is sa.SR:
        return _SymbolicSpan(A, v)
    for R in (S, P) if S is sa.ZZ else (S,):
        if ff._mod_ring(R) and not R.is_field():
            raise TypeError("%r is no integral domain: its vectors span no vector space" % (R,))
    if (S is sa.ZZ or S is sa.QQ) and (P is S or P is sa.QQ):
        return _RationalSpan()
    if getattr(B, "_numeric", False):
        return _RoundedSpan(P, A, v) if B is P else _RoundedPolynomialSpan(P, A, v)
    if B is not P and (B is sa.ZZ or B.is_field()):
        K = P if B is not P and type(P).__name__ == "_FractionField" else P.fraction_field()
    elif ff._field(P):
        K = S if ff._field(S) and ff._mod_ring(S) else P
    else:
        raise NotImplementedError("maxspin for vectors over %r is not available in sagebrush yet" % (P,))
    ff._admit_size(K, len(v), len(v), 2)
    return _AlgebraicSpan(K, 40 + len(v)) if type(K).__name__ in ("_AlgebraicField", "_AlgebraicRealField") else _Span(K)


def _into(K, x):
    """x converted into the field K as in Sage: an element of a larger finite field only from the prime field, a
    polynomial only if it is constant."""
    from _sage_matrix import _ffmat
    ff = _ffmat()
    if ff._is_residue(x):
        P = x.parent()
        if P is not K and isinstance(K, ff._ff.IntegerModRing_):
            c = list(x.polynomial().list()) if isinstance(P, ff._ff.FiniteField_ext) else [x]
            if any(c[1:]):
                raise ValueError("%s does not convert into %r" % (x, K))
            x = int(c[0]) if c else 0
    elif "Polynomial" in type(x).__name__ and type(K).__name__ != "_FractionField" and hasattr(x, "degree"):
        if x.degree() > 0:
            raise TypeError("%s does not convert into %r" % (x, K))
        x = x.constant_coefficient() if hasattr(x, "constant_coefficient") else x[0]
    return K(x)


class _Span:
    """The span over the exact field K of the vectors added so far, by Gaussian elimination."""

    def __init__(self, K):
        self.K, self.rows, self.held, self.last = K, [], 0, 0

    def hold(self, v):
        """Count the memory of a vector kept here, and ask for that of the next one, larger by as much as this one was
        than the last: the entries of the rows of an elimination grow faster than those of v, v A, v A^2, ..."""
        from _sage_matrix import _allocation_allowance, _check_allocation
        now = sum(map(_entry_bytes, v))
        self.held += now
        _check_allocation("The elimination of the vectors v, v A, v A^2, ...", self.held + 3 * (now + max(0, now - self.last)),
                          _allocation_allowance(), "one list")
        self.last = now

    def add(self, v):
        """Take v into the span: whether it was independent of the vectors there."""
        row = [_into(self.K, x) for x in v]
        for j, b in self.rows:
            if row[j]:
                c = row[j] / b[j]
                row = [x - c * y if y else x for x, y in zip(row, b)]
        j = next((j for j, x in enumerate(row) if x), None)
        if j is not None:
            self.hold(row)
            self.rows.append((j, row))
        return j is not None


class _RationalSpan(_Span):
    """The same over QQ, for vectors of rational numbers.  Independence is proved modulo a prime, with rows of small
    residues; a dependence by exact elimination, of primitive integer rows, and from there on without the prime."""

    def __init__(self):
        super().__init__(None)
        self.p, self.vectors = 2 ** 61 - 1, []

    def add(self, *vs):
        """Take the first of the vectors vs into the span, and with it the others: whether it was independent."""
        ws = []
        for v in vs:
            v = [x if isinstance(x, int) else Fraction(x) for x in v]
            d = math.lcm(*(x.denominator for x in v))
            ws.append([int(d * x) for x in v])
            self.hold(ws[-1])
        self.vectors.append(ws)
        if len(self.vectors) * len(ws) > len(ws[0]):
            return False
        new = self._take(ws)
        if not new and self.p:
            self.p, self.rows, self.last = 0, [], 0
            new = [self._take(ws) for ws in self.vectors][-1]
        return new

    def _take(self, ws):
        p, new = self.p, False
        for row in ws:
            if p:
                row = [x % p for x in row]
            for j, b in self.rows:
                if row[j] and p:
                    c = row[j]
                    row = [(x - c * y) % p for x, y in zip(row, b)]
                elif row[j]:
                    g = math.gcd(b[j], row[j])
                    a, c = b[j] // g, row[j] // g
                    row = [a * x - c * y for x, y in zip(row, b)]
                    g = math.gcd(*row)
                    if g > 1:
                        row = [x // g for x in row]
            j = next((j for j, x in enumerate(row) if x), None)
            if j is not None:
                if p:
                    c = pow(row[j], -1, p)
                    row = [c * x % p for x in row]
                else:
                    self.hold(row)
                self.rows.append((j, row))
            elif not new:
                return False
            new = True
        return new


class _AlgebraicSpan(_Span):
    """The same over AA and QQbar.  Independence is proved by an elimination with enclosures of the numbers, which needs
    no field that contains them all; a dependence by the rank, exactly.

    An enclosure (a, b, e) of a number z: S z is at most e from a + b i, integers, S a power of 10."""

    def __init__(self, K, digits):
        super().__init__(K)
        self.vectors, self.digits = [], digits

    def add(self, v):
        from _sage_ffmat import _echelon
        v = [_into(self.K, x) for x in v]
        self.hold(v)
        self.vectors.append(v)
        k = len(self.vectors)
        if k > len(v):
            return False
        if self._certain(v):
            return True
        if len(_echelon(self.vectors, self.K, len(v), False)[1]) < k:
            return False
        while True:  # (enough digits show it now)
            self.digits, self.rows = 4 * self.digits, []
            if all(map(self._certain, self.vectors)):
                return True

    def _certain(self, v):
        """Take v into the elimination, if the enclosures show that it is independent of the rows there."""
        S, zero, row = 10 ** self.digits, (0, 0, 0), []
        for x in v:
            t = x._ball(self.digits)
            row.append((int(t[0] * S), int(t[1] * S), int(t[2] * S) + 3) if any(t) else zero)

        def times(x, y):
            (a, b, e), (c, d, f) = x, y
            return (a * c - b * d) // S, (a * d + b * c) // S, ((abs(a) + abs(b)) * f + (abs(c) + abs(d)) * e + e * f) // S + 3

        for j, r in self.rows:
            c = row[j]
            if c != zero:
                for i, y in enumerate(r):
                    if y != zero:
                        (a, b, e), (s, t, f) = row[i], times(c, y)
                        row[i] = a - s, b - t, e + f
                row[j] = zero  # (r is 1 there)
        least = [max(abs(a), abs(b)) - e for a, b, e in row]
        m = max(least)
        if m <= 0:
            return False
        j = least.index(m)
        a, b, e = row[j]
        n = a * a + b * b
        c = a * S * S // n, -b * S * S // n, e * S * S // (m * m) + 3
        self.rows.append((j, [times(c, x) if x != zero else zero for x in row]))
        return True


def _exact_parts(x):
    """The real and the imaginary part of a number of a finite precision, or of a rational number, as exact
    rational numbers."""
    if isinstance(x, (int, Fraction)):
        return Fraction(x), 0
    parts = (x.real(), x.imag()) if callable(getattr(x, "imag", None)) else (x, 0)
    try:
        return tuple(Fraction(t) if isinstance(t, (int, float)) else Fraction(t.exact_rational()) for t in parts)
    except (OverflowError, ValueError, ArithmeticError):
        raise NotImplementedError("maxspin of a matrix or vector with an infinite or undefined entry") from None


class _RoundedSpan:
    """The span of v, v A, v A^2, ... for real or complex numbers of a finite precision.

    Our rule: such a number is a rational number with a power of 2 as its denominator, and the dependence asked for
    is that of the exact products of these numbers.  The rounding of the products listed (0.1*3 = 0.30000000000000004)
    makes no vector independent, and no tolerance has to be chosen.  Sage eliminates with the rounded products, so
    that its answer for 0.1 times the identity depends on the last digits.

    Complex vectors x + i y are counted by the real ones (x, y) and (-y, x)."""

    def __init__(self, K, A, v):
        from _sage_matrix import _ffmat, _sa
        self.K, sa, ff = K, _sa(), _ffmat()
        N = next((R for R in (A.base_ring(), v.base_ring()) if getattr(R, "_numeric", False)), None)
        C = sa.CC if N is None or not ff._num_kind(N) else ff._complexified(N)
        def exact(x):
            if "Polynomial" in type(x).__name__:
                x = _into(C, x)
            return _exact_parts(x if isinstance(x, (int, Fraction)) or getattr(x.parent(), "_numeric", False) else C(x))
        def entry(x):
            try:
                return exact(x)
            except TypeError:
                return None  # (a symbol: refused if a product needs it)
        rows = [[entry(x) for x in r] for r in A._rows]
        self.x = [exact(x) for x in v]
        self.complex = any(t and t[1] for r in (*rows, self.x) for t in r)
        d = math.lcm(*(t.denominator for r in rows for z in r if z for t in z))
        self.columns = [[z and (int(d * z[0]), int(d * z[1])) for z in c] for c in zip(*rows)]
        d = math.lcm(*(t.denominator for z in self.x for t in z))
        self.x = [(int(d * a), int(d * b)) for a, b in self.x]
        self.started, self.span = False, _RationalSpan()

    def add(self, v):
        for t in v:
            _into(self.K, t)
        if self.started:
            x = [(i, a, b) for i, (a, b) in enumerate(self.x) if a or b]
            if any(col[i] is None for col in self.columns for i, _, _ in x):
                raise TypeError("the entries don't convert into %r" % (self.K,))
            self.x = [(sum(a * col[i][0] - b * col[i][1] for i, a, b in x), sum(a * col[i][1] + b * col[i][0] for i, a, b in x) if self.complex else 0)
                      for col in self.columns]
        self.started, x, y = True, [a for a, _ in self.x], [b for _, b in self.x]
        return self.span.add(x + y, [-b for b in y] + x) if self.complex else self.span.add(x)


class _RoundedPolynomialSpan:
    """_RoundedSpan for polynomials in one variable whose coefficients are rounded numbers: the exact products are
    polynomials with rational or Gaussian rational coefficients."""

    def __init__(self, P, A, v):
        from _sage_matrix import _ffmat, _sa
        sa, ff = _sa(), _ffmat()
        if type(P).__name__ != "PolynomialRingInexact":
            raise NotImplementedError("maxspin for vectors over %r is not available in sagebrush yet" % (P,))
        C = P.base_ring()
        exact = lambda x: _exact_parts(x if isinstance(x, (int, Fraction)) or getattr(x.parent(), "_numeric", False) else C(x))
        rows = [[[exact(c) for c in (x.list() if "Polynomial" in type(x).__name__ else [x])] for x in r] for r in (*A._rows, v)]
        E = sa.QuadraticField(-1, "I") if any(z[1] for r in rows for x in r for z in x) else sa.QQ
        one = E.gen() if E is not sa.QQ else 0
        R = sa.PolynomialRing(E, P.variable_name())
        rows = [[R([E(sa.QQ(a)) + E(sa.QQ(b)) * one if b else E(sa.QQ(a)) for a, b in x]) for x in r] for r in rows]
        self.x, self.columns, self.zero = rows.pop(), list(zip(*rows)), R(0)
        self.span, self.count = _Span(R.fraction_field()), 0

    def add(self, v):
        if self.count:
            self.x = [sum((a * b for a, b in zip(self.x, c)), self.zero) for c in self.columns]
        self.count += 1
        return self.count <= len(self.x) and self.span.add(self.x)


def _exact_symbol(x):
    """x in SR with its decimal numbers as the rational numbers they store and its quadratic algebraic numbers as
    square roots."""
    from _sage_matrix import _sa
    sa = _sa()
    SR = sa.SR
    number = lambda t: isinstance(t, (float, complex)) or getattr(getattr(t, "parent", lambda: None)(), "_numeric", False)
    if number(x):
        a, b = _exact_parts(x)
        return SR(sa.QQ(a)) + (SR(sa.QQ(b)) * sa.I if b else 0)
    if type(x).__name__ == "AlgebraicNumber" or getattr(x, "parent", lambda: None)() in (sa.AA, sa.QQbar):
        z = sa.QQbar(x)
        c = [sa.QQ(t) for t in z.minpoly().list()]
        if len(c) == 2:
            return SR(-c[0])
        if len(c) == 3:
            d = c[1] ** 2 / 4 - c[0]
            root = SR(d).sqrt()
            return SR(-c[1] / 2) + (root if sa.QQbar(d).sqrt() == z + c[1] / 2 else -root)
        raise NotImplementedError("maxspin of a matrix with symbols and algebraic numbers of degree %d is not available in sagebrush yet" % (len(c) - 1))
    e = _sr_entry(x)
    e = e if hasattr(e, "_op") else SR(e)
    if not any(m in str(e) for m in ".?"):
        return e
    ops = e.operands()
    if not ops:
        return _exact_symbol(e.pyobject())
    ops, kind = [_exact_symbol(t) for t in ops], e._op()[0]
    if kind == "add":
        return sum(ops, SR(0))
    if kind == "mul":
        return math.prod(ops, start=SR(1))
    return ops[0] ** ops[1] if kind == "pow" else e.operator()(*ops)


class _SymbolicSpan:
    """The same over SR: algebraic numbers are compared in QQbar, decimal numbers as rounded ones; other entries
    go to the symbolic elimination, which refuses in words where it can't tell whether an entry is 0."""

    def __init__(self, A, v):
        from _sage_matrix import _sa
        sa = _sa()
        self.span, self.vectors, self.x = None, [], None
        entries = [x for r in (*A._rows, v) for x in r]
        try:
            for x in entries:
                sa.QQbar(x)
            self.span = _AlgebraicSpan(sa.QQbar, 40 + len(v))
        except (TypeError, ValueError, NotImplementedError):
            if any("." in str(x) for x in entries):
                try:
                    self.span = _RoundedSpan(sa.SR, A, v)
                    if any(z is None for c in self.span.columns for z in c):
                        raise TypeError
                except (TypeError, ValueError):
                    self.span = None
                    # (symbols beside decimal or algebraic numbers: all vectors again with the exact values)
                    self.x = [_exact_symbol(x) for x in v]
                    self.columns = [[_exact_symbol(x) for x in c] for c in zip(*A._rows)]

    def add(self, v):
        from _sage_matrix import Matrix, _sa
        if self.span is not None:
            return self.span.add(v)
        if self.x is None:
            self.vectors.append([_sr_entry(x) for x in v])
        else:
            if self.vectors:
                self.x = [sum((a * b for a, b in zip(self.x, c)), _sa().SR(0)).expand() for c in self.columns]
            self.vectors.append(self.x)
        k = len(self.vectors)
        return k <= len(v) and Matrix(_sa().SR, self.vectors, len(v)).rank() == k
