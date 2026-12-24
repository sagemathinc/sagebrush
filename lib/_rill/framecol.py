"""Assigning a data frame's columns, d$v <- value and d[["v"]] <- value, and frames with a list column (R 4.5.3).  A
first-use module.

d$v <- x of a list x with an element for each row, as a loop such as x <- NULL; for (i in 1:3) x[[i]] <- i^2 makes one,
gives a ListFrame, which frames.is_df() refuses, so every function that reads a data frame's columns as vectors refuses
it; listops.operand brings here the few that are fitted: d$v, d[["v"]], their assignment, rows, names, the extents, str
and print."""

import math

from . import mem
from .eval import PLAIN, NotSupported, RError
from .factors import is_factor
from .frames import _column_ok, _is_time_column, class_last, make_unique, nrow_of
from .values import NULL, Lang, RList, RVector, sym


def _value_expr(v):
    """The value as R's message deparses it (R 4.5.3): integer(0) and kin, a run of integers as a:b, else
    c(...) of its elements; None for what Rill doesn't deparse yet (a factor, names, NA, a long value)."""
    if is_factor(v) or v.attrs or any(e is None for e in v.data) or len(v.data) > 8:
        return None
    if not v.data:
        return Lang(sym({"double": "numeric"}.get(v.type, v.type)), [(None, RVector("double", [0.0]))])
    step = v.data[1] - v.data[0] if v.type == "integer" and len(v.data) > 1 else 0
    if step in (1, -1) and all(b - a == step for a, b in zip(v.data, v.data[1:])):
        # (the ends as R writes a range, without the L)
        ends = [(None, RVector("double", [float(v.data[0])])), (None, RVector("double", [float(v.data[-1])]))]
        return Lang(sym(":"), ends)
    if v.type == "double" and any(e != e or math.isinf(e) for e in v.data):
        return None
    if len(v.data) == 1:
        return v
    return Lang(sym("c"), [(None, RVector(v.type, [e])) for e in v.data])


def _wrong_rows(k, n):
    """R's error for a column of k rows in a data frame of n, by its message alone: R names a call of its own."""
    err = RError("replacement has %d row%s, data has %d" % (k, "" if k == 1 else "s", n))
    err.bare = True
    return err


def dollar_column(x, name, value):
    """`$<-`(x, name, value) on a data frame (R 4.5.3, rill-tests/df/): the column of that exact name replaced,
    else added last; NULL removes it (a name it lacks, nothing); a value of one or more rows recycled when the
    data frame's rows are a multiple of them, else R's "replacement has 2 rows, data has 3".  The value's names
    are dropped; a factor stays a factor."""
    old = x.attrs["names"].data
    at = old.index(name) if name in old else None
    if value is not NULL and (_column_ok(value) or _is_time_column(value)):
        n, k = nrow_of(x), len(value.data)
        # (k rows fit n when k divides n; no rows fit only no rows, and rows never fit none, R 4.5.3)
        if k != n and (k == 0 or n == 0 or n % k):
            shown = _value_expr(value)
            if shown is None:
                raise _wrong_rows(k, n)
            err = RError(_wrong_rows(k, n).message,
                         Lang(sym("$<-.data.frame"), [(None, sym("*tmp*")), (None, sym(name)), ("value", shown)]))
            err.frames = ("$<-", "$<-.data.frame")
            raise err
    if isinstance(value, RList):
        return set_column(x, at, name, value, "$<-")
    return _set_column(x, at, name, value, "$<-")


def _set_column(x, at, name, value, what):
    """Data frame x with column `at` (None: a new last one, named name) replaced by value, recycled to its rows, or,
    value NULL, removed."""
    old = x.attrs["names"].data
    if value is NULL:
        # (the column list and names, at most as many as x's, reserved before anything is copied)
        with mem.reserve(0, "list", (len(x.data), "list"), (len(old), "character")):
            if at is None:
                # (nothing to remove, but the class goes last, R 4.5.3)
                return class_last(RList(list(x.data), dict(x.attrs)))
            kept = list(old[:at]) + list(old[at + 1:])
            return class_last(RList(x.data[:at] + x.data[at + 1:], dict(x.attrs, names=RVector("character", kept))))
    if not _column_ok(value) and not _is_time_column(value):
        raise NotSupported("%s with this kind of value" % what)
    n, k = nrow_of(x), len(value.data)
    if k != n and (k == 0 or n == 0 or n % k):
        raise _wrong_rows(k, n)
    # (the column, recycled when it is shorter, and the column list and names, one more than x's, reserved before
    # anything is copied)
    with mem.reserve(n if k != n else 0, value.type, (len(x.data) + 1, "list"), (len(old) + 1, "character")):
        attrs = {a: v for a, v in value.attrs.items() if a != "names"} if value.attrs else None
        col = RVector(value.type, value.data if k == n else list(value.data) * (n // k), attrs or None)
        cols, names = list(x.data), list(old)
        if at is not None:
            cols[at] = col
        else:
            cols.append(col)
            names.append(name)
        return class_last(RList(cols, dict(x.attrs, names=RVector("character", names))))


def unique_columns(names):
    """The names of a data frame `[<-` or `[[<-` gave a new column: a repeated one gets .1, .2, ..., the old ones' too.
    `$<-` and an assignment to a column that is there leave them alone (R 4.5.3)."""
    if names.count(None) > 1:
        raise NotSupported("a new column of a data frame with several missing names")
    return make_unique(names)


def _add_column(x, name, value):
    """x[[name]] <- value, a column x lacks (value NULL: x as it is)."""
    out = set_column(x, None, name, value, "[[<-")
    if value is not NULL:
        out.attrs["names"] = RVector("character", unique_columns(list(out.attrs["names"].data)))
    return out


def double_bracket_assign(sess, x, i, value, call):
    """d[[name]] <- value and d[[k]] <- value on a data frame (R 4.5.3): the column replaced, added last (by position
    one past the last, named V and its number) or, value NULL, removed, by `$<-`'s rules for its rows."""
    if list(x.attrs["class"].data) != ["data.frame"]:
        # (a tibble's own method recycles only a value of one row)
        raise NotSupported("[[<- of this class")
    if not (isinstance(i, RVector) and len(i.data) == 1 and i.data[0] is not None and i.data[0] == i.data[0]
            and i.data[0] != "" and i.type in ("logical", "integer", "double", "character")):
        raise NotSupported("[[<- of a data frame with this subscript")
    old, e = x.attrs["names"].data, i.data[0]
    put = set_column if isinstance(value, RList) else _set_column
    if i.type == "character":
        return put(x, old.index(e), e, value, "[[<-") if e in old else _add_column(x, e, value)
    if abs(e) == math.inf or e < 1:
        raise NotSupported("[[<- of a data frame with this subscript")
    k, n = int(e), len(x.data)
    if k <= n:
        return put(x, k - 1, None, value, "[[<-")
    name = "V%d" % k
    if value is not NULL and k > n + 1:
        raise NotSupported("[[<- of a data frame past the column after its last")
    return _add_column(x, name, value)


class ListFrame(RList):
    """A data frame, one or more of whose columns are lists or matrices (aggregate()'s, of several values a group)."""
    __slots__ = ()


def is_matrix(c):
    return isinstance(c, RVector) and bool(c.attrs) and "dim" in c.attrs


def _inner(c):
    """Whether column c isn't a vector: a list or a matrix."""
    return isinstance(c, RList) or is_matrix(c)


def frame_of(cols, attrs):
    return (ListFrame if any(_inner(c) for c in cols) else RList)(cols, attrs)


def _headings(c):
    """A matrix column's own column names, or None."""
    dn = c.attrs.get("dimnames")
    return None if dn is None or dn.data[1] is NULL else dn.data[1].data


def _plain(v):
    return isinstance(v, RList) and (not v.attrs or set(v.attrs) == {"names"})


def set_column(x, at, name, value, what):
    """Data frame x with column `at` (None: a new last one, named name) replaced by value, a list recycled to its rows
    or what _set_column takes, or, value NULL, removed."""
    old = x.attrs["names"].data
    n = nrow_of(x)
    if _plain(value) and list(x.attrs["class"].data) == ["data.frame"]:
        k = len(value.data)
        if k != n and (not k or not n or n % k):
            raise _wrong_rows(k, n)
        if not k:
            raise NotSupported("%s with a value whose rows don't fit the data frame's" % what)
        with mem.reserve(n if k != n else 0, "list", (len(old) + 1, "list"), (2 * n + len(old), "character")):
            names = value.attrs["names"].data if value.attrs else None
            attrs = {"names": RVector("character", list(names) * (n // k))} if names is not None else None
            col = RList(list(value.data) * (n // k), attrs)
            if k != n and attrs is not None:
                raise NotSupported("%s with a named list shorter than the data frame" % what)
            cols, names = list(x.data), list(old)
            if at is None:
                cols.append(col)
                names.append(name)
            else:
                cols[at] = col
            return ListFrame(cols, dict(x.attrs, names=RVector("character", names)))
    r = _set_column(RList(x.data, x.attrs), at, name, value, what)
    # (its last list column replaced or removed, it is a data frame like any other)
    return frame_of(r.data, r.attrs)


def _where(x, i):
    """The column x[[i]] names or numbers: its position or None, and its name for a new one."""
    names = x.attrs["names"].data
    if not (isinstance(i, RVector) and len(i.data) == 1 and i.data[0] is not None and not i.attrs):
        raise NotSupported("[[ on a data frame with a list column with this subscript")
    e = i.data[0]
    if i.type == "character" and e:
        return (names.index(e) if e in names else None), e
    if i.type in ("integer", "double") and 1 <= e < len(names) + 1:
        return int(e) - 1, None
    raise NotSupported("[[ on a data frame with a list column with this subscript")


def shown(sess, x):
    """x with each list column as the text print() shows for it, format()'s, and a matrix's columns each its own, named
    x.a by the matrix's column names or x.1, its numbers formatted together (R 4.5.3, rill-tests/df/test_41.R)."""
    from .listops import format_list
    cols, names = [], []
    for c, name in zip(x.data, x.attrs["names"].data):
        if isinstance(c, RList):
            # (strings as they are there, "a, bbb", where format() pads them to one width, "a  , bbb")
            text = format_list(sess, sess.builtins["format"], PLAIN, c, []).data
            c = RVector("character", [
                ", ".join("NA" if s is None else s for s in e.data)
                if isinstance(e, RVector) and e.type == "character" and e.data else t for e, t in zip(c.data, text)])
        if not is_matrix(c):
            cols.append(c)
            names.append(name)
            continue
        n, k = c.attrs["dim"].data
        own = _headings(c)
        if k < 2 or c.type == "complex" or c.type == "character" and None in c.data or own is not None and None in own:
            raise NotSupported("printing a data frame with this matrix column")
        if n * sum(c.attrs["dim"].data[1] if is_matrix(c) else 1 for c in x.data) > sess.options["max.print"]:
            # (R cuts the frame's rows, lays out the matrix, then cuts again)
            raise NotSupported("printing a data frame with a matrix column past max.print")
        text = c.data if c.type == "character" else \
            sess.builtins["format"](sess, PLAIN, [("x", RVector(c.type, c.data))]).data
        for j in range(k):
            cols.append(RVector("character", text[j * n:(j + 1) * n]))
            # (a column without a name of its own is headed V and its place: x.V2)
            head = str(j + 1) if own is None else own[j] or "V%d" % (j + 1)
            names.append("%s.%s" % (name, head) if name else head)
    return RList(cols, dict(x.attrs, names=RVector("character", names)))


def _str_lines(sess, x):
    from .strs import str_lines
    scipen, width = sess.options["scipen"], sess.options["width"]
    out = ["'data.frame':\t%d obs. of  %d variable%s:" % (nrow_of(x), len(x.data), "" if len(x.data) == 1 else "s")]
    # (its columns' lines are those of a frame, a list column's elements too: "int  2 3")
    plain = RList([RVector("logical", [None] * nrow_of(x)) if _inner(c) else c for c in x.data], x.attrs)
    lines = str_lines(plain, scipen, width)[1:]
    if len(lines) != len(x.data):
        raise NotSupported("str() of a data frame with a list column and named columns")
    for line, c in zip(lines, x.data):
        if is_matrix(c):
            # (its lines are those of a list's element: at most 4 strings)
            first, *more = str_lines(RList([c], {"names": RVector("character", ["a"])}), scipen, width)[1:]
            out.append(line[:line.rindex(": logi")] + ": " + first.partition(": ")[2])
            out.extend(more)
            continue
        if not isinstance(c, RList):
            out.append(line)
            continue
        out.append(line[:line.rindex(": logi")] + (":List of %d" % len(c.data) if c.data else ": list()"))
        if len(c.data) > 99 or any(isinstance(e, RList) or isinstance(e, RVector) and e.attrs or
                                   not isinstance(e, RVector) and e is not NULL for e in c.data):
            raise NotSupported("str() of this list column")
        names = c.attrs["names"] if c.attrs else RVector("character", [""] * len(c.data))
        for t in str_lines(RList(c.data, {"names": names}), scipen, width)[1:]:
            tag, _, rest = t.partition(": ")
            head, bracket, values = rest.partition(" [1:")
            if bracket and ": " not in head:
                rest = head + "  " + values.partition("] ")[2]
            out.append("  .." + tag[1:] + ": " + rest.replace("(0) ", " "))
    return out


class _Mark(str):
    """Stands for one row of a list or matrix column, "column,row", while a frame's rows are picked: told by its type,
    which no string of the program has."""
    __slots__ = ()


def _rows(sess, f, e, x, rest):
    """f, `[` or head() or tail(), of frame x: run with each list column's elements, or a matrix's rows, marked by strings,
    then put back (a row that isn't there is NULL)."""
    n = nrow_of(x)
    with mem.reserve(n * sum(_inner(c) for c in x.data), "character"):
        marked = RList([RVector("character", [_Mark("%d,%d" % (j, i)) for i in range(n)]) if _inner(c) else c
                        for j, c in enumerate(x.data)], x.attrs)
        r = f(sess, e, [(rest[0], marked)] + rest[1])
    i = rest[1][0][1] if len(rest[1]) > 1 else None
    too_long = isinstance(i, RVector) and i.type == "logical" and len(i.data) > n

    def lost(k):
        """Whether the result, or its column k, is of a list column: of rows that aren't there no mark is left, so f
        runs again with the list columns as logical ones."""
        again = f(sess, e, [(rest[0], RList([RVector("logical", [None] * n) if _inner(c) else c for c in x.data],
                                            x.attrs))] + rest[1])
        return (again if k is None else again.data[k]).type == "logical"

    def back(c, k=None):
        if isinstance(c, RVector) and c.type == "character" and c.data and not any(t is not None for t in c.data) and lost(k):
            if any(is_matrix(l) for l in x.data):
                raise NotSupported("rows of a data frame with a matrix column that aren't there")
            if any(isinstance(l, RList) and l.attrs for l in x.data):
                raise NotSupported("rows of a data frame with a named list column")
            return RList([NULL] * len(c.data))
        if not (isinstance(c, RVector) and c.type == "character" and any(isinstance(t, _Mark) for t in c.data)):
            return c
        first = next(t for t in c.data if t is not None)
        whole = x.data[int(first.split(",")[0])]
        if is_matrix(whole):
            if too_long:
                # (a vector column is indexed past its end, a matrix's rows aren't)
                raise RError("(subscript) logical subscript too long", PLAIN)
            if None in c.data or c.attrs:
                raise NotSupported("rows of a data frame with a matrix column that aren't there")
            at = [int(t.split(",")[1]) for t in c.data]
            size, k = whole.attrs["dim"].data
            with mem.reserve(len(at) * k, whole.type):
                attrs = {"dim": RVector("integer", [len(at), k])}
                if "dimnames" in whole.attrs:
                    attrs["dimnames"] = RList([NULL, whole.attrs["dimnames"].data[1]])
                return RVector(whole.type, [whole.data[j * size + i] for j in range(k) for i in at], attrs)
        out, col, names = [], None, []
        for t in c.data:
            if t is None:
                out.append(NULL)
                names.append(None)
                continue
            j, i = t.split(",")
            col = x.data[int(j)]
            out.append(col.data[int(i)])
            if col.attrs:
                names.append(col.attrs["names"].data[int(i)])
        if c.attrs or col.attrs and None in c.data:
            raise NotSupported("rows of a data frame with a named list column")
        return RList(out, {"names": RVector("character", names)} if col.attrs else None)

    if not isinstance(r, RList):
        if isinstance(r, RVector) and not r.data:
            raise NotSupported("no rows of a data frame with a list column")
        return back(r)
    if "row.names" not in r.attrs:
        # (a single row with drop = TRUE: the list of its values, a list column's a list of one, R 4.5.3)
        return RList([back(c, k) for k, c in enumerate(r.data)], r.attrs)
    if nrow_of(r):
        cols = [back(c, k) for k, c in enumerate(r.data)]
    else:
        old, new = x.attrs["names"].data, r.attrs["names"].data
        if len(set(old)) < len(old) or not set(new) <= set(old):
            raise NotSupported("no rows of a data frame with a list column")
        cols = []
        for nm, c in zip(new, r.data):
            col = x.data[old.index(nm)]
            if is_matrix(col) or isinstance(col, RList) and col.attrs:
                raise NotSupported("no rows of a data frame with a named list column")
            cols.append(RList([]) if isinstance(col, RList) else c)
    return frame_of(cols, r.attrs)


def apply(sess, name, f, e, args):
    """Builtin name applied to args, the first a ListFrame; None where it isn't fitted here."""
    x, n = args[0][1], len(args)
    names = x.attrs["names"].data
    if name == "$":
        from .eval import _dollar_name
        from .lists import _match_name
        at = _match_name(names, _dollar_name(e.args[1][1]) or "", False)
        return NULL if at is None else x.data[at]
    if name == "[[" and n == 2:
        at, _ = _where(x, args[1][1])
        return NULL if at is None else x.data[at]
    if name in ("$<-", "[[<-") and n == 3:
        at, new = _where(x, args[1][1])
        if at is None and name == "[[<-":
            return _add_column(x, new, args[2][1])
        return set_column(x, at, new, args[2][1], name)
    if name in ("[", "head", "tail"):
        return _rows(sess, f, e, x, (args[0][0], args[1:]))
    if name == "names<-" and n == 2:
        new = args[1][1]
        if not isinstance(new, RVector) or new.type != "character" or new.attrs or len(new.data) != len(names) or None in new.data:
            return None
        return ListFrame(x.data, dict(x.attrs, names=new))
    if n != 1:
        return None
    if name == "names":
        return RVector("character", list(names))
    if name in ("nrow", "NROW"):
        return RVector("integer", [nrow_of(x)])
    if name in ("ncol", "NCOL", "length"):
        return RVector("integer", [len(x.data)])
    if name == "dim":
        return RVector("integer", [nrow_of(x), len(x.data)])
    if name == "str":
        for line in _str_lines(sess, x):
            sess.write_out(line + "\n")
        sess.visible = False
        return NULL
    if name == "print":
        from .base import print_value
        print_value(sess, x)
        sess.visible = False
        return x
    return None
