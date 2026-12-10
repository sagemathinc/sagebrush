"""rank: Series.rank, DataFrame.rank and the groupby ranks, as pandas 3.1.0
computes them, ported from pandas/_libs/algos.pyx (rank_1d, rank_2d,
rank_sorted_1d) and pandas/_libs/groupby.pyx (group_rank), BSD-3-Clause
(see _pd_license.py and NOTICE.md):

- the rows are ordered as pandas' np.lexsort orders them: stably by value
  (a missing value filled with the lowest or highest one), then by
  missingness (missing last when they rank highest: ascending without
  na_option='top', or descending with it), then by group; descending is
  that order reversed;
- one pass over that order gives each run of equal values its ranks:
  'average' the mean of the positions (in float64), 'min' and 'max' the
  first and last, 'first' the positions in row order (reversed runs when
  descending), 'dense' the run's number; missing values are NaN with
  na_option='keep', else a run of their own;
- pct divides by the group's count of values ranked (with 'dense', its
  count of distinct values, a run of missing ones not counted with 'keep');
- the result is float64 with the input's labels.

A frame ranks its values as pandas' .values holds them: of one dtype, or
the columns' common one (an integer column among floats ranks as float64,
so integers beyond 2**53 can tie), or Python objects (where an int next to
a str in a row raises TypeError with axis=1, as pandas' sort does). A
category column is refused.
"""

import numpy as np

from ._pd_column import Column
from ._pd_dtypes import STR, INTS, FLOATS, checknull
from ._pd_datetime import DT, NAT_INT
from ._pd_combine import truth

__all__ = ["axis_number", "check_na_option", "is_numeric", "rank_column", "rank_frame", "rank_groups"]

_AVERAGE, _MIN, _MAX, _FIRST, _DENSE, _FIRST_DESCENDING = range(6)
# (pandas' tiebreakers dict: an unknown method is its KeyError)
_TIEBREAKERS = {"average": _AVERAGE, "min": _MIN, "max": _MAX, "first": _FIRST, "dense": _DENSE}


# (pandas' _AXIS_TO_AXIS_NUMBER: _get_axis_number looks the axis up, so an unhashable one is the dict's TypeError)
_AXES = {"Series": {0: 0, "index": 0, "rows": 0},
         "DataFrame": {0: 0, "index": 0, "rows": 0, 1: 1, "columns": 1}}


def axis_number(axis, owner):
    """axis as pandas' _get_axis_number reads it for a Series or DataFrame."""
    try:
        hash(axis)
    except TypeError:
        n = _tp_name(axis)
        raise TypeError("cannot use '%s' as a dict key (unhashable type: '%s')" % (n, n)) from None
    try:
        return _AXES[owner][axis]
    except KeyError:
        raise ValueError("No axis named %s for object type %s" % (axis, owner)) from None


def check_na_option(na_option):
    if na_option not in {"keep", "top", "bottom"}:
        raise ValueError("na_option must be one of 'keep', 'top', or 'bottom'")


def is_numeric(col):
    """pandas' is_numeric_dtype: the integers, floats and bool."""
    return col.dtype in INTS or col.dtype in FLOATS or col.dtype == "bool"


def _refuse_category(col, owner):
    from . import _pd_category as CT
    if isinstance(col, CT.CatColumn):
        raise CT.refuse("%s of a category column" % owner)


class _Infinity(object):
    """pandas' Infinity (algos.pyx): an object column's fill for missing
    values ranked highest."""

    __slots__ = ()

    def __lt__(self, other):
        return False

    def __le__(self, other):
        return isinstance(other, _Infinity)

    def __eq__(self, other):
        return isinstance(other, _Infinity)

    def __ne__(self, other):
        return not isinstance(other, _Infinity)

    def __gt__(self, other):
        return not isinstance(other, _Infinity) and not checknull(other)

    def __ge__(self, other):
        return not checknull(other)

    __hash__ = object.__hash__


class _NegInfinity(object):
    """pandas' NegInfinity: the fill for missing values ranked lowest."""

    __slots__ = ()

    def __lt__(self, other):
        return not isinstance(other, _NegInfinity) and not checknull(other)

    def __le__(self, other):
        return not checknull(other)

    def __eq__(self, other):
        return isinstance(other, _NegInfinity)

    def __ne__(self, other):
        return not isinstance(other, _NegInfinity)

    def __gt__(self, other):
        return False

    def __ge__(self, other):
        return isinstance(other, _NegInfinity)

    __hash__ = object.__hash__


# --- numpy's stable argsort of objects ------------------------------------------
# np.lexsort sorts an object key with numpy's generic timsort (numpy/_core/src/npysort/timsort_generic.cpp,
# npy_atimsort; BSD-3-Clause, see NOTICE.md) and OBJECT_compare (Python's < then >; after a comparison raises, every
# later one is 0 and the error is raised at the end). Ported step by step, so values whose comparisons aren't a total
# order land where numpy puts them, and of an int and a str the error names them in numpy's order.

class _ObjectCompare(object):
    __slots__ = ("v", "err")

    def __init__(self, values):
        self.v = values
        self.err = None

    def __call__(self, a, b):
        if self.err is not None:
            return 0
        x, y = self.v[a], self.v[b]
        try:
            if x < y:
                return -1
        except Exception as e:
            self.err = e
            return 0
        try:
            if x > y:
                return 1
        except Exception as e:
            self.err = e
        return 0


def _min_run(num):
    r = 0
    while 16 < num:
        r |= num & 1
        num >>= 1
    return num + r


def _count_run(t, l, num, minrun, cmp):
    if num - l == 1:
        return 1
    pl = l
    pi = pl + 1
    if cmp(t[pl], t[pl + 1]) <= 0:
        while pi < num - 1 and cmp(t[pi], t[pi + 1]) <= 0:
            pi += 1
    else:
        while pi < num - 1 and cmp(t[pi + 1], t[pi]) < 0:
            pi += 1
        t[pl:pi + 1] = t[pl:pi + 1][::-1]
    pi += 1
    sz = pi - pl
    if sz < minrun:
        sz = minrun if l + minrun < num else num - l
        pr = pl + sz
        while pi < pr:
            vi = t[pi]
            pj = pi
            while pl < pj and cmp(vi, t[pj - 1]) < 0:
                t[pj] = t[pj - 1]
                pj -= 1
            t[pj] = vi
            pi += 1
    return sz


def _gallop_right(t, base, size, key, cmp):
    if cmp(key, t[base]) < 0:
        return 0
    last_ofs, ofs = 0, 1
    while True:
        if size <= ofs:
            ofs = size
            break
        if cmp(key, t[base + ofs]) < 0:
            break
        last_ofs = ofs
        ofs = (ofs << 1) + 1
    while last_ofs + 1 < ofs:
        m = last_ofs + ((ofs - last_ofs) >> 1)
        if cmp(key, t[base + m]) < 0:
            ofs = m
        else:
            last_ofs = m
    return ofs


def _gallop_left(t, base, size, key, cmp):
    if cmp(t[base + size - 1], key) < 0:
        return size
    last_ofs, ofs = 0, 1
    while True:
        if size <= ofs:
            ofs = size
            break
        if cmp(t[base + size - ofs - 1], key) < 0:
            break
        last_ofs = ofs
        ofs = (ofs << 1) + 1
    lo, hi = size - ofs - 1, size - last_ofs - 1
    while lo + 1 < hi:
        m = lo + ((hi - lo) >> 1)
        if cmp(t[base + m], key) < 0:
            lo = m
        else:
            hi = m
    return hi


def _merge_left(t, p1, l1, p2, l2, cmp):
    end = p2 + l2
    buf = t[p1:p1 + l1]
    p3 = 0
    t[p1] = t[p2]
    p1 += 1
    p2 += 1
    while p1 < p2 and p2 < end:
        if cmp(t[p2], buf[p3]) < 0:
            t[p1] = t[p2]
            p2 += 1
        else:
            t[p1] = buf[p3]
            p3 += 1
        p1 += 1
    if p1 != p2:
        t[p1:p2] = buf[p3:p3 + (p2 - p1)]


def _merge_right(t, p1, l1, p2, l2, cmp):
    start = p1 - 1
    buf = t[p2:p2 + l2]
    p1 += l1 - 1
    p2 += l2 - 1
    p3 = l2 - 1
    t[p2] = t[p1]
    p2 -= 1
    p1 -= 1
    while p1 < p2 and start < p1:
        if cmp(buf[p3], t[p1]) < 0:
            t[p2] = t[p1]
            p1 -= 1
        else:
            t[p2] = buf[p3]
            p3 -= 1
        p2 -= 1
    if p1 != p2:
        ofs = p2 - start
        t[start + 1:start + 1 + ofs] = buf[p3 - ofs + 1:p3 + 1]


def _merge_at(t, stack, at, cmp):
    s1, l1 = stack[at]
    s2, l2 = stack[at + 1]
    k = _gallop_right(t, s1, l1, t[s2], cmp)
    if l1 == k:
        return
    p1 = s1 + k
    l1 -= k
    l2 = _gallop_left(t, s2, l2, t[s2 - 1], cmp)
    if l2 < l1:
        _merge_right(t, p1, l1, s2, l2, cmp)
    else:
        _merge_left(t, p1, l1, s2, l2, cmp)


def _try_collapse(t, stack, cmp):
    while 1 < len(stack):
        top = len(stack)
        b, c = stack[top - 2][1], stack[top - 1][1]
        if (2 < top and stack[top - 3][1] <= b + c) or (3 < top and stack[top - 4][1] <= stack[top - 3][1] + b):
            if stack[top - 3][1] <= c:
                _merge_at(t, stack, top - 3, cmp)
                stack[top - 3][1] += b
                stack[top - 2] = stack[top - 1]
            else:
                _merge_at(t, stack, top - 2, cmp)
                stack[top - 2][1] += c
            stack.pop()
        elif b <= c:
            _merge_at(t, stack, top - 2, cmp)
            stack[top - 2][1] += c
            stack.pop()
        else:
            break


def _force_collapse(t, stack, cmp):
    while 2 < len(stack):
        top = len(stack)
        if stack[top - 3][1] <= stack[top - 1][1]:
            _merge_at(t, stack, top - 3, cmp)
            stack[top - 3][1] += stack[top - 2][1]
            stack[top - 2] = stack[top - 1]
        else:
            _merge_at(t, stack, top - 2, cmp)
            stack[top - 2][1] += stack[top - 1][1]
        stack.pop()
    if 1 < len(stack):
        _merge_at(t, stack, len(stack) - 2, cmp)


def object_argsort(values):
    """numpy's stable argsort of an object array (npy_atimsort with
    OBJECT_compare): the positions in order; a comparison's error raised
    once the sort ends, as numpy raises it."""
    num = len(values)
    t = list(range(num))
    cmp = _ObjectCompare(values)
    minrun = _min_run(num)
    stack = []
    lo = 0
    while lo < num:
        n = _count_run(t, lo, num, minrun, cmp)
        stack.append([lo, n])
        _try_collapse(t, stack, cmp)
        lo += n
    _force_collapse(t, stack, cmp)
    if cmp.err is not None:
        raise cmp.err
    return t


def _values(col, as_float=False):
    """The column's values as rank_1d reads them (Python values) and which
    are missing; as_float: an integer column taken into a float block (a
    frame's common dtype)."""
    v = col._pd_values
    d = col.dtype
    if d in FLOATS:
        vals = v.tolist()
        return vals, [x != x for x in vals], True
    if d in INTS or d == "bool":
        vals = v.tolist()
        if as_float:
            vals = [float(x) for x in vals]
        return vals, [False] * len(vals), False
    if d is DT:
        vals = v.tolist()
        return vals, [x == NAT_INT for x in vals], True
    vals = list(v)
    return vals, [checknull(x) for x in vals], True


def _kind(col):
    # (numbers and times: missing values filled with an infinity; str and object values with pandas' Infinity)
    if col.dtype == STR:
        return "str"
    return "object" if col.dtype == "object" else "number"


def _object_values(col):
    """The column's values as pandas' .values of a frame of mixed dtypes
    holds them (Python ints, floats and bools, Timestamps, str), and which
    are missing."""
    vals = col.tolist()
    return vals, [checknull(x) for x in vals]


def _flags(method, ascending, pct, na_option=None, group=False):
    # (rank_1d's bint arguments read first, as Cython converts them on the call; then its tiebreakers lookup.
    # group_rank also types ties_method and na_option as str: exactly a str, or None, else Cython's TypeError)
    up = truth(ascending)
    pct = truth(pct)
    if group:
        for name, v in (("ties_method", method), ("na_option", na_option)):
            if v is not None and type(v) is not str:
                raise TypeError("Argument '%s' has incorrect type (expected str, got %s)"
                                % (name, _tp_name(v)))
    tie = _TIEBREAKERS[method]
    if tie == _FIRST and not up:
        tie = _FIRST_DESCENDING
    return up, pct, tie


def _tp_name(v):
    # (the type's tp_name, as Cython's ArgTypeTest and a dict's unhashable key print it: numpy's scalar and array
    # types with their module, numpy.str_; builtin and Python-defined ones bare)
    t = type(v).__name__
    return "numpy." + t if isinstance(v, (np.generic, np.ndarray)) else t


def _order(vals, mask, labels, kind, up, na_option):
    """pandas' lexsort indexer: stable by value (missing values filled),
    then by missingness, then by label; reversed when descending. kind:
    'number' (numbers and times, filled with an infinity), 'str' or
    'object' (filled with pandas' Infinity or NegInfinity; objects sorted
    as numpy sorts them)."""
    n = len(vals)
    highest = up ^ (na_option == "top")
    if kind == "number":
        fill = float("inf") if highest else float("-inf")
    else:
        fill = _Infinity() if highest else _NegInfinity()
    masked = [fill if m else x for x, m in zip(vals, mask)] if any(mask) else vals
    if kind == "object":
        idx = object_argsort(masked)
    else:
        idx = sorted(range(n), key=masked.__getitem__)
    if any(mask):
        if highest:
            idx.sort(key=mask.__getitem__)
        else:
            idx.sort(key=lambda i: not mask[i])
    if labels is not None:
        idx.sort(key=labels.__getitem__)
    if not up:
        idx.reverse()
    return idx, masked


def _rank_sorted(idx, masked, mask, labels, tie, keep_na, pct):
    """pandas' rank_sorted_1d over the order idx: the ranks (float64 list)."""
    n = len(idx)
    out = [0.0] * n
    grp_sizes = [1] * n
    dups = sum_ranks = 0
    grp_start = 0
    grp_vals_seen = 1
    grp_na_count = 0
    nan = float("nan")
    for i in range(n):
        at_end = i == n - 1
        a = idx[i]
        dups += 1
        sum_ranks += i - grp_start + 1
        b = None if at_end else idx[i + 1]
        next_val_diff = at_end or (masked[a] != masked[b])
        group_changed = at_end or (labels is not None and labels[a] != labels[b])
        mask_diff = (not at_end) and (mask[a] != mask[b])
        if next_val_diff or group_changed or mask_diff:
            run = idx[i - dups + 1:i + 1]
            if keep_na and mask[a]:
                grp_na_count = dups
                for j in run:
                    out[j] = nan
            elif tie == _AVERAGE:
                r = sum_ranks / float(dups)
                for j in run:
                    out[j] = r
            elif tie == _MIN:
                r = float(i - grp_start - dups + 2)
                for j in run:
                    out[j] = r
            elif tie == _MAX:
                r = float(i - grp_start + 1)
                for j in run:
                    out[j] = r
            elif tie == _FIRST:
                for k in range(i - dups + 1, i + 1):
                    out[idx[k]] = float(k + 1 - grp_start)
            elif tie == _FIRST_DESCENDING:
                for k in range(i - dups + 1, i + 1):
                    out[idx[k]] = float(2 * i - k - dups + 2 - grp_start)
            else:
                r = float(grp_vals_seen)
                for j in run:
                    out[j] = r
            if not group_changed and (next_val_diff or mask_diff):
                dups = sum_ranks = 0
                grp_vals_seen += 1
            if group_changed:
                if tie != _DENSE:
                    size = i - grp_start + 1 - grp_na_count
                else:
                    size = grp_vals_seen - (grp_na_count > 0)
                for k in range(grp_start, i + 1):
                    grp_sizes[idx[k]] = size
                dups = sum_ranks = 0
                grp_na_count = 0
                grp_start = i + 1
                grp_vals_seen = 1
    if pct:
        for i in range(n):
            if grp_sizes[i] != 0:
                out[i] = out[i] / grp_sizes[i]
    return out


def _rank_values(vals, mask, kind, labels, flags, na_option):
    up, pct, tie = flags
    idx, masked = _order(vals, mask, labels, kind, up, na_option)
    return _rank_sorted(idx, masked, mask, labels, tie, na_option == "keep", pct)


def _float_column(out):
    return Column("float64", np.array(out, dtype=np.float64) if out else np.array([], dtype=np.float64))


def rank_column(col, method, ascending, na_option, pct, owner):
    """A Series' ranks (pandas' rank_1d), a float64 Column."""
    _refuse_category(col, owner)
    flags = _flags(method, ascending, pct)
    vals, mask, _ = _values(col)
    return _float_column(_rank_values(vals, mask, _kind(col), None, flags, na_option))


def rank_frame(cols, axis, method, ascending, na_option, pct, owner):
    """A frame's ranks down its columns (axis 0) or along its rows (axis 1),
    as pandas' rank_2d ranks .values: float64 Columns."""
    from ._pd_frame import _common_dtype
    for c in cols:
        _refuse_category(c, owner)
    flags = _flags(method, ascending, pct)
    d = _common_dtype(cols)
    n = len(cols[0]) if cols else 0
    if d in INTS or d in FLOATS or d == "bool" or d is DT:
        per = [_values(c, as_float=d in FLOATS)[:2] for c in cols]
        kind = "number"
    else:
        # (a frame of str columns only is an object block too, sorted as objects)
        per = [_object_values(c) for c in cols]
        kind = "object"
    if axis == 0:
        return [_float_column(_rank_values(v, m, kind, None, flags, na_option)) for v, m in per]
    rows = [_rank_values([v[i] for v, _ in per], [m[i] for _, m in per], kind, None, flags, na_option)
            for i in range(n)]
    return [_float_column([r[j] for r in rows]) for j in range(len(cols))]


def rank_groups(col, groups, method, ascending, na_option, pct, owner):
    """A column's ranks within each group (pandas' group_rank: rank_1d
    with the rows' group numbers), NaN where the row's key was dropped."""
    _refuse_category(col, owner)
    n = len(col)
    labels = [-1] * n
    for g, p in enumerate(groups.positions):
        for i in p:
            labels[i] = g
    flags = _flags(method, ascending, pct, na_option, group=True)
    vals, mask, _ = _values(col)
    out = _rank_values(vals, mask, _kind(col), labels, flags, na_option)
    nan = float("nan")
    return _float_column([nan if labels[i] < 0 else out[i] for i in range(n)])
