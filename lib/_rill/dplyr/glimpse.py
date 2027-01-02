"""glimpse(x, width = NULL): a data frame's columns down the page, each one's first values across it.

Ported from pillar 1.11.1, MIT (R/glimpse.R: glimpse.tbl, format_glimpse and its methods), Copyright (c) 2016
pillar authors (NOTICE.md).  "Rows: n" and "Columns: m" (and a grouped tibble's "Groups: g [k]"), then for each
column "$ name <type> " and its first width / 3 values formatted as format(x, trim = TRUE) formats them (strings
quoted as encodeString() quotes them; a factor's labels quoted only when one has a comma), joined by ", " and cut
to the width with "…".
"""

import math

from ..eval import NotSupported
from ..factors import is_factor, labels_of
from ..frames import is_df, nrow_of
from ..values import NULL, RList, RVector, lgl
from ..tibble import _extent, _trunc, big_mark, group_summary, tick, type_sum
from .frame import classed, columns, take


def _quoted(s):
    """encodeString(s, quote = '"')."""
    out = ['"']
    for ch in s:
        if ch == '"':
            out.append('\\"')
        elif ch == "\\":
            out.append("\\\\")
        elif ch == "\n":
            out.append("\\n")
        elif ch == "\t":
            out.append("\\t")
        elif ch == "\r":
            out.append("\\r")
        elif ch in "\a\b\f\v":
            out.append({"\a": "\\a", "\b": "\\b", "\f": "\\f", "\v": "\\v"}[ch])
        elif ord(ch) < 32 or ord(ch) == 127:
            out.append("\\%03o" % ord(ch))
        else:
            out.append(ch)
    out.append('"')
    return "".join(out)


def _formatted(sess, col):
    """format_glimpse(col): each value's text."""
    if isinstance(col, RList):
        raise NotSupported("glimpse() of a list column")
    if is_factor(col):
        labels = labels_of(col)
        levels = [l for l in col.attrs["levels"].data if l is not None]
        if any("," in l for l in levels):
            return ["NA" if l is None else _quoted(l) for l in labels]
        return ["NA" if l is None else l for l in labels]
    if col.type == "character" and not (col.attrs and "class" in col.attrs):
        return ["NA" if s is None else _quoted(s) for s in col.data]
    if col.attrs and "dim" in col.attrs:
        raise NotSupported("glimpse() of a matrix column")
    from ..strings import format_
    from ..values import Lang, sym
    v = format_(sess, Lang(sym("format"), []), [("x", col), ("trim", lgl([True]))])
    if not (isinstance(v, RVector) and v.type == "character"):
        raise NotSupported("glimpse() of a column of this type")
    # (a missing date has no text of its own)
    return ["NA" if s is None else s for s in v.data]


def glimpse_(sess, call, args):
    x, width = None, None
    for name, a in args:
        if name in (None, "x") and x is None:
            x = a
        elif name == "width":
            if a is NULL:
                continue
            if not (isinstance(a, RVector) and a.type in ("double", "integer") and len(a.data) == 1
                    and a.data[0] is not None and math.isfinite(a.data[0]) and a.data[0] >= 1):
                raise NotSupported("glimpse(width =) other than a positive number")
            width = int(a.data[0])
        else:
            raise NotSupported("glimpse() with these arguments")
    if x is None:
        from ..eval import RError
        raise RError('argument "x" is missing, with no default', call)
    if not is_df(x):
        raise NotSupported("glimpse() of something other than a data frame")
    if width is None:
        width = sess.options["width"]
    n = nrow_of(x)
    cols = columns(x)
    out = ["Rows: %s" % big_mark(n), "Columns: %s" % big_mark(len(cols))]
    groups = group_summary(x)
    if groups is not None:
        out.append("Groups: " + groups)
    if cols:
        shown = list(range(min(n, int(width / 3))))
        titles = [tick(k) for k, _ in cols]
        tw = max(_extent(t) for t in titles)
        heads = []
        for t, (_, c) in zip(titles, cols):
            kind = type_sum(c)
            if kind is None:
                raise NotSupported("glimpse() of a column of this type")
            heads.append("$ %s <%s> " % (t + " " * (tw - _extent(t)), kind))
        for head, (_, c) in zip(heads, cols):
            # (each line's own room: the width less its "$ name <type> " and one)
            values = ", ".join(_formatted(sess, take(c, shown)))
            out.append(head + _trunc(values, width - _extent(head) - 1))
    sess.write_out("\n".join(out) + "\n")
    sess.visible = False
    return x
