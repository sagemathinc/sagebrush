"""means: mean(), weighted.mean(), fivenum(), and summary() of numbers and logical values, as Rill calls them.
x is evaluated first, the others when they are read (BASIS.md, 55), `...` never (16, 32)."""
from ...adapt import DOTS, Closure, Function, in_order, on_lists, promised, unless_left_out

JOINED = {
    "mean": Function(Closure("x", "trim", "na.rm", DOTS, required=("x",)), order=in_order("x")),
    "weighted.mean": Function(Closure("x", "w", DOTS, "na.rm", required=("x",)), order=in_order("x")),
    "fivenum": Function(Closure("x", "na.rm", required=("x",)), order=in_order("x")),
}


def load(name):
    from . import rill_means
    return on_lists({"mean": rill_means.r_mean, "weighted.mean": unless_left_out(rill_means.r_weighted_mean, "w"), "fivenum": rill_means.r_fivenum}[name])


def summary_of_numbers(sess, call, args):
    """summary() of a vector of numbers or logical values: stats.summary() hands these over, those after x unevaluated."""
    from .rill_means import r_summary
    return unless_left_out(on_lists(r_summary), "digits")(sess, call, promised(sess, args))
