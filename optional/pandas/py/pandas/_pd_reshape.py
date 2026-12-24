"""fillna and rename's helpers: one column's missing values
filled, and an axis' labels mapped."""

import numpy as np

from ._pd_column import Column, column_from
from ._pd_dtypes import FLOATS, INTS, STR, is_missing
from ._pd_datetime import DT, NaT, as_us, is_time

__all__ = ["fill_binop", "fill_column", "fill_mapped", "fill_positions", "relabel", "hashable", "NO_VALUE"]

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


def fill_inplace(inplace):
    """fillna's inplace: pandas 3.1 deprecates it nowhere, and gives the
    object back."""
    from .errors import _INPLACE
    if inplace is _INPLACE:
        return False
    if not isinstance(inplace, bool):
        raise ValueError('For argument "inplace" expected type bool, received type %s.' % type(inplace).__name__)
    return inplace


def check_filled(cols, filled, value):
    """In place a column keeps its dtype: a value that doesn't fit it is
    pandas' TypeError."""
    for c, f in zip(cols, filled):
        if c.dtype != f.dtype:
            if c.dtype is STR:
                from ._pd_column import _invalid
                raise _invalid(value, STR)
            raise TypeError("Invalid value '%s' for dtype '%s'" % (value, c.dtype))


def fill_column(col, value, inplace=False):
    """col with its missing values replaced by value (a new column; see
    fill_positions): None fills an object column alone, and a str column's
    missing values stay for a missing value. inplace: a numpy scalar stays
    one in an object column (np.int8's sum wraps), as pandas'."""
    d = col.dtype
    if value is None and d != "object" or d is STR and is_missing(value):
        return col.copy()
    kind = type(value).__name__
    if isinstance(value, np.generic):
        if d == "float32" and isinstance(value, (np.integer, np.floating)) and value == value and float(np.float32(value)) != float(value) and col.isna().any():
            # (a numpy number that float32 can't hold, a float64 0.1 too: the column float64)
            _incompatible(value, d)
            col = Column("float64", col._pd_values.astype("float64"))
        if not (inplace and d == "object" or d is STR and isinstance(value, str)):
            value = value.item()
    return fill_positions(col, dict((p, value) for p, m in enumerate(col.isna().tolist()) if m), kind)


def _all_times(strings):
    """The times a dict's strings name (NaT for a missing one), or None
    where one names no time: pandas then keeps the strings."""
    from ._pd_datetime import _parse, DateParseError
    out, refused = [], None
    for v in strings:
        try:
            out.append(NaT if is_missing(v) else _parse(v))
        except DateParseError:
            return None
        except NotImplementedError as e:
            refused = e
    if refused is not None:
        raise refused
    return out


def fill_mapped(col, index, mapping, inplace=False):
    """col (of a Series with this index) with its missing values replaced
    by a dict's: pandas makes the dict a Series, its values one dtype,
    aligned on the index (an int beside a label without a value a float, a
    missing one NaN; True is not 1), and fills from it. The dtype is col's
    where that Series fits it, else a wider float or object, with pandas
    3.1's Pandas4Warning. inplace: a Series' own fill, a TypeError where the
    dtype changes."""
    from . import _pd_category as CT
    from ._pd_series import Series
    if isinstance(col, CT.CatColumn):
        raise CT.refuse("filling a category column (fillna, fill_value)")
    at = [p for p, m in enumerate(col.isna().tolist()) if m]
    if not at or not mapping:
        return col.copy()
    src = Series(mapping, index=index)._pd_col
    if src.dtype == "object" and any(v is NaT for v in mapping.values()) and all(is_missing(v) for v in mapping.values()):
        # (pandas' Series of NaT is of times)
        src = column_from([NaT] * len(src), DT)
    fills = src.take(at)
    d, s = col.dtype, src.dtype
    texts = lambda v: isinstance(v, str) or v is None or isinstance(v, float) and v != v
    if isinstance(src, CT.CatColumn):
        raise CT.refuse("filling with a category column")
    out, vals, warn = None, fills.tolist(), False
    if d is DT and (s is STR or s == "object" and all(map(texts, src.tolist())) and any(isinstance(v, str) for v in src.tolist())):
        times = _all_times(src.tolist())
        if times is not None:
            return fill_positions(col, dict((p, times[p]) for p in at if times[p] is not NaT))
    if any(type(v) is np.str_ for v in mapping.values()):
        # (a NumPy string stays one, as pandas' Series of the dict holds it)
        given = list(mapping.values())
        ranks = Series(dict((k, i) for i, k in enumerate(mapping)), index=index)._pd_col.take(at).tolist()
        vals = [given[int(r)] if r == r and type(given[int(r)]) is np.str_ else v for r, v in zip(ranks, vals)]
    if d in ("float64", "float32") and (s in INTS or s in FLOATS):
        x = src._pd_values
        if d == "float32":
            y = x.astype("float32").astype("float64")
            warn = not bool(((y == x) | (x != x)).all())
        w = "float64" if warn else d
        v = col._pd_values.astype(w)
        v[at] = fills._pd_values.astype(w)
        out = Column(w, v)
    elif d is STR and (s is STR or s == "object" and all(map(texts, src.tolist()))) or d is DT and s is DT:
        out = fill_positions(col, dict((p, v) for p, v in zip(at, vals) if not is_missing(v)))
    else:
        warn = d != "object"
        if d is STR and s == "object" and all(map(texts, vals)):
            out = fill_positions(col, dict((p, v) for p, v in zip(at, vals) if not is_missing(v)))
        else:
            new = col.tolist()
            for p, v in zip(at, vals):
                new[p] = v
            out = column_from(new, "object")
    if warn:
        _incompatible(fills, "str" if d is STR else d, "StringArray" if s is STR else "DatetimeArray" if s is DT else "ndarray")
    if inplace and d == "float32" and out.dtype == "float64" and bool(
            ((fills._pd_values.astype("float32") == fills._pd_values) | (fills._pd_values != fills._pd_values)).all()):
        # (the values set alone do fit)
        out = Column(d, out._pd_values.astype(d))
    if inplace and out.dtype != d:
        if d is STR:
            from ._pd_column import _invalid
            raise _invalid(vals, STR)
        raise TypeError("Invalid value '%s' for dtype '%s'" % (np.array(vals, dtype=object) if fills.dtype not in INTS and
                                                               fills.dtype not in FLOATS else fills._pd_values, d))
    return out


def fill_binop(left, right, value):
    """left and right (aligned columns) with value where one is missing and
    the other isn't, as pandas' fill_binop sets it, numpy's setitem into the
    column's array: into a float column a bool, number or string becomes
    float(value) (False 0.0; 'x' and complex Python's float errors), with
    no fillna warning; otherwise as fill_positions."""
    lm, rm = left.isna().tolist(), right.isna().tolist()
    return (_fill_set(left, [p for p, (a, b) in enumerate(zip(lm, rm)) if a and not b], value),
            _fill_set(right, [p for p, (a, b) in enumerate(zip(lm, rm)) if b and not a], value))


def _fill_set(col, positions, value):
    from . import _pd_category as CT
    if positions and not isinstance(col, CT.CatColumn) and col.dtype in ("float64", "float32") and \
            isinstance(value, (bool, int, float, str, complex, np.bool_, np.integer, np.floating)):
        x = float(value)
        v = col._pd_values.copy()
        for p in positions:
            v[p] = x
        return Column(col.dtype, v)
    if positions and col.dtype is STR:
        # (pandas' str array's setitem: a string, or a missing value that stays missing; else its TypeError)
        if is_missing(value):
            return col.copy()
        if not isinstance(value, str):
            from ._pd_column import _invalid
            raise _invalid(value, STR)
    return fill_positions(col, dict((p, value) for p in positions))


def fill_positions(col, fills, kind=None):
    """col with the values `fills` (position -> value) set, as a new
    column: the dtype kept where every value fits it, else object (with
    pandas 3.1's Pandas4Warning for the first value that doesn't fit, by its
    type's name or kind)."""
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
        if not all(is_time(v) for v in vals):
            raise NotImplementedError("pandas: fillna of a datetime64[us] column with a value that isn't a time is not in Sagebrush's pandas 0.x subset")
        v = col._pd_values.copy()
        for p, x in fills.items():
            v[p] = as_us(x)
        return Column(DT, v)
    if d != "object":
        bad = [v for v in vals if not ((d in ("float64", "float32") and _number(v)) or (d is STR and isinstance(v, str)))]
        _incompatible(bad[0], "str" if d is STR else d, kind)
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
