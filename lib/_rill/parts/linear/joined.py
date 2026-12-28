"""linear: solve(), chol2inv(), det(), determinant(), diag(), diag<- and eigen(), as Rill calls them.  The arguments a
function evaluates itself, when it reads them, aren't in its order (BASIS.md, O1)."""
from ...adapt import DOTS, Closure, Function, RError, in_order, on_lists, unless_left_out, whole_na


def _no_logarithm(call, plan):
    """det() takes the logarithm itself: a call that gives `logarithm` stops before anything is evaluated."""
    if any(name == "logarithm" for name, _ in call.args):
        raise RError('formal argument "logarithm" matched by multiple actual arguments', call)


JOINED = {
    "solve": Function(Closure("a", "b", "tol", "LINPACK", DOTS, required=("a",)), order=in_order("a")),
    "chol2inv": Function(Closure("x", "size", "LINPACK", required=("x",)), order=in_order("x")),
    "det": Function(Closure("x", DOTS, required=("x",)), order=in_order("x", check=_no_logarithm)),
    "determinant": Function(Closure("x", "logarithm", DOTS, required=("x",)), order=in_order("x")),
    "diag": Function(Closure("x", "nrow", "ncol", "names"), order=in_order("x")),
    "diag<-": Function(Closure("x", "value", required=("x", "value")), order=in_order("x")),
    "eigen": Function(Closure("x", "symmetric", "only.values", "EISPACK", required=("x",)),
                      order=in_order("x")),
}


# what a caller may have left out (BASIS.md, O2)
_OPTIONAL = {"solve": ("b", "LINPACK"), "chol2inv": ("LINPACK",), "eigen": ("symmetric",)}


def load(name):
    from . import linear
    found = on_lists({"solve": linear.solve, "chol2inv": linear.chol2inv, "det": linear.det, "determinant": linear.determinant,
                     "diag": linear.diag, "diag<-": linear.set_diag, "eigen": linear.eigen}[name])
    found = found if name.startswith("diag") else whole_na(found)
    return unless_left_out(found, *_OPTIONAL.get(name, ()))


def helper(name):
    """factor_lu(), for other parts."""
    from . import kernels
    return getattr(kernels, name)
