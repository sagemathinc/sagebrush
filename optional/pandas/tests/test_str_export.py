# What Sagebrush gives for to_numpy(), .values and unique() of str data, where pandas gives an object array (or its
# StringArray): a '<U' numpy array (Sagebrush's numpy has no object dtype yet), and the
# forms it refuses until it has one (missing values; a frame mixing str with other columns). Sagebrush's own output
# (sagebrush-only.txt): the oracle's types differ by design, as test_apply_unique.py says.
from decimal import Decimal
import numpy as np
import pandas as pd
from _cases import case

t = pd.Series(["setosa", "virginica", "setosa"], name="species")


def kind(a):
    return (type(a).__name__, str(a.dtype), a.shape)


case("series.to_numpy", lambda: kind(t.to_numpy()))
case("series.values", lambda: kind(t.values))
case("series.unique", lambda: kind(t.unique()))
case("series.empty", lambda: kind(pd.Series([], dtype="str").to_numpy()))
case("frame.to_numpy", lambda: kind(pd.DataFrame({"x": ["a", "b"], "y": ["cc", "d"]}).to_numpy()))
case("frame.values", lambda: kind(pd.DataFrame({"x": ["a", "b"]}).values))
case("series.missing", lambda: pd.Series(["a", None]).to_numpy())
case("series.unique-missing", lambda: pd.Series(["a", None, "a"]).unique())
case("frame.missing", lambda: pd.DataFrame({"x": ["a", None]}).to_numpy())
case("frame.mixed", lambda: pd.DataFrame({"x": ["a", "b"], "n": [1, 2]}).to_numpy())
case("frame.mixed-values", lambda: pd.DataFrame({"x": ["a", "b"], "n": [1.5, 2.0]}).values)
case("object.to_numpy", lambda: pd.Series([1, "a"]).to_numpy())
case("index.to_numpy", lambda: (lambda a: (type(a).__name__, str(a.dtype), a.tolist()))(pd.Index(["a", "bc"]).to_numpy()))

# (an object Series or frame exported with an na_value through a dtype, or a Series without one: Sagebrush's
# columns-of-values path, a numeric or '<U' array where pandas gives an object array or a narrower '<U')
o = pd.Series([1, None], dtype=object)


def vals(a):
    return (str(a.dtype), a.tolist())


case("object-series.na-value-0", lambda: vals(o.to_numpy(na_value=0)))
case("object-series.na-value-0-str", lambda: vals(o.to_numpy(dtype=str, na_value=0)))
case("object-series.na-value-nan", lambda: vals(o.to_numpy(na_value=np.nan)))
case("object-series.na-value-none", lambda: vals(o.to_numpy(na_value=None)))
case("object-series.all-none-na-value-0", lambda: vals(pd.Series([None], dtype=object).to_numpy(na_value=0)))
case("object-series.float-na-value-0", lambda: vals(pd.Series([1.5, np.nan], dtype=object).to_numpy(na_value=0)))
case("object-series.str-na-value", lambda: vals(pd.Series(["a", None], dtype=object).to_numpy(na_value="b")))
f32 = pd.DataFrame({"a": [None], "b": [0.1], "c": [5]}).astype({"b": "float32", "c": "int32"})
for na in (3, 3.5, 0):
    case("object-none-f32-i32.str-%r" % na, lambda: vals(f32.to_numpy(dtype=str, na_value=na)))
    case("object-none-int64.str-%r" % na, lambda: vals(pd.DataFrame({"a": [None], "c": [5]}).to_numpy(dtype=str, na_value=na)))
    case("object-none-bool.str-%r" % na, lambda: vals(pd.DataFrame({"a": [None], "c": [True]}).to_numpy(dtype=str, na_value=na)))
    case("object-nan-int64.str-%r" % na, lambda: vals(pd.DataFrame({"a": pd.Series([np.nan], dtype=object), "c": [5]}).to_numpy(dtype=str, na_value=na)))

# value_counts of unhashable object values (lists, dicts, sets): Sagebrush raises the TypeError it raised before
# (a dict key's), where pandas counts them, comparing them with Python's == of lists and dicts; that == can differ
# in Sagebrush from CPython's (a Decimal against a NumPy integer, a NaN against another), so they are not counted
# rather than counted wrong. Backlog: pandas gives counts [1, 1] for the first two and [2, 1] for the third.
case("value_counts.list", lambda: pd.Series([[Decimal(1)], [np.int32(1)]], dtype=object).value_counts(sort=False))
case("value_counts.dict", lambda: pd.Series([{1: Decimal(1)}, {1: np.int32(1)}], dtype=object).value_counts(sort=False))
case("value_counts.lists", lambda: pd.Series([[1], [1], [2]], dtype=object).value_counts())
case("value_counts.set", lambda: pd.Series([{1}, {1}], dtype=object).value_counts())
case("value_counts.list-in-tuple", lambda: pd.Series([([1],), ([1],)], dtype=object).value_counts())


# (a value whose own __hash__ raises TypeError, or whose class sets __hash__ = None: the same TypeError as before, as
# a dict key; pandas counts them by ==. Backlog, as above)
class HashTypeError(object):
    def __hash__(self):
        raise TypeError("no hash")


class NoHash(object):
    __hash__ = None


case("value_counts.hash-type-error", lambda: pd.Series([HashTypeError(), HashTypeError()], dtype=object).value_counts())
case("value_counts.hash-none", lambda: pd.Series([NoHash(), NoHash()], dtype=object).value_counts())

# (an object column with a numeric or bool neighbor through dtype=str and na_value: each column's own text, never a
# common numeric dtype first; pandas gives '<U4' [['3', 'True']] and [['3.5', '5']]. A NaN in the numeric neighbor is
# refused: pandas fills it with na_value's own text, '3' where Sagebrush would give 'nan' or '3.0'. A True fill of
# a bool neighbor: NumPy's bool width '<U5' where pandas gives '<U4', as the int64 rows above give '<U21')
case("object-none-bool.str-True", lambda: vals(pd.DataFrame({"a": [None], "c": [True]}).to_numpy(dtype=str, na_value=True)))
case("object-none-float.str-3", lambda: vals(pd.DataFrame({"a": [None], "c": [1.5]}).to_numpy(dtype=str, na_value=3)))
case("object-none-int64.str-True", lambda: vals(pd.DataFrame({"a": [None], "c": [5]}).to_numpy(dtype=str, na_value=True)))
case("object-none-float-nan.str-3", lambda: vals(pd.DataFrame({"a": [None, True], "c": [1.0, np.nan]}).to_numpy(dtype=str, na_value=3)))
