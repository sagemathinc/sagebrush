"""rbind() and cbind() when an argument is a data frame, and rbind.data.frame() and cbind.data.frame() (design/rill.md
§4): a first-use module.  What they return and refuse is R 4.5.3's as black-box output shows it (rill-tests/df/).

rbind: each data frame, matrix with column names or named list is matched to the first one by its column names; an
unnamed list or an atomic vector by position.  A column takes the type and class of the first data frame with rows, and
each argument's values are put into it in order, as x[i] <- value would: a wider type widens the whole column so far
(TRUE, 1.5, "x" gives "1", "1.5", "x"), a label a factor lacks is NA with a warning.  A factor's levels are first
extended by the levels, or the distinct strings, of the later data frames, not of lists or vectors.

cbind is data.frame(..., check.names = FALSE).

An error or warning that R raises inside these functions is shown by its message alone.
"""

import re

from . import mem
from .dfops import carried, renewed
from .eval import PLAIN, NotSupported, RError, argument_expr
from .factors import is_factor, levels_of, make
from .frames import (AUTO_ROWS, _auto_rows, _flag, _is_date_column, _is_time_column, data_frame, is_df,
                     make_df, make_unique, nrow_of, unique_bytes)
from .mat import dimnames, dims
from .values import NULL, Lang, RList, RVector, Sym, sym

_TYPES = {"logical": 0, "integer": 1, "double": 2, "character": 3}
# (the strings as.Date() reads without a format, yyyy-mm-dd and yyyy/mm/dd, ?as.Date; anything else is refused)
_ISO = re.compile(r"\d{4}([-/])\d{2}\1\d{2}\Z")
# (the options of rbind.data.frame, ?rbind)
_OPTIONS = ("deparse.level", "make.row.names", "stringsAsFactors", "factor.exclude")


def error(message):
    err = RError(message)
    err.bare = True
    return err


def argument_name(expr):
    """The name data.frame() gives a column whose argument, written as expr, has no tag (R 4.5.3)."""
    from .apply import written_name
    expr = argument_expr(expr)
    return expr.name if isinstance(expr, Sym) else written_name(expr)


def has_frame(args):
    """Whether rbind() or cbind() of these arguments is the data frame method's (?cbind, "Dispatch")."""
    return any(isinstance(v, RList) and is_df(v) for _, v in args)


# ---------------------------------------------------------------- data.frame()'s matrix and list arguments

def as_frame(sess, v, name, expr, as_factors=False):
    """data.frame()'s argument v, a matrix or a plain list, as the data frame its columns make (R 4.5.3): a matrix's
    columns under its column names, else 1, 2, ... (one column without a name: the argument's own); a list's elements
    under their names, else their values' text.  as_factors: strings become factors, but not those of a data frame inside
    the list (stringsAsFactors = TRUE, R 4.5.3)."""
    if isinstance(v, RVector) and v.attrs and set(v.attrs) <= {"dim", "dimnames"} and v.type in _TYPES:
        d = dims(v)
        if d is None:
            raise NotSupported("data.frame() of this kind of value")
        nr, nc = d
        rn, cn = dimnames(v)
        if rn is not None and (None in rn.data or len(set(rn.data)) != nr):
            raise NotSupported("data.frame() of a matrix with repeated or missing row names")
        if cn is not None:
            if None in cn.data or "" in cn.data:
                raise NotSupported("data.frame() of a matrix with a missing or empty column name")
        with mem.reserve(nr * nc, v.type, (nc, "character"), (nr, "character")):
            data = list(v.data)
            cols = [RVector(v.type, data[j * nr:(j + 1) * nr]) for j in range(nc)]
            if as_factors and v.type == "character":
                from .mkfactor import factor
                cols = [factor(sess, PLAIN, [("x", c)]) for c in cols]
            if cn is not None:
                names = list(cn.data)
            elif nc == 1:
                names = [name or argument_name(expr)]
            else:
                names = [str(j + 1) for j in range(nc)]
            return make_df(cols, names, _auto_rows(nr) if rn is None else RVector("character", list(rn.data)))
    if type(v) is RList and (not v.attrs or set(v.attrs) == {"names"}):
        tags = v.attrs["names"].data if v.attrs else [None] * len(v.data)
        items, names = [], []
        for tag, e in zip(tags, v.data):
            if not isinstance(e, RVector) and not (e is not NULL and isinstance(e, RList)):
                raise NotSupported("data.frame() of a list with an element of this kind")
            if isinstance(e, RVector) and e.attrs and "dim" in e.attrs and "class" in e.attrs and \
                    list(e.attrs["class"].data) == ["table"]:
                from .dfops import table_frame
                e = table_frame(e, strings=as_factors if e.type == "character" else None)
            if type(e) is RList and not is_df(e) or isinstance(e, RVector) and e.attrs and "dim" in e.attrs and \
                    "class" not in e.attrs:
                e = as_frame(sess, e, tag, e, as_factors)
            if is_df(e):
                # (several columns go under the element's name and their own, one under its own, R 4.5.3)
                own = e.attrs["names"].data
                names += ["%s.%s" % (tag, nm) for nm in own] if tag and len(own) > 1 else own
            else:
                names.append(tag or argument_name(e))
            # (under a stand-in name, as a list's element may be named row.names or check.names)
            items.append(("x", e))
        out = data_frame(sess, Lang(sym("data.frame"), items), items + [
            ("check.names", RVector("logical", [False])), ("stringsAsFactors", RVector("logical", [as_factors]))], plain=True)
        out.attrs["names"] = RVector("character", names)
        return out
    raise NotSupported("data.frame() of this kind of value")


# ---------------------------------------------------------------- cbind()

def cbind(sess, call, args):
    kept, exprs = [], []
    for k, (name, v) in enumerate(args):
        if name == "deparse.level":
            continue
        if name == "check.names":
            raise error('formal argument "check.names" matched by multiple actual arguments')
        kept.append((name, v))
        exprs.append(call.args[k])
    kept.append(("check.names", RVector("logical", [False])))
    return data_frame(sess, Lang(call.fn, exprs), kept, plain=True)


# ---------------------------------------------------------------- rbind()

class _Piece:
    """One argument's rows: its columns (one vector each, already in the argument's own order), their names or None,
    its row count, tag, row names or None, and whether it came as a data frame or matrix (frame) or as an atomic
    vector (atom)."""
    __slots__ = ("cols", "names", "n", "tag", "rows", "frame", "atom", "source")


def _piece(tag, v):
    p = _Piece()
    p.tag, p.rows, p.frame, p.atom, p.source = tag, None, False, False, v
    if v is NULL:
        return None
    if isinstance(v, RList) and is_df(v):
        carried(v, "rbind()")
        if list(v.attrs["class"].data) not in (["data.frame"], ["tbl_df", "tbl", "data.frame"]):
            raise NotSupported("rbind() of this kind of data frame")
        p.cols, p.names, p.n, p.frame = v.data, v.attrs["names"].data, nrow_of(v), True
        rn = v.attrs["row.names"]
        # (rows 1:n count as numbered here, whether given or not: rbind(d, d[1, ]) has rows 1, 2, 3, 4, R 4.5.3)
        if rn.type != "integer" or list(rn.data) != list(range(1, p.n + 1)):
            p.rows = rn.data
        return p
    if isinstance(v, RVector) and v.attrs and "dim" in v.attrs:
        d = dims(v)
        if d is None or set(v.attrs) - {"dim", "dimnames"} or v.type not in _TYPES:
            raise NotSupported("rbind() of a data frame and this kind of value")
        nr, nc = d
        rn, cn = dimnames(v)
        data = v.data
        p.cols = [RVector(v.type, [data[j * nr + i] for i in range(nr)]) for j in range(nc)]
        # (as.data.frame() names a matrix's columns V1, V2, ...)
        p.names = ["V%d" % (j + 1) for j in range(nc)] if cn is None else cn.data
        p.n, p.frame = nr, True
        if rn is not None:
            if len(set(rn.data)) != nr:
                # (R makes them syntactic and unique first)
                raise NotSupported("rbind() of a data frame and a matrix with repeated row names")
            p.rows = rn.data
        return p
    if isinstance(v, RList):
        if type(v) is not RList or (v.attrs and set(v.attrs) != {"names"}):
            raise NotSupported("rbind() of a data frame and this kind of list")
        p.cols = v.data
        p.names = v.attrs["names"].data if v.attrs else None
        lengths = set()
        for e in v.data:
            if e is not NULL and (not isinstance(e, RVector) or e.type not in _TYPES or
                                  (e.attrs and not is_factor(e) and not _is_time_column(e)) or
                                  (e.attrs and "names" in e.attrs)):
                # (R keeps an element's names on the column, which a data frame's print doesn't show)
                raise NotSupported("rbind() of a data frame and a list with an element of this kind")
            lengths.add(0 if e is NULL else len(e.data))
        if len(lengths) > 1:
            raise error("invalid list argument: all variables should have the same length")
        p.n = lengths.pop() if lengths else 0
        return p
    if not isinstance(v, RVector) or v.type not in _TYPES or is_factor(v) or \
            (v.attrs and set(v.attrs) != {"names"} and not _is_time_column(v)):
        raise NotSupported("rbind() of a data frame and this kind of value")
    p.cols, p.names, p.n, p.atom = v, None, 1 if len(v.data) else 0, True
    return p


def _match(p, names):
    """The piece's columns in the order of the result's names (R 4.5.3: a repeated name takes the next one)."""
    if len(p.names) != len(names):
        raise error("numbers of columns of arguments do not match")
    if list(p.names) == names:
        return list(p.cols)
    where = {}
    for j in range(len(names) - 1, -1, -1):
        where.setdefault(p.names[j], []).append(j)
    out = []
    for s in names:
        at = where.get(s)
        if not at:
            raise error("names do not match previous names")
        out.append(p.cols[at.pop()])
    return out


def _row_names(pieces, total):
    """The result's row names (R 4.5.3): a tag alone names a single row, tag.name each of several.  Without a tag, a
    data frame keeps the names it was given; rows that were only numbered are 1, 2, ... of their own argument, or
    their positions in the result while every row before them is numbered too; a vector's row is its position.
    Repeated ones are made unique."""
    out, numbered, at = [], True, 0
    for p in pieces:
        n = p.n
        if p.tag:
            own = p.rows if p.rows is not None else range(1, n + 1)
            out += [p.tag] if n == 1 else ["%s.%s" % (p.tag, r) for r in own]
            numbered = numbered and p.atom
        elif p.rows is not None:
            out += p.rows
            numbered = False
        else:
            start = at if numbered or p.atom else 0
            out += range(start + 1, start + n + 1)
        at += n
    if numbered:
        # (a vector's tag names its row only beside a row that has a name of its own)
        return _auto_rows(total)
    if any(isinstance(r, str) for r in out) or len(set(out)) != len(out):
        return RVector("character", make_unique([str(r) for r in out], ""))
    return RVector("integer", out)


def _fill(data, at, values):
    """values put into data from position at, one by one: the engine's Python can't assign a slice of 130,000 elements
    (it raises RecursionError)."""
    for k, e in enumerate(values, at):
        data[k] = e


class _Column:
    """A result column while the arguments' values are put into it."""

    def __init__(self, lead, others, total):
        # lead: the column of the first data frame with rows, or None; others: the later data frames' columns
        self.data = [None] * total
        self.levels = self.attrs = self.units = None
        self.ordered = False
        self.type = lead.type if lead is not None else "logical"
        if lead is None:
            return
        if is_factor(lead):
            columns = [lead] + others
            self.levels = list(levels_of(lead))
            self.ordered = all("ordered" in c.attrs["class"].data for c in columns if is_factor(c))
            seen = set(self.levels)
            for c in columns:
                if is_factor(c) and None in levels_of(c):
                    raise NotSupported("rbind() of data frames whose factors have NA as a level")
            for c in others:
                more = levels_of(c) if is_factor(c) else c.data if c.type == "character" else ()
                for s in more:
                    if s is not None and s not in seen:
                        seen.add(s)
                        self.levels.append(s)
            self.codes = {s: i + 1 for i, s in enumerate(self.levels)}
        elif _is_time_column(lead):
            self.attrs = {k: a for k, a in lead.attrs.items() if k in ("class", "units")}
            self.date = _is_date_column(lead)
            if "units" in lead.attrs:
                self.units = lead.attrs["units"].data[0]
        elif lead.attrs and set(lead.attrs) != {"names"} or lead.type not in _TYPES:
            raise NotSupported("rbind() of data frames with a column of this kind")

    def put(self, sess, at, v):
        from .base import coerce, coerce_elt
        from .factors import labels_of
        n = len(v.data)
        if not (is_factor(v) or _is_time_column(v) or not v.attrs or set(v.attrs) == {"names"}) or v.type not in _TYPES:
            raise NotSupported("rbind() of data frames with a column of this kind")
        kind, data = v.type, v.data
        if is_factor(v):
            if None in levels_of(v):
                raise NotSupported("rbind() of data frames whose factors have NA as a level")
            kind, data = "character", labels_of(v)
        if self.levels is not None:
            if _is_time_column(v):
                raise NotSupported("rbind() of a factor column and a date or time")
            labels = [coerce_elt(e, kind, "character") for e in data]
            codes = [None if s is None else self.codes.get(s) for s in labels]
            if any(c is None and s is not None for c, s in zip(codes, labels)):
                sess.warn("invalid factor level, NA generated", None, caller=False)
            _fill(self.data, at, codes)
            return
        if self.attrs is not None:
            self.put_time(sess, at, n, v, kind, data)
            return
        if _TYPES[kind] > _TYPES[self.type]:
            self.data = coerce(RVector(self.type, self.data), kind)
            self.type = kind
        _fill(self.data, at, (coerce_elt(e, kind, self.type) for e in data))

    def put_time(self, sess, at, n, v, kind, data):
        if _is_time_column(v):
            if _is_date_column(v) != self.date or (not self.date and v.attrs["units"].data[0] != self.units):
                raise NotSupported("rbind() of dates and times of different kinds")
        elif kind == "character" and self.date:
            strings = [s for s in data if s is not None]
            if any(not _ISO.match(s) for s in strings):
                raise NotSupported("rbind() of dates and strings other than yyyy-mm-dd")
            from .dates import ENTRIES
            try:
                got = ENTRIES["as.Date"](sess, Lang(sym("as.Date"), [(None, sym("x"))]),
                                         [("x", RVector("character", data))])
            except RError as e:
                raise error(e.message)
            if any(e is None and s is not None for e, s in zip(got.data, data)):
                raise NotSupported("rbind() of dates and strings that aren't dates")
            kind, data = got.type, got.data
        elif kind == "character" or (kind == "logical" and any(e is not None for e in data)):
            raise NotSupported("rbind() of dates or times and values of this kind")
        if _TYPES[kind] > _TYPES[self.type]:
            self.type = kind
            self.data = [None if e is None else float(e) for e in self.data] if kind == "double" else self.data
        _fill(self.data, at, (float(e) if self.type == "double" and e is not None else e for e in data))

    def result(self):
        if self.levels is not None:
            return make(self.data, self.levels, self.ordered)
        return RVector(self.type, self.data, dict(self.attrs) if self.attrs else None)


def rbind(sess, call, args):
    pieces, row_names, as_factors, frames = [], True, False, []
    for tag, v in args:
        if tag in _OPTIONS:
            if tag == "make.row.names":
                row_names = _flag(v, "rbind(make.row.names =)")
            elif tag == "stringsAsFactors":
                as_factors = _flag(v, "rbind(stringsAsFactors =)")
            elif tag == "factor.exclude":
                raise NotSupported("rbind(factor.exclude =)")
            continue
        p = _piece(tag, v)
        if p is None:
            continue
        if p.frame:
            frames.append(p)
        pieces.append(p)
    rows = [p for p in pieces if p.n and (p.atom or len(p.cols))]
    if not rows:
        # (every argument empty: the first data frame with columns, as it is, R 4.5.3)
        for p in frames:
            if p.n == 0 and p.cols:
                return p.source if is_df(p.source) else _refuse_empty()
        return make_df([], [], _auto_rows(0))
    leads = [p for p in rows if p.frame]
    named = [p for p in rows if p.names is not None]
    total = sum(p.n for p in rows)
    if named:
        names = list(named[0].names)
        nc = len(names)
    else:
        names = None
        nc = len(rows[0].cols.data if rows[0].atom else rows[0].cols)
        if any(len(p.cols.data if p.atom else p.cols) != nc for p in rows):
            raise NotSupported("rbind() of vectors or lists of different lengths as a data frame")
    # (each cell in its widest storage, the factors' codes and levels, the row names and their repair: before any copy)
    levels = sum(len(levels_of(c)) for p in leads for c in p.cols if is_factor(c))
    longest = max([len(p.tag) + 1 for p in rows if p.tag] +
                  [len(str(r)) for p in rows if p.rows is not None for r in p.rows] + [1])
    with mem.reserve(2 * total * nc, "character", (levels, "character"), (total, "character"), (total, "character"),
                     extra_bytes=unique_bytes(total, 2 * longest)):
        columns = [_match(p, names) if p.names is not None else None for p in rows]
        for k, p in enumerate(rows):
            if columns[k] is None and not p.atom:
                if len(p.cols) < nc:
                    if any(is_factor(c) for q in leads for c in q.cols):
                        # (R warns first of a value that isn't a level)
                        raise NotSupported("rbind() of a data frame with a factor and a shorter list")
                    raise error("subscript out of bounds")
                columns[k] = list(p.cols[:nc])
        # (the vector's place among the arguments other than NULL and the options, R 4.5.3)
        place = {id(p): k + 1 for k, p in enumerate(p for p in pieces if p.n)}
        for k, p in enumerate(rows):
            if p.atom:
                cells, m = p.cols.data, len(p.cols.data)
                if m > nc or nc % m:
                    sess.warn("number of columns of result, %d, is not a multiple of vector length %d of arg %d" %
                              (nc, m, place[id(p)]), None, caller=False)
                kept = {a: x for a, x in (p.cols.attrs or {}).items() if a != "names"} or None
                # (a vector of dates gives its numbers to a column that isn't one)
                columns[k] = [RVector(p.cols.type, [cells[j % m]], kept) for j in range(nc)]
        if not leads:
            _plain_only(columns, nc)
        out = []
        for j in range(nc):
            others = [columns[k][j] for k, p in enumerate(rows) if p.frame]
            col = _Column(others[0] if leads else None, others[1:], total)
            at = 0
            for k, p in enumerate(rows):
                col.put(sess, at, columns[k][j])
                at += p.n
            out.append(col.result())
        rn = _row_names(rows, total) if row_names else _auto_rows(total)
        if not leads:
            return _named_frame(sess, out, names, rn, as_factors)
        first = leads[0].source
        if not is_df(first):
            return make_df(out, names, rn)
        if len(first.attrs["class"].data) > 1 and AUTO_ROWS not in (rn.attrs or {}):
            raise NotSupported("rbind() of a tibble with row names")
        return renewed(first, out, names, rn)


def _refuse_empty():
    raise NotSupported("rbind() of data frames and matrices without rows")


def _plain_only(columns, nc):
    """Without a data frame, only plain columns of one kind, or numbers with numbers or strings with numbers of one
    type: how R widens the others isn't fitted."""
    for j in range(nc):
        kinds = set()
        for cs in columns:
            if cs[j].attrs and set(cs[j].attrs) != {"names"}:
                raise NotSupported("rbind() of lists with a factor or date as a data frame")
            kinds.add(cs[j].type)
        if "character" in kinds and ("logical" in kinds or len(kinds) > 2):
            raise NotSupported("rbind() of lists with strings and other types as a data frame")


def _named_frame(sess, cols, names, rn, as_factors):
    """The data frame of columns made from lists and vectors alone; without names, each column's is its values' text
    made a name (R 4.5.3: c.1..3. for c(1, 3))."""
    if names is not None and any(s is None or s == "" for s in names):
        raise NotSupported("rbind() of a list with an unnamed element as a data frame")
    items = [(argument_name(c) if names is None else names[j], c) for j, c in enumerate(cols)]
    out = data_frame(sess, Lang(sym("data.frame"), items),
                     items + [("check.names", RVector("logical", [names is None])),
                              ("stringsAsFactors", RVector("logical", [as_factors]))], plain=True)
    out.attrs["row.names"] = rn
    return out


ENTRIES = {"rbind.data.frame": rbind, "cbind.data.frame": cbind}
