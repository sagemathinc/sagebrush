"""merge() of two data frames (design/rill.md §4), in rill-more: imported at its first call.  What it returns,
prints and refuses is R 4.5.3's (rill-tests/df/test_12.R), not its source; its whole peak is reserved before
anything is built (§8.5), in two steps: the rows' keys, then the result, once its size is known.

merge(x, y, by = intersect(names(x), names(y)), by.x = by, by.y = by, all = FALSE, all.x = all, all.y = all,
sort = TRUE, suffixes = c(".x", ".y")), as merge.data.frame:

- by, by.x and by.y name the key columns (names, positions, or a logical per column).  A row of x and a row of y
  match when their keys are equal: numbers (and logicals) by value, strings exactly; NA matches NA and NaN NaN.
  With several keys R matches their values joined as text instead: numbers that print alike match, a missing
  string matches "NA", and a carriage return inside a key can match across keys.  Rill never copies those false
  matches: it refuses where R's text would match otherwise.
  With no key columns, every row of x is paired with every row of y, x's varying fastest.
- the result has a row per matching pair, each row of x with its matches in y's order; with all.x, then each row of x
  without a match (y's columns NA); with all.y, then each row of y without one (x's columns NA, the keys y's).
  sort = TRUE orders the rows by the keys, the first key first (numbers by value, strings by R's collation, NA
  and NaN last, as equals), keeping that order among equal keys.  (R leaves the order of sort = FALSE unspecified; Rill's is
  the one above.)
- its columns: the keys (named by.x), x's other columns, then y's; a name in both x's and y's other columns gets
  suffixes[1] in x and suffixes[2] in y, and a column of y named as one of the keys gets suffixes[2].  A key column
  takes y's type where y's rows without a match make it wider (an integer key with a double one, as c()).

A factor key matches by its labels and is x's factor in the result (_refactored); a Date key alone matches and sorts by
its days.

Refused: a time difference as a key, a Date beside another key, a key that is a number in one
data frame and a string in the other, by = 0 or "row.names" (the row names), a fractional position, incomparables,
no.dups = FALSE, names left duplicated after the suffixes, and data frames with a repeated column name.

Memory: the plan (names, key positions, the result's names) is reserved a column at a time before it is built, and
its bytes join the two later reservations; the result's reservation counts its automatic row names and each row's
pair of indices even without output columns.
"""

import itertools
import math

from . import mem
from .eval import PLAIN, NotSupported, RError
from .values import MISSING, NULL, Lang, RList, RVector, has_class, sym

_RANK = {"logical": 0, "integer": 1, "double": 2}
# a name's bytes per character (UCS-4, the widest storage of a string)
NAME_CHAR_BYTES = 4
# (a row's key while the rows are matched: its tuple and its entry in y's table of keys, beyond the key values
# themselves, at most a double each; measured on the CLI's engine and CPython's tracemalloc, and pinned in
# test/rill.test.ts)
KEY_ROW_BYTES = 160
# (a column while merge() is planned: its name in copies and sets, its position in lists and sets, its suffixed name;
# then its column object in the result.  Measured under CPython's tracemalloc at about 250 bytes, with 5,000 key
# columns a side, and pinned in test/rill.test.ts)
PLAN_COL_BYTES = 320
# (a result row while it is ordered: its pair of row indices and its sort key's tuple, beyond the key values)
PAIR_BYTES = 128
# (a distinct string's entry in the table of its collation key, beyond the key itself)
MADE_KEY_BYTES = 64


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
    """The key columns' positions in df."""
    names = df.attrs["names"].data
    call = PLAIN
    frames = ["merge", "merge.data.frame", "fix.by"]
    if by is NULL:
        return []
    if not isinstance(by, RVector) or (by.attrs and set(by.attrs) != {"names"}):
        raise NotSupported("merge(by =) of this kind of value")
    if by.type == "character":
        if "row.names" in by.data:
            raise NotSupported('merge(by = "row.names")')
        where = {}
        for j, n in enumerate(names):
            where[n] = j if n not in where else None
        at = [None if s is None else where.get(s) for s in by.data]
        if None in at:
            raise _error("'by' must specify a uniquely valid column" if at.count(None) == 1 else
                         "'by' must specify uniquely valid columns", call, frames)
    elif by.type in ("integer", "double"):
        if 0 in by.data:
            raise NotSupported("merge(by = 0), by the row names")
        if any(e is None or e != e or not 1 <= e <= len(names) for e in by.data):
            raise _error("'by' must match numbers of columns", call, frames)
        if any(e != int(e) for e in by.data):
            # (R truncates a fractional position)
            raise NotSupported("merge(by =) of a fractional column position")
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


def _check(df):
    from .frames import _column_ok, _is_time_column
    names = df.attrs["names"].data
    if len(set(names)) != len(names):
        raise NotSupported("merge() of a data frame with a repeated column name")
    for col in df.data:
        if not _column_ok(col) and not _is_time_column(col):
            raise NotSupported("merge() of a data frame with a column of this kind")


def _key_kind(v):
    if _factors().is_factor(v):
        # (matched and sorted by its labels: _factor_keys)
        return "string"
    if has_class(v, "Date"):
        return "date"
    if v.attrs and "class" in v.attrs:
        raise NotSupported("merge() by a key of this kind")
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
    if kind == "date":
        # (two Dates match when they print as the same day: a fraction of a day plays no part, R 4.5.3)
        if e != e or math.isinf(e):
            raise NotSupported("merge() by a Date that is NaN or infinite")
        return math.floor(e)
    return e


def merge(sess, call, args):
    """merge(x, y, ...): see the module's docstring."""
    from .frames import is_df
    x, y = _arg(args, "x"), _arg(args, "y")
    for v, what in ((x, "x"), (y, "y")):
        if not is_df(v):
            raise NotSupported("merge() of %s that isn't a data frame" % what)
    # (the plan, each made a column at a time: the names, the keys' positions, the result's names; kept while the
    # rows are matched and the result is made, its bytes joining their reservations)
    held = (len(x.data) + len(y.data)) * PLAN_COL_BYTES + NAME_CHAR_BYTES * _name_chars(x, y, _arg(args, "suffixes"))
    with mem.reserve(0, "list", extra_bytes=held):
        x_, y_, bx, by_, kinds, names, flags = _plan(call, args, x, y)
    all_x, all_y, order = flags
    if "date" in kinds and len(bx) > 1:
        raise NotSupported("merge() by several keys, one of them a Date")
    own = [y.data[j] for j in by_]
    x, y, factors = _factor_keys(x, y, bx, by_)
    if bx:
        pairs = _pairs(x, y, bx, by_, kinds, all_x, all_y, held)
    else:
        pairs = None
    if (order and len(bx) > 1 and _by_text(pairs) and pairs[4] > 1 and sess.options.get("scipen", 0)
            and any(x.data[i].type == "double" or y.data[j].type == "double" for i, j in zip(bx, by_))):
        # (R writes the numbers of joined keys as as.character does under options(scipen), which Rill's text
        # doesn't follow yet: refused, never sorted by other text; a result of one row or none has no order)
        raise NotSupported("merge() sorting several keys with numbers under options(scipen)")
    # (Dates sort by their values, the fraction of a day included)
    return _result(x, y, bx, by_, ["number" if k == "date" else k for k in kinds], pairs, order, names, held, factors,
                   own)


def _factor_keys(x, y, bx, by_):
    """x and y with their factor keys as strings, and for each key whose column of x is a factor (its levels, whether
    it is ordered, y's column), else None: the result's key is a factor again (_refactored)."""
    fa = _factors()
    out, factors = [], [None] * len(bx)
    for df, at in ((x, bx), (y, by_)):
        cols = list(df.data)
        for k, c in enumerate(at):
            v = df.data[c]
            if not fa.is_factor(v):
                continue
            if None in fa.levels_of(v):
                raise NotSupported("merge() by a factor with an NA level")
            if df is x:
                factors[k] = (list(fa.levels_of(v)), "ordered" in v.attrs["class"].data, y.data[by_[k]])
            cols[c] = RVector("character", list(fa.labels_of(v)))
        out.append(RList(cols, df.attrs))
    return out[0], out[1], factors


def _refactored(values, factor, rows):
    """The key column's strings as x's factor.  When rows of y without a match are kept, y's levels that x lacks, used
    or not, come after x's (of y's strings, those kept, as they come), and it is ordered only if y's isn't an
    unordered factor (R 4.5.3, rill-tests/merge/)."""
    fa = _factors()
    levels, ordered, other = factor
    if any(a is None for a, _ in rows):
        if fa.is_factor(other):
            more = fa.levels_of(other)
            ordered = ordered and "ordered" in other.attrs["class"].data
        else:
            more = [other.data[b] for a, b in rows if a is None and other.data[b] is not None]
        levels = list(dict.fromkeys(itertools.chain(levels, more)))
    code = {s: k + 1 for k, s in enumerate(levels)}
    return fa.make([None if e is None else code[e] for e in values], levels, ordered)


def _name_chars(x, y, suffixes):
    """A bound on the characters of the result's names, counted before any is made: every name with the longer
    suffix (a suffixed name is new text, kept until the result is made)."""
    longest = 2
    if isinstance(suffixes, RVector) and suffixes.type == "character":
        longest = max([len(e) for e in suffixes.data[:2] if e is not None] + [0])
    total = 0
    for df in (x, y):
        for n in df.attrs["names"].data:
            total += (len(n) if n is not None else 2) + longest
    return total


def _plan(call, args, x, y):
    _check(x)
    _check(y)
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
    return x, y, bx, by_, kinds, names, (all_x, all_y, order)


def _names(xnames, ynames, bx, by_, suffixes):
    """The result's names: the keys (x's), x's other columns, then y's, suffixed where they clash."""
    sx, sy = set(bx), set(by_)
    keys = [xnames[i] for i in bx]
    xr = [n for i, n in enumerate(xnames) if i not in sx]
    yr = [n for j, n in enumerate(ynames) if j not in sy]
    inx, iny = set(xr) | set(keys), set(yr)
    out = keys + [n + suffixes[0] if n in iny else n for n in xr] + \
        [n + suffixes[1] if n in inx else n for n in yr]
    if len(set(out)) != len(out):
        raise NotSupported("merge() whose result's names stay duplicated after the suffixes")
    return out


def _pairs(x, y, bx, by_, kinds, all_x, all_y, held):
    """The result's rows as (x's row, y's row) pairs, None where a side has no row: the matches, each row of x with
    its matches in y's order, then x's rows without one (all.x), then y's (all.y)."""
    from .frames import nrow_of
    nx, ny = nrow_of(x), nrow_of(y)
    k = len(bx)
    # (each row's key, its values at most a double each, and y's table of them)
    with mem.reserve(0, "list", (k * (nx + ny), "double"), *([(k * (nx + ny), "character")] if k > 1 else []),
                     extra_bytes=(nx + ny) * KEY_ROW_BYTES + held):
        if k > 1:
            _composite_check(x, y, bx, by_, kinds)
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


def _composite_check(x, y, bx, by_, kinds):
    """R matches two or more keys by their values joined as text (as.character, joined by a carriage return), not
    by the values: numbers that print alike match, a string with a carriage return can match across keys, and a
    missing string matches "NA".  Rill matches by the values, and refuses where R's text would match otherwise."""
    for i, j, kd in zip(bx, by_, kinds):
        cx, cy = x.data[i], y.data[j]
        if kd == "string":
            seen_na = seen_text = False
            for e in itertools.chain(cx.data, cy.data):
                if e is None:
                    seen_na = True
                elif e == "NA":
                    seen_text = True
                elif "\r" in e:
                    raise NotSupported("merge() by several keys, one of them a string with a carriage return")
            if seen_na and seen_text:
                raise NotSupported('merge() by several keys, one of them both NA and "NA"')
            continue
        text = {}
        for c in (cx, cy):
            for e in c.data:
                if e is None or (c.type == "double" and e != e):
                    continue
                # (at 15 significant digits whatever the type: 1000000L meets 1000000 + 2^-32, R 4.5.3)
                t = "%.15g" % float(e)
                if text.setdefault(t, e) != e:
                    raise NotSupported("merge() by several keys, one of them numbers that print alike but differ")


def _joined_chars(df, at):
    """A bound on the characters of every row's joined keys, counted without building them: a string's length, a
    number's widest text (25), NA's and NaN's, and a separator each."""
    total = 0
    for c in at:
        col = df.data[c]
        if col.type == "character":
            total += sum(3 if e is None else len(e) for e in col.data)
        else:
            total += 25 * len(col.data)
        total += len(col.data)
    return total


def _part(col, e):
    """A key value's text as R writes it in a joined key (NA, NaN, as.character)."""
    from .base import coerce_elt
    if e is None:
        return "NA"
    if col.type == "double" and e != e:
        return "NaN"
    return coerce_elt(e, col.type, "character")


def _joined(df, at, types, row):
    """A row's keys as R joins several of them to match and sort: each in the type both data frames' keys share
    (TRUE as 1 beside a number), as as.character writes it (NA, NaN), joined by a carriage return."""
    from .base import coerce_elt
    parts = []
    for c, t in zip(at, types):
        col = df.data[c]
        e = col.data[row]
        if e is None:
            parts.append("NA")
        elif col.type == "double" and e != e:
            parts.append("NaN")
        else:
            parts.append(coerce_elt(coerce_elt(e, col.type, t), t, "character"))
    return "\r".join(parts)


def _sort_key(values, kinds, skey, made):
    """A row's keys as sort = TRUE orders them: numbers by value, strings by R's collation, NA and NaN last and
    equal, so the next key decides, then the rows' own order (R 4.5.3: x's keys 2, NaN, NA sort 2, NaN, NA; NA,
    NaN, 1 sort 1, NA, NaN; with a second key, NA and NaN in the first are ordered by the second).
    A string's collation key is made once (made: by string), however many rows share it."""
    out = []
    for e, kd in zip(values, kinds):
        if e is None:
            out.append((2,))
        elif kd == "number" and e != e:
            out.append((2,))
        elif kd == "number":
            out.append((0, e))
        else:
            k = made.get(e)
            if k is None:
                k = made[e] = skey(e)
            out.append((0, k))
    return tuple(out)


def _by_text(pairs):
    """Whether several keys sort by their values joined as text: unless an unmatched row is kept (all.x or all.y
    and a row without a match), when R sorts by the keys' values; with none, all = TRUE sorts as an inner join."""
    if pairs is None:
        return False
    nx, ny, hit, used, _, all_x, all_y = pairs
    return not ((all_x and not all(hit)) or (all_y and len(used) < ny))


def _result(x, y, bx, by_, kinds, pairs, order, names, held, factors, own):
    """The merged frame; own: y's key columns as they were given, a factor still one."""
    from .collate import Sorting
    from .base import coerce_elt
    from .frames import _auto_rows, class_last, make_df, nrow_of
    nx, ny = nrow_of(x), nrow_of(y)
    if pairs is None:
        count = nx * ny
    else:
        nx, ny, hit, used, count, all_x, all_y = pairs
    xr = [i for i in range(len(x.data)) if i not in set(bx)]
    yr = [j for j in range(len(y.data)) if j not in set(by_)]
    cols = [x.data[i] for i in bx] + [x.data[i] for i in xr] + [y.data[j] for j in yr]
    k = len(bx)
    shared = [max(x.data[i].type, y.data[j].type, key=lambda t: _RANK.get(t, 9)) for i, j in zip(bx, by_)]
    # (the strings sort = TRUE collates, read once to size their keys: a string key's values, or with several keys
    # each row's keys joined as R joins them)
    if not order or pairs is None:
        strings = ()
    elif k > 1 and _by_text(pairs):
        # (each part of each row's joined keys, the strings themselves, never joined to be measured: their keys'
        # bytes bound the joined text's, a header and separators each)
        strings = (e if col.type == "character" else _part(col, e)
                   for df, at in ((x, bx), (y, by_)) for c in at for col in (df.data[c],) for e in col.data)
    else:
        strings = (s for i, j, kd in zip(bx, by_, kinds) if kd == "string"
                   for col in (x.data[i], y.data[j]) for s in col.data if s is not None)
    held += (nx + ny) * KEY_ROW_BYTES if pairs is not None else 0
    # (a string key's collation keys are made once per distinct string, their table an entry each)
    if order and pairs is not None and k > 1 and _by_text(pairs):
        # (each input row's joined keys, a string, and its entry in the table of collation keys)
        held += (nx + ny) * (mem.ELEMENT_BYTES["character"] + MADE_KEY_BYTES) + NAME_CHAR_BYTES * (
            _joined_chars(x, bx) + _joined_chars(y, by_))
    elif order and pairs is not None:
        held += (nx + ny) * MADE_KEY_BYTES * sum(1 for kd in kinds if kd == "string")
    # (the result's columns, a cell each; each row's pair of indices, its automatic row name and, to sort them, its
    # keys; the plan, x's rows' matches and y's matched rows, still held)
    with Sorting(lambda extra: mem.reserve(count, "integer", *[(count, c.type) for c in cols], (count * k, "double"),
                                           extra_bytes=count * PAIR_BYTES + len(cols) * PLAN_COL_BYTES + held
                                           + extra), strings) as skey:
        if pairs is None:
            if not count:
                # (R 4.5.3 gives a matrix with a row.names attribute, not a data frame: refused)
                raise NotSupported("merge() of no keys with no rows")
            rows = [(i, j) for j in range(ny) for i in range(nx)]
        else:
            rows = [(i, j) for i in range(nx) if hit[i] for j in hit[i]]
            if all_x:
                rows.extend((i, None) for i in range(nx) if not hit[i])
            if all_y:
                rows.extend((None, j) for j in range(ny) if j not in used)
        keycols = []
        # (when y's rows without a match are the only ones, the key columns are y's own, their type, class and
        # levels: no row of x's is there to join them to, R 4.5.3)
        only_y = bool(rows) and all(a is None for a, _ in rows)
        for i, j in zip(bx, by_) if not only_y else ():
            cx, cy = x.data[i], y.data[j]
            t = cx.type
            if any(a is None for a, _ in rows) and _RANK.get(cy.type, 0) > _RANK.get(t, 0):
                t = cy.type
            keycols.append(RVector(t, [coerce_elt(cx.data[a], cx.type, t) if a is not None
                                       else coerce_elt(cy.data[b], cy.type, t) for a, b in rows],
                                   {"class": cx.attrs["class"]} if has_class(cx, "Date") else None))
        if only_y:
            keycols = [_take(c, [b for _, b in rows]) for c in own]
            factors = [c if _factors().is_factor(c) else None for c in own]
        else:
            keycols = [c if f is None else _refactored(c.data, f, rows)
                       for c, f in zip(keycols, factors)]
        if order and k > 1 and _by_text(pairs):
            # (several keys sort by their values joined as text, collated: 10 before 2 before 9; when all.x or all.y
            # keeps an unmatched row R sorts by the keys' values, the first key first, as for one key, R 4.5.3)
            xt = [_joined(x, bx, shared, i) for i in range(nx)]
            yt = [_joined(y, by_, shared, j) for j in range(ny)]
            made = {}
            sk = []
            for a, b in rows:
                text = xt[a] if a is not None else yt[b]
                key = made.get(text)
                if key is None:
                    key = made[text] = skey(text)
                sk.append(key)
            xt = yt = made = None
        elif order and k:
            made = {}
            # (a factor sorts by its labels, but by its levels when a row without a match is kept, as several keys
            # sort by their values then, R 4.5.3)
            text = _by_text(pairs)
            by_level = [f is not None and not text for f in factors]
            keys = [c if f is None or level else RVector("character", _factors().labels_of(c))
                    for c, f, level in zip(keycols, factors, by_level)]
            kd = ["number" if level else k for k, level in zip(kinds, by_level)]
            sk = [_sort_key([c.data[r] for c in keys], kd, skey, made) for r in range(len(rows))]
            made = None
        if order and k:
            perm = sorted(range(len(rows)), key=sk.__getitem__)
            sk = None
            rows = [rows[r] for r in perm]
            keycols = [RVector(c.type, [c.data[r] for r in perm], c.attrs) for c in keycols]
        out = keycols
        for i in xr:
            out.append(_take(x.data[i], [a for a, _ in rows]))
        for j in yr:
            out.append(_take(y.data[j], [b for _, b in rows]))
        # (sorted, the class goes last, behind the row names: R 4.5.3)
        made = make_df(out, names, _auto_rows(len(rows)))
        return class_last(made) if order and pairs is not None else made


def _take(col, at):
    """The column's cells at these rows, NA where there is none; a factor, a Date or a time difference stays one."""
    attrs = {a: col.attrs[a] for a in ("levels", "class", "units") if a in col.attrs} if col.attrs and "class" in col.attrs \
        else None
    return RVector(col.type, [None if r is None else col.data[r] for r in at], attrs)


ENTRIES = {"merge": merge}
