"""DataFrame (plan-pandas-m1-r1 §0, §2; r7 §C).

A DataFrame is a list of columns (_pd_column), the Index of their labels
and the row Index, every column of the row Index's length.  Everything
derived from a frame is an eager copy (Copy-on-Write, r7 §C3).
"""

import math
import operator

import numpy as np

from ._pd_errors import unsupported_name, hint, NotInSagebrushYet, context
from ._pd_column import Column, column_from, column_of_rows, refuse_complex_column, set_values, check_hold, enlarge_column, enlarge_empty, enlarge_warn
from ._pd_dtypes import STR, INTS, SMALL_INTS, FLOATS, infer, is_missing, refuse_complex, resolve_dtype, listed, unzero
from ._pd_index import Index, RangeIndex, default_index, ensure_index, appended
from ._pd_series import Series, aligned, _ctor_aligned, _hold_value, _astype, _broadcast, _head_positions, _tail_positions, _sample_positions, dtype_object, diff_column, \
    with_na_value, object_filled, export_as, is_int_target, take_positions, numeric_target, holds_as, NO_COPY, interleaved, common_dtype, numeric_na_value, na_kept, filled_cast, set_na, numeric_kind, numpy_into_float32
from ._pd_datetime import DT, NAT_INT, Timestamp, NaT, to_us
from .errors import _INPLACE, inplace_given
from . import _pd_indexing as X
from . import _pd_reduce as R
from . import _pd_repr
from . import _pd_sort as S
from . import _pd_reshape as RS
from . import _pd_combine as CB
from . import _pd_info as INF
from . import _pd_stats as ST

__all__ = ["DataFrame"]

# Unknown Unicode layout can retain either truth value of the base sharing flag.
_SHARED_LAYOUT_UNKNOWN = 2


def _unsupported(what):
    return NotImplementedError("pandas.%s is not in Sagebrush's pandas 0.x subset" % what)


def _is_scalar(v):
    return X.is_scalar_key(v) and not isinstance(v, (Index, Series, DataFrame))


def _by_label(d, labels):
    # (a dict by label, each missing key as labels' own missing label of its kind: pandas looks a NaN key up in an
    # index by value, whichever NaN object it is)
    own = dict((CB.join_key(lab), lab) for lab in labels if is_missing(lab))
    if not own:
        return d
    return dict((own.get(CB.join_key(k), k) if is_missing(k) else k, v) for k, v in d.items())


def _union(indexes):
    """The union of differently-labelled indexes, sorted where it can be
    (pandas' default for dict-of-Series alignment)."""
    seen = {}
    for idx in indexes:
        for lab in idx.tolist():
            if lab not in seen:
                seen[lab] = True
    labels = list(seen)
    try:
        labels = sorted(labels)
    except TypeError:
        pass
    return Index(labels)


def _missing_like(col, m):
    """m missing values in col's dtype as pandas 3.1 fills a reindexed one:
    a float, datetime, str or category column keeps its dtype, an integer
    one is float64, any other object."""
    from ._pd_category import CatColumn
    if isinstance(col, CatColumn):
        return CatColumn(col.dtype, np.full(m, -1, dtype=col._pd_codes.dtype))
    d = col.dtype
    if d is DT:
        return Column(DT, np.full(m, NAT_INT, dtype=np.int64))
    if d is STR:
        return Column(STR, [np.nan] * m)
    if d in FLOATS:
        return column_from([np.nan] * m, d)
    return column_from([np.nan] * m, "float64" if d in INTS else "object")


def _promoted(ds, floats_first=False):
    """numpy's promotion of the dtypes ds, one after another; floats_first:
    the float dtypes first, as NumPy's result_type of them all (int16,
    uint16 and float32 give float32, not int32 then float64).  int64 with
    uint64 is float64."""
    if floats_first:
        ds = [d for d in ds if d in FLOATS] + [d for d in ds if d not in FLOATS]
    r = ds[0]
    for d in ds[1:]:
        r = "float64" if {r, d} == {"int64", "uint64"} else r if d == r else str(np.result_type(r, d))
    return r


def _common_dtype(cols, row=None, refuse=True):
    """The dtype of a row (or a transposed column) across columns; row: the position of the one row read (iloc,
    loc), else the whole frame's (transpose; refuse=False: apply's rows, which pandas takes from the whole frame's
    values)."""
    ds = [c.dtype for c in cols]
    if not ds:
        return "object"
    from . import _pd_category as CT
    cats = [c._pd_dtype.categories._pd_column().dtype if isinstance(c, CT.CatColumn) else c.dtype for c in cols]
    if all(d == ds[0] for d in ds) and all(d == cats[0] for d in cats):
        return ds[0]
    if any(CT.is_category(d) for d in ds):
        # (categories of differing dtypes, or with other columns: pandas' CategoricalDtype._get_common_dtype, the
        # common dtype of the categories' dtypes and the other columns' (issue #15481))
        ds = cats
        if all(d is STR for d in ds):
            # (str categories with str columns: a row read (or apply's) is str; the transpose is object, pandas' values)
            return STR if row is not None or not refuse else "object"
        if all(d in INTS or d in FLOATS for d in ds) or all(d == "bool" for d in ds):
            d = ds[0] if all(d == ds[0] for d in ds) else str(np.result_type(*ds))
            if d in FLOATS:
                return d
            gaps = [c for c in cols if isinstance(c, CT.CatColumn)
                    and (c.isna().any() if row is None else int(c._pd_codes[row]) < 0)]
            if not gaps:
                return d
            if row is not None:
                # (one row read, a categorical's value missing there: pandas' row is float64 for integers, object
                # for bools, the NaN kept)
                return "float64" if d in INTS else "object"
            if d == "bool" or not refuse:
                # (the whole frame, a bool categorical with a missing value, or apply's rows with an integer one
                # (pandas casts its NaN to the integer, the other columns' values kept): object, as before)
                return "object"
            # (the whole frame: pandas casts the categorical's missing values to the integer dtype, with numpy's
            # invalid-cast warning, a value that isn't one: refused)
            raise _unsupported("DataFrame.T (and .values) of a categorical column holding missing values with a common dtype of %s (pandas casts them to it, with numpy's invalid-cast warning)" % d)
        return "object"
    if all(d in INTS or d in FLOATS for d in ds):
        # (numpy's promotion: uint8 with int64 is int64, any integer with float64 float64, float32 with int16
        # float32 but with int32 float64)
        return str(np.result_type(*ds))
    return "object"


def _is_cat_column(c):
    from ._pd_category import CatColumn
    return isinstance(c, CatColumn)


def _row_values(cols, i, dtype, python=False):
    if dtype in FLOATS:
        return [float(c.value(i)) if _is_cat_column(c) else float(c._pd_values[i]) for c in cols]
    if dtype == "object" and python:
        # (python: an object row as DataFrame.T makes it, through astype(object) of each column: Python scalars
        # (int, float, bool), not NumPy's; a row read by iloc keeps NumPy's, as pandas' fast_xs does)
        # (only the values of numeric and bool columns, a categorical's by its categories' dtype: an object column's
        # items, and an object categorical's labels, stay as they are, NumPy scalars too)
        from . import _pd_category as CT
        out = []
        for c in cols:
            v = c.value(i)
            d = c._pd_dtype.categories._pd_column().dtype if isinstance(c, CT.CatColumn) else c.dtype
            numeric = d in INTS or d in FLOATS or d == "bool"
            out.append(v.item() if numeric and isinstance(v, (np.integer, np.floating, np.bool_, np.complexfloating)) else v)
        return out
    return [c.value(i) for c in cols]


def _rows_column(values, want):
    """One column of records or rows: pandas makes the rows an object
    array, infers each column's dtype, then casts it to the dtype given (so
    1 with a missing value is 1.0 first, and '1.0' as str)."""
    from ._pd_category import is_category
    if want is None or want == "object" or is_category(want):
        return column_from(values, want)
    if want in INTS:
        # (an integer dtype: the inferred array's cast, with pandas' rules for an array (column_of_rows): its
        # errors in pandas' order, a NaN or None, an object array's values, a negative into an unsigned dtype)
        return column_of_rows(values, want)
    try:
        col = column_from(values)
    except NotImplementedError:
        # (an integer Sagebrush's int64 arrays can't hold (beyond 2**53): without a missing value pandas' inferred
        # column is int64, whose cast is the values' own)
        if any(is_missing(v) for v in values):
            raise
        return column_from(values, want)
    return _astype(col, want)


def _missing_column(n, want):
    """A column of n missing values for a label the data lacks, as pandas
    makes it: object without a dtype; an integer dtype can't hold NaN, so
    float64; a bool one is True (NaN cast); none at all keeps the dtype."""
    if not n:
        return column_from([], want)
    if want is None or want == "object":
        return Column("object", [np.nan] * n)
    if want in INTS:
        return Column("float64", np.array([float("nan")] * n, dtype=np.float64))
    return column_from([np.nan] * n, want)


def _column_of(values, dtype):
    if dtype in INTS or dtype in FLOATS or dtype == "bool":
        return Column(dtype, np.array(values, dtype=dtype))
    if dtype is DT:
        return Column(DT, np.array([to_us(v) for v in values], dtype=np.int64))
    return Column(dtype, list(values))


_HINT = hint("pandas.DataFrame")
_PLAIN_LABELS = (int, float, str, bytes, bool, type(None), Timestamp)


def _same_label(x, y):
    """Whether two labels (or names) are the same plain value of the same type
    (a float zero's sign included): never raises, and False for anything but a plain scalar (an array, an
    object whose == isn't a bool)."""
    if x is y:
        return True
    if type(x) is not type(y) or not (isinstance(x, _PLAIN_LABELS) or isinstance(x, (np.number, np.bool_))):
        return False
    try:
        same = x == y
        if not isinstance(same, (bool, np.bool_)):
            return False
        if isinstance(x, (float, np.floating)):
            # (-0.0 and 0.0 are different labels: the sign kept, as pandas keeps the func's)
            return (bool(same) and math.copysign(1.0, x) == math.copysign(1.0, y)) or (x != x and y != y)
        if isinstance(x, np.complexfloating):
            return bool(same) and all(math.copysign(1.0, p) == math.copysign(1.0, q)
                                      for p, q in ((x.real, y.real), (x.imag, y.imag)))
        return bool(same)
    except Exception:
        return False


def _same_index(a, b):
    """Whether index a is index b, or an equal one: the same class, name,
    dtype and labels (each the same plain value of the same type). Never
    raises: anything it can't compare safely counts as different."""
    if a is b:
        return True
    try:
        if type(a) is not type(b) or len(a) != len(b) or not _same_label(a.name, b.name):
            return False
        if type(a.dtype) is not type(b.dtype) or str(a.dtype) != str(b.dtype):
            return False
        return all(_same_label(x, y) for x, y in zip(a.tolist(), b.tolist()))
    except Exception:
        return False


def _apply_state(df):
    """What DataFrame.apply checks after each call of its func: the frame's
    list of columns, each column and its count of in-place writes, its index
    and columns objects and their names."""
    cols = df._pd_cols
    return (cols, list(cols), sum(map(_WRITES, cols)), df._pd_columns, df._pd_columns._pd_name, df._pd_index,
            df._pd_index._pd_name)


_WRITES = operator.attrgetter("_pd_writes")


def _apply_check(df, state):
    # (a func that changes the frame it is applied over: pandas reads some of the frame before the first call and
    # some as it is then, so Sagebrush refuses it rather than give a different result; a write anywhere else, to
    # the func's argument or another object, leaves the frame's columns and their counts of writes as they were.
    # cols == each compares the columns by identity, as Column has no __eq__; as each count only grows, their sum
    # is unchanged only when each is)
    cols, each, writes, columns, cname, index, iname = state
    if not (df._pd_cols is cols and df._pd_columns is columns and df._pd_index is index and cols == each
            and sum(map(_WRITES, cols)) == writes
            and (columns._pd_name is cname or _same_name(columns._pd_name, cname))
            and (index._pd_name is iname or _same_name(index._pd_name, iname))):
        raise NotImplementedError("DataFrame.apply: the function modified the DataFrame being applied over; "
                                  "Sagebrush does not support this")


def _same_name(a, b):
    # (the same object, or of one type and equal with each float's sign and nan-ness: 0.0 and -0.0 differ, as do
    # nan and -nan)
    if a is b:
        return True
    if type(a) is not type(b):
        return False
    if isinstance(a, tuple):
        return len(a) == len(b) and all(_same_name(x, y) for x, y in zip(a, b))
    if isinstance(a, (float, np.floating)):
        return ((a != a and b != b) or a == b) and math.copysign(1.0, a) == math.copysign(1.0, b)
    if isinstance(a, (complex, np.complexfloating)):
        return _same_name(float(a.real), float(b.real)) and _same_name(float(a.imag), float(b.imag))
    try:
        return bool(a == b)
    except Exception:
        return False


def _dict_series(d):
    # (a nested dict of DataFrame's data as a Series, as Series(d) makes it but without its refusal of complex values:
    # the frame refuses its column after the index selects the values, and after dtype=)
    keys = list(d.keys())
    from ._pd_series import _keys_index
    return Series._pd_new(column_from(list(d.values())), _keys_index(keys) if keys else default_index(0))


def _refuse_complex_columns(cols, want):
    # (columns inferred from a caller's rows: refused where pandas makes one complex)
    if not want:
        for c in cols:
            refuse_complex_column(c)


def _fill_shape(value):
    """The rectangular prefix of a fill's shape, and whether deeper dimensions are ragged."""
    if isinstance(value, np.ndarray):
        return tuple(value.shape), False
    if not isinstance(value, (list, tuple, range)):
        return (), False
    shapes = [_fill_shape(v) for v in value]
    if not shapes:
        return (0,), False
    common = []
    for i in range(min(len(shape) for shape, ragged in shapes)):
        if any(shape[i] != shapes[0][0][i] for shape, ragged in shapes):
            break
        common.append(shapes[0][0][i])
    ragged = any(ragged or shape != shapes[0][0] for shape, ragged in shapes)
    return (len(value),) + tuple(common), ragged


def _scalar_array_text(value):
    scalar = value.tolist()
    if isinstance(scalar, np.ndarray):
        if scalar.ndim != 0:
            raise ValueError("setting an array element with a sequence")
        return _scalar_array_text(scalar)
    if isinstance(scalar, (list, tuple, range)):
        raise ValueError("setting an array element with a sequence")
    if isinstance(scalar, bytes):
        # NumPy byte and object scalar arrays share this runtime representation, but export widths differ.
        raise _unsupported("DataFrame.to_numpy(dtype=str) with a bytes scalar-array element")
    if value.dtype == np.dtype("complex64") or isinstance(scalar, np.complex64):
        # Reuse the float32 scalar formatter for each component instead of widening its textual precision.
        real = str(np.float32(scalar.real))
        imag = str(np.float32(scalar.imag))
        real = real[:-2] if real.endswith(".0") else real
        imag = imag[:-2] if imag.endswith(".0") else imag
        return imag + "j" if real == "0" else "(" + real + ("" if imag.startswith("-") else "+") + imag + "j)"
    return str(value)


def _nat_text(value):
    """A NaT or Timestamp fill as its text (as the branch's tracked-layout path wrote it); any other fill as given."""
    return str(value) if value is NaT or isinstance(value, Timestamp) else value


def _interleaved_unicode(cols, na_value, n):
    """Fill separate numeric blocks in column order before transposing and casting to Unicode."""
    parts = [[str(v) for v in c._pd_values.tolist()] for c in cols]
    missing = [c.isna().tolist() for c in cols]
    count = sum(sum(mask) for mask in missing)
    fills = []
    if count:
        shape, ragged = _fill_shape(na_value)
        if ragged and len(shape) < 2:
            raise ValueError("setting an array element with a sequence: inhomogeneous shape")
        if len(shape) > 1:
            raise TypeError("NumPy boolean array indexing assignment requires a 0 or 1-dimensional input, input has %d dimensions" % len(shape))
        fill = na_value.tolist() if isinstance(na_value, np.ndarray) else na_value
        fills = list(fill) if shape else [fill]
        normalized = []
        for v in fills:
            if isinstance(v, (list, tuple, range)) or (isinstance(v, np.ndarray) and v.ndim != 0):
                raise ValueError("setting an array element with a sequence")
            if isinstance(v, np.ndarray):
                v = _scalar_array_text(v)
            normalized.append(v)
        fills = normalized
        if len(fills) not in (1, count):
            raise ValueError("NumPy boolean array indexing assignment cannot assign %d input values to the %d output values where the mask is true" % (len(fills), count))
        fills = ["None" if v is None else bytes.decode(v, "ascii") if isinstance(v, bytes) else v for v in fills]
        if len(fills) == 1:
            fills = fills * count
    values = iter(fills)
    filled = [[next(values) if mask[i] else part[i] for i in range(n)] for part, mask in zip(parts, missing)]
    rows = [[part[i] for part in filled] for i in range(n)]
    if rows and all(all(isinstance(v, str) and v == "" for v in row) for row in rows):
        return np.array(rows, dtype="<U2")
    return np.array(rows, dtype=str) if n else np.empty((0, len(cols)), dtype="<U1")


class DataFrame(object):
    """A two-dimensional table of labelled columns."""

    # (_pd_rowblk: the columns of a pandas block whose rows are contiguous (a transposed frame's, kept by copy, head
    # and column selection), which mean(axis=1) sums pairwise; None: no such block.  _pd_parts: where _pd_block
    # can't tell (a frame derived from one whose blocks it knows in part), the columns pandas holds in one block,
    # the others each a block of their own, for mean(axis=1)'s order; None: not known)
    # (_pd_split: the block pandas holds each column in, a tuple of block numbers, one per column, where it is
    # known to hold them in more than one: a column added or replaced since a constructor consolidated them is a
    # block of its own, the methods that work block by block keep each column's block, and a column selection keeps
    # the selected columns' (so it is one block again when they all come from one); there .loc aligns a Series in
    # each column, where one block takes its values in order.  False: consolidated, one block per dtype, which is
    # also what a frame whose layout isn't known is taken to be)
    # (_pd_layout: the columns (their ids) whose block layout is provably known: the frame as the constructor
    # built it, and that frame after df[label] = value or cells written, nothing else in between; None: not known.
    # Only there .loc sets a Series across columns by the layout (_pd_split); elsewhere, where pandas' answer
    # depends on it, it refuses)
    __slots__ = ("_pd_cols", "_pd_columns", "_pd_index", "_pd_block", "_pd_shared", "_pd_rowblk", "_pd_parts",
                 "_pd_split", "_pd_layout")

    def __init__(self, data=None, index=None, columns=None, dtype=None, copy=None):
        self._pd_build(data, index, columns, dtype, copy)
        # (pandas' constructor consolidates the columns into one block per dtype, except a dict's with copy=False and a
        # frame's without copy=True, which keep their arrays or blocks)
        if isinstance(data, DataFrame):
            # (a dtype casts block by block, as astype: one block stays one only where all the columns had one dtype)
            one = (copy is True or data._pd_one_block()) and \
                (dtype is None or all(c.dtype == data._pd_cols[0].dtype for c in data._pd_cols))
            if copy is not True:
                shared = _SHARED_LAYOUT_UNKNOWN if data._pd_unicode_one_block() is None else True
                data._pd_shared = self._pd_shared = shared
            if dtype is None:
                data._pd_carry_rowblk(self, range(len(data._pd_cols)))
            # (a frame neither copied nor cast keeps the source's blocks; a dtype consolidates, as pandas does)
            if copy is not True and dtype is None:
                data._pd_keep_split(self)
        else:
            one = not (isinstance(data, dict) and copy is False)
            if one:
                # (built in one go and consolidated: one block per dtype, provably; but a frame of a Series not
                # copied holds the Series' data, which another object may share: layout not known)
                self._pd_split = False
                if not (isinstance(data, Series) and copy is not True):
                    self._pd_mark_layout()
        if one:
            self._pd_block = tuple(self._pd_cols)
        elif isinstance(data, dict) and copy is False:
            self._pd_block = ()  # Known separate blocks; None remains an unknown derived layout.

    def _pd_unicode_one_block(self):
        """True/False only for a proved layout, None for an unknown derived frame."""
        if self._pd_split:
            # (held in more than one block, as recorded (read_csv's frame, a concat): proved not one block)
            return False
        b = self._pd_block
        if b is None:
            return None
        old = {id(c) for c in b}
        one = all(id(c) in old for c in self._pd_cols)
        uncertain = self._pd_shared is None or self._pd_shared == _SHARED_LAYOUT_UNKNOWN
        return None if one and uncertain else one

    def _pd_one_block(self):
        """Whether the columns are those the constructor consolidated, none
        replaced or added since (so pandas holds the frame's columns of one
        dtype in one block, whose values it passes as views). Frames other
        methods derive answer False: pandas' are often one block too."""
        b = self._pd_block
        return b is not None and len(b) == len(self._pd_cols) and all(x is y for x, y in zip(b, self._pd_cols))

    def _pd_build(self, data, index, columns, dtype, copy):
        if isinstance(data, np.ndarray) and copy is False:
            raise _unsupported("DataFrame(..., copy=False) with an ndarray")
        if isinstance(data, dict) and copy is False and any(isinstance(v, np.ndarray) for v in data.values()):
            raise _unsupported("DataFrame(..., copy=False) with an ndarray")
        want = resolve_dtype(dtype)
        if data is None or (type(data) is dict and not data):
            # (the columns as given: an object Index of numbers stays object, a range a RangeIndex; the cells
            # missing, object unless dtype= says otherwise, an integer dtype float64 where there are rows; an
            # empty dict is no data)
            # (a copy of an Index given, as master's #12249: the frame's columns never the caller's own object)
            labels = _empty_columns() if columns is None else _given_index(columns).copy()
            idx = default_index(0) if index is None else _given_index(index)
            cell = want if want else "object"
            if len(idx) and cell in INTS:
                cell = "float64"
            if not len(idx) and (cell in INTS or cell in FLOATS):
                cols = [Column(cell, np.empty(0, dtype=cell)) for _ in range(len(labels))]
            else:
                cols = [_missing_column(len(idx), cell) for _ in range(len(labels))]
            self._pd_init(cols, labels, idx)
            return
        if isinstance(data, DataFrame):
            if index is not None or columns is not None:
                raise _unsupported("DataFrame(DataFrame, index=, columns=)")
            cols = [_astype(c, want) if want else c.copy() for c in data._pd_cols]
            self._pd_init(cols, data._pd_columns.copy(), data._pd_index.copy())
            return
        if isinstance(data, Series):
            label = 0 if data.name is None else data.name
            idx = data._pd_index if index is None else ensure_index(index)
            s = data if index is None else aligned(data, idx)
            col = _astype(s._pd_col, want) if want else s._pd_col.copy()
            self._pd_init([col], Index([label]), idx.copy())
            if columns is not None:
                raise _unsupported("DataFrame(Series, columns=)")
            return
        if isinstance(data, dict):
            self._pd_from_dict(data, index, columns, want)
            return
        if isinstance(data, np.ndarray):
            if data.ndim == 1:
                data = data.reshape((len(data), 1))
            if data.ndim != 2:
                raise ValueError("Must pass 2-d input. shape=%r" % (tuple(data.shape),))
            # (every numeric dtype of the subset, the smaller integers included, as a Series of one takes them)
            if str(data.dtype) not in INTS + FLOATS + ("bool",):
                raise _unsupported("DataFrame of an array of dtype %s" % data.dtype)
            n, m = data.shape
            cols = [column_from(data[:, j].copy(), want) for j in range(m)]
            self._pd_init_checked(cols, columns, index, n)
            if want is not None and want is not STR and want != str(data.dtype):
                # (pandas casts the array as it is, row-major, and takes its transpose as the block: one block whose
                # rows are contiguous; an array it doesn't cast it copies into a block of contiguous columns)
                self._pd_rowblk = tuple(self._pd_cols)
            return
        # (a set is values in its own order, as pandas takes it for a frame; a Series refuses one)
        data = list(data) if isinstance(data, (set, frozenset)) else listed(data)
        if isinstance(data, (list, tuple, range)):
            self._pd_from_list(list(data), index, columns, want)
            return
        raise _unsupported("DataFrame(%s)" % type(data).__name__)

    def _pd_init(self, cols, columns, index):
        self._pd_cols = cols
        self._pd_columns = columns
        self._pd_index = index
        self._pd_block = None
        # (whether pandas' blocks may be shared with another frame (a shallow copy, a frame passed to the
        # constructor, one derived block by block): a cell written there splits its column into a block of its own)
        self._pd_shared = False
        self._pd_rowblk = None
        self._pd_parts = None
        self._pd_split = False
        self._pd_layout = None

    def _pd_mark_layout(self):
        """Record the current columns as those whose block layout is known."""
        self._pd_layout = tuple(id(c) for c in self._pd_cols)

    def _pd_layout_known(self):
        """Whether pandas' block layout of this frame is provably known: one column (one block), or the frame as
        the constructor built it and then only df[label] = value or cells written (_pd_layout)."""
        if len(self._pd_cols) <= 1:
            return True
        lay = self._pd_layout
        return lay is not None and len(lay) == len(self._pd_cols) and all(x == id(c) for x, c in zip(lay, self._pd_cols))

    def _pd_init_checked(self, cols, columns, index, n):
        m = len(cols)
        if columns is not None:
            labels = ensure_index(columns)
            if len(labels) != m:
                raise ValueError("Shape of passed values is %r, indices imply %r" % ((n, m), (n, len(labels))))
        else:
            labels = default_index(m)
        if index is not None:
            idx = ensure_index(index)
            if len(idx) != n:
                raise ValueError("Shape of passed values is %r, indices imply %r" % ((n, m), (len(idx), m)))
        else:
            idx = default_index(n)
        self._pd_init(cols, labels, idx)

    def _pd_from_dict(self, data, index, columns, want):
        keys = list(data.keys())
        labels = None
        if columns is not None:
            labels = ensure_index(columns)
            keys = labels.tolist()
            data = _by_label(data, keys)
        # (only the columns kept are consumed or checked: an excluded generator is never run, an excluded set never
        # refused)
        vals = dict((k, listed(v) if k in keys else v) for k, v in data.items())
        # (the Series given as Series, not made from dicts: pandas casts those to the dtype before aligning them)
        given = set(k for k, v in vals.items() if isinstance(v, Series))
        vals = dict((k, unzero(v)) for k, v in vals.items())
        series = [v for k, v in vals.items() if k in keys and isinstance(v, Series)]
        dicts = [v for k, v in vals.items() if k in keys and isinstance(v, dict)]
        if dicts:
            series = series + [_dict_series(v) for v in dicts]
            vals = dict((k, _dict_series(v) if isinstance(v, dict) and k in keys else v) for k, v in vals.items())
        # (index= given as a list: pandas infers its dtype, _aligned_positions)
        index_listed = index is not None and not isinstance(index, Index)
        if index is not None:
            idx = ensure_index(index)
        elif dicts and len(dicts) == len(series):
            # (dicts alone: their keys as they come, not sorted as Series' labels are)
            if any(not isinstance(v, Series) and not _is_scalar(v) for k, v in vals.items() if k in keys):
                raise ValueError("Mixing dicts with non-Series may lead to ambiguous ordering.")
            from ._pd_series import _keys_index
            seen = dict((lab, True) for k in keys if isinstance(data.get(k), dict) for lab in data[k])
            idx = _keys_index(list(seen)) if seen else default_index(0)
        elif series:
            first = series[0].index
            idx = first.copy() if all(s.index.equals(first) for s in series) else _union([s.index for s in series])
        else:
            lengths = [len(v) for k, v in vals.items() if k in keys and not _is_scalar(v)]
            if not lengths:
                if any(k in vals for k in keys):
                    raise ValueError("If using all scalar values, you must pass an index")
                lengths = [0]
            if any(n != lengths[0] for n in lengths):
                raise ValueError("All arrays must be of the same length")
            idx = default_index(lengths[0])
        n = len(idx)
        cols = []
        # (values refused as complex once every column's length is checked: pandas' length error comes first)
        pending = []
        for k in keys:
            if k not in vals:
                cols.append(_missing_column(n, want))
                continue
            v = vals[k]
            if isinstance(v, Series) and want and k in given:
                # (cast, then aligned: a label it lacks is missing in the cast dtype's way, so bool becomes object,
                # int64 float64, and an int cast to str stays '1')
                v = Series._pd_new(_astype(v._pd_col, want), v._pd_index, v._pd_name)
                cols.append(_ctor_aligned(v, idx, listed=index_listed)._pd_col)
            elif isinstance(v, Series):
                # (a nested dict's keys only by equality: _ctor_aligned's plain)
                col = _ctor_aligned(v, idx, k not in given, index_listed)._pd_col.copy()
                if not want and isinstance(data.get(k), dict) and col.dtype == "object":
                    # (a nested dict's values as selected by the index, as pandas infers them)
                    pending.append(col._pd_values)
                cols.append(_astype(col, want) if want else col)
            elif _is_scalar(v):
                if not want:
                    pending.append([v])
                cols.append(column_from([v] * n, want) if n or want else column_from([v]).take([]))
            else:
                # (an empty list is float64 here, numpy's empty array; a Series of one is object)
                col = column_from(v, want if want or not isinstance(v, (list, tuple)) or len(v) else "float64")
                if len(col) != n:
                    raise ValueError("Length of values (%d) does not match length of index (%d)" % (len(col), n))
                if not want and not isinstance(v, Index) and col.dtype == "object":
                    pending.append(col._pd_values)
                cols.append(col)
        for values in pending:
            refuse_complex(values)
        self._pd_init(cols, labels if labels is not None and keys else Index(keys) if keys else _empty_columns(), idx)

    def _pd_from_list(self, rows, index, columns, want):
        if not rows:
            self._pd_init([], _empty_columns() if columns is None else ensure_index(columns), default_index(0) if index is None else ensure_index(index))
            if columns is not None:
                self._pd_cols = [_missing_column(len(self._pd_index), want) for _ in range(len(self._pd_columns))]
            return
        if all(isinstance(r, dict) for r in rows):
            keys = {}
            for r in rows:
                for k in r:
                    keys[k] = True
            labels = list(keys) if columns is None else ensure_index(columns)
            cols = [_rows_column([r.get(k, np.nan) for r in rows], want) for k in (labels if columns is None else labels.tolist())]
            self._pd_init_checked(cols, labels, index, len(rows))
            _refuse_complex_columns(cols, want)
            return
        if all(isinstance(r, (list, tuple)) for r in rows):
            m = len(rows[0])
            if any(len(r) != m for r in rows):
                raise _unsupported("DataFrame of rows of different lengths (deprecated in pandas 3)")
            if columns is not None and len(ensure_index(columns)) != m:
                raise ValueError("%d columns passed, passed data had %d columns" % (len(ensure_index(columns)), m))
            cols = [_rows_column([r[j] for r in rows], want) for j in range(m)]
            self._pd_init_checked(cols, columns, index, len(rows))
            _refuse_complex_columns(cols, want)
            return
        if any(isinstance(r, (list, tuple, dict, Series, np.ndarray)) for r in rows):
            raise _unsupported("DataFrame of a list mixing rows and values")
        cols = [column_of_rows(rows, want)]
        self._pd_init_checked(cols, columns, index, len(rows))
        _refuse_complex_columns(cols, want)

    @classmethod
    def _pd_new(cls, cols, columns, index):
        f = cls.__new__(cls)
        f._pd_init(cols, columns, index)
        return f

    # --- attributes --------------------------------------------------------

    @property
    def columns(self):
        return self._pd_columns

    @columns.setter
    def columns(self, value):
        idx = ensure_index(value)
        if len(idx) != len(self._pd_cols):
            raise ValueError("Length mismatch: Expected axis has %d elements, new values have %d elements" % (len(self._pd_cols), len(idx)))
        self._pd_columns = idx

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
    def dtypes(self):
        return Series._pd_new(Column("object", [dtype_object(c.dtype) for c in self._pd_cols]), self._pd_columns.copy())

    @property
    def shape(self):
        return (len(self), len(self._pd_cols))

    @property
    def size(self):
        return len(self) * len(self._pd_cols)

    @property
    def ndim(self):
        return 2

    @property
    def empty(self):
        return len(self) == 0 or len(self._pd_cols) == 0

    @property
    def values(self):
        return self._pd_export("DataFrame.values", False)

    def to_numpy(self, dtype=None, copy=False, na_value=RS.NO_VALUE):
        """The values as a 2-D numpy array (see _pd_export), converted to
        dtype if given (see _pd_series.export_as), then what is NaN in that
        as na_value if given (without dtype, the missing values). Read-only
        where pandas' is a view of its one block (see below)."""
        filling = na_value is not RS.NO_VALUE and not (isinstance(na_value, float) and na_value != na_value)
        if dtype is None and na_value is not RS.NO_VALUE and any(c.dtype is STR for c in self._pd_cols) and \
                not (all(c.dtype is STR for c in self._pd_cols) and
                     not any(is_missing(v) for c in self._pd_cols for v in c._pd_values)):
            # (na_value= on a frame mixing str columns with others, or of str columns with missing values: pandas fills
            # the object array's missing values after building it, with its own assignment rules; refused, as master
            # refused these frames' export)
            raise _unsupported("DataFrame.to_numpy(na_value=) of a frame mixing str and other columns or of str columns "
                               "with missing values")
        if dtype is None and na_value is not RS.NO_VALUE and any(c.dtype == "object" for c in self._pd_cols) and \
                all(c.dtype == "object" or c.dtype in INTS or c.dtype in FLOATS or c.dtype == "bool" for c in self._pd_cols):
            # (object columns, with numeric or bool ones or not: pandas' object array of them all, interleaved, then
            # its missing values na_value, NaN and None too; a writable copy. A Decimal or complex NaN is missing in
            # pandas, not in this subset's isna: refused, as master refused the export)
            if any(_odd_nan(v) for c in self._pd_cols if c.dtype == "object" for v in c.tolist()):
                raise _unsupported("DataFrame.to_numpy() of a frame with str/object columns")
            cols = [object_filled(c, na_value) for c in self._pd_cols]
            return DataFrame._pd_new(cols, self._pd_columns, self._pd_index)._pd_export("DataFrame.to_numpy()", True)
        if dtype is None and not filling:
            # (an na_value gives a writable copy, but NaN with only float columns: see na_kept)
            return self._pd_export("DataFrame.to_numpy()", copy or not na_kept(na_value, self._pd_cols))
        cols = self._pd_cols
        string_target = dtype is str or (isinstance(dtype, str) and dtype in ("str", "U", "<U"))
        numeric_cols = bool(cols) and all(c.dtype in INTS or c.dtype in FLOATS or c.dtype == "bool" for c in cols)
        if string_target and not cols:
            return np.empty((len(self), 0), dtype="float64").astype(str)
        if string_target and numeric_cols:
            # Unknown derived layouts keep the base path; only positive separation permits per-cell export.
            uniform = all(c.dtype == cols[0].dtype for c in cols)
            one = (True if len(cols) == 1 else self._pd_unicode_one_block()) if uniform else False
            if one is not False:
                supplied = na_value is not RS.NO_VALUE
                values = [with_na_value(c, na_value) for c in cols] if one is None and supplied and filling else cols
                if one is None and all(c.dtype in INTS or c.dtype in FLOATS or c.dtype == "bool" for c in values):
                    # The base combines numeric columns before Unicode casting, including Boolean-filled columns.
                    target = np.result_type(*[c._pd_values.dtype for c in values])
                    a = export_as(values, target, "DataFrame.to_numpy(dtype=)", len(self)).astype(str)
                else:
                    a = export_as(values, dtype, "DataFrame.to_numpy(dtype=)", len(self))
                if not copy and na_kept(na_value, cols):
                    a.flags.writeable = False
                return a
            # (separate blocks fill in column order before the Unicode cast: _interleaved_unicode, master's #12762, with
            # its sequence fills and its width for all-empty rows; no na_value: each column's own text)
            if na_value is not RS.NO_VALUE:
                # (a dict fill: refused, as before; a sequence or array fill as master's #12762 fills separate blocks)
                if isinstance(na_value, dict) and any(c.isna().any() for c in cols):
                    raise _unsupported("DataFrame.to_numpy(dtype=str) with a non-scalar na_value")
                return _interleaved_unicode(cols, _nat_text(na_value), len(self))
            rows = [[str(v) for v in c._pd_values.tolist()] for c in cols]
            rows = [[part[i] for part in rows] for i in range(len(self))]
            return np.array(rows, dtype=str) if len(self) else np.empty((0, len(cols)), dtype="<U1")
        from ._pd_category import CategoricalDtype
        if dtype is None and filling and len(cols) > 1 and any(isinstance(c.dtype, CategoricalDtype) for c in cols):
            dtype = common_dtype(cols)
        if dtype is None and filling and cols and all(c.dtype in INTS or c.dtype in FLOATS for c in cols) and \
                any(c.dtype in FLOATS for c in cols) and \
                (any(c.dtype != cols[0].dtype for c in cols) or all(numpy_into_float32(c, na_value) for c in cols)):
            # (float and integer columns of more than one dtype: pandas interleaves them first, then fills; a NumPy
            # number into float32 columns: cast first, see numpy_into_float32)
            dtype = common_dtype(cols)
        if dtype is None:
            cols = [with_na_value(c, na_value) for c in cols] if filling else cols
            return DataFrame._pd_new(cols, self._pd_columns, self._pd_index)._pd_export("DataFrame.to_numpy()", True)
        from ._pd_category import CategoricalDtype
        # (pandas: each str or category column (an extension array) by its own to_numpy(dtype=, na_value=), see
        # filled_cast; numpy columns cast; then na_value set where the result is NaN, a str "nan" cast to float too)
        what = "DataFrame.to_numpy(dtype=)"
        ext = [c.dtype is STR or isinstance(c.dtype, CategoricalDtype) for c in cols]
        if na_value is not RS.NO_VALUE and not numeric_kind(dtype):
            # (a str or object target: master's, the missing values filled, then the export)
            string_target = dtype is str or (isinstance(dtype, str) and dtype in ("str", "U", "<U"))
            if string_target and filling and any(c.dtype == "object" for c in cols):
                # (object columns with numeric or bool neighbors: pandas' object block of the values, so each value's
                # own text, the object columns' missing values filled; never a common numeric dtype first, which
                # the filled object columns would otherwise get below: '1' for True, '5.0' for 5). A NaN of a numeric
                # neighbor is filled too in pandas, as the text of na_value itself ('3' for 3): refused, as the
                # base refused it, rather than 'nan' or '3.0'
                if any((c.dtype in INTS or c.dtype in FLOATS or c.dtype == "bool") and c.isna().any() for c in cols):
                    raise _unsupported("DataFrame.to_numpy(dtype=str, na_value=) of object columns with missing values in numeric columns")
                filled =[c if c.dtype in INTS or c.dtype in FLOATS or c.dtype == "bool" else with_na_value(c, na_value) for c in cols]
            else:
                filled = [with_na_value(c, na_value) for c in cols] if filling else cols
            if string_target and filled and not any(c.dtype == "object" for c in cols) and \
                    all(c.dtype in INTS or c.dtype in FLOATS or c.dtype == "bool" for c in filled):
                # Extension neighbors retain the base's common-dtype conversion before Unicode casting.
                target = np.result_type(*[c._pd_values.dtype for c in filled])
                a = export_as(filled, target, what, len(self)).astype(str)
            else:
                a = export_as(filled, dtype, what, len(self))
        elif na_value is not RS.NO_VALUE and any(ext):
            a = np.empty((len(self), len(cols)), dtype=numeric_target(dtype, what))
            for j, (c, e) in enumerate(zip(cols, ext)):
                a[:, j] = filled_cast(c, a.dtype, na_value, what) if e else export_as([c], a.dtype, what)[:, 0]
        else:
            a = export_as(cols, dtype, what, len(self))
        if na_value is not RS.NO_VALUE and a.dtype.kind in "fc" and (a != a).any():
            # (pandas sets na_value where a float result is NaN)
            set_na(a, a != a, na_value)
        # (read-only only where pandas' is certainly a view of one block: numeric columns of one dtype, or one str or
        # category column, without na_value. Object columns are one block or several in pandas depending on how the
        # frame was built, which Sagebrush doesn't track: a writable copy, never read-only where pandas' is writable)
        if not copy and na_kept(na_value, cols) and cols and all(c.dtype == cols[0].dtype for c in cols) and \
                (cols[0].dtype in INTS or cols[0].dtype in FLOATS or cols[0].dtype == "bool" or
                 (len(cols) == 1 and (cols[0].dtype is STR or isinstance(cols[0].dtype, CategoricalDtype)) and
                  na_value is RS.NO_VALUE)):
            a.flags.writeable = False
        return a

    # (pandas': an array's operator with a frame is the frame's reflected one)
    __array_priority__ = 1000
    # (but an array's in-place operator writes into the array)
    _pyjs_inplace_operand = True

    def __array__(self, dtype=None, copy=None):
        if dtype is not None:
            cols, n, what = self._pd_cols, len(self), "numpy.asarray(DataFrame, dtype=)"
            target = numeric_target(dtype, what)
            mixed = bool(cols) and any(c.dtype != cols[0].dtype for c in cols)
            view = bool(cols) and not mixed and all(holds_as(c, target) for c in cols)
            from ._pd_category import CategoricalDtype
            cats = [isinstance(c.dtype, CategoricalDtype) for c in cols]
            if copy is False:
                # (pandas' rule, checked before any cast so that a refused copy warns of nothing: a non-empty frame that
                # is not one block (mixed dtypes, or more than one str or category column, each its own block) raises
                # pandas' own message; otherwise its values must have the dtype)
                own = [c.dtype is STR or k for c, k in zip(cols, cats)]
                if n and (mixed or (len(cols) > 1 and any(own))):
                    raise ValueError(NO_COPY.split("\n")[0])
                # (one category column with rows: never taken as a view here, numpy's message)
                base = None if n and any(cats) else common_dtype(cols)
                # (base is None first: numpy's dtype equals None as float64)
                if base is None or base != target:
                    raise ValueError(NO_COPY)
            if mixed or (len(cols) > 1 and any(cats)):
                # (columns of different dtypes, or category columns: pandas' interleaved values, then numpy's cast)
                a = interleaved(cols, n, what).astype(target)
            else:
                a = export_as(cols, target, what, n)
            # (read-only where every column already has the dtype: pandas' view of its one block)
            if view and not copy:
                a.flags.writeable = False
            return a
        if any(c.dtype is STR for c in self._pd_cols):
            # (Sagebrush's numpy can't take a string array from __array__ yet; to_numpy() gives one)
            raise _unsupported("numpy.asarray(DataFrame) of str columns (DataFrame.to_numpy() gives a '<U' array of a frame of only str columns)")
        return self._pd_export("numpy.asarray(DataFrame)", False)

    def _pd_export(self, what, copy):
        # (r7 §C3: homogeneous numeric -> a read-only copy; int64 with
        # float64 -> a writable float64 copy; any str/object -> rejected)
        if any(c.dtype is DT for c in self._pd_cols):
            raise _unsupported("%s of a frame with datetime64[us] columns (Sagebrush's numpy has no datetime64 yet)" % what)
        if self._pd_cols and all(c.dtype is STR for c in self._pd_cols) and \
                not any(is_missing(v) for c in self._pd_cols for v in c._pd_values):
            # (only str columns without missing values: a '<U' array, as before (pandas gives an object one))
            rows = [[c._pd_values[i] for c in self._pd_cols] for i in range(len(self))]
            return np.array(rows, dtype=str) if rows else np.empty((0, len(self._pd_cols)), dtype="<U1")
        if any(c.dtype == "object" or c.dtype is STR for c in self._pd_cols) and \
                all(c.dtype == "object" or c.dtype is STR or c.dtype in INTS or c.dtype in FLOATS or c.dtype == "bool"
                    for c in self._pd_cols):
            # (object or str columns, with numeric or bool ones or not, or str columns with missing values: pandas'
            # object array of the values, Python's numbers for the numeric columns' as NumPy's astype(object) gives
            # them, a str column's missing values NaN; read-only where pandas' is a view of its one object block)
            n, m = self.shape
            a = np.empty((n, m), dtype=object)
            for j, c in enumerate(self._pd_cols):
                for i, v in enumerate(c.tolist()):
                    a[i, j] = v
            if not copy and (all(c.dtype == "object" for c in self._pd_cols) or
                             (len(self._pd_cols) == 1 and self._pd_cols[0].dtype is STR)):
                # (one str column is its own block, which pandas' object array views too)
                a.flags.writeable = False
            return a
        d = _common_dtype(self._pd_cols)
        if (d not in INTS and d not in FLOATS and d != "bool") or any(c.is_list for c in self._pd_cols):
            raise _unsupported("%s of a frame with %s columns" % (what, "str/object" if any(c.is_list for c in self._pd_cols) else "mixed bool"))
        n, m = self.shape
        a = np.empty((n, m), dtype=d)
        for j, c in enumerate(self._pd_cols):
            a[:, j] = c._pd_values
        homogeneous = all(c.dtype == d for c in self._pd_cols)
        if homogeneous and not copy:
            a.flags.writeable = False
        return a

    def __len__(self):
        return len(self._pd_index)

    def __iter__(self):
        return iter(self._pd_columns.tolist())

    def keys(self):
        return self._pd_columns

    def items(self):
        for j, lab in enumerate(self._pd_columns.tolist()):
            yield lab, self._pd_column_series(j)

    def __contains__(self, key):
        return key in self._pd_columns

    def __bool__(self):
        raise ValueError("The truth value of a DataFrame is ambiguous. Use a.empty, a.item(), a.any() or a.all().")

    def copy(self, deep=True):
        # (a deep copy is consolidated, a shallow one keeps the blocks)
        out = DataFrame._pd_new([c.copy() for c in self._pd_cols], self._pd_columns.copy(), self._pd_index.copy())
        out = self._pd_same_blocks(out, bool(deep))
        if not deep and self._pd_unicode_one_block() is False:
            out._pd_block = ()
        out = self._pd_carry_rowblk(out, range(len(self._pd_cols)))
        return out._pd_merge_rowblk() if deep else out

    def merge(self, *args, **kwargs):
        """A callable method even with a column named merge; joins remain outside the subset."""
        raise _unsupported("DataFrame.merge")

    def to_csv(self, *args, **kwargs):
        """A callable method even with a column named to_csv; export remains outside the subset."""
        raise _unsupported("DataFrame.to_csv")

    def assign(self, **kwargs):
        """A new frame with each keyword set as a column, in order, a callable
        called with the frame so far (so it sees the earlier ones); ported
        from pandas 3.1.0's DataFrame.assign, BSD 3-Clause."""
        data = self.copy()
        for k, v in kwargs.items():
            data[k] = v(data) if callable(v) else v
        return data

    def head(self, n=5):
        # (pandas' head and tail are copies, consolidated as a deep copy is)
        return self._pd_carry_block(self._pd_take_rows(_head_positions(len(self), n)), None)._pd_merge_rowblk()._pd_unsplit()

    def tail(self, n=5):
        return self._pd_carry_block(self._pd_take_rows(_tail_positions(len(self), n)), None)._pd_merge_rowblk()._pd_unsplit()

    def _pd_unsplit(self):
        """This frame consolidated (pandas' head, tail and deep copy): one block per dtype. Returns the frame."""
        self._pd_split = False
        return self

    def _pd_groups(self):
        """The block number of each column: those of _pd_split where it is known split, else one block per dtype
        (a consolidated frame's)."""
        g = self._pd_split
        if g is not False and len(g) == len(self._pd_cols):
            return g
        out, seen = [], []
        for c in self._pd_cols:
            for k, d in enumerate(seen):
                if d == c.dtype:
                    out.append(k)
                    break
            else:
                out.append(len(seen))
                seen.append(c.dtype)
        return tuple(out)

    def _pd_set_groups(self, groups):
        """Hold this frame's columns in the blocks groups numbers, one per column: split where they are more than
        one block of one dtype, else consolidated. Returns the frame."""
        groups = tuple(groups)
        self._pd_split = groups if len(groups) == len(self._pd_cols) and len(set(groups)) > 1 else False
        return self

    def _pd_held_split(self):
        """Whether pandas holds this frame's columns in more than one block (_pd_groups)."""
        return len(set(self._pd_groups())) > 1

    def _pd_keep_split(self, out, positions=None):
        """out, made block by block from this frame (an operation, fillna, rename, a column selection: positions,
        the columns of this frame out's are, in order; all of them by default): each column in the block its source
        is.  Returns out."""
        g = self._pd_groups()
        return out._pd_set_groups(g if positions is None else [g[j] for j in positions])

    def sample(self, n=None, frac=None, replace=False, weights=None, random_state=None, axis=None, ignore_index=False):
        return self._pd_take_rows(_sample_positions(len(self), n, frac, replace, weights, random_state, axis, ignore_index, "DataFrame"))

    def isna(self):
        return DataFrame._pd_new([Column("bool", c.isna()) for c in self._pd_cols], self._pd_columns.copy(), self._pd_index.copy())

    isnull = isna

    def notna(self):
        return DataFrame._pd_new([Column("bool", ~c.isna()) for c in self._pd_cols], self._pd_columns.copy(), self._pd_index.copy())

    notnull = notna

    @property
    def T(self):
        return self.transpose()

    def transpose(self, *args, copy=False):
        if args:
            raise _unsupported("DataFrame.transpose(*args)")
        d = _common_dtype(self._pd_cols)
        cols = [_column_of(_row_values(self._pd_cols, i, d, python=True), d) for i in range(len(self))]
        out = DataFrame._pd_new(cols, self._pd_index.copy(), self._pd_columns.copy())
        # (pandas transposes one block as a view, so a block with contiguous rows becomes one with contiguous
        # columns; several blocks are interleaved into a new array, whose transpose has contiguous rows)
        out._pd_rowblk = None if self._pd_rows_contiguous() else tuple(cols)
        return out

    # --- reductions --------------------------------------------------------

    def _pd_reduce(self, op, axis, skipna, numeric_only, kwargs, min_count=0):
        try:
            hash(axis)
        except TypeError:
            # (pandas looks the axis up in a dict: CPython's message)
            t = type(axis)
            t = t.__name__ if t.__module__ == "builtins" else "%s.%s" % (t.__module__, t.__name__)
            raise TypeError("cannot use '%s' as a dict key (unhashable type: '%s')" % (t, t)) from None
        R.check_args("DataFrame.%s" % op, axis, kwargs, min_count, (None, 0, "index", 1, "columns"))
        keep = [j for j, c in enumerate(self._pd_cols)
                if not numeric_only or c.dtype in INTS or c.dtype in FLOATS or c.dtype == "bool"]
        if axis in (1, "columns"):
            return self._pd_reduce_rows(op, skipna, [self._pd_cols[j] for j in keep])
        if axis is None:
            return self._pd_reduce_all(op, skipna, [self._pd_cols[j] for j in keep])
        vals = [R.reduce_column(self._pd_cols[j], op, skipna) for j in keep]
        labels = self._pd_columns._pd_take(keep)
        if op == "count":
            col = Column("int64", np.array([int(v) for v in vals], dtype=np.int64))
        elif numeric_only and any(self._pd_cols[j].dtype == "float64" for j in keep) and op in ("sum", "mean"):
            col = Column("float64", np.array([float(v) for v in vals], dtype=np.float64))
        elif op != "count" and any(self._pd_cols[j].dtype == "object" for j in keep):
            # (with an object column, pandas' result is object, its values as they come, a mean a Python float)
            col = Column("object", [float(v) for v in vals] if op == "mean" else list(vals))
        elif vals and all(isinstance(v, np.float32) for v in vals):
            # (float32 results alone stay float32, as pandas' frame of float32 sums)
            col = Column("float32", np.array([float(v) for v in vals], dtype=np.float32))
        elif R.numeric_scalars_column(vals) is not None:
            # (numbers of different dtypes, uint64 sums with int64 ones say: NumPy's promotion of them, as pandas')
            col = R.numeric_scalars_column(vals)
        else:
            col = column_from(vals) if vals else Column("float64" if op != "count" else "int64", np.array([], dtype=np.float64))
        return Series._pd_new(col, labels)

    def _pd_reduce_rows(self, op, skipna, sel):
        """A reduction of each row (axis=1) of the columns sel, on the frame's
        index, as pandas 3.1.0 gives it (measured on the oracle): each row in
        a common dtype of its columns, reduced as a Series of it is, so sum is
        int64 or the float dtype, mean float64 (float32 stays float32),
        min/max the common dtype, count int64; no columns float64.  The common
        dtype is NumPy's result_type of all the columns for sum and mean
        (int16, uint16 and float32: float32), but numpy's promotion of each
        column in turn for min and max (int16 with uint16 int32, then with
        float32 float64).  With no rows: sum the promotion of each column's
        sum dtype (int8 with uint8: int64 with uint64, float64), the others
        float64.  An unsigned sum is uint64 in pandas, a dtype not in the
        subset: refused.  mean sums in pandas' block order: _pd_mean_rows."""
        if op == "mean" and not isinstance(skipna, (bool, np.bool_)):
            raise ValueError('For argument "skipna" expected type bool, received type %s.' % type(skipna).__name__)
        n = len(self)
        if op == "count":
            counts = np.zeros(n, dtype=np.int64)
            for c in sel:
                counts = counts + (~c.isna()).astype("int64")
            return Series._pd_new(Column("int64", counts), self._pd_index.copy())
        ds = [c.dtype for c in sel]
        if not all(d in INTS or d in FLOATS or d == "bool" for d in ds):
            raise _unsupported("DataFrame.%s(axis=1) of a frame with non-numeric columns" % op)
        if not ds:
            d = "float64"
        elif not n:
            d = _promoted([d if d in FLOATS else "uint64" if d.startswith("uint") else "int64" for d in ds]) \
                if op == "sum" else "float64"
        elif op in ("sum", "mean"):
            d = _promoted(ds, True)
        else:
            d = _promoted(ds)
        if op == "sum" and d.startswith("uint"):
            raise _unsupported("DataFrame.sum(axis=1) of unsigned integer columns (pandas gives uint64)")
        if d in FLOATS:
            rd = d if d == "float32" or op != "mean" else "float64"
        elif op == "mean":
            rd = "float64"
        elif op == "sum":
            rd = "int64"
        else:
            rd = d
        if op == "mean" and n and sel:
            return Series._pd_new(Column(rd, self._pd_mean_rows(sel, rd, skipna)), self._pd_index.copy())
        vals = [R.reduce_column(Column(d, np.array([c._pd_values[i] for c in sel], dtype=d)), op, skipna) for i in range(n)]
        return Series._pd_new(Column(rd, np.array([float(v) if rd in FLOATS else v for v in vals], dtype=rd)), self._pd_index.copy())

    def _pd_mean_rows(self, sel, d, skipna):
        """The mean of each row of the (numeric) columns sel in the dtype d, as pandas 3.1.0 (measured on the oracle,
        black box): the columns are summed in d block by block, pandas' blocks being one per dtype of the columns
        the constructor consolidated (_pd_block, or of a frame whose layout is unknown), one per column added or
        replaced since, and one of a transposed frame's columns (_pd_rowblk), in the order of the blocks' first
        columns; within a block, a single row, or a block whose rows are contiguous, by NumPy's pairwise sum, else
        left to right; then the blocks' sums left to right, from +0.0 (so a row of -0.0 has mean 0.0).  Missing
        values count as 0 and are not counted unless skipna=False; a row with no values is NaN."""
        n = len(self)
        rows = {id(c) for c in self._pd_rowblk or ()}
        blk = self._pd_block if self._pd_block is not None else self._pd_parts
        own = None if blk is None else {id(c) for c in blk}
        one = self._pd_one_block()
        groups = {}
        for c in sel:
            if id(c) in rows:
                key = (1, None, True)
            elif (own is not None and id(c) not in own) or (rows and not one):
                # (a column added or replaced since: a block of its own; with a transposed block, every column
                # outside it was set since, unless a deep copy consolidated them)
                key = (2, id(c), False)
            else:
                key = (0, c.dtype, False)
            groups.setdefault(key, []).append(c._pd_values.astype(d))
        total = np.zeros(n, dtype=d)
        cnt = np.zeros(n, dtype=d)
        for key, vals in groups.items():
            pairwise = key[2]
            for v in vals:
                miss = v != v
                if skipna and bool(miss.any()):
                    # (pandas fills a C-ordered copy of a block holding a missing value: summed pairwise when it
                    # is the only block and there are fewer than 6 rows, which pandas reduces transposed, else left
                    # to right)
                    v[miss] = 0.0
                    pairwise = len(groups) == 1 and n < 6
                cnt = cnt + (~miss).astype(d)
            if n == 1 or pairwise:
                part = np.stack(vals, axis=1).sum(axis=1)
            else:
                part = vals[0]
                for v in vals[1:]:
                    part = part + v
            total = total + part
        if not skipna:
            cnt = np.full(n, float(len(sel)), dtype=d)
        none = cnt == 0
        cnt[none] = 1.0
        out = (total / cnt).astype(d)
        out[none] = float("nan")
        return out

    def _pd_reduce_all(self, op, skipna, sel):
        """A reduction over both axes (axis=None) of the columns sel: one
        scalar, as pandas 3.1.0 gives it (measured on the oracle).  pandas
        reduces the frame's values, a 2-D array of the columns' common
        dtype, so:

        - numbers of one kind, or only bools: NumPy's result_type of the
          columns (int8 with uint8 int16, int32 with float32 float64),
          reduced as a Series of that dtype is.  The values are summed in
          the order the frame's values hold them (_pd_values_in_block_order:
          column after column, or row after row for one block with
          contiguous rows, a transposed frame's); but with skipna=True and a
          missing value, pandas fills a row-ordered copy of them, so then
          the float sum and mean add them row by row;
        - only str columns: as a str Series of all the values, column after
          column (pandas concatenates their arrays);
        - anything else (str or bools with other columns, object columns)
          is an object array, reduced one value at a time in that same
          block order: the sum adds them (8 for True, False, 3, 4), min and
          max compare with <= and >= (a tie keeps the first, True before
          1), and the mean takes the values as float64, the first value
          that isn't a number, in row order, raising TypeError;
        - no columns: pandas' ValueError.

        Missing values in an object array, as nanops: with skipna=False the
        sum adds them too (NaN on a TypeError), the mean (after converting
        the values) is np.float64 NaN and min and max NaN; with skipna=True,
        in the row-ordered copy pandas fills, the sum takes them as 0, the
        mean as 0.0 over the count of the others, and min and max as the
        first other value (NaN when there is none).  Datetime and
        category columns are refused."""
        if not sel:
            raise ValueError("no types given")
        from . import _pd_category as CT
        if any(c.dtype is DT or isinstance(c, CT.CatColumn) for c in sel):
            raise _unsupported("DataFrame.%s(axis=None) of a frame with a datetime or category column" % op)
        ds = [c.dtype for c in sel]
        if all(d in INTS or d in FLOATS for d in ds) or all(d == "bool" for d in ds):
            d = "bool" if ds[0] == "bool" else str(np.result_type(*ds))
            filled = d in FLOATS and skipna and any(bool(c.isna().any()) for c in sel)
            flat = self._pd_values_in_block_order(sel, d, True if filled else None)
            return R.reduce_column(Column(d, flat), op, skipna)
        if all(d is STR for d in ds):
            return R.reduce_column(Column(STR, [v for c in sel for v in c._pd_values]), op, skipna)
        vals = self._pd_values_in_block_order(sel)
        # (missing values in the object array, as pandas' nanops treats them; with skipna=True pandas fills a copy of
        # the values, which numpy makes row after row, where the frame's own values come column after column)
        missing = [is_missing(v) for v in vals]
        gaps = any(missing)
        rows = self._pd_values_in_block_order(sel, row_major=True) if gaps or op == "mean" else None
        if op == "mean":
            for v in rows:
                if is_missing(v):
                    continue
                if isinstance(v, str):
                    raise TypeError("Could not convert %r to numeric" % (v,))
                if not isinstance(v, (bool, int, float, np.bool_, np.integer, np.floating)):
                    raise _unsupported("DataFrame.mean(axis=None) of a frame holding %s values" % type(v).__name__)
            if not gaps:
                return R.reduce_column(Column("float64", np.array([float(v) for v in vals], dtype=np.float64)), op, skipna)
            # (pandas converts the values to float64 first (an int past a float's range raises OverflowError), the
            # missing ones NaN; with skipna=False the sum is NaN; else the row-ordered copy, its missing values 0,
            # summed as numpy sums float64 (pairwise), divided by the count of the others)
            filled = [0.0 if is_missing(v) else float(v) for v in rows]
            if not skipna:
                return np.float64("nan")
            count = len(rows) - sum(missing)
            if not count:
                return float("nan")
            total = R.reduce_column(Column("float64", np.array(filled, dtype=np.float64)), "sum", True)
            return np.float64(total) / np.float64(count)
        if gaps:
            if op == "sum":
                if skipna:
                    # (the row-ordered copy, its missing values 0, added one after another)
                    vals = [0 if is_missing(v) else v for v in rows]
                else:
                    # (pandas adds the values themselves, missing ones too, so a missing value that adds (NaN, NaT,
                    # a float32 NaN) gives its own result, an error other than TypeError raises, and one that
                    # can't be added (None) makes the sum NaN, as does a TypeError; a lone value is the sum)
                    r = vals[0]
                    try:
                        for v in vals[1:]:
                            r = r + v
                    except TypeError:
                        return float("nan")
                    return r
            else:
                if not skipna or all(missing):
                    return float("nan")
                # (pandas fills each missing value with the first other value, row after row, in a new array
                # numpy makes row after row, and compares them all in that order: a tie or an error comes out as
                # with that value in place)
                fill = next(v for v in rows if not is_missing(v))
                vals = [fill if is_missing(v) else v for v in rows]
        if not vals:
            return 0 if op == "sum" else float("nan")
        r = vals[0]
        for v in vals[1:]:
            if op == "sum":
                r = r + v
            elif op == "min":
                r = r if r <= v else v
            else:
                r = r if r >= v else v
        return r

    def sum(self, axis=0, skipna=True, numeric_only=False, min_count=0, **kwargs):
        return self._pd_reduce("sum", axis, skipna, numeric_only, kwargs, min_count)

    def mean(self, axis=0, skipna=True, numeric_only=False, **kwargs):
        return self._pd_reduce("mean", axis, skipna, numeric_only, kwargs)

    def min(self, axis=0, skipna=True, numeric_only=False, **kwargs):
        return self._pd_reduce("min", axis, skipna, numeric_only, kwargs)

    def max(self, axis=0, skipna=True, numeric_only=False, **kwargs):
        return self._pd_reduce("max", axis, skipna, numeric_only, kwargs)

    def count(self, axis=0, numeric_only=False):
        if axis is None:
            # (pandas 3: count has no reduction over both axes)
            raise ValueError("No axis named None for object type DataFrame")
        return self._pd_reduce("count", axis, True, numeric_only, {})

    def _pd_truth(self, op, axis, bool_only, skipna, kwargs):
        if kwargs:
            R.numpy_keywords(op, kwargs)
        if axis not in (0, "index", None):
            raise _unsupported("DataFrame.%s(axis=%r)" % (op, axis))
        js = [j for j, c in enumerate(self._pd_cols) if not bool_only or c.dtype == "bool"]
        vals = [bool(R.truth_column(self._pd_cols[j], op, skipna)) for j in js]
        if axis is None:
            # (over both axes, as pandas 3.1: one np.bool_, False for any and True for all of no values)
            return np.bool_(any(vals) if op == "any" else all(vals))
        return Series._pd_new(Column("bool", np.array(vals, dtype=bool)), self._pd_columns._pd_take(js))

    def any(self, *, axis=0, bool_only=False, skipna=True, **kwargs):
        """Whether any value of each column is true: a bool Series."""
        return self._pd_truth("any", axis, bool_only, skipna, kwargs)

    def all(self, *, axis=0, bool_only=False, skipna=True, **kwargs):
        """Whether every value of each column is true: a bool Series."""
        return self._pd_truth("all", axis, bool_only, skipna, kwargs)

    def prod(self, axis=0, skipna=True, numeric_only=False, min_count=0, **kwargs):
        """Each column's product (axis=0), or all the values' (axis=None) (see _pd_reduce.moment_column)."""
        return self._pd_moment("prod", axis, skipna, numeric_only, kwargs, min_count=min_count)

    product = prod

    def std(self, axis=0, skipna=True, ddof=1, numeric_only=False, **kwargs):
        """Each column's standard deviation (axis=0), or all the values' (axis=None)."""
        return self._pd_moment("std", axis, skipna, numeric_only, kwargs, ddof=ddof)

    def var(self, axis=0, skipna=True, ddof=1, numeric_only=False, **kwargs):
        """Each column's variance (axis=0), or all the values' (axis=None)."""
        return self._pd_moment("var", axis, skipna, numeric_only, kwargs, ddof=ddof)

    def _pd_moment(self, op, axis, skipna, numeric_only, kwargs, ddof=1, min_count=0):
        # (prod, std and var as pandas 3.1's: each column's as a Series of it, in a Series of the column labels typed
        # as the frame's sums are; over both axes the values in their common dtype, in the order pandas' frame values
        # hold them (as the sum's); along the rows refused)
        R.check_args("DataFrame.%s" % op, axis, kwargs, 0, (None, 0, "index"))
        skipna = R.bool_skipna(skipna)
        keep = [j for j, c in enumerate(self._pd_cols)
                if not numeric_only or c.dtype in INTS or c.dtype in FLOATS or c.dtype == "bool"]
        sel = [self._pd_cols[j] for j in keep]
        if axis is None:
            ds = [c.dtype for c in sel]
            if not ds or not (all(d in INTS or d in FLOATS for d in ds) or all(d == "bool" for d in ds)):
                raise _unsupported("DataFrame.%s(axis=None) of a frame without columns or with non-numeric ones" % op)
            d = "bool" if ds[0] == "bool" else str(np.result_type(*ds))
            # (pandas' nanprod and nanvar copy a float frame's values to mask them whenever skipna, missing values or
            # not: a C-ordered copy, so they multiply and sum row by row)
            flat = self._pd_values_in_block_order(sel, d, True if d in FLOATS and skipna else None)
            return R.moment_column(Column(d, flat), op, skipna, ddof, min_count)
        vals = [R.moment_column(c, op, skipna, ddof, min_count) for c in sel]
        col = R.numeric_scalars_column(vals)
        if col is not None:
            pass
        elif vals and all(isinstance(v, np.float32) for v in vals):
            col = Column("float32", np.array([float(v) for v in vals], dtype=np.float32))
        else:
            col = column_from(vals) if vals else Column("float64", np.array([], dtype=np.float64))
        return Series._pd_new(col, self._pd_columns._pd_take(keep))

    def cumsum(self, axis=None, skipna=True, *args, **kwargs):
        """Each column's running sum (see _pd_reduce.cumulative_column)."""
        return self._pd_cumulative("sum", axis, skipna, args, kwargs)

    def cumprod(self, axis=None, skipna=True, *args, **kwargs):
        """Each column's running product (see _pd_reduce.cumulative_column)."""
        return self._pd_cumulative("prod", axis, skipna, args, kwargs)

    def _pd_cumulative(self, op, axis, skipna, args, kwargs):
        # (axis None is the rows', as pandas'; along each row refused)
        name = "DataFrame.cum" + op
        if args:
            raise _unsupported("%s(*args)" % name)
        skipna = R.cumulative_skipna(skipna, "cum" + op)
        R.check_args(name, axis, kwargs)
        cols = [R.cumulative_column(c, op, skipna, name) for c in self._pd_cols]
        return DataFrame._pd_new(cols, self._pd_columns.copy(), self._pd_index.copy())

    def round(self, decimals=0, *args, **kwargs):
        """Each numeric column rounded to decimals places (an int), the others
        as they are (see _pd_reduce.round_column)."""
        if args:
            raise _unsupported("DataFrame.round(*args)")
        if kwargs:
            R.numpy_keywords("round", kwargs)
        if isinstance(decimals, dict) or isinstance(decimals, Series):
            raise _unsupported("DataFrame.round(decimals=) of a dict or Series")
        if not isinstance(decimals, (int, np.integer)) or isinstance(decimals, (bool, np.bool_)):
            # (pandas' TypeError: NumPy's np.round then falls back to the frame's values)
            raise TypeError("decimals must be an integer, a dict-like or a Series")
        cols = [R.round_column(c, int(decimals), True) for c in self._pd_cols]
        return DataFrame._pd_new(cols, self._pd_columns.copy(), self._pd_index.copy())

    def take(self, indices, axis=0, **kwargs):
        """The rows (axis=0) or columns (axis=1) at positions indices
        (negative from the end), labels kept."""
        if kwargs:
            raise _unsupported("DataFrame.take(**kwargs)")
        if axis in (0, "index", "rows"):
            return self._pd_take_rows(take_positions(indices, self._pd_index))
        if axis in (1, "columns"):
            return self._pd_take_cols(take_positions(indices, self._pd_columns))
        raise ValueError("No axis named %s for object type DataFrame" % (axis,))

    # --- selection ---------------------------------------------------------

    def _pd_column_series(self, j):
        src = self._pd_cols[j]
        col = src.copy()
        col._pd_source = (src, src._pd_writes)
        return Series._pd_new(col, self._pd_index.copy(), self._pd_columns[j] if not isinstance(self._pd_columns, RangeIndex) else int(self._pd_columns[j]))

    def _pd_take_rows(self, positions):
        out = DataFrame._pd_new([c.take(positions) for c in self._pd_cols], self._pd_columns.copy(), self._pd_index._pd_take(positions))
        out = self._pd_carry_block(self._pd_same_blocks(out), range(len(self._pd_cols)))
        return self._pd_carry_rowblk(out, range(len(self._pd_cols)))

    def _pd_take_cols(self, positions):
        out = DataFrame._pd_new([self._pd_cols[j].copy() for j in positions], self._pd_columns._pd_take(positions), self._pd_index.copy())
        out = self._pd_carry_rowblk(self._pd_carry_block(self._pd_same_blocks(out), positions), positions)
        # (each selected column in the block its source is: one block again where they all come from one)
        return self._pd_keep_split(out, positions)

    def _pd_carry_block(self, out, positions):
        """out's columns are this frame's at positions (copies), taken block by block (positions None: all of them,
        consolidated, as pandas' head and tail): when this frame's blocks are known only in part (_pd_parts, or
        _pd_block holding the columns of one block, the others set since, each its own), out._pd_parts keeps that
        grouping, as pandas' takes keep the blocks; consolidated, out is one block per dtype.  (_pd_block, which
        the Unicode export and corr read, stays as _pd_same_blocks sets it.)"""
        b = self._pd_parts
        if b is None and self._pd_block and not self._pd_one_block():
            b = self._pd_block
        here = {id(c) for c in self._pd_cols}
        # (a column of that block replaced since, its block split in pieces pandas orders apart: not followed)
        if b is not None and out._pd_block is None and all(id(c) in here for c in b):
            if positions is None:
                out._pd_parts = tuple(out._pd_cols)
            else:
                ids = {id(c) for c in b}
                out._pd_parts = tuple(c for j, c in zip(positions, out._pd_cols) if id(self._pd_cols[j]) in ids)
        return out

    def _pd_carry_rowblk(self, out, positions):
        """out's columns are this frame's at positions (copies): out keeps the block of _pd_rowblk."""
        if self._pd_rowblk:
            rows = {id(c) for c in self._pd_rowblk}
            kept = tuple(c for j, c in zip(positions, out._pd_cols) if id(self._pd_cols[j]) in rows)
            out._pd_rowblk = kept or None
        return out

    def _pd_merge_rowblk(self):
        """This frame as pandas' consolidation (a deep copy, head, tail) leaves it: when _pd_rowblk holds its first
        columns, every other column of their dtype a block of its own added after them, pandas merges them in
        column order into one block whose rows are still contiguous (NumPy's concatenate keeps the order of the
        row-contiguous block), so _pd_rowblk then holds all of them.  Returns the frame."""
        rb = self._pd_rowblk
        if rb and all(a is b for a, b in zip(rb, self._pd_cols)):
            d = rb[0].dtype
            self._pd_rowblk = tuple(c for c in self._pd_cols if c.dtype == d)
        return self

    def _pd_rows_contiguous(self):
        """Whether pandas holds this frame as one block whose rows are contiguous: _pd_rowblk holds every column
        (a transposed frame, a cast 2-D array; kept by copy, row takes and column selection).  Its values array
        (DataFrame.values) is then row-major; any other frame's is column-major (one block of contiguous
        columns, or several interleaved into a new array)."""
        rb = self._pd_rowblk
        return bool(rb) and len(rb) == len(self._pd_cols) and {id(c) for c in rb} == {id(c) for c in self._pd_cols}

    def _pd_values_in_block_order(self, sel, d=None, row_major=None):
        """The values of the columns sel, flat, in the order pandas' frame values (DataFrame.values) hold them in
        memory, the order the reductions over both axes walk them: column after column, or row after row.
        row_major=None: the frame's own layout, row after row only when the columns are all of the frame's and
        it is one block with contiguous rows (_pd_rows_contiguous); True: row after row (a C-ordered copy, as
        nanops' fill of missing values makes).  d: a numpy array of that dtype; None: a list of the values as
        Column.tolist gives them."""
        if row_major is None:
            row_major = len(sel) == len(self._pd_cols) and self._pd_rows_contiguous()
        m = len(sel)
        if d is not None:
            arrs = [c._pd_values.astype(d) for c in sel]
            if not row_major or m < 2:
                return np.concatenate(arrs) if arrs else np.array([], dtype=d)
            flat = np.empty(len(self) * m, dtype=d)
            for j, a in enumerate(arrs):
                flat[j::m] = a
            return flat
        lists = [c.tolist() for c in sel]
        if not row_major:
            return [v for vals in lists for v in vals]
        return [vals[i] for i in range(len(self)) for vals in lists]

    def _pd_same_blocks(self, out, consolidated=False):
        # (out, derived block by block from self: one block where self is (or where pandas consolidates it))
        unknown = self._pd_unicode_one_block() is None
        if consolidated or self._pd_one_block():
            out._pd_block = tuple(out._pd_cols)
        if consolidated:
            out._pd_split = False
        else:
            self._pd_keep_split(out)
        if not consolidated:
            self._pd_shared = out._pd_shared = _SHARED_LAYOUT_UNKNOWN if unknown else True
        return out

    def _pd_row_series(self, i, cols=None, d=None):
        # (d given: a row as apply passes it, taken from the whole frame's values: Python's scalars in a mixed one, but
        # NumPy's in one of a single kind, an object row here only for an integer or bool category's missing value)
        js = list(range(len(self._pd_cols))) if cols is None else cols
        sel = [self._pd_cols[j] for j in js]
        ds = [c._pd_dtype.categories._pd_column().dtype if _is_cat_column(c) else c.dtype for c in sel]
        python = d is not None and not (all(t in INTS for t in ds) or all(t == "bool" for t in ds))
        if d is None:
            d = _common_dtype(sel, i)
        return Series._pd_new(_column_of(_row_values(sel, i, d, python), d), self._pd_columns._pd_take(js), self._pd_index[i])

    def _pd_select(self, rows, rscalar, cols, cscalar, rows_slice=False, mask=False):
        if rscalar and cscalar:
            return self._pd_cols[cols[0]].value(rows[0])
        if cscalar:
            s = self._pd_column_series(cols[0])
            # (every row by a slice or a mask: the frame's own column, which groupby then leaves out)
            return s if (rows_slice or mask) and rows == list(range(len(self))) else s._pd_take(rows)
        if rscalar:
            return self._pd_row_series(rows[0], cols)
        out = DataFrame._pd_new([self._pd_cols[j].take(rows) for j in cols], self._pd_columns._pd_take(cols), self._pd_index._pd_take(rows))
        # (taken block by block: each selected column in its block, one block again where they all come from one)
        self._pd_keep_split(out, cols)
        # (.iloc/.loc take rows and columns out of each block: a block with contiguous rows keeps them, except
        # rows taken by a list or a mask (rows_slice False) out of a slice of the block's columns short of all
        # of them: a view, not contiguous, which pandas' take copies in C order (all the rows in order it doesn't
        # take: the view stays)
        rb = self._pd_rowblk
        if rb and not rows_slice and rows != list(range(len(self))):
            at = {id(c): k for k, c in enumerate(rb)}
            idx = [at[id(self._pd_cols[j])] for j in cols if id(self._pd_cols[j]) in at]
            step = idx[1] - idx[0] if len(idx) > 1 else 0
            if step and idx != list(range(len(rb))) and all(b - a == step for a, b in zip(idx, idx[1:])):
                # (that copy is one block of the block's columns, the columns set since blocks of their own after it)
                out._pd_parts = tuple(c for j, c in zip(cols, out._pd_cols) if id(self._pd_cols[j]) in at)
                return out
        return self._pd_carry_rowblk(self._pd_carry_block(out, cols), cols)

    def _pd_col_positions(self, key):
        """Columns for df[key] with a label or a list of labels."""
        X.refuse_categorical_key(key)
        if X.is_list_like(key):
            return X.loc_positions(self._pd_columns, key)
        if isinstance(key, tuple):
            raise _unsupported("DataFrame[tuple]")
        # (a string names the columns of a period, a month's, as in .loc)
        p = self._pd_columns._pd_scalar_positions(key)
        return ([p], True) if not isinstance(p, list) else (p, False)

    def __getitem__(self, key):
        key = unzero(key)
        if isinstance(key, DataFrame):
            raise _unsupported("DataFrame[DataFrame] (where)")
        if isinstance(key, slice):
            rows = X.getitem_slice_positions(self._pd_index, key)
            return self._pd_take_rows(rows)
        if X.is_bool_key(key):
            return self._pd_take_rows(X.mask_positions(key, len(self), self._pd_index))
        cols, scalar = self._pd_col_positions(key)
        if scalar:
            return self._pd_column_series(cols[0])
        return self._pd_take_cols(cols)

    # --- time series (design-pandas-xlsx-timeseries PR A) --------------------

    def dropna(self, *, axis=0, how=RS.NO_VALUE, thresh=RS.NO_VALUE, subset=None, inplace=_INPLACE, ignore_index=False):
        """The rows without a missing value (how='any'), with at least one
        value (how='all'), or with at least `thresh` values, counting the
        `subset` columns only if given."""
        inplace = inplace_given(inplace, "DataFrame.dropna")
        if axis not in (0, "index", "rows") or ignore_index:
            raise _unsupported("DataFrame.dropna(axis=, ignore_index=)")
        if how is not RS.NO_VALUE and thresh is not RS.NO_VALUE:
            raise TypeError("You cannot set both the how and thresh arguments at the same time.")
        if how is RS.NO_VALUE:
            how = "any"
        if how not in ("any", "all"):
            raise ValueError("invalid how option: %s" % (how,))
        if subset is None:
            js = list(range(len(self._pd_cols)))
        else:
            labels = [subset] if not X.is_list_like(subset) else list(subset)
            js = []
            missing = []
            for lab in labels:
                try:
                    p = self._pd_columns._pd_positions(lab)
                except KeyError:
                    missing.append(lab)
                    continue
                js.extend(p if isinstance(p, list) else [p])
            if missing:
                raise KeyError(missing)
        present = np.zeros(len(self), dtype=np.int64)
        for j in js:
            present = present + (~self._pd_cols[j].isna()).astype(np.int64)
        need = thresh if thresh is not RS.NO_VALUE else len(js) if how == "any" else 1
        # (thresh=None: no count is >= None)
        keep = [i for i, k in enumerate(present.tolist()) if need is not None and k >= need]
        out = self._pd_take_rows(keep)
        if inplace:
            self._pd_init(out._pd_cols, out._pd_columns, out._pd_index)
            return None
        return out

    def diff(self, periods=1, axis=0):
        if axis not in (0, "index", "rows"):
            raise _unsupported("DataFrame.diff(axis=1)")
        return DataFrame._pd_new([diff_column(c, periods) for c in self._pd_cols], self._pd_columns.copy(), self._pd_index.copy())

    def set_index(self, keys, *, drop=True, append=False, inplace=_INPLACE, verify_integrity=False):
        """A column as the index (one column label; drop it from the
        columns unless drop=False)."""
        inplace = inplace_given(inplace, "DataFrame.set_index")
        if append or verify_integrity or X.is_list_like(keys):
            raise _unsupported("DataFrame.set_index(a list, append=, verify_integrity=)")
        p = self._pd_columns._pd_positions(keys)
        if isinstance(p, list):
            raise _unsupported("DataFrame.set_index of a repeated column label")
        from . import _pd_category as CT
        if isinstance(self._pd_cols[p], CT.CatColumn):
            # (pandas makes a CategoricalIndex of it)
            raise CT.refuse("set_index of a category column")
        index = Index(self._pd_cols[p].copy(), name=keys)
        js = [j for j in range(len(self._pd_cols)) if j != p or not drop]
        out = DataFrame._pd_new([self._pd_cols[j].copy() for j in js], self._pd_columns._pd_take(js), index)
        if inplace:
            self._pd_init(out._pd_cols, out._pd_columns, out._pd_index)
            return None
        return out

    # --- sorting and reshaping -----------------------------------------------

    def apply(self, func, axis=0, raw=False, result_type=None, args=(), by_row="compat", engine=None, engine_kwargs=None, **kwargs):
        """func of each column (axis=0) or each row (axis=1), as Series: a
        Series of the results when they are scalars; with axis=0, a frame of
        them when they are Series."""
        if raw or result_type is not None or by_row != "compat" or engine is not None or engine_kwargs is not None or not callable(func):
            raise _unsupported("DataFrame.apply(raw=, result_type=, by_row=, engine=, a func name)")
        if axis not in (0, "index", "rows", 1, "columns"):
            raise ValueError("No axis named %s for object type DataFrame" % (axis,))
        if len(self) == 0 or not self._pd_cols:
            # (pandas' empty result: probe a float64 Series, empty for columns, indexed for rows; a value is
            # broadcast over the other axis's labels (nan where there are none), a Series result gives a copy)
            agg = self._pd_columns if axis in (0, "index", "rows") else self._pd_index
            reduce = False
            state = _apply_state(self)
            try:
                probe = Series([], dtype="float64") if axis in (0, "index", "rows") else Series(index=self._pd_columns, dtype="float64")
                r = func(probe, *args, **kwargs)
                reduce = not isinstance(r, Series)
            except Exception:
                pass
            _apply_check(self, state)
            if not reduce:
                return self.copy()
            if not len(agg):
                return Series([], index=agg.copy(), dtype="float64")
            # The inference result determines shape only. The reduction gets a fresh empty argument.
            r = func(Series([], dtype="float64"), *args, **kwargs)
            _apply_check(self, state)
            return Series(r, index=agg.copy())
        state = _apply_state(self)
        if axis in (0, "index", "rows"):
            results = []
            for j in range(len(self._pd_cols)):
                results.append(func(self._pd_column_series(j), *args, **kwargs))
                _apply_check(self, state)
            index = self._pd_columns
        elif axis in (1, "columns"):
            # (the check's common case inline, as there is a call per row: the same objects, names and writes)
            cols, each, writes, columns, cname, rows, rname = state
            results = []
            # (each row in the whole frame's dtype, as pandas takes apply's rows from its values)
            d = _common_dtype(self._pd_cols, None, refuse=False)
            for i in range(len(self)):
                results.append(func(self._pd_row_series(i, None, d), *args, **kwargs))
                if not (self._pd_cols is cols and self._pd_columns is columns and self._pd_index is rows
                        and columns._pd_name is cname and rows._pd_name is rname and cols == each
                        and sum(map(_WRITES, cols)) == writes):
                    _apply_check(self, state)
            index = self._pd_index
        else:
            raise ValueError("No axis named %s for object type DataFrame" % (axis,))
        if results and all(isinstance(r, Series) for r in results):
            if axis not in (0, "index", "rows"):
                raise _unsupported("DataFrame.apply(axis=1) with a func returning a Series")
            if all(_same_index(r._pd_index, self._pd_index) for r in results):
                # (each column's result on the frame's own labels, as pd.to_numeric gives: the frame's index and
                # columns, their names and repeated labels kept)
                return DataFrame._pd_new([r._pd_col.copy() for r in results], self._pd_columns.copy(), self._pd_index.copy())
            # (otherwise the results aligned as pandas does, keyed by position so that a repeated label keeps each
            # of its columns; then the frame's columns put back)
            out = DataFrame(dict(enumerate(results)))
            out._pd_columns = self._pd_columns.copy()
            return out
        if any(isinstance(r, (Series, DataFrame)) for r in results):
            raise _unsupported("DataFrame.apply with a func returning a mix of Series and values")
        col = column_from(results)
        refuse_complex_column(col)
        return Series._pd_new(col, index.copy())

    def fillna(self, value=RS.NO_VALUE, *, axis=None, inplace=_INPLACE, limit=None):
        """The missing values replaced by value: a scalar for every column,
        or a dict of column -> value (columns it doesn't name, and names that
        aren't columns, left alone)."""
        value = unzero(value)
        if value is RS.NO_VALUE:
            raise TypeError("NDFrame.fillna() missing 1 required positional argument: 'value'")
        inplace = RS.fill_inplace(inplace)
        if axis not in (None, 0, "index", "rows") or limit is not None:
            raise _unsupported("DataFrame.fillna(axis=, limit=)")
        labels = self._pd_columns.tolist()
        if isinstance(value, dict):
            if any(isinstance(v, (Series, DataFrame)) for v in value.values()):
                raise _unsupported("DataFrame.fillna(a dict holding a Series)")
            cols = [c.copy() if not RS.hashable(lab) or lab not in value else
                    RS.fill_mapped(c, self._pd_index, value[lab]) if isinstance(value[lab], dict) else
                    RS.fill_column(c, value[lab]) for c, lab in zip(self._pd_cols, labels)]
        elif value is not None and not _is_scalar(value):
            raise _unsupported("DataFrame.fillna(a %s)" % type(value).__name__)
        else:
            cols = [RS.fill_column(c, value, inplace) for c in self._pd_cols]
            if inplace:
                RS.check_filled(self._pd_cols, cols, value)
        if inplace:
            self._pd_cols = cols
            return self
        return self._pd_keep_split(DataFrame._pd_new(cols, self._pd_columns.copy(), self._pd_index.copy()))

    def rename(self, mapper=None, *, index=None, columns=None, axis=None, copy=None, inplace=_INPLACE, level=None,
               errors="ignore"):
        """The index's and/or the columns' labels mapped (a dict or a
        function each); `mapper` with axis (the index by default) is the
        other spelling."""
        inplace = inplace_given(inplace, "DataFrame.rename")
        if level is not None:
            raise _unsupported("DataFrame.rename(level=)")
        if mapper is not None:
            if index is not None or columns is not None:
                raise TypeError("Cannot specify both 'mapper' and any of 'index' or 'columns'")
            if axis in (1, "columns"):
                columns = mapper
            elif axis in (None, 0, "index", "rows"):
                index = mapper
            else:
                raise ValueError("No axis named %s for object type DataFrame" % (axis,))
        if index is None and columns is None:
            raise TypeError("must pass an index to rename")
        new_index = RS.relabel(self._pd_index, index, errors, "DataFrame.rename") if index is not None else self._pd_index.copy()
        new_columns = RS.relabel(self._pd_columns, columns, errors, "DataFrame.rename") if columns is not None else self._pd_columns.copy()
        out = DataFrame._pd_new([c.copy() for c in self._pd_cols], new_columns, new_index)
        self._pd_keep_split(out)
        if inplace:
            self._pd_init(out._pd_cols, out._pd_columns, out._pd_index)
            return None
        return out

    def reset_index(self, level=None, *, drop=False, inplace=_INPLACE, col_level=0, col_fill="",
                    allow_duplicates=False, names=None):
        """A new RangeIndex; the old index becomes the first column (named
        after it, or 'index', or 'level_0' when 'index' is taken) unless
        drop=True."""
        inplace = inplace_given(inplace, "DataFrame.reset_index")
        if level is not None or col_level != 0 or col_fill != "" or allow_duplicates or names is not None:
            raise _unsupported("DataFrame.reset_index(level=, col_level=, col_fill=, allow_duplicates=, names=)")
        cols = [c.copy() for c in self._pd_cols]
        labels = self._pd_columns.tolist()
        if not drop:
            name = self._pd_index.name
            if name is None:
                name = "index" if "index" not in labels else "level_0"
            if name in labels:
                raise ValueError("cannot insert %s, already exists" % (name,))
            cols = [self._pd_index._pd_column().copy()] + cols
            # (pandas inserts the label into the columns' index: its name kept, and an object index with labels
            # stays object; an empty one infers the label's dtype)
            old = self._pd_columns
            keep = labels and old._pd_column().dtype == "object"
            columns = Index([name] + labels, dtype="object" if keep else None, name=old.name)
        else:
            columns = self._pd_columns.copy()
        out = DataFrame._pd_new(cols, columns, default_index(len(self)))
        if inplace:
            self._pd_init(out._pd_cols, out._pd_columns, out._pd_index)
            return None
        return out

    def astype(self, dtype, copy=None, errors="raise"):
        """A copy with every column as dtype, or with the columns a dict
        names as its dtypes (the others copied)."""
        if errors != "raise":
            raise _unsupported("DataFrame.astype(errors=)")
        labels = self._pd_columns.tolist()
        if isinstance(dtype, dict):
            dtype = _by_label(dtype, labels)
            for k in dtype:
                if k not in labels:
                    raise KeyError("Only a column name can be used for the key in a dtype mappings argument. '%s' not found in columns." % (k,))
            cols = [_astype(c, dtype[lab]) if lab in dtype else c.copy() for c, lab in zip(self._pd_cols, labels)]
        else:
            cols = [_astype(c, dtype) for c in self._pd_cols]
        out = DataFrame._pd_new(cols, self._pd_columns.copy(), self._pd_index.copy())
        # (pandas casts block by block: one block stays one where all the columns had one dtype)
        one = not isinstance(dtype, dict) and all(c.dtype == self._pd_cols[0].dtype for c in self._pd_cols)
        if not isinstance(dtype, dict):
            # (each block cast as it is: one with contiguous rows keeps them)
            self._pd_carry_rowblk(out, range(len(self._pd_cols)))
        if one:
            return self._pd_same_blocks(out)
        if isinstance(dtype, dict):
            # (a dict's columns cast one by one and put side by side: a block for each)
            return out._pd_set_groups(range(len(cols)))
        # (several blocks cast one by one: each column in the block its source is)
        return out._pd_set_groups(self._pd_groups())

    def sort_values(self, by, *, axis=0, ascending=True, inplace=_INPLACE, kind="quicksort", na_position="last",
                    ignore_index=False, key=None):
        """The rows in the order of the columns `by` (a label or a list of
        labels, the first one first), each ascending or not."""
        inplace = inplace_given(inplace, "DataFrame.sort_values")
        if axis not in (0, "index", "rows") or key is not None:
            raise _unsupported("DataFrame.sort_values(axis=, key=)")
        labels = list(by) if X.is_list_like(by) else [by]
        flags = S.check_ascending(ascending)
        cols = []
        for lab in labels:
            p = self._pd_columns._pd_positions(lab)
            if isinstance(p, list):
                raise ValueError("The column label '%s' is not unique." % (lab,))
            cols.append(self._pd_cols[p])
        # (one flag applies to every key; a list has one flag per key)
        if not S.is_sequence(ascending):
            flags = flags * len(labels)
        elif len(flags) != len(labels):
            raise ValueError("Length of ascending (%d) != length of by (%d)" % (len(flags), len(labels)))
        S.check_na_position(na_position)
        S.check_kind(kind)
        out = self._pd_take_rows(S.sort_positions(cols, flags, na_position) if labels else list(range(len(self))))
        if ignore_index:
            out._pd_index = default_index(len(out))
        if inplace:
            self._pd_init(out._pd_cols, out._pd_columns, out._pd_index)
            return None
        return out

    def drop(self, labels=None, *, axis=0, index=None, columns=None, level=None, inplace=_INPLACE, errors="raise"):
        """Without the rows (axis=0, or index=) or the columns (axis=1, or
        columns=) of labels, every one of a repeated label."""
        inplace = inplace_given(inplace, "DataFrame.drop")
        if level is not None:
            raise _unsupported("DataFrame.drop(level=)")
        if labels is not None:
            if index is not None or columns is not None:
                raise ValueError("Cannot specify both 'labels' and 'index'/'columns'")
            if axis in (0, "index", "rows"):
                index = labels
            elif axis in (1, "columns"):
                columns = labels
            else:
                raise ValueError("No axis named %s for object type DataFrame" % (axis,))
        elif index is None and columns is None:
            raise ValueError("Need to specify at least one of 'labels', 'index' or 'columns'")
        out = self
        if columns is not None:
            keep = CB.keep_positions(out._pd_columns, columns, errors)
            out = self._pd_keep_split(DataFrame._pd_new([out._pd_cols[j].copy() for j in keep], CB.kept_index(out._pd_columns, keep), out._pd_index.copy()), keep)
            if len(keep) < 2 or all(b - a == keep[1] - keep[0] for a, b in zip(keep, keep[1:])):
                # (pandas' drop keeps a slice of a block as a view, its rows still contiguous; other columns it
                # splits out one by one)
                self._pd_carry_rowblk(out, keep)
        if index is not None:
            keep = CB.keep_positions(out._pd_index, index, errors)
            out = out._pd_keep_split(DataFrame._pd_new([c.take(keep) for c in out._pd_cols], out._pd_columns.copy(), CB.kept_index(out._pd_index, keep)))
        if out is self:
            out = self.copy()
        if inplace:
            self._pd_init(out._pd_cols, out._pd_columns, out._pd_index)
            return None
        return out

    def melt(self, id_vars=None, value_vars=None, var_name=None, value_name="value", col_level=None, ignore_index=True):
        """Wide to long, as pandas 3.1's melt: the id_vars columns repeated
        once for each value column, a column of the value columns' labels
        (var_name, the columns' name or 'variable') and one of their values
        end to end (value_name; concat's dtype rules)."""
        if col_level is not None:
            raise _unsupported("DataFrame.melt(col_level=) (a MultiIndex)")
        labels = self._pd_columns.tolist()
        if RS.hashable(value_name) and value_name in self._pd_columns:
            raise ValueError("value_name (%s) cannot match an element in the DataFrame columns." % (value_name,))
        ids = [] if id_vars is None else (list(id_vars) if X.is_list_like(id_vars) else [id_vars])
        values = None if value_vars is None else (list(value_vars) if X.is_list_like(value_vars) else [value_vars])
        js = list(range(len(labels)))
        if ids or values:
            wanted = ids + (values or [])
            missing = [lab for lab in wanted if lab not in self._pd_columns]
            if missing:
                raise KeyError("The following id_vars or value_vars are not present in the DataFrame: %r" % (missing,))
            if values is not None:
                js = []
                for lab in wanted:
                    p = self._pd_columns._pd_positions(lab)
                    for q in (p if isinstance(p, list) else [p]):
                        if q not in js:
                            js.append(q)
        if var_name is None:
            var_name = self._pd_columns.name if self._pd_columns.name is not None else "variable"
        elif X.is_list_like(var_name) or isinstance(var_name, tuple):
            raise ValueError("var_name=%r must be a scalar." % (var_name,))
        names = ids + [var_name, value_name]
        dups = [x for x in names if names.count(x) > 1]
        if dups:
            raise ValueError("melt output columns cannot contain duplicate names: %r" % (list(dict.fromkeys(dups)),))
        id_js = []
        for lab in ids:
            p = self._pd_columns._pd_positions(lab)
            if isinstance(p, list):
                raise _unsupported("DataFrame.melt with a repeated id column label")
            id_js.append(p)
        value_js = [j for j in js if j not in id_js]
        n, k = len(self), len(value_js)
        cols = [CB.join_columns([self._pd_cols[j]] * k) if k else self._pd_cols[j].take([]) for j in id_js]
        var_labels = self._pd_columns._pd_column().take([j for j in value_js for _ in range(n)])
        cols.append(var_labels)
        cols.append(CB.join_columns([self._pd_cols[j] for j in value_js]) if k else Column("float64", np.array([], dtype=np.float64)))
        index = default_index(n * k) if ignore_index else self._pd_index._pd_take(list(range(n)) * k)
        return DataFrame._pd_new(cols, Index(names), index)

    def describe(self, percentiles=None, include=None, exclude=None):
        """Series.describe of each numeric column (or of every column when
        none is numeric, or include='all', or those include/exclude select),
        side by side: the rows of the shortest first (count, unique, top,
        freq before mean, std, ...), NaN where a column has no such row."""
        qs = ST.refine_percentiles(percentiles)
        if not self._pd_cols:
            raise ValueError("Cannot describe a DataFrame without columns")
        dtypes = [c.dtype for c in self._pd_cols]
        every = list(range(len(dtypes)))
        if include is None and exclude is None:
            keep = [j for j, d in enumerate(dtypes) if ST.is_numeric(d) or d is DT] or every
        elif isinstance(include, str) and include == "all":
            if exclude is not None:
                raise ValueError("exclude must be None when include is 'all'")
            keep = every
        else:
            keep = ST.select_columns(dtypes, include, exclude)
            if not keep:
                raise ValueError("No columns match the specified include or exclude data types")
        labels = ST.format_percentiles(qs)
        descs = [ST.describe_column(self._pd_cols[j], qs, labels, "DataFrame.describe") for j in keep]
        names = []
        for d in sorted(descs, key=lambda d: len(d[0])):
            for x in d[0]:
                if x not in names:
                    names.append(x)
        cols = []
        for (nm, values, forced), j in zip(descs, keep):
            got = dict(zip(nm, values))
            row = [got[x] if x in got else np.nan for x in names]
            cols.append(ST.describe_values(row, forced, ST.is_numeric(dtypes[j])))
        return DataFrame._pd_new(cols, self._pd_columns._pd_take(keep), Index(names))

    def corr(self, method="pearson", min_periods=1, numeric_only=False):
        """The correlation of each pair of columns over the rows where both
        are finite: Pearson's, Spearman's, Kendall's tau-b or a function of
        two arrays (see _pd_corr, which follows pandas' steps). Columns
        convert as to_numpy(dtype=float) does, before the method is checked;
        numeric_only keeps the numbers and bools."""
        from . import _pd_corr as CR
        return CR.frame_corr(self, method, min_periods, numeric_only)

    def cov(self, min_periods=None, ddof=1, numeric_only=False):
        """The covariance of each pair of columns: numpy's cov when no value
        is missing, else pandas' nancorr over the rows where both are finite
        (ddof then unused, as in pandas); see _pd_corr."""
        from . import _pd_corr as CR
        return CR.frame_cov(self, min_periods, ddof, numeric_only)

    def rank(self, axis=0, method="average", numeric_only=False, na_option="keep", ascending=True, pct=False):
        """Each column's ranks (axis 0) or each row's (axis 1), float64, as
        pandas' rank_2d ranks the frame's values (see _pd_rank)."""
        from . import _pd_rank as RK
        axis = RK.axis_number(axis, "DataFrame")
        RK.check_na_option(na_option)
        if CB.truth(numeric_only):
            # (pandas' _get_numeric_data: the integer, float and bool columns)
            js = [j for j, c in enumerate(self._pd_cols) if RK.is_numeric(c)]
            labels = self._pd_columns._pd_take(js)
        else:
            js = list(range(len(self._pd_cols)))
            labels = self._pd_columns.copy()
        cols = RK.rank_frame([self._pd_cols[j] for j in js], axis, method, ascending, na_option, pct, "DataFrame.rank")
        return DataFrame._pd_new(cols, labels, self._pd_index.copy())

    def groupby(self, by=None, level=None, *, as_index=True, sort=True, group_keys=True, observed=True, dropna=True):
        """The frame grouped by one key (a column label, a Series of the same
        labels, a list of keys, or the index); see _pd_groupby."""
        from ._pd_groupby import group_frame
        return group_frame(self, by, level, as_index, sort, group_keys, observed, dropna)

    def memory_usage(self, index=True, deep=False):
        """The bytes pandas counts for each column (and the index, first,
        labelled 'Index'): a Series of int64; see _pd_info."""
        if deep:
            INF.check_deep("DataFrame.memory_usage(deep=True)", self._pd_cols, self._pd_index if index else None)
        sizes = [INF.column_nbytes(c) for c in self._pd_cols]
        labels = self._pd_columns.tolist()
        if index:
            sizes = [INF.index_nbytes(self._pd_index)] + sizes
            labels = ["Index"] + labels
        return Series._pd_new(Column("int64", np.array(sizes, dtype=np.int64)), Index(labels) if index else self._pd_columns.copy())

    def info(self, verbose=None, buf=None, max_cols=None, memory_usage=None, show_counts=None):
        return INF.frame_info(self, verbose, buf, max_cols, memory_usage, show_counts)

    def clip(self, lower=None, upper=None, *, axis=None, inplace=False, **kwargs):
        """The values bounded below by lower and above by upper, each column
        (see _pd_clip)."""
        from . import _pd_clip as CL
        return CL.clip_frame(self, lower, upper, axis, inplace, kwargs)

    def __getattr__(self, name):
        if not name.startswith("_pd_") and not name.startswith("__"):
            # (a pandas method or property comes before a column of that name, as pandas' class attributes do: a
            # column named 'where' doesn't make df.where a Series)
            from ._pd_names import DATAFRAME
            if name in DATAFRAME:
                raise unsupported_name("DataFrame.%s" % name)
            if name in self._pd_columns:
                return self[name]
        # (a private name, or a user's subclass, told by identity, reading nothing of the user's: the plain
        # AttributeError, with its name and obj, as pandas')
        if name.startswith("_") or type(self) is not DataFrame:
            raise context(AttributeError("'DataFrame' object has no attribute '%s'" % name), name, self)
        # (missing()'s error, made here: a hasattr() probe pays no call for it)
        e = context(NotInSagebrushYet("'DataFrame' object has no attribute '%s'" % name), name, self)
        e._pd_missing_hint = _HINT
        raise e

    # --- arithmetic (_pd_frame_arith) ---------------------------------------

    def __add__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "add")

    def __radd__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "add", True)

    def __sub__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "sub")

    def __rsub__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "sub", True)

    def __mul__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mul")

    def __rmul__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mul", True)

    def __truediv__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "truediv")

    def __rtruediv__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "truediv", True)

    def __floordiv__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "floordiv")

    def __rfloordiv__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "floordiv", True)

    def __mod__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mod")

    def __rmod__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mod", True)

    def __pow__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "pow")

    def __rpow__(self, other):
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "pow", True)

    def __matmul__(self, other):
        raise _unsupported("DataFrame.__matmul__ (a matrix product)")

    def __rmatmul__(self, other):
        if not isinstance(other, np.ndarray):
            raise _unsupported("DataFrame.__rmatmul__ (a matrix product)")
        # (an array times a frame: on the frame's columns)
        r = np.matmul(other, np.asarray(self))
        return Series(r, index=self.columns) if r.ndim == 1 else DataFrame(r, columns=self.columns)

    def _pd_bits(self, other, op):
        from ._pd_series import bits
        values, other = np.asarray(self), unzero(other)
        kind = np.asarray(other).dtype.kind
        if not isinstance(other, (np.ndarray, np.generic)) or kind not in "biu" or values.dtype.kind not in "biu":
            return NotImplemented
        if np.ndim(other) == 1 and len(other) != len(self.columns):
            raise ValueError("Unable to coerce to Series, length must be %d: given %d" % (len(self.columns), len(other)))
        if np.ndim(other) == 2 and other.shape in ((1, self.shape[1]), (self.shape[0], 1)):
            other = np.broadcast_to(other, self.shape)  # (one row or one column stretched, as pandas')
        if np.ndim(other) == 2 and other.shape != self.shape:
            raise ValueError("Unable to coerce to DataFrame, shape must be %s: given %s" % (self.shape, other.shape))
        return DataFrame(bits(values, other, kind, op), index=self.index, columns=self.columns)

    def __and__(self, other):
        return self._pd_bits(other, "and")

    def __or__(self, other):
        return self._pd_bits(other, "or")

    def __xor__(self, other):
        return self._pd_bits(other, "xor")

    __rand__, __ror__, __rxor__ = __and__, __or__, __xor__

    def __divmod__(self, other):
        # (pandas' own: self // other, and self - (self // other) * other, so divmod(1.0, inf) leaves NaN)
        from . import _pd_frame_arith as FA
        div = FA.binary(self, other, "floordiv")
        return div, FA.binary(self, FA.binary(div, other, "mul"), "sub")

    def __rdivmod__(self, other):
        # (pandas' own: other // self, and other - (other // self) * self)
        from . import _pd_frame_arith as FA
        div = FA.binary(self, other, "floordiv", True)
        return div, FA.binary(FA.binary(div, self, "mul"), other, "sub", True)

    def __neg__(self):
        from . import _pd_frame_arith as FA
        return FA.unary(self, "neg")

    def __pos__(self):
        from . import _pd_frame_arith as FA
        return FA.unary(self, "pos")

    def __abs__(self):
        from . import _pd_frame_arith as FA
        return FA.unary(self, "abs")

    def abs(self):
        """Each value's absolute value."""
        return self.__abs__()

    def add(self, other, axis="columns", level=None, fill_value=None):
        """Named add: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "add", False, fill_value, axis, level, True)

    def sub(self, other, axis="columns", level=None, fill_value=None):
        """Named sub: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "sub", False, fill_value, axis, level, True)

    def subtract(self, other, axis="columns", level=None, fill_value=None):
        """Named sub: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "sub", False, fill_value, axis, level, True)

    def mul(self, other, axis="columns", level=None, fill_value=None):
        """Named mul: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mul", False, fill_value, axis, level, True)

    def multiply(self, other, axis="columns", level=None, fill_value=None):
        """Named mul: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mul", False, fill_value, axis, level, True)

    def truediv(self, other, axis="columns", level=None, fill_value=None):
        """Named truediv: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "truediv", False, fill_value, axis, level, True)

    def div(self, other, axis="columns", level=None, fill_value=None):
        """Named truediv: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "truediv", False, fill_value, axis, level, True)

    def divide(self, other, axis="columns", level=None, fill_value=None):
        """Named truediv: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "truediv", False, fill_value, axis, level, True)

    def floordiv(self, other, axis="columns", level=None, fill_value=None):
        """Named floordiv: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "floordiv", False, fill_value, axis, level, True)

    def mod(self, other, axis="columns", level=None, fill_value=None):
        """Named mod: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mod", False, fill_value, axis, level, True)

    def pow(self, other, axis="columns", level=None, fill_value=None):
        """Named pow: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "pow", False, fill_value, axis, level, True)

    def radd(self, other, axis="columns", level=None, fill_value=None):
        """Named radd: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "add", True, fill_value, axis, level, True)

    def rsub(self, other, axis="columns", level=None, fill_value=None):
        """Named rsub: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "sub", True, fill_value, axis, level, True)

    def rmul(self, other, axis="columns", level=None, fill_value=None):
        """Named rmul: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mul", True, fill_value, axis, level, True)

    def rtruediv(self, other, axis="columns", level=None, fill_value=None):
        """Named rtruediv: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "truediv", True, fill_value, axis, level, True)

    def rdiv(self, other, axis="columns", level=None, fill_value=None):
        """Named rtruediv: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "truediv", True, fill_value, axis, level, True)

    def rfloordiv(self, other, axis="columns", level=None, fill_value=None):
        """Named rfloordiv: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "floordiv", True, fill_value, axis, level, True)

    def rmod(self, other, axis="columns", level=None, fill_value=None):
        """Named rmod: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "mod", True, fill_value, axis, level, True)

    def rpow(self, other, axis="columns", level=None, fill_value=None):
        """Named rpow: as the operator, with axis ('columns' lines a Series or
        list-like up with the columns, 'index' with the rows) and fill_value
        (where one side is missing and the other isn't)."""
        from . import _pd_frame_arith as FA
        return FA.binary(self, other, "pow", True, fill_value, axis, level, True)

    # --- comparisons (_pd_frame_arith.compare) ------------------------------

    def __eq__(self, other):
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "eq")

    def __ne__(self, other):
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "ne")

    def __lt__(self, other):
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "lt")

    def __le__(self, other):
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "le")

    def __gt__(self, other):
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "gt")

    def __ge__(self, other):
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "ge")

    def eq(self, other, axis="columns", level=None):
        """Named eq: aligned on both axes (a label one side lacks compares
        False, True for ne), a bool frame."""
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "eq", axis, level, True)

    def ne(self, other, axis="columns", level=None):
        """Named ne: aligned on both axes (a label one side lacks compares
        False, True for ne), a bool frame."""
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "ne", axis, level, True)

    def lt(self, other, axis="columns", level=None):
        """Named lt: aligned on both axes (a label one side lacks compares
        False, True for ne), a bool frame."""
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "lt", axis, level, True)

    def le(self, other, axis="columns", level=None):
        """Named le: aligned on both axes (a label one side lacks compares
        False, True for ne), a bool frame."""
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "le", axis, level, True)

    def gt(self, other, axis="columns", level=None):
        """Named gt: aligned on both axes (a label one side lacks compares
        False, True for ne), a bool frame."""
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "gt", axis, level, True)

    def ge(self, other, axis="columns", level=None):
        """Named ge: aligned on both axes (a label one side lacks compares
        False, True for ne), a bool frame."""
        from . import _pd_frame_arith as FA
        return FA.compare(self, other, "ge", axis, level, True)


    def __setitem__(self, key, value):
        key, value = unzero(key), unzero(value)
        if isinstance(key, DataFrame):
            raise _unsupported("DataFrame[DataFrame] = value (where)")
        X.refuse_categorical_key(key)
        if isinstance(key, slice) or X.is_bool_key(key):
            rows = X.getitem_slice_positions(self._pd_index, key) if isinstance(key, slice) \
                else X.mask_positions(key, len(self), self._pd_index)
            self._pd_set(rows, list(range(len(self._pd_cols))), value)
            return
        if X.is_list_like(key):
            raise _unsupported("DataFrame[list of labels] = value")
        self._pd_set_column(key, value)

    def _pd_grow_rows(self, index):
        """A frame without rows given index's rows, each column missing on
        them."""
        if self._pd_index.name is not None:
            index.name = self._pd_index.name
        self._pd_cols = [_missing_like(c, len(index)) for c in self._pd_cols]
        self._pd_index = index

    def _pd_set_column(self, label, value):
        """df[label] = value: replace (or add) the whole column.  Nothing
        changes unless it succeeds (a frame without rows takes its rows from
        the value only then)."""
        n = len(self)
        if isinstance(value, DataFrame):
            raise _unsupported("DataFrame[label] = DataFrame")
        try:
            p = X.label_position(self._pd_columns, label)
        except KeyError:
            p = None
        if isinstance(p, list):
            raise _unsupported("setting a duplicated column label")
        rows = None
        if isinstance(value, Series) and not n and len(value):
            # (a frame without rows takes a Series' rows: its index, named as the frame's when that has a name, and
            # the frame's columns all missing on them, as pandas 3.1's _ensure_valid_index)
            rows = value.index.copy()
            col = value._pd_col.copy()
        elif isinstance(value, Series):
            # (aligned as pandas' reindex aligns it: equal indexes by position, else the value's labels unique and
            # each found as get_indexer finds it)
            col = aligned(value, self._pd_index)._pd_col.copy()
        elif _is_scalar(value):
            refuse_complex([value])
            # (a numpy scalar keeps its dtype, as pandas' column of it; no rows: still the scalar's dtype)
            if isinstance(value, np.generic) and str(value.dtype) in INTS + FLOATS + ("bool",):
                col = column_from(np.full(n, value, dtype=value.dtype))
            else:
                col = column_from([value] * n) if n else column_from([value]).take([])
        else:
            # (an empty list is float64, numpy's empty array, as in the constructor)
            col = column_from(value, "float64" if isinstance(value, (list, tuple)) and not len(value) else None)
            if not n and len(col):
                # (values for a frame without rows set its length, likewise)
                rows = default_index(len(col))
            elif len(col) != n:
                raise ValueError("Length of values (%d) does not match length of index (%d)" % (len(col), n))
            if not isinstance(value, Index):
                # (an Index keeps its own dtype, object included)
                refuse_complex_column(col)
        # (the new column is a block of its own beside the others. The layout stays known only where it was: a
        # frame derived from another, even of one column, stays not known. Both read before a frame without rows
        # takes the Series' rows: pandas reindexes each block as it is, so its blocks stay those it held)
        known = self._pd_layout is not None and self._pd_layout_known()
        groups = list(self._pd_groups())
        fresh = max(groups) + 1 if groups else 0
        if p is None:
            groups.append(fresh)
        else:
            groups[p] = fresh
        if rows is not None:
            self._pd_grow_rows(rows)
        if p is None:
            self._pd_cols.append(col)
            # (pandas' columns.insert: the name kept, an object Index stays object, a RangeIndex one while the label
            # is its next)
            self._pd_columns = appended(self._pd_columns, label, "insert")
        else:
            if self._pd_rowblk and any(c is self._pd_cols[p] for c in self._pd_rowblk):
                # (pandas splits the block of contiguous rows around the column it replaces: no longer one block)
                self._pd_rowblk = None
            self._pd_cols[p] = col
        self._pd_set_groups(groups)
        if known:
            self._pd_mark_layout()
        else:
            self._pd_layout = None

    def _pd_single_block(self, value):
        """Whether pandas sets value into this frame in one go, as one block
        of all its columns that holds the value as a whole (its
        np_can_hold_element), rather than column by column (its split
        path). Sagebrush doesn't track pandas' blocks: a frame whose columns
        all have one dtype (int64, a float, bool or object) is taken as one
        block, as a frame made in one go is."""
        from . import _pd_category as CT
        cols = self._pd_cols
        if not cols or any(isinstance(c, CT.CatColumn) for c in cols):
            return False
        d = cols[0].dtype
        if not isinstance(d, str) or any(c.dtype != d for c in cols) or not (d == "int64" or d in FLOATS or d == "bool" or
                                                                           d == "object"):
            return False
        if d == "object" or _is_scalar(value):
            return True
        if d == "int64" and isinstance(value, (Series, Index)) and _hold_value(value).dtype.kind == "f":
            # (pandas checks a float Series or Index itself, not its values: never held by int64)
            return False
        try:
            check_hold(d, _hold_value(value), upcast=False)
        except (TypeError, ValueError):
            return False
        return True

    def _pd_in_one_go(self, value):
        """Whether pandas sets value into this frame in one go (_pd_single_block) rather than column by column:
        never where Sagebrush knows the frame is held in several blocks (_pd_split); refused where that depends on a
        layout Sagebrush can't prove (a frame derived from another: _pd_layout_known)."""
        if not self._pd_single_block(value) or self._pd_held_split():
            return False
        if not self._pd_layout_known():
            raise _unsupported("setting a value into one column of a frame derived from another, where pandas sets it "
                               "in one go only if it holds the frame in one block (pandas' result depends on its "
                               "internal block layout, which Sagebrush knows only for a frame as the constructor "
                               "built it, then columns set by df[label] = value)")
        return True

    def _pd_set(self, rows, cols, value, rs=False, cs=False, whole=False):
        # (cells written in place keep a known layout, except one column of a frame that shares its blocks, which
        # pandas copies out into a block of its own)
        known = self._pd_layout is not None and self._pd_layout_known()
        split = len(cols) == 1 and len(self._pd_cols) > 1 and bool(self._pd_shared)
        # (cells of some of the columns of one block: pandas writes them in place, or, where another object still
        # holds the block (a column taken as a Series, a view), copies those columns out into a block of their own.
        # Whether such an object is alive Sagebrush can't tell: the layout is no longer known)
        groups = self._pd_groups()
        wrote = set(cols)
        held = {groups[j] for j in wrote}
        split = split or any(g in held for k, g in enumerate(groups) if k not in wrote)
        # (a write that changes a column's dtype here sets it column by column, which pandas does by splitting the
        # block, column by column or otherwise: which blocks it then holds Sagebrush doesn't model, so the layout is
        # no longer known. A one-block write that upcasts the whole block casts it before, in _loc_series)
        before = [self._pd_cols[j].dtype for j in wrote]
        try:
            return self._pd_set_cells(rows, cols, value, rs, cs, whole)
        finally:
            if any(d is not self._pd_cols[j].dtype and d != self._pd_cols[j].dtype for d, j in zip(before, wrote)):
                split = True
            if known and not split:
                self._pd_mark_layout()
            elif split:
                self._pd_layout = None

    def _pd_set_cells(self, rows, cols, value, rs=False, cs=False, whole=False):
        """Set the cells rows x cols: value a scalar, a list per row (one
        column), a row (one row), or a list of rows. rs: the row key was
        one label (a list-like is then the row pandas splits over the
        columns, each value checked alone); cs: the column key was one
        label; whole: the rows were all, by ":" (pandas then never upcasts
        int64 to float64 for missing values)."""
        from . import _pd_category as CT
        nr, nc = len(rows), len(cols)
        if isinstance(value, DataFrame):
            raise _unsupported("setting cells from a DataFrame")
        if nc == 1 and self._pd_shared:
            # (pandas sets the cells of one column through its column_setitem: the column copied out of a block
            # another frame may still hold, into a block of its own, before the value is checked, so a write that
            # fails or changes nothing splits it too; held or not, Sagebrush can't tell, so writable
            # (blocks.derived-corr-callable). Cells of several columns copy the whole block: still one)
            self._pd_block = None
        if _is_scalar(value):
            for j in cols:
                self._pd_cols[j] = set_values(self._pd_cols[j], rows, [value] * nr)
            return
        one = False
        if nc == 1 and isinstance(value, np.ndarray) and value.ndim == 2:
            # (a 2-D array at one column. Set in one go (one block that holds it), numpy broadcasts it into the
            # cells: (1, 1) one value for all; at one column label (1, n) one per row, (n, 1) refused (pandas'
            # TypeError for all the rows of a numeric column); at a list (n, 1) one per row. Column by column,
            # only (n, 1) or (1, 1), an object array's values as a list)
            if not nr:
                return
            r, c = value.shape
            col = self._pd_cols[cols[0]]
            if (r, c) == (1, 1):
                value, one = value[0], True
            elif self._pd_in_one_go(value):
                if cs and r == 1 and c == nr:
                    value = value[0]
                elif not cs and c == 1 and r == nr:
                    value = value[:, 0]
                elif whole and cs and c == 1 and col.dtype != "object":
                    raise TypeError("Invalid value '%s' for dtype '%s'" % (value, col.dtype))
                else:
                    raise ValueError("setting an array element with a sequence.")
            elif c != 1:
                raise ValueError("Must have equal len keys and value when setting with an ndarray")
            else:
                value, one = value[:, 0], True
                if value.dtype.kind == "O":
                    value = value.tolist()
        vals = value.tolist() if isinstance(value, (Series, Index, np.ndarray)) else list(value)
        if nc == 1:
            col = self._pd_cols[cols[0]]
            n = 1
            if len(vals) != nr:
                # (one value for all the rows: numpy broadcasts it where the frame's one block holds it, and a
                # frame of one str column for all its rows (":"); column by column, only at a list of columns)
                if len(vals) == 1 and nr and (one or not cs or col.dtype is STR and whole and len(self._pd_cols) == 1
                                              or self._pd_in_one_go(value)):
                    n = nr
                else:
                    raise ValueError("Must have equal len keys and value when setting with an iterable")
            if nr and not (rs and isinstance(value, (list, tuple))) and not isinstance(col, CT.CatColumn) and \
                    col.dtype is not DT:
                vals = check_hold(col.dtype, _hold_value(value), upcast=not whole) or vals
            self._pd_cols[cols[0]] = set_values(col, rows, vals * n)
            return
        if nr == 1 and len(vals) == nc and not any(isinstance(v, (list, tuple)) for v in vals):
            for j, v in zip(cols, vals):
                self._pd_cols[j] = set_values(self._pd_cols[j], rows, [v])
            return
        if len(vals) == nr and all(isinstance(v, (list, tuple)) and len(v) == nc for v in vals):
            for k, j in enumerate(cols):
                col = self._pd_cols[j]
                part = [r[k] for r in vals]
                if nr and not isinstance(col, CT.CatColumn) and col.dtype is not DT:
                    # (each column's values as pandas splits the rows: a list's a list, an array's an array, an
                    # object array's values a list)
                    held = value[:, k] if isinstance(value, np.ndarray) and value.dtype.kind != "O" else part
                    part = check_hold(col.dtype, held) or part
                self._pd_cols[j] = set_values(col, rows, part)
            return
        raise ValueError("Must have equal len keys and value when setting with an iterable")

    def _pd_enlarge_row(self, label, value):
        """df.loc[new_label] = value: append a row."""
        from ._pd_category import Categorical, refuse
        nc = len(self._pd_cols)
        if not nc:
            # (no columns: only the index grows, whatever the value)
            self._pd_index = appended(self._pd_index, label, "insert")
            return
        # (pandas makes the row a Series over the columns: a dict's missing labels and a Series' are NaN; a
        # list-like must have one value per column; a scalar None is NaN)
        if isinstance(value, Categorical):
            raise refuse("setting a row from a Categorical")
        if isinstance(value, dict):
            vals = [value.get(lab, np.nan) for lab in self._pd_columns.tolist()]
            row = "object"
        elif isinstance(value, Series):
            s = value if value.index.equals(self._pd_columns) else value._pd_reindex(self._pd_columns)
            vals, row = s._pd_col.tolist(), s._pd_col.dtype
        elif isinstance(value, (list, tuple, range, np.ndarray)):
            vals = value.tolist() if isinstance(value, np.ndarray) else list(value)
            if len(vals) != nc:
                raise ValueError("cannot set a row with mismatched columns")
            row = str(value.dtype) if isinstance(value, np.ndarray) else infer(vals)
        elif _is_scalar(value):
            vals, row = [float("nan") if value is None else value] * nc, None
        else:
            raise _unsupported("DataFrame.loc[new_label] = %s" % type(value).__name__)
        if row in FLOATS:
            # (a float row: every value a float, None NaN)
            vals = [float("nan") if v is None else v if isinstance(v, np.floating) else float(v) for v in vals]
        old = [c.dtype for c in self._pd_cols]
        for c, v in zip(self._pd_cols, vals):
            if c.dtype in INTS or c.dtype in FLOATS or not len(self):
                # (pandas upcasts a numeric column to complex128 for a complex value, and an empty one of any dtype
                # takes the value's; a non-empty object or bool one stays object)
                refuse_complex([v])
        # (an empty frame takes the row's own dtypes where its columns can't hold them: enlarge_empty)
        grow = enlarge_column if len(self) else enlarge_empty
        done = [grow(c, v, True) for c, v in zip(self._pd_cols, vals)]
        self._pd_cols = [col for col, _ in done]
        self._pd_index = appended(self._pd_index, label, "concat" if len(self) else "new")
        for d, (_, warn) in zip(old, done):
            if warn:
                enlarge_warn(str(dtype_object(d)), warn)

    def _pd_enlarge_cells(self, label, cols, value):
        """df.loc[new_label, columns] = value, as pandas 3.1: the frame gains
        a row of missing values (an integer column becomes float64, a bool
        one object), the cells at cols are set as setting does (pandas'
        TypeError where a column can't hold a value, the frame keeping the
        new row and whatever was set before it), then a column whose dtype
        the new row changed is cast back where its values allow: an integer
        one to its dtype when no value is missing and every value is a whole
        number in its range, else float64 (with the Pandas4Warning where no
        value is missing); a bool one to the values' own dtype (bool where
        all are, with the warning otherwise)."""
        from ._pd_category import CatColumn, refuse
        from ._pd_column import _int_range
        from ._pd_datetime import NAT_INT
        if any(isinstance(c, CatColumn) for c in self._pd_cols):
            raise refuse("setting with enlargement into a category column")
        if isinstance(value, DataFrame):
            raise _unsupported("setting cells from a DataFrame")
        n, nan = len(self), float("nan")
        origs = [c.dtype for c in self._pd_cols]
        grown = []
        for c in self._pd_cols:
            d = c.dtype
            if d in INTS:
                grown.append(Column("float64", np.append(c._pd_values.astype(np.float64), nan)))
            elif d in FLOATS:
                grown.append(Column(d, np.append(c._pd_values, np.array([nan], dtype=d))))
            elif d is DT:
                grown.append(Column(DT, np.append(c._pd_values, np.int64(NAT_INT))))
            elif d == "bool" or d == "object" or d is STR:
                grown.append(Column("object" if d == "bool" else d, c.tolist() + [nan]))
            else:
                raise _unsupported("DataFrame.loc[new_label, columns] = value with a %s column" % d)
        self._pd_cols = grown
        self._pd_index = appended(self._pd_index, label, "insert")
        labels = self._pd_columns.tolist()
        if isinstance(value, dict):
            vals = [value.get(labels[j], nan) for j in cols]
        elif isinstance(value, Series):
            vals = value._pd_reindex(Index([labels[j] for j in cols]))._pd_col.tolist()
        elif isinstance(value, (list, tuple, range, np.ndarray)):
            vals = value.tolist() if isinstance(value, np.ndarray) else list(value)
            if len(vals) != len(cols):
                raise ValueError("Must have equal len keys and value when setting with an iterable")
            if any(isinstance(v, (list, tuple, np.ndarray)) for v in vals):
                raise ValueError("setting an array element with a sequence.")
        elif _is_scalar(value):
            vals = [value] * len(cols)
        else:
            raise _unsupported("DataFrame.loc[new_label, columns] = %s" % type(value).__name__)
        for j, v in zip(cols, vals):
            self._pd_cols[j] = set_values(self._pd_cols[j], [n], [v])
        for j, d in enumerate(origs):
            c = self._pd_cols[j]
            if d in INTS:
                a = c._pd_values
                if bool(np.isnan(a).any()):
                    continue
                lo, hi = _int_range(d) if d in SMALL_INTS else (-2.0 ** 63, 2.0 ** 63 - 1)
                if bool((a == np.floor(a)).all()) and float(a.min()) >= lo and float(a.max()) <= hi \
                        and (d != "int64" or float(a.max()) < 2.0 ** 63):
                    self._pd_cols[j] = Column(d, a.astype(d))
                else:
                    enlarge_warn(str(dtype_object(d)), "float64")
            elif d == "bool":
                vals = c.tolist()
                bools = [isinstance(v, (bool, np.bool_)) for v in vals]
                # (bools mixed with anything else stay object; values none of which is a bool are inferred)
                col = Column("bool", np.array(vals, dtype=bool)) if all(bools) else c if any(bools) else column_from(vals)
                self._pd_cols[j] = col
                if col.dtype != "bool":
                    enlarge_warn("bool", str(dtype_object(col.dtype)))

    @property
    def loc(self):
        return _FrameLoc(self)

    @property
    def iloc(self):
        return _FrameILoc(self)

    # --- reprs -------------------------------------------------------------

    def __repr__(self):
        return _pd_repr.frame_repr(self)

    __str__ = __repr__

    def _repr_html_(self):
        return _pd_repr.frame_repr_html(self)

    def to_string(self, *args, **kwargs):
        if args or kwargs:
            raise _unsupported("DataFrame.to_string arguments")
        return _pd_repr.frame_text(self)

    __hash__ = None


def _empty_columns():
    return RangeIndex(0, 0)


def _odd_nan(v):
    # (a NaN pandas' isna sees in an object column and this subset's doesn't: a Decimal NaN, a complex one)
    from decimal import Decimal
    if isinstance(v, Decimal):
        return v.is_nan()
    if isinstance(v, (complex, np.complexfloating)):
        return v.real != v.real or v.imag != v.imag
    return False


def _given_index(labels):
    # (a range as a RangeIndex, as pandas' Index(range) makes it)
    if type(labels) is range:
        return RangeIndex(labels.start, labels.stop, labels.step)
    return ensure_index(labels)


def _is_all(k):
    return isinstance(k, slice) and k.start is None and k.stop is None and k.step is None


def _split(key):
    if isinstance(key, tuple):
        if len(key) != 2:
            from .errors import IndexingError
            raise IndexingError("Too many indexers")
        return unzero(key[0]), unzero(key[1])
    return unzero(key), slice(None)


class _FrameILoc(object):
    __slots__ = ("_pd_obj",)

    def __init__(self, obj):
        self._pd_obj = obj

    def __getitem__(self, key):
        f = self._pd_obj
        rk, ck = _split(key)
        in_tuple = isinstance(key, tuple)
        rows, rs = X.iloc_positions(rk, len(f), in_tuple=in_tuple)
        # (a column out of bounds says numpy's message only after a scalar row, as pandas: df.iloc[0, 5];
        # after a slice or a list it is pandas' own: df.iloc[:, 5])
        cols, cs = X.iloc_positions(ck, len(f._pd_cols), axis=1 if rs else 0, in_tuple=in_tuple)
        out = f._pd_select(rows, rs, cols, cs, isinstance(rk, slice), X.is_bool_key(rk))
        if isinstance(out, DataFrame) and rows and cols and isinstance(rk, slice) and isinstance(ck, slice) and f._pd_shared is False:
            # A possible live view makes Unicode layout uncertain. Keep the base's sharing truth value unchanged.
            f._pd_shared = None
        return out

    def __setitem__(self, key, value):
        value = unzero(value)
        f = self._pd_obj
        rk, ck = _split(key)
        X.check_iloc_set_key(rk)
        X.check_iloc_set_key(ck)
        rows, rs = X.iloc_set_positions(rk, len(f))
        try:
            cols, cs = X.iloc_set_positions(ck, len(f._pd_cols), axis=1)
        except IndexError:
            # (a list of columns out of bounds: numpy's message where the frame is set in one go, else pandas')
            if X.is_list_like(ck) and not isinstance(ck, slice) and not X.is_bool_key(ck) and \
                    not f._pd_single_block(value):
                raise IndexError("single positional indexer is out-of-bounds") from None
            raise
        # (.iloc never aligns a Series: its values in order)
        f._pd_set(rows, cols, value, rs=rs, cs=cs, whole=_is_all(rk))


class _FrameLoc(object):
    __slots__ = ("_pd_obj",)

    def __init__(self, obj):
        self._pd_obj = obj

    def __getitem__(self, key):
        f = self._pd_obj
        rk, ck = _split(key)
        # (one cell, df.loc[row, column], is looked up as it is)
        loc = not (isinstance(key, tuple) and (isinstance(rk, bool) or isinstance(ck, bool)) and X.is_scalar_key(rk) and X.is_scalar_key(ck))
        rows, rs = X.loc_positions(f._pd_index, rk, loc)
        cols, cs = X.loc_positions(f._pd_columns, ck, loc)
        out = f._pd_select(rows, rs, cols, cs, isinstance(rk, slice), X.is_bool_key(rk))
        if isinstance(out, DataFrame) and rows and cols and isinstance(rk, slice) and isinstance(ck, slice) and f._pd_shared is False:
            # A possible live view makes Unicode layout uncertain. Keep the base's sharing truth value unchanged.
            f._pd_shared = None
        return out

    def __setitem__(self, key, value):
        value = unzero(value)
        f = self._pd_obj
        rk, ck = _split(key)
        X.refuse_bool_setter(f._pd_index, rk)
        X.refuse_bool_setter(f._pd_columns, ck)
        # (a new column label with all rows: added, as df[label] = value)
        if X.is_scalar_key(ck) and ck not in f._pd_columns:
            if _is_all(rk):
                f._pd_set_column(ck, value)
                return
            raise _unsupported("DataFrame.loc[rows, new_label] = value")
        if X.is_scalar_key(rk) and rk not in f._pd_index:
            if not isinstance(key, tuple):
                f._pd_enlarge_row(rk, value)
                return
            # (df.loc[new_label, columns] = value, ":" too: pandas adds a missing row first, then sets the cells;
            # a list-like value at one column label goes into one cell of an object column as one object, and
            # raises numpy's ValueError for others: refused, before the frame changes)
            if X.is_scalar_key(ck) and not _is_scalar(value):
                raise _unsupported("DataFrame.loc[new_label, column] = a list-like value (pandas stores it in one cell)")
            cols, _ = X.loc_positions(f._pd_columns, ck)
            f._pd_enlarge_cells(rk, cols, value)
            return
        rows, rs = X.loc_positions(f._pd_index, rk)
        cols, cs = X.loc_positions(f._pd_columns, ck)
        if isinstance(value, Series):
            value = _loc_series(f, key, rows, rs, cols, cs, value)
        f._pd_set(rows, cols, value, rs=rs, cs=cs, whole=_is_all(rk))


def _layout_unknown():
    return _unsupported("DataFrame.loc[...] = a Series across the columns of a frame derived from another (pandas' "
                        "result depends on its internal block layout, which Sagebrush knows only for a frame as the "
                        "constructor built it, then columns set by df[label] = value)")


def _whole_floats(v):
    """Whether v is a float array whose values are all finite whole numbers (an int64 block holds it)."""
    return v.dtype.kind == "f" and bool(np.isfinite(v).all()) and bool((v == np.floor(v)).all())


def _loc_series(f, key, rows, rs, cols, cs, value):
    """The Series value of f.loc[key] = value, as pandas 3.1 aligns it: at
    one cell refused; for one row on the columns set (a frame set in one go
    whose int64 block it holds all becoming float64 where a column's value
    is missing, as numpy upcasts that block); else on the rows set: one
    column of values for one column, a row across the columns for rows
    alone (key no tuple) in a frame set in one go, else those values in
    each column (refused where they no longer fit the block that held the
    Series)."""
    if rs and cs:
        raise ValueError("Incompatible indexer with Series")
    # (a frame pandas holds in several blocks sets column by column, each column aligning the Series itself)
    single = f._pd_single_block(value) and not f._pd_held_split()
    ints = len(f._pd_cols) > 1 and all(isinstance(c.dtype, str) and c.dtype == "int64" for c in f._pd_cols)
    if not single and not rs and not isinstance(key, tuple) and ints and not f._pd_held_split() and \
            _whole_floats(_hold_value(value)):
        # (rows alone into int64 columns pandas holds in one block: it checks the float Series' own values, all of
        # them, before aligning: all whole numbers, it sets it in one go (the block upcast to float64 where alignment
        # leaves a value missing); a missing value or a fraction anywhere in the Series, column by column)
        single = True
    # (pandas' answer depends on its block layout only where the frame would be one block that holds the value:
    # there Sagebrush answers only for a layout it can prove, and refuses for frames other methods derived)
    unproved = single and not f._pd_layout_known()
    if rs:
        value = aligned(value, f._pd_columns._pd_take(cols))
        v = _hold_value(value)
        if single and f._pd_cols[0].dtype == "int64" and v.dtype.kind == "f" and bool(np.isnan(v).any()):
            if unproved:
                raise _layout_unknown()
            f._pd_cols = [Column("float64", c._pd_values.astype(np.float64)) for c in f._pd_cols]
        return value
    value = aligned(value, f._pd_index._pd_take(rows))
    v = _hold_value(value)
    missing = len(rows) and f._pd_cols and len(f._pd_cols) == 1 and f._pd_cols[0].dtype == "int64" and \
        v.dtype.kind == "f" and bool(np.isnan(v).any())
    if cs:
        if missing and not _is_all(key[0] if isinstance(key, tuple) else key) and (f._pd_shared or f._pd_layout is None):
            # (a one-column frame whose block another frame may share (one derived from another, a view): pandas
            # copies the column out to upcast it for the missing values, and while that other frame is alive the
            # write is lost (the frame unchanged), once it isn't the column becomes float64: which one, Sagebrush
            # can't tell. A frame as the constructor built it upcasts)
            raise _unsupported("DataFrame.loc[rows, column] = a Series with missing values into the int64 column of a "
                               "one-column frame that shares its data with another (pandas' result depends on whether "
                               "that frame is still alive)")
        return value
    nr, nc = len(rows), len(cols)
    if missing:
        # (a one-column frame is one block, which holds the values as a whole or refuses them: int64 never takes a
        # missing value set by a list of columns)
        raise TypeError("Invalid value '%s' for dtype 'int64'" % (np.reshape(v, (nr, 1)),))
    if unproved and nc:
        raise _layout_unknown()
    if not isinstance(key, tuple) and single:
        # (numpy broadcasts the values into the block's rows: one per column, or one for all. An int64 block takes
        # whole numbers, and becomes float64 for a missing value)
        nan = ints and v.dtype.kind == "f" and bool(np.isnan(v).any())
        if len(v) != nc and len(v) != 1:
            raise ValueError("setting an array element with a sequence.")
        if nan and nr:
            # (the block cast as a whole: still one block, its layout as known as it was)
            known = f._pd_layout is not None and f._pd_layout_known()
            f._pd_cols = [Column("float64", c._pd_values.astype(np.float64)) for c in f._pd_cols]
            if known:
                f._pd_mark_layout()
        return np.tile(v if len(v) == nc else np.repeat(v, nc), (nr, 1))
    out = np.empty((nr, nc), dtype=v.dtype)
    for k in range(nc):
        out[:, k] = v
    if single and nr and not f._pd_single_block(out):
        raise TypeError("Invalid value '%s' for dtype '%s'" % (out, f._pd_cols[0].dtype))
    rk = key[0] if isinstance(key, tuple) else key
    if not single and nr and nr == len(f) and isinstance(rk, slice) and list(rows) == list(range(nr)):
        # (column by column, a whole column (a slice of all the rows) that can't hold its values as they are, a
        # missing value in an int64 one included, refuses them, as pandas' full setter does: the columns before it
        # set, nothing after)
        for k, j in enumerate(cols):
            d = f._pd_cols[j].dtype
            try:
                check_hold(d, out[:, k], upcast=False)
            except (TypeError, ValueError):
                if k:
                    f._pd_set(rows, cols[:k], out[:, :k])
                raise TypeError("Invalid value '%s' for dtype '%s'" % (out[:, k], d))
    return out
