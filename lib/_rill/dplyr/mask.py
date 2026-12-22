"""Data masking for the verbs (design/rill.md §5.8): an argument is evaluated where the data's columns are
variables, enclosed by the caller's environment, as with() does (withdata.py's scopes).  The .data pronoun:
.data$x and .data[["x"]] name a column even where a variable of the same name exists; in .data[[i]], i is evaluated
in the caller's environment, never the mask's, when the argument is taken (as rlang injects it, so an error there
is the caller's and messages show the name), and must give one column's name.  A column .data lacks is an error
when (and only if) that lookup runs: .data is a list of class rlang_data_pronoun whose $ and [[ methods
(pronoun_get, in dplyr's METHODS) look the name up.

An argument of a function around the verb is a promise, forced in its caller's environment without the columns
(eval._Promise.masked); {{ arg }}, and an argument a `...` passes on, is its caller's expression with them (embraced()).

Scoped to the verbs' arguments: no general rlang (no quosures as values, !! or across()).
"""

from ..eval import UNFORCED, NotSupported, RError, _Promise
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


class Embraced(_Promise):
    """{{ arg }}: arg's expression in its caller's environment, where the mask's columns are variables too; deparsed
    as that expression.  Evaluated each time it is used (once for each group), it keeps no value."""
    __slots__ = ()
    # (each group's own: summarise(group_by(d, g), s = sum({{ x }})) with x v * 2, dplyr 1.2.1)
    value = property(lambda self: UNFORCED, lambda self, value: None)


# (how tightly R's binary operators bind, loosest first: R's deparse puts an operand that binds less in parentheses)
_BINDS = {op: k for k, ops in enumerate((("|", "||"), ("&", "&&"), ("==", "!=", "<", ">", "<=", ">="), ("+", "-"),
                                         ("*", "/"), ("%%", "%/%", "%in%"), (":",), ("^",))) for op in ops}
_UNARY = {"-": 6.5, "+": 6.5, "!": 2}
_SELECTORS = frozenset(("-", ":", "!", "c", "(", "&", "|", "starts_with", "ends_with", "contains", "matches", "everything",
                        "last_col", "num_range"))


def _selection(e, cols):
    """Whether e, select()'s argument, means the same in any environment: columns' names and constants in
    tidyselect's own operators and helpers."""
    if isinstance(e, Lang):
        return isinstance(e.fn, Sym) and e.fn.name in _SELECTORS and all(_selection(a, cols) for _, a in e.args)
    return isinstance(e, RVector) or isinstance(e, Sym) and e.name in cols


def embraced(sess, e, frame, cols, select=False):
    """e, a verb's argument written in `frame`, with each {{ arg }} as its caller's expression, as rlang's enquo()
    gives it: a column's name (one of cols) itself, other code an Embraced (select()'s own operators as they are, with
    `select`); an argument that a `...` passes on the same way.  A {{ name }} that isn't an argument is the
    variable's value."""
    if isinstance(e, _Promise) and not isinstance(e, (Dot, Embraced)):
        return _caller_code(sess, e, cols, select)

    def f(x):
        name = _embraced_name(x)
        if name is None:
            args = [(n, embraced(sess, a, frame, cols, select) if isinstance(a, _Promise) else a) for n, a in x.args]
            return None if all(a is b for (_, a), (_, b) in zip(args, x.args)) else Lang(x.fn, args)
        v, _ = sess._binding(name, frame)
        if v is None:
            v = sess.values.get(name)
        if isinstance(v, _Promise) and v.value is UNFORCED:
            return _caller_code(sess, v, cols, select)
        if isinstance(v, _Promise):
            # (an argument already used is its value: f <- function(d, x) { x; mutate(d, z = {{ x }}) }, dplyr 1.2.1)
            v = v.value
        if not isinstance(v, RVector):
            raise NotSupported("{{ }} around this")
        return v
    return _walk(e, f)


def _embraced_name(x):
    """The name in {{ name }}, or None."""
    for _ in range(2):
        if not (isinstance(x, Lang) and isinstance(x.fn, Sym) and x.fn.name == "{" and len(x.args) == 1):
            return None
        x = x.args[0][1]
    if not isinstance(x, Sym):
        # (rlang's own error: its argument must be a symbol)
        raise NotSupported("{{ }} around something other than a name")
    return x.name


def _caller_code(sess, promise, cols, select):
    e = embraced(sess, promise.expr, promise.env, cols, select)
    if isinstance(e, (RVector, Embraced)) or isinstance(e, Sym) and e.name in cols or (
            select and _selection(e, cols)):
        return e
    return Embraced(e, promise.env, True)


def deparse_arg(e):
    """deparse(e), each pipe `.` shown as `.` and each {{ arg }} as arg's code: a column's name, an error's "In
    argument"."""
    return deparse(_as_written(e))


def _as_written(e):
    if isinstance(e, Embraced):
        return _as_written(e.expr)

    def f(x):
        if any(isinstance(a, (Dot, Embraced)) for _, a in ((None, x.fn), *x.args)):
            op = getattr(x.fn, "name", None)
            binds = _BINDS.get(op, -1) if len(x.args) == 2 else _UNARY.get(op, -1)

            def show(a, last=False):
                if isinstance(a, Dot):
                    return Sym(".")
                w = _as_written(a)
                if not (isinstance(a, Embraced) and isinstance(w, Lang)):
                    return w
                inner = getattr(w.fn, "name", None)
                if len(w.args) == 2:
                    # (one that binds as tightly: the left operand of a left-associative operator needs none, the
                    # right one does, and both of a comparison)
                    tight = binds + (len(x.args) == 2 and (binds == 2 or last != (op == "^")))
                    loose = _BINDS.get(inner, 99) < tight
                else:
                    loose = len(x.args) == 2 and not last and _UNARY.get(inner, 99) < binds
                return Lang(Sym("("), [(None, w)]) if loose else w
            return Lang(show(x.fn), [(n, show(a, i == 1)) for i, (n, a) in enumerate(x.args)])
        return None
    return _walk(e, f)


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
