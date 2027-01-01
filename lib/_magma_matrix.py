"""Magma matrix constructors, block operations and linear algebra, loaded on first use."""

from _magma import (Determinant, MRange, MSeq, MagmaError, _COLLECT_MAX, _FF_POWERS_MAX, _Fraction, _MFFMat,
                    _MFFMatSpace, _MFFVec, _MFFVecSpace, _MFinField, _MMatrix, _MModMat, _MSubspace, _MVector, _MVectorSpace, _NOVAL, _QQ,
                    _ZZ, _arg_error, _bad_types, _base_ring, _coefficient_ring, _collect_refusal, _coords_denominator,
                    _ff_into, _ffm_elim, _ffsub, _ffwrap, _heap_admit, _infer_from, _int, _is_ff, _is_ring, _itertools, _math, _matrix_admit,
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


def HorizontalJoin(A, B):
    return _blocks("HorizontalJoin", 1, 2, [A, B])


def VerticalJoin(A, B):
    return _blocks("VerticalJoin", 2, 1, [A, B])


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
    if not _int(k) or not 1 <= k <= min(m, n):
        raise MagmaError("Minors of this size is not supported yet", "'Minors'")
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


def _one_row(A):
    """A vector as the matrix of its one row."""
    if isinstance(A, _MVector):
        return _matrix_rows(A._base, [list(A)], len(A))
    if isinstance(A, _MFFVec):
        return _matrix_rows(A.F, [list(A.v)], len(A.v))
    return A


def NullspaceMatrix(A, name="NullspaceMatrix"):
    """A basis of the solutions of v * A = 0, one in each row. Magma has a
    second name for it, KernelMatrix."""
    A = _one_row(A)
    base, M = _matrix_data(name, A)
    m = M.nrows()
    _matrix_shape(name, m, m)
    if isinstance(base, _MFinField):
        _ffm_elim(A, name)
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


def Saturation(A):
    """A basis of the integer vectors in the rational row space of A.

    Rows that are such a basis once each is divided by its content are
    returned in A's order and with A's signs, as Magma 2.18-5 does (129 of
    129 matrices). For other matrices only the lattice is determined:
    the rows are its Hermite form."""
    A = _one_row(A)
    if isinstance(A, _MFFMat) or A._base not in (_sa.ZZ, _sa.QQ):
        raise MagmaError("The entries must be integers or rational numbers", "'Saturation'")
    M = A
    m, n = M.nrows(), M.ncols()
    _matrix_shape("Saturation", m, n)
    _matrix_shape("Saturation", n, n)
    rows = []
    for row in M._rows:
        d = _coords_denominator(_Fraction(x) for x in row)
        row = [int(d * x) for x in row]
        c = _math.gcd(*row)
        if c:
            rows.append([x // c for x in row])
    if not rows:
        return _matrix_rows(_sa.ZZ, [], n)
    if m == 1:
        return _matrix_rows(_sa.ZZ, rows, n)
    # The vectors orthogonal to all that is orthogonal to the rows.
    K = _matrix_rows(_sa.ZZ, rows, n).transpose().left_kernel().basis_matrix()
    if K.nrows():
        S = K.transpose().left_kernel().basis_matrix()
    else:
        S = IdentityMatrix(_ZZ, n)
    from _sagebrush_lib import nf
    H = nf.hermite_form(S._rows)
    if len(rows) == m == len(H) and nf.hermite_form(rows) == H:
        return _matrix_rows(_sa.ZZ, rows, n)
    return _matrix_rows(_sa.ZZ, H, n)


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


# ------------------------------------------------------------------ a matrix over another ring

def rows_of(name, A):
    """The base ring, the rows and the number of columns of a matrix, or of a vector as a matrix of one row."""
    if isinstance(A, _MVector):
        base, rows, n = A._base, [list(A)], len(A)
    elif isinstance(A, _MFFVec):
        return A.F, [list(A.v)], len(A.v)
    else:
        base, M = _matrix_data(name, A)
        rows, n = M._rows, A.ncols()
        if base is not _sa.ZZ and base is not _sa.QQ:
            return base, rows, n
    if base not in (_sa.ZZ, _sa.QQ) or any(not isinstance(x, (int, _Fraction)) for r in rows for x in r):
        raise MagmaError("%s of a matrix over this ring is not supported yet" % name, "'%s'" % name)
    return base, rows, n


def made(base, rows, n, module=False):
    """The matrix of n columns with these rows, their entries in base; a square one in the module of matrices instead
    of the algebra if module."""
    if isinstance(base, _MFinField):
        return _MFFMat(base, _sffmat.FFMatrix(base.K, rows, n), module)
    return (_MModMat if module and len(rows) == n else _MMatrix)(base, rows, n)


def change_ring(name, A, R, module=False):
    """The matrix A with its entries in R, the integers, the rationals or a finite field: an integer or a fraction by
    its value, or modulo the characteristic; a prime field's element as its least nonnegative lift into the integers,
    and not into the rationals; between two finite fields as R!x.  Magma's error if an entry doesn't go."""
    if not (R is _ZZ or R is _QQ or isinstance(R, _MFinField)):
        raise MagmaError("%s of a matrix into this ring is not supported yet" % name, "'%s'" % name)
    if isinstance(R, _MFinField) and R.n > 1 and R.q > _FF_POWERS_MAX:
        raise MagmaError("%s into a finite field of more than %d elements, not a prime field, is not supported yet" % (name, _FF_POWERS_MAX), "'%s'" % name)
    base, rows, n = rows_of(name, A)
    if len(rows) * n >= 4096:
        _heap_admit(64 * len(rows) * n, "%s of a matrix of %d entries" % (name, len(rows) * n))
    paid = [_ffsub.WORK]
    if isinstance(base, _MFinField):
        if R is base:
            into = lambda x: x
        elif R is _ZZ:
            into = _ffsub.prime_value
        elif R is _QQ:
            into = lambda x: None
        else:
            into = lambda x: _ff_into(R, x, paid, "'%s'" % name)
    elif R is _ZZ:
        into = lambda x: int(x) if x.denominator == 1 else None
    elif R is _QQ:
        into = _qelt
    else:
        into = lambda x: _ff_into(R, x)
    out = [[into(x) for x in r] for r in rows]
    if any(x is None for r in out for x in r):
        raise _arg_error(name, "Cannot coerce element from source coefficent ring into the destination coefficient ring")
    return made(R if isinstance(R, _MFinField) else _vector_base(R), out, n, module)


def matrix_from(args):
    """Matrix(A) and Matrix(R, A), A a matrix, or a vector, which is a matrix of one row: always the matrix algebra's
    when square."""
    if len(args) == 1:
        return made(*rows_of("Matrix", args[0]))
    if not _is_ring(args[0]):
        raise _bad_types("Matrix", args)
    return change_ring("Matrix", args[1], args[0])


def change_ring_of(A, R):
    """ChangeRing(A, R): a vector stays one, a matrix of a module of matrices stays in one."""
    M = change_ring("ChangeRing", A, R, isinstance(A, _MModMat) or isinstance(A, _MFFMat) and A.mod)
    if isinstance(A, (_MVector, _MFFVec)):
        return _MFFVec(M.F, M.M._rows[0]) if isinstance(M, _MFFMat) else _MVector(M._rows[0], M._base)
    return M
