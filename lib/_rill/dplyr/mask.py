"""Data masking for the verbs (design/rill.md §5.8): an argument is evaluated where the data's columns are
variables, enclosed by the caller's environment, as with() does (withdata.py's scopes).  The .data pronoun:
.data$x and .data[["x"]] name a column even where a variable of the same name exists; in .data[[i]], i is evaluated
in the caller's environment, never the mask's, when the argument is taken (as rlang injects it, so an error there
is the caller's and messages show the name), and must give one column's name.  A column .data lacks is an error
when (and only if) that lookup runs: .data is a list of class rlang_data_pronoun whose $ and [[ methods
(pronoun_get, in dplyr's METHODS) look the name up.

An argument that calls or makes the program's own functions is evaluated in an environment of the columns instead
(column_frame): the functions then see what R's see.

Scoped to the verbs' arguments: no general rlang (no quosures, !! or {{ }}).
"""

from ..eval import (UNFORCED, EnvFrame, NotSupported, RError, _dot_index, _Literal, _LoopJump, _Promise,
                    _ReturnJump)
from ..fmt import deparse, deparse_lines, deparse_symbol, syntactic
from ..values import NULL, Lang, RClosure, RList, RVector, Sym
from .rlang import OUTSIDE, RlangError


class Mask:
    """The columns an argument sees: the data's, then those an earlier argument of the same call made."""

    def __init__(self, cols, size=None, full=None, keys=()):
        self.cols = dict()
        self.order = []
        for name, col in cols:
            self.set(name, col)
        # (the rows the expression sees, which n() gives: the data's, or a group's)
        self.size = size if size is not None or not cols else len(cols[0][1].data)
        # (for a group's part: the whole columns by name, and the grouping variables, which across() reads)
        self.full, self.keys = full, keys
        self.expr = self.verb = None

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


# (the calls a selection is made of)
_SELECTION_CALLS = ("-", "!", ":", "c", "&", "|", "(")
# (the verbs' own options: evaluated as a function's arguments are, once, never among the data's columns)
_COUNTING = ("sort", "name", "wt", ".drop")
OPTIONS = {"count": _COUNTING, "tally": _COUNTING, "group_by": (".add", ".drop"), "summarise": (".groups", ".by"),
           "tibble": (".rows", ".name_repair")}


def forwarded(sess, e, name, data, verb):
    """A verb's argument as the verb reads it: an expression written in the verb's own call as it is; one that came
    through `...` as its expression too where that was written in the environment the verb runs in, else a Forwarded.
    One already forced (by list(...), say) is its value, as rlang takes it; an option of the verb's (OPTIONS) is the
    promise itself.  In both, each .data[[i]] has i's value, found here in i's own environment."""
    if isinstance(e, Sym) and _dot_index(e.name) is not None:
        # (..1 alone is that argument, as `...` would hand it over: mutate(d, z = ..1))
        if sess._dots(sess.frame) is None:
            raise RError("'...' used in an incorrect context")
        dot = sess._dot(e.name, _dot_index(e.name), sess.frame)
        e = dot if isinstance(dot, _Promise) else e
    if name in OPTIONS.get(verb, ()):
        return e
    if not isinstance(e, _Promise) or isinstance(e, Dot):
        return _injected(sess, e)
    while e.value is UNFORCED:
        # (a promise of a promise, or of another function's ..1: f <- function(...) lapply(frames, mutate, z = ..1))
        inner = e.expr
        if isinstance(inner, Sym) and _dot_index(inner.name) is not None:
            inner = sess._dot(inner.name, _dot_index(inner.name), e.env)
            if not isinstance(inner, _Promise):
                return inner
        if not isinstance(inner, _Promise) or isinstance(inner, Dot):
            break
        e = inner
    if e.value is not UNFORCED:
        if name is None and verb not in ("filter", "arrange"):
            raise NotSupported("%s() of a forwarded argument already evaluated" % verb)
        return e
    if not isinstance(e.expr, (Sym, Lang)):
        return e.expr
    if e.env is sess.frame:
        return _injected(sess, e.expr)
    if verb in ("select", "drop_na"):
        if not _names_only(e.expr, data.attrs["names"].data):
            raise NotSupported("%s() of this forwarded argument" % verb)
        return e.expr
    if verb in ("group_by", "count") and name is None and isinstance(e.expr, Sym):
        # (a column by its name, whatever the caller's variables)
        return e.expr
    frame, sess.frame = sess.frame, e.env
    try:
        return Forwarded(_injected(sess, e.expr), e.env)
    finally:
        sess.frame = frame


def _names_only(e, names):
    """Whether e is a selection of columns by name alone, which means the same in any environment."""
    if isinstance(e, Sym):
        return e.name in names
    if isinstance(e, Lang):
        return isinstance(e.fn, Sym) and e.fn.name in _SELECTION_CALLS and all(_names_only(a, names) for _, a in e.args)
    return isinstance(e, RVector)


def deparse_arg(e):
    """e as rlang labels an expression (an unnamed argument's column, "In argument:"), each pipe `.` as `.`: its
    deparse when that is one line, a name without backticks, { ... } for a block, <int> for a vector of more than
    one element, and for a longer expression its operator or function around an ellipsis, +... or pmax(...)."""
    if isinstance(e, Forwarded):
        e = e.expr
    def f(x):
        if any(isinstance(a, Dot) for _, a in x.args) or isinstance(x.fn, Dot):
            return Lang(_walk(Sym(".") if isinstance(x.fn, Dot) else x.fn, f),
                        [(n, Sym(".") if isinstance(a, Dot) else _walk(a, f)) for n, a in x.args])
        return None
    if isinstance(e, _Literal):
        e = e.value
    if isinstance(e, Dot):
        return "."
    if isinstance(e, Sym):
        return e.name
    if isinstance(e, RVector):
        return _vector_label(e)
    e = _walk(e, f)
    if not isinstance(e, Lang):
        return deparse(e)
    fn = e.fn.name if isinstance(e.fn, Sym) else None
    if fn == "{":
        return "{ ... }"
    lines = deparse_lines(e)
    if len(lines) == 1:
        return lines[0]
    if fn in _ELLIPSIS_OPERATORS:
        return fn + "..."
    if fn == "(":
        return "(...)"
    if fn in ("[", "[["):
        return "...[]" if fn == "[" else "...[[]]"
    if fn in _UNLABELLED or fn is None and not _package_function(e.fn):
        raise NotSupported("naming a column by this long expression")
    return (deparse_symbol(fn) if fn is not None else deparse(e.fn)) + "(...)"


# (dplyr 1.2.1: v - {1L} is "-...", v / {1L} is "`/`(...)")
_ELLIPSIS_OPERATORS = frozenset(("+", "-", "*", "&", "|", "&&", "||", "==", "!=", "<", ">", "<=", ">=", "!"))
_UNLABELLED = frozenset(("function", "if", "for", "while", "repeat", "~", "<-", "<<-", "=", "$", "@", "::", ":::", "?"))
_LABELS = {"integer": "<int>", "double": "<dbl>", "character": "<chr>", "logical": "<lgl>", "complex": "<cpl>"}


def _package_function(e):
    return isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name in ("::", ":::")


def _vector_label(v):
    """A value among the arguments, as do.call() passes one: tibble's name for its type, or a single value itself."""
    if v is NULL:
        return "NULL"
    attrs = set(v.attrs or ())
    if attrs == {"levels", "class"} and list(v.attrs["class"].data) == ["factor"]:
        return "<fct>"
    if attrs == {"class"} and list(v.attrs["class"].data) == ["Date"]:
        return "<date>"
    if attrs - {"names"} or attrs and len(v.data) == 1 or v.type not in _LABELS:
        raise NotSupported("naming a column by a value with attributes")
    return deparse(v) if len(v.data) == 1 else _LABELS[v.type]


def column_name(name, e):
    """The column an argument makes: its name, or .data$v's own column, or its label."""
    if name is not None:
        return name
    x = e.expr if isinstance(e, Forwarded) else e
    i = _pronoun_index(x)
    if isinstance(i, RVector) and i.type == "character" and len(i.data) == 1 and i.data[0] is not None:
        return i.data[0]
    return deparse_arg(e)


def argument_text(name, e):
    """The argument as dplyr's "In argument:" line shows it."""
    return deparse_arg(e) if name is None else "%s = %s" % (name, deparse_arg(e))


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
    """expr with each .data[[i]]'s i replaced by its value, evaluated now in sess.frame, the caller's environment."""
    def f(e):
        inner = e.args[0][1] if len(e.args) == 1 else None
        if isinstance(e.fn, Sym) and isinstance(inner, Lang) and isinstance(inner.fn, Sym):
            if e.fn.name == "!" and inner.fn.name == "!":
                # (rlang's injection operator here, never two negations)
                raise NotSupported("!! in a dplyr verb's argument")
            if e.fn.name == "{" and inner.fn.name == "{" and len(inner.args) == 1 and isinstance(inner.args[0][1], Sym):
                raise NotSupported("{{ }} in a dplyr verb's argument")
        i = _pronoun_index(e)
        if i is None or e.fn.name != "[[" or isinstance(i, RVector):
            return None
        return Lang(e.fn, [e.args[0], (None, sess.evaluate(i))])
    return _walk(expr, f)


def _call_text(call):
    """A failing call as rlang names it after "Caused by error in" (dplyr 1.2.1): f() for a function's, whatever its
    arguments, if (x) ... for an if, an operator's or an index's whole."""
    fn = call.fn.name if isinstance(call.fn, Sym) else None
    if fn == "if":
        return "if (%s) ..." % deparse(call.args[0][1])
    if fn is not None and syntactic(fn):
        return fn + "()"
    if fn == "%%" and len(call.args) == 2:
        return " %% ".join(deparse(a) for _, a in call.args)
    return "\n".join(line.rstrip() for line in deparse_lines(call))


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
# (and that mask, None where across() and pick() can't be used)
MASKS = []


class ColumnFrame(EnvFrame):
    """An environment of a mask's columns, over the caller's: what a function written in a verb's argument is made in,
    and what an argument that calls or makes the program's functions is evaluated in."""


def column_frame(sess, mask):
    frame = ColumnFrame(sess.frame, None)
    frame.bindings.update(mask.scope())
    sess.note_bindings(frame.bindings)
    return frame


def _calls_functions(sess, e):
    """Whether e makes a function or an environment, or names one of the program's functions: these need the columns
    in an environment of their own."""
    if isinstance(e, Sym):
        v, _ = sess._binding(e.name, sess.frame)
        while isinstance(v, _Promise) and v.value is not UNFORCED:
            v = v.value
        return isinstance(v, RClosure) or isinstance(v, _Promise) and isinstance(v.expr, Lang) and \
            isinstance(v.expr.fn, Sym) and v.expr.fn.name == "function"
    return isinstance(e, Lang) and (isinstance(e.fn, Sym) and e.fn.name in ("function", "local") or _calls_functions(sess, e.fn) or
                                    any(_calls_functions(sess, a) for _, a in e.args))


def _in_mask(sess, mask, expr, verb):
    """expr's value with the mask's columns as variables."""
    if not sess.scopes and sess.data_columns is None and _calls_functions(sess, expr):
        held, sess.frame = sess.frame, column_frame(sess, mask)
        try:
            return jumps(sess, expr, verb is not None)
        finally:
            sess.frame = held
    sess.scopes.append((mask.scope(), len(sess.stacks)))
    try:
        return jumps(sess, expr, verb is not None)
    finally:
        sess.scopes.pop()


def jumps(sess, expr, known=True):
    """expr's value, where a break, next or return that would leave the verb's argument is R's error (refused where
    R's call in it isn't known)."""
    try:
        return sess.evaluate(expr)
    except (_LoopJump, _ReturnJump) as jump:
        if not known:
            raise NotSupported("break, next or return out of this function's argument")
        if isinstance(jump, _ReturnJump):
            raise RError("no function to return from, jumping to top level")
        raise RError("no loop for break/next, jumping to top level")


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
    # (what across() reads: dplyr takes an unnamed one apart, and calls the functions of any other)
    mask.expr, mask.verb = expr if argname is None else None, verb
    try:
        # (.data$x and .data[["x"]] run as written: the pronoun's own $ and [[ (pronoun_get) give the column even
        # where the expression assigned x itself, dplyr 1.2.1: mutate(d, z = {x <- 9; .data$x}) is d$x)
        SIZES.append(mask.size)
        MASKS.append(mask if verb is not None else None)
        try:
            return _in_mask(sess, mask, expr, verb)
        finally:
            SIZES.pop()
            MASKS.pop()
    except RlangError as err:
        if verb is None or err.message == OUTSIDE:
            raise
        # (a dplyr function's error inside the argument; a verb's own says nothing of the group)
        inner = err.message.startswith("ℹ In argument")
        raise RlangError("ℹ In argument: `%s`.\n%sCaused by error in `%s()`:\n%s%s" % (
            argument_text(argname, expr), "" if group is None or inner else "ℹ In group %s.\n" % group, err.fn,
            "" if err.message.startswith("ℹ") else "! ", err.message), call, verb)
    except RError as err:
        if verb is None:
            if isinstance(err, _NoColumn):
                raise NotSupported("the .data pronoun outside a dplyr verb")
            raise
        arg = argument_text(argname, expr)
        # (a stop() in the expression itself is no call's, though a function called the verb: "Caused by error:")
        own = err.call is None or err.call is sess.stop_call()
        where = "" if own else _call_text(err.call)
        if where:
            # (rlang quotes a call with a backtick in it in two)
            where = " in `` %s ``" % where if "`" in where else " in `%s`" % where
        within = "" if group is None or getattr(err, "ungrouped", False) else "\u2139 In group %s.\n" % group
        raise RlangError("\u2139 In argument: `%s`.\n%sCaused by error%s:\n! %s" % (arg, within, where, err.message),
                         call, verb)
