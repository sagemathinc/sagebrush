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

from ..eval import HOLDING, MaskScope, NotSupported, RError, ended
from ..deparse import deparse
from ..rregex import translate
from ..values import NULL, Lang, RBuiltin, RClosure, RVector, Sym
from .mask import (MASKS, Quosure, _symbols, again, argument_text, bare_env, caused, enclosing, env_pronoun, failing_call, in_argument,
                   jumps, run, with_refusal, written_in)
from .rlang import RlangError


class Names(list):
    """The columns' names, with the columns for where()."""

    def __init__(self, names, cols):
        list.__init__(self, names)
        self.cols = cols


class SelectError(RError):
    """tidyselect's error: its lines after the first are rlang's bullets.  within: the function an across() or if_any()
    names for it, where that isn't itself."""
    within = None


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
    return _helped(sess, e, helper, lambda: _framed(sess, e) if ".env" in _symbols(e) or _calls_any(e, _FRAMED) else run(sess, e))


def _framed(sess, e):
    entry = [MaskScope({".env": env_pronoun(bare_env(e))}), len(sess.stacks)]
    sess.scopes.append(entry)
    try:
        return jumps(sess, e, entry=entry)
    finally:
        ended(sess.scopes.pop())


def _helped(sess, e, helper, value):
    handlers = sess.handlers
    if handlers is not None:
        from ..conditions import SELECTION
        sess.handlers = (SELECTION, handlers)
    depth = len(HOLDING)
    HOLDING.append((handlers, None, len(sess.stacks)))
    try:
        return value()
    except (NotSupported, RlangError):
        raise
    except RError as err:
        where, refusal = "", err.refusal
        try:
            where = failing_call(sess, err, e)
        except NotSupported as unknown:
            refusal = unknown
        failed = again(SelectError("%s%s" % (
            in_argument(sess, argument_text(None, helper)), caused(where, err.message))), err)
        raise with_refusal(failed, refusal)
    finally:
        del HOLDING[depth:]
        sess.handlers = handlers


# (the calls that ask for the function they are in)
_FRAMED = frozenset(("return", "Recall", "missing", "nargs", "on.exit", "match.arg"))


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
    return int(k)


# (how many positions past the columns a range may name before it is refused: Rill's own limit, for the time and memory
# the list takes)
_PAST = 10000


def _present(at, n, e=None):
    """The positions at, those past the n columns an error that names them; e is the selection where it is one number,
    which tidyselect 1.2.1 checks in a function of its own."""
    gone = [str(k) for k in dict.fromkeys(i + 1 for i in at if i >= n)]
    if not gone:
        return at
    from .groups import _and_list
    if len(gone) > 5:
        gone[3:-2] = ["\u2026"]
    err = SelectError("Can't select columns past the end.\n\u2139 Location%s %s exist.\n\u2139 There %s only %d column%s."
                      % ("" if len(gone) == 1 else "s", _and_list(gone) + (" doesn't" if len(gone) == 1 else " don't"),
                         "is" if n == 1 else "are", n, "" if n == 1 else "s"))
    while isinstance(e, Quosure):
        e = e.expr
    if isinstance(e, RVector):
        err.within = "vars_select_eval"
    raise err


def positions(sess, e, names):
    """The 0-based column positions selected by expression e, in order (a list; may repeat), those past the columns too:
    _present() checks them when the whole selection is known, and what an operator excludes before that."""
    n = len(names)
    if isinstance(e, Quosure):
        # (a caller's selection: its helpers' arguments are the caller's variables, never columns)
        with written_in(sess, e.env, e.data):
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
        drop = set(_present(positions(sess, e.args[0][1], names), n))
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
                drop = _excluded(sess, a, names)
                out = [i for i in out if i not in drop]
            else:
                out += positions(sess, a, names)
        return out
    if name == ":" and len(e.args) == 2:
        lo, hi = (_one(sess, a[1], names) for a in e.args)
        if max(lo, hi) > n + _PAST:
            raise NotSupported("select() of a range of positions this far past the columns")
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
    if name == "character" and not e.args:
        return []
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
        out = []
        for s in v.data:
            if s in names:
                out.append(names.index(s))
            elif name == "all_of":
                from .groups import _and_list
                gone = ["`%s`" % k for k in v.data if k not in names]
                if None in v.data:
                    raise NotSupported("all_of() of an NA name")
                # (of more than five the first five: `a`, `b`, `c`, `d`, `e`, etc.)
                shown = _and_list(gone) if len(gone) < 6 else ", ".join(gone[:5] + ["etc."])
                raise SelectError("%s\nCaused by error in `all_of()`:\n! Can't subset elements that "
                                  "don't exist.\n\u2716 %s." % (in_argument(sess, argument_text(None, e)), "Element %s doesn't exist" % gone[0]
                                                               if len(gone) == 1 else "Elements %s don't exist" % shown))
        return out
    if name == "where" and len(e.args) == 1 and isinstance(names, Names):
        from .across import function_of, predicate
        by = e.args[0][1]
        if isinstance(by, Sym) and by.name == "...":
            raise NotSupported("where() of `...`")
        f = _helped(sess, by, e, lambda: function_of(sess, by, enclosing(sess)))
        out = []
        for i, c in enumerate(names.cols):
            v = predicate(sess, f, c)
            if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
                raise NotSupported("where() whose function gives something other than TRUE or FALSE")
            if v.data[0]:
                out.append(i)
        return out
    raise NotSupported("this selection in select()")


def _excludes(e):
    """-sel: removes from what came before (from every column when it comes first).  !sel is not one: it selects
    sel's complement, joined like any other selection (select(d, a, !b) is a and c, dplyr 1.2.1)."""
    if isinstance(e, Quosure):
        return _excludes(e.expr)
    return _fn_name(e) == "-" and len(e.args) == 1


def _excluded(sess, e, names):
    """The columns -sel excludes.  (A position past the columns that an earlier selection gave stays, for its error:
    select(d, 1:4, -g) of three columns is one, dplyr 1.2.1.)"""
    return set(range(len(names))) - set(positions(sess, e, names))


def _one(sess, e, names):
    p = positions(sess, e, names)
    if len(p) != 1:
        raise NotSupported("a range of columns whose end is more than one column")
    return p[0]


def _unique_names(chosen):
    names = [k for k, _ in chosen]
    seen = set()
    for i, k in enumerate(names):
        if k not in seen:
            seen.add(k)
        else:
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
            drop = _excluded(sess, e, names)
            chosen = [c for c in chosen if c[1] not in drop]
            continue
        sel = positions(sess, e, names)
        if argname is not None and len(sel) != 1:
            raise NotSupported("renaming several columns at once in select()")
        have = {c[1] for c in chosen}
        for i in sel:
            if argname is None:
                if i not in have:
                    have.add(i)
                    chosen.append([names[i] if i < len(names) else None, i, False])
                continue
            if any(c[1] == i and c[0] == argname for c in chosen):
                continue
            own = next((c for c in chosen if c[1] == i and not c[2]), None)
            if own is not None:
                own[0], own[2] = argname, True
            else:
                chosen.append([argname, i, True])
    _present([c[1] for c in chosen], len(names), args[0][1] if len(args) == 1 else None)
    out = [(c[0], c[1]) for c in chosen]
    _unique_names(out)
    return out
