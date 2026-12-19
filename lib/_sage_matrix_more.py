"""Smith reduction and generalized eigenproblem diagnostics, loaded on demand."""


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


def polynomial_divisors(M, R, n, budget=None):
    """Smith diagonal over a Euclidean polynomial ring, including units.
    Reduce a row and column by division. If the cleared pivot does not
    divide the remaining block, bring an offending entry into its row
    so the next division strictly lowers the pivot degree."""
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
            pos = [(M[i][j].degree(), i, j) for i in range(k, m) for j in range(k, n) if M[i][j]]
            if not pos:
                return out + [R(0)] * (min(m, n) - k)
            _, i, j = min(pos)
            M[k], M[i] = M[i], M[k]
            for r in M:
                r[k], r[j] = r[j], r[k]
            piv = M[k][k]
            clean = True
            for i in range(k + 1, m):
                if M[i][k]:
                    q = M[i][k] // piv
                    M[i] = [a - q * b for a, b in zip(M[i], M[k])]
                    clean = clean and not M[i][k]
            for j in range(k + 1, n):
                if M[k][j]:
                    q = M[k][j] // piv
                    for r in M:
                        r[j] = r[j] - q * r[k]
                    clean = clean and not M[k][j]
            if not clean:
                continue
            bad = next((i for i in range(k + 1, m) for j in range(k + 1, n) if M[i][j] % piv), None)
            if bad is None:
                break
            M[k] = [a + b for a, b in zip(M[k], M[bad])]
        out.append(M[k][k].monic())
    return out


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
