"""Data masking for the verbs (design/rill.md §5.8): an argument is evaluated where the data's columns are
variables, enclosed by the caller's environment, as with() does (withdata.py's scopes).  The .data pronoun:
.data$x and .data[["x"]] name a column even where a variable of the same name exists; in .data[[i]], i is evaluated
in the caller's environment, never the mask's, and must give a column's name; a column .data lacks is an error.
Those forms are resolved before the expression runs; .data alone is the columns as a list.

Scoped to the verbs' arguments: no general rlang (no quosures, !!, {{ }} or across()).
"""

from ..eval import NotSupported, RError, RlangError
from ..fmt import deparse, deparse_call_line
from ..values import Lang, RList, RVector, Sym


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


def _pronoun_index(e):
    """For .data$x or .data[[i]]: the expression naming the column (x as a string, or i); else None."""
    if not (isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name in ("$", "[[") and len(e.args) == 2
            and isinstance(e.args[0][1], Sym) and e.args[0][1].name == ".data" and e.args[1][0] is None):
        return None
    i = e.args[1][1]
    if e.fn.name == "$":
        return RVector("character", [i.name]) if isinstance(i, Sym) else i
    return i


def _resolved(sess, e):
    """e with each .data[[i]]'s i evaluated (in the caller's environment) to the column's name, as R shows it."""
    i = _pronoun_index(e)
    if i is not None:
        if not (isinstance(i, RVector) and i.type == "character"):
            i = sess.evaluate(i)
        if not (isinstance(i, RVector) and i.type == "character" and len(i.data) == 1 and not i.attrs
                and i.data[0] is not None):
            raise NotSupported("the .data pronoun subset with something other than one string")
        return Lang(e.fn, [e.args[0], (None, RVector("character", list(i.data)) if e.fn.name == "[[" else e.args[1][1])])
    if isinstance(e, Lang) and not (isinstance(e.fn, Sym) and e.fn.name in ("function", "~", "quote")):
        return Lang(_resolved(sess, e.fn), [(n, _resolved(sess, a)) for n, a in e.args])
    return e


class _NoColumn(RError):
    pass


def _columns_named(mask, e):
    """e (resolved) with each .data$x and .data[["x"]] as the column x itself."""
    i = _pronoun_index(e)
    if i is not None:
        name = i.data[0]
        if name not in mask.cols:
            raise _NoColumn("Column `%s` not found in `.data`." % name, e)
        return Sym(name)
    if isinstance(e, Lang) and not (isinstance(e.fn, Sym) and e.fn.name in ("function", "~", "quote")):
        return Lang(_columns_named(mask, e.fn), [(n, _columns_named(mask, a)) for n, a in e.args])
    return e


def evaluate(sess, mask, expr, verb=None, call=None, argname=None):
    """expr's value with the mask's columns as variables.  An error in it is dplyr's: "ℹ In argument: `expr`.",
    then "Caused by error in `call`:" (or "Caused by error:" without one) and the error's own message."""
    shown = expr
    try:
        shown = _resolved(sess, expr)
        run = _columns_named(mask, shown)
        sess.scopes.append((mask.scope(), len(sess.stacks)))
        try:
            return sess.evaluate(run)
        finally:
            sess.scopes.pop()
    except RlangError:
        raise
    except RError as err:
        if verb is None:
            if isinstance(err, _NoColumn):
                raise NotSupported("the .data pronoun outside a dplyr verb")
            raise
        arg = deparse(shown) if argname is None else "%s = %s" % (argname, deparse(shown))
        where = " in `%s`" % deparse_call_line(err.call) if err.call is not None else ""
        raise RlangError("\u2139 In argument: `%s`.\nCaused by error%s:\n! %s" % (arg, where, err.message), call, verb)
