"""Matrix work loaded on first use rather than at Sage's start: the
refusals of the generalized eigenproblem A v = lambda B v, exact LLL, the
solves over another ring or over ZZ itself, Smith reduction and block
matrices."""
from fractions import Fraction
from operator import mul as _mul

from _sage_matrix import (Matrix, _F, _bounded_list, _bounded_rows, _check_denominators, _dim, _exact_matrix, _ffmat, _sa, _shape,
                          _sr_matrix)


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
    """The real number x exactly: a fraction, or an irrational element of AA
    (sqrt(3)/2).  A number that is neither (pi/4) is refused: its double could
    be on the other side of a bound."""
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
        float(x)   # (its own error for what isn't a real number)
        raise NotImplementedError("LLL's parameter %s is not a rational or algebraic number, so it can't be "
                                  "compared exactly: give a rational number near it" % (x,)) from None
    return Fraction(y._rational_()) if y._is_rational() else y


def _bracket(x, k):
    """Rational numbers a <= x <= b: x itself, or 2^-k apart around an
    irrational x."""
    if isinstance(x, Fraction):
        return x, x
    n = int((x * 2 ** k).floor())
    return Fraction(n, 2 ** k), Fraction(n + 1, 2 ** k)


def _parameters(delta, eta):
    """(delta, eta) exactly (see _parameter), checked; the defaults 0.99 and
    0.501."""
    d = Fraction(99, 100) if delta is None else _parameter(delta)
    e = Fraction(501, 1000) if eta is None else _parameter(eta)
    if d <= Fraction(1, 4):
        raise TypeError("delta must be > 0.25")
    if d > 1:
        raise TypeError("delta must be <= 1")
    if e < Fraction(1, 2):
        raise TypeError("eta must be >= 0.5")
    if e * e >= d:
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
    d, e = _bracket(d, 64)[1], _bracket(e, 64)[0]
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


def _block(b, nrows, ncols, base):
    """A block of block_matrix: a matrix, or a scalar times the identity."""
    if isinstance(b, Matrix) or type(b).__name__ == "FFMatrix":
        # (over the ring of the whole matrix: a block over SR or RR was kept
        # as it was in block_matrix(QQ, ...))
        return b if b._base is base else _exact_matrix(base, b._rows, b.ncols())
    return Matrix(base, [[b if i == j else 0 for j in range(ncols)] for i in range(nrows)])


def _field_base(R):
    """Whether R is a base of FFMatrix (a finite field, Z/nZ, a number field
    or another exact field of its own elements)."""
    f = _ffmat()
    return not isinstance(R, (list, tuple, int)) and (f._is_ff(R) or f._alg_base(R))


class _FloatParent:
    """The parent Sage gives a Python float or complex in a coercion (RDF or
    CDF), by name only: it joins no field here, so a float beside a finite
    field block is refused as Sage refuses it."""

    def __init__(self, name):
        self._name = name

    def __str__(self):
        return self._name

    def characteristic(self):
        return 0


_PY_FLOAT_PARENTS = {float: _FloatParent("Real Double Field"), complex: _FloatParent("Complex Double Field")}


def _float_field(P):
    """Whether P is a floating-point field a Python float joins as itself:
    RDF, CDF, or a real or complex field of at most 53 bits (Sage's common
    parent with a float is P there; above 53 bits it is RDF, and intervals,
    p-adics and polynomial rings are not fields of floats)."""
    name = str(P)
    if name in ("Real Double Field", "Complex Double Field"):
        return True
    if name.startswith(("Real Field with ", "Complex Field with ")):
        prec = getattr(P, "precision", None) or getattr(P, "prec", None)
        return callable(prec) and int(prec()) <= 53
    return False


def _entry_parent(b):
    """The parent of a block_matrix entry: a matrix's base ring, a scalar's
    parent (ZZ for a Python int, RDF or CDF by name for a Python float or
    complex), or None for an entry without one."""
    if type(b).__name__ == "FFMatrix" or isinstance(b, Matrix):
        return b._base
    if isinstance(b, int):
        return _sa().ZZ
    if type(b) in _PY_FLOAT_PARENTS:
        return _PY_FLOAT_PARENTS[type(b)]
    f = getattr(b, "parent", None)
    try:
        return f() if callable(f) else None
    except Exception:
        return None


def _join_parent(P, Q):
    """The common parent of P and Q as Sage's coercion finds it among ZZ, QQ,
    finite fields, Z/nZ, number fields, AA and QQbar, or None when there is
    none: ZZ goes into every ring, QQ into a field of characteristic 0, AA
    into QQbar, GF(p) and Z/pZ into GF(p^k) (Z/pZ with GF(p) is GF(p)); two
    extension fields of one characteristic meet where their embeddings do;
    a number field and AA or QQbar have none, as in Sage."""
    sa = _sa()
    if P == Q:
        return P
    if P is sa.ZZ or Q is sa.ZZ:
        return Q if P is sa.ZZ else P
    try:
        return _ffmat()._vector_pushout(P, Q)
    except NotImplementedError:
        pass
    if not all(R is sa.QQ or _field_base(R) for R in (P, Q)):
        return None
    alg = _ffmat()._alg_base
    if alg(P) and alg(Q):
        return P if str(P) == "Algebraic Field" else Q
    cp, cq = int(P.characteristic()), int(Q.characteristic())
    if P is sa.QQ or Q is sa.QQ:
        return (Q if P is sa.QQ else P) if cp == cq == 0 else None
    if cp != cq or cp == 0:
        return None
    op, oq = int(P.order()), int(Q.order())
    if op == cp and oq == cq:
        return P if str(P).startswith("Finite Field") else Q
    if op == cp or oq == cq:
        return Q if op == cp else P
    return None


def _ff_block_matrix(grid, heights, row_widths, ncols, base):
    """block_matrix over a finite or number field: the blocks' rows, a scalar
    block as that multiple of the identity, as an FFMatrix.
    row_widths[i][j] is the width of block j in block row i."""
    from _sage_ffmat import FFMatrix
    rows = []
    for i, r in enumerate(grid):
        bs = []
        for j, b in enumerate(r):
            if type(b).__name__ == "FFMatrix":
                # (a block over another field is converted into this one, as Sage converts it)
                bs.append(b._rows if b._base == base else [[base(x) for x in row] for row in b._rows])
            elif isinstance(b, Matrix) and (b._base is _sa().ZZ or b._base is _sa().QQ):
                # (an integer or rational block is converted entry by entry, a denominator that is
                # not a unit refused as Sage refuses it; a block over another ring is not converted:
                # base(b) below refuses it)
                _check_denominators(b, base)
                bs.append([[base(x) for x in row] for row in b._rows])
            else:
                c = base(b)
                w = row_widths[i][j]
                if c != 0 and heights[i] != w:
                    # (a nonzero scalar is a multiple of the identity: a square block)
                    raise ValueError("incompatible submatrix widths")
                bs.append([[c if p == q else base(0) for q in range(w)] for p in range(heights[i])])
        for t in range(heights[i]):
            rows.append([x for b in bs for x in b[t]])
    return FFMatrix(base, rows, ncols)


def _block_lines(heights, widths):
    """The rows and the columns between blocks of these sizes."""
    from itertools import accumulate
    return list(accumulate(heights[:-1])), list(accumulate(widths[:-1]))


def _polynomial_meet(grid):
    """What takes the blocks' entries into the ring where the blocks of
    block_matrix meet, when one of them is a polynomial or a matrix of
    polynomials (_sage_ffmat._loose): that ring, or the identity when
    sagebrush knows only that the rings meet (QQ['x'] and QQ['x,y']), with
    Sage's TypeError when two of them don't.  None when there is no such
    block or a symbolic one is beside it.

    TESTS::

        sage: x, y = ZZ['x,y'].gens(); A = matrix([[x, 7]])
        sage: block_matrix([[A, GF(7)['x'].gen()]]).list(), block_matrix([[A, matrix([[1/y]])]]).list()
        ([x, 0, x], [x, 7, 1/y])
        sage: block_matrix([[A, matrix([[GF(7)[['x']].gen()]])]])  # sagebrush only (Sage: [x 0 x])
        Traceback (most recent call last):
        ...
        NotImplementedError: block matrices over Multivariate Polynomial Ring in x, y over Integer Ring and Power Series Ring in x over Finite Field of size 7 are not available together in sagebrush yet
    """
    f, sa = _ffmat(), _sa()
    is_m = lambda b: isinstance(b, Matrix) or type(b).__name__ == "FFMatrix"
    blocks = [b for r in grid for b in r]
    if any(type(b).__name__ == "PadicMatrix" for b in blocks) or not any(
            f._loose(b) if is_m(b) else (getattr(b, "_sb_ring_element", False) or type(_entry_parent(b)).__name__ in f._OVER_COEFFICIENTS) and not _field_base(_entry_parent(b))
            for b in blocks):
        return None
    rings = []
    for b in blocks:
        S = [_entry_parent(b)]
        if is_m(b) and f._loose(b):
            S = [_entry_parent(x) if not isinstance(x, _F) else sa.QQ for r in b._rows for x in r]
        for P in S:
            if P is None or isinstance(P, _FloatParent):
                raise TypeError("no common canonical parent for the blocks")
            if not any(P is Q for Q in rings):
                rings.append(P)
    symbolic = any(P is sa.SR for P in rings)
    for i, P in enumerate(rings):
        for Q in rings[:i]:
            if not f._rings_meet(Q, P):
                if symbolic and any(int(R.characteristic()) for R in (P, Q) if hasattr(R, "characteristic")):
                    raise TypeError("positive characteristic not allowed in symbolic computations")
                raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (Q, P))
    if symbolic:
        return None
    P = rings[0]
    for Q in rings[1:]:
        try:
            R = f._meet_ring(P, Q)
        except (NotImplementedError, TypeError):
            R = None
        if R is None:
            # (multivariate polynomials and their fractions: where their ones
            # add, unless that loses the coefficients' floating point)
            try:
                R = (P(1) + Q(1)).parent()
                C = f._vector_pushout(f._coefficient_ring(P), f._coefficient_ring(Q))
                if C is not None and not _same_ring(f._coefficient_ring(R), C):
                    break
            except TypeError:
                if not all(f._mod_ring(X) or type(X).__name__ in f._OVER_COEFFICIENTS and type(X).__name__ != "SeriesRing_" for X in (P, Q)):
                    break  # (RR['x'] and AA meet in Sage, though not in the sum here)
                raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (P, Q)) from None
            except (AttributeError, NotImplementedError, ValueError):
                break
        P = R
    else:
        return P
    others = [R for R in rings if R is not sa.ZZ and R is not sa.QQ]
    ps = {int(C.characteristic()) if C is not None else -1 for C in map(f._coefficient_ring, others)}
    if len(ps) > 1:
        # (ZZ['x,y'] and GF(7)[['x']]: 7 is 0 where they meet, so nothing may stay as it is)
        raise NotImplementedError("block matrices over %s are not available together in sagebrush yet" % " and ".join(map(str, others)))
    return (lambda x: x) if ps == {0} else lambda x: others[0](x) if isinstance(x, (int, _F)) else x


def _same_ring(A, B):
    """Whether A and B are one ring, ZZ and QQ taken as one (the fractions
    over ZZ[x] have rational coefficients)."""
    sa = _sa()
    A, B = (sa.QQ if X is sa.ZZ else X for X in (A, B))
    return A is B or A == B


def _block_matrix(*args, **kwds):
    sa = _sa()
    args = list(args)
    base = None
    if args and (args[0] in (sa.ZZ, sa.QQ, sa.SR) or _field_base(args[0])):
        base = args.pop(0)
    subdivide = kwds.get("subdivide", True)
    # (every input read boundedly; the grid and then the output's size are
    # checked before anything is built)
    if len(args) == 3:
        nr, nc = _shape(args[0], args[1])
        flat = _bounded_list(args[2], nr * nc)
        if len(flat) != nr * nc:
            raise ValueError("expected %d blocks, got %d" % (nr * nc, len(flat)))
        grid = [flat[i * nc:(i + 1) * nc] for i in range(nr)]
    elif len(args) == 2:
        nr, flat = _dim(args[0]), _bounded_list(args[1])
        if nr == 0 or len(flat) % nr:
            raise ValueError("the blocks do not fill %d rows" % nr)
        nc = len(flat) // nr
        _shape(nr, nc)  # (block_matrix(10^9, []): 10^9 empty grid rows)
        grid = [flat[i * nc:(i + 1) * nc] for i in range(nr)]
    else:
        L = _bounded_list(args[0], what="blocks")
        if L and isinstance(L[0], (list, tuple)):
            grid = _bounded_rows(L)
        elif "ncols" in kwds or "nrows" in kwds:
            nc = _dim(kwds["ncols"], "columns") if "ncols" in kwds else None
            nr = _dim(kwds["nrows"]) if "nrows" in kwds else None
            if nc == 0 or nr == 0:
                raise ValueError("block dimensions must be positive")
            if nc is None:
                nc = len(L) // nr
            if nr is None:
                nr = len(L) // nc
            if nr * nc != len(L):
                raise ValueError("invalid number of blocks")
            _shape(nr, nc)
            grid = [L[i * nc:(i + 1) * nc] for i in range(nr)]
        else:
            k = int(round(len(L) ** 0.5))
            if k * k != len(L):
                raise ValueError("must specify the number of rows or columns")
            grid = [L[i * k:(i + 1) * k] for i in range(k)]
    is_m = lambda b: isinstance(b, Matrix) or type(b).__name__ == "FFMatrix"
    for r in grid if base is None else ():
        for b in r:
            if isinstance(b, (str, bytes)):
                # (a string is converted only into a ring given explicitly)
                raise ValueError("a block must be a matrix or a ring element, not %r" % (b,))
    heights = [next((b.nrows() for b in r if is_m(b)), None) for r in grid]
    ragged = any(len(r) != len(grid[0]) for r in grid)
    if ragged and subdivide:
        # (rows of different numbers of blocks have no common columns to subdivide)
        raise ValueError("list of rows is not valid (rows are wrong types or lengths)")
    # (Sage sizes the blocks by their block rows and columns: a row or column
    # with no matrix takes its size from a nonzero scalar in it, a square
    # block, across from a known size.  With subdivisions a failure there is
    # final; without them, Sage then builds each block row by itself, as for
    # rows of different lengths: [[A, 1], [1, 1]] with A 1 x 3 is 3 x 4)
    heights0, by_rows, row_widths = list(heights), ragged, None
    if not ragged:
        try:
            widths = [next((r[j].ncols() for r in grid if is_m(r[j])), None) for j in range(len(grid[0]) if grid else 0)]
            # (every matrix block must agree with its block column and row, checked before any size is inferred:
            # with subdivisions Sage refuses here, one wrong both ways reported as a width; without them the grid
            # is then built block row by block row, below)
            for i, r in enumerate(grid):
                for j, b in enumerate(r):
                    if is_m(b) and b.ncols() != widths[j]:
                        raise ValueError("incompatible submatrix widths")
                    if is_m(b) and heights[i] is not None and b.nrows() != heights[i]:
                        raise ValueError("incompatible submatrix heights")
            # (a nonzero scalar is a multiple of the identity, a square block: a
            # block row or column with no matrix takes its size from one, across
            # from a known size, as Sage sizes it; with none, Sage refuses)
            grown = True
            while grown:
                grown = False
                for i, r in enumerate(grid):
                    for j, b in enumerate(r):
                        if is_m(b) or b == 0 or (heights[i] is None) == (widths[j] is None):
                            continue
                        if heights[i] is None:
                            heights[i] = widths[j]
                        else:
                            widths[j] = heights[i]
                        grown = True
            if None in heights or None in widths:
                raise ValueError("insufficient information to determine dimensions.")
            bad = next(((i, j) for i, r in enumerate(grid) for j, b in enumerate(r)
                        if not is_m(b) and b != 0 and heights[i] != widths[j]), None)
            if bad is not None:
                # (a nonzero scalar so placed would not be square: Sage reports a height when the scalar's block
                # row has a matrix and a matrix sits above it in its block column, else a width)
                i, j = bad
                above = heights0[i] is not None and any(is_m(grid[k][j]) for k in range(i))
                raise ValueError("incompatible submatrix %s" % ("heights" if above else "widths"))
        except ValueError:
            if subdivide:
                raise
            # (without subdivisions: each block row by itself, from the matrices' sizes alone)
            by_rows, heights = True, heights0
    if by_rows:
        if any(is_m(b) and b.nrows() != heights[i] for i, r in enumerate(grid) for b in r):
            raise ValueError("incompatible submatrix heights")
        # Without subdivisions (as Sage) each block row is built by itself.
        # In a row of known height a nonzero scalar is c times the square
        # identity and the zeros fill the rest of its row's width, which the
        # rows made only of known widths decide (else, with every block column
        # sized, those columns' widths together).  The scalars of a
        # row of scalars alone are square blocks of one size, together as wide
        # as the other rows, and a zero among them leaves the size unknown (as
        # Sage, refused); an empty row is 0 high.
        row_widths = [[b.ncols() if is_m(b) else heights[i] if heights[i] is not None and b != 0 else None
                       for b in r] for i, r in enumerate(grid)]
        known = {sum(w) for w in row_widths if None not in w}
        if len(known) != 1:
            raise ValueError("incompatible submatrix widths" if known else "insufficient information to determine submatrix widths")
        total = known.pop()
        for i, w in enumerate(row_widths):
            if not w:
                heights[i] = 0
            elif heights[i] is None:
                if any(b == 0 for b in grid[i]):
                    # (a zero says nothing of its row's height: [[A, A], [0]] is refused, as Sage refuses it)
                    raise ValueError("insufficient information to determine submatrix heights")
                if total % len(w):
                    raise ValueError("incompatible submatrix widths")
                heights[i] = total // len(w)
                row_widths[i] = [heights[i] for _ in w]
            elif None in w:
                # (the zero blocks fill the rest of the row. Several are allowed only side by side, where the
                # split leaves the same entries; zeros apart are refused, as in Sage)
                unknown = [k for k, x in enumerate(w) if x is None]
                if len(unknown) > 1 and unknown[-1] - unknown[0] != len(unknown) - 1:
                    raise ValueError("insufficient information to determine submatrix widths")
                rest = total - sum(x for x in w if x is not None)
                if rest < 0:
                    raise ValueError("incompatible submatrix widths")
                for k, x in enumerate(w):
                    if x is None:
                        w[k], rest = rest, 0
        widths = [total]
    else:
        # (the sizes above come from the first matrix in each block row and
        # column.  As in Sage, even when the shared dimension is 0: every matrix
        # block has its row's height; with subdivide, every matrix block also
        # has its column's width (a block wrong both ways is reported as a
        # width), and without it the columns need not line up, only the block
        # rows' total widths must agree (checked after that row's heights).)
        # A scalar in a block row of height 0 adds no entries, so without
        # subdivide it takes whatever width fills the row, as in Sage: such a
        # row only needs its matrices to fit in the others' total.
        row_w = [sum(b.ncols() if is_m(b) else widths[j] for j, b in enumerate(r)) for r in grid]
        flex = [heights[i] == 0 and not all(is_m(b) for b in r) for i, r in enumerate(grid)]
        total = next((w for w, f in zip(row_w, flex) if not f), row_w[0] if grid else 0)
        for i, r in enumerate(grid):
            for j, b in enumerate(r):
                if is_m(b):
                    if subdivide and b.ncols() != widths[j]:
                        raise ValueError("incompatible submatrix widths")
                    if b.nrows() != heights[i]:
                        raise ValueError("incompatible submatrix heights")
            if not subdivide:
                if (sum(b.ncols() for b in r if is_m(b)) > total) if flex[i] else row_w[i] != total:
                    raise ValueError("incompatible submatrix widths")
        if subdivide:
            total = sum(widths)
    _shape(sum(heights), total)
    if base is None:
        P = _polynomial_meet(grid)
        if P is not None:
            # (over a ring sagebrush doesn't record: SR stands for it, _sage_ffmat._loose)
            rows = []
            for i, r in enumerate(grid):
                w = row_widths[i] if row_widths else widths
                bs = [b._rows if is_m(b) else [[b if s == t else 0 for t in range(w[j])] for s in range(heights[i])] for j, b in enumerate(r)]
                rows += [[P(x) for b in bs for x in b[t]] for t in range(heights[i])]
            m = Matrix(sa.SR, [], total)
            m._rows = rows  # (as they are: the constructor reads an inexact number as a rational)
            if subdivide:
                m._subdiv = _block_lines(heights, widths)
            return m
    parents = [P for P in (_entry_parent(b) for r in grid for b in r) if P is not None]
    fields = [P for P in parents if _field_base(P)]
    # (a Python float or complex beside blocks or scalars over one floating-point field P (RR, RDF,
    # CC, CDF, RealField(10), ...), with only integers and rationals besides, P's entry first: Sage's
    # common parent is P, as before #19187.  Anything else, other fields, a symbolic entry, the
    # float first, a complex beside a real P, takes the search below, which refuses it)
    floats = [P for P in parents if isinstance(P, _FloatParent)]
    others = [P for P in parents if not isinstance(P, _FloatParent) and P is not _sa().ZZ and P is not _sa().QQ]
    one_float_field = bool(floats) and bool(others) and all(P == others[0] for P in others) and (
        _float_field(others[0])
        and next(P for P in parents if P is not _sa().ZZ and P is not _sa().QQ) == others[0]
        and (str(others[0]).startswith("Complex") or all(str(P) == "Real Double Field" for P in floats)))
    if base is None and one_float_field:
        base = others[0]
    elif base is None and fields:
        # (blocks or scalars over a finite or number field: the entries' common parent, found
        # left to right as Sage's coercion finds it; none: TypeError naming the parent found
        # so far and the one that does not fit)
        positive = any(int(P.characteristic()) for P in fields)
        for P in parents:
            j = P if base is None else _join_parent(base, P)
            if j is None:
                if "Symbolic Ring" in (str(P), str(base)) and positive:
                    raise TypeError("positive characteristic not allowed in symbolic computations")
                raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (base, P))
            base = j
    if base is not None and _field_base(base):
        m = _ff_block_matrix(grid, heights, row_widths or [widths] * len(grid), total, base)
        if subdivide:
            m.subdivide(*_block_lines(heights, widths))
        return m
    if any(type(b).__name__ == "PadicMatrix" for r in grid for b in r):
        if any(P is sa.SR for P in parents):
            Q = next(P for P in parents if P is not sa.SR)
            raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % ((sa.SR, Q) if parents[0] is sa.SR else (Q, sa.SR)))
        raise NotImplementedError("block matrices over the p-adic numbers are not available in sagebrush yet")
    if base is None and any(P is sa.SR for P in parents):
        base = sa.SR
        grid = [[_sr_matrix(b) if is_m(b) else sa.SR(b) for b in r] for r in grid]
    if base is None:
        base = sa.QQ if any(is_m(b) and b._base is sa.QQ for r in grid for b in r) or any(
            not is_m(b) and _F(b).denominator != 1 for r in grid for b in r) else sa.ZZ
    rows = []
    for i, r in enumerate(grid):
        bs = [_block(b, heights[i], (row_widths[i] if row_widths else widths)[j], base) for j, b in enumerate(r)]
        for t in range(heights[i]):
            rows.append([x for b in bs for x in b._rows[t]])
    m = Matrix(base, rows, total)
    if subdivide:
        m._subdiv = _block_lines(heights, widths)
    return m
