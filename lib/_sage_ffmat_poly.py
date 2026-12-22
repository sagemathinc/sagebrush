"""Matrices over polynomial rings, from lib/_sage_ffmat.py: over GF(p)[x],
QQ[x, y, ...] and their fraction fields the echelon forms, solving, random
entries and the sparse rows.  They load on first use, so that a session with
matrices over finite fields only does not hold them."""
import itertools
import random as _random
from fractions import Fraction as _F

import _sage_ff as _ff
from _sage_ffmat import (FFMatrix, FFVector, _admit_size, _common_field, _echelon, _poly_fraction, _qq_mpoly,
                         _rhs_entries, _sa, _vec_base)


def _ff_poly_work(work):
    from _sage_ffsub import WORK
    if work > WORK:
        raise NotImplementedError("polynomial matrix operation exceeds the ff.work budget")


def _check_poly_rhs(A, b):
    """Validate dimensions before checking the original right-hand side parent."""
    from _sage_matrix import Matrix
    if _vec_base(b) is not None:
        if len(b) != A.nrows():
            raise ValueError("number of rows of self must equal degree of right-hand side")
    elif isinstance(b, (Matrix, FFMatrix)):
        if b.nrows() != A.nrows():
            raise ValueError("number of rows of self must equal number of rows of right-hand side")
    else:
        raise TypeError("the second argument must be a vector or a matrix")
    R, B = A._base, b.base_ring()
    if _poly_fraction(R) and B is _sa().QQ:
        return
    if _common_field(R, B) is None:
        raise TypeError("no common canonical parent for objects with parents: '%s' and '%s'" % (R, B))


def _poly_solve_right(A, b):
    """Solve all right-hand sides together in GF(p)(x), including free columns."""
    m, n = A.dimensions()
    R = A._base
    F = R.fraction_field()
    vector_rhs = _vec_base(b) is not None
    k = 1 if vector_rhs else b.ncols()

    _admit_size(F, m, n + k, 2)
    _admit_size(F, n, k)
    _ff_poly_work(m * (n + k))  # Include the degree scan even with no unknowns.
    rhs = [[v] for v in _rhs_entries(b, m, "rows")] if vector_rhs else b._rows
    # Reduced entries are ratios of minors. Bound their degrees before
    # making the augmented matrix, including the extra column of a minor.
    d = max((int(x.degree()) for rows in (A._rows, rhs) for row in rows
             for x in row if isinstance(x, _ff.Polynomial_ff)), default=0)
    width = 1 + (min(m, n) + 1) * max(0, d)
    # With no rows there are no denominators, regardless of RHS width.
    if m and b.base_ring() == F:
        # Clearing each RHS column's denominators adds at most the sum
        # of their degrees and the largest numerator degree.
        width += max((sum(int(row[j].denominator().degree()) for row in rhs)
                      + max((max(0, int(row[j].numerator().degree())) for row in rhs), default=0)
                      for j in range(k)), default=0)
    _admit_size(R.base_ring(), m, n + k, 4 * width)
    _ff_poly_work(m * (n + k) * min(m, n) * width ** 2)
    aug = [[F(x) for x in itertools.chain(row, br)] for row, br in zip(A._rows, rhs)]
    rows, pivots, _ = _echelon(aug, F, n + k, lim=n)
    if any(any(row[n:]) for row in rows[len(pivots):]):
        raise ValueError("matrix equation has no solutions")
    zero = F.zero()
    out = [[zero] * k for _ in range(n)]
    for i, j in enumerate(pivots):
        out[j] = rows[i][n:]
    if vector_rhs:
        return FFVector(F, [row[0] for row in out])
    return FFMatrix(F, out, k)


def _mpoly_echelon(A, fraction=False):
    """Gauss-Jordan with unit pivots, or over the fraction field for rref."""
    import _limits
    from _sage_matrix import _check_allocation, _allocation_allowance
    R = A._base
    m, n = A.dimensions()
    _admit_size(R, m, n, 2)
    available = _limits.finalize()["poly.work"]

    def admit(work):
        if work > available:
            raise NotImplementedError("multivariate echelon form exceeds the poly.work budget")

    work = m * n * min(m, n)
    admit(work)
    terms = sum(len(x._d) for row in A._rows for x in row)
    term_bytes = 512 + 32 * R._n
    allowance = _allocation_allowance()
    _check_allocation("Multivariate echelon form", terms * term_bytes, allowance, "one matrix")
    if fraction:
        # The reduced entries are ratios of minors. Bound the number of
        # monomials of their total degree in the variables actually used.
        degree = min(m, n) * max((int(x.degree()) for row in A._rows for x in row), default=0)
        active = {i for row in A._rows for x in row for e in x._d for i, a in enumerate(e) if a}
        width = 1
        for k in range(1, len(active) + 1):
            width = width * (degree + k) // k
            _check_allocation("Multivariate row reduction", 4 * m * n * width * term_bytes, allowance, "one matrix")
        admit(work * width ** 2 * R._n)
        return _fraction_rref(A)
    rows = [list(row) for row in A._rows]
    r = 0
    for c in range(n):
        if r == m:
            break
        p = next((i for i in range(r, m) if rows[i][c] and rows[i][c].is_constant()), None)
        if p is None:
            continue
        rows[r], rows[p] = rows[p], rows[r]
        pivot = rows[r]
        # Scale from the pivot on. A skipped nonunit column stays in
        # place, but participates in subsequent row additions.
        inv = _F(1) / _F(pivot[c].constant_coefficient())
        pivot_terms = sum(len(x._d) for x in pivot)
        work += pivot_terms * R._n
        admit(work)
        pivot[c:] = [x * inv for x in pivot[c:]]
        for i, row in enumerate(rows):
            if i == r or not row[c]:
                continue
            f = row[c]
            products = len(f._d) * pivot_terms
            work += products * R._n
            admit(work)
            _check_allocation("Multivariate row elimination", (terms + products) * term_bytes, allowance, "one matrix")
            rows[i] = [x - f * y for x, y in zip(row, pivot)]
            terms += sum(len(x._d) for x in rows[i]) - sum(len(x._d) for x in row)
        r += 1
    result = FFMatrix(R, rows, n)
    result._subdiv = A._subdiv
    result.set_immutable()
    return result


def _fraction_rref(A):
    F = A._base.fraction_field()
    rows = [[F(x) for x in row] for row in A._rows]
    if rows:
        rows, _, _ = _echelon(rows, F, A.ncols())
    result = FFMatrix(F, rows, A.ncols())
    result._subdiv = A._subdiv
    result.set_immutable()
    return result


def _poly_rref(A):
    """FFMatrix.rref over GF(p)[x] or QQ[x, y, ...]."""
    if _qq_mpoly(A._base):
        return _mpoly_echelon(A, fraction=True)
    m, n = A.dimensions()
    d = max((int(x.degree()) for row in A._rows for x in row), default=0)
    width = 1 + min(m, n) * max(0, d)
    _admit_size(A._base.base_ring(), m, n, 4 * width)
    _ff_poly_work(m * n * min(m, n) * width ** 2)
    return _fraction_rref(A)


def _poly_det(A):
    """The determinant over GF(p)[x] or QQ[x, y, ...], without divisions
    (Samuelson and Berkowitz: the characteristic polynomials of the leading
    principal submatrices), its work counted by the terms multiplied."""
    import _limits
    R, n = A._base, A.nrows()
    mp = _qq_mpoly(R)
    available = _limits.finalize()["poly.work"] if mp else None
    zero, work = R.zero(), 0

    def dot(u, v):
        nonlocal work
        s = zero
        for a, b in zip(u, v):
            if a and b:
                work += len(a._d) * len(b._d) * R._n if mp else (int(a.degree()) + 1) * (int(b.degree()) + 1)
                if not mp:
                    _ff_poly_work(work)
                elif work > available:
                    raise NotImplementedError("a multivariate determinant exceeds the poly.work budget")
                s = s + a * b
        return s
    rows = A._rows
    c = [R.one()]  # (of the leading k x k submatrix, from the leading coefficient down)
    for k in range(n):
        row, col = rows[k][:k], [rows[i][k] for i in range(k)]
        q = [R.one(), -rows[k][k]]
        for j in range(k):
            q.append(-dot(row, col))
            if j < k - 1:
                col = [dot(rows[i][:k], col) for i in range(k)]
        c = [dot([q[i - j] for j in range(max(0, i - k - 1), min(i, k) + 1)], c[max(0, i - k - 1):min(i, k) + 1]) for i in range(k + 2)]
    return -c[n] if n % 2 else c[n]


def _random_poly_matrix(S, args, kwds):
    """FFMatrixSpace.random_element over GF(p)[x]."""
    degree = kwds.pop("degree", (-1, 2))
    density = kwds.pop("density", None)
    if isinstance(degree, (tuple, list)):
        if len(degree) != 2:
            raise ValueError("degree must be an integer or a pair of integers")
        low, high = degree
    else:
        low = high = degree
    if not isinstance(low, int) or not isinstance(high, int):
        raise TypeError("degree bounds must be integers")
    low, high = int(low), int(high)
    if high < -1 or low > high:
        raise ValueError("invalid polynomial degree range")
    if density is not None and high >= 0:
        low = max(0, low)
    if args or kwds:
        raise NotImplementedError("unsupported polynomial matrix randomization options")
    R, m, n = S._base, S._nrows, S._ncols
    _admit_size(R, m, n)
    _admit_size(R.base_ring(), m, n, high + 1)
    _ff_poly_work(m * n * max(1, high + 1))

    def entry():
        if density is not None and _random.random() >= density:
            return R.zero()
        if low < 0:
            return R.random_element(high)
        # Uniform coefficients conditional on a nonzero high part.
        K = R.base_ring()
        if low == high:
            top = [_random.randrange(1, int(K.order()))]
        else:
            top = [K.random_element() for _ in range(high - low + 1)]
            while not any(top):
                top = [K.random_element() for _ in range(high - low + 1)]
        return R([K.random_element() for _ in range(low)] + top)
    return FFMatrix(R, [[entry() for j in range(n)] for i in range(m)], n, S._sparse)


class _SparseRow:
    """Fixed-width row storing only nonzero entries, with list-style indexing."""

    __slots__ = ("_values", "_zero", "_indices")

    def __init__(self, base, row):
        self._indices = range(len(row))
        self._zero = base.zero()
        self._values = {j: x for j, x in enumerate(map(base, row)) if x}

    def __len__(self):
        return len(self._indices)

    def __iter__(self):
        return (self._values.get(j, self._zero) for j in self._indices)

    def __getitem__(self, j):
        if isinstance(j, slice):
            return [self[i] for i in self._indices[j]]
        return self._values.get(self._indices[j], self._zero)

    def __setitem__(self, j, x):
        j = self._indices[j]
        if x:
            self._values[j] = x
        else:
            self._values.pop(j, None)

    def __add__(self, other):
        return list(self) + list(other)

    def __radd__(self, other):
        return list(other) + list(self)
