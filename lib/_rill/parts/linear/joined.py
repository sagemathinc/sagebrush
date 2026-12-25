"""linear: solve(), chol2inv(), det(), determinant(), diag(), diag<- and eigen(), as Rill calls them.  The arguments a
function evaluates itself, when it reads them, are its late ones (BASIS.md, O1)."""
from ...adapt import DOTS, Closure, Function, RError, on_lists, whole_na


def _no_logarithm(call, plan):
    """det() takes the logarithm itself: a call that gives `logarithm` stops before anything is evaluated."""
    if any(name == "logarithm" for name, _ in call.args):
        raise RError('formal argument "logarithm" matched by multiple actual arguments', call)


JOINED = {
    "solve": Function(Closure("a", "b", "tol", "LINPACK", DOTS, required=("a",)), late=("tol", "LINPACK")),
    "chol2inv": Function(Closure("x", "size", "LINPACK", required=("x",)), late=("size", "LINPACK")),
    "det": Function(Closure("x", DOTS, required=("x",)), late=(), check=_no_logarithm),
    "determinant": Function(Closure("x", "logarithm", DOTS, required=("x",)), late=("logarithm",)),
    "diag": Function(Closure("x", "nrow", "ncol", "names"), late=("nrow", "ncol", "names")),
    "diag<-": Function(Closure("x", "value", required=("x", "value")), late=("value",)),
    "eigen": Function(Closure("x", "symmetric", "only.values", "EISPACK", required=("x",)),
                      late=("symmetric", "only.values", "EISPACK")),
}


def load(name):
    from . import linear
    found = on_lists({"solve": linear.solve, "chol2inv": linear.chol2inv, "det": linear.det, "determinant": linear.determinant,
                     "diag": linear.diag, "diag<-": linear.set_diag, "eigen": linear.eigen}[name])
    return found if name.startswith("diag") else whole_na(found)


def helper(name):
    """factor_lu(), for other parts."""
    from . import kernels
    return getattr(kernels, name)
