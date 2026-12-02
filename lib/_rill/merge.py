"""merge() of two data frames (design/rill.md §4), in rill-more: imported at its first call.  What it returns,
prints and refuses is R 4.5.3's (rill-tests/df/test_12.R), not its source; its whole peak is reserved before
anything is built (§8.5), in two steps: the rows' keys, then the result, once its size is known.

merge(x, y, by = intersect(names(x), names(y)), by.x = by, by.y = by, all = FALSE, all.x = all, all.y = all,
sort = TRUE, suffixes = c(".x", ".y")), as merge.data.frame:

- by, by.x and by.y name the key columns (names, positions, or a logical per column).  A row of x and a row of y
  match when their keys are equal: numbers (and logicals) by value, strings exactly; NA matches NA and NaN NaN.
  With no key columns, every row of x is paired with every row of y, x's varying fastest.
- the result has a row per matching pair, each row of x with its matches in y's order; with all.x, then each row of x
  without a match (y's columns NA); with all.y, then each row of y without one (x's columns NA, the keys y's).
  sort = TRUE orders the rows by the keys, the first key first (numbers by value, strings by R's collation, NaN and
  then NA last), keeping that order among equal keys.
- its columns: the keys (named by.x), x's other columns, then y's; a name in both x's and y's other columns gets
  suffixes[1] in x and suffixes[2] in y, and a column of y named as one of the keys gets suffixes[2].  A key column
  takes y's type where y's rows without a match make it wider (an integer key with a double one, as c()).

Refused: factor keys (R orders their rows by codes or labels depending on the rows), a key that is a number in one
data frame and a string in the other, incomparables, no.dups = FALSE, names left duplicated after the suffixes, and
data frames with a repeated column name.
"""

from . import mem
from .eval import NotSupported, RError
from .values import MISSING, NULL, Lang, RVector, sym

_RANK = {"logical": 0, "integer": 1, "double": 2}
# (a row's key while the rows are matched: its tuple and its entry in y's table of keys, beyond the key values
# themselves, at most a double each; measured on the CLI's engine and CPython's tracemalloc, and pinned in
# test/rill.test.ts)
KEY_ROW_BYTES = 96
# (a result row while it is ordered: its pair of row indices and its sort key's tuple, beyond the key values)
PAIR_BYTES = 96


def _factors():
    from . import factors
    return factors


def _arg(args, formal, default=MISSING):
    for name, v in args:
        if name == formal:
            return v
    return default


def _error(message, call, frames):
    err = RError(message, call)
    err.frames = frames
    return err


def _flag(v, what, default):
    if v is MISSING:
        return default
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None and not v.attrs:
        return v.data[0]
    raise NotSupported("merge(%s =) other than TRUE or FALSE" % what)


def _fix_by(by, df, which):
    """fix.by(by.x, x): the key columns' positions in df."""
    names = list(df.attrs["names"].data)
    call = Lang(sym("fix.by"), [(None, sym("by." + which)), (None, sym(which))])
    frames = ["merge", "merge.data.frame", "fix.by"]
    if by is NULL:
        return []
    if not isinstance(by, RVector) or (by.attrs and set(by.attrs) != {"names"}):
        raise NotSupported("merge(by =) of this kind of value")
    if by.type == "character":
        at = []
        for s in by.data:
            hits = [j for j, n in enumerate(names) if n == s]
            if s is None or len(hits) != 1:
                raise _error("'by' must specify a uniquely valid column", call, frames)
            at.append(hits[0])
    elif by.type in ("integer", "double"):
        if any(e is None or e != e or e != int(e) or not 1 <= e <= len(names) for e in by.data):
            raise _error("'by' must match numbers of columns", call, frames)
        at = [int(e) - 1 for e in by.data]
    elif by.type == "logical":
        if len(by.data) != len(names):
            raise _error("'by' must match number of columns", call, frames)
        if any(e is None for e in by.data):
            raise NotSupported("merge(by =) with NA")
        at = [j for j, e in enumerate(by.data) if e]
    else:
        raise NotSupported("merge(by =) of this kind of value")
    if len(set(at)) != len(at):
        raise NotSupported("merge(by =) naming a column twice")
    return at


def _check(df, what):
    from .frames import _column_ok, is_df
    if not is_df(df):
        raise NotSupported("merge() of %s that isn't a data frame" % what)
    names = df.attrs["names"].data
    if len(set(names)) != len(names):
        raise NotSupported("merge() of a data frame with a repeated column name")
    for col in df.data:
        if not _column_ok(col):
            raise NotSupported("merge() of a data frame with a column of this kind")


def _key_kind(v):
    if _factors().is_factor(v):
        raise NotSupported("merge() by a factor key")
    if v.type in _RANK:
        return "number"
    if v.type == "character":
        return "string"
    raise NotSupported("merge() by a key of this kind")


def _hashable(e, kind):
    """A key value as matching compares it: NA and NaN apart, numbers by value."""
    if e is None:
        return None
    if kind == "number" and e != e:
        return "NaN"
    return e


def merge(sess, call, args):
    """merge(x, y, ...): see the module's docstring."""
    x, y = _arg(args, "x"), _arg(args, "y")
    _check(x, "x")
    _check(y, "y")
    if _arg(args, "incomparables", NULL) is not NULL:
        raise NotSupported("merge(incomparables =)")
    if not _flag(_arg(args, "no.dups"), "no.dups", True):
        raise NotSupported("merge(no.dups = FALSE)")
    extra = [n for n, _ in args if n not in ("x", "y", "by", "by.x", "by.y", "all", "all.x", "all.y", "sort",
                                             "suffixes", "no.dups", "incomparables")]
    if extra:
        raise NotSupported("merge() with arguments for another method")
    xnames, ynames = list(x.attrs["names"].data), list(y.attrs["names"].data)
    by = _arg(args, "by")
    if by is MISSING:
        by = RVector("character", [n for n in xnames if n in ynames])
    by_x, by_y = _arg(args, "by.x", by), _arg(args, "by.y", by)
    bx, by_ = _fix_by(by_x, x, "x"), _fix_by(by_y, y, "y")
    if len(bx) != len(by_):
        raise _error("'by.x' and 'by.y' specify different numbers of columns", Lang(sym("merge.data.frame"), call.args),
                     ["merge", "merge.data.frame"])
    every = _flag(_arg(args, "all"), "all", False)
    all_x = _flag(_arg(args, "all.x"), "all.x", every)
    all_y = _flag(_arg(args, "all.y"), "all.y", every)
    order = _flag(_arg(args, "sort"), "sort", True)
    suffixes = _arg(args, "suffixes")
    if suffixes is MISSING:
        suffixes = (".x", ".y")
    elif (isinstance(suffixes, RVector) and suffixes.type == "character" and len(suffixes.data) == 2
          and None not in suffixes.data):
        suffixes = tuple(suffixes.data)
    else:
        raise NotSupported("merge(suffixes =) other than two strings")
    kinds = []
    for i, j in zip(bx, by_):
        kx, ky = _key_kind(x.data[i]), _key_kind(y.data[j])
        if kx != ky:
            raise NotSupported("merge() by a key that is a number in one data frame and a string in the other")
        kinds.append(kx)
    names = _names(xnames, ynames, bx, by_, suffixes)
    if bx:
        pairs = _pairs(x, y, bx, by_, kinds, all_x, all_y)
    else:
        pairs = None
    return _result(x, y, bx, by_, kinds, pairs, order, names)


def _names(xnames, ynames, bx, by_, suffixes):
    """The result's names: the keys (x's), x's other columns, then y's, suffixed where they clash."""
    keys = [xnames[i] for i in bx]
    xr = [n for i, n in enumerate(xnames) if i not in bx]
    yr = [n for j, n in enumerate(ynames) if j not in by_]
    out = keys + [n + suffixes[0] if n in yr else n for n in xr] + \
        [n + suffixes[1] if n in xr or n in keys else n for n in yr]
    if len(set(out)) != len(out):
        raise NotSupported("merge() whose result's names stay duplicated after the suffixes")
    return out


def _pairs(x, y, bx, by_, kinds, all_x, all_y):
    """The result's rows as (x's row, y's row) pairs, None where a side has no row: the matches, each row of x with
    its matches in y's order, then x's rows without one (all.x), then y's (all.y)."""
    from .frames import nrow_of
    nx, ny = nrow_of(x), nrow_of(y)
    k = len(bx)
    # (each row's key, its values at most a double each, and y's table of them)
    with mem.reserve(0, "list", (k * (nx + ny), "double"), extra_bytes=(nx + ny) * KEY_ROW_BYTES):
        ykeys = {}
        for j in range(ny):
            key = tuple(_hashable(y.data[c].data[j], kd) for c, kd in zip(by_, kinds))
            ykeys.setdefault(key, []).append(j)
        count = 0
        hit = []
        for i in range(nx):
            key = tuple(_hashable(x.data[c].data[i], kd) for c, kd in zip(bx, kinds))
            m = ykeys.get(key)
            hit.append(m)
            count += len(m) if m else 0
        if all_x:
            count += sum(1 for m in hit if not m)
        used = set()
        for m in hit:
            if m:
                used.update(m)
        if all_y:
            count += ny - len(used)
    # (the pairs: built within the result's reservation, once their number is known)
    return nx, ny, hit, used, count, all_x, all_y


def _sort_key(values, kinds, skey):
    """A row's keys as sort = TRUE orders them: numbers by value, strings by R's collation, NaN then NA last."""
    out = []
    for e, kd in zip(values, kinds):
        if e is None:
            out.append((3,))
        elif kd == "number" and e != e:
            out.append((2,))
        elif kd == "number":
            out.append((0, e))
        else:
            out.append((0, skey(e)))
    return tuple(out)


def _result(x, y, bx, by_, kinds, pairs, order, names):
    from .collate import Sorting
    from .base import coerce_elt
    from .frames import _auto_rows, make_df, nrow_of
    nx, ny = nrow_of(x), nrow_of(y)
    if pairs is None:
        count = nx * ny
    else:
        nx, ny, hit, used, count, all_x, all_y = pairs
    xr = [i for i in range(len(x.data)) if i not in bx]
    yr = [j for j in range(len(y.data)) if j not in by_]
    cols = [x.data[i] for i in bx] + [x.data[i] for i in xr] + [y.data[j] for j in yr]
    # (the string keys, read once to size their collation keys)
    strings = (s for i, j, kd in zip(bx, by_, kinds) if order and pairs is not None and kd == "string"
               for col in (x.data[i], y.data[j]) for s in col.data if s is not None)
    k = len(bx)
    held = (nx + ny) * KEY_ROW_BYTES if pairs is not None else 0
    # (the result's columns, a cell each; each row's pair of indices and, to sort them, its keys; x's rows' matches
    # and y's matched rows, still held)
    with Sorting(lambda extra: mem.reserve(0, "list", *[(count, c.type) for c in cols], (count * k, "double"),
                                           extra_bytes=count * PAIR_BYTES + held + extra), strings) as skey:
        if pairs is None:
            rows = [(i, j) for j in range(ny) for i in range(nx)]
        else:
            rows = [(i, j) for i in range(nx) if hit[i] for j in hit[i]]
            if all_x:
                rows.extend((i, None) for i in range(nx) if not hit[i])
            if all_y:
                rows.extend((None, j) for j in range(ny) if j not in used)
        keycols = []
        for i, j in zip(bx, by_):
            cx, cy = x.data[i], y.data[j]
            t = cx.type
            if any(a is None for a, _ in rows) and _RANK.get(cy.type, 0) > _RANK.get(t, 0):
                t = cy.type
            keycols.append(RVector(t, [coerce_elt(cx.data[a], cx.type, t) if a is not None
                                       else coerce_elt(cy.data[b], cy.type, t) for a, b in rows]))
        if order and k:
            sk = [_sort_key([c.data[r] for c in keycols], kinds, skey) for r in range(len(rows))]
            perm = sorted(range(len(rows)), key=sk.__getitem__)
            sk = None
            rows = [rows[r] for r in perm]
            keycols = [RVector(c.type, [c.data[r] for r in perm]) for c in keycols]
        out = keycols
        for i in xr:
            out.append(_take(x.data[i], [a for a, _ in rows]))
        for j in yr:
            out.append(_take(y.data[j], [b for _, b in rows]))
        return make_df(out, names, _auto_rows(len(rows)))


def _take(col, at):
    """The column's cells at these rows, NA where there is none; a factor stays one."""
    attrs = {a: col.attrs[a] for a in ("levels", "class")} if _factors().is_factor(col) else None
    return RVector(col.type, [None if r is None else col.data[r] for r in at], attrs)


ENTRIES = {"merge": merge}
