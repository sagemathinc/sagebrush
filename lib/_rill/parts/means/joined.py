"""means: mean(), weighted.mean(), fivenum(), and summary() of numbers and logical values, as Rill calls them.

x is evaluated first; the other arguments when the function reads them; what goes to `...` never is (BASIS.md, 16, 32)."""
from ...adapt import DOTS, Closure, Function, on_lists

JOINED = {
    "mean": Function(Closure("x", "trim", "na.rm", DOTS, required=("x",)), late=("trim", "na.rm")),
    "weighted.mean": Function(Closure("x", "w", DOTS, "na.rm", required=("x",)), late=("w", "na.rm")),
    "fivenum": Function(Closure("x", "na.rm", required=("x",)), late=("na.rm",)),
}


def load(name):
    from . import rill_means
    return on_lists({"mean": rill_means.r_mean, "weighted.mean": _weighted_mean, "fivenum": rill_means.r_fivenum}[name])


def _weighted_mean(sess, call, args):
    """A w that is an argument its caller left out counts as left out here too (cases 31 and 32)."""
    from ...adapt import Name
    from .rill_means import r_weighted_mean
    frame = sess.frame
    return r_weighted_mean(sess, call, [
        (name, v) for name, v in args
        if not (name == "w" and frame is not None and isinstance(v.expr, Name) and sess._is_missing(v.expr.name, frame))])


def summary_of_numbers(sess, call, args):
    """summary() of a vector of numbers or logical values: stats.summary() hands these over."""
    from .rill_means import r_summary
    return on_lists(r_summary)(sess, call, args)
