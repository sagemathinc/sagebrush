"""Data masking for the verbs (design/rill.md §5.8): an argument is evaluated where the data's columns are
variables, enclosed by the caller's environment, as with() does (withdata.py's scopes).  The .data pronoun:
.data$x and .data[["x"]] name a column even where a variable of the same name exists; in .data[[i]], i is evaluated
in the caller's environment, never the mask's, when the argument is taken (as rlang injects it, so an error there
is the caller's and messages show the name), and must give one column's name.  A column .data lacks is an error
when (and only if) that lookup runs: .data is a list of class rlang_data_pronoun whose $ and [[ methods
(pronoun_get, in dplyr's METHODS) look the name up.

Scoped to the verbs' arguments: no general rlang (no quosures, !!, {{ }} or across()).
"""

from ..eval import UNFORCED, NotSupported, RError, _dot_index, _Promise
from ..fmt import deparse, deparse_call_line
from ..values import Lang, RList, RVector, Sym
from .rlang import RlangError


class Mask:
    """The columns an argument sees: the data's, then those an earlier argument of the same call made."""

    def __init__(self, cols, size=None):
        self.cols = dict()
        self.order = []
        for name, col in cols:
            self.set(name, col)
        # (the rows the expression sees, which n() gives: the data's, or a group's)
        self.size = size if size is not None or not cols else len(cols[0][1].data)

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
                               {"names": RVector("character", list(self.order)),
                                "class": RVector("character", [PRONOUN_CLASS])})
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


PRONOUN_CLASS = "rlang_data_pronoun"


class Dot(_Promise):
    """The pipe's `.`: lhs as one promise (attach.py's pipe), shown as `.` wherever an argument is deparsed."""
    __slots__ = ()


class Forwarded(_Promise):
    """An argument that reached the verb through a caller's `...`: its expression as written, with the environment
    it was written in.  A verb evaluates it as often as its other arguments (once in each group, afresh in each call
    lapply() makes), the data's columns before that environment's variables, never through the promise R keeps for
    it, which has one value (dplyr 1.2.1: f <- function(d, ...) summarise(d, ...); f(group_by(d, g), s = sum(v)))."""
    __slots__ = ()


# (the verbs that take a selection or grouping columns: names, not values)
_SELECTING = ("select", "group_by", "count", "tally", "drop_na")
_SELECTION_CALLS = ("-", "!", ":", "c", "&", "|", "(")


def forwarded(sess, e, name, data, verb):
    """A verb's argument as the verb reads it: an expression written in the verb's own call as it is; one that came
    through `...` as its expression too where that was written in the environment the verb runs in, else a Forwarded.
    One already forced (by list(...), say) is its value, as rlang takes it."""
    if isinstance(e, Sym) and _dot_index(e.name) is not None:
        # (..1 alone is that argument, as `...` would hand it over: mutate(d, z = ..1))
        dot = sess._dot(e.name, _dot_index(e.name), sess.frame)
        e = dot if isinstance(dot, _Promise) else e
    if not isinstance(e, _Promise) or isinstance(e, Dot):
        return e
    while e.value is UNFORCED and isinstance(e.expr, _Promise) and not isinstance(e.expr, Dot):
        e = e.expr
    if e.value is not UNFORCED:
        if name is None and verb not in ("filter", "arrange"):
            raise NotSupported("%s() of a forwarded argument already evaluated" % verb)
        return e
    if e.env is sess.frame or not isinstance(e.expr, (Sym, Lang)):
        return e.expr
    if verb in _SELECTING and not (name is not None and (name.startswith(".") or verb in ("count", "tally"))):
        if not _names_only(e.expr, data.attrs["names"].data):
            raise NotSupported("%s() of this forwarded argument" % verb)
        return e.expr
    return Forwarded(e.expr, e.env)


def _names_only(e, names):
    """Whether e is a selection of columns by name alone, which means the same in any environment."""
    if isinstance(e, Sym):
        return e.name in names
    if isinstance(e, Lang):
        return isinstance(e.fn, Sym) and e.fn.name in _SELECTION_CALLS and all(_names_only(a, names) for _, a in e.args)
    return isinstance(e, RVector)


def deparse_arg(e):
    """deparse(e), each pipe `.` shown as `.`: a column's name, an error's "In argument"."""
    if isinstance(e, Forwarded):
        e = e.expr
    def f(x):
        if any(isinstance(a, Dot) for _, a in x.args) or isinstance(x.fn, Dot):
            return Lang(_walk(Sym(".") if isinstance(x.fn, Dot) else x.fn, f),
                        [(n, Sym(".") if isinstance(a, Dot) else _walk(a, f)) for n, a in x.args])
        return None
    return deparse(_walk(e, f))


def _walk(e, f):
    """e with f applied to each call in it, outermost first (f returns a replacement, or None to go inside); not
    inside a function's definition, a formula or quote(), which keep their own code."""
    if not isinstance(e, Lang):
        return e
    r = f(e)
    if r is not None:
        return r
    if isinstance(e.fn, Sym) and e.fn.name in ("function", "~", "quote"):
        return e
    return Lang(_walk(e.fn, f), [(n, _walk(a, f)) for n, a in e.args])


def _injected(sess, expr):
    """expr with each .data[[i]]'s i replaced by its value, evaluated now in the caller's environment."""
    def f(e):
        i = _pronoun_index(e)
        if i is None or e.fn.name != "[[" or isinstance(i, RVector):
            return None
        return Lang(e.fn, [e.args[0], (None, sess.evaluate(i))])
    return _walk(expr, f)


class _NoColumn(RError):
    pass


def pronoun_get(sess, call, args):
    """`$.rlang_data_pronoun` and `[[.rlang_data_pronoun`: the column named, or rlang's error naming the lookup."""
    pron = args[0][1]
    if call.fn.name == "$":
        key = call.args[1][1]
        name = key.name if isinstance(key, Sym) else (
            key.data[0] if isinstance(key, RVector) and key.type == "character" and len(key.data) == 1 else None)
        if name is None:
            raise NotSupported("the .data pronoun with this kind of $ name")
        shown = Lang(call.fn, [(None, Sym(".data")), (None, key)])
    else:
        if len(args) != 2 or args[1][0] is not None:
            raise NotSupported("the .data pronoun's [[ with these arguments")
        i = args[1][1]
        if not (isinstance(i, RVector) and i.type == "character" and len(i.data) == 1 and not i.attrs
                and i.data[0] is not None):
            raise NotSupported("the .data pronoun subset with something other than one string")
        name = i.data[0]
        shown = Lang(call.fn, [(None, Sym(".data")), (None, RVector("character", [name]))])
    names = pron.attrs["names"].data
    if name in names:
        return pron.data[names.index(name)]
    raise _NoColumn("Column `%s` not found in `.data`." % name, shown)


# (the size of the mask each running expression sees, innermost last: n()'s answer)
SIZES = []


def evaluate(sess, mask, expr, verb=None, call=None, argname=None, group=None):
    """expr's value with the mask's columns as variables.  An error in it is dplyr's: "ℹ In argument: `expr`.",
    for a group "ℹ In group i: `g = key`.", then "Caused by error in `call`:" (or "Caused by error:" without one)
    and the error's own message."""
    if isinstance(expr, Forwarded):
        frame, sess.frame = sess.frame, expr.env
        try:
            return evaluate(sess, mask, expr.expr, verb, call, argname, group)
        finally:
            sess.frame = frame
    shown = _injected(sess, expr)
    try:
        # (.data$x and .data[["x"]] run as written: the pronoun's own $ and [[ (pronoun_get) give the column even
        # where the expression assigned x itself, dplyr 1.2.1: mutate(d, z = {x <- 9; .data$x}) is d$x)
        run = shown
        sess.scopes.append((mask.scope(), len(sess.stacks)))
        SIZES.append(mask.size)
        try:
            return sess.evaluate(run)
        finally:
            SIZES.pop()
            sess.scopes.pop()
    except RlangError:
        raise
    except RError as err:
        if verb is None:
            if isinstance(err, _NoColumn):
                raise NotSupported("the .data pronoun outside a dplyr verb")
            raise
        arg = deparse_arg(shown) if argname is None else "%s = %s" % (argname, deparse_arg(shown))
        where = " in `%s`" % deparse_call_line(err.call) if err.call is not None else ""
        within = "" if group is None else "\u2139 In group %s.\n" % group
        raise RlangError("\u2139 In argument: `%s`.\n%sCaused by error%s:\n! %s" % (arg, within, where, err.message),
                         call, verb)
