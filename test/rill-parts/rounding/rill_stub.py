"""The names the rounding tests import, from Rill itself: its values and errors, and the part's own functions
(parts/rounding/edges.py).  The author wrote the tests against a stand-in with these names; here they run on Rill.
read_number is how Rill's parser reads a number (lex.py)."""
from _rill import base, values
from _rill.args import Closure, check_required, match
from _rill.eval import NotSupported, RError, Session as RillSession, _named
from _rill.parse import Parser
from _rill.parts.rounding import edges, joined
from _rill.values import NULL, Lang, RList, RVector, sym


def lgl(d, attrs=None): return RVector("logical", list(d), attrs)
def int_(d, attrs=None): return RVector("integer", list(d), attrs)
def dbl(d, attrs=None): return RVector("double", list(d), attrs)
def chr_(d, attrs=None): return RVector("character", list(d), attrs)
def cplx(d, attrs=None): return RVector("complex", list(d), attrs)
def RFunction(): return base.BUILTINS["sum"]
def REnvironment(): return values.GLOBAL_ENV


class Session(RillSession):
    """A session that keeps its warnings' messages, and their calls."""

    def __init__(self):
        RillSession.__init__(self, lambda text: None, lambda text: None)
        self.warnings, self.calls = [], []

    def warn(self, message, call=None):
        self.warnings.append(message)
        self.calls.append(call)


class Signature:
    """A function's formals; the operators have none and are matched by place."""

    def __init__(self, name, sig):
        self.name, self.sig = name, sig

    def match(self, given, call=None):
        if self.sig is None:
            return given
        e = Lang(sym(self.name), given)
        plan = match(e, self.sig, self.name)
        check_required(e, self.sig, plan)
        return _named(given, plan)


BUILTINS = {op: edges._operator(op) for op in ("%%", "%/%", "/", "^")}
BUILTINS.update({"round": edges.r_round, "signif": edges.r_signif})
FORMALS = {name: Signature(name, joined.JOINED[name].signature if name in joined.JOINED else None) for name in BUILTINS}


def read_number(text, warn=None):
    """A number as a program writes it."""
    parser = Parser(text)
    value = parser.statement()
    if not isinstance(value, RVector) or parser.statement() is not None:
        raise RError("this text isn't a number")
    return value
