"""Matrix work loaded on first use rather than at Sage's start: the
refusals of the generalized eigenproblem A v = lambda B v, exact LLL, the
solves over another ring or over ZZ itself, and Smith reduction."""
from fractions import Fraction
from operator import mul as _mul


def refuse_generalized(m):
    """Sage's refusal over an exact ring (it solves the problem over RDF and
    CDF only)."""
    raise NotImplementedError("generalized eigenvector decomposition is implemented for RDF and CDF, but not for %s" % (m.base_ring(),))


def refuse_generalized_numeric():
    """Over RDF and CDF, where Sage solves it by LAPACK: not here yet (B was
    ignored before, a wrong answer).

    EXAMPLES::

        sage: for K in [RDF, CDF]:  # sagebrush only (Sage solves these by LAPACK)
        ....:     A = matrix(K, [[1, 0], [0, 2]]); B = 2*identity_matrix(K, 2)
        ....:     calls = [("eigenvalues(B)", lambda: A.eigenvalues(B)),
        ....:              ("eigenvectors_right(B)", lambda: A.eigenvectors_right(B)),
        ....:              ("eigenvectors_left(B)", lambda: A.eigenvectors_left(B)),
        ....:              ("eigenvectors_left(other=B)", lambda: A.eigenvectors_left(other=B)),
        ....:              ("eigenmatrix_right(B)", lambda: A.eigenmatrix_right(B))]
        ....:     for name, f in calls:
        ....:         try:
        ....:             f()
        ....:             print(K, name, "answered")
        ....:         except NotImplementedError as e:
        ....:             print(K, name, e)
        Real Double Field eigenvalues(B) the generalized eigenvalue problem (other=B) over RDF and CDF is not available in sagebrush yet
        Real Double Field eigenvectors_right(B) the generalized eigenvalue problem (other=B) over RDF and CDF is not available in sagebrush yet
        Real Double Field eigenvectors_left(B) the generalized eigenvalue problem (other=B) over RDF and CDF is not available in sagebrush yet
        Real Double Field eigenvectors_left(other=B) the generalized eigenvalue problem (other=B) over RDF and CDF is not available in sagebrush yet
        Real Double Field eigenmatrix_right(B) the generalized eigenvalue problem (other=B) over RDF and CDF is not available in sagebrush yet
        Complex Double Field eigenvalues(B) the generalized eigenvalue problem (other=B) over RDF and CDF is not available in sagebrush yet
        Complex Double Field eigenvectors_right(B) the generalized eigenvalue problem (other=B) over RDF and CDF is not available in sagebrush yet
        Complex Double Field eigenvectors_left(B) the generalized eigenvalue problem (other=B) over RDF and CDF is not available in sagebrush yet
        Complex Double Field eigenvectors_left(other=B) the generalized eigenvalue problem (other=B) over RDF and CDF is not available in sagebrush yet
        Complex Double Field eigenmatrix_right(B) the generalized eigenvalue problem (other=B) over RDF and CDF is not available in sagebrush yet
    """
    raise NotImplementedError("the generalized eigenvalue problem (other=B) over RDF and CDF is not available in sagebrush yet")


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


def _clear_pair(a, b, k):
    """Clear b[k] with a determinant-one operation on two rows or columns."""
    q, r = b[k].quo_rem(a[k])
    if not r:
        return a, [y - q * x for x, y in zip(a, b)]
    g, s, t = a[k].xgcd(b[k])
    u, v = -b[k] // g, a[k] // g
    return ([s * x + t * y for x, y in zip(a, b)],
            [u * x + v * y for x, y in zip(a, b)])


def _constant(f):
    # (GF(p)[x] polynomials have degree() but no is_constant())
    return f.degree() <= 0


def polynomial_divisors(M, R, n, budget=None):
    """Smith diagonal over a Euclidean polynomial ring, including units.
    Clear rows and columns, then insert each diagonal entry into
    the divisibility chain of the trailing block."""
    from _sage_matrix import _allocation_allowance, _check_allocation, _SLOT_BYTES
    out = []
    m = len(M)
    for k in range(min(m, n)):
        while True:
            if budget is not None:
                degree = max(int(x.degree()) for row in M for x in row)
                cost = m * n * (1 + degree)
                _check_allocation("Polynomial Smith coefficients", 4 * cost * _SLOT_BYTES,
                                  _allocation_allowance(), "one matrix")
                budget -= cost * (1 + degree)
                if budget < 0:
                    raise NotImplementedError("polynomial Smith reduction exceeds the matrix work budget")
            # Signed swaps and Bezout steps have determinant one. Keep
            # the pivot's unit when it already divides the other entries.
            if not M[k][k]:
                pos = next(((i, j) for j in range(k, n) for i in range(k, m) if M[i][j]), None)
                if pos is None:
                    break
                i, j = pos
                if i != k:
                    M[k], M[i] = M[i], [-x for x in M[k]]
                if j != k:
                    for row in M:
                        row[k], row[j] = -row[j], row[k]
            for i in range(k + 1, m):
                if M[i][k]:
                    M[k], M[i] = _clear_pair(M[k], M[i], k)
            for j in range(k + 1, n):
                if M[k][j]:
                    a, b = _clear_pair([r[k] for r in M], [r[j] for r in M], k)
                    for row, x, y in zip(M, a, b):
                        row[k], row[j] = x, y
            if not any(M[i][k] for i in range(k + 1, m)):
                break
        if not M[k][k]:
            break
        # Normalize a unit pivot before merging the trailing block. A
        # final 1 x 1 block keeps its scalar for a nonunit predecessor's
        # gcd step: diag(t, 2) gives (1, 2*t), diag(2, t) gives (1, t).
        pivot = M[k][k]
        if _constant(pivot) and (k + 1 < m or k + 1 < n or (out and _constant(out[-1]))):
            pivot = R(1)
        out.append(pivot)
    # Only a nondividing pair needs a monic gcd. Keep its unit in
    # the complementary factor so the product is unchanged.
    for k in reversed(range(len(out) - 1)):
        for j in range(k, len(out) - 1):
            a, b = out[j], out[j + 1]
            if not b % a:
                break
            g = a.gcd(b)
            out[j], out[j + 1] = g, (a // g) * b
    return out + [R(0)] * (min(m, n) - len(out))


def _wide_row_order(A):
    # For a wide matrix choose independent rows by fraction-free
    # elimination from the right, preferring small nonzero pivots.
    from _sage_matrix import _HnfPairsAdmit
    rows = [list(r) for r in A]
    admit = _HnfPairsAdmit(rows, (len(A), len(A[0])))
    order = list(range(len(A)))
    k, prev = 0, 1
    for j in reversed(range(len(A[0]))):
        choices = [(abs(rows[i][j]), i) for i in range(k, len(rows)) if rows[i][j]]
        if not choices:
            continue
        _, p = min(choices)
        rows[k], rows[p] = rows[p], rows[k]
        order[k], order[p] = order[p], order[k]
        pivot = rows[k][j]
        for i in range(k + 1, len(rows)):
            old = rows[i]
            rows[i] = [(pivot * x - old[j] * y) // prev for x, y in zip(old, rows[k])]
            admit.step([old], [rows[i]])
        k, prev = k + 1, pivot
        if k == len(rows):
            break
    return order


def smith_from_columns(A):
    """A column Hermite basis, then elementary row operations and
    gcd/lcm steps on diagonal pairs. Return None for a remaining
    nondiagonal core, which the engine handles in general."""
    from _sagebrush_lib import nf
    from _sage_matrix import _HnfPairsAdmit
    from math import gcd

    m, n = len(A), len(A[0])
    order = _wide_row_order(A) if n > m else list(range(m))
    # Augment A^T by I so that the Hermite pivots also fix a canonical
    # lift modulo the kernel, including when columns are repeated.
    aug = [[A[i][j] for i in order] + [int(j == k) for k in range(n)] for j in range(n)]
    H = nf.hermite_form(aug)
    Vt = [r[m:] for r in H]
    # Row Hermite reduction fixes the left kernel in the same way.
    # With a non-diagonal core there is more work to do in the engine.
    left = nf.hermite_form([[row[i] for row in H] + [int(i == j) for j in range(m)]
                            for i in range(m)])
    if any(row[j] for i, row in enumerate(left) for j in range(n) if i != j):
        return None
    undo = [0] * m
    for i, j in enumerate(order):
        undo[j] = i
    U = [[r[n + j] for j in undo] for r in left]
    admit = _HnfPairsAdmit(U + Vt, (m, n))
    diag = [left[i][i] for i in range(min(m, n))]
    rank = sum(d != 0 for d in diag)

    # diag(a,b) -> diag(g,ab/g) by adding row j to i, applying
    # Bezout to the columns, then clearing the first column.
    for i in range(rank):
        for j in range(i + 1, rank):
            a, b = diag[i], diag[j]
            if b % a == 0:
                continue
            g = gcd(a, b)
            u, v = a // g, b // g
            s = pow(u, -1, v) if v > 1 else 0
            if 2 * s > v:
                s -= v
            t = (1 - s * u) // v
            old = [U[i], U[j], Vt[i], Vt[j]]
            U[i] = [x + y for x, y in zip(U[i], U[j])]
            U[j] = [y - t * v * x for x, y in zip(U[i], U[j])]
            Vt[i] = [s * x + t * y for x, y in zip(old[2], old[3])]
            Vt[j] = [u * y - v * x for x, y in zip(old[2], old[3])]
            admit.step(old, [U[i], U[j], Vt[i], Vt[j]])
            diag[i], diag[j] = g, u * b
    D = [[diag[i] if i == j else 0 for j in range(n)] for i in range(m)]
    return D, U, list(zip(*Vt))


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
    QQbar is _symbolic_entry's; an element of a number field that SR has no
    exact form for here is NotImplementedError."""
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
            if _sage_matrix._is_symbolic_function(e):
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
