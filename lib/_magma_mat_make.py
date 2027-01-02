"""Construct and take apart nonempty matrices in Magma mode."""

from _magma import (BaseRing, Eltseq, MRange, MSeq, MagmaError, _Fault, _MFFMat, _MFFVec,
                    _Fraction, _MModMat, _MVector, _arg_error, _bad_types, _heap_admit, _int, _sa, _sffmat, _smat)
from _magma_matrix import _matrix_data, _matrix_shape, made


def _said_missing(name):
    # A missing overload must pass through a program's try/catch.
    raise MagmaError("%s with these arguments is not supported yet" % name, "'%s'" % name)


def _data(name, A):
    if not isinstance(A, (_smat.Matrix, _MFFMat)):
        _said_missing(name)
    base, M = _matrix_data(name, A)
    if not M.nrows() or not M.ncols():
        raise MagmaError("Empty matrices are not supported yet", "'%s'" % name)
    return base, M


def RemoveRowColumn(A, i, j):
    base, M = _data("RemoveRowColumn", A)
    if not (_int(i) and _int(j)):
        if any(isinstance(k, _Fraction) and k.denominator != 1 for k in (i, j)):
            raise _bad_types("RemoveRowColumn", (A, i, j))
        _said_missing("RemoveRowColumn")
    _position("RemoveRowColumn", 2, i, 1, M.nrows())
    _position("RemoveRowColumn", 3, j, 1, M.ncols())
    if M.nrows() == 1 or M.ncols() == 1:
        raise MagmaError("Removing the last row or column is not supported yet", "'RemoveRowColumn'")
    return made(base, [list(r[:j-1]) + list(r[j:]) for k, r in enumerate(M._rows, 1) if k != i],
                M.ncols() - 1)


def DiagonalJoin(A, B):
    base, left = _data("DiagonalJoin", A)
    other, right = _data("DiagonalJoin", B)
    if base is not other:
        raise MagmaError("DiagonalJoin across different rings is not supported yet", "'DiagonalJoin'")
    n = left.ncols() + right.ncols()
    _matrix_shape("DiagonalJoin", left.nrows() + right.nrows(), n)
    rows = [list(r) + [0] * right.ncols() for r in left._rows]
    rows.extend([0] * left.ncols() + list(r) for r in right._rows)
    return made(base, rows, n)


def Rows(A):
    base, M = _data("Rows", A)
    if isinstance(A, _MFFMat):
        rows = [_MFFVec(base, list(r)) for r in M._rows]
    else:
        rows = [_MVector(r, base) for r in M._rows]
    return MSeq(rows, rows[0]._magma_parent())


def Diagonal(A):
    _, M = _data("Diagonal", A)
    if M.nrows() != M.ncols():
        raise MagmaError("Diagonal on rectangular matrices is not supported yet", "'Diagonal'")
    return MSeq([r[i] for i, r in enumerate(M._rows)], BaseRing(A))


def ElementToSequence(A):
    _data("ElementToSequence", A)
    return Eltseq(A)


def ReverseRows(A):
    base, M = _data("ReverseRows", A)
    module = A.mod if isinstance(A, _MFFMat) else isinstance(A, _MModMat)
    return made(base, [list(r) for r in reversed(M._rows)], M.ncols(), module)


def RowSequence(A):
    _, M = _data("RowSequence", A)
    ring = BaseRing(A)
    return MSeq([MSeq(r, ring) for r in M._rows])


def Row(A, i):
    if isinstance(A, (_smat.Matrix, _MFFMat)) and _int(i):
        raise _bad_types("Row", (A, i))
    _said_missing("Row")


def _position(name, arg, value, low, high):
    if not low <= value <= high:
        raise _arg_error(name, "Argument %d is %d, expected %d through %d" % (arg, value, low, high), _Fault)


def _slice(name, A, start, count, columns):
    base, M = _data(name, A)
    size = M.ncols() if columns else M.nrows()
    if not columns and count is None and isinstance(start, (MSeq, MRange)):
        n = start.size() if isinstance(start, MRange) else len(start)
        if not n or n > size:
            _said_missing(name)
        rows = []
        seen = set()
        for i in start:
            if not _int(i) or i in seen or not 1 <= i <= size:
                _said_missing(name)
            seen.add(i)
            rows.append(list(M._rows[i - 1]))
        return made(base, rows, M.ncols())
    if not _int(start) or (count is not None and not _int(count)):
        args = (A, start) if count is None else (A, start, count)
        if any(isinstance(v, _Fraction) and v.denominator != 1 for v in args[1:]):
            raise _bad_types(name, args)
        _said_missing(name)
    if count is None:
        _position(name, 2, start, 0, size)
        start, count = 1, start
    else:
        if not 1 <= start <= size:
            _said_missing(name)
        _position(name, 3, count, 0, size - start + 1)
    k = start - 1
    if columns:
        return made(base, [row[k:k + count] for row in M._rows], count)
    return made(base, [list(row) for row in M._rows[k:k + count]], M.ncols())


def RowSubmatrix(A, i, n=None):
    return _slice("RowSubmatrix", A, i, n, False)


def ColumnSubmatrix(A, j, n=None):
    return _slice("ColumnSubmatrix", A, j, n, True)


def ExtractBlock(A, i, j, m, n=None):
    base, M = _data("ExtractBlock", A)
    if n is None and all(_int(v) for v in (i, j, m)):
        raise _bad_types("ExtractBlock", (A, i, j, m))
    if not all(_int(v) for v in (i, j, m, n)):
        _said_missing("ExtractBlock")
    _position("ExtractBlock", 2, i, 1, M.nrows() + 1)
    _position("ExtractBlock", 3, j, 1, M.ncols() + 1)
    _position("ExtractBlock", 4, m, 0, M.nrows() - i + 1)
    _position("ExtractBlock", 5, n, 0, M.ncols() - j + 1)
    return made(base, [r[j-1:j-1+n] for r in M._rows[i-1:i-1+m]], n)


def _product(name, A, B):
    base, left = _data(name, A)
    if name == "KroneckerProduct" and _int(B):
        raise _bad_types(name, (A, B))
    other, right = _data(name, B)
    if base is not other:
        if name == "KroneckerProduct" and base is _sa.ZZ and (other is _sa.QQ or isinstance(B, _MFFMat)):
            raise _arg_error(name, "The matrix rings disagree", _Fault)
        _said_missing(name)
    m, n = left.nrows() * right.nrows(), left.ncols() * right.ncols()
    _matrix_shape(name, m, n)
    if isinstance(A, _MFFMat):
        _sffmat._admit_size(base.K, m, n)
    else:
        _heap_admit(64 * m * n, name)
    # Each entry of the left factor scales one copy of the right factor.
    rows = [[x * y for x in a for y in b] for a in left._rows for b in right._rows]
    return made(base, rows, n)


def KroneckerProduct(A, B):
    return _product("KroneckerProduct", A, B)


def TensorProduct(A, B):
    return _product("TensorProduct", A, B)


AREAS = ["matrices"]
PARAMS = {}
# ElementToSequence may have conversions for nonmatrix objects.
TAKES = {"ElementToSequence": {str: {0}, bool: {0}}}

HELP = {
    "RowSubmatrix": ("Take the first i rows, n rows starting at i, or the rows in a list of indices.",
        """> RowSubmatrix(Matrix(3,2,[6,4,7,5,3,8]),[2,1]);\n[7 5]
[6 4]""",
        "Read the second row, then the first."),
    "ColumnSubmatrix": ("Take the first j columns, or take n columns beginning at j.",
        """> ColumnSubmatrix(Matrix(3,2,[6,4,7,5,3,8]),2,1);\n[4]
[5]
[8]""",
        "Read the second entry of each row."),
    "ExtractBlock": ("Take m rows and n columns beginning at entry (i,j), counting from one.",
        """> ExtractBlock(Matrix(3,2,[6,4,7,5,3,8]),2,2,2,1);\n[5]
[8]""",
        "Read the last two entries in column two."),
    "KroneckerProduct": ("Replace each entry of A by that entry times the matrix B.",
        """> KroneckerProduct(Matrix(1,2,[2,3]),Matrix(2,1,[4,5]));\n[ 8 12]
[10 15]""",
        "The two columns are twice and three times the input column."),
    "TensorProduct": ("Replace each entry of A by that entry times the matrix B.",
        """> TensorProduct(Matrix(1,2,[2,3]),Matrix(2,1,[4,5]));\n[ 8 12]
[10 15]""",
        "The two columns are twice and three times the input column."),
    "RemoveRowColumn": ("Delete row i and column j, counting from one.",
        """> RemoveRowColumn(Matrix(2,2,[2,7,4,8]),1,2);\n[4]""",
        "Only row two and column one remain."),
    "DiagonalJoin": ("Place A and B on the block diagonal and fill both other blocks with zeros.",
        """> DiagonalJoin(Matrix(1,1,[3]),Matrix(1,1,[8]));\n[3 0]
[0 8]""",
        "Each block is a single diagonal entry."),
    "Rows": ("Return the rows of A as vectors.",
        """> v := Rows(Matrix(2,2,[2,7,4,8])); v[2];\n(4 8)""",
        "The second vector has the last two entries."),
    "Diagonal": ("List the diagonal entries of a square matrix.",
        """> Diagonal(Matrix(2,2,[2,7,4,8]));\n[ 2, 8 ]""",
        "Take the first and fourth entries."),
    "ElementToSequence": ("List the entries of A in row order.",
        """> ElementToSequence(Matrix(2,2,[2,7,4,8]));\n[ 2, 7, 4, 8 ]""",
        "The list follows the constructor order."),
    "ReverseRows": ("Reverse the order of the rows of A.",
        """> ReverseRows(Matrix(2,2,[2,7,4,8]));\n[4 8]
[2 7]""",
        "The second row moves above the first."),
    "RowSequence": ("Return a sequence of entry sequences, one per row.",
        """> s := RowSequence(Matrix(2,2,[2,7,4,8])); s[1];\n[ 2, 7 ]""",
        "The first sequence contains the first two entries."),
    "Row": ("Row(A,i) rejects a matrix and an integer. Use A[i] for a row vector.",
        """> A := Matrix(2,2,[2,7,4,8]); try Row(A,1); catch e print A[1]; end try;\n(2 7)""",
        "The handler prints the first row by indexing."),
}
