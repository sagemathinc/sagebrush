"""The names the arithmetic tests import, from Rill itself: its values and errors, and the functions as Rill calls them
(operators.py, parts/arithmetic/joined.py).  The author wrote the tests against a stand-in with these names; here they run on Rill."""
from _rill import adapt, base, values
from _rill.eval import NotSupported, RError, Session as RillSession
from _rill.operators import OPERATORS
from _rill.parts.arithmetic import joined, vector_ops
from _rill.values import NULL, Lang, RList, RVector, sym

NotSupported.message = property(str)


def lgl(d, attrs=None): return RVector("logical", d, attrs)
def int_(d, attrs=None): return RVector("integer", d, attrs)
def dbl(d, attrs=None): return RVector("double", d, attrs)
def chr_(d, attrs=None): return RVector("character", d, attrs)


def RFunction(): return base.BUILTINS["sum"]
def REnvironment(): return values.GLOBAL_ENV


class Delayed:
    """an operand of && or || that is worked out when it is asked for"""

    def __init__(self, compute):
        self.force = compute


class Session(RillSession):
    """A session that keeps its warnings' messages."""

    def __init__(self):
        RillSession.__init__(self, lambda text: None, lambda text: None)
        self.warnings = []

    def warn(self, message, call=None):
        self.warnings.append(message)


def _of(name, f):
    def run(sess, call, args):
        sess, call = sess or Session(), Lang(sym(name), args)
        # (a call of a part's function as adapt.run makes it)
        adapt._RUNNING.append((adapt.view(sess), call))
        try:
            result = f(sess, call, args)
        finally:
            adapt._RUNNING.pop()
        if isinstance(result, RVector) and type(result.data) is not list:
            result.data = list(result.data)
        return result
    return run


def _matched(name):
    """The function on its arguments matched to its formals, as the evaluator hands them over."""
    f, sig = _of(name, joined.FUNCTIONS[name]), joined.JOINED[name].signature

    def run(sess, call, args):
        from _rill.args import check_required, match
        from _rill.eval import _named
        e = Lang(sym(name), args)
        plan = match(e, sig, name)
        check_required(e, sig, plan)
        return f(sess, call, _named(args, plan))
    return run


def _early(op):
    """&& or ||, whose operands the evaluator works out one after the other (eval.py)"""
    def run(sess, call, args):
        if len(args) != 2:
            raise RError("the parser gives %s two operands" % op)
        value = lambda v: v.force() if isinstance(v, Delayed) else v
        left = vector_ops.side(value(args[0][1]), "x", op, call)
        if left is (op == "||"):
            return lgl([left])
        return lgl([vector_ops.both_sides(op, left, vector_ops.side(value(args[1][1]), "y", op, call))])
    return run


BUILTINS = {op: _of(op, f) for op, f in OPERATORS.items() if op not in ("%%", "%/%")}
BUILTINS.update((name, _matched(name)) for name in joined.FUNCTIONS)
BUILTINS.update((op, _early(op)) for op in ("&&", "||"))
