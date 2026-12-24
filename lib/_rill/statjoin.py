"""Where the statistics written from public documentation meet Rill: quantiles.py (quantile, IQR), mad.py (mad) and
spread.py (var, sd, cov, cor).  Nothing here computes a statistic.

- The helpers those files ask for: a class test that reads lists too, as.double()'s numbers, sort()'s order of strings.
- The functions as Rill calls them (JOINED, which stats.ENTRIES holds), each file imported at its first call, under a
  reservation of the function's whole peak (design/rill.md §8.5), taken before anything is built.
"""

import math

from . import mem
from .eval import NotSupported
from .values import NULL, RList, RVector


# ---------------------------------------------------------------- helpers

def has_class(value, name):
    """Whether value (a vector, a list, any R value) has this class."""
    held = (getattr(value, "attrs", None) or {}).get("class")
    return held is not None and name in held.data


class _Heard:
    """A session's ear for a conversion's warnings: whether one said that a string isn't a number."""
    lost = False

    def warn(self, message, call=None):
        self.lost = True


def as_double(value):
    """(data, lost): as.double(value)'s elements, None for NA, and whether a string that isn't NA became NA.  The
    caller reserves them."""
    if value is NULL:
        return [], False
    if not isinstance(value, RVector):
        raise NotSupported("as.double() of this kind of value")
    from .access import _to
    heard = _Heard()
    return _to(value, "double", None, heard), heard.lost


def sort_strings(strings):
    """Strings (no NA) in sort()'s order, their keys reserved while it runs."""
    from .collate import Sorting
    n = len(strings)
    with Sorting(lambda extra: mem.reserve(n, "list", (n, "character"), extra_bytes=extra), strings) as key:
        return sorted(strings, key=key)


# ---------------------------------------------------------------- what is reserved

# beside the numbers, for each: the sorted copy's slot and up to 4 bytes while sorting (quantiles.py's own statement),
# and for quantile() and IQR() the slot of the list of those that aren't missing
SORTED_BYTES = 12
SLOT_BYTES = 8
QUANTILE_BYTES = 32


def quantile_values_bytes(n, probs):
    """What quantiles.quantile_values holds for n numbers beside its caller's list, with its result."""
    return SORTED_BYTES * n + QUANTILE_BYTES * probs


def _arg(args, name):
    return next((v for n, v in args if n == name), None)


def _numbers(value):
    """The lists of numbers in an argument: a numeric vector's, or a data frame's numeric columns'."""
    if isinstance(value, RList):
        return [e.data for e in value.data if isinstance(e, RVector) and e.type in ("logical", "integer", "double")]
    if isinstance(value, RVector) and value.type in ("logical", "integer", "double"):
        return [value.data]
    return []


def _cells(value):
    """How many elements an argument has, a data frame's in all its columns."""
    if isinstance(value, RList):
        return sum(len(e.data) for e in value.data if isinstance(e, (RVector, RList)))
    return len(value.data) if isinstance(value, RVector) else 0


def _columns(value):
    """How many variables an argument has."""
    if isinstance(value, RList):
        return len(value.data)
    dim = (getattr(value, "attrs", None) or {}).get("dim")
    return dim.data[1] if dim is not None and len(dim.data) == 2 else 1


# (a string's number can be any double: an integer of up to 2,098 bits on a common power of two)
WIDEST_BITS = 2100


def _exact_bytes(values):
    """The bytes of one element of these arguments as an exact integer over their common power of two: 4 for each 30
    bits (CPython's integers), rounded up to 1 for each 7, past an integer's own."""
    top = bottom = 0
    for value in values:
        if isinstance(value, RVector) and value.type == "character" or isinstance(value, RList) and any(
                isinstance(e, RVector) and e.type == "character" for e in value.data):
            return mem.ELEMENT_BYTES["integer"] + WIDEST_BITS // 7
        for data in _numbers(value):
            for v in data:
                if v is None or v != v or v in (math.inf, -math.inf):
                    continue
                p, q = v.as_integer_ratio()
                p, q = p.bit_length(), q.bit_length()
                top, bottom = max(top, p - q), max(bottom, q)
    return mem.ELEMENT_BYTES["integer"] + (top + bottom + 4) // 7


def _reserve_quantile(args):
    x, probs = _arg(args, "x"), _arg(args, "probs")
    n, p = _cells(x), 5 if probs is None else _cells(probs)
    extra = (SORTED_BYTES + SLOT_BYTES) * n
    if isinstance(x, RVector) and x.type == "character":
        return mem.reserve(p, "character", (p, "character"), extra_bytes=extra)
    kind = "complex" if isinstance(x, RVector) and x.type == "complex" else "double"
    return mem.reserve(p, kind, (n, kind), (p, "character"), extra_bytes=extra)


def _reserve_iqr(args):
    n = _cells(_arg(args, "x"))
    return mem.reserve(1, "double", (n, "double"), extra_bytes=(SORTED_BYTES + SLOT_BYTES) * n)


# mad() holds each value twice as an exact integer (the sorted values, the distances), and six lists' slots and a
# sort's 4 bytes twice for it
MAD_LIST_BYTES = 6 * SLOT_BYTES + 8


def _reserve_mad(args):
    x, center = _arg(args, "x"), _arg(args, "center")
    n = _cells(x)
    return mem.reserve(1, "double", extra_bytes=n * (MAD_LIST_BYTES + 2 * _exact_bytes([x, center])))


# var(), sd(), cov() and cor() hold each cell as a number or None in up to four lists, as a double where it was
# converted, and as an exact integer with its slot; for one column at a time, a tuple of two integers for each row and
# a list of them, or the rows' positions; and by ranks or orders, a column's sorted values, tables and tree
CELL_LIST_BYTES = 5 * SLOT_BYTES
ROW_BYTES = 80
ORDER_ROW_BYTES = 400


def _reserve_spread(args, ordered):
    x, y = _arg(args, "x"), _arg(args, "y")
    values = [v for v in (x, y) if v is not None]
    cells, exact = sum(map(_cells, values)), _exact_bytes(values)
    columns = _columns(x), _columns(x if y is None or y is NULL else y)
    rows = max(_cells(v) // max(_columns(v), 1) for v in values) if values else 0
    row = ROW_BYTES + 2 * exact + (ORDER_ROW_BYTES if ordered else 0)
    results = columns[0] * columns[1]
    return mem.reserve(results, "double", (results, "integer"), (cells, "double"),
                       extra_bytes=cells * (CELL_LIST_BYTES + exact) + rows * row)


# ---------------------------------------------------------------- the functions as Rill calls them

def _quantile(sess, call, args):
    from .quantiles import quantile
    with _reserve_quantile(args):
        return quantile(sess, call, args)


def _iqr(sess, call, args):
    from .quantiles import iqr
    with _reserve_iqr(args):
        return iqr(sess, call, args)


def _mad(sess, call, args):
    from .mad import r_mad
    with _reserve_mad(args):
        return r_mad(sess, call, args)


def _var(sess, call, args):
    from .spread import r_var
    with _reserve_spread(args, False):
        return r_var(sess, call, args)


def _sd(sess, call, args):
    from .spread import r_sd
    with _reserve_spread(args, False):
        return r_sd(sess, call, args)


def _cov(sess, call, args):
    from .spread import r_cov
    with _reserve_spread(args, _arg(args, "method") is not None):
        return r_cov(sess, call, args)


def _cor(sess, call, args):
    from .spread import r_cor
    with _reserve_spread(args, _arg(args, "method") is not None):
        return r_cor(sess, call, args)


JOINED = {"quantile": _quantile, "IQR": _iqr, "mad": _mad, "var": _var, "sd": _sd, "cov": _cov, "cor": _cor}
