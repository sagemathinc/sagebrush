"""Sagebrush's pandas 0.x (plan-pandas-m1-r1, r7): Series, DataFrame,
Index, read_csv, to_numeric, indexing, reprs and options, a subset of
pandas 3.1.0's API.  Every name outside the subset raises NotImplementedError."""

from ._pd_dtypes import StringDtype
from ._pd_index import Index, RangeIndex, DatetimeIndex
from ._pd_datetime import Timestamp, NaT, to_datetime
from ._pd_category import Categorical, CategoricalDtype, CategoricalAccessor as _CategoricalAccessor
from ._pd_interval import Interval, IntervalDtype, IntervalIndex
from ._pd_tile import qcut
from ._pd_dummies import get_dummies
from ._pd_series import Series
from ._pd_frame import DataFrame
from ._pd_options import get_option, set_option, reset_option, option_context, options, describe_option
from ._pd_csv import read_csv
from ._pd_excel import read_excel
from ._pd_toplevel import isna, notna, isnull, notnull, concat, melt
from ._pd_numeric import to_numeric
from . import errors
from ._pd_errors import hint as _hint, missing as _missing, unsupported_name as _unsupported_name, context as _context

# (pandas' public classes report the module pandas, as pandas 3's do: <class 'pandas.Series'>)
for _cls in (Index, RangeIndex, DatetimeIndex, Series, DataFrame, Categorical, CategoricalDtype, StringDtype, Timestamp,
             Interval, IntervalDtype, IntervalIndex):
    _cls.__module__ = "pandas"
_CategoricalAccessor.__module__ = "pandas.core.arrays.categorical"
del _cls

__version__ = "0.1.0"

__all__ = [
    "Index", "RangeIndex", "DatetimeIndex", "Series", "DataFrame", "Categorical", "CategoricalDtype", "StringDtype", "Interval", "IntervalDtype", "IntervalIndex", "qcut", "get_dummies", "read_csv", "read_excel", "Timestamp", "NaT", "to_datetime", "to_numeric",
    "get_option", "set_option", "reset_option", "option_context", "options", "describe_option",
    "isna", "notna", "isnull", "notnull", "concat", "melt", "errors",
]


# (a public name Sagebrush's pandas lacks, and pandas too: an AttributeError that says it is not in Sagebrush yet)
__sagebrush_missing__ = _hint("pandas")
# (this module, the obj of its AttributeError, as CPython's)
import pandas as _self  # noqa: E402


def __getattr__(name):
    from ._pd_names import PANDAS
    if name in PANDAS:
        # (the refusal that is also an AttributeError, as on an object, so that hasattr() gives False and getattr()
        # with a default the default; `from pandas import name` turns it into an ImportError, which says the refusal
        # through __sagebrush_missing__)
        raise _context(_unsupported_name(name), name, _self)
    raise _missing("module 'pandas' has no attribute '%s'" % name, __sagebrush_missing__, name, _self)
