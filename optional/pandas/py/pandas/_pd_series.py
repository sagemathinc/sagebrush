"""Series (plan-pandas-m1-r1 §0, §2; r7 §C).

A Series is one column (_pd_column), an Index and a name.  Everything
derived from a Series is an eager copy (Copy-on-Write, r7 §C3).
"""

from datetime import date, datetime

import numpy as np

from ._pd_errors import unsupported_name, hint, NotInSagebrushYet, context
from ._pd_column import Column, column_from, set_values, check_hold, astype_column, refuse_complex_column, enlarge_column, enlarge_empty, enlarge_warn
from ._pd_dtypes import STR, INTS, FLOATS, infer, is_missing, refuse_complex, resolve_dtype, listed, unzero
from ._pd_datetime import DT, NaT, FIELDS, Timestamp
from .errors import _INPLACE, inplace_given
from ._pd_index import Index, RangeIndex, DatetimeIndex, default_index, ensure_index, appended, reindexer, join_positions, positions_of, same_labels, \
    unique_labels, all_tuples, inferred_index, NAT_STRINGS
from . import _pd_indexing as X
from . import _pd_reduce as R
from . import _pd_repr
from . import _pd_sort as S
from . import _pd_reshape as RS
from . import _pd_combine as CB
from . import _pd_info as INF
from . import _pd_stats as ST

__all__ = ["Series"]


def _unsupported(what):
    return NotImplementedError("pandas.%s is not in Sagebrush's pandas 0.x subset" % what)


def _length_error(nvals, nindex):
    return ValueError("Length of values (%d) does not match length of index (%d)" % (nvals, nindex))


def _is_scalar(v):
    return X.is_scalar_key(v) and not isinstance(v, (Index, Series))


def _array_op_values(col, values, n):
    """A range's or a tuple's values against a column, as the column's array
    compares with them: numpy's broadcasting for numbers and bools (one value
    broadcasts; a Series of one value against more is pandas' length error),
    else equal lengths, with the str and datetime arrays' own messages."""
    m = len(values)
    if col.dtype is STR:
        if m != n:
            raise ValueError("Lengths of operands do not match: %d != %d" % (n, m))
    elif col.dtype is DT:
        if m != n:
            raise ValueError("Lengths must match")
    elif m != n:
        if m == 1:
            values = values * n
        elif n == 1:
            raise ValueError("Length of values (%d) does not match length of index (1)" % m)
        else:
            raise ValueError("operands could not be broadcast together with shapes (%d,) (%d,) " % (n, m))
    return column_from(values) if values else Column("object", [])


def _flex_args(name, level, axis):
    # (a named arithmetic method's level and axis: level= needs a MultiIndex; axis as pandas' _get_axis_number
    # takes it, None too)
    if level is not None:
        raise _unsupported("Series.%s(level=, axis=)" % name)
    if axis is None:
        return
    try:
        hash(axis)
    except TypeError:
        t = type(axis).__name__
        raise TypeError("cannot use '%s' as a dict key (unhashable type: '%s')" % (t, t))
    if axis not in (0, "index", "rows"):
        raise ValueError("No axis named %s for object type Series" % (axis,))


def _compare_values(values, n, broadcast):
    # (a list-like compared by an operator: its length must be the Series', with pandas' message, or numpy's
    # broadcast message for a range)
    m = len(values)
    if m != n:
        if broadcast:
            raise ValueError("operands could not be broadcast together with shapes (%d,) (%d,) " % (n, m))
        raise ValueError("Lengths must match to compare", (n,), (m,))
    if isinstance(values, Index):
        values = values.tolist()
    return column_from(list(values))


_HINT = hint("pandas.Series")

# (a target label that finds nothing, whatever the index holds)
_NOWHERE = object()
# (the strings pandas reads as NaT when it reads a target's strings as times)
_NAT_STRINGS = ("NaT", "nat", "NAT", "NaN", "nan", "NAN", "")


def _is_times_index(index):
    return not isinstance(index, RangeIndex) and index._pd_column().dtype is DT


def _midnight_us(d):
    from datetime import datetime
    from ._pd_datetime import as_us
    return as_us(datetime(d.year, d.month, d.day))


def _time_key(v):
    # (a time's or a date's microseconds, NAT_INT for NaT)
    from ._pd_datetime import as_us, is_time, NAT_INT
    if v is NaT:
        return NAT_INT
    return as_us(v) if is_time(v) else _midnight_us(v)


def _string_us(v):
    """A target's string read as a time, as pandas reads a list of them:
    its microseconds, NAT_INT for one of pandas' NaT strings, or None
    when it isn't a time (blank, a padded NaT string, a date or time out
    of range, or one the parser rejects that holds a word no string pandas
    reads holds, _never_a_time, and has no digits on both sides of a date
    or time separator; a D/M/YYYY whose day can't be a month is
    read day first, a YYYY/MM/DD as ISO).  Any other string Sagebrush
    doesn't read ("Jan 1 2024", "2024Q1", "12 a.m.", "1hour",
    "today") is its NotImplementedError: pandas may read it, and counting
    it as no time would silently match nothing."""
    import re
    from ._pd_index import _label_us
    from ._pd_datetime import NAT_INT, _subset
    if v in _NAT_STRINGS:
        return NAT_INT
    if not v.strip():
        return None
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", v)
    if m and int(m.group(1)) > 12 and int(m.group(2)) <= 12:
        v = "%s/%s/%s" % (m.group(2), m.group(1), m.group(3))
    m = re.fullmatch(r"(\d{4})/(\d{1,2})/(\d{1,2})", v)
    if m:
        # (YYYY/MM/DD, which pandas reads, as ISO)
        v = "%s-%02d-%02d" % (m.group(1), int(m.group(2)), int(m.group(3)))
    # (a date-like string, digits on both sides of a date or time separator, that the parser fails on refuses
    # whatever its words: pandas reads shapes Sagebrush doesn't, '13/01/2024 12:00' day first say, and counting it
    # as no time would silently match nothing; #15967 Codex round 3)
    dated = re.search(r"\d\s*[/\-:.]\s*\d", v) is not None
    try:
        us = _label_us(v)
    except NotImplementedError:
        if _never_a_time(v) and not dated:
            return None
        raise
    except (TypeError, ValueError):
        # (a string the parser fails on is no time only with a word in _NEVER ('item1', 'x1'), or with no digit
        # ("Jan", "now" and "today" pandas reads) one in _NEVER or _NEVER_ALONE, and never when date-like)
        digit = re.search(r"\d", v) is not None
        if dated or not _never_a_time(v, _NEVER if digit else _NEVER_ALONE):
            raise _subset("reading the time %r (only ISO dates and times, M/D/YYYY and YYYYMMDD are read)" % v[:60])
        return None
    # (a NaT string other than pandas' own, " NaT" say: not a time)
    return None if us == NAT_INT else us


# (words, as runs of letters in any case, that no string pandas 3.1 reads as a time holds, measured on the oracle
# (#15967): each in lower, title and upper case alone, beside digits and inside dates and times in 59 shapes
# ('1{w}', '2024{w}1', '1{w}-24', '2024-01-01 12 {w}', '2024-01-01 12:00 {w}', '12:00 {w}+3', '{w} Jan 1 2024', ...;
# 41119 strings over 241 words) and with no digit beside each word a digit-free date may hold ('{w} jan',
# 'jan, {w}', 'of {w}', ...; 79454 strings), each aligned as Series(s, index=['2024-01-01', w]) and
# Series(s, index=[w, '2024-01-01']) on a DatetimeIndex: none found the date.  A word not here (a month or weekday
# name, 'at', 'of', 'st', 't', 'a', 'p', 'am', 'pm', 'h', 'hour', 'm', 'minute', 's', 'second' and their plurals,
# 'q' of '2024Q1', 'now', 'today', 'utc', 'gmt', 'z', or a word never measured) may be part of a time pandas reads)
_NEVER = frozenset("""abc aest ago akst alpha apple avg b bad banana bar baz bc begin beta bh big blue bm bq bst c cat cdt cest cet
    close col count cst d data date datetime day days delta dog e edt eet eggs elem end error est eve evening f
    false file first foo fy g gamma group hello hi high hr hrs hst i id index inf infinity invalid ist item j jst
    junk k key kind l label last lo low max mdt mean midnight min mins missing mo month months morning ms msk mst n
    na name nan nat next night no none noon note ns null o obj one open other part pdt period prev price pst qs qtr
    quarter r red row run sample sec secs small spam start step sum temp test text this three thur thurs time
    timestamp tomorrow tonight total true tues two type u unit unknown us user v val value w week weekday weekend
    weeks wet world x xyz y year years yes yesterday yr""".split())


# (and the words of pandas' parser that hold no time without a number, measured with the digit-free strings above
# (none with one of them was read): am/pm, an hour, minute or second word, 'q' ('a', 'pm', 'jan a' are no time).
# A month or weekday name, 'today' and 'now' are not here: pandas reads 'Jan', 'today' and 'now' alone, and a
# digit-free string of date words refuses)
_NEVER_ALONE = _NEVER | frozenset("""a am h hour hours minute minutes p pm q s second seconds""".split())


def _never_a_time(v, words=_NEVER):
    # (whether the string holds one of words: then pandas reads it as no time)
    import re
    return any(w.lower() in words for w in re.findall(r"[^\W\d_]+", v))


def _nat_only(labels):
    # (labels pandas infers as datetime64, each NaT: only None, a float NaN or NaT, a NaT among them; a Decimal or
    # complex NaN among them leaves them objects)
    return bool(labels) and all(v is None or v is NaT or (isinstance(v, float) and v != v) for v in labels) and \
        any(v is NaT for v in labels)


def _keys_index(keys):
    # (a dict's keys, or index= given as a list, as pandas makes them an index: _nat_only ones datetime64's NaT)
    from ._pd_datetime import NAT_INT
    if _nat_only(keys):
        return Index(Column(DT, np.full(len(keys), NAT_INT, dtype=np.int64)))
    return Index(keys)


def _identical_index(a, b):
    # (pandas' a.identical(b) of two equal indexes (same_labels): of one type, dtype and name)
    return type(a) is type(b) and a._pd_column().dtype == b._pd_column().dtype and a.name == b.name


def _aligned_positions(src, target, plain=False, listed=False):
    """The position in src of each of target's labels (-1 where it has none),
    as a constructor aligns data on index= (Series(Series or dict, index=),
    DataFrame({k: Series or dict}, index=)), measured on the oracle (pandas
    3.1; #15948, #15967), or None where target equals src (the values as
    they are):
    - a target equal to the index as pandas' equals has it (same_labels)
      is the index itself; else an index with a repeated label (unique_labels:
      None, NaN and NaT by kind) is pandas' ValueError, unless the target is
      its times (not as strings), when it is the index itself;
    - an index of times (or of NaT alone): a target of times finds them and
      NaT; a target whose present labels are all strings (its missing ones
      None or NaN, not NaT) reads them as times, pandas' NaT strings and its
      missing labels as NaT, unless one isn't a time, when none is found; a
      target of dates and times (missing ones as NaT) is read as times,
      dates as midnights; any other target finds only its times and NaT;
    - an index of dates and times (NaT its only missing label) is found by
      a target of times as times, dates as midnights, unless that makes two
      labels one;
    - any other index (objects, strings, numbers): each label as pandas'
      get_indexer finds it (label_key: a missing one only by a missing label
      of its kind), the target's missing labels taking the kind of the
      target's dtype (_target_missing; listed: the target given as a list,
      whose dtype pandas infers), bools and numbers apart as _bools_apart
      has them;
    plain (a nested dict's keys, DataFrame({k: dict}, index=)): by equality
    only (label_key; a repeated key finds nothing), never a string or a date
    read as a time, unless the target holds a missing label, when it aligns
    as the others do."""
    from ._pd_datetime import is_time, NAT_INT
    from ._pd_index import label_key, _bools_apart, _nat_like
    labels = target.tolist()
    if plain and any(is_missing(v) for v in labels):
        plain = False
    if same_labels(src, target):
        return None
    repeated = not unique_labels(src)
    mine = src.tolist()
    sd = src._pd_column().dtype
    td = target._pd_column().dtype if not isinstance(target, RangeIndex) else "int64"
    keys = None
    if sd is DT or (mine and all(v is NaT for v in mine)):
        have = [_time_key(v) for v in mine]
        if td is DT:
            keys = [_time_key(v) if not is_missing(v) else NAT_INT for v in labels]
        elif plain:
            keys = [_time_key(v) if is_time(v) else _NOWHERE for v in labels]
        else:
            # (a Decimal NaN is no NaT to a DatetimeIndex: present, it finds nothing, as an object label does)
            present = [v for v in labels if not _nat_like(v)]
            if present and all(isinstance(v, str) for v in present) and not any(v is NaT for v in labels):
                keys, refused = [], None
                for v in labels:
                    try:
                        keys.append(NAT_INT if is_missing(v) else _string_us(v))
                    except NotImplementedError as e:
                        refused = refused or e
                        keys.append(_NOWHERE)
                if any(k is None for k in keys):
                    # (one string that isn't a time: none of them is read as one, those Sagebrush can't read too)
                    keys = [_NOWHERE] * len(labels)
                elif refused is not None:
                    raise refused
            elif present and all(is_time(v) or isinstance(v, date) for v in present):
                keys = [NAT_INT if is_missing(v) else _time_key(v) for v in labels]
            elif not present and any(v is NaT for v in labels):
                keys = [NAT_INT] * len(labels)
            else:
                keys = [_time_key(v) if is_time(v) or v is NaT else _NOWHERE for v in labels]
    elif not plain and td is DT and any(not is_missing(v) for v in mine) \
            and all(v is NaT or is_time(v) or isinstance(v, date) for v in mine) \
            and len(set(_time_key(v) for v in mine)) == len(mine):
        have = [_time_key(v) for v in mine]
        keys = [_time_key(v) if not is_missing(v) else NAT_INT for v in labels]
    if repeated and not plain:
        if keys is not None and keys == have and td is not STR:
            # (the index's own times: pandas aligns on the index itself)
            return list(range(len(mine)))
        raise ValueError("cannot reindex on an axis with duplicate labels")
    if keys is None:
        have = [label_key(v) for v in mine]
        keys = [label_key(v) for v in _target_missing(labels, td, listed)]
    m = {}
    for i, k in enumerate(have):
        # (a nested dict's repeated key (plain) finds nothing)
        m[k] = -1 if k in m else i
    out = [-1 if k is _NOWHERE else m.get(k, -1) for k in keys]
    return out if sd is DT or td is DT else _bools_apart(src, target, out)


def _target_missing(labels, td, listed):
    """A target's labels, each missing one of the kind pandas gives it in the
    target's dtype (td): NaN in a float or str target, NaT in a datetime
    one (and in a list (listed) of only missing labels holding a NaT, which
    pandas makes datetime64); an object target's as they are."""
    if td is DT or (listed and td == "object" and _nat_only(labels)):
        kind = NaT
    elif td is STR or td != "object":
        kind = np.nan
    else:
        return labels
    return [kind if is_missing(v) else v for v in labels]


def _ctor_aligned(value, labels, plain=False, listed=False):
    """The Series value on labels (an Index) as a constructor aligns it on
    index= (_aligned_positions; plain: a nested dict's; listed: index= given
    as a list), a label it lacks missing as pandas' reindex makes it from the
    dtype (_values_at)."""
    positions = _aligned_positions(value._pd_index, labels, plain, listed)
    return value if positions is None else _values_at(value, positions, labels)


def _equivalent(xs, ys):
    # (pandas' Index.equals, as align asks it before joining: the same labels in the same order, a missing label
    # matching a missing one of any kind (its array_equivalent), so the two are lined up by position)
    return len(xs) == len(ys) and all(is_missing(y) if is_missing(x) else (not is_missing(y) and x == y)
                                      for x, y in zip(xs, ys))


def _missing_kinds(labels):
    # (the kinds of missing label among labels: None, NaN (any float) and NaT)
    return {"None" if v is None else "NaT" if v is NaT else "NaN" for v in labels if is_missing(v)}


def align_rows(a, b, owner, kind):
    """Two unequal indexes aligned as pandas 3.1 aligns an operation's rows:
    (join, lidx, ridx, own), lidx and ridx each side's positions (-1 where it
    has no row) or None for its rows as they are; join is the rows' join, own
    the index a Series result keeps (a itself where the join takes its rows
    whole). A frame's rows are the join, from this same alignment as its
    values (kind names the operands in a refusal)."""
    from ._pd_index import DatetimeIndex, as_join_times, exact_join, empty_join
    if isinstance(a, DatetimeIndex) != isinstance(b, DatetimeIndex):
        # (a DatetimeIndex with another index, as pandas 3.1 joins them unequal: first the other converted to
        # times where pandas infers it as dates (no None or NaN among them))
        if not a.is_unique or not b.is_unique:
            raise _unsupported("%s of %s with a DatetimeIndex and another index, repeated labels" % (owner, kind))
        ta, tb = as_join_times(a, True), as_join_times(b, True)
        if ta is not None and tb is not None:
            if ta.equals(tb):
                return ta.copy(), None, None, ta.copy()
            return align_rows(ta, tb, owner, kind)
        # (an empty operand has no labels to join, its type none either: the other's index is the result, as
        # pandas' join with an empty index; else both kept as objects, a NaT never meeting a None or NaN)
        labels, pa, pb = empty_join(a, b) or exact_join(a, b)
        return (labels, [-1 if p is None else p for p in pa], [-1 if p is None else p for p in pb], labels)
    # (pandas' join with its indexers: each side's rows taken, missing where it has none; repeated labels too)
    labels, lidx, ridx = CB.join_outer(a, b)
    # (where the join takes a's rows whole, pandas' _reindex_indexer leaves a Series as it is, its own index too: a
    # bool index joined with an int one stays bool)
    return labels, lidx, ridx, (a.copy() if lidx is None else labels)


class Series(object):
    """A one-dimensional labelled array."""

    __slots__ = ("_pd_col", "_pd_index", "_pd_name")

    def __init__(self, data=None, index=None, dtype=None, name=None, copy=None):
        data = unzero(data)
        from ._pd_frame import DataFrame
        from . import _pd_category as CT
        if isinstance(data, np.ndarray) and copy is False:
            raise _unsupported("Series(..., copy=False) with an ndarray")
        if isinstance(data, DataFrame):
            raise _unsupported("Series(DataFrame)")
        if name is None and isinstance(data, (Index, Series)):
            name = data.name
        _check_name(name, type(self))
        data = listed(data)
        if isinstance(data, Series):
            if index is not None:
                # (aligned as pandas' reindex aligns it, date-like labels as a constructor matches them
                # (_ctor_aligned): a label it lacks missing, the dtype kept where it can hold that (an all-missing
                # datetime or str Series stays one))
                idx = ensure_index(index)
                s = _ctor_aligned(data, idx, listed=not isinstance(index, Index))
                col = s._pd_col.copy() if s is data else s._pd_col
            else:
                col, idx = data._pd_col.copy(), data._pd_index.copy()
            if dtype is not None:
                col = _astype(col, dtype)
        elif isinstance(data, dict):
            keys = list(data.keys())
            if index is None:
                idx = Index(keys) if keys else default_index(0)
                col = column_from(list(data.values()), dtype)
            elif dtype is not None and keys:
                # (pandas casts the dict's values, then aligns them on index: a label it lacks is missing in the cast
                # dtype's way, so bool becomes object and int64 float64)
                idx = ensure_index(index)
                col = Series._pd_new(column_from(list(data.values()), dtype), _keys_index(keys))._pd_reindexed_column(idx, not isinstance(index, Index))
            else:
                # (index= given as a list inferred as pandas infers it, as the keys are: _keys_index)
                idx = ensure_index(index) if isinstance(index, Index) or not isinstance(index, (list, tuple)) else \
                    _keys_index(list(index))
                dated = keys and (_is_times_index(idx) or any(isinstance(k, (date, Timestamp)) and k is not NaT for k in keys))
                whole = None if dated else _dict_series(keys, list(data.values()))
                if dated:
                    # (date-like keys or an index of times: the values inferred from all of them, then aligned as
                    # Series(Series(data), index=) aligns them, date-like labels read as times or refused, #15948;
                    # pandas' reindex returns the Series as it is where the indexes are identical (equal, of one
                    # type, dtype and name): the keys' index then kept)
                    whole = Series._pd_new(column_from(list(data.values())), _keys_index(keys))
                    col = whole._pd_reindexed_column(idx, not isinstance(index, Index))
                    if same_labels(whole._pd_index, idx) and _identical_index(whole._pd_index, idx):
                        idx = whole._pd_index
                elif whole is not None:
                    # (no date in the keys or index: pandas builds the Series of the dict, on Index(keys) as it infers
                    # that, its dtype from all the values, then reindexes it on index (aligned, as Series(Series,
                    # index=)): equal indexes by position, else the keys unique, each label found as get_indexer
                    # finds it (True never 1), a None key over a NaN label where the indexes are identical; #17987,
                    # #18463)
                    s = aligned(whole, idx)
                    col = s._pd_col
                    if s is whole and _identical_index(whole._pd_index, idx):
                        idx = whole._pd_index
                else:
                    vals = [data[k] if k in data else np.nan for k in idx.tolist()]
                    col = column_from(vals, dtype)
            if dtype is None:
                # (pandas infers the dtype from all of the dict's values, then selects the index's labels)
                refuse_complex(list(data.values()))
        elif isinstance(data, CT.Categorical):
            col = column_from(data, dtype)
            idx = default_index(len(col)) if index is None else ensure_index(index)
            if len(idx) != len(col):
                raise ValueError("Length of values (%d) does not match length of index (%d)" % (len(col), len(idx)))
        elif data is None or _is_scalar(data):
            if data is None and index is None:
                col, idx = column_from([], dtype), default_index(0)
            else:
                idx = ensure_index(index) if index is not None else default_index(1)
                if dtype is None:
                    refuse_complex([data])
                col = column_from([data if data is not None else np.nan] * len(idx), dtype)
        else:
            if isinstance(data, Index):
                data = data._pd_column()
            col = data.copy() if isinstance(data, Column) else column_from(data, dtype)
            if isinstance(data, Column) and dtype is not None:
                col = _astype(col, dtype)
            if index is None:
                idx = default_index(len(col))
            else:
                idx = ensure_index(index)
                if len(idx) != len(col):
                    raise _length_error(len(col), len(idx))
            if dtype is None and not isinstance(data, Column):
                refuse_complex_column(col)
        self._pd_col = col
        self._pd_index = idx
        self._pd_name = name

    @classmethod
    def _pd_new(cls, col, index, name=None):
        s = cls.__new__(cls)
        s._pd_col = col
        s._pd_index = index
        s._pd_name = name
        return s

    # --- attributes --------------------------------------------------------

    @property
    def index(self):
        return self._pd_index

    @index.setter
    def index(self, value):
        idx = ensure_index(value)
        if len(idx) != len(self):
            raise ValueError("Length mismatch: Expected axis has %d elements, new values have %d elements" % (len(self), len(idx)))
        self._pd_index = idx

    @property
    def name(self):
        return self._pd_name

    @name.setter
    def name(self, value):
        _check_name(value, type(self))
        self._pd_name = value

    @property
    def dtype(self):
        d = self._pd_col.dtype
        return dtype_object(d)

    dtypes = dtype

    @property
    def shape(self):
        return (len(self),)

    @property
    def size(self):
        return len(self)

    @property
    def ndim(self):
        return 1

    @property
    def empty(self):
        return len(self) == 0

    @property
    def values(self):
        return _export(self._pd_col, "Series.values")

    def to_numpy(self, dtype=None, copy=False, na_value=RS.NO_VALUE, **kwargs):
        """The values as a numpy array: missing values as na_value if given,
        converted to dtype if given (a new, writable array when that changes
        the dtype); see _export."""
        if kwargs:
            raise _unsupported("Series.to_numpy(**kwargs)")
        f32 = numpy_into_float32(self._pd_col, na_value) and (dtype is None or (numeric_kind(dtype) and np.dtype(dtype).kind in "fc"))
        if dtype is None and f32:
            dtype = "float32"
        if dtype is not None and na_value is not RS.NO_VALUE and numeric_kind(dtype) and \
                (f32 or not (is_numpy_numeric(self._pd_col) and numeric_na_value(na_value))):
            # (pandas' order for the other columns and na_values, and for an integer into a float32 column: see
            # filled_cast)
            a = filled_cast(self._pd_col, dtype, na_value, "Series.to_numpy(dtype=)")
            # (read-only where a numeric column already has that dtype, whatever na_value is: pandas')
            if not copy and holds_as(self._pd_col, a.dtype):
                a.flags.writeable = False
            return a
        col = self._pd_col if na_value is RS.NO_VALUE else with_na_value(self._pd_col, na_value)
        if dtype is not None:
            a = export_as([col], dtype, "Series.to_numpy(dtype=)")[:, 0]
            # (read-only where a numeric column already has that dtype, whatever na_value is: pandas')
            if not copy and holds_as(self._pd_col, a.dtype):
                a.flags.writeable = False
            return a
        if na_value is not RS.NO_VALUE and not is_numpy_numeric(self._pd_col):
            # (a category or other non-numeric column with any na_value, NaN too, gives a writable copy, as pandas';
            # a numeric one keeps pandas' read-only view)
            copy = True
        if copy:
            if col.dtype is DT or col.dtype is STR:
                return _export(col, "Series.to_numpy()")
            if col.is_list:
                raise _unsupported("Series.to_numpy() of a%s %s column" % ("n" if col.dtype == "object" else "", col.dtype))
            return col._pd_values.copy()
        return _export(col, "Series.to_numpy()")

    @property
    def array(self):
        raise _unsupported("Series.array")

    def __array__(self, dtype=None, copy=None):
        if dtype is not None:
            col = self._pd_col
            target = numeric_target(dtype, "numpy.asarray(Series, dtype=)")
            view = holds_as(col, target)
            # (before any cast, so that a refused copy warns of nothing)
            if copy is False and not view:
                from ._pd_category import CategoricalDtype
                # (a category column's is pandas' own message, before numpy's)
                raise ValueError(NO_COPY.split("\n")[0] if isinstance(col.dtype, CategoricalDtype) and len(col) else NO_COPY)
            a = export_as([col], target, "numpy.asarray(Series, dtype=)")[:, 0]
            # (read-only as pandas': a view of values that already have the dtype, and its array of a str column's)
            if not copy and (view or col.dtype is STR):
                a.flags.writeable = False
            return a
        if self._pd_col.dtype is STR:
            # (Sagebrush's numpy can't take a string array from __array__ yet; to_numpy() gives one)
            raise _unsupported("numpy.asarray(Series) of a str column (Series.to_numpy() gives its '<U' array)")
        return _export(self._pd_col, "numpy.asarray(Series)")

    def __array_ufunc__(self, ufunc, method, *inputs, **kwargs):
        """NumPy's override (NEP 13), as pandas 3.1's Series: a ufunc call with an operator (np.add, np.less, ...) is
        that operator, aligned on the index as Series arithmetic; any other ufunc call the ufunc of the values, two
        Series aligned first, a Series of the result on the index (each of a tuple's); a method (reduce, accumulate,
        outer, at) or out= the ufunc of the values, an array, as without the override."""
        # (pandas' dispatch of a ufunc to its dunder method: the operator, and the one for the Series as the second
        # operand, an arithmetic one's __r...__ and a comparison's mirror)
        S = Series
        operators = {"add": (S.__add__, S.__radd__), "subtract": (S.__sub__, S.__rsub__),
                     "multiply": (S.__mul__, S.__rmul__), "true_divide": (S.__truediv__, S.__rtruediv__),
                     "divide": (S.__truediv__, S.__rtruediv__), "floor_divide": (S.__floordiv__, S.__rfloordiv__),
                     "remainder": (S.__mod__, S.__rmod__), "power": (S.__pow__, S.__rpow__),
                     "equal": (S.__eq__, S.__eq__), "not_equal": (S.__ne__, S.__ne__), "less": (S.__lt__, S.__gt__),
                     "less_equal": (S.__le__, S.__ge__), "greater": (S.__gt__, S.__lt__),
                     "greater_equal": (S.__ge__, S.__le__), "bitwise_and": (S.__and__, S.__rand__),
                     "bitwise_or": (S.__or__, S.__ror__), "bitwise_xor": (S.__xor__, S.__rxor__), "matmul": (S.__matmul__, S.__rmatmul__)}
        if method == "__call__" and not kwargs and len(inputs) == 2:
            pair = operators.get(ufunc.__name__)
            if pair is not None:
                a, b = inputs
                return pair[0](a, b) if isinstance(a, Series) else pair[1](b, a)
        if any(isinstance(o, Series) for o in kwargs.get("out", ())):
            return NotImplemented
        series = [x for x in inputs if isinstance(x, Series)]
        if method == "__call__" and series:
            # (an ndarray out= is filled, and the result a Series on the index, as pandas')
            index, name = series[0]._pd_index, series[0]._pd_name
            values = list(inputs)
            if len(series) == 2:
                # (two Series: aligned on their indexes as Series arithmetic, the union, missing values NaN)
                left, right, index, name = series[0]._pd_operand(series[1], "numpy.%s" % ufunc.__name__)
                aligned = iter([Series._pd_new(left, index, None), Series._pd_new(right, index, None)])
                values = [next(aligned) if isinstance(x, Series) else x for x in inputs]
            values = [np.asarray(x) if isinstance(x, (Series, Index)) else x for x in values]
            r = ufunc(*values, **kwargs)

            def wrap(v):
                if isinstance(v, np.ndarray) and v.ndim == 1 and len(v) == len(index):
                    return Series(v, index=index.copy(), name=name)
                return v
            return tuple(wrap(v) for v in r) if isinstance(r, tuple) else wrap(r)
        run = {"__call__": ufunc, "reduce": ufunc.reduce, "accumulate": ufunc.accumulate, "outer": ufunc.outer,
               "at": ufunc.at}.get(method)
        if run is None:
            return NotImplemented
        return run(*[np.asarray(x) if isinstance(x, (Series, Index)) else x for x in inputs], **kwargs)

    def __len__(self):
        return len(self._pd_col)

    def __iter__(self):
        return iter(self.tolist())

    def tolist(self):
        return self._pd_col.tolist()

    to_list = tolist

    def keys(self):
        return self._pd_index

    def items(self):
        return zip(self._pd_index.tolist(), self.tolist())

    def __contains__(self, key):
        key = unzero(key)
        return key in self._pd_index

    def __bool__(self):
        raise ValueError("The truth value of a Series is ambiguous. Use a.empty, a.item(), a.any() or a.all().")

    def copy(self, deep=True):
        return Series._pd_new(self._pd_col.copy(), self._pd_index.copy(), self._pd_name)

    def head(self, n=5):
        return self._pd_take(_head_positions(len(self), n))

    def tail(self, n=5):
        return self._pd_take(_tail_positions(len(self), n))

    def sample(self, n=None, frac=None, replace=False, weights=None, random_state=None, axis=None, ignore_index=False):
        return self._pd_take(_sample_positions(len(self), n, frac, replace, weights, random_state, axis, ignore_index, "Series"))

    def isna(self):
        return Series._pd_new(Column("bool", self._pd_col.isna()), self._pd_index.copy(), self._pd_name)

    isnull = isna

    def notna(self):
        return Series._pd_new(Column("bool", ~self._pd_col.isna()), self._pd_index.copy(), self._pd_name)

    notnull = notna

    # --- reductions --------------------------------------------------------

    def sum(self, axis=None, skipna=True, numeric_only=False, min_count=0, **kwargs):
        R.check_args("Series.sum", axis, kwargs, min_count)
        return R.reduce_column(self._pd_col, "sum", skipna)

    def mean(self, axis=None, skipna=True, numeric_only=False, **kwargs):
        R.check_args("Series.mean", axis, kwargs)
        return R.reduce_column(self._pd_col, "mean", skipna)

    def min(self, axis=None, skipna=True, numeric_only=False, **kwargs):
        R.check_args("Series.min", axis, kwargs)
        return R.reduce_column(self._pd_col, "min", skipna)

    def max(self, axis=None, skipna=True, numeric_only=False, **kwargs):
        R.check_args("Series.max", axis, kwargs)
        return R.reduce_column(self._pd_col, "max", skipna)

    def prod(self, axis=None, skipna=True, numeric_only=False, min_count=0, **kwargs):
        """The product, missing values skipped (see _pd_reduce.moment_column)."""
        R.check_args("Series.prod", axis, kwargs)
        return R.moment_column(self._pd_col, "prod", R.bool_skipna(skipna), min_count=min_count)

    product = prod

    def std(self, axis=None, skipna=True, ddof=1, numeric_only=False, **kwargs):
        """The standard deviation over count - ddof (see _pd_reduce.moment_column)."""
        R.check_args("Series.std", axis, kwargs)
        return R.moment_column(self._pd_col, "std", R.bool_skipna(skipna), ddof)

    def var(self, axis=None, skipna=True, ddof=1, numeric_only=False, **kwargs):
        """The variance over count - ddof (see _pd_reduce.moment_column)."""
        R.check_args("Series.var", axis, kwargs)
        return R.moment_column(self._pd_col, "var", R.bool_skipna(skipna), ddof)

    def cumsum(self, axis=None, skipna=True, *args, **kwargs):
        """The running sum, on the index (see _pd_reduce.cumulative_column)."""
        return self._pd_cumulative("sum", axis, skipna, args, kwargs)

    def cumprod(self, axis=None, skipna=True, *args, **kwargs):
        """The running product, on the index (see _pd_reduce.cumulative_column)."""
        return self._pd_cumulative("prod", axis, skipna, args, kwargs)

    def _pd_cumulative(self, op, axis, skipna, args, kwargs):
        name = "Series.cum" + op
        if args:
            raise _unsupported("%s(*args)" % name)
        skipna = R.cumulative_skipna(skipna, "cum" + op)
        R.check_args(name, axis, kwargs)
        return Series._pd_new(R.cumulative_column(self._pd_col, op, skipna, name), self._pd_index.copy(), self._pd_name)

    def argmax(self, axis=None, skipna=True, *args, **kwargs):
        """The position of the largest value (see _pd_reduce.arg_column)."""
        if args:
            raise _unsupported("Series.argmax(*args)")
        R.check_args("Series.argmax", axis, kwargs)
        # (pandas takes skipna=None as an argument of NumPy's, skipna then True; any other value by its truth)
        return R.arg_column(self._pd_col, "max", True if skipna is None else skipna)

    def argmin(self, axis=None, skipna=True, *args, **kwargs):
        """The position of the smallest value (see _pd_reduce.arg_column)."""
        if args:
            raise _unsupported("Series.argmin(*args)")
        R.check_args("Series.argmin", axis, kwargs)
        return R.arg_column(self._pd_col, "min", True if skipna is None else skipna)

    def round(self, decimals=0, *args, **kwargs):
        """The values rounded to decimals places, on the index (see _pd_reduce.round_column)."""
        if args:
            raise _unsupported("Series.round(*args)")
        if kwargs:
            R.numpy_keywords("round", kwargs)
        return Series._pd_new(R.round_column(self._pd_col, decimals), self._pd_index.copy(), self._pd_name)

    def count(self):
        return R.reduce_column(self._pd_col, "count", True)

    def any(self, *, axis=0, bool_only=False, skipna=True, **kwargs):
        """Whether any value is true (see _pd_reduce.truth_column)."""
        if kwargs:
            R.numpy_keywords("any", kwargs)
        if axis not in (0, "index", None) or bool_only:
            raise _unsupported("Series.any(axis=, bool_only=)")
        return R.truth_column(self._pd_col, "any", skipna)

    def all(self, *, axis=0, bool_only=False, skipna=True, **kwargs):
        """Whether every value is true (see _pd_reduce.truth_column)."""
        if kwargs:
            R.numpy_keywords("all", kwargs)
        if axis not in (0, "index", None) or bool_only:
            raise _unsupported("Series.all(axis=, bool_only=)")
        return R.truth_column(self._pd_col, "all", skipna)

    def take(self, indices, axis=0, **kwargs):
        """The rows at positions indices (negative from the end), labels
        kept."""
        if kwargs:
            raise _unsupported("Series.take(**kwargs)")
        if axis not in (0, "index", "rows"):
            raise ValueError("No axis named %s for object type Series" % (axis,))
        return self._pd_take(take_positions(indices, self._pd_index))

    # --- comparisons ---------------------------------------------------------

    def _pd_compare(self, other, op, warned=False):
        """An operator: another Series needs the same labels, a list-like the
        same length; a frame's comparison is the frame's."""
        from . import _pd_arith as A
        from ._pd_frame import DataFrame
        if isinstance(other, DataFrame):
            return NotImplemented
        if not warned and not (self._pd_col.dtype == "object" and isinstance(other, (tuple, range))):
            other = A.operand(A.zerodim(other), "Series.%s" % op, False)
        if isinstance(other, Series):
            if not self._pd_index.equals(other._pd_index):
                raise ValueError("Can only compare identically-labeled Series objects")
            right = other._pd_col
            return Series._pd_new(R.compare(self._pd_col, right, op, R.array_name_of(right)), self._pd_index.copy(),
                                  self._pd_name if self._pd_name == other._pd_name else None)
        elif isinstance(other, (range, tuple)):
            # (pandas passes a range or a tuple to the array's own comparison, without its length check; to an object
            # column's as one value)
            right = other if self._pd_col.dtype == "object" else _array_op_values(self._pd_col, list(other), len(self))
            if self._pd_col.dtype is DT and any(isinstance(x, date) and not isinstance(x, datetime) for x in other):
                # (a tuple with a date isn't read as times: each value compared by itself, a time equal to no date)
                return Series._pd_new(R.compare_each(self._pd_col, other, op), self._pd_index.copy(), self._pd_name)
            return Series._pd_new(R.compare(self._pd_col, right, op, type(other).__name__), self._pd_index.copy(),
                                  self._pd_name)
        elif isinstance(other, Index):
            # (an Index compares as its own array: an empty object or str one, element by element, has no order
            # error with times; an empty numeric one does, as an empty list does)
            if len(other) != len(self):
                raise ValueError("Lengths must match to compare", (len(self),), (len(other),))
            right = other._pd_column().copy()
            return Series._pd_new(R.compare(self._pd_col, right, op, R.array_name_of(right)), self._pd_index.copy(),
                                  self._pd_name if self._pd_name == other._pd_name else None)
        elif isinstance(other, np.ndarray):
            if len(other) != len(self):
                raise ValueError("Lengths must match to compare", (len(self),), tuple(other.shape))
            r = R.compare_array(self._pd_col, other, op)
            if r.ndim != 1:
                raise ValueError("Data must be 1-dimensional, got ndarray of shape %r instead" % (tuple(r.shape),))
            return Series._pd_new(Column("bool", r), self._pd_index.copy(), self._pd_name)
        elif isinstance(other, list):
            right = _compare_values(other, len(self), False)
        elif _is_scalar(other):
            right = other
        else:
            raise _unsupported("Series comparison with a %s" % type(other).__name__)
        return Series._pd_new(R.compare(self._pd_col, right, op), self._pd_index.copy(), self._pd_name)

    def _pd_flex_compare(self, other, op, level, fill_value, axis):
        """A named comparison: another Series aligned on the sorted union of
        the labels (a label one side lacks compares False, True for ne); a
        list, tuple or array of the same length; fill_value where one side
        is missing and the other isn't, as the named arithmetic fills."""
        from . import _pd_arith as A
        from ._pd_frame import DataFrame
        owner = "Series.%s" % op
        if level is not None:
            raise _unsupported("%s(level=) (a MultiIndex)" % owner)
        if axis not in (0, "index", "rows"):
            raise ValueError("No axis named %s for object type Series" % (axis,))
        if isinstance(other, DataFrame):
            raise TypeError("%s does not support a DataFrame `other`. Use df.%s(ser) instead." % (owner, op))
        other = A.operand(A.zerodim(other), owner, True)
        if isinstance(other, (range, Index)) or not isinstance(other, (Series, list, tuple, np.ndarray)):
            # (a range, an Index or a scalar takes the operator's path, after filling this Series)
            left = self
            if fill_value is not None and not isinstance(other, (range, Index)) and is_missing(other):
                # (pandas: a missing scalar is replaced by fill_value, and this Series' own missing values stay)
                other = fill_value
            elif fill_value is not None:
                left = Series._pd_new(RS.fill_column(self._pd_col, fill_value), self._pd_index.copy(), self._pd_name)
            return left._pd_compare(other, op, True)
        left, right, index, name = self._pd_operand(other, owner)
        if not isinstance(other, Series):
            if len(right) != len(left):
                raise ValueError("Lengths must be equal")
            right = column_from(right.copy() if isinstance(right, np.ndarray) else list(right))
        if fill_value is not None:
            left, right = RS.fill_binop(left, right, fill_value)
        return Series._pd_new(R.compare(left, right, op, None), index, name)

    def __eq__(self, other):
        return self._pd_compare(other, "eq")

    def __ne__(self, other):
        return self._pd_compare(other, "ne")

    def __lt__(self, other):
        return self._pd_compare(other, "lt")

    def __le__(self, other):
        return self._pd_compare(other, "le")

    def __gt__(self, other):
        return self._pd_compare(other, "gt")

    def __ge__(self, other):
        return self._pd_compare(other, "ge")

    def eq(self, other, level=None, fill_value=None, axis=0):
        """Named eq: aligned as the named arithmetic, a bool Series."""
        return self._pd_flex_compare(other, "eq", level, fill_value, axis)

    def ne(self, other, level=None, fill_value=None, axis=0):
        """Named ne: aligned as the named arithmetic, a bool Series."""
        return self._pd_flex_compare(other, "ne", level, fill_value, axis)

    def lt(self, other, level=None, fill_value=None, axis=0):
        """Named lt: aligned as the named arithmetic, a bool Series."""
        return self._pd_flex_compare(other, "lt", level, fill_value, axis)

    def le(self, other, level=None, fill_value=None, axis=0):
        """Named le: aligned as the named arithmetic, a bool Series."""
        return self._pd_flex_compare(other, "le", level, fill_value, axis)

    def gt(self, other, level=None, fill_value=None, axis=0):
        """Named gt: aligned as the named arithmetic, a bool Series."""
        return self._pd_flex_compare(other, "gt", level, fill_value, axis)

    def ge(self, other, level=None, fill_value=None, axis=0):
        """Named ge: aligned as the named arithmetic, a bool Series."""
        return self._pd_flex_compare(other, "ge", level, fill_value, axis)

    __hash__ = None

    def _pd_logical(self, other, op):
        if isinstance(other, Series):
            if not self._pd_index.equals(other._pd_index):
                raise _unsupported("Series logical operators on differently-labeled Series")
            right = other._pd_col
        elif isinstance(other, (bool, np.bool_)) and self._pd_col.dtype not in INTS:
            right = other
        else:
            other = unzero(other)
            if isinstance(other, np.ndarray) and other.ndim == 1:
                kind = other.dtype.kind
            else:
                kind = "b" if isinstance(other, (bool, np.bool_)) else "i" if isinstance(other, (int, np.integer)) else ""
            if kind in ("b", "i", "u") and self._pd_col.dtype in INTS + ("bool",):
                return Series(bits(np.asarray(self), other, kind, op), index=self._pd_index.copy(), name=self._pd_name)
            raise _unsupported("Series logical operators with a %s" % type(other).__name__)
        return Series._pd_new(R.logical(self._pd_col, right, op), self._pd_index.copy(), self._pd_name)

    def __and__(self, other):
        return self._pd_logical(other, "and")

    def __or__(self, other):
        return self._pd_logical(other, "or")

    def __xor__(self, other):
        return self._pd_logical(other, "xor")

    __rand__, __ror__, __rxor__ = __and__, __or__, __xor__

    def __invert__(self):
        if self._pd_col.dtype != "bool":
            raise _unsupported("~ on a %s Series" % self._pd_col.dtype)
        return Series._pd_new(Column("bool", ~self._pd_col._pd_values), self._pd_index.copy(), self._pd_name)

    # --- arithmetic (see _pd_arith) ---------------------------------------

    def _pd_operand(self, other, owner):
        """(this Series' column, the other operand, the result's index and
        name): another Series aligned on the outer join of the labels."""
        from ._pd_frame import DataFrame
        if isinstance(other, DataFrame):
            raise _unsupported("%s with a DataFrame (a frame result)" % owner)
        if isinstance(other, Index):
            # (an Index is its array, as pandas extracts it: of its own dtype (int8 stays int8) for numbers and bools)
            c = other._pd_column()
            num = c.dtype in INTS or c.dtype in FLOATS or c.dtype == "bool"
            other = c._pd_values.copy() if num else other.tolist()
        if not isinstance(other, Series):
            return self._pd_col, other, self._pd_index.copy(), self._pd_name
        name = self._pd_name if self._pd_name == other._pd_name else None
        if self._pd_index.equals(other._pd_index):
            return self._pd_col, other._pd_col, self._pd_index.copy(), name
        _, lidx, ridx, labels = align_rows(self._pd_index, other._pd_index, owner, "Series")
        return self._pd_taken(lidx), other._pd_taken(ridx), labels, name

    def _pd_taken(self, positions):
        """The column at positions (-1 for a missing value; None for all of
        it, as it is), as pandas' _reindex_indexer takes it: a float column
        keeps its dtype (float32 too), others as _pd_reindex gives them."""
        if positions is None:
            return self._pd_col
        return self._pd_column_at(positions)

    def _pd_arith(self, other, op, reflected=False, fill_value=None, method=False):
        from . import _pd_arith as A
        from ._pd_frame import DataFrame
        if isinstance(other, DataFrame) and not method:
            # (an operator with a frame is the frame's: Python then calls its reflected operator)
            return NotImplemented
        if isinstance(other, DataFrame):
            name = ("r" if reflected else "") + op
            raise TypeError("Series.%s does not support a DataFrame `other`. Use df.%s(ser) instead." % (name, name))
        from . import _pd_category as CT
        self_cat = isinstance(self._pd_col, CT.CatColumn)
        other_cat = isinstance(other, Series) and isinstance(other._pd_col, CT.CatColumn)
        if self_cat or other_cat:
            raise CT.arith_error(op, reflected, other, self_cat, other_cat)
        owner = "Series.%s" % (("r" if reflected else "") + op)
        if isinstance(other, Index):
            return self._pd_arith_index(other, op, reflected, fill_value, method, owner)
        other = A.operand(other, owner, method)
        # (pandas' flex methods take a Series, list, tuple or array argument through their own path: its length
        # checked first, and numpy's op without the zero division masks; a range, an Index, a scalar (a 0-d array
        # too) and the operators keep the operator's path, numpy's broadcast message and the masks)
        flex = method and isinstance(other, (Series, list, tuple, np.ndarray))
        left, right, index, name = self._pd_operand(other, owner)
        if flex and not isinstance(other, Series) and len(right) != len(left):
            raise ValueError("Lengths must be equal")
        if fill_value is not None and flex and not isinstance(right, Column):
            # (pandas' flex path makes a list, tuple or array a Series first, so fill_value fills either side)
            right = A.operand_column(right)
        if fill_value is not None and isinstance(right, Column):
            # (fill_value where one side is missing and the other isn't, set as numpy sets it: a float column
            # keeps its dtype, False is 0.0 there)
            left, right = RS.fill_binop(left, right, fill_value)
        elif fill_value is not None:
            if not isinstance(right, (list, tuple, range, np.ndarray)) and is_missing(right):
                # (pandas: a missing scalar is replaced by fill_value, and this Series' own missing values stay)
                right = fill_value
            else:
                left = RS.fill_column(left, fill_value)
        mask_zero = not flex
        return Series._pd_new(A.binary(left, right, op, reflected, owner, mask_zero), index, name)

    def _pd_arith_index(self, other, op, reflected, fill_value, method, owner):
        """This Series op an Index, as pandas 3.1 computes it: the Index's
        labels as an array of its own dtype (a float32 Index stays float32)
        with numpy's broadcasting, the result on this Series' index (pandas'
        length error when the broadcast changes its length; a str operand's
        own lengths error, as pandas' str array checks them before numpy
        broadcasts); an object Index is object values; the name kept
        only when the Index has the same one. A named method takes an Index
        as a scalar for fill_value: when isna(index) is true (an Index of one
        missing label) the result is this Series op fill_value, else this
        Series is filled first; an Index of other than one label makes
        pandas' truth-value ValueError."""
        from . import _pd_arith as A
        if method and fill_value is not None:
            na = other.isna()
            if len(na) == 0:
                raise ValueError("The truth value of an empty array is ambiguous. Use `array.size > 0` to check that "
                                 "an array is not empty.")
            if len(na) > 1:
                raise ValueError("The truth value of an array with more than one element is ambiguous. Use a.any() "
                                 "or a.all()")
            if bool(na[0]):
                return self._pd_arith(fill_value, op, reflected)
            self = Series._pd_new(RS.fill_column(self._pd_col, fill_value), self._pd_index.copy(), self._pd_name)
        right = other._pd_column()
        n, m = len(self), len(right)
        if m != n:
            if m != 1 and n != 1:
                shapes = (m, n) if reflected else (n, m)
                raise ValueError("operands could not be broadcast together with shapes (%d,) (%d,) " % shapes)
            if self._pd_col.dtype is STR or right.dtype is STR:
                # (pandas' str array checks the lengths itself, its own first: the Index's when only it is str, or
                # when both are and it is the left operand)
                first = m if right.dtype is STR and (reflected or self._pd_col.dtype is not STR) else n
                raise ValueError("Lengths of operands do not match: %d != %d" % (first, m + n - first))
            if m != 1:
                raise ValueError("Length of values (%d) does not match length of index (%d)" % (m, n))
            # (one label, broadcast to this Series' length)
            d = right.dtype
            if d == "object":
                right = Column("object", right.tolist() * n)
            elif isinstance(d, str):
                right = Column(d, np.full(n, right._pd_values[0], dtype=d))
            else:
                right = column_from(right.tolist() * n, None if d == "object" else d)
        name = self._pd_name if self._pd_name == other.name else None
        return Series._pd_new(A.binary(self._pd_col, right, op, reflected, owner), self._pd_index.copy(), name)

    def __add__(self, other):
        return self._pd_arith(other, "add")

    def __radd__(self, other):
        return self._pd_arith(other, "add", True)

    def __sub__(self, other):
        return self._pd_arith(other, "sub")

    def __rsub__(self, other):
        return self._pd_arith(other, "sub", True)

    def __mul__(self, other):
        return self._pd_arith(other, "mul")

    def __rmul__(self, other):
        return self._pd_arith(other, "mul", True)

    def __truediv__(self, other):
        return self._pd_arith(other, "truediv")

    def __rtruediv__(self, other):
        return self._pd_arith(other, "truediv", True)

    def __floordiv__(self, other):
        return self._pd_arith(other, "floordiv")

    def __rfloordiv__(self, other):
        return self._pd_arith(other, "floordiv", True)

    def __mod__(self, other):
        return self._pd_arith(other, "mod")

    def __rmod__(self, other):
        return self._pd_arith(other, "mod", True)

    def __pow__(self, other):
        return self._pd_arith(other, "pow")

    def __rpow__(self, other):
        return self._pd_arith(other, "pow", True)

    def __divmod__(self, other):
        from ._pd_frame import DataFrame
        if isinstance(other, DataFrame):
            return NotImplemented
        return self._pd_arith(other, "floordiv"), self._pd_arith(other, "mod")

    def __rdivmod__(self, other):
        from ._pd_frame import DataFrame
        if isinstance(other, DataFrame):
            return NotImplemented
        return self._pd_arith(other, "floordiv", True), self._pd_arith(other, "mod", True)

    def __matmul__(self, other):
        raise _unsupported("Series.__matmul__ (a dot product)")

    def __rmatmul__(self, other):
        raise _unsupported("Series.__rmatmul__ (a dot product)")

    def __neg__(self):
        from . import _pd_arith as A
        return Series._pd_new(A.unary(self._pd_col, "neg"), self._pd_index.copy(), self._pd_name)

    def __pos__(self):
        from . import _pd_arith as A
        return Series._pd_new(A.unary(self._pd_col, "pos"), self._pd_index.copy(), self._pd_name)

    def __abs__(self):
        from . import _pd_arith as A
        return Series._pd_new(A.unary(self._pd_col, "abs"), self._pd_index.copy(), self._pd_name)

    def abs(self):
        return self.__abs__()

    def add(self, other, level=None, fill_value=None, axis=0):
        _flex_args("add", level, axis)
        return self._pd_arith(other, "add", False, fill_value, method=True)

    def sub(self, other, level=None, fill_value=None, axis=0):
        _flex_args("sub", level, axis)
        return self._pd_arith(other, "sub", False, fill_value, method=True)

    def subtract(self, other, level=None, fill_value=None, axis=0):
        _flex_args("subtract", level, axis)
        return self._pd_arith(other, "sub", False, fill_value, method=True)

    def mul(self, other, level=None, fill_value=None, axis=0):
        _flex_args("mul", level, axis)
        return self._pd_arith(other, "mul", False, fill_value, method=True)

    def multiply(self, other, level=None, fill_value=None, axis=0):
        _flex_args("multiply", level, axis)
        return self._pd_arith(other, "mul", False, fill_value, method=True)

    def truediv(self, other, level=None, fill_value=None, axis=0):
        _flex_args("truediv", level, axis)
        return self._pd_arith(other, "truediv", False, fill_value, method=True)

    def div(self, other, level=None, fill_value=None, axis=0):
        _flex_args("div", level, axis)
        return self._pd_arith(other, "truediv", False, fill_value, method=True)

    def divide(self, other, level=None, fill_value=None, axis=0):
        _flex_args("divide", level, axis)
        return self._pd_arith(other, "truediv", False, fill_value, method=True)

    def floordiv(self, other, level=None, fill_value=None, axis=0):
        _flex_args("floordiv", level, axis)
        return self._pd_arith(other, "floordiv", False, fill_value, method=True)

    def mod(self, other, level=None, fill_value=None, axis=0):
        _flex_args("mod", level, axis)
        return self._pd_arith(other, "mod", False, fill_value, method=True)

    def pow(self, other, level=None, fill_value=None, axis=0):
        _flex_args("pow", level, axis)
        return self._pd_arith(other, "pow", False, fill_value, method=True)

    def radd(self, other, level=None, fill_value=None, axis=0):
        _flex_args("radd", level, axis)
        return self._pd_arith(other, "add", True, fill_value, method=True)

    def rsub(self, other, level=None, fill_value=None, axis=0):
        _flex_args("rsub", level, axis)
        return self._pd_arith(other, "sub", True, fill_value, method=True)

    def rmul(self, other, level=None, fill_value=None, axis=0):
        _flex_args("rmul", level, axis)
        return self._pd_arith(other, "mul", True, fill_value, method=True)

    def rtruediv(self, other, level=None, fill_value=None, axis=0):
        _flex_args("rtruediv", level, axis)
        return self._pd_arith(other, "truediv", True, fill_value, method=True)

    def rdiv(self, other, level=None, fill_value=None, axis=0):
        _flex_args("rdiv", level, axis)
        return self._pd_arith(other, "truediv", True, fill_value, method=True)

    def rfloordiv(self, other, level=None, fill_value=None, axis=0):
        _flex_args("rfloordiv", level, axis)
        return self._pd_arith(other, "floordiv", True, fill_value, method=True)

    def rmod(self, other, level=None, fill_value=None, axis=0):
        _flex_args("rmod", level, axis)
        return self._pd_arith(other, "mod", True, fill_value, method=True)

    def rpow(self, other, level=None, fill_value=None, axis=0):
        _flex_args("rpow", level, axis)
        return self._pd_arith(other, "pow", True, fill_value, method=True)

    def clip(self, lower=None, upper=None, *, axis=None, inplace=False, **kwargs):
        """The values bounded below by lower and above by upper (see _pd_clip)."""
        from . import _pd_clip as CL
        return CL.clip_series(self, lower, upper, axis, inplace, kwargs)

    def __getattr__(self, name):
        if name == "dt":
            raise AttributeError("Can only use .dt accessor with datetimelike values")
        from ._pd_names import SERIES
        if name in SERIES:
            raise unsupported_name("Series.%s" % name)
        # (a private name, or a user's subclass, told by identity, reading nothing of the user's: the plain
        # AttributeError, with its name and obj, as pandas')
        if name.startswith("_") or type(self) is not Series:
            raise context(AttributeError("'Series' object has no attribute '%s'" % name), name, self)
        # (missing()'s error, made here: a hasattr() probe pays no call for it)
        e = context(NotInSagebrushYet("'Series' object has no attribute '%s'" % name), name, self)
        e._pd_missing_hint = _HINT
        raise e

    # --- selection ---------------------------------------------------------

    def _pd_take(self, positions):
        return Series._pd_new(self._pd_col.take(positions), self._pd_index._pd_take(positions), self._pd_name)

    def _pd_take_rows(self, positions):
        return self._pd_take(positions)

    def _pd_reindex(self, index, found=None):
        """This Series at index's labels, missing where it has none; found:
        each label's position here (None for none), when the caller has them.
        Repeated labels here are pandas' ValueError, unless index is this
        very index."""
        from ._pd_index import exact_unique
        if found is None and not exact_unique(self._pd_index):
            # (pandas 3.1 refuses before looking any label up; a None, a NaN and a NaT are three labels there)
            if not self._pd_index.equals(index):
                raise ValueError("cannot reindex on an axis with duplicate labels")
            found = list(range(len(self)))
        positions = []
        # (the index's own lookup of index's labels: a DatetimeIndex converts them as pandas' reindex does)
        for p in self._pd_index._pd_indexer(index) if found is None else found:
            if p is None:
                positions.append(-1)
                continue
            if isinstance(p, list):
                raise ValueError("cannot reindex on an axis with duplicate labels")
            positions.append(p)
        return Series._pd_new(self._pd_column_at(positions), index, self._pd_name)

    def _pd_column_at(self, positions):
        # (the column's values at positions, -1 a missing value)
        from . import _pd_category as CT
        col = self._pd_col
        if isinstance(col, CT.CatColumn):
            # (a category stays one: its codes taken, -1 for a missing label)
            pos = np.asarray(positions, dtype=np.int64)
            codes = np.full(len(pos), -1, dtype=col._pd_codes.dtype)
            codes[pos >= 0] = col._pd_codes[pos[pos >= 0]]
            return CT.CatColumn(col.dtype, codes)
        if all(p >= 0 for p in positions):
            # (every label found: the values taken, the dtype kept (int8 stays int8), as pandas' reindex)
            return col.take(positions)
        vals = col.reindexed([None if p < 0 else p for p in positions])
        # (a float column keeps its dtype, NaN being one of its values: float32 stays float32, as pandas's)
        return column_from(vals, col.dtype if col.dtype in FLOATS else None) if vals else col.take([])

    def _pd_reindexed_column(self, index, listed=False):
        """The column on index for a constructor that aligns an already cast
        column (Series(dict, index=, dtype=), DataFrame({k: Series}, index=,
        dtype=)), aligned as a constructor aligns it (_aligned_positions): the column
        as it is where its index equals index, else each label found as
        get_indexer finds it; a label it lacks is missing as reindex makes it
        from the dtype: object stays object, bool becomes object, an integer
        float64, str, float and datetime keep theirs."""
        from . import _pd_category as CT
        col = self._pd_col
        positions = _aligned_positions(self._pd_index, index, listed=listed)
        if positions is None:
            return col.copy()
        d = col.dtype
        if isinstance(col, CT.CatColumn) or not (d == "object" or d == "bool" or d in INTS or d in FLOATS or d is STR or d is DT):
            return self._pd_column_at(positions)
        return self._pd_reindexed_column_at(positions)

    def _pd_reindexed_column_at(self, positions):
        """The column's values at positions, -1 a missing value as pandas'
        reindex makes it from the dtype: object stays object, bool becomes
        object, an integer float64, str, float and datetime keep theirs."""
        col = self._pd_col
        d = col.dtype
        if all(p >= 0 for p in positions):
            return col.take(positions)
        nan = float("nan")
        if d is DT:
            from ._pd_datetime import NAT_INT
            return Column(DT, np.array([NAT_INT if p < 0 else int(col._pd_values[p]) for p in positions], dtype=np.int64))
        vals = col.tolist()
        out = [nan if p < 0 else vals[p] for p in positions]
        if d == "object" or d == "bool":
            return Column("object", out)
        if d is STR:
            return Column(STR, out)
        return Column(d if d in FLOATS else "float64", np.array(out, dtype=d if d in FLOATS else np.float64))

    def _pd_select(self, positions, scalar):
        if scalar:
            return self._pd_col.value(positions[0])
        return self._pd_take(positions)

    def _pd_getitem_positions(self, key):
        if isinstance(key, slice):
            return X.getitem_slice_positions(self._pd_index, key), False
        if X.is_bool_key(key):
            return X.mask_positions(key, len(self), self._pd_index, what="Series"), False
        if X.is_list_like(key):
            return X.loc_positions(self._pd_index, key)
        if isinstance(key, tuple):
            raise _unsupported("Series[tuple]")
        return X.loc_positions(self._pd_index, key)

    def __getitem__(self, key):
        key = unzero(key)
        return self._pd_select(*self._pd_getitem_positions(key))

    def __setitem__(self, key, value):
        key, value = unzero(key), unzero(value)
        if X.is_scalar_key(key):
            X.refuse_bool_setter(self._pd_index, key)
            self._pd_set_labels(key, value)
            return
        if not isinstance(key, slice) and X.is_bool_key(key):
            self._pd_set_mask(X.mask_positions(key, len(self), self._pd_index, what="Series"), value)
            return
        positions, scalar = self._pd_getitem_positions(key)
        self._pd_set_positions(positions, value)

    def _pd_set_labels(self, key, value, align=False):
        if isinstance(key, (int, float, np.integer, np.floating)) and key in (0, 1) and \
                not isinstance(self._pd_index, RangeIndex) and self._pd_index.dtype == "bool" and bool(key) in self._pd_index:
            # (set by 1, a bool index's True is found; where it has none, or repeats a label, 1 is a new label)
            if not self._pd_index.is_unique and not isinstance(key, (bool, np.bool_)):
                self._pd_enlarge(key, value)
                return
            key = bool(key)
        try:
            positions, scalar = X.loc_positions(self._pd_index, key)
        except KeyError:
            self._pd_enlarge(key, value)
            return
        self._pd_set_positions(positions, value, align=align, scalar=scalar)

    def _pd_set_mask(self, positions, value):
        """s[mask] = value, as pandas 3.1. A list-like of another length
        than the Series (not a Series, not into an object Series) is set
        one value per position, as .iloc sets it. Any other value goes
        through pandas' where, in place: a Series aligned on all the labels
        (a label it lacks missing), a list as numpy makes it an array (a
        list of equal-length lists its rows as tuples, a nesting of one
        value each its innermost values), one value repeated, else the
        Series' length (or as many as the positions set, in order); the
        positions set take their values from it, after the dtype is checked
        for the whole array (or, where it can't hold that, for the values
        set alone, which may then upcast int64 to float64 for missing
        ones)."""
        from . import _pd_category as CT
        n = len(self)
        col = self._pd_col
        d = col.dtype
        if isinstance(col, CT.CatColumn) or d is DT:
            if isinstance(value, Series):
                al = _mask_aligned(value, self._pd_index, len(positions) < n)
                if al is None:
                    _by_position(positions, value, n)
                self._pd_set_positions(positions, value if al is None else al._pd_take(positions))
                return
            if not _is_listlike(value) or len(value) != n:
                self._pd_set_positions(positions, value, align=True)
                return
            if len(positions) != n:
                value = value[np.asarray(positions, dtype=np.int64)] if isinstance(value, np.ndarray) else \
                    [value[p] for p in positions]
            self._pd_set_positions(positions, value)
            return
        if not _is_listlike(value) or not isinstance(value, Series) and len(value) != n and d != "object":
            self._pd_set_positions(positions, value)
            return
        if isinstance(value, Series):
            al = _mask_aligned(value, self._pd_index, len(positions) < n)
            if al is None:
                _by_position(positions, value, n)
                self._pd_set_positions(positions, value)
                return
            new = _hold_value(al)
        elif isinstance(value, np.ndarray):
            new = value
        elif isinstance(value, Index):
            new = _hold_value(value)
        else:
            if isinstance(value, (list, tuple)) and d is not STR:
                value = _where_nested(value, d, len(value) == n)
            new = _as_array(value)
        if new.ndim == 1 and len(new) == 1:
            new = np.repeat(new, n)
        if new.ndim == 1 and len(new) != n:
            if len(new) != len(positions):
                raise ValueError("Length of values (%d) does not match length of index (%d)" % (len(new), n))
            at = new
        else:
            if new.ndim != 1:
                # (numpy's putmask takes a 2-D value's values in order)
                new = new.reshape(-1)
                if len(new) != n:
                    new = np.resize(new, n)
            at = new[np.asarray(positions, dtype=np.int64)]
        if not len(positions):
            return
        if d == "object":
            values = at.tolist() if at.dtype.kind != "O" else list(at)
        else:
            try:
                check_hold(d, new, upcast=False)
            except TypeError:
                check_hold(d, at)
            values = at.tolist() if at.dtype.kind != "O" else list(at)
        self._pd_col = set_values(col, positions, values)

    def _pd_enlarge(self, label, value):
        from . import _pd_category as CT
        if isinstance(value, CT.Categorical):
            raise CT.refuse("setting values from a Categorical")
        from ._pd_frame import DataFrame
        if isinstance(value, DataFrame):
            raise _unsupported("setting a Series from a DataFrame")
        # (a new label: appended with pandas 3.1's casting rules and its Pandas4Warning where the dtype can't hold
        # the value; see enlarge_column)
        old = self._pd_col.dtype
        if (old in INTS or old in FLOATS or not len(self._pd_col)) and _is_scalar(value):
            # (pandas upcasts a numeric Series to complex128 for a complex value, and an empty one of any dtype takes
            # the value's; a non-empty object or bool one stays object)
            refuse_complex([value])
        # (an empty Series takes the value's own dtype where its dtype can't hold it: enlarge_empty)
        col, warn = (enlarge_column if len(self) else enlarge_empty)(self._pd_col, value, False)
        self._pd_col = col
        self._pd_index = appended(self._pd_index, label, "insert")
        if warn:
            enlarge_warn(str(dtype_object(old)), warn)

    def _pd_set_positions(self, positions, value, align=False, scalar=False):
        from . import _pd_category as CT
        col = self._pd_col
        if align and isinstance(value, Series):
            if not scalar:
                # (.loc aligns a Series on the labels set: a label it lacks is missing, as pandas' reindex)
                value = aligned(value, self._pd_index._pd_take(positions))
            elif col.dtype != "object":
                # (at one label, pandas aligns it on all the labels and takes the value at that one; a Series on
                # exactly the Series' own labels is taken whole: a sequence, unless one value into a numpy dtype)
                if same_labels(value._pd_index, self._pd_index) and (len(value) != 1 or isinstance(col, CT.CatColumn) or
                                                               col.dtype is STR):
                    raise ValueError("setting an array element with a sequence.")
                value = aligned(value, self._pd_index)._pd_col.value(positions[0])
        if isinstance(col, CT.CatColumn) or col.dtype is DT or not _is_listlike(value):
            values = _broadcast(value, len(positions))
        elif scalar:
            # (a list-like at one label or position: one object into an object Series, as given (a one-value
            # array its 0-d array, as numpy sets it); elsewhere a list or tuple is numpy's sequence error, and an
            # array, Index or Series must hold one value, which the dtype must hold)
            if col.dtype == "object":
                values = [value.reshape(()) if isinstance(value, np.ndarray) and value.shape == (1,) else value]
            elif isinstance(value, (list, tuple)) or len(value) != 1:
                if isinstance(value, (list, tuple)) and not len(value):
                    check_hold(col.dtype, value)
                raise ValueError("setting an array element with a sequence.")
            else:
                check_hold(col.dtype, _hold_value(value))
                values = _broadcast(value, 1)
        else:
            values = _broadcast(value, len(positions))
            values = check_hold(col.dtype, _hold_value(value)) or values
        self._pd_col = set_values(col, positions, values)

    @property
    def loc(self):
        return _SeriesLoc(self)

    @property
    def iloc(self):
        return _SeriesILoc(self)

    # --- time series (design-pandas-xlsx-timeseries PR A) --------------------

    @property
    def cat(self):
        from . import _pd_category as CT
        if not isinstance(self._pd_col, CT.CatColumn):
            raise AttributeError("Can only use .cat accessor with a 'category' dtype")
        return CT.CategoricalAccessor(self)

    @property
    def dt(self):
        if self._pd_col.dtype is not DT:
            raise AttributeError("Can only use .dt accessor with datetimelike values")
        return _DatetimeProperties(self)

    def diff(self, periods=1):
        """The difference from the value `periods` before (after, if
        negative), as float64; NaN where there is none."""
        return Series._pd_new(diff_column(self._pd_col, periods), self._pd_index.copy(), self._pd_name)

    def dropna(self, *, axis=0, inplace=_INPLACE, how=None, ignore_index=False):
        inplace = inplace_given(inplace, "Series.dropna")
        if axis not in (0, "index", "rows") or ignore_index:
            raise _unsupported("Series.dropna(axis=, ignore_index=)")
        keep = [i for i, na in enumerate(self._pd_col.isna().tolist()) if not na]
        out = self._pd_take(keep)
        if inplace:
            self._pd_col, self._pd_index = out._pd_col, out._pd_index
            return None
        return out

    # --- sorting and reshaping -----------------------------------------------

    def fillna(self, value=RS.NO_VALUE, *, axis=None, inplace=_INPLACE, limit=None):
        """The missing values replaced by value (a scalar, or a dict of
        label -> value); see _pd_reshape.fill_column for the dtype."""
        value = unzero(value)
        if value is RS.NO_VALUE:
            raise TypeError("NDFrame.fillna() missing 1 required positional argument: 'value'")
        inplace = RS.fill_inplace(inplace)
        if axis not in (None, 0, "index", "rows") or limit is not None:
            raise _unsupported("Series.fillna(axis=, limit=)")
        if isinstance(value, dict):
            col = RS.fill_mapped(self._pd_col, self._pd_index, value, inplace)
        elif value is not None and not _is_scalar(value):
            raise _unsupported("Series.fillna(a %s)" % type(value).__name__)
        else:
            col = RS.fill_column(self._pd_col, value, inplace)
        if inplace:
            if not isinstance(value, dict):
                RS.check_filled([self._pd_col], [col], value)
            self._pd_col = col
            return self
        return Series._pd_new(col, self._pd_index.copy(), self._pd_name)

    def rename(self, index=None, *, axis=None, copy=None, inplace=_INPLACE, level=None, errors="ignore"):
        """A scalar (or None) as the new name; a dict or a function maps the
        index's labels."""
        inplace = inplace_given(inplace, "Series.rename")
        if level is not None:
            raise _unsupported("Series.rename(level=)")
        if isinstance(index, dict) or callable(index):
            out = Series._pd_new(self._pd_col.copy(), RS.relabel(self._pd_index, index, errors, "Series.rename"), self._pd_name)
        elif index is None or _is_scalar(index) or isinstance(index, tuple):
            out = Series._pd_new(self._pd_col.copy(), self._pd_index.copy(), index)
        else:
            raise _unsupported("Series.rename(a %s)" % type(index).__name__)
        if inplace:
            self._pd_index, self._pd_name = out._pd_index, out._pd_name
            return None
        return out

    def reset_index(self, level=None, *, drop=False, name=RS.NO_VALUE, inplace=_INPLACE, allow_duplicates=False):
        """drop=True: the values with a new RangeIndex; else a DataFrame of
        the index (a column named after it, or 'index') and the values (a
        column named `name`, the Series' name or 0)."""
        inplace = inplace_given(inplace, "Series.reset_index")
        if level is not None or allow_duplicates:
            raise _unsupported("Series.reset_index(level=, allow_duplicates=)")
        if drop:
            out = Series._pd_new(self._pd_col.copy(), default_index(len(self)), self._pd_name)
            if inplace:
                self._pd_index = out._pd_index
                return None
            return out
        if inplace:
            raise TypeError("Cannot reset_index inplace on a Series to create a DataFrame")
        from ._pd_frame import DataFrame
        vname = name if name is not RS.NO_VALUE else (0 if self._pd_name is None else self._pd_name)
        iname = self._pd_index.name if self._pd_index.name is not None else ("index" if vname != "index" else "level_0")
        cols = [self._pd_index._pd_column().copy(), self._pd_col.copy()]
        return DataFrame._pd_new(cols, Index([iname, vname]), default_index(len(self)))

    def apply(self, func, convert_dtype=None, args=(), *, by_row="compat", **kwargs):
        """func of each value, as a new Series (the dtype inferred from the
        results, as pandas does; an empty Series keeps its dtype)."""
        if convert_dtype is not None or by_row != "compat" or not callable(func):
            raise _unsupported("Series.apply(convert_dtype=, by_row=, a func name)")
        if not len(self):
            return Series._pd_new(self._pd_col.copy(), self._pd_index.copy(), self._pd_name)
        results = [func(v, *args, **kwargs) for v in self._pd_col.tolist()]
        if any(isinstance(r, Series) for r in results):
            raise _unsupported("Series.apply with a func returning a Series")
        col = column_from(results)
        refuse_complex_column(col)
        return Series._pd_new(col, self._pd_index.copy(), self._pd_name)

    def unique(self):
        """The distinct values in order of first appearance (NaN once, -0.0
        as 0.0): an array of the Series' dtype; a str Series gives a '<U'
        array (pandas: a StringArray; Sagebrush's numpy has no object dtype
        yet)."""
        from . import _pd_category as CT
        from ._pd_index import label_key
        if isinstance(self._pd_col, CT.CatColumn):
            # (a Categorical of the values in order of first appearance, missing once, all the categories kept)
            seen, keep = set(), []
            for i, k in enumerate(self._pd_col._pd_codes.tolist()):
                if k not in seen:
                    seen.add(k)
                    keep.append(i)
            return CT.Categorical._pd_from_column(self._pd_col.take(keep))
        col = self._pd_col
        seen = set()
        keep = []
        # (an object column's None, NaN and NaT are values of their own, as in pandas' hash table)
        apart = col.dtype == "object"
        for i, v in enumerate(col.tolist()):
            k = label_key(v) if apart else None if is_missing(v) else v
            hash(v)  # (a list, or a tuple with one in it, is pandas' TypeError; label_key takes it as itself)
            if k not in seen:
                seen.add(k)
                keep.append(i)
        return _export(col.take(keep), "Series.unique()", False)

    def astype(self, dtype, copy=None, errors="raise"):
        """A copy as dtype (see _pd_column.astype_column)."""
        if errors != "raise" or isinstance(dtype, dict):
            raise _unsupported("Series.astype(errors=, a dict)")
        return Series._pd_new(astype_column(self._pd_col, dtype), self._pd_index.copy(), self._pd_name)

    def sort_values(self, *, axis=0, ascending=True, inplace=_INPLACE, kind="quicksort", na_position="last",
                    ignore_index=False, key=None):
        """The values in order (stable; see _pd_sort), missing values last
        or first."""
        inplace = inplace_given(inplace, "Series.sort_values")
        if axis not in (0, "index", "rows") or key is not None:
            raise _unsupported("Series.sort_values(axis=, key=)")
        flags = [S.series_ascending(ascending)]
        S.check_na_position(na_position)
        S.check_kind(kind)
        out = self._pd_take(S.sort_positions([self._pd_col], flags, na_position))
        if ignore_index:
            out._pd_index = default_index(len(out))
        if inplace:
            self._pd_col, self._pd_index = out._pd_col, out._pd_index
            return None
        return out

    def value_counts(self, normalize=False, sort=True, ascending=False, bins=None, dropna=True):
        """Each distinct value's count (or share of all, normalize=True),
        most frequent first, ties in order of first appearance (pandas'
        stable sort); the values become the index, named after the Series
        (its public name). Each flag's truth is read as often, and in the
        order, as pandas 3.1's value_counts_internal reads it: normalize's
        for the name, then dropna's (twice for str and datetime64 values),
        sort's (twice, the first before pandas builds the counts' Series,
        which raises where the table's keys and counts differ in length;
        once for str), then ascending as Series.sort_values checks it (one
        flag, or a list-like of one) and normalize's again for the
        division."""
        if bins is not None:
            raise _unsupported("Series.value_counts(bins=) (an IntervalIndex)")
        index_name = self.name
        name = "proportion" if CB.truth(normalize) else "count"
        d = self._pd_col.dtype
        if d is STR:
            # (str: the missing values dropped first, then dropna given to the hash table again; either drops them)
            drop = CB.truth(dropna)
            drop = CB.truth(dropna) or drop
        elif d is DT:
            # (datetime64: tested twice, the second test decides)
            CB.truth(dropna)
            drop = CB.truth(dropna)
        else:
            drop = CB.truth(dropna)
        # (sort's first truth, where pandas reads it twice, is read before pandas builds the counts' Series)
        first, counts = CB.count_values(self._pd_col, drop, then=None if d is STR else lambda: CB.truth(sort))
        order = list(range(len(counts)))
        if CB.truth(sort):
            if CB.is_list_like(ascending):
                if len(ascending) != 1:
                    raise ValueError("Length of ascending (%d) must be 1 for Series" % len(ascending))
                ascending = ascending[0]
            up = CB.truth(CB.validate_ascending(ascending))
            order.sort(key=lambda k: counts[k] if up else -counts[k])
        index = Index(self._pd_col.take([first[k] for k in order]), name=index_name)
        n = np.array([counts[k] for k in order], dtype=np.int64)
        if CB.truth(normalize):
            return Series._pd_new(Column("float64", n / n.sum() if len(n) else np.array([], dtype=np.float64)), index, name)
        return Series._pd_new(Column("int64", n), index, name)

    def rank(self, axis=0, method="average", numeric_only=False, na_option="keep", ascending=True, pct=False):
        """The values' ranks, 1 to n, as float64 (pandas' rank_1d; see
        _pd_rank): ties by method ('average', 'min', 'max', 'first',
        'dense'), missing values kept missing or ranked first or last
        (na_option), pct dividing by the number ranked."""
        from . import _pd_rank as RK
        RK.axis_number(axis, "Series")
        RK.check_na_option(na_option)
        if CB.truth(numeric_only) and not RK.is_numeric(self._pd_col):
            raise TypeError("Series.rank does not allow numeric_only=True with non-numeric dtype.")
        out = RK.rank_column(self._pd_col, method, ascending, na_option, pct, "Series.rank")
        return Series._pd_new(out, self._pd_index.copy(), self._pd_name)

    def drop(self, labels=None, *, axis=0, index=None, columns=None, level=None, inplace=_INPLACE, errors="raise"):
        """Without the rows of labels (or index=; columns= is a frame's and
        ignored here), every row of a repeated label."""
        inplace = inplace_given(inplace, "Series.drop")
        if level is not None:
            raise _unsupported("Series.drop(level=)")
        if axis not in (0, "index", "rows"):
            raise ValueError("No axis named %s for object type Series" % (axis,))
        if labels is not None:
            if index is not None or columns is not None:
                raise ValueError("Cannot specify both 'labels' and 'index'/'columns'")
        elif index is None and columns is None:
            raise ValueError("Need to specify at least one of 'labels', 'index' or 'columns'")
        else:
            labels = index
        if labels is None:
            out = self.copy()
        else:
            keep = CB.keep_positions(self._pd_index, labels, errors)
            out = Series._pd_new(self._pd_col.take(keep), CB.kept_index(self._pd_index, keep), self._pd_name)
        if inplace:
            self._pd_col, self._pd_index = out._pd_col, out._pd_index
            return None
        return out

    def describe(self, percentiles=None, include=None, exclude=None):
        """count, mean, std, min, the percentiles and max of a numeric
        Series (float64); count, unique, top and freq of any other (see
        _pd_stats)."""
        qs = ST.refine_percentiles(percentiles)
        if include is not None or exclude is not None:
            import warnings
            from .errors import Pandas4Warning
            warnings.warn("The 'include' and 'exclude' arguments are deprecated for Series.describe and will be removed "
                          "in a future version. These arguments have no effect on Series and will be removed.",
                          Pandas4Warning, stacklevel=2)
        names, values, forced = ST.describe_column(self._pd_col, qs, ST.format_percentiles(qs), "Series.describe")
        return Series._pd_new(ST.describe_values(values, forced, ST.is_numeric(self._pd_col.dtype)), Index(names), self._pd_name)

    def corr(self, other, method="pearson", min_periods=None):
        """Pearson's correlation with other over the labels both have and the
        rows where both are present (see _pd_corr.series_corr); NaN with
        fewer than min_periods of them."""
        from . import _pd_corr as CR
        x, y, readonly = self._pd_pair(other, "Series.corr")
        if x is None:
            return float("nan")
        CR.check_method(method, "Series.corr")
        return CR.series_corr(x, y, method, min_periods, readonly)

    def cov(self, other, min_periods=None, ddof=1):
        """The covariance with other over the labels both have and the rows
        where both are present: numpy's cov (see _pd_corr.series_cov); NaN
        with fewer than min_periods of them."""
        from . import _pd_corr as CR
        x, y, _ = self._pd_pair(other, "Series.cov")
        if x is None:
            return float("nan")
        return CR.series_cov(x, y, min_periods, ddof)

    def _pd_pair(self, other, what):
        # (the two Series aligned on the labels both have (an inner join), as float64 arrays; None, None when
        # there are none; and which of pandas' arrays are read-only views: a float64 Series')
        from . import _pd_corr as CR
        if not isinstance(other, Series):
            raise _unsupported("%s of a %s" % (what, type(other).__name__))
        a, b = self._pd_col, other._pd_col
        if not self._pd_index.equals(other._pd_index) and not _equivalent(self._pd_index.tolist(), other._pd_index.tolist()):
            # (pandas' inner join: self's labels in order, each with every position of it in other, in order;
            # labels compared by value, so 1.0 finds a RangeIndex's 1, as pandas' common dtype finds it)
            mine, theirs = self._pd_index.tolist(), other._pd_index
            kinds = [_missing_kinds(mine), _missing_kinds(theirs.tolist())]
            if any(len(k) > 1 for k in kinds) or ("NaT" in kinds[0] | kinds[1] and len(kinds[0] | kinds[1]) > 1):
                # (pandas tells None, NaN and NaT apart in some joins and not in others)
                raise _unsupported("%s aligning labels None, NaN and NaT of different kinds" % what)
            look = theirs._pd_positions if not isinstance(theirs, RangeIndex) else (lambda lab: Index._pd_positions(theirs, lab))
            # (a missing label, one kind on each side (checked above): pandas joins two unique indexes through a hash
            # table, where None, NaN and NaT are different keys (a str index's missing label is NaN), and others by
            # factorizing, where every missing label is the same one)
            gone = [v for v in theirs.tolist() if is_missing(v)][:1]
            same = not (self._pd_index.is_unique and theirs.is_unique)
            pa, pb = [], []
            for i, lab in enumerate(mine):
                if is_missing(lab) and gone:
                    if not same and _missing_kinds([lab]) != _missing_kinds(gone):
                        continue
                    lab = gone[0]
                try:
                    q = look(lab)
                except KeyError:
                    continue
                for j in (q if isinstance(q, list) else [q]):
                    pa.append(i)
                    pb.append(j)
            a, b = a.take(pa), b.take(pb)
        if not len(a):
            return None, None, None
        x, y = CR.float_arrays([a, b], what)
        return x, y, (a.dtype == "float64", b.dtype == "float64")

    def groupby(self, by=None, level=None, *, as_index=True, sort=True, group_keys=True, observed=True, dropna=True):
        """The Series grouped by one key (a Series of the same labels, a list
        of keys, or the index with level=0); see _pd_groupby."""
        from ._pd_groupby import group_series
        return group_series(self, by, level, as_index, sort, group_keys, observed, dropna)

    def memory_usage(self, index=True, deep=False):
        """The bytes pandas counts for the values (and the index); see
        _pd_info."""
        if deep:
            INF.check_deep("Series.memory_usage(deep=True)", [self._pd_col], self._pd_index if index else None)
        return INF.column_nbytes(self._pd_col) + (INF.index_nbytes(self._pd_index) if index else 0)

    def info(self, verbose=None, buf=None, max_cols=None, memory_usage=None, show_counts=True):
        return INF.series_info(self, verbose, buf, max_cols, memory_usage, show_counts)

    # --- reprs -------------------------------------------------------------

    def __repr__(self):
        return _pd_repr.series_repr(self)

    __str__ = __repr__

    def to_string(self, *args, **kwargs):
        if args or kwargs:
            raise _unsupported("Series.to_string arguments")
        return _pd_repr.series_repr(self, whole=True)


def _check_name(name, cls):
    """pandas' maybe_extract_name and validate_all_hashable: a Series' name
    is hashable."""
    try:
        hash(name)
    except TypeError:
        raise TypeError("%s.name must be a hashable type" % cls.__name__)


class _ObjectDtypeType(object):
    """numpy's dtype('O'), which Sagebrush's numpy lacks: prints as
    object, compares equal to object, 'O' and 'object'."""

    __slots__ = ()
    name = "object"
    kind = "O"

    def __repr__(self):
        return "dtype('O')"

    def __str__(self):
        return "object"

    def __eq__(self, other):
        return other is object or other is self or (isinstance(other, str) and other in ("O", "object"))

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return hash("object")


_ObjectDtype = _ObjectDtypeType()


def dtype_object(d):
    """The dtype object pandas shows for a column dtype."""
    if d in INTS or d in FLOATS or d == "bool":
        return np.dtype(d)
    from ._pd_category import CategoricalDtype
    return d if d is STR or d is DT or isinstance(d, CategoricalDtype) else _ObjectDtype


def _astype(col, dtype):
    return astype_column(col, dtype)


def _export(col, what, readonly=True):
    """to_numpy()/.values of one column: a read-only copy of a numeric
    column (r7 §C3's table). A str column without missing values gives a
    '<U' array of its strings, where pandas gives an object array
    (Sagebrush's numpy has no object dtype yet); an object column gives an
    object array of its values; str with missing values are rejected, and so
    is a datetime column: pandas gives a numpy datetime64 array, which
    Sagebrush's numpy doesn't have yet (never the microsecond ints in its
    place)."""
    if col.dtype is DT:
        raise _unsupported("%s of a datetime64[us] column (Sagebrush's numpy has no datetime64 yet)" % what)
    if col.dtype is STR:
        if any(is_missing(v) for v in col._pd_values):
            raise _unsupported("%s of a str column with missing values (pandas gives an object array; Sagebrush's numpy has no object dtype yet)" % what)
        return np.array(list(col._pd_values), dtype=str) if len(col) else np.array([], dtype="<U1")
    if col.dtype == "object":
        a = np.empty(len(col), dtype=object)
        for i, v in enumerate(col._pd_values):
            a[i] = v
    elif col.is_list:
        raise _unsupported("%s of a %s column" % (what, col.dtype))
    else:
        a = col._pd_values.copy()
    if readonly:
        a.flags.writeable = False
    return a


def bits(values, other, kind, op):
    """&, | or ^ of an array of integers or booleans with an array or a number of dtype kind `kind`: integers for two
    integers, booleans for any other pair, as pandas."""
    r = {"and": np.bitwise_and, "or": np.bitwise_or, "xor": np.bitwise_xor}[op](values, other)
    return r if kind != "b" and values.dtype.kind != "b" else r.astype(bool)


def take_positions(indices, index):
    """take's positions: numbers as integers (a float truncated), negative
    ones from the end, each within the selected axis."""
    n = len(index)
    if isinstance(indices, (Series, Index, np.ndarray)):
        indices = indices.tolist()
    scalar = not isinstance(indices, (list, tuple, range))
    out = []
    for i in ([indices] if scalar else indices):
        i = _intp(unzero(i))
        if i < -n or i >= n:
            raise IndexError("indices are out-of-bounds")
        out.append(i + n if i < 0 else i)
    if scalar:
        # pandas 3.1 checks bounds first, then fails to build an index from
        # the single label. A RangeIndex needs no materialized labels.
        if isinstance(index, RangeIndex):
            raise TypeError("len() of unsized object")
        from ._pd_interval import IntervalIndex
        label = index[out[0]]
        if isinstance(index, IntervalIndex):
            raise TypeError("Index(...) must be called with a collection of some kind, %s was passed" % label.left)
        dtype = index._pd_column().dtype
        if dtype is STR or dtype is DT:
            name = "numpy.datetime64" if dtype is DT else type(label).__name__
            raise TypeError("Argument 'values' has incorrect type (expected numpy.ndarray, got %s)" % name)
        raise AssertionError(type(label))
    return out


def _intp(v):
    # (one position as numpy's cast to intp: a float truncates, NaN and None are int()'s errors)
    if v is None:
        raise TypeError("int() argument must be a string, a bytes-like object or a real number, not 'NoneType'")
    if isinstance(v, (float, np.floating)) and v != v:
        raise ValueError("cannot convert float NaN to integer")
    if isinstance(v, (str, bool, int, float, np.integer, np.floating, np.bool_)):
        return int(v)
    raise TypeError("int() argument must be a string, a bytes-like object or a real number, not '%s'" % type(v).__name__)


def object_filled(col, na_value):
    """An object column with its missing values replaced by na_value, still
    object (a frame's to_numpy() without dtype: pandas' object block, filled;
    NaN as na_value too)."""
    return Column("object", [na_value if m else v for v, m in zip(col.tolist(), col.isna().tolist())])


def with_na_value(col, na_value):
    """col with its missing values replaced by na_value (to_numpy's), the
    dtype kept where it holds the value (a float column filled with an int
    stays float64), else inferred."""
    missing = col.isna().tolist()
    if not any(missing):
        return col
    vals = [na_value if m else v for v, m in zip(col.tolist(), missing)]
    d = infer(vals)
    if d in ("int64", "float64") and col.dtype in FLOATS:
        d = col.dtype
    return column_from(vals, d)


def export_as(cols, dtype, what, n=None):
    """to_numpy(dtype=) of columns, as a new 2-D array: numeric and bool
    columns converted one by one with numpy's casts (NaN to an integer
    dtype as numpy's, with its RuntimeWarning), str, object and category
    columns through an object array of their values (numpy's errors, as
    pandas'), str columns as their '<U' array for dtype=str. dtype=object
    and datetime columns are refused. n: the number of rows (a frame's, which
    has them without columns)."""
    if dtype is object or (isinstance(dtype, str) and dtype in ("O", "object")):
        raise _unsupported("%s with dtype=object (Sagebrush's numpy has no object dtype yet)" % what)
    n, m = (len(cols[0]) if cols else n or 0), len(cols)
    if dtype is str or (isinstance(dtype, str) and dtype in ("str", "U", "<U")):
        if cols and all(c.dtype is STR for c in cols):
            parts = [_export(c, what, False) for c in cols]
            return np.array([[p[i] for p in parts] for i in range(n)], dtype=str) if n else np.empty((0, m), dtype="<U1")
        if any(c.is_list or c.dtype is DT for c in cols):
            raise _unsupported("%s of str mixed with other columns, or of object or datetime columns" % what)
        if cols and all(is_numpy_numeric(c) for c in cols):
            if all(c.dtype == cols[0].dtype for c in cols):
                # Preserve NumPy's Unicode capacity, including room for later assignment.
                return _stacked(cols, cols[0]._pd_values.dtype, n).astype(str)
            # Different numeric blocks pass through Python scalars, preserving float32's full value.
            parts = [[str(v) for v in c._pd_values.tolist()] for c in cols]
        else:
            parts = [c._pd_values.astype(str) for c in cols]
        return np.array([[p[i] for p in parts] for i in range(n)], dtype=str) if n and m else np.empty((n, m), dtype="<U1")
    target = np.dtype(dtype)
    if target.kind not in "biuf":
        raise _unsupported("%s with dtype=%s" % (what, target))
    if any(c.dtype is DT for c in cols):
        raise _unsupported("%s of datetime columns to a numeric dtype (Sagebrush's numpy has no datetime64 yet)" % what)
    return _stacked(cols, target, n)


NO_COPY = ("Unable to avoid copy while creating an array as requested.\n"
           "If using `np.array(obj, copy=False)` replace it with `np.asarray(obj)` to allow a copy when needed (no behavior change in NumPy 1.x).\n"
           "For more details, see https://numpy.org/devdocs/numpy_2_0_migration_guide.html#adapting-to-changes-in-the-copy-keyword.")


def numeric_na_value(v):
    """Whether to_numpy's na_value (with a dtype) is one Sagebrush fills as
    pandas does: none given, or a number (None or a str pandas casts with
    the values, each with its own errors)."""
    return v is RS.NO_VALUE or (isinstance(v, (int, float, np.integer, np.floating)) and not isinstance(v, bool)) or \
        isinstance(v, (bool, np.bool_))


def numeric_kind(dtype):
    """Whether to_numpy's dtype is a bool or number one (the targets filled_cast handles); str and object keep
    master's path."""
    if dtype is object or dtype is str or (isinstance(dtype, str) and dtype in ("O", "object", "str", "U", "<U")):
        return False
    try:
        return np.dtype(dtype).kind in "biufc"
    except Exception:
        return False


def is_numpy_numeric(col):
    return col.dtype in INTS or col.dtype in FLOATS or col.dtype == "bool"


def filled_cast(col, dtype, na_value, what):
    """to_numpy(dtype=, na_value=) of one column, in pandas' order, as a new
    1-D array: a str or object column fills its missing values first, then
    numpy casts it (checked); a category column (an extension array) is cast
    first, then na_value is set where values are missing, converted even
    when none are (so an invalid na_value raises, as pandas'); a numeric one
    whose values can't hold na_value (None, a str) is cast first, then
    na_value set if any are missing (see set_na)."""
    from ._pd_category import CategoricalDtype
    missing = col.isna()
    if col.is_list:
        if isinstance(na_value, np.generic) and missing.any() and np.dtype(dtype).kind != "i":
            # (a NumPy scalar in an object array is cast as numpy casts it there: unchecked into an unsigned, float,
            # complex or bool dtype (np.float32(-1.5) into uint8 is 255); into a signed one it is checked, in place
            # with the other values (their order of errors), by the general path below)
            vals = [0 if m else v for v, m in zip(col.tolist(), missing.tolist())]
            a = export_as([Column("object", vals)], dtype, what)[:, 0].copy()
            a[missing] = np_scalar_cast(na_value, a.dtype)
            return a
        vals = [na_value if m else v for v, m in zip(col.tolist(), missing.tolist())]
        return export_as([Column("object", vals)], dtype, what)[:, 0]
    a = export_as([col], dtype, what)[:, 0].copy()
    if isinstance(col.dtype, CategoricalDtype) or missing.any():
        set_na(a, missing, na_value)
    return a


def _round_to_bits(n, bits):
    """The int n rounded to bits significant bits, half to even (exact, so float() of it is then exact)."""
    m = abs(n)
    shift = m.bit_length() - bits
    if shift <= 0:
        return n
    q, r = divmod(m, 1 << shift)
    half = 1 << (shift - 1)
    if r > half or (r == half and q & 1):
        q += 1
    return (q << shift) * (1 if n >= 0 else -1)


def np_scalar_cast(v, dtype):
    """A NumPy scalar cast to dtype as numpy casts it (unchecked); a NumPy
    integer through its exact Python int (a uint64 past 2**53 too): modulo
    2**bits into an unsigned dtype, float() into a float one, bool()."""
    dtype = np.dtype(dtype)
    if isinstance(v, np.integer):
        n = int(v)
        if dtype.kind == "u":
            return np.array(n % (1 << (8 * dtype.itemsize)), dtype=np.uint64).astype(dtype)[()] if n % (1 << (8 * dtype.itemsize)) < 2 ** 53 \
                else np.array([n % (1 << (8 * dtype.itemsize))], dtype=object).astype(dtype)[0]
        if dtype.kind in "fc":
            if dtype.itemsize in (4, 8) and dtype.kind + str(dtype.itemsize) in ("f4", "c8"):
                # (float32 rounded once from the exact int, as numpy's cast: through float64 first, a value past 2**53
                # would round twice and could land one float32 step off)
                n = _round_to_bits(n, 24)
            return np.array(float(n)).astype(dtype)[()]
        if dtype.kind == "b":
            return np.bool_(n != 0)
    return np.array(v).astype(dtype)[()]


def set_na(a, where, na_value):
    """a[where] = na_value as numpy's assignment: the value converted to a's
    dtype even where nothing is selected; a Python value as int() or float()
    would (None into an integer dtype is a TypeError, 300 or -1.5 into uint8
    an OverflowError, "7" is 7), a NumPy scalar by numpy's cast (with its
    warning)."""
    if isinstance(na_value, np.generic):
        v = np_scalar_cast(na_value, a.dtype)
    elif isinstance(na_value, float) and a.dtype.kind in "fc":
        v = np.array(na_value).astype(a.dtype)[()]
    else:
        v = np.array([na_value], dtype=object).astype(a.dtype)[0]
    if where.any():
        a[where] = v


def numpy_into_float32(col, v):
    """Whether to_numpy fills a float32 column with a NumPy number: into a
    float or complex target (or none), pandas casts first and sets the
    number in the result, rounded once from its exact value. (A Python int
    or float, or a float64 column, is filled first: rounded to the column's
    dtype, then to the target. Into an integer target pandas' result depends
    on the value; master's path is kept there.)"""
    return str(col.dtype) == "float32" and isinstance(v, (np.integer, np.floating))


def na_kept(v, cols):
    """Whether DataFrame.to_numpy's result may be pandas' read-only view with
    this na_value: none given, or NaN with only float columns (pandas copies
    for any other na_value, NaN into int and bool columns too)."""
    return v is RS.NO_VALUE or (isinstance(v, (float, np.floating)) and v != v and all(c.dtype in FLOATS for c in cols))


def numeric_target(dtype, what):
    """__array__'s dtype as a numpy dtype: bool, integer or float (numpy
    can't take a string or object array from __array__ here)."""
    d = np.dtype(dtype)
    if d.kind not in "biuf":
        raise _unsupported("%s with dtype=%s" % (what, d))
    return d


def holds_as(col, dtype):
    """Whether col's values are already a numpy array of dtype (pandas'
    export is then a view of them)."""
    d = col.dtype
    return (d in INTS or d in FLOATS or d == "bool") and np.dtype(d) == dtype


def is_int_target(dtype):
    """Whether to_numpy's dtype is a numpy integer one."""
    if dtype is object or dtype is str or (isinstance(dtype, str) and dtype in ("O", "object", "str", "U", "<U")):
        return False
    return np.dtype(dtype).kind in "iu"


def _category_dtype(c):
    """The dtype a category column brings to pandas' interleave: its
    categories' numeric dtype (float64 for a column of only missing values,
    whose categories pandas infers from NaN), or None for object."""
    cats = c.dtype.categories._pd_column()
    if not len(cats):
        return np.dtype("float64") if len(c) else None
    if cats.is_list or not (cats.dtype in INTS or cats.dtype in FLOATS or cats.dtype == "bool"):
        return None
    return np.dtype(cats.dtype)


def common_dtype(cols):
    """pandas' interleaved dtype of a frame's columns (float64 without
    columns): numpy's result_type of their dtypes, a category column's
    being its categories'; None (object) when a column is str, object or
    datetime, bool is mixed with numbers, or every column has one and the
    same category dtype."""
    from ._pd_category import CategoricalDtype
    if not cols:
        return np.dtype("float64")
    cat = [isinstance(c.dtype, CategoricalDtype) for c in cols]
    if len(cols) > 1 and all(cat) and all(c.dtype == cols[0].dtype for c in cols):
        return None
    dts = []
    for c, is_cat in zip(cols, cat):
        if is_cat:
            d = _category_dtype(c)
        elif c.is_list or not (c.dtype in INTS or c.dtype in FLOATS or c.dtype == "bool"):
            d = None
        else:
            d = np.dtype(c.dtype)
        if d is None:
            return None
        dts.append(d)
    bools = [d.kind == "b" for d in dts]
    if any(bools) and not all(bools):
        return None
    return np.result_type(*dts)


def interleaved(cols, n, what):
    """A frame's values as pandas interleaves them before a cast (columns
    of different dtypes, or more than one category column): in their
    common dtype, or an object array of their values (so numpy's checked
    casts of Python values apply). Datetime columns are refused."""
    from ._pd_category import CategoricalDtype
    if any(c.dtype is DT for c in cols):
        raise _unsupported("%s of a frame mixing datetime columns with others" % what)
    common = common_dtype(cols)
    if common is not None:
        a = np.empty((n, len(cols)), dtype=common)
        for j, c in enumerate(cols):
            vals = category_numbers(c) if isinstance(c.dtype, CategoricalDtype) else c._pd_values
            if vals is None:
                # (bool categories with missing values: their object values cast, NaN to True as numpy's bool())
                vals = np.empty(len(c), dtype=object)
                for i, v in enumerate(c.tolist()):
                    vals[i] = v
            a[:, j] = vals.astype(common)
        return a
    o = np.empty((n, len(cols)), dtype=object)
    for j, c in enumerate(cols):
        for i, v in enumerate(c.tolist()):
            o[i, j] = v
    return o


def category_numbers(c):
    """A category column's values as pandas takes them from numeric or bool
    (or no) categories: in the categories' dtype, or float64 with NaN where
    values are missing; None for other categories, and for bool ones with
    missing values (object)."""
    cats = c.dtype.categories._pd_column()
    codes = c._pd_codes
    if not len(cats):
        return np.full(len(codes), np.nan)
    if cats.is_list or not (cats.dtype in INTS or cats.dtype in FLOATS or cats.dtype == "bool"):
        return None
    missing = codes < 0
    if cats.dtype == "bool" and missing.any():
        return None
    vals = cats._pd_values[np.where(missing, 0, codes)]
    if missing.any():
        vals = vals.astype("float64")
        vals[missing] = np.nan
    return vals


def _stacked(cols, dtype, n=0):
    from ._pd_category import CategoricalDtype
    a = np.empty((len(cols[0]) if cols else n, len(cols)), dtype=dtype)
    for j, c in enumerate(cols):
        nums = category_numbers(c) if isinstance(c.dtype, CategoricalDtype) else None
        if isinstance(c.dtype, CategoricalDtype) and c.dtype.categories._pd_column().dtype is DT:
            # Datetime categories cast stored ticks, including NaT's integer sentinel.
            codes = c._pd_codes
            cats = c.dtype.categories._pd_column()._pd_values
            nums = np.full(len(codes), -(2 ** 63), dtype=np.int64)
            valid = codes >= 0
            nums[valid] = cats[codes[valid]]
        if nums is not None:
            a[:, j] = nums.astype(dtype)
        elif c.is_list or not (c.dtype in INTS or c.dtype in FLOATS or c.dtype == "bool"):
            # (str, object and category values one by one into an object array, cast by numpy as pandas' are)
            vals = c.tolist()
            o = np.empty(len(vals), dtype=object)
            for i, v in enumerate(vals):
                o[i] = v
            a[:, j] = o.astype(dtype)
        else:
            a[:, j] = c._pd_values.astype(dtype)
    return a


def _is_listlike(value):
    return isinstance(value, (list, tuple, range, Series, Index)) or isinstance(value, np.ndarray) and value.ndim


def _hold_value(value):
    # (a list-like value as check_hold takes it: a Series' or an Index's values as a numpy array, pandas'
    # extract_array; an object or str one's as an object array)
    if isinstance(value, (Series, Index)):
        col = value._pd_col if isinstance(value, Series) else value._pd_column()
        d = col.dtype
        if isinstance(d, str) and (d in INTS or d in FLOATS or d == "bool"):
            return np.asarray(col._pd_values)
        vals = col.tolist()
        a = np.empty(len(vals), dtype=object)
        for i, v in enumerate(vals):
            a[i] = v
        return a
    if isinstance(value, range):
        return list(value)
    return value



def _values_at(value, positions, labels):
    # (value's values at positions (-1 a missing value) labelled by labels, missing in the dtype's way as pandas'
    # reindex makes them: _pd_reindexed_column_at)
    from . import _pd_category as CT
    d = value._pd_col.dtype
    if isinstance(value._pd_col, CT.CatColumn) or not (d == "object" or d == "bool" or d in INTS or d in FLOATS or
                                                        d is STR or d is DT):
        return Series._pd_new(value._pd_column_at(positions), labels, value._pd_name)
    return Series._pd_new(value._pd_reindexed_column_at(positions), labels, value._pd_name)


def aligned(value, labels):
    """The Series value on labels (an Index), as pandas' setting with .loc
    (df[col] =, and the constructors' index=) aligns one: its reindex.
    The value as it is where its index equals labels (same_labels), else
    each label found as get_indexer finds it, a label it lacks missing
    (an int64 Series becomes float64, a bool one object; a datetime or
    str one keeps its dtype); a ValueError where the value's labels
    repeat."""
    src = value._pd_index
    look = labels
    if same_labels(src, labels):
        return value
    if not unique_labels(src):
        # (checked on the labels as given, before any date parsing: parsed labels equal to repeated dates would
        # otherwise take the equal-index shortcut and set the repeated values silently)
        raise ValueError("cannot reindex on an axis with duplicate labels")
    if isinstance(src, DatetimeIndex) and not isinstance(labels, DatetimeIndex) and labels.dtype is STR:
        # (pandas' reindex first parses string labels as dates on a DatetimeIndex: all of them or none (' ' none), a
        # missing one NaT, so it takes the value at NaT; s[mask] = value joins without parsing, _mask_aligned.  A
        # date format Sagebrush doesn't parse ('2024/01/01') stays refused (DatetimeIndex's
        # NotImplementedError), never looked up as a string)
        if not any(_reads_nat_alone(v) for v in labels.tolist()):
            try:
                look = DatetimeIndex(labels.tolist())
            except (TypeError, ValueError):
                pass
    positions = reindexer(src, look)
    if positions is None:
        return value if look is labels else _values_at(value, list(range(len(src))), labels)
    return _values_at(value, positions, labels)


def _reads_nat_alone(v):
    # (a string Sagebrush reads as NaT that pandas doesn't parse as a time, ' ' or ' NaT ': pandas then parses none of
    # the labels)
    if not isinstance(v, str) or v in NAT_STRINGS:
        return False
    from ._pd_datetime import Timestamp
    try:
        return Timestamp(v) is NaT
    except Exception:
        return False


def _by_position(positions, value, n):
    # (pandas' errors where s[mask] = Series sets the values by position (_mask_aligned) and their number isn't the
    # positions': numpy's where the value has the Series' length)
    if len(value) != len(positions):
        if len(value) == n:
            raise ValueError("setting an array element with a sequence.")
        raise ValueError("cannot set using a list-like indexer with a different length than the value")


def _mask_aligned(value, labels, partial):
    """The Series value on labels (the Series' whole index), as pandas'
    s[mask] = value aligns it (a left join of labels with the value's
    index, join_positions): the value as it is where labels equal its
    index; None where the join repeats a label (pandas then sets the
    values by position, as .iloc).  A float index of NaNs alone equals a
    DatetimeIndex of NaTs, not the other way: there pandas sets a part of
    the Series (of more than one value) only with numpy's ValueError.
    Where one index is all tuples and the other not, pandas' MultiIndex
    join (all_tuples)."""
    if same_labels(labels, value._pd_index):
        if partial and len(labels) > 1 and not same_labels(value._pd_index, labels):
            raise ValueError("setting an array element with a sequence.")
        return value
    src = value._pd_index
    if all_tuples(labels) != all_tuples(src):
        # (pandas joins an index of tuples alone as a MultiIndex: against another index, its NotImplementedError where
        # that one repeats a label; else on the Series' tuples nothing found, on the value's the values by position)
        if not unique_labels(src if all_tuples(labels) else labels):
            raise NotImplementedError("Index._join_level on non-unique index is not implemented")
        return _values_at(value, [-1] * len(labels), labels) if all_tuples(labels) else None
    rows = join_positions(labels, src)
    if any(len(r) > 1 for r in rows):
        return None
    return _values_at(value, [r[0] if r else -1 for r in rows], labels)


def _dict_series(keys, values):
    """The Series Series(dict, index=) without dtype= reindexes on index
    (#17987): the values, their dtype inferred from all of them, on
    Index(keys) as pandas infers it (inferred_index: None and NaT keys
    alone a DatetimeIndex of NaTs); None where it looks each label up as
    a key: no keys; keys all Timestamps (_dated_labels: labels it doesn't
    read as times are looked up as given, so none is found); keys whose
    index or values Sagebrush doesn't hold together (a uint8 among ints,
    an int beyond 2**53 among them: the values selected may still be
    held)."""
    from ._pd_datetime import Timestamp
    if not keys or all(isinstance(k, Timestamp) and k is not NaT for k in keys):
        return None
    try:
        return Series._pd_new(column_from(values), inferred_index(keys))
    except NotImplementedError:
        return None


def _as_array(value):
    # (a list-like as pandas' asarray_tuplesafe makes it: numpy's array, a 2-D one's rows as tuples, a ragged list
    # an object array of its values)
    if isinstance(value, range):
        return np.asarray(value)
    vals = list(value)
    if not any(isinstance(v, (list, tuple, np.ndarray)) for v in vals):
        a = np.asarray(vals)
        # (strings stay objects: numpy's str array is pandas' object one)
        return np.asarray(vals, dtype=object) if a.dtype.kind in "US" else a
    try:
        a = np.asarray(vals)
    except ValueError:
        a = None
    if a is not None and a.ndim == 1:
        return a
    if a is not None and a.ndim == 2:
        vals = [tuple(r) for r in a.tolist()]
    elif a is not None and a.ndim > 2:
        return a
    out = np.empty(len(vals), dtype=object)
    for i, v in enumerate(vals):
        out[i] = v
    return out


def _where_nested(value, dtype, whole):
    """A list or tuple of nested lists as pandas' where takes it into a
    Series of dtype (whole: one per row of the Series): rows of equal length
    as tuples (refused by a numeric or bool Series, as pandas'), a nesting of
    one value each its innermost value (only for the whole Series: pandas'
    answer otherwise depends on numpy's broadcasting); else as given."""
    if not any(isinstance(v, (list, tuple)) for v in value):
        return value
    try:
        a = np.asarray(value, dtype=object)
    except ValueError:
        return value
    if a.ndim == 2:
        rows = [tuple(r) for r in a.tolist()]
        if dtype == "object":
            return rows
        raise TypeError("Invalid value '[%s]' for dtype '%s'" % (" ".join(repr(r) for r in rows), dtype))
    if a.ndim >= 3 and all(d == 1 for d in a.shape[1:]):
        if not whole:
            raise _unsupported("Series[mask] = a nested list-like of other than the Series' length")
        return a.reshape(len(a)).tolist()
    return value


def _broadcast(value, n):
    from ._pd_frame import DataFrame
    from . import _pd_category as CT
    if isinstance(value, DataFrame):
        raise _unsupported("setting a Series from a DataFrame")
    if isinstance(value, (Series, Index)):
        vals = value.tolist()
    elif isinstance(value, CT.Categorical):
        raise CT.refuse("setting values from a Categorical")
    elif isinstance(value, np.ndarray):
        vals = value.tolist()
    elif isinstance(value, (list, tuple, range)):
        vals = list(value)
    else:
        return [value] * n
    if len(vals) != n:
        raise ValueError("cannot set using a list-like indexer with a different length than the value")
    return vals


def _head_positions(n, k):
    k = int(k)
    return list(range(min(k, n))) if k >= 0 else list(range(max(n + k, 0)))


def _tail_positions(n, k):
    k = int(k)
    if k == 0:
        return []
    return list(range(max(n - k, 0), n)) if k > 0 else list(range(min(-k, n), n))


def _sample_positions(n, k, frac, replace, weights, random_state, axis, ignore_index, owner):
    k, random_state = unzero(k), unzero(random_state)
    if frac is not None or replace or weights is not None or ignore_index or axis not in (None, 0, "index", "rows"):
        raise _unsupported("%s.sample(frac=, replace=, weights=, axis=, ignore_index=)" % owner)
    if k is None:
        k = 1
    if not isinstance(k, int) or k < 0:
        raise ValueError("Only integers accepted as `n` values")
    if k > n:
        raise ValueError("Cannot take a larger sample than population when 'replace=False'")
    if random_state is not None and not isinstance(random_state, int):
        raise _unsupported("%s.sample(random_state=) other than an int or None" % owner)
    rs = np.random.RandomState(random_state)
    return [int(i) for i in rs.permutation(n)[:k]]


class _SeriesILoc(object):
    __slots__ = ("_pd_obj",)

    def __init__(self, obj):
        self._pd_obj = obj

    def __getitem__(self, key):
        key = unzero(key)
        s = self._pd_obj
        return s._pd_select(*X.iloc_positions(key, len(s)))

    def __setitem__(self, key, value):
        key, value = unzero(key), unzero(value)
        s = self._pd_obj
        positions, scalar = X.iloc_set_positions(key, len(s))
        if X.is_bool_key(key) and _is_listlike(value) and len(value) == len(s) != len(positions):
            # (a value of the mask's length set at fewer positions: numpy's boolean assignment, whose message this
            # is; another length is pandas' own ValueError)
            raise ValueError("setting an array element with a sequence.")
        s._pd_set_positions(positions, value, scalar=scalar)


class _SeriesLoc(object):
    __slots__ = ("_pd_obj",)

    def __init__(self, obj):
        self._pd_obj = obj

    def __getitem__(self, key):
        key = unzero(key)
        s = self._pd_obj
        return s._pd_select(*X.loc_positions(s._pd_index, key, True))

    def __setitem__(self, key, value):
        key, value = unzero(key), unzero(value)
        s = self._pd_obj
        if X.is_scalar_key(key):
            X.refuse_bool_setter(s._pd_index, key)
            s._pd_set_labels(key, value, align=True)
            return
        positions, scalar = X.loc_positions(s._pd_index, key)
        s._pd_set_positions(positions, value, align=not scalar, scalar=scalar)


def diff_column(col, periods):
    """Column.diff: float64 (float32 for a float32 column, computed in it),
    NaN where the value `periods` away is missing or past either end, as pandas
    3.1: an int8 or int16 column's differences exact, in float32; an int32,
    int64 or unsigned one's subtracted in its own dtype, wrapping (a uint8
    0 after 1 is 255), then float64."""
    if isinstance(periods, bool) or not isinstance(periods, (int, np.integer)):
        raise ValueError("periods must be an integer")
    periods = int(periods)
    if col.dtype is DT:
        raise _unsupported("diff of a datetime64[us] column (a Timedelta column)")
    if col.dtype not in INTS and col.dtype not in FLOATS:
        raise _unsupported("diff of a %s column" % (col.dtype,))
    # (periods past a C ssize_t: pandas' OverflowError for a signed int or a float column; an unsigned one's
    # differences are all missing, as pandas')
    if not -(1 << 63) <= periods < 1 << 63 and not col.dtype.startswith("uint"):
        raise OverflowError("Python int too large to convert to C ssize_t")
    small = col.dtype in ("int8", "int16")
    d = "float32" if col.dtype == "float32" or small else "float64"
    if col.dtype == "int64":
        # (each difference exact, a Python int, then rounded once to float64: one past 2**53, as -(2**53) to 1, is
        # pandas' float64 nearest it, never a wide-int refusal; elements past 2**53, whose difference could wrap,
        # Sagebrush refuses before this)
        x = col._pd_values.tolist()
        n = len(x)
        out = [np.nan] * n
        if periods >= 0 and periods < n:
            for i in range(periods, n):
                out[i] = float(x[i] - x[i - periods])
        elif periods < 0 and -periods < n:
            for i in range(n + periods):
                out[i] = float(x[i] - x[i - periods])
        return Column(d, np.array(out, dtype=d))
    # (the subtraction's dtype: a float's own result dtype, int64 for a small int, else the int's own, wrapping)
    v = col._pd_values.astype(d if col.dtype in FLOATS else "int64" if small else col.dtype)
    n = len(v)
    out = np.full(n, np.nan, dtype=d)
    with np.errstate(over="ignore"):
        if periods >= 0 and periods < n:
            out[periods:] = (v[periods:] - v[:n - periods]).astype(d)
        elif periods < 0 and -periods < n:
            out[:n + periods] = (v[:n + periods] - v[-periods:]).astype(d)
    return Column(d, out)


class _DatetimeProperties(object):
    """Series.dt for a datetime64[us] Series: year, month and day (int32,
    or float64 with NaN when there's a NaT, as pandas), and strftime."""

    __slots__ = ("_pd_s",)

    def __init__(self, s):
        self._pd_s = s

    def _pd_field(self, f):
        s = self._pd_s
        ts = s._pd_col.tolist()
        if any(t is NaT for t in ts):
            col = Column("float64", np.array([np.nan if t is NaT else float(FIELDS[f](t)) for t in ts], dtype=np.float64))
        else:
            col = Column("int32", np.array([FIELDS[f](t) for t in ts], dtype=np.int32))
        return Series._pd_new(col, s._pd_index.copy(), s._pd_name)

    year = property(lambda self: self._pd_field("year"))
    month = property(lambda self: self._pd_field("month"))
    day = property(lambda self: self._pd_field("day"))
    hour = property(lambda self: self._pd_field("hour"))
    minute = property(lambda self: self._pd_field("minute"))
    second = property(lambda self: self._pd_field("second"))

    def strftime(self, date_format):
        s = self._pd_s
        return Series._pd_new(Column(STR, [np.nan if t is NaT else t.strftime(date_format) for t in s._pd_col.tolist()]), s._pd_index.copy(), s._pd_name)

    def __getattr__(self, name):
        raise unsupported_name("Series.dt.%s" % name)
