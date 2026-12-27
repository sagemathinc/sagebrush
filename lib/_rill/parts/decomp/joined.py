"""decomp: qr() and its helpers, svd(), chol(), backsolve(), norm(), rcond() and kappa(), as Rill calls them.  A function
evaluates its first argument, or none, before it runs, and the others when it reads them (BASIS.md, rows 139, 140)."""
from ...adapt import DOTS, Closure, Function, in_order, on_lists, unless_left_out


def _late(*formals, required=("x",), first=1):
    """These formals, those after the first ones late."""
    return Function(Closure(*formals, required=required), order=in_order(" ".join(formals[:first])))


_SIDE = _late("qr", "y", required=("qr", "y"))
_SVD = ("x", "nu", "nv")

JOINED = {
    "qr": _late("x", "tol", "LAPACK", DOTS),
    "qr.coef": _SIDE,
    "qr.fitted": _late("qr", "y", "k", required=("qr", "y")),
    "qr.resid": _SIDE,
    "qr.qy": _SIDE,
    "qr.qty": _SIDE,
    "qr.Q": _late("qr", "complete", "Dvec", required=("qr",)),
    "qr.R": _late("qr", "complete", required=("qr",)),
    "qr.X": _late("qr", "complete", "ncol", required=("qr",)),
    "is.qr": _late("x"),
    "as.qr": _late("x"),
    "qr.solve": _late("a", "b", "tol", required=("a",)),
    "solve.qr": _late("a", "b", DOTS, required=("a",)),
    "svd": _late(*_SVD, "LINPACK"),
    "La.svd": _late(*_SVD),
    "chol": _late("x", "pivot", "LINPACK", "tol", DOTS),
    "backsolve": _late("r", "x", "k", "upper.tri", "transpose", required=("r", "x")),
    "forwardsolve": _late("l", "x", "k", "upper.tri", "transpose", required=("l", "x")),
    "norm": _late("x", "type", first=0),
    "rcond": _late("x", "norm", "triangular", "uplo", DOTS, first=0),
    "kappa": _late("z", "exact", "norm", "method", "inv_z", "triangular", "uplo", "LINPACK", DOTS, required=("z",)),
}


# what a caller may have left out (BASIS.md, row 150)
_OPTIONAL = {"qr.solve": ("b",), "solve.qr": ("b",), "svd": ("LINPACK",), "chol": ("LINPACK",), "qr.Q": ("Dvec",)}


def load(name):
    from . import decomp
    return unless_left_out(on_lists(decomp.FUNCTIONS[name]), *_OPTIONAL.get(name, ()))


def helper(name):
    """For other parts: eigen_pairs() and solve_qr() for linear, svd_values()."""
    from . import decomp
    return on_lists(decomp.FUNCTIONS["solve.qr"]) if name == "solve_qr" else getattr(decomp, name)
