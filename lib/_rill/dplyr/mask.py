"""Data masking for the verbs (design/rill.md §5.8): an argument is evaluated where the data's columns are
variables, enclosed by the caller's environment, as with() does (withdata.py's scopes).  The .data pronoun:
.data$x and .data[["x"]] name a column even where a variable of the same name exists; in .data[[i]], i is evaluated
in the caller's environment, never the mask's, when the argument is taken (as rlang injects it, so an error there
is the caller's and messages show the name), and must give one column's name.  A column .data lacks is an error
when (and only if) that lookup runs: .data is a list of class rill_data_pronoun whose $ and [[ methods
(pronoun_get, in dplyr's METHODS) look the name up.

An argument is code and the place where it was written, which decides what its names mean (quosure()):
- code in the verb's own call sees the columns, then what the call itself sees: the columns of a verb or with() around
  it, the function's variables;
- {{ x }}, and an argument that came through `...` or as ..1, is the caller's code (a Quosure): wherever the verb uses
  it, it sees the columns of the verb that took it, then the caller's variables, never those of a verb or with() that
  stands between;
- any other use of a function's argument is its value, which R's promise has without any column (eval's loop);
- an argument whose promise was already forced is that value.

Scoped to the verbs' arguments: no general rlang (no quosures as values, no !!, := or across()).
"""

import contextlib
import re

from ..eval import (EMPTY_DOT, Embraced, MISSING, UNFORCED, NO_JUMP, NotSupported, RError, _DataPromise, _dot_index, _Entry, _Literal,
                    _LoopJump,
                    _Promise, is_plain)
from ..deparse import deparse, deparse_lines
from ..fmt import DEPARSE_CUTOFF, deparse_symbol, syntactic
from ..values import NULL, Formals, Lang, RBuiltin, RClosure, RList, RVector, Sym
from .rlang import RlangError


class MaskScope(dict):
    """A mask's columns as one of Session.scopes (Session.masked)."""
    quosure = True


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
        scope = MaskScope(self.cols)
        scope[".data"] = RList([self.cols[k] for k in self.order],
                               {"names": RVector("character", list(self.order)),
                                "class": RVector("character", [PRONOUN_CLASS])})
        scope[".env"] = RList([], {"class": RVector("character", [ENV_CLASS])})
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


PRONOUN_CLASS = "rill_data_pronoun"
ENV_CLASS = "rill_env_pronoun"


class Dot(_Promise):
    """The pipe's `.`: lhs as one promise (attach.py's pipe), shown as `.` wherever an argument is deparsed."""
    __slots__ = ()


class Quosure(_Entry):
    """Code with the environment it was written in.  As one of a verb's arguments, evaluate() runs it; inside one, the
    evaluator enters it wherever it stands.  Evaluated afresh each time (once in each group, in each call lapply()
    makes), never through the promise R keeps for the argument, which has one value (dplyr 1.2.1:
    f <- function(d, ...) summarise(d, ...); f(group_by(d, g), s = sum(v)))."""
    __slots__ = ("expr", "env")

    def __init__(self, expr, env):
        self.expr = expr
        self.env = env

    def enter(self, sess, konts):
        konts.append(("environment", sess.frame, sess.scopes, sess.data_columns, Embraced(self.expr), None))
        sess.frame, sess.data_columns = self.env, None
        sess.scopes = [MASKS[-1]] if MASKS and MASKS[-1] is not None else []
        return "eval", self.expr, None


# (the mask of each running verb's argument, innermost last, as an entry of Session.scopes; None: no columns, select())
MASKS = []


@contextlib.contextmanager
def written_in(sess, env):
    """The session where code written in env, outside any data, is evaluated."""
    saved = sess.frame, sess.scopes, sess.data_columns
    sess.frame, sess.scopes, sess.data_columns = env, [], None
    try:
        yield
    finally:
        sess.frame, sess.scopes, sess.data_columns = saved


# (the verbs' own options: evaluated as a function's arguments are, once, never among the data's columns)
_COUNTING = ("sort", "name", "wt", ".drop")
OPTIONS = {"count": _COUNTING, "tally": _COUNTING, "group_by": (".add", ".drop"), "summarise": (".groups", ".by"),
           "tibble": (".rows", ".name_repair")}


# (the verbs whose arguments are selections)
SELECTING = ("select", "drop_na")


def quosures(sess, args, verb):
    """A verb's arguments [(name, expression)] as the verb reads them (quosure()), without the empty ones: of `...`,
    or {{ x }} of an x that got no argument (dplyr 1.2.1: f <- function(x) select(d, {{ x }}); f() selects nothing)."""
    out = []
    for i, (name, e) in enumerate(args):
        q = quosure(sess, e, name, verb)
        if q is EMPTY_DOT or q is MISSING and e is not MISSING:
            if name is not None or verb == "tibble" and i < len(args) - 1:
                # (tibble() leaves out only its last one)
                raise NotSupported("an empty argument of %s()" % verb)
            continue
        out.append((name, q))
    return out


def quosure(sess, e, name, verb):
    """e, a verb's argument, as the verb reads it: the expression itself where it was written in the verb's own call,
    else a Quosure, or its value when it has one; each {{ x }} in it is x's quosure and each .data[[i]] has i's value,
    found here in i's own environment.  An option of the verb's (OPTIONS) is evaluated as any function's argument."""
    if isinstance(e, Sym) and _dot_index(e.name) is not None:
        # (..1 alone is that argument, as `...` would hand it over: mutate(d, z = ..1))
        e = _dot_argument(sess, e.name)
    if isinstance(e, _Literal):
        # (a value do.call() passed)
        e = e.value
    if name in OPTIONS.get(verb, ()) or isinstance(e, (Dot, Quosure)):
        return e
    if isinstance(e, _Promise):
        return _argument_code(sess, e, verb)
    return _injected(sess, e, verb)


def _dot_argument(sess, name):
    """The argument ..1 is."""
    dots, k = sess._dots(sess.frame), _dot_index(name)
    if dots is None:
        raise RError("'...' used in an incorrect context")
    if len(dots) < k:
        # (rlang's own message: "1 elements", where R's ..1 says "1 element", R 4.5.3)
        raise RError("the ... list contains fewer than %d elements" % k)
    return sess._dot(name, k, sess.frame)


def _argument_code(sess, e, verb):
    """The quosure of promise e, a function's argument; its value where it has one (R's list(...), say, or x itself
    evaluated it: f <- function(x) { x; mutate(d, z = {{ x }}) }, dplyr 1.2.1)."""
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
    code = e.expr if e.value is UNFORCED else e.value
    if isinstance(code, Quosure):
        # (lapply(frames, mutate, z = {{ x }}) in another verb's argument)
        return code
    if e.value is not UNFORCED or not isinstance(code, (Sym, Lang)):
        if isinstance(code, _Literal):
            code = code.value
        if not (code is NULL or isinstance(code, (RVector, RList, RClosure, RBuiltin))):
            raise NotSupported("this kind of value as a dplyr verb's argument")
        return code
    if isinstance(e, _DataPromise) and e.env is sess.frame:
        # (written where the verb runs, beside a with() or in another verb, lapply() say having called this one: it
        # sees that data too, as code in the verb's own call does)
        return _injected(sess, code, verb)
    with written_in(sess, e.env):
        code = _injected(sess, code, verb)
    return Quosure(code, e.env) if isinstance(code, (Sym, Lang)) else code


def _embraced(e):
    """The name in {{ name }}, or None for any other expression."""
    for _ in range(2):
        if not (isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == "{" and len(e.args) == 1):
            return None
        e = e.args[0][1]
    if not isinstance(e, Sym):
        # (rlang's error)
        raise RError("`arg` must be a symbol")
    return e.name


def _has_quosure(e):
    return isinstance(e, Quosure) or isinstance(e, Lang) and (_has_quosure(e.fn) or any(_has_quosure(a) for _, a in e.args))


def _embraced_code(sess, name, verb):
    """What {{ name }} stands for: the argument's quosure, a variable's value, or MISSING."""
    if _dot_index(name) is not None:
        v = _dot_argument(sess, name)
    else:
        v = next((scope[name] for scope, _ in reversed(sess.scopes) if name in scope), None)
        if v is None:
            v, _ = sess._binding(name, sess.frame)
        if v is None:
            v = sess.values.get(name)
        if v is None:
            raise NotSupported("{{ }} around a name that is no variable")
    if v is MISSING:
        return v
    if isinstance(v, _Promise):
        return _argument_code(sess, v, verb)
    if not (v is NULL or isinstance(v, (RVector, RList, RClosure))):
        raise NotSupported("{{ }} around this kind of value")
    return v


# (how tightly R's operators bind, loosest first, ?Syntax: rlang puts an embraced operand that binds less in parentheses)
_BINDS = {op: k for k, ops in enumerate((("|", "||"), ("&", "&&"), ("==", "!=", "<", ">", "<=", ">="), ("+", "-"),
                                         ("*", "/"), ("%%", "%/%", "%in%"), (":",), ("^",))) for op in ops}
# (a unary sign stands between : and ^, and ! between & and the comparisons)
_UNARY = {"-": 6.5, "+": 6.5, "!": 1.5}


def _operator(e):
    """How tightly the operator of call e binds, None when e is no such call."""
    fn = e.fn.name if isinstance(e, Lang) and isinstance(e.fn, Sym) else None
    if isinstance(e, Lang) and len(e.args) in (1, 2):
        return (_UNARY if len(e.args) == 1 else _BINDS).get(fn)
    return None


def _operand(x, i, w):
    """w, the code of an embraced operand i of call x (None: x's function), in parentheses where it needs them."""
    if not isinstance(w, Lang):
        return w
    fn, inner = getattr(x.fn, "name", None), _operator(w)
    if i is None or i == 0 and fn in ("[", "[[", "$", "@"):
        if getattr(w.fn, "name", None) in ("if", "function", "for", "while", "repeat", "~", "<-", "<<-", "=", "?"):
            raise NotSupported("naming a column by {{ }} of this expression")
        loose = inner is not None or str(getattr(w.fn, "name", "")).startswith("%")
    else:
        outer = _operator(x)
        if outer is None:
            return w
        if getattr(w.fn, "name", None) in ("if", "function", "for", "while", "repeat", "~", "<-", "<<-", "=", "?"):
            raise NotSupported("naming a column by {{ }} of this expression")
        if inner is None:
            return w
        if len(w.args) == 2:
            # (one that binds as tightly: the left operand of a left-associative operator needs none, the right one
            # does, and both of a comparison)
            tight = len(x.args) == 2 and (outer == _BINDS["=="] or (i == 1) != (fn == "^"))
            loose = inner < outer or tight and inner == outer
        else:
            loose = len(x.args) == 2 and i == 0 and inner < outer
    return Lang(Sym("("), [(None, w)]) if loose else w


def as_written(e):
    """e with each quosure as its code and each pipe `.` as `.`, as rlang's labels and errors show it."""
    if isinstance(e, Quosure):
        return as_written(e.expr)
    if isinstance(e, Dot):
        return Sym(".")

    def part(x, i, a):
        if isinstance(a, Quosure):
            return _operand(x, i, as_written(a))
        return _value_code(a) if isinstance(a, (RVector, RList, RClosure, RBuiltin)) else as_written(a)

    def f(x):
        parts = [(None, x.fn), *x.args]
        if not any(isinstance(a, (Dot, Quosure, RVector, RList, RClosure, RBuiltin)) for _, a in parts):
            return None
        shown = [(n, part(x, i - 1 if i else None, a)) for i, (n, a) in enumerate(parts)]
        return Lang(shown[0][1], shown[1:])
    return _walk(e, f)


def _value_code(v):
    """The code a value inside an expression, an argument already evaluated, is shown as: c(7, 8)[1], 1:2 + 1."""
    if v is NULL or isinstance(v, RVector) and len(v.data) == 1 and not v.attrs:
        return v
    if isinstance(v, RVector) and v.data and not v.attrs and len(v.data) < DEPARSE_CUTOFF:
        from ..apply import vector_expr
        code = vector_expr(v)
        if code is not None:
            return code
    raise NotSupported("naming a column by an expression with this value in it")


def deparse_arg(e, short=False):
    """e as rlang labels an expression (an unnamed argument's column, "In argument:"), each pipe `.` as `.` and each
    {{ x }} as x's code: its deparse when that is one line, a name without backticks, { ... } for a block, <int> for a
    vector of more than one element, and for a longer expression its operator or function around an ellipsis, +... or
    pmax(...)."""
    e = as_written(e)
    if isinstance(e, _Literal):
        e = e.value
    if isinstance(e, Sym):
        return e.name
    if isinstance(e, RVector):
        return _vector_label(e)
    if not isinstance(e, Lang):
        return deparse(e)
    fn = e.fn.name if isinstance(e.fn, Sym) else None
    if fn == "{":
        return "{ ... }"
    lines = deparse_lines(e)
    if len(lines) == 1:
        return lines[0]
    if short and len(e.args) == 2 and (fn in _BINDS or fn is not None and fn[0] == "%"):
        raise NotSupported("naming a tibble() column by this long expression")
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


def column_name(name, e, short=False):
    """The column an argument makes: its name, or .data$v's own column, or its label.  short: tibble()'s, which cuts an
    operator's long operands down (1 - ... where mutate() has -...)."""
    if name is not None:
        return name
    col = pronoun_name(name, e)
    return deparse_arg(e, short) if col is None else col


def pronoun_name(name, e):
    """v when an unnamed argument is .data$v or .data[["v"]], else None."""
    i = _pronoun_index(e.expr if isinstance(e, Quosure) else e) if name is None else None
    if isinstance(i, RVector) and i.type == "character" and len(i.data) == 1 and i.data[0] is not None:
        return i.data[0]
    return None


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


# (calls that keep an argument's code, where rlang would put a quosure in it: refused rather than read as blocks)
_QUOTING = ("function", "~", "quote", "bquote", "substitute", "expression")


def _has_embraced(e):
    return isinstance(e, Lang) and (_embraced(e) is not None or _has_embraced(e.fn) or any(_has_embraced(a) for _, a in e.args))


def _injected(sess, expr, verb):
    """expr, code of the environment the session is in, with each {{ x }} as what it stands for and each .data[[i]]'s i
    replaced by its value, evaluated now; MISSING when expr is {{ x }} of an x that got no argument."""
    name = _embraced(expr)
    if name is not None:
        return _embraced_code(sess, name, verb)

    def f(e):
        name = _embraced(e)
        if name is not None:
            v = _embraced_code(sess, name, verb)
            if v is MISSING:
                raise NotSupported("{{ }} of a missing argument inside an expression")
            return v
        fn = e.fn.name if isinstance(e.fn, Sym) else None
        if fn == "!" and len(e.args) == 1 and isinstance(e.args[0][1], Lang) and getattr(e.args[0][1].fn, "name", None) == "!":
            # (rlang's injection operator here, never two negations)
            raise NotSupported("!! in a dplyr verb's argument")
        if fn in _QUOTING and any(_has_embraced(a) for _, a in e.args):
            raise NotSupported("{{ }} inside %s in a dplyr verb's argument" % fn)
        if fn == ":=":
            raise NotSupported(":= in a dplyr verb")
        if fn == "c" and verb in SELECTING:
            # (a selection's c() takes its caller's `...`, and leaves out what is empty)
            kept = []
            for n, a in e.args:
                if isinstance(a, Sym) and a.name == "...":
                    kept += [(m, _argument_code(sess, b, verb) if isinstance(b, _Promise) else b)
                             for m, b in sess._expand_dots([(n, a)])]
                else:
                    kept.append((n, a if _embraced(a) is None else _embraced_code(sess, _embraced(a), verb)))
            kept = [(n, a) for n, a in kept if a is not MISSING and a is not EMPTY_DOT]
            if len(kept) != len(e.args) or any(a is not b for (_, a), (_, b) in zip(kept, e.args)):
                return _walk(Lang(e.fn, kept), f)
        i = _pronoun_index(e)
        if i is None or fn != "[[" or isinstance(i, RVector):
            return None
        return Lang(e.fn, [e.args[0], (None, sess.evaluate(i))])
    return _walk(expr, f)


def _call_text(call):
    """A failing call as rlang names it after "Caused by error in" (dplyr 1.2.1): f() for a function's, whatever its
    arguments, if (x) ... for an if, an operator's or an index's whole."""
    call = as_written(call)
    fn = call.fn.name if isinstance(call.fn, Sym) else None
    if fn == "{":
        raise NotSupported("an error in a block given as {{ }}")
    if fn == "if":
        return "if (%s) ..." % deparse(call.args[0][1])
    if fn is not None and syntactic(fn):
        return fn + "()"
    if fn in ("%%", "%/%", "/") and len(call.args) == 2:
        return (" %s " % fn).join(deparse(a) for _, a in call.args)
    return "\n".join(line.rstrip() for line in deparse_lines(call))


class _NoColumn(RError):
    pass


def pronoun_get(sess, call, args):
    """`$.rill_data_pronoun` and `[[.rill_data_pronoun`: the column named, or rlang's error naming the lookup."""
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


def env_get(sess, call, args):
    """.env$x and .env[["x"]]: the variable x of the code around the verb, never a column."""
    key = call.args[1][1] if call.fn.name == "$" else args[1][1] if len(args) == 2 and args[1][0] is None else None
    if isinstance(key, RVector) and key.type == "character" and len(key.data) == 1 and key.data[0]:
        key = Sym(key.data[0])
    if not isinstance(key, Sym) or not sess.masked():
        raise NotSupported("the .env pronoun used like this")
    with written_in(sess, sess.frame):
        return run(sess, key)


def check_env(e, any_use=False):
    """Refuse a pronoun in e other than as .data$x or .data[["x"]], and so .env: Rill's .data is a list of a class of its
    own, and it has no value for .env (any_use: refuse these uses of .env too)."""
    if isinstance(e, Quosure):
        check_env(e.expr, any_use)
    elif isinstance(e, Sym):
        if e.name in (".data", ".env"):
            raise NotSupported("the %s pronoun used like this" % e.name)
    elif isinstance(e, Lang):
        args = [a for _, a in e.args]
        if isinstance(e.fn, Sym) and e.fn.name in ("$", "[[") and len(args) == 2 and isinstance(args[0], Sym) and \
                args[0].name in ((".data",) if any_use else (".data", ".env")):
            args = args[1:]
        for a in (e.fn, *args):
            check_env(a, any_use)
    elif isinstance(e, Formals):
        for _, a in e.items:
            check_env(a, any_use)


def _symbols(e):
    """The names code written as e reads, those of the callers' code in it too."""
    if isinstance(e, Quosure):
        return _symbols(e.expr)
    if isinstance(e, Sym):
        return {e.name}
    if isinstance(e, Lang):
        return _symbols(e.fn).union(*(_symbols(a) for _, a in e.args))
    return set()


def _frame_calls(e):
    """The calls of the functions whose code e holds."""
    if isinstance(e, Quosure):
        return [getattr(e.env, "call", None)] + _frame_calls(e.expr)
    if isinstance(e, Lang):
        return _frame_calls(e.fn) + [c for _, a in e.args for c in _frame_calls(a)]
    return []


def _evals(sess, call):
    """Whether call is an eval()'s that is running."""
    return any(k[0] == "environment" and k[5] is not None and k[5].call is call for konts in sess.stacks for k in konts)


def failing_call(sess, err, expr):
    """ " in `f()`" for the call rlang names after "Caused by error", "" where it names none: an error of the argument's
    own code is no call's, though a function called the verb or wrote the code (dplyr 1.2.1).  A variable that isn't
    found is the code's own when the code names it, and a function's when only the promise of its argument does:
    f <- function(x = nope) mutate(d, z = x) is "in `f()`", with {{ x }} it is not."""
    from ..errors import stop_call
    stop, call = stop_call(sess), err.call
    own = call is None or call is stop
    if not own and _evals(sess, call):
        # (the eval() the verb was called in)
        return ""
    name = re.match("(?:object '(.*)' not found|argument \"(.*)\" is missing, with no default)$", err.message)
    if name and call is not None:
        calls = _frame_calls(expr) + [getattr(sess.frame, "call", None)]
        if own or any(call is c for c in calls):
            own = (name.group(1) or name.group(2)) in _symbols(expr)
    if own:
        return ""
    return _in_call(call)


def _warning_call(call):
    """The same for a warning; one in the function of an apply function's is under the call that runs it (R 4.5.3)."""
    if call is None:
        return ""
    runs = {"sapply": "lapply", "tapply": "lapply", "Map": "mapply"}.get(getattr(call.fn, "name", None))
    return _in_call(call) if runs is None else " in `%s()`" % runs


def _in_call(call):
    if is_plain(call):
        raise NotSupported("the call of an error or a warning inside a function R's own code calls, in a dplyr verb's argument")
    if type(getattr(call, "shown", None)) is Lang:
        # (lapply's FUN(X[[i]], ...))
        call = call.shown
    where = _call_text(call)
    # (rlang quotes a call with a backtick in it in two)
    return " in `` %s ``" % where if "`" in where else " in `%s`" % where


# (the size of the mask each running expression sees, innermost last: n()'s answer)
SIZES = []


def run(sess, expr):
    """expr's value.  A break or next in it finds no loop, whatever is around the verb (dplyr 1.2.1)."""
    try:
        return sess.evaluate(expr)
    except _LoopJump as jump:
        err = RError("no loop for break/next, jumping to top level", (jump.state or NO_JUMP)[0])
        err.callless = err.call is None
    raise err


def option(sess, expr):
    """The value of one of a verb's own options (OPTIONS)."""
    try:
        return sess.evaluate(expr)
    except _LoopJump:
        raise NotSupported("break or next in an option of a dplyr verb")


# (the warnings of each running verb's arguments, innermost last: the first one's text, and one entry for each)
WARNED = []
WARNING = ("rlang_warning", "warning", "condition")


class VerbWarning(str):
    """The text of a verb's warning."""
    __slots__ = ()


def warning_once(sess, steps):
    """A verb's steps, then the one warning it gives for all of its arguments' (dplyr 1.2.1); none when it fails."""
    held, value = [], None
    try:
        while True:
            WARNED.append(held)
            try:
                e = steps.send(value)
            except StopIteration as end:
                result = end.value
                break
            finally:
                WARNED.pop()
            value = yield e
    finally:
        steps.close()
    if held:
        verb, text = held[0]
        if len(held) == 1:
            text = "There was 1 warning in `%s()`.\n%s" % (verb, text)
        else:
            text = ("There were %d warnings in `%s()`.\nThe first warning was:\n%s\n\u2139 Run `dplyr::last_dplyr_warnings()` "
                    "to see the %d remaining warning%s." % (len(held), verb, text, len(held) - 1, "s"[len(held) == 2:]))
        text = VerbWarning(text)
        if sess.handlers is not None:
            from ..conditions import warned
            if sess.handlers[0].suppresses() or warned(sess, text, None, True, WARNING):
                return result
        sess.queue_warning(text, None)
    return result


@contextlib.contextmanager
def _collecting(sess, expr, verb, argname, group):
    """While a verb's argument is evaluated: its errors and warnings go to no handler outside the verb, whose own error
    or warning those get, and its warnings are held (warning_once)."""
    handlers, queued = sess.handlers, sess.warnings
    if handlers is not None:
        from ..conditions import VERB
        sess.handlers = (VERB, handlers)
    sess.warnings = raised = []
    try:
        yield
    finally:
        sess.handlers, sess.warnings = handlers, queued
    for call, message in raised:
        text = ""
        if not WARNED[-1]:
            if isinstance(message, VerbWarning):
                raise NotSupported("a dplyr verb's warning inside another verb's argument")
            text = "\u2139 In argument: `%s`.\n%sCaused by warning%s:\n! %s" % (
                argument_text(argname, expr), "" if group is None else "\u2139 In group %s.\n" % group,
                _warning_call(call), message)
        WARNED[-1].append((verb, text))


def evaluate(sess, mask, expr, verb=None, call=None, argname=None, group=None):
    """expr's value with the mask's columns as variables.  An error in it is dplyr's: "ℹ In argument: `expr`.",
    for a group "ℹ In group i: `g = key`.", then "Caused by error in `call`:" (or "Caused by error:" without one)
    and the error's own message."""
    if isinstance(expr, Quosure):
        with written_in(sess, expr.env):
            return evaluate(sess, mask, expr.expr, verb, call, argname, group)
    check_env(expr)
    try:
        # (.data$x and .data[["x"]] run as written: the pronoun's own $ and [[ (pronoun_get) give the column even
        # where the expression assigned x itself, dplyr 1.2.1: mutate(d, z = {x <- 9; .data$x}) is d$x)
        MASKS.append((mask.scope(), len(sess.stacks)))
        sess.scopes.append(MASKS[-1])
        SIZES.append(mask.size)
        try:
            if verb is None:
                return run(sess, expr)
            with _collecting(sess, expr, verb, argname, group):
                return run(sess, expr)
        finally:
            SIZES.pop()
            sess.scopes.pop()
            MASKS.pop()
    except RlangError as err:
        if verb is None:
            raise
        # (another verb's error in this one's argument: under it, as this one's cause)
        # (its group line is the one of the innermost verb whose argument failed, none when that one has no groups,
        # dplyr 1.2.1: mutate(group_by(d, g), z = nrow(filter(e, nope))) names no group; a
        # selection has no groups to name and leaves this verb's)
        lines = err.message.split("\n")
        if lines[0].startswith("\u2139 In argument: ") and err.fn not in SELECTING:
            inner = re.match("\u2139 In group (.*)\\.$", lines[1]) if len(lines) > 1 else None
            group = inner and inner.group(1)
        raise RlangError("\u2139 In argument: `%s`.\n%sCaused by error%s" % (
            argument_text(argname, expr), "" if group is None else "\u2139 In group %s.\n" % group,
            err.top_level()[len("Error"):]), call, verb)
    except RError as err:
        if verb is None:
            if isinstance(err, _NoColumn):
                raise NotSupported("the .data pronoun outside a dplyr verb")
            raise
        if "<object>" in err.message and _has_quosure(expr):
            raise NotSupported("an error's message that shows {{ }} as R keeps it")
        arg = argument_text(argname, expr)
        where = failing_call(sess, err, expr)
        within = "" if group is None else "\u2139 In group %s.\n" % group
        wrapped = RlangError("\u2139 In argument: `%s`.\n%sCaused by error%s:\n! %s" % (arg, within, where, err.message),
                             call, verb)
        wrapped.lacking = err.lacking
        raise wrapped
