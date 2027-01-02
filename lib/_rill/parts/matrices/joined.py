"""matrices: matrix(), t(), the products, sums and means of rows and columns, triangles and positions, as Rill calls
them.  The arguments are evaluated in the order of the formals, whatever the order of the call, and those not in the order when
the function reads them: as.factor before x, make.dimnames before FUN, dims before na.rm (BASIS.md, A8)."""
from ...adapt import DOTS, Closure, Function, in_order, on_lists, whole_na

_MARGIN = Closure("x", "na.rm", "dims", required=("x",))

JOINED = {
    "matrix": Function(Closure("data", "nrow", "ncol", "byrow", "dimnames"), order=True),
    "t": Function(Closure("x", required=("x",))),
    "is.matrix": Function(Closure("x", required=("x",))),
    "%*%": Function(Closure(DOTS)),
    "crossprod": Function(Closure(DOTS)),
    "tcrossprod": Function(Closure(DOTS)),
    "kronecker": Function(Closure("X", "Y", "FUN", "make.dimnames", DOTS, required=("X", "Y")), order=in_order("X Y make.dimnames")),
    "%x%": Function(Closure("X", "Y", required=("X", "Y")), order=True),
    "rowSums": Function(_MARGIN, order=in_order("x")),
    "colSums": Function(_MARGIN, order=in_order("x")),
    "rowMeans": Function(_MARGIN, order=in_order("x")),
    "colMeans": Function(_MARGIN, order=in_order("x")),
    "lower.tri": Function(Closure("x", "diag", required=("x",)), order=True),
    "upper.tri": Function(Closure("x", "diag", required=("x",)), order=True),
    "row": Function(Closure("x", "as.factor", required=("x",)), order=in_order("as.factor")),
    "col": Function(Closure("x", "as.factor", required=("x",)), order=in_order("as.factor")),
    "slice.index": Function(Closure("x", "MARGIN", required=("x", "MARGIN")), order=True),
}


# those that only move the elements of x
_MOVING = ("matrix", "t", "is.matrix", "lower.tri", "upper.tri", "row", "col", "slice.index",
           "kronecker", "%x%")          # (the last two take NA for such a number themselves, where they multiply)


def load(name):
    from . import matrices
    m = matrices
    found = on_lists({
        "matrix": m.r_matrix, "t": m.r_t, "is.matrix": m.r_is_matrix, "%*%": m._product("%*%"),
        "crossprod": m._product("crossprod"), "tcrossprod": m._product("tcrossprod"),
        "kronecker": m.r_kronecker, "%x%": m.r_x,
        "rowSums": m._margin(True, False), "colSums": m._margin(False, False),
        "rowMeans": m._margin(True, True), "colMeans": m._margin(False, True),
        "lower.tri": m._triangle(True), "upper.tri": m._triangle(False),
        "row": m._position(0, "row"), "col": m._position(1, "col"), "slice.index": m.r_slice_index}[name])
    return found if name in _MOVING else whole_na(found)
