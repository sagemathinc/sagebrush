"""Matrix constructors and exact matrix operations for Magma mode."""

import _magma as _m
from _magma_matrix import _matrix_data, made


def _gap(name, detail):
    raise _m._Refusal("%s %s is not supported yet" % (name, detail), "'%s'" % name)


def RemoveZeroRows(A):
    base, M = _matrix_data("RemoveZeroRows", A)
    rows = [list(row) for row in M._rows if any(row)]
    if not rows:
        _gap("RemoveZeroRows", "with no nonzero rows")
    return made(base, rows, M.ncols())


def NumberOfNonZeroEntries(A):
    _, M = _matrix_data("NumberOfNonZeroEntries", A)
    return sum(1 for row in M._rows for x in row if x)


def Pfaffian(A):
    base, M = _matrix_data("Pfaffian", A)
    if not M.nrows() or M.nrows() != M.ncols() or M.nrows() % 2:
        _gap("Pfaffian", "outside nonempty square matrices of even size")
    # The field implementation uses division. Convert all entries, even
    # integral ones stored in a rational matrix, before elimination.
    field_matrix = M if isinstance(A, _m._MFFMat) else _m._sffmat.FFMatrix(_m._sa.QQ, M._rows, M.ncols())
    try:
        value = field_matrix.pfaffian()
    except ValueError:
        _gap("Pfaffian", "for a matrix that is not alternating")
    if base is _m._sa.ZZ:
        return _m._sa.ZZ(value)
    return value


AREAS = ["matrices"]
PARAMS = {}
TAKES = {}
HELP = {
    "RemoveZeroRows": (
        "Keep the nonzero rows in their original order.",
        "> RemoveZeroRows(Matrix(3,2,[3,0,0,0,1,2]));\n[3 0]\n[1 2]",
        "Only the middle row vanishes."),
    "NumberOfNonZeroEntries": (
        "Count the entries of a matrix that are nonzero in its base ring.",
        "> NumberOfNonZeroEntries(Matrix(GF(5),2,2,[1,5,0,3]));\n2",
        "Only 1 and 3 are nonzero modulo 5."),
    "Pfaffian": (
        "Compute the Pfaffian of an alternating matrix.",
        "> Pfaffian(Matrix(2,2,[0,-7,7,0]));\n-7",
        "In dimension two the Pfaffian is the upper right entry."),
}
