"""Replacing inside a data frame, imported the first time it is done: d[i, j] <- value, d[j] <- value and
d[["name"]] <- value (R's help page Extract.data.frame; `$<-` is frames.dollar_assign).

- With no rows given, d[, j] <- value, d[j] <- value and d[["name"]] <- value, each column is replaced whole: the value is
  repeated when the rows are a multiple of it, and nothing is coerced.  A name the data frame lacks adds a column.
- With rows, d[i, j] <- value, each column's elements are replaced by the column's own `[<-`: "the column will be coerced as
  necessary to accommodate the value", a factor keeps its levels, and a value with units is converted to the column's.
- A vector fills the columns one after the other and is repeated a whole number of times; a list or a data frame has an
  element for each column, repeated likewise.

Refused in words: new rows, a tibble's `[<-` (it has rules of its own), a matrix as index, a string that is none of a factor
column's levels, NULL for more than one column, and a value that doesn't fit a whole number of times."""
from . import mem
from .eval import Callback, NotSupported, RError
from .factors import is_factor, labels_of, levels_of
from .frames import _column_ok, dollar_assign, is_df, nrow_of
from .values import MISSING, NULL, Lang, RList, RVector, sym

_NUMBERS = ("integer", "double")


def subassign_df(sess, call, args):
    x, value, at = args[0][1], args[-1][1], args[1:-1]
    if list(x.attrs["class"].data) != ["data.frame"]:
        raise NotSupported("[<- on a tibble (d$v[2] <- value works)")
    if len(at) > 2 or any(name is not None for name, _ in at):
        raise NotSupported("[<- on a data frame with these arguments")
    i, j = at[0][1] if len(at) == 2 else MISSING, at[-1][1] if at else MISSING
    names, n = x.attrs["names"].data, nrow_of(x)
    if i is MISSING:
        cols = _places(j, names, "column", new=True)
        if value is NULL:
            if len(cols) != 1:
                raise NotSupported("[<- on a data frame with NULL for %d columns" % len(cols))
            return _whole(sess, x, cols[0], value)
        for c, piece in zip(cols, _pieces(value, len(cols), n)):
            x = _whole(sess, x, c, piece)
        return x
    rows, cols = _places(i, x.attrs["row.names"].data, "row"), _places(j, names, "column")
    for c, piece in zip(cols, _pieces(value, len(cols), len(rows))):
        if rows:
            x = _put(x, c, _into(sess, call, x.data[c], rows, piece))
    return x


def subassign2_df(sess, x, i, value):
    """d[["name"]] <- value and d[[2]] <- value: the whole column."""
    if not isinstance(i, RVector) or len(i.data) != 1 or i.type not in ("character", *_NUMBERS):
        raise NotSupported("[[<- on a data frame with this subscript")
    places = _places(i, x.attrs["names"].data, "column", new=True)
    if len(places) != 1:
        raise NotSupported("[[<- on a data frame with this subscript")
    return _whole(sess, x, places[0], value)


def _places(i, names, what, new=False):
    """The positions, from 0, an index selects of the columns or rows with these names, or, when new, a string for a name
    that is none of them."""
    n = len(names)
    if i is MISSING:
        return list(range(n))
    if not isinstance(i, RVector) or i.attrs and set(i.attrs) != {"names"}:
        raise NotSupported("[<- on a data frame with this kind of %s index" % what)
    if any(e is None or e != e for e in i.data):
        raise RError("missing values are not allowed in the %s index of a replacement in a data frame" % what)
    with mem.reserve(max(n, len(i.data)), "integer", (n, "list")):
        if i.type == "logical":
            if len(i.data) > n or n and (not i.data or n % len(i.data)):
                raise NotSupported("[<- on a data frame with a logical %s index of another length" % what)
            return [k for k in range(n) if i.data[k % len(i.data)]]
        if i.type == "character":
            at = {}
            for k, name in enumerate(names):
                at.setdefault(str(name), k)
            out = [at.get(name, name) for name in i.data]
            if not new and any(type(k) is str for k in out):
                raise NotSupported("[<- that adds a %s to a data frame" % what)
            return out
        if i.type not in _NUMBERS:
            raise NotSupported("[<- on a data frame with this kind of %s index" % what)
        if any(abs(e) == float("inf") for e in i.data):
            raise NotSupported("[<- on a data frame with an infinite %s index" % what)
        at = [int(e) for e in i.data]
        if any(k < 0 for k in at):
            if any(k > 0 for k in at):
                raise RError("a %s index can't have positive and negative numbers" % what)
            left = {-k - 1 for k in at}
            return [k for k in range(n) if k not in left]
        if any(k > n for k in at):
            raise NotSupported("[<- that adds a %s to a data frame by its number" % what)
        return [k - 1 for k in at if k]


def _pieces(value, columns, rows):
    """The value for each column, one after the other."""
    if isinstance(value, RList):
        if value.attrs and "class" in value.attrs and not is_df(value):
            raise NotSupported("[<- on a data frame with a value of this kind")
        k = len(value.data)
        if columns and (not k or columns % k):
            raise NotSupported("[<- on a data frame with a list of %d for %d columns" % (k, columns))
        for c in range(columns):
            yield _column(value.data[c % k], rows)
        return
    if not _column_ok(value):
        raise NotSupported("[<- on a data frame with a value of this kind")
    k = len(value.data)
    if columns < 2 or k == 1:
        for _ in range(columns):
            yield _column(value, rows)
        return
    if columns * rows and (not k or columns * rows % k):
        raise NotSupported("[<- on a data frame with a value of %d for %d places" % (k, columns * rows))
    attrs = {a: v for a, v in value.attrs.items() if a != "names"} if value.attrs else None
    for c in range(columns):
        with mem.reserve(rows, value.type):
            yield RVector(value.type, [value.data[(c * rows + r) % k] for r in range(rows)], attrs)


def _column(v, rows):
    if v is NULL or not _column_ok(v):
        raise NotSupported("[<- on a data frame with a value of this kind")
    k = len(v.data)
    if rows and (not k or rows % k):
        raise NotSupported("[<- on a data frame with a value of %d for %d rows" % (k, rows))
    return v


def _whole(sess, x, c, value):
    """x with column c, a position or a new name, replaced by value."""
    names = x.attrs["names"].data
    name = c if type(c) is str else names[c]
    if type(c) is not str and names.index(name) != c:
        raise NotSupported("replacing a column of a data frame whose name another has")
    call = Lang(sym("$<-"), [(None, sym("x")), (None, sym(name)), ("value", sym("value"))])
    return dollar_assign(sess, call, [(None, x), (None, RVector("character", [name])), ("value", value)])


def _put(x, c, col):
    with mem.reserve(0, "list", (len(x.data), "list")):
        cols = list(x.data)
        cols[c] = col
        return RList(cols, x.attrs)


def _into(sess, call, col, rows, value):
    """col[rows] <- value, by col's own method."""
    from .adapt import settled
    from .dispatch import replacing
    if is_factor(col) and not set(labels_of(value) if is_factor(value) else map(str, value.data) if value.type == "character" else
                                  () if all(v is None for v in value.data) else ("",)) - {None, "None"} <= set(levels_of(col)):
        raise NotSupported("[<- on a data frame with a value that is none of a factor column's levels")
    target = Lang(sym("["), [(None, sym("xj")), (None, sym("i"))])
    with mem.reserve(len(rows), "integer"):
        i = RVector("integer", [r + 1 for r in rows])
    out = replacing(sess, sess.builtins["[<-"], target, call, [(None, col), (None, i), ("value", value)])
    return settled(sess, out, call, True) if isinstance(out, Callback) else out
