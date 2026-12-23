"""row(), col(), upper.tri() and lower.tri(), as R 4.5.3 gives them (rill-tests/tri/, R as a black box; the manual's
pages "row" and "lower.tri").  Loaded at the first call of one.

- row(x) and col(x) are integer matrices of x's extents, each element its row's or its column's number; x is a matrix, a
  data frame or a table of two extents.  as.factor = TRUE gives a factor of the same extents instead, its levels the row
  or column names where x has them (a repeated name is one level) and the numbers otherwise.
- upper.tri(x) and lower.tri(x) are logical matrices, TRUE above and below the diagonal, and on it with diag = TRUE; a
  value without two extents counts as a matrix of one column.
Refused: as.factor = TRUE where a name is NA or where x has no elements in that direction to name.

Memory (design §8.5): each reserves its result before it builds it.
"""

from . import mem
from .eval import NotSupported, RError
from .frames import is_df, nrow_of
from .onneed import flag, needed, on_need
from .values import NULL, RList, RVector, chr_, int_, lgl


def _extents(x):
    """(rows, columns) of x, or None."""
    if is_df(x):
        return nrow_of(x), len(x.data)
    d = x.attrs.get("dim") if isinstance(x, (RVector, RList)) and x.attrs else None
    return tuple(d.data) if d is not None and len(d.data) == 2 else None


def _labels(x, which):
    """x's row names (which 0) or column names (1) as as.factor = TRUE takes them, or None."""
    if is_df(x):
        from .frames import _is_auto_rows
        rn = x.attrs["row.names"]
        if which:
            return x.attrs["names"].data
        return None if _is_auto_rows(rn) else rn.data if rn.type == "character" else [str(i) for i in rn.data]
    dn = x.attrs.get("dimnames")
    return None if dn is None or dn.data[which] is NULL else dn.data[which].data


def _numbering(name, which):
    def steps(sess, call, args):
        given = dict(args)
        factor = yield from flag(call, given, "as.factor", name, False)
        x = yield from needed(given, "x", name, call)
        shape = _extents(x)
        if shape is None:
            if factor and which and isinstance(x, (RVector, RList)) and "dimnames" in (x.attrs or ()) and len(
                    x.attrs["dimnames"].data) < 2:
                # (R stops at the dimnames it lacks first, with another error)
                raise NotSupported("%s(as.factor = TRUE) of an array of one dimension" % name)
            raise RError("a matrix-like object is required as argument to '%s'" % name, call)
        nr, nc = shape
        labels = _labels(x, which) if factor else None
        k = shape[which]
        if factor and k and not nr * nc:
            # (R's factor() has no values to give the labels to, and stops)
            raise NotSupported("%s(as.factor = TRUE) of a matrix without elements" % name)
        with mem.reserve(nr * nc, "integer", (3 * k if factor else 0, "character")):
            codes = range(1, k + 1)
            if factor:
                if labels is None:
                    levels = [str(i) for i in codes]
                else:
                    if None in labels:
                        raise NotSupported("%s(as.factor = TRUE) with a name that is NA" % name)
                    levels = list(dict.fromkeys(labels))
                    if len(levels) < k:
                        at = {s: i + 1 for i, s in enumerate(levels)}
                        codes = [at[s] for s in labels]
            # (an extent of 0 beside a large one: no elements, and no numbers made for them)
            data = [] if not nr * nc else [i for i in codes for _ in range(nr)] if which else list(codes) * nc
            dim = int_([nr, nc])
            return int_(data, {"levels": chr_(levels), "class": chr_(["factor"]), "dim": dim} if factor else {"dim": dim})
    return on_need(name, steps)


def _triangle(name, upper):
    def steps(sess, call, args):
        given = dict(args)
        x = yield from needed(given, "x", name, call)
        shape = _extents(x)
        if shape is None:
            if x is NULL:
                raise RError("'data' must be of a vector type, was 'NULL'", call)
            if not isinstance(x, (RVector, RList)):
                raise NotSupported("%s() of this kind of value" % name)
            shape = len(x.data), 1
        nr, nc = shape
        diag = yield from flag(call, given, "diag", name, False)
        with mem.reserve(nr * nc, "logical"):
            data = []
            for j in range(nc if nr else 0):
                # (the elements above the diagonal, with it when diag is what is asked of this side)
                k = min(nr, j + 1 if diag == upper else j)
                data += [upper] * k + [not upper] * (nr - k)
            return lgl(data, {"dim": int_([nr, nc])})
    return on_need(name, steps)


ENTRIES = {"row": _numbering("row", 0), "col": _numbering("col", 1),
           "upper.tri": _triangle("upper.tri", True), "lower.tri": _triangle("lower.tri", False)}
