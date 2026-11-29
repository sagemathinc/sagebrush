"""fillna and rename's helpers: one column's missing values
filled, and an axis' labels mapped."""

import numpy as np

from ._pd_column import Column
from ._pd_dtypes import STR
from ._pd_datetime import DT, as_us, is_time

__all__ = ["fill_column", "fill_mapped", "fill_positions", "relabel", "hashable", "NO_VALUE"]

# (fillna's value when none is given: pandas' own message then)
NO_VALUE = object()


def _number(v):
    return isinstance(v, (int, float, np.integer, np.floating)) and not isinstance(v, (bool, np.bool_))


def _incompatible(value, dtype, kind=None):
    import warnings
    from .errors import Pandas4Warning
    warnings.warn("'%s' is not supported as a fill value for %s dtype. In a future version, calling fillna with an "
                  "incompatible value will raise. Explicitly cast to a common dtype before filling." % (kind or type(value).__name__, dtype),
                  Pandas4Warning, stacklevel=5)


def fill_column(col, value):
    """col with its missing values replaced by value (a new column); value
    None leaves them (see fill_positions)."""
    if value is None:
        return col.copy()
    return fill_positions(col, dict((p, value) for p, m in enumerate(col.isna().tolist()) if m))


def fill_mapped(col, labels, mapping):
    """col with each missing value whose label is in mapping replaced by the
    mapped value (a Series' fillna with a dict)."""
    if col.dtype is DT:
        got = _mapped_times(col, labels, mapping)
        if got is not None:
            return got
    fills = {}
    for p, (lab, m) in enumerate(zip(labels, col.isna().tolist())):
        if m and hashable(lab) and lab in mapping and mapping[lab] is not None:
            fills[p] = mapping[lab]
    return fill_positions(col, fills)


def _mapped_times(col, labels, mapping):
    """A datetime column's fillna with a dict, where pandas' values (the
    dict as a Series, reindexed like the column) aren't times: numbers (a
    float64 array), only None (an object one) or a string that isn't a time
    make the column object, its missing values those of that array, NaN
    where the dict lacks the label, with pandas' Pandas4Warning; None for
    the dicts filled as times (times, NaT, strings read as times, with None
    or NaN among them)."""
    from ._pd_datetime import NaT
    from . import _pd_dtypes as D
    vals = list(mapping.values())
    if not vals:
        return None
    na = col.isna().tolist()
    if any(is_time(v) or v is NaT or isinstance(v, str) for v in vals) and all(is_time(v) or v is NaT or isinstance(v, str) or D.is_missing(v) for v in vals):
        from ._pd_column import dt_fill_value
        if all(dt_fill_value(mapping[lab]) is not None for lab in labels if hashable(lab) and lab in mapping):
            return None
        # (a string that isn't a time among the values the column gets: pandas' array of them (a StringArray
        # of strings alone, else an object ndarray) as they are, the column object)
        kind = "StringArray" if all(isinstance(v, str) or D.is_missing(v) for v in vals) else "ndarray"

        def got(lab):
            if not (hashable(lab) and lab in mapping):
                return float("nan")
            v = mapping[lab]
            return float("nan") if kind == "StringArray" and D.is_missing(v) else v
    elif all(_number(v) for v in vals):
        kind = "ndarray"
        # (integers stay integers (int64) when the dict has every label, so no NaN comes in; else float64)
        ints = all(isinstance(v, (int, np.integer)) for v in vals) and all(hashable(lab) and lab in mapping for lab in labels)
        # (an integer past int64 and uint64: pandas' object array, the values as they are)
        big = any(isinstance(v, int) and not -2 ** 63 <= v < 2 ** 64 for v in vals)

        def got(lab):
            if not (hashable(lab) and lab in mapping):
                return float("nan")
            v = mapping[lab]
            return v if big else int(v) if ints else float(v)
    elif all(v is None for v in vals):
        kind = "ndarray"

        def got(lab):
            return None if hashable(lab) and lab in mapping else float("nan")
    else:
        raise NotImplementedError("pandas: Series.fillna of a datetime column with a dict of mixed values is not in Sagebrush's pandas 0.x subset")
    if not any(na):
        return col.copy()
    _incompatible(None, col.dtype, kind)
    out = col.tolist()
    for p, (lab, m) in enumerate(zip(labels, na)):
        if m:
            out[p] = got(lab)
    return Column("object", out)


def fill_positions(col, fills):
    """col with the values `fills` (position -> value) set, as a new
    column: the dtype kept where every value fits it, else object (with
    pandas 3.1's Pandas4Warning for the first value that doesn't fit)."""
    from . import _pd_category as CT
    if isinstance(col, CT.CatColumn):
        raise CT.refuse("filling a category column (fillna, fill_value)")
    if not fills:
        return col.copy()
    d = col.dtype
    vals = list(fills.values())
    if (d == "float64" or d == "float32") and all(_number(v) for v in vals):
        v = col._pd_values.copy()
        for p, x in fills.items():
            v[p] = float(x)
        return Column(d, v)
    if d is STR and all(isinstance(v, str) for v in vals):
        out = list(col._pd_values)
        for p, x in fills.items():
            out[p] = x
        return Column(STR, out)
    if d is DT:
        # (a time, or a string pandas reads as one ('NaT' and '' as NaT), keeps the dtype; any other value makes
        # the column object, with pandas' Pandas4Warning)
        from ._pd_column import dt_fill_value
        us = {}
        bad = None
        for p, x in fills.items():
            u = dt_fill_value(x)
            if u is None:
                bad = x
                break
            us[p] = u
        if bad is None:
            v = col._pd_values.copy()
            for p, u in us.items():
                v[p] = u
            return Column(DT, v)
        _incompatible(bad, d)
        out = col.tolist()
        for p, x in fills.items():
            out[p] = x
        return Column("object", out)
    if d != "object":
        bad = [v for v in vals if not ((d in ("float64", "float32") and _number(v)) or (d is STR and isinstance(v, str)))]
        _incompatible(bad[0], "str" if d is STR else d)
    out = col.tolist()
    for p, x in fills.items():
        out[p] = x
    return Column("object", out)


def relabel(index, mapper, errors, owner):
    """index's labels through mapper (a dict: labels it doesn't have kept;
    or a function of each label), as a new Index with the same name."""
    from ._pd_index import Index
    labels = index.tolist()
    if isinstance(mapper, dict):
        if errors == "raise":
            missing = [k for k in mapper if k not in labels]
            if missing:
                raise KeyError("%r not found in axis" % (missing,))
        new = [mapper.get(lab, lab) if hashable(lab) else lab for lab in labels]
    elif callable(mapper):
        new = [mapper(lab) for lab in labels]
    else:
        raise NotImplementedError("pandas.%s with a %s mapper is not in Sagebrush's pandas 0.x subset" % (owner, type(mapper).__name__))
    return Index(new, name=index.name)


def hashable(v):
    try:
        hash(v)
    except TypeError:
        return False
    return True
