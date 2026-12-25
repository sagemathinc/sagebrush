"""How Rill calls round(), signif(), `%%` and `%/%`, and `/` and `^` where an operand is complex, a data frame, a time
difference or a time series (edges.py, written from public documentation; rill-tests/basis/rounding/ has the basis of
each step).  Nothing here computes a number.  The storage beside a result is reserved as for the other operators
(elementwise.py)."""
from ...adapt import Closure, Function, has_class
from ...elementwise import whole
from ...operators import REAL, number_kind
from ...values import RVector
from . import edges


def _operator(name):
    f, pair, kind = edges._operator(name), edges.one_pair(name), number_kind(name)
    real = name in ("%%", "%/%")

    def pairs(sess, call, args):
        return edges._plain_pair(name, sess, call, args[0][1], args[1][1])

    def run(sess, call, args):
        if real and len(args) == 2:
            a, b = args[0][1], args[1][1]
            if type(a) is RVector and type(b) is RVector and not a.attrs and not b.attrs and a.type in REAL and b.type in REAL:
                if len(a.data) == 1 == len(b.data):
                    result = pair(a, b)
                    if result is not None:
                        return result
                return whole(pairs, kind, sess, call, args)
        return whole(f, kind, sess, call, args)
    return run


def _of_numbers(name, f, rule, start):
    rules = {}

    def kind(values):
        return "complex" if getattr(values[0], "type", None) == "complex" else "double"

    def run(sess, call, args):
        x = args[0][1]
        if type(x) is RVector and not x.attrs and x.type == "double" and len(x.data) == 1 and len(args) < 3:
            # (one number without attributes, by a rule kept for the next call: a step of a loop)
            d = args[1][1] if len(args) == 2 else None
            if d is None or type(d) is RVector and not d.attrs and d.type in REAL and len(d.data) == 1 and d.data[0] is not None:
                d = start if d is None else float(d.data[0])
                if d == d:
                    if d not in rules:
                        if len(rules) > 30:
                            rules.clear()
                        rules[d] = rule(d)
                    return RVector("double", [rules[d](x.data[0])])
        if has_class(x, "factor"):
            # (Rill's own error for a factor)
            from ...mathfn import _factor_round
            _factor_round(x, call, name, args[1][1] if len(args) > 1 else None)
        return whole(f, kind, sess, call, args)
    return run


OPERATORS = {name: _operator(name) for name in ("%%", "%/%", "/", "^")}
FUNCTIONS = {"round": _of_numbers("round", edges.r_round, edges._rounder, 0.0),
             "signif": _of_numbers("signif", edges.r_signif, edges._signifier, 6.0)}
JOINED = {
    "round": Function(Closure("x", "digits", required=("x",))), "signif": Function(Closure("x", "digits", required=("x",))),
}


def load(name):
    return FUNCTIONS[name]
