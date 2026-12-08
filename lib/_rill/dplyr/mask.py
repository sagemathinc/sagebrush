"""Data masking for the verbs (design/rill.md §5.8): an argument is evaluated where the data's columns are
variables, enclosed by the caller's environment, as with() does (withdata.py's scopes).  .data is the data's columns
as a list, so .data$x and .data[["x"]] name a column even where a variable of the same name exists.

Scoped to the verbs' arguments: no general rlang (no quosures, !!, {{ }} or across()).
"""

from ..eval import NotSupported, RError, RlangError
from ..fmt import deparse, deparse_call_line
from ..values import RList, RVector


class Mask:
    """The columns an argument sees: the data's, then those an earlier argument of the same call made."""

    def __init__(self, cols):
        self.cols = dict()
        self.order = []
        for name, col in cols:
            self.set(name, col)

    def set(self, name, col):
        if name not in self.cols:
            self.order.append(name)
        self.cols[name] = col

    def drop(self, name):
        if name in self.cols:
            del self.cols[name]
            self.order.remove(name)

    def scope(self):
        scope = dict(self.cols)
        scope[".data"] = RList([self.cols[k] for k in self.order],
                               {"names": RVector("character", list(self.order))})
        return scope


def evaluate(sess, mask, expr, verb=None, call=None, argname=None):
    """expr's value with the mask's columns as variables.  An error in it is dplyr's: "ℹ In argument: `expr`.",
    then "Caused by error in `call`:" (or "Caused by error:" without one) and the error's own message."""
    sess.scopes.append((mask.scope(), len(sess.stacks)))
    try:
        return sess.evaluate(expr)
    except RlangError:
        raise
    except RError as err:
        if verb is None:
            raise
        arg = deparse(expr) if argname is None else "%s = %s" % (argname, deparse(expr))
        where = " in `%s`" % deparse_call_line(err.call) if err.call is not None else ""
        raise RlangError("\u2139 In argument: `%s`.\nCaused by error%s:\n! %s" % (arg, where, err.message), call, verb)
    finally:
        sess.scopes.pop()
