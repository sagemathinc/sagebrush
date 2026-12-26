"""Magma matrix constructors, block operations and linear algebra, loaded on first use."""

import _magma as _m
from _magma import (Determinant, MRange, MSeq, MagmaError, _COLLECT_MAX, _FF_POWERS_MAX, _Fraction, _MFFMat,
                    _MFFMatSpace, _MFFVecSpace, _MFinField, _MMatrix, _MSubspace, _MVectorSpace, _NOVAL, _QQ,
                    _ZZ, _arg_error, _base_ring, _coefficient_ring, _collect_refusal, _coords_denominator,
                    _ffm_elim, _ffsub, _ffwrap, _infer_from, _int, _is_ff, _itertools, _math, _matrix_admit,
                    _matrix_coerce, _matrix_scalar, _matrix_space_data, _multi, _qelt, _sa, _sffmat, _smat,
                    _vector_base)


def _submatrix(A, i, j, p, q):
    """The p by q submatrix of A whose top left entry is A[i][j]."""
    base, M = _matrix_data("Submatrix", A)
    m, n = A.nrows(), A.ncols()
    for k, (v, lo, hi) in enumerate([(i, 1, m + 1), (j, 1, n + 1)], 2):
        if not lo <= v <= hi:
            raise _arg_error("Submatrix", "Argument %d (%d) should be in the range [%d .. %d]" % (k, v, lo, hi))
    for k, (v, hi) in enumerate([(p, m - i + 1), (q, n - j + 1)], 4):
        if not 0 <= v <= hi:
            raise _arg_error("Submatrix", "Argument %d (%d) should be in the range [0 .. %d]" % (k, v, hi))
    if p == 0 or q == 0:
        raise MagmaError("Submatrix with no rows or no columns is not supported yet", "'Submatrix'")
    return _matrix_rows(base, [r[j - 1:j - 1 + q] for r in M._rows[i - 1:i - 1 + p]], q)


def _matrix_shape(name, m, n):
    # Check the axes too, even when the other one is zero. A matrix
    # algebra must admit its scalar matrices before M!c can allocate one.
    if not (_int(m) and _int(n)) or min(m, n) < 0:
        raise MagmaError("%s with these dimensions is not supported yet" % name, "'%s'" % name)
    if max(m, n, m * n) > _COLLECT_MAX:
        raise _collect_refusal()


def _matrix_parent(name, R, m, n):
    _matrix_shape(name, m, n)
    if R is _ZZ or R is _QQ:
        return _smat.MatrixSpace_(_vector_base(R), m, n)
    if isinstance(R, _MFinField) and m and n and (R.n == 1 or R.q <= _FF_POWERS_MAX):
        return _MFFMatSpace(R, m, n)
    raise MagmaError("%s over this ring with these dimensions is not supported yet" % name, "'%s'" % name)


def MatrixRing(R, n):
    return _matrix_parent("MatrixRing", R, n, n)


def MatrixAlgebra(R, n):
    return _matrix_parent("MatrixAlgebra", R, n, n)


def IdentityMatrix(R, n=None):
    if n is None:
        R, n = _ZZ, R
    return _matrix_coerce(_matrix_parent("IdentityMatrix", R, n, n), 1)


def ScalarMatrix(R, n, c=None):
    if c is None:
        n, c = R, n
        R = _ffwrap(c.parent()) if _is_ff(c) else _infer_from([c])
    S = _matrix_parent("ScalarMatrix", R, n, n)
    c = _matrix_scalar(_matrix_space_data(S)[0], n, n, c, where="'ScalarMatrix'")
    if c is None:
        raise MagmaError("ScalarMatrix with this scalar is not supported yet", "'ScalarMatrix'")
    return _matrix_coerce(S, c)


def _matrix_rows(base, rows, n):
    if isinstance(base, _MFinField):
        return _MFFMat(base, _sffmat.FFMatrix(base.K, rows, n))
    return _MMatrix(base, rows, n)


def ZeroMatrix(R, m=None, n=None):
    if _int(R) and n is None:
        R, m, n = _ZZ, R, m if m is not None else R
    elif n is None:
        n = m
    base, m, n = _matrix_space_data(_matrix_parent("ZeroMatrix", R, m, n))
    return _matrix_rows(base, [[0] * n for _ in range(m)], n)


def DiagonalMatrix(R, Q=None):
    if Q is None:
        Q, R = R, None
    if not isinstance(Q, (MSeq, MRange)):
        raise MagmaError("DiagonalMatrix of this argument is not supported yet", "'DiagonalMatrix'")
    n = Q.size() if isinstance(Q, MRange) else len(Q)
    _matrix_shape("DiagonalMatrix", n, n)
    if R is None:
        R = _coefficient_ring(Q)
    base, _, _ = _matrix_space_data(_matrix_parent("DiagonalMatrix", R, n, n))
    paid = [_ffsub.WORK]
    diagonal = [_matrix_scalar(base, n, n, x, paid, "'DiagonalMatrix'") for x in Q]
    if any(x is None for x in diagonal):
        raise MagmaError("DiagonalMatrix with these entries is not supported yet", "'DiagonalMatrix'")
    rows = [[0] * n for _ in range(n)]
    for i, x in enumerate(diagonal):
        rows[i][i] = x
    return _matrix_rows(base, rows, n)


def _matrix_data(name, A):
    if isinstance(A, _MFFMat):
        return A.F, A.M
    if isinstance(A, _smat.Matrix) and A._base in (_sa.ZZ, _sa.QQ):
        return A._base, A
    raise MagmaError("%s with this argument is not supported yet" % name, "'%s'" % name)


def _same_base(name, base, A):
    ring, M = _matrix_data(name, A)
    if ring is not base:
        raise MagmaError("%s over different rings is not supported yet" % name, "'%s'" % name)
    return M


def _blocks(name, m, n, blocks):
    if not (_int(m) and _int(n) and m > 0 and n > 0 and isinstance(blocks, list) and len(blocks) == m * n):
        raise MagmaError("%s with these blocks is not supported yet" % name, "'%s'" % name)
    base, _ = _matrix_data(name, blocks[0])
    mats = [_same_base(name, base, A) for A in blocks]
    heights = [A.nrows() for A in mats[::n]]
    widths = [A.ncols() for A in mats[:n]]
    for k, A in enumerate(mats):
        if A.nrows() != heights[k // n] or A.ncols() != widths[k % n]:
            raise MagmaError("%s with incompatible block sizes is not supported yet" % name, "'%s'" % name)
    width = sum(widths)
    _matrix_shape(name, sum(heights), width)
    rows = []
    for i, h in enumerate(heights):
        strip = mats[i * n:(i + 1) * n]
        for j in range(h):
            rows.append([x for A in strip for x in A._rows[j]])
    return _matrix_rows(base, rows, width)


def BlockMatrix(m, n, Q):
    return _blocks("BlockMatrix", m, n, Q)


def join(name, args):
    """HorizontalJoin or VerticalJoin of two matrices, or of a sequence or tuple of them."""
    mats = list(args[0]) if len(args) == 1 and isinstance(args[0], (MSeq, _m.MTuple)) else list(args)
    if not mats:
        raise _arg_error(name, "Illegal null sequence") if args else _m._bad_types(name, args)
    if len(args) > 2 or len(args) == 1 and mats[0] is args[0] or not all(isinstance(A, (_smat.Matrix, _MFFMat)) for A in mats):
        raise _m._bad_types(name, args)
    across = name == "HorizontalJoin"
    base, first = _matrix_data(name, mats[0])
    data = [_matrix_data(name, A) for A in mats]
    if any(b is not base for b, _ in data):
        raise _arg_error(name, "Arguments have incompatible coefficient rings")
    if any((M.nrows() if across else M.ncols()) != (first.nrows() if across else first.ncols()) for _, M in data):
        raise _arg_error(name, "Matrices have incompatible numbers of " + ("rows" if across else "columns"))
    if across:
        n = sum(M.ncols() for _, M in data)
        rows = [[x for _, M in data for x in M._rows[i]] for i in range(first.nrows())]
    else:
        n = first.ncols()
        rows = [list(r) for _, M in data for r in M._rows]
    _matrix_shape(name, first.nrows() if across else len(rows), n)
    return _matrix_rows(base, rows, n)


def DirectSum(A, B):
    base, M = _matrix_data("DirectSum", A)
    N = _same_base("DirectSum", base, B)
    n, q = M.ncols(), N.ncols()
    _matrix_shape("DirectSum", M.nrows() + N.nrows(), n + q)
    rows = [list(r) + [0] * q for r in M._rows] + [[0] * n + list(r) for r in N._rows]
    return _matrix_rows(base, rows, n + q)


def InsertBlock(A, B, i, j):
    base, M = _matrix_data("InsertBlock", A)
    N = _same_base("InsertBlock", base, B)
    if not (_int(i) and _int(j) and 1 <= i <= M.nrows() - N.nrows() + 1 and 1 <= j <= M.ncols() - N.ncols() + 1):
        raise MagmaError("InsertBlock outside the matrix is not supported yet", "'InsertBlock'")
    rows = [list(r) for r in M._rows]
    for k, row in enumerate(N._rows):
        rows[i - 1 + k][j - 1:j - 1 + N.ncols()] = row
    return _matrix_rows(base, rows, M.ncols())


def IsSymmetric(A):
    _, M = _matrix_data("IsSymmetric", A)
    if M.nrows() != M.ncols():
        raise _arg_error("IsSymmetric", "Argument 1 is not square")
    return M.is_symmetric()


def _minor(base, M, rows, cols):
    if len(rows) == 1:
        d = M._rows[rows[0]][cols[0]]
    else:
        d = Determinant(_matrix_rows(base, [[M._rows[i][j] for j in cols] for i in rows], len(cols)))
    return _qelt(d) if base is _sa.QQ else d


def Minors(A, k):
    """The k by k minors in Magma 2.18-5's order: the last columns first, and
    for each choice of columns the last rows first."""
    base, M = _matrix_data("Minors", A)
    m, n = M.nrows(), M.ncols()
    if not _int(k):
        raise _bad_types("Minors", (A, k))
    if k < 0:
        raise _arg_error("Minors", "Minor dimension must be non-negative")
    if k == 0 or k > min(m, n):
        ring = _base_ring("BaseRing", A)
        return MSeq([_m._coerce(ring, 1)] if k == 0 else [], ring)
    count = _math.comb(m, k) * _math.comb(n, k)
    if count > _COLLECT_MAX:
        raise _collect_refusal()
    _matrix_admit(count * k ** 3, base, "Minors", "'Minors'")
    choices = [list(_itertools.combinations(range(d), k))[::-1] for d in (m, n)]
    return MSeq((_minor(base, M, rows, cols) for cols in choices[1] for rows in choices[0]), _base_ring("BaseRing", A))


def Adjoint(A):
    base, M = _matrix_data("Adjoint", A)
    n = M.nrows()
    if not n or n != M.ncols():
        raise MagmaError("Adjoint of an empty or nonsquare matrix is not supported yet", "'Adjoint'")
    finite = isinstance(base, _MFinField)
    _matrix_admit(n ** 4 if finite else n ** 3, base, "Adjoint", "'Adjoint'")
    if finite:
        return _MFFMat(base, M.adjugate())
    if n == 1:
        return _matrix_rows(base, [[1]], 1)
    d = M.det()
    if d:
        return _matrix_rows(base, [[d * x for x in row] for row in M.inverse()._rows], n)
    # Over Q the kernel routine gives integer vectors, also for a Z input.
    # With nullity above one every (n-1)-minor vanishes. Otherwise the
    # columns and rows of the adjoint lie on the two kernel lines, so one
    # signed minor at a nonzero entry of v w^T fixes the entire scale.
    from _sagebrush_lib import linalg
    right = linalg.kernel(M._rows)
    if len(right) > 1:
        return _matrix_rows(base, [[0] * n for _ in range(n)], n)
    v, = right
    w, = linalg.kernel(M.transpose()._rows)
    i = next(i for i, x in enumerate(v) if x)
    j = next(j for j, y in enumerate(w) if y)
    rows = [r for r in range(n) if r != j]
    cols = [s for s in range(n) if s != i]
    c = (-1) ** (i + j) * _Fraction(_minor(base, M, rows, cols)) / (v[i] * w[j])
    return _matrix_rows(base, [[c * x * y for y in w] for x in v], n)


def NullspaceMatrix(A):
    base, M = _matrix_data("NullspaceMatrix", A)
    m = M.nrows()
    _matrix_shape("NullspaceMatrix", m, m)
    if isinstance(base, _MFinField):
        _ffm_elim(A, "NullspaceMatrix")
    B = M.left_kernel().basis_matrix()
    rows = B._rows
    if base is _sa.QQ:
        # Magma 2.18-5 gives [2 -1] here where Kernel's echelon
        # basis has [1 -1/2]. Clear denominators one row at a time.
        rows = []
        for row in B._rows:
            d = _coords_denominator(_Fraction(x) for x in row)
            rows.append([d * x for x in row])
    return _matrix_rows(base, rows, m)


def IsConsistent(A, B):
    """Solve X A = B. The third return value is the left kernel of A."""
    base, M = _matrix_data("IsConsistent", A)
    N = _same_base("IsConsistent", base, B)
    m, n, r = M.nrows(), M.ncols(), N.nrows()
    if n != N.ncols() or not min(m, n, r):
        raise MagmaError("IsConsistent with these dimensions is not supported yet", "'IsConsistent'")
    _matrix_shape("IsConsistent", r, m)
    _matrix_shape("IsConsistent", n, m + r)
    if isinstance(base, _MFinField):
        _matrix_admit(n * (m + r) * min(m, n), base, "IsConsistent", "'IsConsistent'")
    try:
        X = M.solve_left(N)
    except ValueError as e:
        if str(e) == "matrix equation has no solutions":
            return _multi([False, _NOVAL, _NOVAL])
        raise MagmaError("IsConsistent for this system is not supported yet", "'IsConsistent'")
    unique = M.rank() == m
    if base is _sa.ZZ and any(_Fraction(x).denominator != 1 for row in X._rows for x in row):
        # A fractional particular solution need not rule out an integral one.
        # Appending B preserves the row lattice exactly when every row belongs.
        from _sagebrush_lib import nf
        if unique or nf.hermite_form(M._rows) != nf.hermite_form(M._rows + N._rows):
            return _multi([False, _NOVAL, _NOVAL])
    if not unique:
        raise MagmaError("IsConsistent with nonunique solutions is not supported yet", "'IsConsistent'")
    # Full row rank already tells us the entire kernel.
    V = _MFFVecSpace(base, m) if isinstance(base, _MFinField) else _MVectorSpace(base, m)
    return _multi([True, _matrix_rows(base, X._rows, m), _MSubspace(V, [])])


def _square_of(name, A):
    """A, a square matrix over the integers, the rationals or a finite field: Magma's errors for anything else."""
    if isinstance(A, _MFFMat):
        _m._ffm_square(A, name)
        return A
    if not isinstance(A, _smat.Matrix):
        raise _m._bad_types(name, (A,))
    if A.nrows() != A.ncols():
        raise _m._arg_error(name, "Argument 1 is not square")
    if A._base not in (_m._sa.ZZ, _m._sa.QQ):
        raise MagmaError("%s of a matrix over this ring is not supported yet" % name, "'%s'" % name)
    return A


def _over(A, f):
    """The polynomial f of the matrix A in the session's one ring over A's base, as Magma's: in that ring's name."""
    return _m._zq_ring(_m._sp.ZZ if A._base is _m._sa.ZZ else _m._sp.QQ)(f.list())


def characteristic(A):
    A = _square_of("CharacteristicPolynomial", A)
    return _over(A, A.charpoly())


def minimal(A, name="MinimalPolynomial"):
    A = _square_of(name, A)
    if isinstance(A, _MFFMat):
        _m._ffm_elim(A, name)
        R = _m._ffpoly_ring(A.F)
        return _m._MFFPoly(R, R.P(A.M.minpoly()))
    return _over(A, A.minpoly())


def factored(name, A):
    A = _square_of(name, A)
    return _m._first(_m.Factorization(_m.CharacteristicPolynomial(A) if name == "FactoredCharacteristicPolynomial" else minimal(A, name)))


def eigenvalues(A):
    """The set of <eigenvalue, multiplicity>, the eigenvalues in the matrix's own ring."""
    A = _square_of("Eigenvalues", A)
    f = _m.CharacteristicPolynomial(A)
    return _m._set(_m.Roots(f))


def eigenspace(A, e):
    A = _square_of("Eigenspace", A)
    if isinstance(A, _MFFMat):
        e = A.F._magma_coerce(e)
    elif not _m._num(e) or isinstance(e, bool) or A._base is _m._sa.ZZ and not _m._int(e):
        raise MagmaError("Arguments are not compatible\nArgument types given: %s, %s" % (_m._ext_type(A), _m._ext_type(e)), "'Eigenspace'")
    return _m.Kernel(_m._sub(A, _m._mul(e, _m._pow(A, 0))))


def companion(f):
    ff = isinstance(f, _m._MFFPoly)
    if not ff and not _m._zq_poly(f):
        raise _m._bad_types("CompanionMatrix", (f,))
    n = f.p.degree() if ff else f.degree()
    if n < 1:
        raise _m._arg_error("CompanionMatrix", "Argument 1 is not non-constant")
    if _m.LeadingCoefficient(f) != 1:
        raise _m._arg_error("CompanionMatrix", "Argument 1 is not monic")
    c = _m.Coefficients(f)
    zero = c[0] - c[0]
    rows = [zero + (1 if j == i + 1 else 0) for i in range(n - 1) for j in range(n)] + [-x for x in list(c)[:n]]
    return _m.Matrix(_m.BaseRing(_m.Parent(f)), n, n, _m._seq(rows))
