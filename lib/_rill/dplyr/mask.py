"""Data masking for the verbs (design/rill.md §5.8): an argument is evaluated where the data's columns are
variables, enclosed by the caller's environment, as with() does (withdata.py's scopes).  The .data pronoun:
.data$x and .data[["x"]] name a column even where a variable of the same name exists; in .data[[i]], i is evaluated
in the caller's environment, never the mask's, when the argument is taken (as rlang injects it, so an error there
is the caller's and messages show the name), and must give one column's name.  A column .data lacks is an error
when (and only if) that lookup runs: .data is a list of class rlang_data_pronoun whose $ and [[ methods
(pronoun_get, in dplyr's METHODS) look the name up.

An argument that calls or makes the program's own functions is evaluated in an environment of the columns instead
(column_frame): the functions then see what R's see.

An argument is code and the place where it was written, which decides what its names mean (quosure()):
- code in the verb's own call sees the columns, then what the call itself sees: the columns of a verb or with() around
  it, the function's variables;
- {{ x }}, and an argument that came through `...` or as ..1, is the caller's code (a Quosure): wherever the verb uses
  it, it sees the columns of the verb that took it, then the caller's variables, never those of a verb or with() that
  stands between;
- any other use of a function's argument is its value, which R's promise has without any column (eval's loop);
- an argument whose promise was already forced is that value.

Scoped to the verbs' arguments: no general rlang (no quosures as values, no !! or :=).
"""

import contextlib
import re

from ..eval import (EMPTY_DOT, MISSING, UNFORCED, EnvFrame, NotSupported, RError, _DataPromise, _dot_index, _Entry,
                    _Literal, _LoopJump, _Promise, _ReturnJump, _ScopedPromise, MaskScope, ended, still_there)
from ..deparse import deparse, deparse_lines
from ..errors import context_call
from ..fmt import DEPARSE_CUTOFF, deparse_symbol, syntactic, width
from ..values import NULL, Lang, RBuiltin, RClosure, RList, RVector, Sym
from ..withdata import _loop_around
from .rlang import OUTSIDE, RlangError


class Mask:
    """The columns an argument sees: the data's, then those an earlier argument of the same call made."""

    def __init__(self, cols, size=None, full=None, keys=()):
        self.cols = dict()
        self.order = []
        # (every name it has had a column of, or a NULL for, in the order of the first: a column that mutate() removes and
        # adds again keeps its place, dplyr 1.2.1)
        self.places = {}
        for name, col in cols:
            self.set(name, col)
        # (the rows the expression sees, which n() gives: the data's, or a group's)
        self.size = size if size is not None or not cols else len(cols[0][1].data)
        # (for a group's part: the whole columns by name, and the grouping variables, which across() reads)
        self.full, self.keys = full, keys
        self.expr = self.verb = None
        # (the columns each pick() of the running argument selects, by its arguments' identity: across.py)
        self.picks = {}
        # (what each selection in a function of .fns is read with, by its arguments' identity: across.py)
        self.sites = {}
        # (the environments of the columns made for it, column_frame())
        self.frames = []

    def set(self, name, col):
        self.places.setdefault(name)
        if name not in self.cols:
            self.order.append(name)
        self.cols[name] = col

    def drop(self, name):
        self.places.setdefault(name)
        if name in self.cols:
            del self.cols[name]
            self.order.remove(name)

    def scope(self):
        scope = Columns(self.cols)
        scope[".data"] = RList([self.cols[k] for k in self.order],
                               {"names": RVector("character", list(self.order)),
                                "class": RVector("character", [PRONOUN_CLASS])})
        if ".env" not in scope:
            scope[".env"] = _Promise(ENV_PRONOUN, None)
        return MaskScope(scope)


class _EnvPronoun(_Entry):
    """.env, the variables outside the data: it hides a variable of this name (dplyr 1.2.1: .env <- list(y = 9); y <- 2;
    mutate(data.frame(y = 1), z = .env$y) gives 2), as a column of this name hides it."""
    __slots__ = ()

    def enter(self, sess, konts):
        raise NotSupported("the .env pronoun")


ENV_PRONOUN = _EnvPronoun()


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


class Dot(_ScopedPromise):
    """The pipe's `.`: lhs (a _Piped) as one promise (attach.py's pipe), which sees the data around the pipe, shown
    as `.` wherever an argument is deparsed."""
    __slots__ = ()


class _Piped(_Entry):
    """lhs, not to be read as the argument's own code."""
    __slots__ = ("expr",)

    def __init__(self, expr):
        self.expr = expr

    def enter(self, sess, konts):
        return "eval", self.expr, None


class Quosure(_Entry):
    """Code with the environment it was written in.  As one of a verb's arguments, evaluate() runs it; inside one, the
    evaluator enters it wherever it stands.  Evaluated afresh each time (once in each group, in each call lapply()
    makes), never through the promise R keeps for the argument, which has one value (dplyr 1.2.1:
    f <- function(d, ...) summarise(d, ...); f(group_by(d, g), s = sum(v)))."""
    # data: the variables of a with() or of another verb around that code, under the verb's columns (Session._data()):
    # b <- function(d, ...) mutate(d, ...); with(list(k = 3), b(d, z = v + k)), dplyr 1.2.1
    __slots__ = ("expr", "env", "data")

    def __init__(self, expr, env, data=None):
        self.expr = expr
        self.env = env
        self.data = data

    def enter(self, sess, konts):
        konts.append(("environment", sess.frame, sess.scopes, sess.data_columns, UNFORCED, None))
        sess.frame, sess.scopes, sess.data_columns = self.env, *_around(self.data)
        if MASKS and MASKS[-1] is not None:
            sess.scopes.append(MASKS[-1])
        return "eval", self.expr, None


# (the mask of each running verb's argument, innermost last, as an entry of Session.scopes; None: no columns, select())
MASKS = []


def _around(data):
    if data is None:
        return [], None
    still_there(data)
    return list(data[0]), data[1]


@contextlib.contextmanager
def written_in(sess, env, data=None):
    """The session where code written in env, among data (Session._data()) or outside any, is evaluated."""
    saved = sess.frame, sess.scopes, sess.data_columns
    sess.frame, sess.scopes, sess.data_columns = env, *_around(data)
    try:
        yield
    finally:
        sess.frame, sess.scopes, sess.data_columns = saved


# (the verbs' own options: evaluated as a function's arguments are, once, never among the data's columns)
_COUNTING = ("sort", "name", "wt", ".drop")
_SLICING = ("n", "prop", "with_ties", "na_rm")
OPTIONS = {"count": _COUNTING, "tally": _COUNTING, "group_by": (".add", ".drop"), "summarise": (".groups", ".by"),
           "tibble": (".rows", ".name_repair"), "distinct": (".keep_all",), "rename_with": (".fn",),
           "slice_head": _SLICING, "slice_tail": _SLICING, "slice_min": _SLICING, "slice_max": _SLICING}


# (the verbs whose arguments are selections)
SELECTING = ("select", "drop_na", "rename", "rename_with", "relocate", "pull")


def quosures(sess, args, verb):
    """A verb's arguments [(name, expression)] as the verb reads them (quosure()), without the empty ones: of `...`,
    or {{ x }} of an x that got no argument (dplyr 1.2.1: f <- function(x) select(d, {{ x }}); f() selects nothing)."""
    out = []
    for i, (name, e) in enumerate(args):
        q = quosure(sess, e, name, verb)
        if q is EMPTY_DOT or q is MISSING and e is not MISSING:
            if name is not None or verb == "pull" or verb == "tibble" and i < len(args) - 1:
                # (tibble() leaves out only its last one; pull()'s is an error)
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
    if isinstance(e, _DataPromise) and e.env is sess.frame and sess._sees(e.data):
        # (written where the verb runs, beside a with() or in another verb, lapply() say having called this one: it
        # sees that data too, as code in the verb's own call does)
        return _injected(sess, code, verb)
    with written_in(sess, e.env, e.data):
        code = _injected(sess, code, verb)
    return Quosure(code, e.env, e.data) if isinstance(code, (Sym, Lang)) else code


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
    """e with f applied to each call in it, outermost first (f returns a replacement, or None to go inside).  A
    function's definition, a formula and quote() keep their own code, but for what f.in_definitions replaces in it."""
    if not isinstance(e, Lang):
        return e
    r = f(e)
    if r is not None:
        return r
    if isinstance(e.fn, Sym) and e.fn.name in ("function", "~", "quote"):
        inner = getattr(f, "in_definitions", None)
        return e if inner is None else _rewritten(e, inner)
    return Lang(_walk(e.fn, f), [(n, _walk(a, f)) for n, a in e.args])


def _rewritten(e, f):
    """e with f's replacements everywhere in it, e itself where there are none (its identity is a definition's)."""
    if not isinstance(e, Lang):
        return e
    r = f(e)
    if r is not None:
        return r
    fn, args = _rewritten(e.fn, f), [(n, _rewritten(a, f)) for n, a in e.args]
    return e if fn is e.fn and all(a is b for (_, a), (_, b) in zip(args, e.args)) else Lang(fn, args)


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
        return pronoun(e)

    def pronoun(e):
        i = _pronoun_index(e)
        if i is None or e.fn.name != "[[" or isinstance(i, RVector):
            return None
        return Lang(e.fn, [e.args[0], (None, sess.evaluate(i))])
    # (in a function's body too, where i is still the caller's: sapply(1, function(k) .data[[k]]) looks for a
    # variable k of the caller's, dplyr 1.2.1)
    f.in_definitions = pronoun
    return _walk(expr, f)


# (a call of 80 columns stays on its line, a longer one is broken: rill-tests/dplyr/test_10.R's long-failing-calls)
_CALL_LINE = 80


def _broken(text):
    """A failing call's text over two lines where one is too short for it: broken after the last comma or operator that
    fits (the first one, where a string before it is too long), the rest indented by four (dplyr 1.2.1).  What
    would need a third line is refused."""
    if len(text) <= _CALL_LINE:
        return text
    at, quote, last = 0, None, ""
    for i, ch in enumerate(text):
        if i > _CALL_LINE and at:
            break
        if quote:
            quote = None if ch == quote and last != "\\" else quote
            last = "" if last == "\\" else ch
        elif ch in "\"'`":
            quote, last = ch, ch
        elif ch == " " and re.search("(,|[^\\s\\w\"')\\]`.]+|%[^% ]*%)$", text[:i]):
            at = i
    rest = "    " + text[at + 1:]
    if not at or len(rest) > _CALL_LINE or "function(" in text:
        raise NotSupported("an error in a call this long")
    return text[:at] + "\n" + rest


def _call_text(call):
    """A failing call as rlang names it after "Caused by error in" (dplyr 1.2.1): f() for a function's, whatever its
    arguments, if (x) ... for an if, an operator's or an index's whole."""
    call = as_written(call)
    fn = call.fn.name if isinstance(call.fn, Sym) else None
    if isinstance(call.fn, Lang):
        # (a function given by an expression is no call's, but for x$f() and x[["f"]]())
        return deparse(call.fn) + "()" if getattr(call.fn.fn, "name", None) in ("$", "[[") else ""
    if fn == "if":
        return "if (%s) ..." % deparse(call.args[0][1])
    if fn is not None and syntactic(fn):
        return fn + "()"
    if fn in ("%%", "%/%", "/") and len(call.args) == 2:
        return (" %s " % fn).join(deparse(a) for _, a in call.args)
    lines = deparse_lines(call)
    if len(lines) > 1 and any(line.rstrip().endswith("{") for line in lines):
        raise NotSupported("an error in a call with a block")
    return _broken(" ".join(line.strip() for line in lines))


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


def failing_call(sess, err, expr):
    """ " in `f()`" for the call rlang names after "Caused by error", "" where it names none: an error of the argument's
    own code is no call's, though a function called the verb or wrote the code (dplyr 1.2.1).  A variable that isn't
    found is the code's own when the code names it, and a function's when only the promise of its argument does:
    f <- function(x = nope) mutate(d, z = x) is "in `f()`", with {{ x }} it is not."""
    from ..errors import stop_call
    stop, call = stop_call(sess), err.call
    own = call is None or call is stop
    name = re.match("(?:object '(.*)' not found|argument \"(.*)\" is missing, with no default)$", err.message)
    if name and call is not None:
        calls = _frame_calls(expr) + [getattr(sess.frame, "call", None)]
        if own or any(call is c for c in calls):
            own = (name.group(1) or name.group(2)) in _symbols(expr)
    # (local()'s code is the argument's own too)
    if own or isinstance(call.fn, Sym) and call.fn.name == "eval" and "local" in _symbols(expr):
        return ""
    return _shown_call(call)


# (the size of the mask each running expression sees, innermost last: n()'s answer)
SIZES = []
# (in SIZES while where()'s function runs)
CHOOSING = object()
# (and that mask itself, None where across() and pick() can't be used)
ACTIVE = []
# (across.py's plan of each running grouped verb's argument, innermost last, None for one without)
PLANS = []


# (the warnings each running verb's arguments have raised, innermost verb last: [(verb, argument, group, call, message)],
# or None for a function whose arguments' warnings stay their own, slice()'s)
WARNED = []


@contextlib.contextmanager
def one_warning(sess, held):
    """A verb's arguments' warnings as the one warning dplyr raises when the verb ends (none after an error): how many
    there were, the first one's argument, group, call and message.  arrange() evaluates each argument by itself: a
    warning for each, also of those before one that fails."""
    warned = [] if held else None
    WARNED.append(warned)
    try:
        yield
    except RError:
        if warned and warned[0][0] == "arrange":
            _raise_held(sess, warned)
        raise
    finally:
        WARNED.pop()
    _raise_held(sess, warned)


def _raise_held(sess, warned):
    each = {}
    for w in warned or ():
        each.setdefault(w[1] if w[0] == "arrange" else None, []).append(w)
    for warned in each.values():
        verb, arg, group, call, message = warned[0]
        n = len(warned)
        text = "There was 1 warning in `%s()`.\n" % verb if n == 1 else (
            "There were %d warnings in `%s()`.\nThe first warning was:\n" % (n, verb))
        text += in_argument(sess, arg, False) + ("" if group is None else "\n" + in_group(sess, group))
        if message:
            text += "\nCaused by warning%s:\n! %s" % (call, message)
        if n > 1:
            text += "\nℹ Run `dplyr::last_dplyr_warnings()` to see the %d remaining warning%s." % (
                n - 1, "" if n == 2 else "s")
        sess.warnings.append((None, text))


# (the functions R names for a warning raised while their argument is evaluated, and those it doesn't, whose caller it
# names instead, if any: R 4.5.3 with dplyr 1.2.1, mutate(d, k = f(as.numeric("a"))) for each f here)
_NAMED = frozenset("""append array as.vector between cbind choose complex cummean cumall cut data.frame diff do.call
    duplicated embed factor factorial findInterval fivenum format formatC head identity ifelse interaction isTRUE lag
    lapply levels mad mapply match matrix mean median nchar near order outer paste paste0 pmax pmin prettyNum rank rbind
    recode Reduce rep_len replace rev rle rnorm scale setdiff setNames sort sprintf stopifnot strtoi substr table tail
    tapply tolower toupper union unique unlist vapply weighted.mean which.max xor zapsmall beta %in%""".split())
_UNNAMED = frozenset("""abs all any as.character as.integer as.logical as.double as.numeric c case_when ceiling crossprod
    cummax cumprod cumsum exp floor gamma invisible is.character is.finite is.na is.nan is.numeric length lgamma list log
    log10 log2 max min Mod names range rep round seq_along seq_len sign signif sqrt sum tanh trunc""".split())


# (and those for which it names an inner function: mutate(d, k = coalesce(as.numeric("a"))) is "in `list2()`")
_INNER = {"if_else": "vec_if_else", "coalesce": "list2", "n_distinct": "list2",
          **dict.fromkeys(("first", "last", "nth"), "vec_size"), "lead": "obj_check_vector", "na_if": "vec_cast",
          **dict.fromkeys(("row_number", "min_rank", "dense_rank", "percent_rank", "cume_dist"), "vec_rank")}


class Columns(dict):
    """A verb's columns, MaskScope's."""
    __slots__ = ()

    @staticmethod
    def named(stacks):
        """The call R names for a warning a builtin raised in the argument whose evaluation these stacks are: the
        innermost function's running or whose argument is being evaluated, _NO_CALL when it
        is the argument's own or R names a function of its own or of dplyr's there, None inside a function."""
        from ..withdata import PRIMITIVES
        for konts in reversed(stacks):
            for k in reversed(konts):
                if k[0] in ("closure", "closure_exit"):
                    return None
                c = k[1] if k[0] == "args" else k[1].frame_call if k[0] == "callback" else None
                if c is None:
                    continue
                name = getattr(c.fn, "name", "").split("::")[-1]
                if name in _INNER:
                    return Lang(Sym(_INNER[name]), [])
                if name in _NAMED:
                    # (a copy, which the renaming of a method's own warnings doesn't reach)
                    return Lang(Sym(name), c.args)
                if name not in _UNNAMED and name not in PRIMITIVES:
                    return _NO_CALL
        return _NO_CALL


def in_argument(sess, arg, error=True):
    """The "In argument:" line: filled, its first line shorter in an error by "Error: "'s 7 columns (R 4.5.3 with dplyr
    1.2.1, at widths 80 and 100)."""
    return _filled(sess, "ℹ In argument: `%s`." % arg, 7 if error else 0)


def in_group(sess, group):
    return _filled(sess, "ℹ In group %s." % group)


def _filled(sess, text, less=0):
    """text filled to one column less than the console's width, the further lines indented by two (R 4.5.3 with dplyr
    1.2.1, at widths 60, 80, 100 and 120: at 80, rill-tests/dplyr/test_10.R's argument-line-lengths and
    group-line-lengths); a run of spaces in it becomes one."""
    lines, limit = [""], sess.options["width"] - 1
    if "\n" in text:
        raise NotSupported("an error's message with this long line")
    for word in re.split(" +", text):
        if lines[-1].strip() and width(lines[-1]) + 1 + width(word) > limit - (less if len(lines) == 1 else 0):
            lines.append("  " + word)
        else:
            lines[-1] += (" " if lines[-1] else "") + word
    return "\n".join(lines)


# (a mark for a warning's call that R shows none for: _hold() takes it off)
_NO_CALL = Lang(Sym("eval"), [])


def _hold(sess, seen, verb, name, expr, group):
    """The warnings raised since `seen` by the argument just evaluated, taken for one_warning().  One raised by no
    function of the argument's own has no call: R names dplyr's internals there."""
    outside = context_call(sess)
    warned = WARNED[-1] if WARNED and verb is not None else None
    raised = [(None if c is _NO_CALL or c is outside else c, m) for c, m in sess.warnings[seen:]]
    if warned is None:
        sess.warnings[seen:] = raised
        return
    del sess.warnings[seen:]
    arg = argument_text(name, expr)
    warned += [(verb, arg, group, "" if c is None else _shown_call(c), m) for c, m in raised]


def _shown_call(call):
    """" in `call`" for a "Caused by" line; rlang quotes a call with a backtick in it in two."""
    text = _call_text(call)
    return "" if not text else " in `` %s ``" % text if "`" in text else " in `%s`" % text


def _calls(e, name):
    return isinstance(e, Lang) and isinstance(e.fn, Sym) and e.fn.name == name


class Plan:
    """An unnamed argument across(), pick(), if_any() or if_all() that a grouped verb evaluates in each group: dplyr
    1.2.1 selects its columns and reads .names once, and computes across()'s columns one after the other, each in
    every group (a function's side effects show the order)."""

    def __init__(self, expr, whole=False):
        self.expr = expr
        # (each pick()'s columns, select_picks())
        self.picks = {}
        # (the columns selected, .names as a function, each mask's functions; the column across() computes now, None
        # for all of them, and how many there are)
        self.chosen = self.name_of = None
        self.fns = {}
        # (what an argument that isn't a formula or a function's definition gave, by expression: evaluated once)
        self.values = {}
        self.now, self.count = None if whole else 0, 0


def planned(name, e, whole=False):
    while isinstance(e, Quosure):
        e = e.expr
    if name is None and any(_calls(e, f) for f in ("across", "if_any", "if_all")):
        return Plan(e, whole)
    return Plan(e, True) if mentions(e, "pick") else None


def in_groups(count, plan, value):
    """[value(i) for each of count groups]; under a plan, across()'s columns one at a time, value(i)'s lists joined."""
    PLANS.append(plan)
    try:
        out = [value(i) for i in range(count)]
        while plan is not None and plan.now is not None and plan.now + 1 < plan.count:
            plan.now += 1
            for i in range(count):
                # (a new list: value() may have given one it keeps)
                out[i] = out[i] + value(i)
        return out
    finally:
        PLANS.pop()


class ColumnFrame(EnvFrame):
    """An environment of a mask's columns, over the caller's; mask: whose."""
    __slots__ = ("mask",)
    masked = True


def column_frame(sess, mask):
    """What a function written in a verb's argument is made in, and an argument that calls or makes the program's
    functions is evaluated in: an environment for what it assigns, over the columns' (dplyr 1.2.1: a function it
    calls finds x from its parent.frame(), not in it)."""
    outer = enclosing(sess, MASKS[-1])
    for bindings in mask.scope(), {}:
        outer = ColumnFrame(outer, None)
        outer.mask = mask
        outer.bindings.update(bindings)
    sess.note_bindings(outer.parent.bindings)
    mask.frames.append(outer.parent)
    return outer


def enclosing(sess, own=None):
    """What a function written here is made in: the running frame, under an environment for each with() or verb whose
    data the code sees (R 4.5.3: with(list(k = 9), group_map(gd, ~ nrow(.x) + k)) finds k), but for the entry own."""
    frame = sess.frame
    seen = sess._own_scopes()
    for entry in sess.scopes:
        if entry is own or not any(entry[0] is s for s in seen):
            continue
        frame = EnvFrame(frame, None)
        frame.bindings = entry[0]
        sess.note_bindings(entry[0])
        mask = next((m for e, m in zip(MASKS, ACTIVE) if e is entry), None)
        if mask is not None:
            mask.frames.append(frame)
    return frame


class Refused(_Entry):
    """A binding that is refused when it is read."""
    __slots__ = ("what",)

    def __init__(self, what):
        self.what = what

    def enter(self, sess, konts):
        raise NotSupported(self.what)


class _Gone(_Entry):
    """A column in a frame whose verb, or group, isn't running: rlang's error "Obsolete data mask" after the verb, the
    running group's column in another group."""
    __slots__ = ()

    def enter(self, sess, konts):
        raise NotSupported("a function made in a dplyr verb's argument that reads a column after it")


def _show(mask, there):
    """mask's columns as they are now in the frames made for them, or, when its argument has run, gone from them."""
    if mask.frames:
        # (one promise for all of them: entered, it always stops)
        scope = mask.scope() if there else dict.fromkeys([*mask.cols, ".data", ".env"], _Promise(_Gone(), None))
        for frame in mask.frames:
            frame.bindings = scope


@contextlib.contextmanager
def outside(sess, every=False):
    """The session where a selection, or a function given by a value, in the running verb's own argument is evaluated:
    without the columns of that verb, or with `every` of any verb around it (dplyr 1.2.1: cols <- "y";
    mutate(d, cols = "x", z = pick(all_of(cols))[[1]]) picks y).  A function's own frame keeps all it sees."""
    saved = sess.frame, sess.scopes
    drop = [m for m in MASKS if m is not None] if every else MASKS[-1:]
    while isinstance(sess.frame, ColumnFrame) and (every or sess.frame.mask is ACTIVE[-1]):
        sess.frame = sess.frame.parent
    sess.scopes = [s for s in sess.scopes if not any(s is m for m in drop)]
    try:
        yield
    finally:
        sess.frame, sess.scopes = saved


def _outer_assignment(e, cols):
    """The column a <<- in e, or in a function e defines, would assign, or None."""
    if isinstance(e, Quosure):
        return _outer_assignment(e.expr, cols)
    if not isinstance(e, Lang):
        return None
    if isinstance(e.fn, Sym) and e.fn.name == "<<-" and e.args:
        to = e.args[0][1]
        while isinstance(to, Lang) and to.args:
            to = to.args[0][1]
        name = to.name if isinstance(to, Sym) else to.data[0] if isinstance(to, RVector) and to.data else None
        if name in cols or name == ".data":
            return name
    return next((k for k in (_outer_assignment(a, cols) for a in [e.fn] + [a for _, a in e.args]) if k), None)


def mentions(e, name):
    """Whether e, but for the functions and formulas it defines, names `name`."""
    if isinstance(e, Quosure):
        return mentions(e.expr, name)
    if isinstance(e, Sym):
        return e.name == name
    return isinstance(e, Lang) and not (isinstance(e.fn, Sym) and e.fn.name in ("function", "~", "quote")) and \
        (mentions(e.fn, name) or any(mentions(a, name) for _, a in e.args))


def _calls_functions(sess, e):
    """Whether e makes a function or an environment, or names one of the program's functions: these need the columns
    in an environment of their own."""
    if isinstance(e, Sym):
        v, _ = sess._binding(e.name, sess.frame)
        while isinstance(v, _Promise) and v.value is not UNFORCED:
            v = v.value
        if isinstance(v, RList):
            # (a function out of a list: fs[[1]](x), fs$f(x))
            return any(isinstance(f, RClosure) for f in v.data)
        return isinstance(v, RClosure) or isinstance(v, _Promise) and isinstance(v.expr, Lang) and \
            isinstance(v.expr.fn, Sym) and v.expr.fn.name == "function"
    return isinstance(e, Lang) and (isinstance(e.fn, Sym) and e.fn.name in ("function", "local") or _calls_functions(sess, e.fn) or
                                    any(_calls_functions(sess, a) for _, a in e.args))


def _in_mask(sess, mask, expr, verb):
    """expr's value with the mask's columns as variables."""
    if not sess.scopes and sess.data_columns is None and _calls_functions(sess, expr):
        held, sess.frame = sess.frame, column_frame(sess, mask)
        try:
            return jumps(sess, expr, verb is not None, frame=sess.frame)
        finally:
            sess.frame = held
    sess.scopes.append(MASKS[-1])
    try:
        return jumps(sess, expr, verb is not None, MASKS[-1])
    finally:
        sess.scopes.pop()


def jumps(sess, expr, known=True, entry=None, frame=None):
    """expr's value, where a break, next or return that would leave the verb's argument is R's error (refused where
    R's call in it isn't known): one written there, among the entry of Session.scopes or in the frame that is the
    argument's own.  One written outside goes on to where it was written (dplyr 1.2.1: h <- function(x) mutate(d, z = x);
    for (i in 1:3) h(break) leaves the loop).  Neither given (a function's call): any but a return() of a function that
    still runs (F <- function(x) function(y) x; in h, g <- F(return(9)); mutate(d, across(a, g)) returns 9 from h)."""
    try:
        return sess.evaluate(expr)
    except (_LoopJump, _ReturnJump) as jump:
        returns = isinstance(jump, _ReturnJump)
        if (entry is not None or frame is not None) and not (
                entry is not None and (jump.written if returns else jump.scope[1]) is entry
                or frame is not None and (jump.frame if returns else jump.scope[0]) is frame):
            if not returns and entry is None and not _loop_around(sess, MASKS[-1][1]):
                # (an error where it is met, with no loop to go on to)
                raise RError("no loop for break/next, jumping to top level", jump.state[0] if jump.state else None)
            raise
        if entry is frame is None and returns and not isinstance(jump.frame, ColumnFrame) and \
                not any(jump.written is m for m in MASKS if m is not None):
            raise
        if not known:
            raise NotSupported("break, next or return out of this function's argument")
        if returns:
            raise RError("no function to return from, jumping to top level")
        raise RError("no loop for break/next, jumping to top level", jump.state[0] if jump.state else None)


def inner_group(err, group):
    """The group an outer verb's error names, given its own, when another verb's error err is its cause."""
    if err.message.startswith("\u2139 In argument: ") and err.fn not in SELECTING:
        return getattr(err, "group", None)
    return group


def argument_error(sess, call, verb, argument, group, cause, lacking=False):
    """The verb's error in one of its arguments: the argument, the group where there is one, and what caused it.
    lacking: whether that is something R has and Rill doesn't, which no handler catches."""
    lines = [in_argument(sess, argument)]
    if group is not None:
        lines.append(in_group(sess, group))
    err = RlangError("\n".join(lines) + cause, call, verb)
    err.group, err.lacking = group, lacking
    return err


def caused(where, message):
    """The lines of an error that is another's cause, where its call as shown: none for stop()'s without a message
    unless a call is shown (dplyr 1.2.1)."""
    if "<vector>" in message:
        raise NotSupported("an error's message that shows a value")
    if not message and not where:
        return ""
    return "\nCaused by error%s:" % where + ("" if not message else "\n" + ("" if message.startswith("\u2139") else "! ") + message)


def evaluate(sess, mask, expr, verb=None, call=None, argname=None, group=None):
    """expr's value with the mask's columns as variables.  An error in it is dplyr's: "ℹ In argument: `expr`.",
    for a group "ℹ In group i: `g = key`.", then "Caused by error in `call`:" (or "Caused by error:" without one)
    and the error's own message."""
    if isinstance(expr, Quosure):
        with written_in(sess, expr.env, expr.data):
            return evaluate(sess, mask, expr.expr, verb, call, argname, group)
    # (what across() reads: dplyr takes an unnamed one apart, and calls the functions of any other)
    mask.expr, mask.verb = expr if argname is None else None, verb
    try:
        # (.data$x and .data[["x"]] run as written: the pronoun's own $ and [[ (pronoun_get) give the column even
        # where the expression assigned x itself, dplyr 1.2.1: mutate(d, z = {x <- 9; .data$x}) is d$x)
        MASKS.append([mask.scope(), len(sess.stacks)])
        SIZES.append(mask.size)
        ACTIVE.append(mask if verb is not None else None)
        _show(mask, True)
        seen = len(sess.warnings)
        try:
            if verb is not None:
                if _outer_assignment(expr, mask.cols):
                    # (R's error: a column's binding is active, and takes no value)
                    raise NotSupported("<<- of a column in a dplyr verb's argument")
                mask.picks = {}
                if mentions(expr, "pick"):
                    from .across import select_picks
                    select_picks(sess, mask, expr)
            v = _in_mask(sess, mask, expr, verb)
        except RError:
            if verb is not None and WARNED and WARNED[-1] is not None:
                del sess.warnings[seen:]
            raise
        finally:
            SIZES.pop()
            ACTIVE.pop()
            _show(mask, False)
            ended(MASKS.pop(), columns=True)
        if len(sess.warnings) > seen:
            _hold(sess, seen, verb, argname, expr, group)
        return v
    except RlangError as err:
        if verb is None or err.message == OUTSIDE:
            raise
        # (another verb's error in this one's argument: under it, as this one's cause)
        # (its group line is the one of the innermost verb whose argument failed, none when that one has no groups,
        # dplyr 1.2.1: mutate(group_by(d, g), z = nrow(filter(e, nope))) names no group; a
        # selection has no groups to name and leaves this verb's)
        group = inner_group(err, group)
        raise argument_error(sess, call, verb, argument_text(argname, expr), group,
                             "\nCaused by error" + err.top_level()[len("Error"):], err.lacking)
    except RError as err:
        if verb is None:
            if isinstance(err, _NoColumn):
                raise NotSupported("the .data pronoun outside a dplyr verb")
            raise
        if "object '.env' not found" in err.message:
            raise NotSupported("the .env pronoun")
        if "<object>" in err.message and _has_quosure(expr):
            raise NotSupported("an error's message that shows {{ }} as R keeps it")
        arg = argument_text(argname, expr)
        where = failing_call(sess, err, expr)
        if not where and verb.startswith("slice") and "stop" in _symbols(expr) and not err.message.endswith(" not found"):
            # (slice() and its helpers name it: "Caused by error in `stop()`:")
            where = " in `stop()`"
        # (across.py's in_group: a function from the group of this argument to the one the message names)
        group = err.in_group(group) if hasattr(err, "in_group") else group
        raise argument_error(sess, call, verb, arg, group, caused(where, err.message), err.lacking)
