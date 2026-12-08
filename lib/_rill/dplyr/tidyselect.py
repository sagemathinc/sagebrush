"""tidyselect's selection language, for select() (and later rename() and relocate()): which columns an argument
names, interpreted on the expression, never evaluated as R code except the values all_of() and any_of() take and
the helpers' patterns.

- a column's name (bare or as a string), a position, or a negative one;
- -sel and !sel exclude; sel1 & sel2 and sel1 | sel2 intersect and join; a:b is a range of columns;
- c(...) joins; starts_with(), ends_with(), contains() (ignore.case = TRUE), matches() (a regular expression),
  everything(), last_col(offset = 0), all_of() and any_of();
- new = sel renames.
The first argument being an exclusion starts from every column, as tidyselect does.
"""

import re

from ..eval import NotSupported, RError
from ..values import Lang, RVector, Sym


class SelectError(RError):
    """tidyselect's error: its lines after the first are rlang's bullets."""


def _missing_column(name):
    return SelectError("Can't select columns that don't exist.\n✖ Column `%s` doesn't exist." % name)


def _fn_name(e):
    return e.fn.name if isinstance(e, Lang) and isinstance(e.fn, Sym) else None


def _string(sess, e, what):
    v = sess.evaluate(e)
    if not (isinstance(v, RVector) and v.type == "character"):
        raise NotSupported("%s() of something other than strings" % what)
    return [s for s in v.data if s is not None]


def _helper_args(e):
    pos = [v for n, v in e.args if n is None]
    named = {n: v for n, v in e.args if n is not None}
    return pos, named


def positions(sess, e, names):
    """The 0-based column positions selected by expression e, in order (a list; may repeat)."""
    n = len(names)
    if isinstance(e, Sym):
        if e.name in names:
            return [names.index(e.name)]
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
                k = int(k)
                if k < 0:
                    return [i for i in range(n) if i != -k - 1]
                if not 1 <= k <= n:
                    raise NotSupported("select() of a position past the last column")
                out.append(k - 1)
            return out
    name = _fn_name(e)
    if name == "(" and len(e.args) == 1:
        return positions(sess, e.args[0][1], names)
    if name in ("-", "!") and len(e.args) == 1:
        drop = set(positions(sess, e.args[0][1], names))
        return [i for i in range(n) if i not in drop]
    if name == "c":
        out = []
        for argname, a in e.args:
            if argname is not None:
                raise NotSupported("select() of a named element of c()")
            if _excludes(a) and not out:
                out = list(range(n))
            if _excludes(a):
                drop = set(positions(sess, a.args[0][1], names))
                out = [i for i in out if i not in drop]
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
            return [i for i in a if i in set(b)]
        return a + [i for i in b if i not in set(a)]
    if name in ("starts_with", "ends_with", "contains", "matches"):
        pos, named = _helper_args(e)
        if len(pos) != 1 or set(named) - {"ignore.case"}:
            raise NotSupported("%s() with these arguments" % name)
        ignore = True
        if "ignore.case" in named:
            iv = sess.evaluate(named["ignore.case"])
            ignore = bool(iv.data[0]) if isinstance(iv, RVector) and iv.data else True
        pats = _string(sess, pos[0], name)
        out = []
        for i, col in enumerate(names):
            c = col.lower() if ignore else col
            for p in pats:
                q = p.lower() if ignore and name != "matches" else p
                hit = (c.startswith(q) if name == "starts_with" else c.endswith(q) if name == "ends_with"
                       else q in c if name == "contains"
                       else re.search(p, col, re.IGNORECASE if ignore else 0) is not None)
                if hit:
                    out.append(i)
                    break
        return out
    if name == "everything" and not e.args:
        return list(range(n))
    if name == "last_col":
        pos, named = _helper_args(e)
        off = 0
        if pos or "offset" in named:
            v = sess.evaluate((pos or [named["offset"]])[0])
            off = int(v.data[0])
        if not 0 <= off < n:
            raise NotSupported("last_col() with an offset past the columns")
        return [n - 1 - off]
    if name in ("all_of", "any_of") and len(e.args) == 1:
        v = sess.evaluate(e.args[0][1])
        if not (isinstance(v, RVector) and v.type == "character"):
            raise NotSupported("%s() of something other than strings" % name)
        out = []
        for s in v.data:
            if s in names:
                out.append(names.index(s))
            elif name == "all_of":
                raise SelectError("Can't subset elements that don't exist.\n✖ Element `%s` doesn't exist." % s)
        return out
    raise NotSupported("this selection in select()")


def _excludes(e):
    return _fn_name(e) in ("-", "!") and len(e.args) == 1


def _one(sess, e, names):
    p = positions(sess, e, names)
    if len(p) != 1:
        raise NotSupported("a range of columns whose end is more than one column")
    return p[0]


def select_columns(sess, args, names):
    """[(output name, position)] for select()'s arguments: each argument's columns in order, without repeats; a
    name renames; a first argument that excludes starts from every column."""
    chosen = []
    renamed = {}
    for k, (argname, e) in enumerate(args):
        if _excludes(e):
            if k == 0:
                chosen = list(range(len(names)))
            drop = set(positions(sess, e.args[0][1], names))
            chosen = [i for i in chosen if i not in drop]
            continue
        sel = positions(sess, e, names)
        if argname is not None:
            if len(sel) != 1:
                raise NotSupported("renaming several columns at once in select()")
            renamed[sel[0]] = argname
        for i in sel:
            if i not in chosen:
                chosen.append(i)
    return [(renamed.get(i, names[i]), i) for i in chosen]
