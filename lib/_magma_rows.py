"""Matrices in Magma mode, the everyday intrinsics: rows, products, joins, tests, parts of a matrix, minors and cofactors, a
row assigned.  Loaded on first use.  Each follows its definition (the Handbook of Magma 2.18) and gives the values and
errors of Magma 2.18-5."""

from itertools import combinations as _combinations

import _magma as _m
from _magma import MRange, MSeq, MTuple, MagmaError, _NOVAL, _arg_error, _bad_types, _int, _multi, _sa
from _magma_everyday import _KINDS, _room, _want

_KINDS.update({
    "T": lambda x: isinstance(x, MTuple),
    "M": lambda x: isinstance(x, (_m._MFFMat, _m._smat.Matrix)),
    "V": lambda x: isinstance(x, (_m._MFFVec, _m._MVector)),
})


def _data(name, A):
    from _magma_matrix import _matrix_data
    return _matrix_data(name, A)


def _with_vectors(args):
    """The arguments with every vector as the matrix of its one row."""
    return tuple(_made(x.F, [x.v], len(x.v)) if isinstance(x, _m._MFFVec) else
                 _made(x._base, [list(x)], len(x)) if isinstance(x, _m._MVector) else x for x in args)


def _made(base, rows, n):
    from _magma_matrix import _matrix_rows
    return _matrix_rows(base, rows, n)


def InnerProduct(*args):
    """The sum of the products of the entries: of two vectors, or of two matrices of one shape that isn't square."""
    def bad():
        return _arg_error("InnerProduct", "Arguments are not compatible\nArgument types given: %s, %s" % tuple(map(_m._ext_type, args)))
    if len(args) != 2 or not (all(map(_KINDS["V"], args)) or all(_KINDS["M"](a) and a.nrows() != a.ncols() for a in args)) or \
            _m._type_of(args[0]) != _m._type_of(args[1]):
        raise _bad_types("InnerProduct", args)
    A, B = _with_vectors(args)
    if (A.nrows(), A.ncols()) != (B.nrows(), B.ncols()):
        raise bad()
    (base, M), (other, N) = _data("InnerProduct", A), _data("InnerProduct", B)
    pairs = [(x, y) for r, s in zip(M._rows, N._rows) for x, y in zip(r, s)]
    finite = [F for F in (base, other) if isinstance(F, _m._MFinField)]
    if base is not other:
        if len(finite) == 2 and base.p != other.p:
            raise bad()
        if len(finite) == 1:  # (rationals beside a finite field: read in the field)
            F, out = finite[0], []
            for pair in pairs:
                out.append(tuple(_m._ffm_scalar(F, int(x) if _int(x) else _m._Fraction(x.numerator(), x.denominator()) if isinstance(x, _sa.Rational) else x) for x in pair))
                if None in out[-1]:
                    raise bad()
            pairs = out
    if not pairs:
        raise MagmaError("InnerProduct of vectors of degree 0 is not supported yet", "'InnerProduct'")
    return _m._reduce("+", _m._seq([_m._mul(x, y) for x, y in pairs]))


def Rows(*args):
    _want("Rows", args, "M", "V")
    args = _with_vectors(args)
    A = args[0]
    if not A.nrows():
        return MSeq([], _m._MFFVecSpace(A.F, A.ncols()) if isinstance(A, _m._MFFMat) else None)
    return _m._seq([_m._index(A, i) for i in range(1, A.nrows() + 1)])


def RowSequence(*args):
    _want("RowSequence", args, "M", "V")
    args = _with_vectors(args)
    A = args[0]
    if not A.nrows():
        return MSeq([])
    return _m._seq([_m.Eltseq(_m._index(A, i)) for i in range(1, A.nrows() + 1)])


def _kronecker_product(name, args):
    given, args = args, _with_vectors(args)
    _want(name, given, "MM", "MV", "VM", "VV")
    from _magma_matrix import _matrix_shape
    (base, M), (other, N) = (_data(name, A) for A in args)
    if base is not other:
        raise _arg_error(name, "Arguments have incompatible coefficient rings")
    n = M.ncols() * N.ncols()
    _matrix_shape(name, M.nrows() * N.nrows(), n)
    return _made(base, [[x * y for x in r for y in s] for r in M._rows for s in N._rows], n)


def KroneckerProduct(*args):
    return _kronecker_product("KroneckerProduct", args)


def TensorProduct(*args):
    T = _kronecker_product("TensorProduct", args)
    return _m._index(T, 1) if all(map(_KINDS["V"], args)) else T  # (of two vectors: a vector)


def _blocks(name, args):
    """The matrices that DiagonalJoin, HorizontalJoin or VerticalJoin puts together: two, or a sequence or tuple of them."""
    if not (len(args) == 2 or len(args) == 1 and (_KINDS["S"](args[0]) or _KINDS["T"](args[0]))):
        raise _bad_types(name, args)
    one = len(args) == 1
    tup = one and _KINDS["T"](args[0])
    if one and not len(args[0]):
        raise _arg_error(name, "Argument 1 is not non-empty" if tup else "Illegal null sequence")
    if one and not tup and not (_KINDS["M"](args[0][0]) or _KINDS["V"](args[0][0])):
        raise _bad_types(name, args)
    mats = _with_vectors(args[0] if one else args)
    for k, A in enumerate(mats, 1):
        if not _KINDS["M"](A):
            raise _arg_error(name, "Entry %d is not a matrix" % k) if tup else _bad_types(name, args)
    data = [_data(name, A) for A in mats]
    if any(b is not data[0][0] for b, _ in data):
        raise _arg_error(name, "Elements of tuple have incompatible base rings" if tup else "Arguments have incompatible coefficient rings")
    return data


def DiagonalJoin(*args):
    from _magma_matrix import _matrix_shape
    data = _blocks("DiagonalJoin", args)
    n = sum(M.ncols() for _, M in data)
    _matrix_shape("DiagonalJoin", sum(M.nrows() for _, M in data), n)
    rows, at = [], 0
    for _, M in data:
        rows += [[0] * at + list(r) + [0] * (n - at - M.ncols()) for r in M._rows]
        at += M.ncols()
    return _made(data[0][0], rows, n)


def join(name, args):
    """HorizontalJoin or VerticalJoin of two matrices, or of a sequence or tuple of them."""
    from _magma_matrix import _matrix_shape
    data, across = _blocks(name, args), name == "HorizontalJoin"
    base, first = data[0]
    if any((M.nrows() if across else M.ncols()) != (first.nrows() if across else first.ncols()) for _, M in data):
        raise _arg_error(name, "Matrices have incompatible numbers of " + ("rows" if across else "columns"))
    if across:
        n = sum(M.ncols() for _, M in data)
        rows = [[x for _, M in data for x in M._rows[i]] for i in range(first.nrows())]
    else:
        n = first.ncols()
        rows = [list(r) for _, M in data for r in M._rows]
    _matrix_shape(name, first.nrows() if across else len(rows), n)
    return _made(base, rows, n)


def IsInvertible(*args):
    if len(args) == 1 and _int(args[0]):
        n = args[0]
        return _multi([True, n]) if n in (1, -1) else _multi([False, _NOVAL])
    if len(args) == 1 and (_KINDS["q"](args[0]) or _KINDS["r"](args[0]) or _m._is_ff(args[0])):
        return _multi([True, _m._pow(args[0], -1)]) if args[0] != 0 else _multi([False, _NOVAL])
    if len(args) == 1 and isinstance(args[0], _m._MResElt):
        return _multi([True, _m._pow(args[0], -1)]) if _m.IsUnit(args[0]) else _multi([False, _NOVAL])
    if len(args) != 1 or not _KINDS["M"](args[0]) or args[0].nrows() != args[0].ncols():
        raise _bad_types("IsInvertible", args)
    A = args[0]
    d = _m.Determinant(A)
    base, _ = _data("IsInvertible", A)
    if not d or base is _sa.ZZ and d not in (1, -1):
        return _multi([False, _NOVAL])
    return _multi([True, _made(base, _data("IsInvertible", _m._pow(A, -1))[1]._rows, A.ncols())])


def _square(name, args):
    _want(name, args, "M", "V")
    args = _with_vectors(args)
    if args[0].nrows() != args[0].ncols():
        raise _arg_error(name, "Argument 1 is not square")
    return _data(name, args[0])[1]._rows


def IsDiagonal(*args):
    return all(not x for i, r in enumerate(_square("IsDiagonal", args)) for j, x in enumerate(r) if i != j)


def IsScalar(*args):
    rows = _square("IsScalar", args)
    return all(x == rows[0][0] if i == j else not x for i, r in enumerate(rows) for j, x in enumerate(r))


def IsSingular(*args):
    _square("IsSingular", args)
    return not _m.Determinant(_with_vectors(args)[0])


def IsUpperTriangular(*args):
    given, args = args, _with_vectors(args)
    _want("IsUpperTriangular", given, "M", "V")
    return all(not x for i, r in enumerate(_data("IsUpperTriangular", args[0])[1]._rows) for x in r[:i])


def IsLowerTriangular(*args):
    given, args = args, _with_vectors(args)
    _want("IsLowerTriangular", given, "M", "V")
    return all(not x for i, r in enumerate(_data("IsLowerTriangular", args[0])[1]._rows) for x in r[i + 1:])


def NumberOfNonZeroEntries(*args):
    given, args = args, _with_vectors(args)
    _want("NumberOfNonZeroEntries", given, "M", "V")
    return sum(bool(x) for r in _data("NumberOfNonZeroEntries", args[0])[1]._rows for x in r)


# ---- parts of a matrix

def _part(name, columns, args):
    """The first i rows (columns) of a matrix, or k of them from the i-th on."""
    given, args = args, _with_vectors(args)
    _want(name, given, "Mn", "Mnn", "MZ", "Vn", "Vnn", "VZ")
    A, i = args[:2]
    n = A.ncols() if columns else A.nrows()
    if not _int(i):
        ks = list(i)
        for k, x in enumerate(ks, 1):
            if not 1 <= x <= n:
                raise _arg_error(name, "Sequence entry %d (%d) is out of range" % (k, x))
        return submatrix(A, range(1, A.nrows() + 1), ks) if columns else submatrix(A, ks, range(1, A.ncols() + 1))
    if len(args) == 2:
        if not 0 <= i <= n:
            raise _arg_error(name, "Argument 2 (%d) should be in the range [0 .. %d]" % (i, n))
        i, k = 1, i
    else:
        k = args[2]
        if not 1 <= i <= n + 1:
            raise _arg_error(name, "Argument 2 (%d) should be in the range [1 .. %d]" % (i, n + 1))
        if not 0 <= k <= n + 1 - i:
            raise _arg_error(name, "Argument 3 (%d) should be in the range [0 .. %d]" % (k, n + 1 - i))
    return _cut(name, A, columns, i, k)


def _cut(name, A, columns, i, k):
    base, M = _data(name, A)
    if columns:
        return _made(base, [list(r)[i - 1:i - 1 + k] for r in M._rows], k)
    return _made(base, [list(r) for r in M._rows[i - 1:i - 1 + k]], M.ncols())


def RowSubmatrix(*args):
    return _part("RowSubmatrix", False, args)


def ColumnSubmatrix(*args):
    return _part("ColumnSubmatrix", True, args)


def _range(name, columns, args):
    given, args = args, _with_vectors(args)
    _want(name, given, "Mnn", "Vnn")
    A, i, j = args
    n = A.ncols() if columns else A.nrows()
    if not 1 <= i <= n + 1:
        raise _arg_error(name, "Argument 2 (%d) should be in the range [1 .. %d]" % (i, n + 1))
    if not i - 1 <= j <= n:
        raise _arg_error(name, "Argument 3 (%d) should be in the range [%d .. %d]" % (j, i - 1, n))
    return _cut(name, A, columns, i, j - i + 1)


def RowSubmatrixRange(*args):
    return _range("RowSubmatrixRange", False, args)


def ColumnSubmatrixRange(*args):
    return _range("ColumnSubmatrixRange", True, args)


def _places(name, what, ks, n):
    if any(not 1 <= k <= n for k in ks):
        raise _arg_error(name, "%s index out of range" % what)
    return [k - 1 for k in ks]


def submatrix(A, I, J):
    """Submatrix(A, I, J): the rows I and the columns J of A, in this order."""
    base, M = _data("Submatrix", A)
    I, J = _places("Submatrix", "Row", list(I), A.nrows()), _places("Submatrix", "Column", list(J), A.ncols())
    _room("Submatrix", len(I) * len(J))
    rows = M._rows
    return _made(base, [[rows[i][j] for j in J] for i in I] if J else [], len(J))


def SubmatrixRange(*args):
    """The rows i to p and the columns j to q."""
    given, args = args, _with_vectors(args)
    _want("SubmatrixRange", given, "Mnnnn", "Vnnnn")
    A, i, j, p, q = args
    for k, x, lo, hi in ((2, i, 1, A.nrows()), (3, j, 1, A.ncols()), (4, p, i - 1, A.nrows()), (5, q, j - 1, A.ncols())):
        if not lo <= x <= hi:
            raise _arg_error("SubmatrixRange", "Argument %d (%d) should be in the range [%d .. %d]" % (k, x, lo, hi))
    return submatrix(A, range(i, p + 1), range(j, q + 1))


# ---- minors

def _adjoint(name, A):
    if A.nrows() != A.ncols():
        raise _arg_error(name, "Matrix must be square")
    return _data(name, _m.Adjoint(A))


def Cofactor(*args):
    _want("Cofactor", args, "Mnn")
    A, i, j = args
    base, B = _adjoint("Cofactor", A)
    for k, x in ((2, i), (3, j)):
        if not 1 <= x <= A.nrows():
            raise _arg_error("Cofactor", "Argument %d (%d) should be in the range [1 .. %d]" % (k, x, A.nrows()))
    return _m._index(_m._index(_m.Adjoint(A), j), i)


def Cofactors(*args):
    """The k by k minors with their signs, in the order of Minors; without k those of one row and column less than A."""
    _want("Cofactors", args, "M", "Mn")
    A = args[0]
    if len(args) == 1:
        if A.nrows() != A.ncols():
            raise _arg_error("Cofactors", "Matrix must be square")
        if not A.nrows():
            raise _arg_error("Cofactors", "Cannot take cofactors of zero-dimensional matrix")
    k = args[1] if len(args) == 2 else A.nrows() - 1
    if k < 0:
        raise _arg_error("Cofactors", "Minor dimension must be non-negative")
    minors = _m.Minors(A, k)
    odd = [[sum(c) % 2 for c in _combinations(range(n), k)][::-1] for n in (A.nrows(), A.ncols())]
    values = iter(minors)
    return MSeq([-next(values) if i != j else next(values) for j in odd[1] for i in odd[0]], _m.BaseRing(A))


def Minor(*args):
    """The determinant of A without a row and a column, or of the rows I and columns J."""
    _want("Minor", args, "Mnn", "MZZ")
    A, i, j = args
    m, n = A.nrows(), A.ncols()
    if _int(i):
        if m != n:
            raise _arg_error("Minor", "Matrix must be square")
        for k, x in ((2, i), (3, j)):
            if not 1 <= x <= n:
                raise _arg_error("Minor", "Argument %d (%d) should be in the range [1 .. %d]" % (k, x, n))
        I, J = [x for x in range(n) if x != i - 1], [x for x in range(n) if x != j - 1]
    else:
        I, J = list(i), list(j)
        if len(I) != len(J):
            raise _arg_error("Minor", "Submatrix must be square")
        I, J = _places("Minor", "Row", I, m), _places("Minor", "Column", J, n)
    if not I:
        return _m._coerce(_m.BaseRing(A), 1)
    from _magma_matrix import _minor
    base, M = _data("Minor", A)
    return _minor(base, M, I, J)


# ---- assignments, ranges

def with_row(M, i, val, pos):
    """The matrix M with the vector val (or 0) as its row i: A[i] := v."""
    def bad(text):
        return MagmaError(text, ":=", False, pos)
    n = M.nrows()
    if not 1 <= i <= n:
        raise bad("Matrix row index is not in the range [1 .. %d]" % n)
    finite = isinstance(M, _m._MFFMat)
    if _int(val) and val == 0:
        row = [_m._ffm_scalar(M.F, 0) if finite else M._base(0)] * M.ncols()
    elif not isinstance(val, (_m._MVector, _m._MFFVec)):
        raise bad("RHS is not a vector or zero")
    elif isinstance(val, _m._MFFVec) != finite or (val.F is not M.F if finite else val._base is not M._base) or len(_m.Eltseq(val)) != M.ncols():
        raise bad("RHS vector is incompatible with the LHS matrix")
    else:
        row = list(val.v if finite else val)
    rows = [list(r) for r in (M.M if finite else M)._rows]
    rows[i - 1] = row
    if finite:
        return _m._MFFMat(M.F, _m._sffmat.FFMatrix(M.F.K, rows), M.mod)
    return _m._MMatrix(M._base, [[M._base(x) for x in r] for r in rows])


def part_of_range(s, i):
    """S[i] for two ranges, i within 1 .. #S: a range."""
    return MRange(s.a + (i.a - 1) * s.c, s.a + (i.b - 1) * s.c, s.c * i.c)
