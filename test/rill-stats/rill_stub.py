"""The names the statistics tests import, from Rill itself: its values, its errors, and its functions as a session
calls them (stats.ENTRIES).  The authors of median.py, quantiles.py, mad.py and spread.py wrote their tests against a stand-in
with these names; here the tests run on Rill."""
import math

from _rill import base, stats, statjoin, values
from _rill.eval import NotSupported, RError

NULL = values.NULL
FORMALS = base.FORMALS
BUILTINS = stats.ENTRIES
has_class = statjoin.has_class
as_double = statjoin.as_double
sort_strings = statjoin.sort_strings


class RVector(values.RVector):
    """Rill's vector, its data a list whatever it is given."""
    __slots__ = ()

    def __init__(self, type, data, attrs=None):
        values.RVector.__init__(self, type, list(data), attrs)


class RList(values.RList):
    __slots__ = ()

    def __init__(self, data, attrs=None):
        values.RList.__init__(self, list(data), attrs)


def lgl(data): return RVector("logical", data)
def int_(data): return RVector("integer", data)
def dbl(data): return RVector("double", data)
def chr_(data): return RVector("character", data)


class Session:
    def __init__(self): self.warnings, self.options = [], {"scipen": 0}
    def warn(self, message, call): self.warnings.append((message, call))


def run(name, *positional, **named):
    """Match arguments by position and full name, call the function; na_rm stands for na.rm."""
    formals = FORMALS[name].formals
    given = {k.replace("_", "."): v for k, v in named.items()}
    free = [f for f in formals if f not in given]
    given.update(zip(free, positional))
    for f in FORMALS[name].required:
        if f not in given:
            raise RError('argument "%s" is missing, with no default' % f)
    sess = Session()
    result = BUILTINS[name](sess, name + "(...)", [(f, given[f]) for f in formals if f in given])
    return result, [m for m, _ in sess.warnings]


def show(value, digits=7):
    """Numbers one by one with 7 significant digits."""
    return ["NA" if v is None else "NaN" if v != v else
            ("-Inf" if v < 0 else "Inf") if math.isinf(v) else format(v, ".%dg" % digits)
            for v in value.data]
