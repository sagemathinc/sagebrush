"""tidyselect's selection language, for select() (and later rename() and relocate()): which columns an argument
names, interpreted on the expression, never evaluated as R code except the values all_of() and any_of() take and
the helpers' patterns.

- a column's name (bare or as a string), or a position;
- -sel and !sel exclude, -1 and -a both; sel1 & sel2 and sel1 | sel2 intersect and join; a:b is a range of columns;
- c(...) joins; starts_with(), ends_with(), contains() (ignore.case = TRUE), matches() (a regular expression),
  everything(), last_col(offset = 0), all_of() and any_of();
- new = sel renames.
The first argument being an exclusion starts from every column, as tidyselect does.
"""

import math
import re

from ..eval import NotSupported, RError
from ..deparse import deparse
from ..rregex import translate
from ..values import NULL, Lang, RBuiltin, RClosure, RVector, Sym
from .mask import MASKS, MaskScope, Quosure, argument_text, check_env, failing_call, run, written_in
from .rlang import RlangError


class SelectError(RError):
    """tidyselect's error: its lines after the first are rlang's bullets."""


def _missing_column(name):
    return SelectError("Can't select columns that don't exist.\n✖ Column `%s` doesn't exist." % name)


def _is_variable(sess, name):
    """Whether name is a variable's here, other than a function's."""
    v = next((scope[name] for scope, _ in reversed(sess.scopes) if name in scope), None)
    if v is None:
        v, _ = sess._binding(name, sess.frame)
    return (sess.values.get(name) if v is None else v) is not None and not isinstance(v, (RClosure, RBuiltin))


def _fn_name(e):
    return e.fn.name if isinstance(e, Lang) and isinstance(e.fn, Sym) else None


def _value(sess, e, helper):
    """The value of e, an argument of a helper such as all_of(); an error in it is the helper's (dplyr 1.2.1: "In
    argument: `all_of(nope)`.").  It is no function's code, as another verb's argument isn't (Session.masked)."""
    check_env(e, True)
    framed, handlers = _calls_any(e, _FRAMED), sess.handlers
    if handlers is not None:
        from ..conditions import SELECTION
        sess.handlers = (SELECTION, handlers)
    if framed:
        sess.scopes.append((MaskScope(), len(sess.stacks)))
    try:
        return run(sess, e)
    except (NotSupported, RlangError):
        raise
    except RError as err:
        raise SelectError("\u2139 In argument: `%s`.\nCaused by error%s:\n! %s" % (
            argument_text(None, helper), failing_call(sess, err, e), err.message))
    finally:
        sess.handlers = handlers
        if framed:
            sess.scopes.pop()


# (the calls that ask for the function they are in)
_FRAMED = frozenset(("return", "Recall", "missing", "nargs", "on.exit", "match.arg", "environment"))


def _calls_any(e, names):
    if isinstance(e, Quosure):
        return _calls_any(e.expr, names)
    return isinstance(e, Lang) and (_fn_name(e) in names or _calls_any(e.fn, names)
                                    or any(_calls_any(a, names) for _, a in e.args))


def _string(sess, e, what, helper):
    v = _value(sess, e, helper)
    if not (isinstance(v, RVector) and v.type == "character"):
        raise NotSupported("%s() of something other than strings" % what)
    return [s for s in v.data if s is not None]


def _helper_args(e):
    pos = [v for n, v in e.args if n is None]
    named = {n: v for n, v in e.args if n is not None}
    return pos, named


def _whole(x):
    return isinstance(x, (int, float)) and math.isfinite(x) and x == math.trunc(x)


def _location(e, k, n):
    """Position k (1-based, a whole number) of a literal, checked as tidyselect checks it."""
    if not _whole(k):
        if not (isinstance(e, RVector) and len(e.data) == 1):
            raise NotSupported("select() of a position that isn't a whole number")
        raise SelectError("Can't select columns with `%s`.\n\u2716 Can't convert from `%s` <double> to <integer> due "
                          "to loss of precision." % (deparse(e), deparse(e)))
    k = int(k)
    if k > n:
        raise SelectError("Can't select columns past the end.\n\u2139 Location %d doesn't exist.\n\u2139 There %s only "
                          "%d column%s." % (k, "is" if n == 1 else "are", n, "" if n == 1 else "s"))
    return k


def positions(sess, e, names):
    """The 0-based column positions selected by expression e, in order (a list; may repeat)."""
    n = len(names)
    if isinstance(e, Quosure):
        # (a caller's selection: its helpers' arguments are the caller's variables, never columns)
        with written_in(sess, e.env):
            return positions(sess, e.expr, names)
    if e is NULL:
        return []
    if isinstance(e, Sym):
        if e.name in names:
            return [names.index(e.name)]
        if e.name == "...":
            # (-...: R's error, after a deprecation warning Rill doesn't have)
            raise NotSupported("select() of `...` in an operator")
        if _is_variable(sess, e.name):
            # (tidyselect takes the variable's value, with a deprecation warning Rill doesn't have)
            raise NotSupported("select() by a variable that is no column: all_of(%s)" % e.name)
        raise _missing_column(e.name)
    if isinstance(e, RVector) and not e.attrs:
        if e.type == "character":
            out = []
            for s in e.data:
                if s not in names:
                    raise _missing_column(s)
                out.append(names.index(s))
            return out
        if e.type in ("double", "integer"):
            out = []
            for k in e.data:
                if k is None or k == 0:
                    raise NotSupported("select() of an NA or zero position")
                if k < 0:
                    if not _whole(k):
                        raise NotSupported("select() of a position that isn't a whole number")
                    # (a value: -1 written in the selection is the operator's)
                    raise SelectError("Selections can't have negative values.")
                out.append(_location(e, k, n) - 1)
            return out
    name = _fn_name(e)
    if name == "(" and len(e.args) == 1:
        return positions(sess, e.args[0][1], names)
    if name in ("-", "!") and len(e.args) == 1:
        drop = set(positions(sess, e.args[0][1], names))
        return [i for i in range(n) if i not in drop]
    if name == "c":
        out = []
        for k, (argname, a) in enumerate(e.args):
            if argname is not None:
                raise NotSupported("select() of a named element of c()")
            # (only a first element that excludes starts from every column; a later one removes from what came
            # before, even when nothing is left: c(a, -a, -b) is no column, dplyr 1.2.1)
            if _excludes(a) and k == 0:
                out = list(range(n))
            if _excludes(a):
                left = set(positions(sess, a, names))
                out = [i for i in out if i in left]
            else:
                out += positions(sess, a, names)
        return out
    if name == ":" and len(e.args) == 2:
        lo, hi = (_one(sess, a[1], names) for a in e.args)
        step = 1 if hi >= lo else -1
        return list(range(lo, hi + step, step))
    if name in ("&", "|") and len(e.args) == 2:
        a, b = (positions(sess, x[1], names) for x in e.args)
        if name == "&":
            if all(isinstance(x, Sym) for _, x in e.args):
                raise SelectError("Can't take the intersection of two columns.\n\u2139 `%s` is always an empty selection."
                                  % argument_text(None, e))
            return [i for i in a if i in set(b)]
        return a + [i for i in b if i not in set(a)]
    if name in ("starts_with", "ends_with", "contains", "matches"):
        pos, named = _helper_args(e)
        if len(pos) != 1 or set(named) - {"ignore.case"}:
            raise NotSupported("%s() with these arguments" % name)
        ignore = True
        if "ignore.case" in named:
            iv = _value(sess, named["ignore.case"], e)
            ignore = bool(iv.data[0]) if isinstance(iv, RVector) and iv.data else True
        pats = _string(sess, pos[0], name, e)
        out = []
        # (pattern by pattern, each one's columns in their order, a column once: tidyselect's order)
        for p in pats:
            q = p.lower() if ignore and name != "matches" else p
            if name == "matches":
                try:
                    rx = re.compile(translate(p, names, "matches()"), re.DOTALL | (re.IGNORECASE if ignore else 0))
                except re.error:
                    raise NotSupported("matches() with a pattern Rill can't compile as a regular expression")
            for i, col in enumerate(names):
                c = col.lower() if ignore else col
                hit = (c.startswith(q) if name == "starts_with" else c.endswith(q) if name == "ends_with"
                       else q in c if name == "contains" else rx.search(col) is not None)
                if hit and i not in out:
                    out.append(i)
        return out
    if name == "everything" and not e.args:
        return list(range(n))
    if name == "last_col":
        pos, named = _helper_args(e)
        off = 0
        if pos or "offset" in named:
            v = _value(sess, (pos or [named["offset"]])[0], e)
            if not (isinstance(v, RVector) and len(v.data) == 1 and _whole(v.data[0])):
                raise NotSupported("last_col(offset =) other than one whole number")
            off = int(v.data[0])
        if not 0 <= off < n:
            raise NotSupported("last_col() with an offset past the columns")
        return [n - 1 - off]
    if name in ("all_of", "any_of") and len(e.args) == 1:
        v = _value(sess, e.args[0][1], e)
        if not (isinstance(v, RVector) and v.type == "character"):
            raise NotSupported("%s() of something other than strings" % name)
        if v.attrs and v.attrs.get("names") is not None:
            # (its names rename the columns in select() and are an error where renaming isn't allowed (drop_na());
            # neither is done here yet: refused rather than the names dropped)
            raise NotSupported("%s() of a named vector" % name)
        out = [names.index(s) for s in v.data if s in names]
        lost = [s for s in v.data if s not in names]
        if lost and name == "all_of":
            if None in lost:
                raise NotSupported("all_of() of an NA name")
            # (of more than five the first five: `a`, `b`, `c`, `d`, `e`, etc.)
            some = ["`%s`" % s for s in lost[:5]] + ["etc."] * (len(lost) > 5)
            raise SelectError(
                "\u2139 In argument: `%s`.\nCaused by error in `all_of()`:\n! Can't subset elements that don't exist.\n"
                "\u2716 Element%s %s do%s exist." % (
                    argument_text(None, e), "s" * (len(lost) > 1), some[0] if len(lost) == 1 else
                    " and ".join(some) if len(lost) == 2 else "%s, %s%s" % (", ".join(some[:-1]), "" if len(lost) > 5 else "and ", some[-1]),
                    "n't" if len(lost) > 1 else "esn't"))
        return out
    raise NotSupported("this selection in select()")


def _excludes(e):
    """-sel: removes from what came before (from every column when it comes first).  !sel is not one: it selects
    sel's complement, joined like any other selection (select(d, a, !b) is a and c, dplyr 1.2.1)."""
    if isinstance(e, Quosure):
        return _excludes(e.expr)
    return _fn_name(e) == "-" and len(e.args) == 1


def _one(sess, e, names):
    p = positions(sess, e, names)
    if len(p) != 1:
        raise NotSupported("a range of columns whose end is more than one column")
    return p[0]


def _unique_names(chosen):
    names = [k for k, _ in chosen]
    for i, k in enumerate(names):
        if k in names[:i]:
            if names.count(k) > 2 or len({m for m in names if names.count(m) > 1}) > 1:
                raise NotSupported("select() giving several duplicated names")
            raise SelectError("Names must be unique.\n\u2716 These names are duplicated:\n  * \"%s\" at locations %d "
                              "and %d." % (k, names.index(k) + 1, i + 1))


def select_columns(sess, args, names):
    """[(output name, position)] for select()'s arguments, as tidyselect combines them: each argument's columns in
    order; a column already chosen isn't chosen again unnamed; new = col renames col in place when it was chosen
    under its own name, and otherwise adds it again under the new name (u = a, v = a gives both); the same column
    under the same name is chosen once.  A first argument that excludes starts from every column; the output's
    names must be unique."""
    # (a caller's code inside a selection sees no columns, those of a verb around this one neither)
    MASKS.append(None)
    try:
        return _selected(sess, args, names)
    finally:
        MASKS.pop()


def _selected(sess, args, names):
    chosen = []    # [output name, position, renamed?]
    for k, (argname, e) in enumerate(args):
        if _excludes(e):
            if k == 0:
                chosen = [[names[i], i, False] for i in range(len(names))]
            left = set(positions(sess, e, names))
            chosen = [c for c in chosen if c[1] in left]
            continue
        sel = positions(sess, e, names)
        if argname is not None and len(sel) != 1:
            raise NotSupported("renaming several columns at once in select()")
        for i in sel:
            if argname is None:
                if not any(c[1] == i for c in chosen):
                    chosen.append([names[i], i, False])
                continue
            if any(c[1] == i and c[0] == argname for c in chosen):
                continue
            own = next((c for c in chosen if c[1] == i and not c[2]), None)
            if own is not None:
                own[0], own[2] = argname, True
            else:
                chosen.append([argname, i, True])
    out = [(c[0], c[1]) for c in chosen]
    _unique_names(out)
    return out
