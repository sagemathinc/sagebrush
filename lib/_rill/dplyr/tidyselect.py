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

import math
import re

from ..eval import NotSupported, RError
from ..fmt import deparse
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


# (POSIX character classes in a bracket expression, as ASCII ranges: matches() takes an extended regular
# expression, R's default regex, where [[:digit:]] is a digit; Python's re has no such classes)
_POSIX = {"alpha": "a-zA-Z", "digit": "0-9", "alnum": "a-zA-Z0-9", "upper": "A-Z", "lower": "a-z",
          "space": " \\t\\n\\r\\f\\v", "blank": " \\t", "xdigit": "0-9A-Fa-f",
          "punct": "!-/:-@\\[-`{-~", "cntrl": "\\x00-\\x1f\\x7f", "print": " -~", "graph": "!-~"}


def _posix_classes(p, names):
    """Pattern p as Python's re reads R's extended regular expressions: bracket expressions' POSIX classes as
    ranges, a backslash inside brackets as itself, $ as the end of the name.  Refused: a class Rill doesn't map, an
    equivalence class or collating element, and a class used where a column's name isn't ASCII (R's classes take
    the locale's letters)."""
    out, i, used = [], 0, False
    while i < len(p):
        c = p[i]
        if c == "\\":
            out.append(p[i:i + 2])
            i += 2
            continue
        if c != "[":
            # ($ is the end of the name, never before a final newline as Python's is)
            out.append("\\Z" if c == "$" else c)
            i += 1
            continue
        # (a bracket expression: "]" first, or after "^", is a literal)
        j = i + 1
        body = ["["]
        if j < len(p) and p[j] == "^":
            body.append("^")
            j += 1
        if j < len(p) and p[j] == "]":
            body.append("\\]")
            j += 1
        while j < len(p) and p[j] != "]":
            if p.startswith("[:", j):
                k = p.find(":]", j + 2)
                cls = p[j + 2:k] if k >= 0 else None
                if cls not in _POSIX:
                    raise NotSupported("matches() with this character class")
                body.append(_POSIX[cls])
                used = True
                j = k + 2
            elif p.startswith("[=", j) or p.startswith("[.", j):
                raise NotSupported("matches() with this bracket expression")
            else:
                # (a backslash is itself inside brackets, R 4.5.3: "[\\.]" matches "." or "\\")
                body.append("\\" + p[j] if p[j] in "[\\" else p[j])
                j += 1
        if j >= len(p):
            raise NotSupported("matches() with an unclosed bracket")
        out.append("".join(body) + "]")
        i = j + 1
    if used and any(not col.isascii() for col in names):
        raise NotSupported("matches() with a character class on names that aren't ASCII")
    return "".join(out)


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
                if k is None or k == 0:
                    raise NotSupported("select() of an NA or zero position")
                if k < 0:
                    if len(e.data) != 1:
                        raise NotSupported("select() of several negative positions in one vector")
                    k = _location(e, -k, n)
                    return [i for i in range(n) if i != k - 1]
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
        # (pattern by pattern, each one's columns in their order, a column once: tidyselect's order)
        for p in pats:
            q = p.lower() if ignore and name != "matches" else p
            if name == "matches":
                try:
                    rx = re.compile(_posix_classes(p, names), re.DOTALL | (re.IGNORECASE if ignore else 0))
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
            v = sess.evaluate((pos or [named["offset"]])[0])
            if not (isinstance(v, RVector) and len(v.data) == 1 and _whole(v.data[0])):
                raise NotSupported("last_col(offset =) other than one whole number")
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
    """-sel: removes from what came before (from every column when it comes first).  !sel is not one: it selects
    sel's complement, joined like any other selection (select(d, a, !b) is a and c, dplyr 1.2.1)."""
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
    chosen = []    # [output name, position, renamed?]
    for k, (argname, e) in enumerate(args):
        if _excludes(e):
            if k == 0:
                chosen = [[names[i], i, False] for i in range(len(names))]
            drop = set(positions(sess, e.args[0][1], names))
            chosen = [c for c in chosen if c[1] not in drop]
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
