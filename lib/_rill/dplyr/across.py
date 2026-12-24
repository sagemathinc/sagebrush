"""across(), pick(), if_any(), if_all(), cur_column() and where() (dplyr 1.2.1, tidyselect 1.2.1), and group_modify(),
group_map() and group_walk(): what they do, observed as black boxes on R 4.5.3 (rill-tests/dplyr/test_9.R).

- across(.cols, .fns, .names =) is a tibble of the selected columns, each through each function; the verbs put an
  unnamed data frame's columns among theirs (attach.py, groups.py), all computed before any is set:
  mutate(d, across(c(x, y), ~ .x + x)) adds the x there was.
- .cols selects among the mask's columns but the grouping variables, where()'s predicate seeing whole columns, not a
  group's part.  What a selection or .fns names is the caller's, never a column (mask.py's outside); a selection in a
  function written in .fns too (_mark).
- A formula or a function written in the call sees the columns, as rlang's quosures make it: its enclosing frame here
  is one of the mask's columns (mask.py's column_frame).  A function from a variable keeps its own environment.
- pick()s are selected before the argument runs, once for all groups (select_picks).
"""

import contextlib
import re

from .. import mem
from ..errors import stop_call
from ..eval import Callback, EnvFrame, LazyArg, NotSupported, RError, _Promise
from ..fmt import deparse_symbol
from ..frames import is_df, nrow_of
from ..values import MISSING, NULL, Lang, RBuiltin, RClosure, RList, RVector, Sym
from ..withdata import PRIMITIVES
from .mask import (ACTIVE, CHOOSING, ColumnFrame, PLANS, SIZES, Quosure, _call_text, _calls, _symbols, caused,
                   column_frame, enclosing, inner_group, jumps, outside, written_in)
from .frame import classed, columns, take, tibble_of
from .rlang import OUTSIDE, RlangError
from .tidyselect import Names, SelectError, select_columns

# (the column each running function of across()'s was given, innermost last: cur_column()'s answer)
_COLUMN = []
_LAMBDA = {}


def _plan(call):
    # (the evaluator may hand a builtin another call object, with the same arguments)
    return PLANS[-1] if PLANS and PLANS[-1] is not None and PLANS[-1].expr.args is call.args else None


def _evaluated(sess, call, e):
    plan = _plan(call)
    if plan is None:
        return _detached(sess, e)
    if id(e) not in plan.values:
        plan.values[id(e)] = _detached(sess, e)
    return plan.values[id(e)]


class _Written:
    """A function that .fns' value has from a definition written in .fns itself."""

    def __init__(self, definition):
        self.definition = definition


_GROUP_READERS = {"n", "row_number", "cur_group", "cur_group_id", "cur_group_rows", "cur_column", "pick"}


def _detached(sess, e):
    """.fns' value.  What its call leaves unevaluated sees only the global environment once .fns has been read, neither
    the caller's variables nor the columns (dplyr 1.2.1: with h <- function(k) function(v) v + k, w <- function(d, k)
    mutate(d, across(x, h(k))) adds the global k, or doesn't find one; h with k evaluated first adds w's).  A function
    written in .fns and given by it, alone or in a list, is one written in the call: across(x, if (a) function(v)
    v + k else identity) adds w's k, or the column k."""
    if not isinstance(e, Lang):
        return sess.evaluate(e)
    if _mentions(e, _GROUP_READERS):
        # (dplyr 1.2.1 computes .fns before the groups: n() is 1 there, with groups or without)
        raise NotSupported("across() of a function that depends on the group")
    held = sess.frame
    sess.frame = frame = EnvFrame(held, None)
    try:
        v = sess.evaluate(e)
    finally:
        sess.frame, frame.parent = held, None
    written = lambda f: _Written(f.definition) if isinstance(f, RClosure) and f.enclosing is frame else f
    if isinstance(v, RList) and any(written(f) is not f for f in v.data):
        return RList([written(f) for f in v.data], v.attrs)
    return written(v)


# (calls with columns of their own: a pick() among their arguments is dplyr's to select from the outer verb's)
_VERBS = {"mutate", "summarise", "summarize", "filter", "arrange", "group_by", "count", "tally", "group_modify",
          "group_map", "group_walk"}


def select_picks(sess, mask, expr):
    """The columns each pick() written in expr, a verb's argument, selects, those in functions aside: found before
    expr runs, and once for a grouped verb's groups (dplyr 1.2.1: mutate(d, k = if (FALSE) pick(nope) else 1) is an
    error)."""
    plan = PLANS[-1] if PLANS and PLANS[-1] is not None and PLANS[-1].expr is expr else None
    if plan is not None:
        mask.picks = plan.picks

    def look(e, within):
        if isinstance(e, Quosure):
            with written_in(sess, e.env, e.data):
                look(e.expr, within)
            return
        if not isinstance(e, Lang) or isinstance(e.fn, Sym) and e.fn.name in ("function", "~", "quote"):
            return
        if _calls(e, "pick"):
            if within:
                raise NotSupported("pick() in a verb inside a verb's argument")
            if id(e.args) not in mask.picks and not any(isinstance(a, Sym) and a.name == "..." for _, a in e.args):
                dots = [(n, a) for n, a in e.args]
                mask.picks[id(e.args)] = [(new, k) for new, k, _ in _selected(sess, mask, dots, "pick")]
            return
        within = within or isinstance(e.fn, Sym) and e.fn.name in _VERBS
        for a in [e.fn] + [a for _, a in e.args]:
            look(a, within)
    look(expr, False)


# (the calls that select columns)
_SELECTING = {"pick", "across", "if_any", "if_all"}


def _mark(sess, body, mask):
    """Notes, for each selection written in body, a function of the .fns of an across() that is a verb's whole argument,
    what it is read with: what the across() was written with, neither the columns nor the function's own variables
    (dplyr 1.2.1: with ref <- "y", mutate(d, ref = "x") then across(x, ~ sum(pick(all_of(ref)))) sums y, but z =
    across(x, ~ sum(pick(all_of(ref))))$x sums x; in across(x, function(v) { u <- "y"; pick(all_of(u)) }) there is no
    u).  A selection in local() or in a function inside body is an ordinary one."""
    around = sess.frame, sess.scopes

    def look(e, within):
        if not isinstance(e, Lang) or isinstance(e.fn, Sym) and e.fn.name in ("function", "~", "quote", "local"):
            return
        name = e.fn.name if isinstance(e.fn, Sym) else None
        if name in _SELECTING:
            if not within:
                mask.sites[id(e.args)] = around
            elif name != "pick" and any(isinstance(a, Lang) and _reads(a) for _, a in e.args[:1]):
                raise NotSupported("%s() by a variable's value in a verb inside across()'s function" % name)
            return
        for a in [e.fn] + [a for _, a in e.args]:
            look(a, within or name in _VERBS)
    look(body, False)


def _own_selection(e, params):
    """Whether a selection in e, a function of .fns with the one parameter params, names it: dplyr puts the current
    column in its place there (1.2.1: across(c(x, y), ~ sum(pick(.x))) sums each, across(y, function(x) sum(pick(x)))
    y)."""
    if not isinstance(e, Lang):
        return False
    if isinstance(e.fn, Sym) and e.fn.name in _SELECTING:
        cols = [a for n, a in e.args if n == ".cols"] or [a for _, a in e.args[:1]]
        if any(_mentions(a, params) for a in (cols if e.fn.name != "pick" else [a for _, a in e.args])):
            return True
    return any(_own_selection(a, params) for a in [e.fn] + [a for _, a in e.args])


def _reads(e):
    """Whether a selection has a helper, all_of() and the like, with an argument that isn't a constant."""
    if not isinstance(e, Lang):
        return False
    helper = isinstance(e.fn, Sym) and e.fn.name not in ("c", ":", "-", "!", "&", "|", "(", "where", "everything")
    return any(helper and isinstance(a, (Sym, Lang, Quosure)) or _reads(a) for _, a in e.args)


def _apart(mask, call):
    return isinstance(mask.expr, Lang) and mask.expr.args is call.args


def _current(call, fn):
    if not ACTIVE or ACTIVE[-1] is None:
        raise RlangError(OUTSIDE, call, "across" if fn.startswith("if_") else fn)
    if SIZES and SIZES[-1] is CHOOSING:
        raise NotSupported("%s() in where()'s function" % fn)
    return ACTIVE[-1]


def _assigned(e, params, inner=False):
    """The names an inline function's body assigns: a column's name assigned changes what .x is in R, which computes
    the body with the column's own name for it.  (A function inside that names .x, or the function's v, one of params,
    doesn't find it there: mutate(d, across(x, function(v) sapply(v, function(i) sum(v)))) is an error in dplyr 1.2.1.)"""
    if isinstance(e, Sym):
        if inner and e.name in params:
            raise NotSupported("%s in a function inside across()'s function" % e.name)
        return
    if not isinstance(e, Lang):
        return
    if _calls(e, "function"):
        for _ in _assigned(e.args[1][1], params - {nm for nm, _ in e.args[0][1].items}, True):
            pass
        return
    fn = e.fn.name if isinstance(e.fn, Sym) else None
    if fn in ("<<-", "->>", "assign", "delayedAssign", "makeActiveBinding"):
        raise NotSupported("%s in across()'s function" % fn)
    if fn in ("<-", "=", "for") and e.args and not inner:
        to = e.args[0][1]
        while isinstance(to, Lang) and to.args:
            to = to.args[0][1]
        yield to.name if isinstance(to, Sym) else to.data[0] if isinstance(to, RVector) else None
    if isinstance(e.fn, Lang):
        yield from _assigned(e.fn, params, inner)
    for _, a in e.args:
        yield from _assigned(a, params, inner)


# (what a running function says of its own call: R computes these as part of the verb's argument)
_OF_THE_CALL = {"nargs", "missing", "Recall", "environment", "parent.frame", "on.exit", "match.arg", "match.call"} | \
    {"sys." + k for k in ("call", "function", "frame", "nframe")}


def _mentions(e, names):
    """Whether e names one of names, outside the functions it defines."""
    return isinstance(e, Sym) and e.name in names or isinstance(e, Lang) and not _calls(e, "function") and \
        (_mentions(e.fn, names) or any(_mentions(a, names) for _, a in e.args))


def _mixes(body, params, mask):
    """Whether a function's body assigns its argument, which is the column itself in R, and reads a column by its
    name too."""
    return any(name in params for name in _assigned(body, params)) and (_symbols(body) - params) & set(mask.cols)


def _data_of_column(e):
    # (.data[[cur_column()]] is an error in dplyr 1.2.1)
    return isinstance(e, Lang) and (_calls(e, "[[") and _mentions(e.args[0][1], {".data"}) and
                                    _mentions(e, {"cur_column"}) or any(_data_of_column(a) for _, a in e.args))


# (functions that read an argument as it is written, or look a variable up by its name: R puts the column's own name for
# .x there, dplyr 1.2.1: across(x, ~ deparse(substitute(.x))) is "x", and across(x, ~ exists(".x")) FALSE)
_READ_WRITTEN = {"substitute", "quote", "bquote", "expression", "alist", "eval", "evalq", "with", "within", "subset",
                 "transform", "data.frame", "tibble", "~"}
_LOOK_UP = {"exists", "get", "get0", "mget"}


def _by_name(sess, e, params):
    """Whether e, the body of a function written in the call, shows the name of its argument, one of params: refused."""
    if not isinstance(e, Lang):
        return False
    fn = e.fn.name if isinstance(e.fn, Sym) else None
    if _calls(e, "function"):
        return _by_name(sess, e.args[1][1], params)
    args = [a for _, a in e.args]
    if fn == "ls":
        return True
    if fn in ("data.frame", "tibble"):
        if any(n is None and isinstance(a, Sym) and a.name in params for n, a in e.args):
            return True
    elif fn in _READ_WRITTEN and any(_symbols(a) & params for a in args) or fn in ("eval", "evalq"):
        return True
    if fn in _LOOK_UP:
        texts = [a.data[0] for a in args if isinstance(a, RVector) and a.type == "character" and a.data]
        if params & set(texts) or not texts and not any(_mentions(a, {"cur_column"}) for a in args):
            return True
    if fn in ("dimnames", "colnames", "rownames") and any(_labelled(a, params) for a in args):
        return True
    if fn is not None and any(isinstance(a, Sym) and a.name in params for a in args):
        # (a function of the program's that reads its arguments as written)
        f = sess._binding(fn, sess.frame)[0]
        if isinstance(f, RClosure) and _symbols(f.definition.args[1][1]) & {"substitute", "match.call", "sys." + "call"}:
            return True
    return any(_by_name(sess, a, params) for a in [e.fn] + args)


def _labelled(e, params):
    """Whether e has a call that names its result by an argument as written: cbind(.x), table(.x)."""
    return isinstance(e, Lang) and (
        isinstance(e.fn, Sym) and e.fn.name in ("cbind", "rbind", "table") and
        any(n is None and isinstance(a, Sym) and a.name in params for n, a in e.args)
        or any(_labelled(a, params) for _, a in e.args))


def _inline(sess, e, mask):
    """e, a function written in the call, refused where R's rewriting of it shows."""
    body = e.args[1][1] if _calls(e, "function") else e.args[-1][1] if e.args else None
    if _mentions(body, _OF_THE_CALL) or _data_of_column(body):
        raise NotSupported("this function in across()")
    params = {nm for nm, _ in e.args[0][1].items[:1]} if _calls(e, "function") else {".x", ".", "..1"}
    if _mixes(body, params, mask):
        raise NotSupported("across() of a function that assigns its argument and reads a column by its name")
    if _single(e) and _own_selection(body, params):
        raise NotSupported("a selection by the function's own argument in across()")
    if _by_name(sess, body, params):
        raise NotSupported("a function in across() that shows its argument's name")
    if len(_symbols(body) & params) > 1 and any(name in params for name in _assigned(body, params)):
        # (.x and . are one variable in R: across(x, ~ { .x <- .x * 2; . }))
        raise NotSupported("across() of a formula that assigns .x and reads it by another name")
    for name in _assigned(body, params):
        if name in mask.cols and name not in params:
            raise NotSupported("assigning a column's name in across()'s function")


# (beside a call of one of these in the formula, or one handed over as a function, the pipe is left as it is: code read as
# written, a selection, a field's name.  test_15.R dot-left-as-it-is.  A column or a variable of that name is read as any
# other: dot-beside-a-column-named-quote)
_NOT_WITH_DOTS = {"function", "~", "quote", "eval", "evalq", "$", "@"} | _SELECTING | _LOOK_UP


def _uses(sess, e, names, cols):
    """Whether e calls one of names, or reads one that is a function: no column and no variable with another value."""
    if isinstance(e, Quosure):
        return _uses(sess, e.expr, names, cols)
    if isinstance(e, Sym):
        return e.name in names and e.name not in cols and \
            isinstance(sess._binding(e.name, sess.frame)[0], (type(None), RClosure, RBuiltin))
    if not isinstance(e, Lang):
        return False
    return (e.fn.name in names if isinstance(e.fn, Sym) else _uses(sess, e.fn, names, cols)) or \
        any(_uses(sess, a, names, cols) for _, a in e.args)


def _dots_first(sess, e, mask, call):
    """e, a formula in an unnamed across() that is mutate()'s or summarise()'s whole argument, with the column in place
    of `.` before a %>% in it reads its own `.` there (dplyr 1.2.1: mutate(d, across(a, ~ .x %>% sum(., 1))) gives
    sum(a, a, 1), and ~ .x %>% sum(1) %>% sum(., 2) sum(sum(a, 1), a, 2)).  Any other is left as it is.  Observed as a
    black box: rill-tests/dplyr/test_15.R."""
    used = _symbols(e.args[0][1]) if _calls(e, "~") and len(e.args) == 1 and _single(e) else ()
    if not {"%>%", "."} <= set(used) or not _calls(mask.expr, "across") or not _apart(mask, call) or \
            mask.verb not in ("mutate", "summarise") or "." in mask.cols or ".y" in used or \
            _uses(sess, e.args[0][1], _NOT_WITH_DOTS, mask.cols) or \
            any(re.fullmatch(r"\.\.\d+", name) for name in used) or {".", ".x"} & set(_assigned(e, set())):
        return e
    return _with_x(e)


def _dot_of_pipe(e, column=".x"):
    """Whether a %>% in e has a `.` on its right that isn't the same value once it is the column: one that is an
    argument (a %>% sum(a, 1) is sum(a, a, 1)), or any where the left side isn't the column itself, which a formula
    calls .x; a function(.) has no other name for it (None)."""
    if not isinstance(e, Lang):
        return False
    if _calls(e, "%>%") and len(e.args) == 2:
        left, right = e.args[0][1], e.args[1][1]
        # (a pipe that starts at `.` is refused in its own words, attach._value)
        if isinstance(left, Sym) and left.name == ".":
            return False
        direct = isinstance(right, Lang) and any(isinstance(a, Sym) and a.name == "." for _, a in right.args)
        if direct or "." in _symbols(right) and not (isinstance(left, Sym) and left.name == column):
            return True
    return _dot_of_pipe(e.fn, column) or any(_dot_of_pipe(a, column) for _, a in e.args)


def _in_pipe(e, names):
    """Whether a %>% in e has one of names, on either side."""
    return isinstance(e, Lang) and (_calls(e, "%>%") and not names.isdisjoint(_symbols(e)) or _in_pipe(e.fn, names) or
                                    any(_in_pipe(a, names) for _, a in e.args))


def _verb_of(call):
    # (library.QUALIFIED: a package's function by its whole name)
    return call.fn.name.rpartition(":")[2].lstrip("\0")


def _dot_is_column(e, mask, call):
    """Whether dplyr puts the column in place of each `.` in e, a function written in the call: in a formula of
    across(), and where the call is the verb's whole argument in a function(.) too; if_any() and if_all() do so as
    filter()'s whole argument alone.  A formula with .y or ..1 is called as it stands (dplyr 1.2.1; test_7805.R)."""
    if not _single(e) or (e.args[0][1].items[0][0] != "." if _calls(e, "function") else len(e.args) != 1) or \
            set(mask.cols) == {"."}:
        return False
    if any(name == ".y" or re.fullmatch(r"\.\.\d+", name) for name in _symbols(e.args[-1][1])) and _calls(e, "~"):
        return False
    if _verb_of(call) == "across":
        return _calls(e, "~") or _apart(mask, call)
    return _apart(mask, call) and mask.verb == "filter"


def _dot_field(e):
    """Whether e takes a field named `.` or .x: v$."""
    return isinstance(e, Lang) and ((_calls(e, "$") or _calls(e, "@")) and len(e.args) == 2 and
                                    isinstance(e.args[1][1], Sym) and e.args[1][1].name in (".", ".x") or
                                    _dot_field(e.fn) or any(_dot_field(a) for _, a in e.args))


def _with_x(e):
    if isinstance(e, Lang):
        return Lang(_with_x(e.fn), [(n, _with_x(a)) for n, a in e.args])
    return Sym(".x") if isinstance(e, Sym) and e.name == "." else e


def _single(e):
    """Whether e, written in the call, is one that dplyr computes as part of the verb's argument: a formula, or a
    function of one parameter (1.2.1: with u <- "x", in across(x, function(v, u = "y") sum(pick(all_of(u)))) and in
    across(x, function(v, ...) { u <- "y"; sum(pick(all_of(u))) }) the selection reads the function's u).  One whose
    body has the name return anywhere, in a function inside it or in quote() too, is called as it stands (1.2.1:
    across(x, function(v) { u <- "y"; return(sum(pick(all_of(u)))) }) sums y)."""
    if "return" in _symbols(e.args[-1][1] if _calls(e, "~") else e.args[1][1]):
        return False
    return _calls(e, "~") or len(e.args[0][1].items) == 1 or any(e.args[0] is made.args[0] for made in _LAMBDA.values())


def _lambda(sess, body, frame, form="function(..., .x = ..1, .y = ..2, . = ..1) NULL"):
    """rlang's function of a one-sided formula: .x, . and ..1 are its first argument, .y and ..2 its second."""
    if form not in _LAMBDA:
        from ..parse import parse
        _LAMBDA[form] = parse(form)[0]
    made = _LAMBDA[form]
    return _closure(sess, Lang(made.fn, [made.args[0], (None, body)]), frame)


def _closure(sess, e, frame):
    from ..args import Closure
    names = tuple(nm for nm, _ in e.args[0][1].items)
    sess.note_bindings(names)
    return RClosure(e, Closure(*names), frame)


def function_of(sess, e, frame, other=None, mask=None, call=None):
    """The function expression e gives: a formula or a function's definition made in frame, or a variable's value.
    Anything else is other's error, or refused without one."""
    while _calls(e, "(") and len(e.args) == 1:
        e = e.args[0][1]
    if mask is not None and (_calls(e, "~") or _calls(e, "function")):
        _inline(sess, e, mask)
        if _calls(e, "~") and _dot_field(e):
            # (dplyr 1.2.1 has the column's own name there: mutate(d, across(a, ~ v$.)) is v$a.  test_7801.R field-named-dot)
            raise NotSupported("$ with this name")
        if call is not None:
            e = _dots_first(sess, e, mask, call)
            body, column = (e.args[1][1], None) if _calls(e, "function") else (e.args[-1][1], ".x")
            # (and a column named `.` is the pipe's own `.` once its name is there for .x or the function's argument, or
            # starts one: dplyr 1.2.1, mutate(data.frame(. = 1:2), across(everything(), ~ 4 %>% {sum(.x)})) gives 4 4)
            if _dot_is_column(e, mask, call) and _dot_of_pipe(body, column) or "." in mask.cols and _single(e) and \
                    _in_pipe(body, {".x", "..1"} if column else {e.args[0][1].items[0][0]} - {"."}):
                raise NotSupported("%s() of a function with %%>%% and its dot in this form" % _verb_of(call))
        if e.args and call is not None and _apart(mask, call) and _single(e):
            _mark(sess, e.args[1][1] if _calls(e, "function") else e.args[-1][1], mask)
    if _calls(e, "~") and "~" not in sess.shadowed:
        if len(e.args) != 1:
            raise NotSupported("a two-sided formula as a function")
        body = e.args[0][1]
        if mask is not None and _mentions(body, {"..."}):
            # (the caller's own ... , not the formula's arguments)
            if _mentions(body, {"..1", "..2", ".y"}):
                raise NotSupported("... with ..1 or .y in across()'s function")
            return _lambda(sess, body, frame, "function(.x, . = .x) NULL")
        return _lambda(sess, body, frame)
    if _calls(e, "function"):
        return _closure(sess, e, frame)
    if _calls(e, "{"):
        # (dplyr evaluates it once, not in each group)
        raise NotSupported("across() with a block as .fns")
    v = sess.evaluate(e) if call is None else _evaluated(sess, call, e)
    if isinstance(v, _Written):
        return function_of(sess, v.definition, frame, other, mask, call)
    return _function_value(v, other)


def _function_value(v, other):
    if isinstance(v, (RClosure, RBuiltin)):
        return v
    if isinstance(v, Lang):
        # (a formula from a variable has the environment it was made in)
        raise NotSupported("a formula from a variable as a function")
    if other is not None:
        raise other
    raise NotSupported("this kind of value as a function")


def call_function(sess, fn, values, call=None, known=True):
    """fn of values, outside the verb's data mask: a function sees the columns only through its own environment."""
    held = sess.scopes, sess.data_columns
    sess.scopes, sess.data_columns = [], None
    try:
        return jumps(sess, call or Callback.call(fn, [(None, v) for v in values]), known)
    finally:
        sess.scopes, sess.data_columns = held


# ---------------------------------------------------------------- the arguments

def _arguments(args, formals, fn):
    """args by formal, each an expression: the named ones by their whole names, the others in formals' order."""
    out, rest = {}, []
    for name, a in args:
        e = a.expr if isinstance(a, LazyArg) else a
        if isinstance(e, _Promise):
            raise NotSupported("%s() of forwarded arguments" % fn)
        if name is None:
            rest.append(e)
        elif name in formals and name not in out:
            out[name] = e
        else:
            raise NotSupported("%s(%s =)" % (fn, name))
    free = [f for f in formals if f not in out and f != ".names"]
    if len(rest) > len(free):
        raise NotSupported("%s() with arguments for its functions" % fn)
    out.update(zip(free, rest))
    if ".cols" not in out or out[".cols"] is MISSING:
        raise NotSupported("%s() without .cols" % fn)
    return out


def _selected(sess, mask, dots, fn, plan=None, top=False, whole=False, site=None):
    """[(name, the column's own name, the mask's column)] dots select, as select() does, among the columns that aren't
    grouping variables.  top: for an across(), if_any() or if_all() that is the verb's whole argument.  whole: the dots
    were written in one c().  site: the call's arguments, where it stands in a function of .fns (_mark())."""
    if plan is not None and plan.chosen is not None:
        return [(new, k, mask.cols[k]) for new, k in plan.chosen]
    names = [k for k in mask.order if k not in mask.keys]
    full = mask.cols if mask.full is None else mask.full
    try:
        with outside(sess, top):
            if id(site) in mask.sites:
                sess.frame, sess.scopes = mask.sites[id(site)]
            chosen = select_columns(sess, dots, Names(names, [full[k] for k in names]))
    except SelectError as err:
        if err.message.startswith("Can't select columns with "):
            raise NotSupported("%s() of a position that isn't a whole number" % fn)
        failed = RError(err.message, Lang(Sym(fn if fn == "pick" or whole else err.within or fn), []))
        if fn == "pick":
            failed.in_group = _no_group
        raise failed
    if fn == "pick" and any(new != names[i] for new, i in chosen):
        raise RError("Can't rename variables in this context.", Lang(Sym(fn), []))
    if plan is not None:
        plan.chosen = [(new, names[i]) for new, i in chosen]
    return [(new, names[i], mask.cols[names[i]]) for new, i in chosen]


def _planned_functions(sess, mask, e, fn, plan, call):
    """_functions(), once for each mask of a plan."""
    if plan is None:
        return _functions(sess, mask, e, fn, call)
    if mask not in plan.fns:
        plan.fns[mask] = _functions(sess, mask, e, fn, call)
    return plan.fns[mask]


def _no_group(group):
    return None


@contextlib.contextmanager
def _before_groups(top):
    """What dplyr reads of an across() that is a verb's whole argument before it goes through the groups: an error in
    it names none (dplyr 1.2.1)."""
    try:
        yield
    except RError as err:
        if top and not isinstance(err, RlangError):
            err.in_group = _no_group
        raise


def _spread(e):
    """c(a = x, y) as the arguments of a selection, where a name renames."""
    return list(e.args) if _calls(e, "c") else [(None, e)]


def _functions(sess, mask, e, fn, call):
    """(None for no .fns, else [(name, function)]; whether they came in a list)."""
    if e is None or e is MISSING or isinstance(e, Sym) and e.name == "NULL" or e is NULL:
        if e is None:
            return None, False
        raise _not_functions(fn)
    top = _apart(mask, call)
    frame = column_frame(sess, mask)
    wrong = _not_functions(fn)
    with outside(sess, top):
        made, listed = _given_functions(sess, mask, e, frame, wrong, call)
    if listed and not made and not (top and (fn == "across" or mask.verb == "filter")):
        # (dplyr's error is one of its own code's)
        raise NotSupported("%s() with an empty list of functions" % fn)
    return made, listed


def _given_functions(sess, mask, e, frame, wrong, call):
    def given(f):
        return function_of(sess, f.definition, frame, wrong, mask, call) if isinstance(f, _Written) else \
            _function_value(f, wrong)

    if _calls(e, "list") and "list" not in sess.shadowed:
        made = [(n, function_of(sess, a, frame, wrong, mask, call)) for n, a in e.args]
    elif isinstance(e, Lang) and not (_calls(e, "~") or _calls(e, "function") or _calls(e, "(") or _calls(e, "{")) \
            or isinstance(e, Sym):
        v = _evaluated(sess, call, e)
        if not isinstance(v, RList) or is_df(v):
            return [("1", function_of(sess, e, frame, wrong, mask, call) if isinstance(e, Sym) else given(v))], False
        names = v.attrs["names"].data if v.attrs and "names" in v.attrs else [None] * len(v.data)
        made = [(n, given(f)) for n, f in zip(names, v.data)]
    else:
        return [("1", function_of(sess, e, frame, wrong, mask, call))], False
    return [(n or str(i + 1), f) for i, (n, f) in enumerate(made)], True


def _not_functions(fn):
    return RError("`.fns` must be a function, a formula, or a list of functions/formulas.", Lang(Sym(fn), []))


def _glue(sess, mask, e, in_list):
    """.names as a function of a column's and a function's names: its {.col} and {.fn} (or {col} and {fn}) alone."""
    if e is None or e is NULL:
        return (lambda col, fn: "%s_%s" % (col, fn)) if in_list else (lambda col, fn: col)
    if _symbols(e) & set(mask.cols):
        raise NotSupported("across(.names =) that reads a column")
    v = sess.evaluate(e)
    if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0]):
        raise NotSupported("across(.names =) other than one string")
    parts = re.split(r"\{(\.?col|\.?fn)\}", v.data[0])
    if any("{" in p or "}" in p for p in parts[::2]):
        raise NotSupported("across(.names =) with other code than {.col} and {.fn}")
    return lambda col, fn: "".join(p if i % 2 == 0 else col if p.endswith("col") else fn for i, p in enumerate(parts))


def _own(sess, err, call, f):
    """Whether err's call is the running function f's own, call: raised by its stop(), a lookup (no call) or f, a
    primitive, or that f lacks an argument."""
    if isinstance(f, RBuiltin) and (f.name in PRIMITIVES or err.message.endswith("is missing, with no default")) and \
            isinstance(err.call, Lang) and \
            getattr(err.call.fn, "name", None) == f.name:
        return True
    return err.call is None or err.call is call or err.call is stop_call(sess) or \
        isinstance(err.call, Lang) and isinstance(err.call.fn, (RClosure, RBuiltin))


def predicate(sess, f, column):
    """f(column) for where(): an error of f's own is predicate()'s, tidyselect 1.2.1."""
    call = Callback.call(f, [(None, column)])
    SIZES.append(CHOOSING)
    try:
        return call_function(sess, f, (), call)
    except RError as err:
        if not ACTIVE or ACTIVE[-1] is None:
            raise NotSupported("an error in where()'s function outside a verb of values")
        if err.call is not None and _own(sess, err, call, f):
            err.call = Lang(Sym("predicate"), [])
        raise
    finally:
        SIZES.pop()


def _with_column(e, body, names, col):
    """The failing call e as R shows it: one written in the inline function's body has the column's name for .x."""
    def inside(b):
        return b is e or isinstance(b, Lang) and not _calls(b, "function") and \
            (inside(b.fn) or any(inside(a) for _, a in b.args))

    def put(b):
        if isinstance(b, Sym):
            return Sym(col) if b.name in names else b
        return Lang(put(b.fn), [(n, put(a)) for n, a in b.args]) if isinstance(b, Lang) and not _calls(b, "function") else b
    return put(e) if inside(body) else e


def _of_its_argument(sess, err, f):
    """Whether err, a name not found, is of code function f was made with, an argument used only now, not of f's own."""
    name = isinstance(f, RClosure) and re.fullmatch("object '(.*)' not found", err.message)
    return bool(name) and (name.group(1) not in _symbols(f.definition.args[1][1]) or
                           sess._binding(name.group(1), f.enclosing)[0] is not None)


def _computed(sess, fn, col, value, f, name, apart):
    """f(value) for column col; an error in it says which output, dplyr 1.2.1, and is fn()'s own unless dplyr took
    the across() apart."""
    call = Callback.call(f, [(None, value)])
    # (dplyr takes filter()'s if_any() and if_all() apart into conditions: no across() is there for cur_column(), and
    # their errors are the conditions' own)
    condition = apart and fn != "across" and ACTIVE[-1].verb == "filter"
    _COLUMN.append(None if condition else col)
    try:
        return call_function(sess, f, (), call)
    except RlangError as err:
        if err.message == OUTSIDE:
            raise NotSupported("a dplyr function's error inside %s()'s function" % fn)
        if condition:
            raise
        failed = RError("Can't compute column `%s`.\nCaused by error%s" % (name, err.top_level()[len("Error"):]),
                        Lang(Sym(fn), []))
        failed.in_group = lambda group, err=err: inner_group(err, group)
        raise failed
    except RError as err:
        own = _own(sess, err, call, f)
        # (a function that dplyr calls as it stands shows its own code)
        inline = apart and isinstance(f, RClosure) and isinstance(f.enclosing, ColumnFrame) and _single(f.definition)
        if inline and "stopifnot" in _symbols(f.definition.args[1][1]):
            # (its message shows its condition with the column's name in it)
            raise NotSupported("an error in across()'s function with stopifnot()")
        if not own and inline:
            made = f.definition
            err.call = _with_column(err.call, made.args[1][1], [nm for nm, _ in made.args[0][1].items][:1] + [".x", "."], col)
        if condition:
            by_stop = inline and err.call is not None and not (err.message.startswith("object '") and
                                                               err.message.endswith(" not found"))
            raise RError(err.message, err.call if not own else Lang(Sym("stop"), []) if by_stop else None)
        where = "" if own and (apart or _of_its_argument(sess, err, f)) else "fn()" if own else _call_text(err.call)
        raise RError("Can't compute column `%s`.%s"
                     % (name, caused(" in `%s`" % where if where else "", err.message)), Lang(Sym(fn), []))
    finally:
        _COLUMN.pop()


# ---------------------------------------------------------------- across(), pick(), if_any(), if_all()

def _output_names(name_of, chosen, fns):
    names = [name_of(new, label) for new, _, _ in chosen for label, _ in fns]
    bad = [i for i, k in enumerate(names) if k == "..." or k[:2] == ".." and k[2:].isdigit()]
    if len(bad) > 1:
        raise NotSupported("across() giving several names like ..1")
    if bad:
        raise RError("Names can't be of the form `...` or `..j`.\n\u2716 These names are invalid:\n  * \"%s\" at "
                     "location %d." % (names[bad[0]], bad[0] + 1), Lang(Sym("across"), []))
    if len(set(names)) != len(names):
        raise NotSupported("across() giving two columns one name")
    return names


def across_(sess, call, args):
    mask = _current(call, "across")
    given = _arguments(args, (".cols", ".fns", ".names"), "across")
    plan = _plan(call)
    top = _apart(mask, call)
    with _before_groups(top):
        chosen = _selected(sess, mask, _spread(given[".cols"]), "across", plan, top,
                               _calls(given[".cols"], "c"), call.args)
        fns, in_list = _planned_functions(sess, mask, given.get(".fns"), "across", plan, call)
    if fns is None:
        fns = [("1", None)]
    if plan is None or plan.name_of is None:
        with _before_groups(top):
            name_of = _glue(sess, mask, given.get(".names"), in_list)
            names = _output_names(name_of, chosen, fns)
        if plan is not None:
            plan.name_of, plan.count = name_of, len(names)
    else:
        name_of = plan.name_of
    out, now = [], -1
    for new, col, value in chosen:
        for label, f in fns:
            now += 1
            if plan is not None and plan.now is not None and plan.now != now:
                continue
            name = name_of(new, label)
            v = value if f is None else _computed(sess, "across", col, value, f, name, top)
            if v is NULL:
                raise NotSupported("across() whose function gives NULL")
            if not isinstance(v, RVector) or v.attrs and "dim" in v.attrs:
                raise NotSupported("across() whose function gives something other than a vector")
            out.append((name, v))
    return _tibble(out, "across")


def _tibble(cols, fn):
    """cols as a tibble: values of length one recycled to the others'; no columns are one row (dplyr 1.2.1)."""
    sizes = {len(v.data) for _, v in cols}
    n = max(sizes, default=1)
    if len(sizes - {1}) > 1 or 0 in sizes and len(sizes) > 1:
        raise NotSupported("%s() giving columns of different lengths" % fn)
    if len(sizes) == 1 or not sizes:
        return tibble_of(cols, n)
    short = [v for _, v in cols if len(v.data) != n]
    # (every recycled column at once, their names, and the row numbers)
    with mem.reserve(n * len(short), "list", (n * sum("names" in (v.attrs or ()) for v in short), "list"), (n, "list")):
        rows = [0] * n
        return tibble_of([(k, v if len(v.data) == n else take(v, rows)) for k, v in cols], n)


def pick_(sess, call, args):
    mask = _current(call, "pick")
    dots = [(n, a.expr if isinstance(a, LazyArg) else a) for n, a in args]
    if not dots or any(isinstance(e, _Promise) for _, e in dots):
        raise NotSupported("pick() with these arguments")
    chosen = mask.picks.get(id(call.args))
    if chosen is None:
        chosen = [(new, k) for new, k, _ in _selected(sess, mask, dots, "pick", site=call.args)]
    return _tibble([(new, mask.cols[k]) for new, k in chosen], "pick")


def _if(fn, start, join):
    def run(sess, call, args):
        mask = _current(call, fn)
        given = _arguments(args, (".cols", ".fns", ".names"), fn)
        if ".names" in given:
            raise NotSupported("%s(.names =)" % fn)
        plan = _plan(call)
        top = _apart(mask, call)
        with _before_groups(top):
            chosen = _selected(sess, mask, _spread(given[".cols"]), fn, plan, top,
                               _calls(given[".cols"], "c"), call.args)
            fns, _ = _planned_functions(sess, mask, given.get(".fns"), fn, plan, call)
        values = []
        for new, col, value in chosen:
            for _, f in [(None, None)] if fns is None else fns:
                v = value if f is None else _computed(sess, fn, col, value, f, new, top)
                if not (isinstance(v, RVector) and v.type == "logical" and not set(v.attrs or ()) - {"names"}):
                    raise NotSupported("%s() of something other than logical vectors" % fn)
                values.append(v.data)
        # (as long as the values, one element when each has one or there is none: dplyr 1.2.1)
        sizes = {len(v) for v in values} - {1}
        if len(sizes) > 1:
            raise NotSupported("%s() of vectors of different lengths" % fn)
        n = sizes.pop() if sizes else 1
        out = [start] * n
        for v in values:
            out = [join(a, b) for a, b in zip(out, v if len(v) == n else list(v) * n)]
        return RVector("logical", out)
    run.unevaluated = True
    return run


def _or(a, b):
    return True if a or b else None if a is None or b is None else False


def _and(a, b):
    return False if a is False or b is False else None if a is None or b is None else True


def where_(sess, call, args):
    raise NotSupported("where() outside a selection")


def cur_column_(sess, call, args):
    if args:
        raise NotSupported("cur_column() with arguments")
    if SIZES and SIZES[-1] is CHOOSING:
        raise NotSupported("cur_column() in where()'s function")
    if not _COLUMN or _COLUMN[-1] is None:
        text = "Must only be used inside `across()`."
        raise RError(text, Lang(Sym("cur_column"), [])) if ACTIVE else RlangError(text, call, "cur_column")
    return RVector("character", [_COLUMN[-1]])


# ---------------------------------------------------------------- group_modify(), group_map(), group_walk()

def _grouped(fn):
    def run(sess, call, args):
        formals = (".data", ".f", ".keep")
        given, rest = {}, []
        for name, a in args:
            if name is None:
                rest.append(a)
            elif name in formals and name not in given:
                given[name] = a
            else:
                raise NotSupported("%s(%s =)" % (fn, name))
        free = [f for f in formals[:2] if f not in given]
        if len(rest) != len(free):
            raise NotSupported("%s() with arguments for its function" % fn)
        given.update(zip(free, rest))
        data = given[formals[0]]
        data = (yield data.expr) if isinstance(data, LazyArg) else data
        if not is_df(data):
            raise NotSupported("%s() of something other than a data frame" % fn)
        f = function_of(sess, given[".f"].expr, enclosing(sess))
        if not _takes_two(f):
            raise RError("`.f` must accept at least two arguments.\n\u2139 You can use `...` to absorb unused "
                         "components.")
        # (asked for after .f: group-keep-after-the-function)
        keep = False
        if ".keep" in given:
            v = yield given[".keep"].expr
            if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
                raise NotSupported("%s(.keep =) other than TRUE or FALSE" % fn)
            keep = v.data[0]
        out = _modify(sess, call, fn, data, f, keep)
        # (group_walk() gives its data invisibly)
        sess.visible = fn != "group_walk"
        return out
    return run


def _takes_two(f):
    """Whether function f has two formals or `...`, which dplyr checks; a primitive has none (R 4.5.3)."""
    if isinstance(f, RClosure):
        names = [nm for nm, _ in f.definition.args[0][1].items]
        return len(names) > 1 or "..." in names
    from ..args import DOTS, Closure
    from ..base import FORMALS
    if f.name in PRIMITIVES:
        return False
    sig = FORMALS.get(f.name)
    if not isinstance(sig, Closure):
        raise NotSupported("%s() as the function of a grouped data frame's parts" % f.name)
    return len(sig.formals) > 1 or DOTS in sig.formals


def _modify(sess, call, fn, data, f, keep):
    from .groups import combine, group_vars_of, regroup, split_rows
    names = group_vars_of(data)
    cols = columns(data)
    if not names:
        if fn == "group_modify":
            if keep:
                raise NotSupported("group_modify(.keep = TRUE) of ungrouped data")
            out = call_function(sess, f, [data, tibble_of([], 1)], known=False)
            if not is_df(out):
                raise NotSupported("group_modify() whose function gives something other than a data frame")
            return out
        raise NotSupported("%s() of ungrouped data" % fn)
    split = split_rows(data, names)
    if not split:
        raise NotSupported("%s() of data with no groups" % fn)
    shown = [(k, c) for k, c in cols if keep or k not in names]
    keys, parts = [], []
    for first, rows in split:
        key = tibble_of([(k, take(c, [first])) for k, c in ((k, dict(cols)[k]) for k in names)], 1)
        keys.append(key)
        made = Callback.call(f, [(None, tibble_of([(k, take(c, rows)) for k, c in shown], len(rows))), (None, key)])
        try:
            parts.append(call_function(sess, f, (), made, known=False))
        except RError as err:
            if ACTIVE and err.call is not None and _own(sess, err, made, f):
                # (its own stop(), as a verb around shows it)
                err.call = Lang(Sym(".f"), [])
            raise
        if fn == "group_modify" and not is_df(parts[-1]):
            raise RlangError("The result of `.f` must be a data frame.", call, "group_modify")
    if fn == "group_walk":
        return data
    if fn == "group_map":
        return RList(parts)
    heads = [list(p.attrs["names"].data) for p in parts]
    if any(classed(p, "grouped_df") for p in parts) or any(h != heads[0] for h in heads) or \
            len(set(heads[0])) != len(heads[0]) or set(heads[0]) & set(names):
        raise NotSupported("group_modify() whose function gives these columns")
    if any(not isinstance(c, RVector) or c.attrs and "dim" in c.attrs for p in parts for c in p.data):
        raise NotSupported("group_modify() giving a list or matrix column")
    sizes = [nrow_of(p) for p in parts]
    n = sum(sizes)
    # (each row's place and its group's first row, then the grouping columns and the function's, combine()'s part held
    # with the rest: all of it is the result's peak)
    with mem.reserve(n, "integer", (n, "list"), (n * (len(names) + len(heads[0])), "list")):
        rows_of, at = [], 0
        for k in sizes:
            rows_of.append(range(at, at + k))
            at += k
        firsts = [first for (first, _), k in zip(split, sizes) for _ in range(k)]
        out = [(k, take(dict(cols)[k], firsts)) for k in names]
        for j, k in enumerate(heads[0]):
            # (a part of no rows gives its type too)
            out.append((k, combine([p.data[j] for p in parts], rows_of, n)))
        return regroup(tibble_of(out, n), names)


across_.unevaluated = pick_.unevaluated = where_.unevaluated = True


ENTRIES = {"across": across_, "pick": pick_, "where": where_, "if_any": _if("if_any", False, _or),
           "if_all": _if("if_all", True, _and), "cur_column": cur_column_}
STEPS = {fn: _grouped(fn) for fn in ("group_modify", "group_map", "group_walk")}
