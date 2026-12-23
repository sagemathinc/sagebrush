"""Data masking for the verbs (design/rill.md §5.8): an argument is evaluated where the data's columns are
variables, enclosed by the caller's environment, as with() does (withdata.py's scopes).  The .data pronoun:
.data$x and .data[["x"]] name a column even where a variable of the same name exists; in .data[[i]], i is evaluated
in the caller's environment, never the mask's, when the argument is taken (as rlang injects it, so an error there
is the caller's and messages show the name), and must give one column's name.  A column .data lacks is an error
when (and only if) that lookup runs: .data is a list of class rlang_data_pronoun whose $ and [[ methods
(pronoun_get, in dplyr's METHODS) look the name up.

Scoped to the verbs' arguments: no general rlang (no quosures, !!, {{ }} or across()).
"""

from ..eval import (_RELEASED, UNFORCED, NotSupported, RError, _DataPromise, _dot_index, _Literal, _missing_error,
                    _Promise)
from ..fmt import deparse, deparse_call_line
from ..values import MISSING, Lang, RList, RVector, Sym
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


class PassedSym(Sym):
    """A symbol a caller passed on to a verb (passed()), and the frame it means its variables in."""
    __slots__ = ("env",)


class PassedCall(Lang):
    """A call a caller passed on to a verb, as PassedSym."""
    __slots__ = ("env",)


class Embraced(_DataPromise):
    """{{ v }} inside a longer argument: the expression v was given, evaluated where the data's columns are
    variables, each time it is met (a group's rows are its own)."""
    __slots__ = ("origin",)

    @property
    def value(self):
        return UNFORCED

    @value.setter
    def value(self, value):
        pass

    @property
    def env(self):
        return self.origin

    @env.setter
    def env(self, env):
        if env is not _RELEASED:
            self.origin = env


def _with_env(e, env):
    if isinstance(e, Sym):
        out = PassedSym(e.name)
    elif isinstance(e, Lang):
        out = PassedCall(e.fn, e.args, e.attrs)
    else:
        return e
    out.env = env
    return out


def within(e, part):
    """part, an expression of the argument e, with the frame e means its variables in."""
    return _with_env(part, e.env) if isinstance(e, (PassedSym, PassedCall)) else part


def _braced(sess, e, frame):
    """For {{ v }} in a function: (what v is bound to there, or among the global variables,); else ().  v is never a
    column of the data (dplyr 1.2.1: f <- function(d, x = NULL) mutate(d, z = {{ x }}); f(d) makes no z)."""
    if frame is None:
        return ()
    for _ in range(2):
        if not (isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "{" and len(e.args) == 1):
            return ()
        e = e.args[0][1]
    if not isinstance(e, Sym):
        return ()
    value, _ = sess._binding(e.name, frame)
    if value is MISSING:
        raise _missing_error(e.name)
    return () if value is None else (value,)


def passed(sess, e, frame):
    """A verb's argument as whoever wrote it did: one a function passes on, through `...` or as {{ v }}, is that
    function's caller's expression, whose names are the data's columns first and its caller's variables next (dplyr
    1.2.1: f <- function(d, ...) mutate(d, ...); f(d, y = x * 2) is mutate(d, y = x * 2)).  One already
    evaluated is its value."""
    while True:
        if isinstance(e, Sym) and frame is not None and _dot_index(e.name) is not None:
            # (..1, an argument by itself, is the one passed on; inside a longer one it is its value)
            bound = (sess._dot(e.name, _dot_index(e.name), frame),)
        elif isinstance(e, _Promise):
            bound = () if isinstance(e, (Dot, _DataPromise)) else (e,)
        else:
            bound = _braced(sess, e, frame)
        if not bound:
            break
        p, = bound
        if not isinstance(p, _Promise):
            return p
        x = p.expr
        if p.value is not UNFORCED:
            # (R 4.5.3: f <- function(d, ...) { list(...); mutate(d, ...) }; f(d, y = x) has the variable x)
            return p.value
        if isinstance(x, _Literal) or not isinstance(x, (_Promise, Sym, Lang)):
            return x.value if isinstance(x, _Literal) else x
        frame = p.env
        e = _with_env(x, frame)
    # ({{ v }} inside it)

    def f(x):
        if not any(_braced(sess, a, frame) for _, a in x.args):
            return None
        args = []
        for n, a in x.args:
            v = passed(sess, a, frame) if _braced(sess, a, frame) else _walk(a, f)
            args.append((n, Embraced(v, v.env) if isinstance(v, (PassedSym, PassedCall)) else v))
        return Lang(_walk(x.fn, f), args)
    out = _walk(e, f)
    return out if out is e or not isinstance(e, PassedCall) else _with_env(out, e.env)


_COMPARISONS = ("==", "!=", "<", ">", "<=", ">=")
_PRECEDENCE = {op: k for k, ops in enumerate((("~",), ("|", "||"), ("&", "&&"), ("!",), _COMPARISONS,
                                              ("+", "-"), ("*", "/"), ("%%", "%/%", "%in%"), (":",), ("^",)))
               for op in ops}


_VECTORS = {"double": "<dbl>", "integer": "<int>", "character": "<chr>", "logical": "<lgl>", "complex": "<cpl>"}


def _parenthesized(parent, i, a):
    """What {{ v }}, the i-th argument of parent, was given, in the parentheses it needs there."""
    def rank(x):
        if not (isinstance(x, Lang) and isinstance(x.fn, Sym)):
            return None
        # (a sign binds tighter than any operator but ^)
        return 8.5 if len(x.args) == 1 and x.fn.name in ("-", "+") else _PRECEDENCE.get(x.fn.name)
    outer, inner = rank(parent), rank(a)
    if inner is None:
        return a
    if outer is None:
        if i or not (isinstance(parent.fn, Sym) and parent.fn.name in ("[", "[[", "$", "@")):
            return a
    elif inner > outer or inner == 8.5 and (i or outer == 8.5):
        return a
    elif inner == outer and parent.fn.name not in _COMPARISONS and (i == 0) == (parent.fn.name != "^"):
        return a
    return Lang(Sym("("), [(None, a)])


def deparse_arg(e):
    """deparse(e), each pipe `.` shown as `.` and each {{ v }} as what v was given: a column's name, an error's "In
    argument"."""
    def show(a, x=None, i=0):
        if isinstance(a, Embraced):
            a = _parenthesized(x, i, a.expr)
        return Sym(".") if isinstance(a, Dot) else _walk(a, f)

    def f(x):
        if any(isinstance(a, (Dot, Embraced)) for _, a in x.args) or isinstance(x.fn, Dot):
            return Lang(show(x.fn), [(n, show(a, x, i)) for i, (n, a) in enumerate(x.args)])
        return None
    if isinstance(e, RVector) and len(e.data) != 1:
        # (a value where an expression was)
        if e.attrs or e.type not in _VECTORS:
            raise NotSupported("a column named after a value of this kind")
        return _VECTORS[e.type]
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
    whole = expr

    def f(e):
        i = _pronoun_index(e)
        if i is None or e.fn.name != "[[" or isinstance(i, RVector):
            return None
        i = _Promise(i, whole.env) if isinstance(whole, PassedCall) else i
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
        if isinstance(expr, (PassedSym, PassedCall)):
            run = _DataPromise(shown, expr.env)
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
