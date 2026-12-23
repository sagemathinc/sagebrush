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


def residue_lift(self, other, op, left=False):
    """self over the ring of other, an element of GF(q) or Z/n, as Sage: a
    matrix over ZZ, and for a product one over QQ with GF(q) (their
    entries were residues in a matrix said to be over QQ); Sage's
    TypeError for any other base (left: other op self). 

    EXAMPLES::

        sage: (GF(7)(3)*matrix(ZZ, 1, [3, 4])).base_ring(), matrix(QQ, 1, [1/2, 4])*GF(7)(3)
        (Finite Field of size 7, [5 5])
        sage: Zmod(6)(4)*matrix(QQ, 1, [1, 2])
        Traceback (most recent call last):
        ...
        TypeError: unsupported operand parent(s) for *: 'Ring of integers modulo 6' and 'Full MatrixSpace of 1 by 2 dense matrices over Rational Field'
    """
    import _sage_ffmat, sage_all
    P = other.parent()
    if self._base is sage_all.ZZ or op == "*" and self._base is sage_all.QQ and P.is_field():
        return _sage_ffmat.FFMatrix(P, self._rows, self.ncols())
    a, b = (P, self.parent()) if left else (self.parent(), P)
    raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, a, b))
