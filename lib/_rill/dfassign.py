"""x[i, j] <- value of a data frame, a matrix or an array, x[j] <- value of a data frame, and within() (R 4.5.3 as a
black box, rill-tests/df/).  A first-use module.

A data frame's rows i may be past its last (the rows between are filled with NA and named by their positions) or new
names; its columns j may be new names, or the next position (V4).  The value is recycled down each column: a list or
data frame gives a column each, a vector is laid out down the columns one after another.  Each column then takes its
part as x[i] <- value takes it (a wider type widens the column, a label a factor lacks is NA with a warning).

An error or warning that R raises inside these methods is shown by its message alone.
"""

import math

from . import mem
from .dfops import CARRIED, _plainly, carried, error, renewed
from .eval import LazyArg, NotSupported, RError, _LoopJump, _Promise, ended
from .factors import is_factor
from .framecol import unique_columns
from .frames import _is_time_column, class_last, is_df, nrow_of
from .values import MISSING, NULL, Lang, RList, RVector, sym

_CALL = Lang(sym("[<-"), [(None, sym("x")), (None, sym("i")), ("value", sym("value"))])
_KINDS = ("logical", "integer", "double", "character")


# ---------------------------------------------------------------- subscripts

def _plain_index(i):
    return isinstance(i, RVector) and (not i.attrs or set(i.attrs) == {"names"})


def _positions(i, extent, names, what):
    """A subscript of a data frame's rows or columns as 0-based positions, and the names it adds past the extent
    (None: a position).  NA is R's error."""
    if i is MISSING:
        return list(range(extent)), []
    if is_factor(i) or not _plain_index(i) or i.type not in _KINDS:
        raise NotSupported("[<- of a data frame with this %s subscript" % what)
    if any(e is None or e != e for e in i.data):
        if what == "row":
            raise error("missing values are not allowed in subscripted assignments of data frames")
        raise NotSupported("[<- of a data frame with a missing column subscript")
    if i.type == "character":
        where = {}
        for k, s in enumerate(names):
            where.setdefault(s, k)
        out, added = [], []
        for s in i.data:
            if s == "":
                raise NotSupported("[<- of a data frame with an empty name")
            if s not in where:
                where[s] = extent + len(added)
                added.append(s)
            out.append(where[s])
        return out, added
    if i.type == "logical":
        n = len(i.data)
        if n > extent or n and extent % n or not n and extent:
            raise NotSupported("[<- of a data frame with a logical subscript of another length")
        return [k for k in range(extent) if i.data[k % n]], []
    if any(math.isinf(e) or abs(e) >= 2 ** 31 for e in i.data):
        # (R's integers: a larger position isn't one, ?.Machine)
        raise NotSupported("[<- of a data frame with this %s subscript" % what)
    if any(e > extent and e != int(e) for e in i.data):
        # (R makes room up to the next whole number: d[3.9, "x"] <- 1 gives a data frame of two rows four, the last NA)
        raise NotSupported("[<- of a data frame with a fractional subscript past its last %s" % what)
    ks = [int(e) for e in i.data]
    if what == "column" and 0 in ks:
        raise NotSupported("[<- of a data frame with column 0")
    if any(k < 0 for k in ks):
        if any(k > 0 for k in ks):
            raise NotSupported("[<- of a data frame with positive and negative subscripts")
        gone = {-k - 1 for k in ks}
        return [k for k in range(extent) if k not in gone], []
    out = [k - 1 for k in ks if k]
    top = max(out, default=-1) + 1
    more = max(top - extent, 0)
    # (new columns: one more than the subscripts is enough to show a gap, however far away the position is)
    return out, [None] * (more if what == "row" else min(more, len(out) + 1))


# ---------------------------------------------------------------- a data frame

def _unnamed(c):
    """A value as a column takes it: without its element names, a factor or a Date still one (R 4.5.3)."""
    if not c.attrs:
        return c
    if "class" not in c.attrs:
        return RVector(c.type, c.data)
    if "names" not in c.attrs:
        return c
    return RVector(c.type, c.data, {k: a for k, a in c.attrs.items() if k != "names"})


def _parts(value, n, p):
    """The value for each of p columns of n rows, a vector whose length divides n."""
    if isinstance(value, RList):
        if not is_df(value) and value.attrs and set(value.attrs) != {"names"}:
            raise NotSupported("[<- of a data frame with a list of this class")
        cols = value.data
        if not cols or len(cols) > p or p % len(cols):
            raise NotSupported("[<- of a data frame with a list of another length")
        for c in cols:
            if not isinstance(c, RVector) or c.type not in _KINDS or c.attrs and "dim" in c.attrs:
                raise NotSupported("[<- of a data frame with a list with an element of this kind")
            k = len(c.data)
            if k != n and (not k or k > n or n % k):
                raise NotSupported("[<- of a data frame with a list whose elements don't fit the rows")
        return [_unnamed(cols[j % len(cols)]) for j in range(p)]
    m = len(value.data)
    if value.attrs and "dim" in value.attrs:
        if set(value.attrs) - {"dim", "dimnames"} or list(value.attrs["dim"].data) != [n, p]:
            raise NotSupported("[<- of a data frame with a matrix of another size")
        value = RVector(value.type, value.data)
    if p == 1:
        if m != n and (m > n or n % m):
            raise error("replacement has %d row%s, data has %d" % (m, "" if m == 1 else "s", n))
        return [_unnamed(value)]
    # (several columns take the value as a plain matrix of n rows: a factor's labels, a Date's or a time difference's
    # numbers, R 4.5.3)
    if is_factor(value):
        from .factors import labels_of
        value = RVector("character", labels_of(value))
    elif value.attrs and "class" in value.attrs:
        if value.attrs["class"].data not in (["Date"], ["difftime"]):
            raise NotSupported("[<- of several columns of a data frame with a value of this class")
        value = RVector(value.type, value.data)
    total = n * p
    if m > total:
        raise NotSupported("[<- of several columns of a data frame with more values than cells")
    if total % m:
        raise error("replacement has %d item%s, need %d" % (m, "" if m == 1 else "s", total))
    if m == 1 or n % m == 0:
        return [_unnamed(value)] * p
    return [RVector(value.type, [value.data[(j * n + i) % m] for i in range(n)]) for j in range(p)]


def _put(sess, col, rows, part, total):
    """col[rows] <- part, col a column of total rows or None for a new one (NA elsewhere)."""
    from .assign import subassign
    n = len(rows)
    if col is None:
        if is_factor(part) or part.attrs:
            if len(part.data) != total or rows != list(range(total)):
                raise NotSupported("[<- of part of a new column with a classed value")
            return part
        col = RVector(part.type, [None] * total)
    names = col.attrs.get("names") if col.attrs else None
    if names is not None:
        # (a column's own names, which its data frame doesn't show)
        col = RVector(col.type, col.data, {k: v for k, v in col.attrs.items() if k != "names"} or None)
    if not n:
        return col
    return subassign(sess, _CALL, [("x", col), (None, RVector("integer", [r + 1 for r in rows])), ("value", part)])


def _grown(col, by):
    """A column with by rows of NA added."""
    if col.attrs and set(col.attrs) - {"levels", "class", "units", "names"}:
        raise NotSupported("[<- past the rows of a data frame with a column of this kind")
    attrs = {k: v for k, v in (col.attrs or {}).items() if k != "names"}
    return RVector(col.type, list(col.data) + [None] * by, attrs or None)


def _room(nr, nc, subs):
    """The memory for x[subs] <- value of nr rows and nc columns: every column copied, with the rows up to the largest
    new position, and new columns.  Without new rows R's message names the cells, with them a column of row names."""
    i, j = subs if len(subs) == 2 else (MISSING, subs[0] if subs else MISSING)
    # (each subscript of a column may name a new one: d[paste0("n", 1:1000)] <- 0; a mask of the cells,
    # d[is.na(d)] <- 0, adds no row and no column)
    more = len(j.data) if isinstance(j, RVector) and not (j.attrs and "dim" in j.attrs) else 0
    total = nr
    if isinstance(i, RVector) and i.data:
        if i.type == "character":
            total += len(i.data)
        elif i.type in ("integer", "double") and not any(e is None or e != e or abs(e) >= 2 ** 31 for e in i.data):
            # (a missing position or one from 2^31 on ends in _positions)
            total = max(nr, max(int(e) for e in i.data))
    if total == nr:
        return mem.reserve(nr * (nc + more), "character", (nr + nc + more, "character"))
    return mem.reserve(total, "integer", (total * (nc + more + 1), "character"), (nc + more, "character"))


def frame_assign(sess, call, args):
    x, value = args[0][1], args[-1][1]
    subs = [v for _, v in args[1:-1]]
    if any(k is not None for k, _ in args[1:-1]):
        raise NotSupported("[<- of a data frame with a named subscript")
    if len(subs) > 2:
        raise NotSupported("[<- of a data frame with %d subscripts" % len(subs))
    if value is not NULL and not isinstance(value, (RList, RVector)) or \
            isinstance(value, RVector) and value.type not in _KINDS:
        raise NotSupported("[<- of a data frame with this kind of value")
    carried(x, "[<-")
    nr, nc = nrow_of(x), len(x.data)
    with _room(nr, nc, subs), _plainly(sess):
        if len(subs) < 2 and subs and isinstance(subs[0], (RVector, RList)) and \
                (isinstance(subs[0], RList) or subs[0].attrs and "dim" in subs[0].attrs):
            return _by_matrix(sess, x, subs[0], value)
        i, j = (MISSING, subs[0] if subs else MISSING) if len(subs) < 2 else subs
        return _assign(sess, x, i, j, value)


def _by_matrix(sess, x, i, value):
    """x[m] <- value, m a logical matrix of x's size (is.na(x), x > 5) and value a single one."""
    nr, nc = nrow_of(x), len(x.data)
    if not isinstance(i, RVector) or i.type != "logical" or list(i.attrs["dim"].data) != [nr, nc]:
        raise NotSupported("[<- of a data frame with this kind of subscript")
    if None in i.data:
        # (R leaves those cells as they are for a single value)
        if not isinstance(value, RVector) or len(value.data) != 1:
            raise NotSupported("[<- of a data frame with a mask that has NA and several values")
    if not isinstance(value, RVector) or len(value.data) != 1:
        raise NotSupported("[<- of a data frame with a mask and several values")
    cols = []
    for j, c in enumerate(x.data):
        rows = [r for r in range(nr) if i.data[j * nr + r]]
        cols.append(_put(sess, c, rows, _unnamed(value), nr) if rows else c)
    if True not in i.data:
        # (nothing chosen: x itself, its attributes in their own order, R 4.5.3)
        return x
    return renewed(x, cols, list(x.attrs["names"].data), x.attrs["row.names"])


def _on_dates(x, at):
    """Whether a column at these positions is a Date or a time difference, whose own [<- takes a value of no elements."""
    return any(k < len(x.data) and _is_time_column(x.data[k]) for k in at)


def _assign(sess, x, i, j, value):
    nr, names = nrow_of(x), list(x.attrs["names"].data)
    rn = x.attrs["row.names"]
    at, new = _positions(j, len(names), names, "column")
    if len(set(at)) != len(at):
        raise NotSupported("[<- of a column of a data frame twice")
    if value is NULL:
        if i is not MISSING:
            # (an error in the rows comes first; no rows change nothing, R 4.5.3)
            by_name = isinstance(i, RVector) and i.type == "character"
            rows, _ = _positions(i, nr, [str(r) for r in rn.data] if by_name else (), "row")
            if (not i.data or isinstance(j, RVector) and not j.data) and not (rows and at):
                return x
            if not rows or not at:
                return renewed(x, list(x.data), names, rn)
            if new or _on_dates(x, at):
                raise NotSupported("[<- NULL of rows of these columns")
            raise error("replacement has length zero")
        if None in new:
            raise NotSupported("[<- NULL past the columns of a data frame")
        if not at and isinstance(j, RVector) and not j.data:
            return x
        gone = set(at)
        keep = [k for k in range(len(names)) if k not in gone]
        kept = [names[k] for k in keep]
        # (a name x lacks makes the others unique, R 4.5.3: x["none"] <- NULL)
        return renewed(x, [x.data[k] for k in keep], unique_columns(kept) if new else kept, rn)
    if new and None in new:
        # (positions past the last column: only the next ones, named V and their position)
        past = sorted(k for k in at if k >= len(names))
        if past != list(range(len(names), len(names) + len(new))):
            raise error("new columns would leave holes after existing columns")
        own = value.attrs.get("names") if isinstance(value, RList) and value.attrs and value.data else None
        if own is not None and None in own.data:
            raise NotSupported("[<- of a data frame with a list with a missing name")
        # (named by the value's own names where it is a list or a data frame that has them, given out from the left
        # in the order the subscripts name new columns: d[4:3] <- list(u =, w =) puts w's values under u, R 4.5.3)
        new = ["V%d" % (k + 1) for k in past] if own is None else \
            [own.data[p % len(own.data)] for p, k in enumerate(at) if k >= len(names)]
    if i is not MISSING and len(x.attrs["class"].data) != 1:
        raise NotSupported("[<- of a tibble's rows")
    whole = i is MISSING
    row_names = [str(r) for r in rn.data] if isinstance(i, RVector) and i.type == "character" else ()
    rows, added = _positions(i, nr, row_names, "row")
    if not len(names) and not nr and whole and new:
        raise NotSupported("[<- of a new column of an empty data frame")
    n, total = len(rows), nr + len(added)
    if isinstance(value, RVector) and not value.data:
        if len(at) > 1 and n:
            raise error("replacement has 0 items, need %d" % (n * len(at)))
        if whole or not n:
            # (one whole column: NA in every row, R 4.5.3)
            raise NotSupported("[<- of a data frame with no values")
        if _on_dates(x, at):
            raise NotSupported("[<- of a date column with no values")
        raise error("replacement has length zero")
    if whole and len(at) == 1 and isinstance(value, RVector) and value.attrs and "dim" in value.attrs:
        # (R keeps the matrix, a column with dim)
        raise NotSupported("[<- of a data frame's column with a matrix")
    if len(set(rows)) != n:
        raise NotSupported("[<- of a row of a data frame twice")
    if whole and not nr and at:
        return _empty_columns(x, at, new, names, value, rn)
    if not n or not at:
        if added or new:
            raise NotSupported("[<- of no rows of a data frame")
        if not at and isinstance(j, RVector) and not j.data or j is MISSING and isinstance(i, RVector) and not i.data:
            return x
        if not at and isinstance(value, RVector) and len(value.data) > 1:
            # (R warns: non-empty data for zero-extent matrix)
            raise NotSupported("[<- of no column of a data frame with several values")
        # (the class goes last, as after any other assignment, R 4.5.3)
        return renewed(x, list(x.data), names, rn)
    parts = _parts(value, n, len(at))
    cols = [_grown(c, len(added)) for c in x.data] if added else list(x.data)
    cols += [None] * len(new)
    names += new
    for k, part in zip(at, parts):
        if whole and not added:
            # (the whole column is replaced: it takes the value's type and class)
            m = len(part.data)
            cols[k] = part if m == total else _recycled(part, total)
        else:
            cols[k] = _put(sess, cols[k], rows, part, total)
    if added:
        own = None
        if None in added and is_df(value) and sum(r >= nr for r in rows) == len(added) <= nrow_of(value):
            own = value.attrs["row.names"].data[:len(added)]
        rn = _more_rows(rn, added, total, own)
    out = renewed(x, cols, names, rn)
    if new:
        out.attrs["names"] = RVector("character", unique_columns(names))
        # (x["new"] <- v leaves the names behind the row names, R 4.5.3)
        attrs = out.attrs
        attrs["names"], attrs["class"] = attrs.pop("names"), attrs.pop("class")
    return out


def _recycled(v, n):
    m = len(v.data)
    return RVector(v.type, [v.data[i % m] for i in range(n)], dict(v.attrs) if v.attrs else None)


def _empty_columns(x, at, new, names, value, rn):
    """Whole columns of a data frame without rows: a list's values without elements take their place (R 4.5.3)."""
    if isinstance(value, RVector) and len(at) == 1 and not new:
        m = len(value.data)
        raise error("replacement has %d row%s, data has 0" % (m, "" if m == 1 else "s"))
    if new or not isinstance(value, RList) or len(value.data) != len(at) or \
            not all(isinstance(v, RVector) and not v.data and "dim" not in (v.attrs or ()) for v in value.data):
        raise NotSupported("[<- of columns of a data frame without rows with this value")
    cols = list(x.data)
    for k, v in zip(at, value.data):
        cols[k] = _unnamed(v)
    return renewed(x, cols, names, rn)


def _more_rows(rn, added, total, value_names=None):
    """The row names after rows were added: new names, or positions, which stay numbers while all of them are.  They
    are given names from then on, also where they are 1..n (as.matrix(x) shows them, R 4.5.3).  A data frame as the
    value gives its first row names, value_names, to rows added by position; one x has already is the position instead
    (rill-tests/df/test_87.R)."""
    n = len(rn.data)
    if None in added:
        added = list(range(n + 1, total + 1))
        if value_names is not None:
            taken = {str(r) for r in rn.data}
            added = [k if str(v) in taken else v for k, v in zip(added, value_names)]
    own = list(rn.data)
    out = [str(r) for r in own + list(added)]
    if len(set(out)) != len(out):
        raise NotSupported("[<- past the rows of a data frame whose row names have the new position")
    # (row names that are text make them all text, also one that wasn't taken)
    if rn.type != "character" and all(isinstance(r, int) for r in own + list(added) + (value_names or [])):
        return RVector("integer", own + list(added))
    return RVector("character", out)


# ---------------------------------------------------------------- a matrix or an array

def _extent_positions(i, extent, names, has_names, call):
    """One subscript of a matrix as 0-based positions, None where it is NA."""
    if i is MISSING:
        return range(extent)
    if is_factor(i) or not _plain_index(i) or i.type not in _KINDS:
        raise NotSupported("[<- of a matrix with this kind of subscript")
    if i.type == "character":
        if not i.data:
            return []
        if names is None:
            raise RError("subscript out of bounds" if has_names else "no 'dimnames' attribute for array", call)
        where = {}
        for k, s in enumerate(names.data):
            where.setdefault(s, k)
        if any(s is None or s == "" or s not in where for s in i.data):
            raise RError("subscript out of bounds", call)
        return [where[s] for s in i.data]
    if i.type == "logical":
        n = len(i.data)
        if n > extent:
            raise RError("(subscript) logical subscript too long", call)
        if not n:
            return []
        return [None if i.data[k % n] is None else k for k in range(extent) if i.data[k % n] is not False]
    if any(e is not None and (e != e or math.isinf(e) or abs(e) >= 2 ** 31) for e in i.data):
        raise NotSupported("[<- of a matrix with this subscript")
    ks = [None if e is None else int(e) for e in i.data]
    if any(k is not None and k < 0 for k in ks):
        if any(k is None or k > 0 for k in ks):
            raise NotSupported("[<- of a matrix with positive or missing and negative subscripts")
        gone = {-k - 1 for k in ks}
        return [k for k in range(extent) if k not in gone]
    if any(k is not None and k > extent for k in ks):
        raise RError("subscript out of bounds", call)
    return [None if k is None else k - 1 for k in ks if k != 0]


def matrix_assign(sess, call, args):
    """m[i, j] <- value, a[i, j, k] <- value: the selected cells in column order, the value recycled over them."""
    from .assign import _coerce, _higher
    x, value = args[0][1], args[-1][1]
    subs = [v for _, v in args[1:-1]]
    d = x.attrs.get("dim") if isinstance(x, RVector) and x.attrs else None
    if d is None or len(d.data) != len(subs):
        if isinstance(x, RVector) and not (x.attrs and "class" in x.attrs):
            raise RError("incorrect number of subscripts on matrix" if len(subs) == 2 else
                         "incorrect number of subscripts", call)
        raise NotSupported("[<- with %d subscripts" % len(subs))
    if set(x.attrs) - {"dim", "dimnames"}:
        raise NotSupported("[<- with %d subscripts of a classed matrix" % len(subs))
    if not isinstance(value, RVector) or value.attrs and "class" in value.attrs:
        raise NotSupported("[<- of a matrix with this kind of value")
    dim = d.data
    dn = x.attrs.get("dimnames")
    kind = _higher(x.type, value.type)
    n, m = len(x.data), len(value.data)
    bound = 1
    for s, e in zip(subs, dim):
        # (negative subscripts select what they don't name: up to the whole extent)
        picked = isinstance(s, RVector) and s.type != "logical" and s.data and not (
            s.type in ("integer", "double") and any(v is not None and v < 0 for v in s.data))
        bound *= len(s.data) if picked else e
    with mem.reserve(n, kind, (m, kind), (2 * bound, "integer")):
        picks = [_extent_positions(s, e, None if dn is None or dn.data[k] is NULL else dn.data[k], dn is not None, call)
                 for k, (s, e) in enumerate(zip(subs, dim))]
        cells, step = [0], 1
        # (a cell per combination, the first subscript varying fastest; None where any subscript is NA)
        for p, e in zip(picks, dim):
            offsets = [None if k is None else k * step for k in p]
            cells = [None if o is None or c is None else c + o for o in offsets for c in cells]
            step *= e
        if not cells:
            return x if kind == x.type else RVector(kind, _coerce(x, kind), dict(x.attrs))
        if not m:
            raise RError("replacement has length zero", call)
        if None in cells and m > 1:
            raise RError("NAs are not allowed in subscripted assignments", call)
        if len(cells) % m:
            raise RError("number of items to replace is not a multiple of replacement length", call)
        out = list(x.data) if kind == x.type else list(_coerce(x, kind))
        new = value.data if kind == value.type else _coerce(value, kind)
        for k, c in enumerate(cells):
            if c is not None:
                out[c] = new[k % m]
        return RVector(kind, out, dict(x.attrs))


# ---------------------------------------------------------------- within()

class WithinScope(dict):
    """within()'s environment: a warning inside names a call of within()'s own, dropped afterwards."""
    eval_call = Lang(sym("eval"), [(None, sym("expr"))])


def within(sess, call, args):
    """within(data, expr) at top level: expr evaluated with data's columns as variables, then the data with the
    variables as they are: changed ones in place, removed ones (rm(), or NULL) gone, new ones added, the last made
    first.  Of a data frame each new value is recycled to its rows; an error inside is refused."""
    from .withdata import Enclosed, _jumps, _match_expr, _scope, forwarded, own_environment, relay
    data = next((v for k, v in args if k == "data"), None)
    expr = _match_expr(call, [(k, forwarded(sess, call, v.expr)) for k, v in args if isinstance(v, LazyArg)])
    frame = isinstance(data, RList) and is_df(data)
    if data is None or expr is None or not isinstance(data, RList) or \
            not frame and set(data.attrs or ()) != {"names"} or frame and set(data.attrs) - {"names", "class", "row.names", *CARRIED}:
        raise NotSupported("within() of this kind of value")
    if isinstance(expr, _Promise):
        # (lapply(frames, within, b <- a + 1): R evaluates it afresh among each frame's columns, never where it is written)
        raise NotSupported("within() called by lapply() or another function's callback")
    if _jumps(expr):
        raise NotSupported("return, break or next inside within()")
    names = list(data.attrs["names"].data)
    if len(set(names)) != len(names) or None in names or "" in names:
        raise NotSupported("within() of data with repeated or missing names")
    n = nrow_of(data) if frame else 0
    before = len(sess.warnings)
    with mem.reserve(len(data.data), "character"):
        scope, enclosed = WithinScope(_scope(data)), own_environment(sess, expr)
        sess.note_bindings(scope)
        sess.scopes.append([scope, len(sess.stacks)])
        try:
            if enclosed:
                with Enclosed(sess, data) as made_in:
                    sess.evaluate(expr)
                scope = made_in.bindings
            else:
                sess.evaluate(expr)
        except _LoopJump:
            raise NotSupported("return, break or next inside within()")
        except RError as err:
            relay(sess, err, ("within", "within.data.frame" if frame else "within.list", "eval", "eval"))
            raise
        finally:
            ended(sess.scopes.pop())
    sess.warnings[before:] = [(None if c is WithinScope.eval_call else c, m) for c, m in sess.warnings[before:]]
    made = [k for k in scope if k not in names]
    made.reverse()
    cols, kept = [], []
    with mem.reserve(n * (len(made) + len(names)), "character"):
        # (R numbers the replacements in the order it makes them, the new variables' first made last)
        for k in names + made:
            v = scope.get(k)
            if v is None or v is NULL and (frame or k in made):
                if v is NULL and not frame:
                    raise NotSupported("within() of a list with a variable set to NULL")
                continue
            old = data.data[names.index(k)] if k in names else None
            if v is not old:
                if not isinstance(v, (RVector, RList) if not frame else RVector) or \
                        frame and v.attrs and "dim" in v.attrs:
                    raise NotSupported("within() with a variable of this kind")
                if frame:
                    m = len(v.data)
                    if m != n:
                        if not m or m > n or n % m:
                            raise NotSupported("within() with a variable whose length doesn't fit the rows")
                        v = _recycled(_unnamed(v), n)
                    elif v.attrs and set(v.attrs) - {"levels", "class", "units", "names"}:
                        raise NotSupported("within() with a variable of this kind")
                    # (assigned to the frame without its names, R 4.5.3)
                    v = _unnamed(v)
            elif frame:
                v = _unnamed(v)
            cols.append(v)
            kept.append(k)
        sess.visible = True
        if not frame:
            return RList(cols, {"names": RVector("character", kept)})
        out = renewed(data, cols, kept, data.attrs["row.names"])
        # (a new variable set to NULL is none: within(d, z <- NULL) keeps the usual order, R 4.5.3)
        made = [k for k in made if k in kept]
        if made and any(k not in kept for k in names):
            class_last(out)  # (columns removed after new ones came, R 4.5.3)
        elif made:
            # (after a new variable the names come behind the other attributes, R 4.5.3)
            names, cls = out.attrs.pop("names"), out.attrs.pop("class")
            out.attrs.update({"names": names, "class": cls})
        return out


ENTRIES = {"within": within}
