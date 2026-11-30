"""concat, melt, drop and value_counts' helpers: columns and indexes joined
end to end with pandas 3.1's concat rules, the labels drop keeps, and the
counts of one column's values."""

import numpy as np

from ._pd_column import Column
from ._pd_dtypes import INTS, FLOATS
from ._pd_datetime import DT, NAT_INT
from . import _pd_indexing as X

__all__ = ["join_dtype", "join_columns", "join_indexes", "join_labels", "align_labels", "keep_positions", "kept_index", "count_values"]


def join_dtype(dtypes, gap):
    """The dtype of columns joined end to end, as pandas 3.1's concat gives
    it; gap: some rows have none of the column (missing values there), which
    makes an integer column float64 and a bool one object."""
    if not dtypes:
        return "float64" if gap else "object"
    d0 = dtypes[0]
    if all(d == d0 for d in dtypes):
        d = d0
    elif all(d in INTS or d in FLOATS for d in dtypes):
        # (numpy's promotion: uint8 with int8 is int16, any integer with float64 float64)
        d = str(np.result_type(*dtypes))
    else:
        d = "object"
    if gap and d in INTS:
        return "float64"
    if gap and d == "bool":
        return "object"
    return d


_BLOCK = INTS + FLOATS + ("bool", "object")


def _uniform(dtypes):
    # (pandas' _is_uniform_join_units, frames' columns end to end: numpy columns, each of the first's dtype or an
    # integer or bool one, are joined by np.concatenate's promotion: int64 then bool is int64, bool then float64
    # goes through find_common_type, object)
    d0 = dtypes[0]
    if d0 not in _BLOCK or not all(d in _BLOCK and (d == d0 or d in INTS or d == "bool") for d in dtypes):
        return None
    if "object" in dtypes:
        return "object"
    return str(np.result_type(*dtypes))


def join_columns(parts, frames=False):
    """One column of parts end to end: each part a Column, or an int (that
    many missing values, for an object that hasn't the column); frames: the
    columns of frames (pandas' concatenate_managers), else of Series."""
    gap = any(not isinstance(p, Column) for p in parts)
    dtypes = [p.dtype for p in parts if isinstance(p, Column)]
    d = _uniform(dtypes) if frames and not gap and dtypes else None
    # (a frame without the column is a block of missing values even where it has no rows; a Series has none)
    gap = any(not isinstance(p, Column) and (frames or p > 0) for p in parts)
    if d is None:
        d = join_dtype(dtypes, gap)
    if d in INTS or d in FLOATS or d == "bool":
        arrays = [p._pd_values.astype(d) if isinstance(p, Column) else np.full(p, np.nan, dtype=d) for p in parts if not isinstance(p, int) or p]
        return Column(d, np.concatenate(arrays) if arrays else np.array([], dtype=d))
    if d is DT:
        arrays = [p._pd_values if isinstance(p, Column) else np.full(p, NAT_INT, dtype=np.int64) for p in parts]
        return Column(DT, np.concatenate(arrays) if arrays else np.array([], dtype=np.int64))
    out = []
    for p in parts:
        out.extend(p.tolist() if isinstance(p, Column) else [float("nan")] * p)
    return Column(d, out)


def _joined_range(indexes):
    # (pandas' RangeIndex._concat: ranges that continue one another stay a
    # range; None where they don't)
    start = step = next_ = None
    nonempty = [ix for ix in indexes if len(ix)]
    for ix in nonempty:
        r = range(ix.start, ix.stop, ix.step)
        if start is None:
            start = r.start
            if step is None and len(r) > 1:
                step = r.step
        elif step is None:
            if r.start == start:
                return None
            step = r.start - start
        if (step != r.step and len(r) > 1) or (next_ is not None and r.start != next_):
            return None
        if step is not None:
            next_ = r[-1] + step
    if not nonempty:
        return (0, 0, 1)
    stop = nonempty[-1].stop if next_ is None else next_
    if len(nonempty) == 1:
        step = nonempty[0].step
    return (start, stop, step if step is not None else 1)


def _as_range(values, step):
    # (pandas' RangeIndex._shallow_copy: integer labels evenly spaced are a
    # range again; one label a range of the first index's step)
    if len(values) == 1:
        return (values[0], values[0] + step, step)
    if not values:
        return (0, 0, 1)
    d = values[1] - values[0]
    if d != 0 and all(values[i + 1] - values[i] == d for i in range(len(values) - 1)):
        return (values[0], values[-1] + d, d)
    return None


def _common_name(indexes):
    names = [ix.name for ix in indexes]
    return names[0] if all(n == names[0] for n in names[1:]) else None


def join_indexes(indexes):
    """The indexes end to end, named when all share one name: an Index of
    their labels (concat's dtype rules), but a RangeIndex as pandas' after a
    first RangeIndex: where all are ranges that continue one another, or
    where some aren't ranges and the integer labels are evenly spaced."""
    from ._pd_index import Index, RangeIndex
    name = _common_name(indexes)
    first = indexes[0]
    if isinstance(first, RangeIndex) and len(indexes) == 1:
        return first.copy(name=name)
    if isinstance(first, RangeIndex) and all(isinstance(ix, RangeIndex) for ix in indexes):
        r = _joined_range(indexes)
        if r is not None:
            return RangeIndex(r[0], r[1], r[2], name=name)
        return Index(join_columns([ix._pd_column() for ix in indexes]), name=name)
    col = join_columns([ix._pd_column() for ix in indexes])
    if isinstance(first, RangeIndex) and col.dtype in INTS and not col.dtype.startswith("u"):
        r = _as_range(col._pd_values.tolist(), first.step)
        if r is not None:
            return RangeIndex(r[0], r[1], r[2], name=name)
    return Index(col, name=name)


def join_labels(indexes, how, sort):
    """The labels of the other axis: the union of indexes in order of first
    appearance (how='outer') or the labels every index has, in the first
    one's order (how='inner'); sorted if sort and they differ. None when all
    are equal (the first is kept as it is)."""
    from ._pd_index import Index
    first = indexes[0]
    if all(ix.equals(first) for ix in indexes[1:]):
        return None
    if how == "inner":
        others = [set(_keys(ix)) for ix in indexes[1:]]
        labels = [lab for lab in first.tolist() if all(lab in o for o in others)]
    else:
        seen = {}
        for ix in indexes:
            for lab in ix.tolist():
                if lab not in seen:
                    seen[lab] = True
        labels = list(seen)
    if sort:
        try:
            labels = sorted(labels)
        except TypeError:
            pass
    return Index(labels, name=_common_name(indexes), tupleize_cols=False)


def align_labels(a, b):
    """The labels arithmetic aligns two axes on, pandas' Index.join(how=
    "outer") (see _pd_align.join_outer); None where they are a's own."""
    if a.equals(b):
        return None
    if a.is_unique and b.is_unique:
        from ._pd_align import join_outer
        out = join_outer(a, b)
        return None if out is a else out
    return join_labels([a, b], "outer", True)


def _keys(index):
    return index.tolist()


def keep_positions(index, labels, errors):
    """The positions drop keeps: all but those of labels (a label or a list
    of them; every position of a repeated one). A label the index hasn't
    raises pandas' KeyError unless errors='ignore': None and NaN are distinct
    labels in an object index; a str index holds NaN, never None or NaT."""
    from ._pd_dtypes import STR, is_missing
    from ._pd_datetime import NaT, Timestamp
    from ._pd_index import DatetimeIndex
    import datetime
    labs = list(labels) if X.is_list_like(labels) else [labels]
    d = index._pd_column().dtype
    unique = index.is_unique
    # (pandas makes the labels an Index: strings and missing values are a str one, their missing values NaN; times
    # and missing values a datetime one, its missing values NaT)
    from ._pd_index import Index
    if isinstance(labels, Index) and unique:
        # (an Index given is the target as it is, its dtype kept; a repeated axis makes it an object array first, which
        # its check for missing labels infers again as a list)
        ld = labels._pd_column().dtype
        as_str, as_dt = ld is STR, ld is DT
    else:
        # (NaT is no missing value of a str Index: with strings the labels are an object one)
        as_str = any(isinstance(v, str) for v in labs) and \
            all(isinstance(v, str) or (is_missing(v) and v is not NaT) for v in labs)
        as_dt = any(v is NaT or isinstance(v, (Timestamp, datetime.datetime)) for v in labs) and \
            all(v is NaT or isinstance(v, (Timestamp, datetime.datetime)) or is_missing(v) for v in labs)
    if d == "object" and not as_str and not as_dt and unique and len(labs) == len(index) and _equivalent(index.tolist(), labs):
        # (pandas' get_indexer: a target equal to the index is all of it)
        return []
    numeric = d in INTS or d in FLOATS
    is_bool = lambda v: isinstance(v, (bool, np.bool_))  # noqa: E731
    is_num = lambda v: isinstance(v, (int, float, complex, np.number)) and not is_bool(v)  # noqa: E731
    if not isinstance(labels, (Index, np.ndarray)) and X.is_list_like(labels) and \
            any(is_bool(v) for v in labs) and any(is_num(v) for v in labs) and \
            all(is_bool(v) or is_num(v) for v in labs) and \
            not any(type(v) is int and not -2 ** 63 <= v < 2 ** 64 for v in labs):
        # (pandas makes a list a numpy array first: bools among numbers are numbers there, 1.0, 1 or 1+0j; an int
        # beyond int64 and uint64 makes it an object array, where they stay bools)
        to = complex if any(isinstance(v, (complex, np.complexfloating)) for v in labs) else \
            float if any(isinstance(v, (float, np.floating)) for v in labs) else int
        labs = [to(v) if is_bool(v) else v for v in labs]
    # (pandas' _should_compare: a bool target never meets a numeric index; a numeric target meets a bool index only
    # where it repeats labels, through get_indexer_non_unique)
    never = bool(labs) and ((numeric and all(is_bool(v) for v in labs)) or
                            (unique and d == "bool" and all(is_num(v) for v in labs)))
    look_up = index._pd_positions if isinstance(index, DatetimeIndex) else index._pd_lookup
    gone = set()
    missing = []
    def find(look, check):
        if (check and never) or (d != "object" and d is not DT and is_missing(look) and
                                 not isinstance(look, (float, np.floating))):
            # (a None or NaT label in an index that isn't object: never there)
            return None
        try:
            p = look_up(look)
        except (KeyError, TypeError):
            return None
        return p if isinstance(p, list) else [p]

    for lab in labs:
        look = NaT if as_dt and is_missing(lab) else float("nan") if as_str and is_missing(lab) else lab
        p = find(look, True)
        if p is None:
            missing.append(lab)
        if not unique:
            # (a repeated axis drops by isin of the labels as given; only the check for missing ones takes them as an Index)
            # (isin: a str index's missing values match any missing label; a datetime index's NaT any missing label
            # among labels that infer as times)
            na = float("nan") if d is STR else NaT if d is DT and as_dt else None
            p = find(na if na is not None and is_missing(lab) else lab, False)
        if p is not None:
            gone.update(p)
    if missing and errors != "ignore":
        if not unique:
            # (pandas' non-unique axis: all the labels, as numpy shows an object array)
            raise KeyError("%s not found in axis" % _object_array_str(labs))
        raise KeyError("%r not found in axis" % (missing,))
    return [i for i in range(len(index)) if i not in gone]


def _equivalent(a, b):
    # (pandas' array_equivalent_object: equal values, None matching NaN, NaT only NaT)
    from ._pd_dtypes import is_missing
    from ._pd_datetime import NaT
    for x, y in zip(a, b):
        if is_missing(x) or is_missing(y):
            if not (is_missing(x) and is_missing(y)) or ((x is NaT) != (y is NaT)):
                return False
            continue
        try:
            if not (x == y):
                return False
        except Exception:
            return False
    return True


def _object_array_str(values):
    # (str() of a numpy object array: the values' reprs, wrapped at 75 characters)
    lines, line = [], "["
    for i, v in enumerate(values):
        w = repr(v)
        sep = "" if line in ("[", " ") else " "
        limit = 74 if i == len(values) - 1 else 75
        if sep and len(line) + 1 + len(w) > limit:
            lines.append(line)
            line = " " + w
        else:
            line += sep + w
    return "\n".join(lines + [line + "]"])


def kept_index(index, positions):
    """The index at positions (increasing) after a drop: a RangeIndex keeps
    the rows it keeps as a slice of its range where they are one (pandas'
    delete, Python's range slicing: range(6) without 1, 3 and 5 is range(0, 6, 2)),
    else as a take."""
    from ._pd_index import RangeIndex
    if isinstance(index, RangeIndex):
        r = range(index.start, index.stop, index.step)
        s = None
        if not positions:
            s = r[0:0]
        elif len(positions) == 1:
            s = r[positions[0]:positions[0] + 1]
        else:
            d = positions[1] - positions[0]
            if all(positions[i + 1] - positions[i] == d for i in range(len(positions) - 1)):
                # (pandas' maybe_indices_to_slice: the slice runs one step past the last row kept)
                s = r[positions[0]:positions[-1] + d:d]
        if s is not None:
            return RangeIndex(s.start, s.stop, s.step, name=index.name)
    return index._pd_take(positions)


def count_values(col, dropna):
    """Each distinct value's first position and count, in order of first
    appearance; the missing values counted as one (where dropna is False)."""
    raw = col._pd_values if col.is_list else col._pd_values.tolist()
    missing = col.isna().tolist()
    first, counts, slot = [], [], {}
    na_slot = None
    for i, (v, m) in enumerate(zip(raw, missing)):
        if m:
            if dropna:
                continue
            if na_slot is None:
                na_slot = len(first)
                first.append(i)
                counts.append(0)
            counts[na_slot] += 1
            continue
        k = slot.get(v)
        if k is None:
            k = slot[v] = len(first)
            first.append(i)
            counts.append(0)
        counts[k] += 1
    return first, counts
