"""Exact matrix predicates and vector operations for Magma mode."""

from _magma import (CharacteristicPolynomial, Determinant, MReal, RealField,
                    _Fraction, _MFFMat, _MFFVec, _MFinField, _MVector,
                    _Fault, _Refusal, _arg_error, _bad_types, _multi, _qelt, _sa)
from _magma_matrix import _matrix_data


def _gap(name, case):
    raise _Refusal("%s %s is not supported yet" % (name, case), "'%s'" % name)


def _square(name, A, *, integers=False):
    if isinstance(A, (int, _Fraction)):
        raise _bad_types(name, (A,))
    base, M = _matrix_data(name, A)
    if base is _sa.ZZ and not integers:
        _gap(name, "outside the rationals and finite fields")
    if M.nrows() != M.ncols():
        if name == "IsDiagonal":
            raise _arg_error(name, "A diagonal matrix must be square", _Fault)
        _gap(name, "for a rectangular matrix")
    if not M.nrows():
        _gap(name, "for an empty matrix")
    return base, M


def _diagonal(rows):
    return all(not x for i, row in enumerate(rows) for j, x in enumerate(row) if i != j)


def _scalar(rows):
    return _diagonal(rows) and all(row[i] == rows[0][0] for i, row in enumerate(rows))


def IsDiagonal(A):
    return _diagonal(_square("IsDiagonal", A, integers=True)[1]._rows)


def IsScalar(A):
    return _scalar(_square("IsScalar", A, integers=True)[1]._rows)


def IsUpperTriangular(A):
    rows = _square("IsUpperTriangular", A, integers=True)[1]._rows
    return all(not row[j] for i, row in enumerate(rows) for j in range(i))


def IsLowerTriangular(A):
    rows = _square("IsLowerTriangular", A, integers=True)[1]._rows
    return all(not row[j] for i, row in enumerate(rows) for j in range(i + 1, len(rows)))


def IsSingular(A):
    _square("IsSingular", A, integers=True)
    return not Determinant(A)


def IsInvertible(A):
    base, M = _square("IsInvertible", A)
    if not Determinant(A):
        return False
    if base is _sa.QQ:
        _gap("IsInvertible", "for an invertible rational matrix")
    return _multi([True, _MFFMat(base, M.inverse(), A.mod)])


def IsUnipotent(A):
    base, M = _square("IsUnipotent", A)
    rows = M._rows
    if _scalar(rows):
        if rows[0][0] != 1:
            return False
        if len(rows) == 1 and isinstance(base, _MFinField):
            return _multi([True, 1])
    else:
        # All n roots must be 1, including multiplicities. This also
        # excludes a factor with no roots in the coefficient field.
        f = CharacteristicPolynomial(A)
        p = f if base is _sa.QQ else f.p
        x = p.parent().gen()
        if p != (x - 1) ** len(rows):
            return False
    _gap("IsUnipotent", "for this unipotent matrix's further return value")


def HasFiniteOrder(A):
    base, _ = _square("HasFiniteOrder", A)
    det = Determinant(A)
    if not det:
        _gap("HasFiniteOrder", "for singular matrices")
    if base is not _sa.QQ:
        return True
    # A rational root of unity is 1 or -1. The converse for matrices
    # fails, even for a single nontrivial unipotent block.
    if abs(det) != 1:
        return False
    _gap("HasFiniteOrder", "for rational matrices of determinant 1 or -1")


def IsPositiveDefinite(A):
    base, M = _square("IsPositiveDefinite", A)
    if base is not _sa.QQ:
        _gap("IsPositiveDefinite", "outside the rationals")
    if not M.is_symmetric():
        raise _arg_error("IsPositiveDefinite", "A symmetric matrix is required", _Fault)
    # Test the pivots of successive Schur complements in exact arithmetic.
    rows = [[_Fraction(x) for x in row] for row in M._rows]
    n = len(rows)
    for k in range(n):
        pivot = rows[k][k]
        if pivot <= 0:
            return False
        for i in range(k + 1, n):
            scale = rows[i][k] / pivot
            for j in range(k + 1, n):
                rows[i][j] -= scale * rows[k][j]
    _gap("IsPositiveDefinite", "for a positive definite matrix's return values")


def Density(A):
    base, M = _matrix_data("Density", A)
    if base is not _sa.QQ and not isinstance(base, _MFinField):
        _gap("Density", "outside the rationals and finite fields")
    size = M.nrows() * M.ncols()
    if not size:
        _gap("Density", "for an empty matrix")
    if RealField().prec != 30:
        _gap("Density", "with a changed default real precision")
    count = sum(1 for row in M._rows for x in row if x)
    return MReal.of(_Fraction(count, size))


def Weight(v):
    if isinstance(v, _MFFVec):
        entries = v.v
    elif isinstance(v, _MVector) and v._base is _sa.ZZ:
        entries = v
    else:
        _gap("Weight", "except on integer and finite field vectors")
    return sum(1 for x in entries if x)


def _product(name, v, w, extensions):
    if isinstance(v, _MFFVec) and isinstance(w, _MFFVec) and v.F is w.F:
        if not extensions and v.F.n != 1:
            _gap(name, "over extension fields")
        if len(v.v) == len(w.v) and v.v:
            return sum((x * y for x, y in zip(v.v, w.v)), v.F.K(0))
    elif isinstance(v, _MVector) and isinstance(w, _MVector) and v._base is w._base is _sa.QQ:
        if len(v) == len(w) and v:
            return _qelt(sum((x * y for x, y in zip(v, w)), _Fraction(0)))
    _gap(name, "without two nonempty vectors of equal length over the same supported field")


def DotProduct(v, w):
    return _product("DotProduct", v, w, False)


def _inner_product(v, w):
    return _product("InnerProduct", v, w, True)


HELP = {
    "IsDiagonal": (
        "Test whether the entries off the diagonal vanish.",
        "> IsDiagonal(DiagonalMatrix(Rationals(),[2,3]));\ntrue",
        "Both off-diagonal entries vanish."),
    "IsUpperTriangular": (
        "Test whether all entries below the diagonal vanish.",
        "> IsUpperTriangular(Matrix(GF(5),2,2,[1,2,0,1]));\ntrue",
        "The lower left entry vanishes."),
    "IsLowerTriangular": (
        "Test whether all entries above the diagonal vanish.",
        "> IsLowerTriangular(Matrix(GF(5),2,2,[1,2,0,1]));\nfalse",
        "The upper right entry is nonzero."),
    "IsScalar": (
        "Test whether the matrix is a scalar multiple of the identity.",
        "> IsScalar(DiagonalMatrix(Rationals(),[2,3]));\nfalse",
        "The diagonal entries differ."),
    "IsSingular": (
        "Test whether the determinant is zero.",
        "> IsSingular(Matrix(GF(7),2,2,[2,1,4,2]));\ntrue",
        "The second row is twice the first."),
    "IsInvertible": (
        "Test invertibility and give the inverse on success over finite fields.",
        "> IsInvertible(ZeroMatrix(GF(7),2,2));\nfalse",
        "The kernel contains every vector."),
    "IsUnipotent": (
        "Test whether all roots of the characteristic polynomial are one. A 1 by 1 identity over a finite field also gives 1.",
        "> IsUnipotent(ScalarMatrix(GF(7),3,2));\nfalse",
        "The diagonal entries are 2."),
    "HasFiniteOrder": (
        "Test for finite multiplicative order in the supported cases.",
        "> HasFiniteOrder(Matrix(GF(5),2,2,[1,2,0,1]));\ntrue",
        "The matrix is a unit in a finite group."),
    "IsPositiveDefinite": (
        "Detect failure of positive definiteness for symmetric rational matrices.",
        "> IsPositiveDefinite(Matrix(Rationals(),2,2,[1,3,3,4]));\nfalse",
        "The determinant is negative."),
    "Density": (
        "Return the fraction of nonzero entries as a real number.",
        "> Density(Matrix(GF(5),1,4,[0,5,0,3]));\n0.250000000000000000000000000000",
        "Only the fourth entry is nonzero modulo five."),
    "Weight": (
        "Count the nonzero coordinates of an integer or finite field vector.",
        "> Weight(Matrix(GF(5),1,3,[5,1,4])[1]);\n2",
        "Five reduces to zero."),
    "DotProduct": (
        "Sum the products of corresponding coordinates.",
        "> A := Matrix(GF(7),2,2,[2,3,4,1]); DotProduct(A[1],A[2]);\n4",
        "Eleven is four modulo seven."),
}

AREAS = ["matrices"]
PARAMS = {}
TAKES = {}
