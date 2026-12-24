"""Where the statistics written from public documentation meet Rill: quantiles.py (quantile, IQR), mad.py (mad),
spread.py (var, sd, cov, cor) and median.py (median).  Nothing here computes a statistic.  The numbers in brackets in
those files are the rows of rill-tests/basis/<function>/BASIS.md.

- The helpers those files ask for: a class test that reads lists too, as.double()'s numbers, sort()'s order of
  strings, x[i] for one i.
- The functions as Rill calls them (JOINED, which stats.ENTRIES holds), each file imported at its first call, under a
  reservation of the function's whole peak (design/rill.md §8.5), taken before anything is built.
"""

import itertools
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


def element(x, i):
    """Rill's own x[i] for one whole number i, or None for NA_integer_."""
    from .access import index
    return index(None, None, [(None, x), (None, RVector("integer", [i]))])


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


# (a string's number can be any double, a whole number of up to 2,098 bits on a common power of two)
WIDEST_BITS = 2098


def _grid_bits(values):
    """How many bits the widest number in each of these lists takes as a whole number on the list's own power of two,
    the most of any list."""
    most = 0
    for data in values:
        top = bottom = 0
        for v in data:
            if v is None or v != v or v in (math.inf, -math.inf):
                continue
            p, q = v.as_integer_ratio()
            q = q.bit_length() - 1
            top, bottom = max(top, p.bit_length() - q), max(bottom, q)
        most = max(most, top + bottom)
    return most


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


# mad(): rill-tests/basis/mad/DESIGN.md, Memory.  For each number at most 43 bytes of lists and two whole numbers on
# the grid the values and the centre share, twice a distance taking two bits more than a value.  A whole number is 24
# bytes and 4 for each 30 bits, with one such digit more than it needs, in a block of 16s (and 2 for the pools' ends).
MAD_LIST_BYTES = 43


def _reserve_mad(args):
    x, center = _arg(args, "x"), _arg(args, "center")
    n, (first, *rest) = _cells(x), _numbers(x) or [[]]
    bits = _grid_bits([itertools.chain(first, *_numbers(center))]) + 2
    whole = -(-(24 + 4 * (-(-bits // 30) + 1)) // 16) * 16 + 2
    # (a packed vector's numbers are made as they are read)
    made = 32 if hasattr(first, "take") else 0
    return mem.reserve(1, "double", extra_bytes=n * (MAD_LIST_BYTES + 2 * whole + made))


# var(), sd(), cov() and cor(): rill-tests/basis/var/DESIGN.md, Memory, with its letters.  N numbers in x and y, n rows,
# p and q columns, C of them in all, s the bytes of a column's longest whole number, t those of a row's own tables
RANKS_BITS = 64


def _converted(value, always):
    """Whether numbers are first made from this argument's elements."""
    if isinstance(value, RList):
        return any(_converted(e, always) for e in value.data)
    return isinstance(value, RVector) and (always or value.type in ("character", "complex")
                                           or has_class(value, "factor"))


def _has(value, type):
    if isinstance(value, RList):
        return any(_has(e, type) for e in value.data)
    return isinstance(value, RVector) and value.type == type


def _reserve_spread(args, always=False):
    x, y = _arg(args, "x"), _arg(args, "y")
    values = [v for v in (x, y) if v is not None and v is not NULL]
    method = _arg(args, "method")
    method = method.data[0] if isinstance(method, RVector) and method.type == "character" and method.data else ""
    by_order, by_rank = (method or "").startswith("k"), (method or "").startswith("s")
    cells = sum(map(_cells, values))
    p, q = _columns(x), _columns(x if y is None or y is NULL else y)
    columns = sum(map(_columns, values))
    rows = max([_cells(v) // max(_columns(v), 1) for v in values], default=0)
    if by_order or by_rank:
        bits = RANKS_BITS
    elif any(_has(v, "character") or _has(v, "complex") for v in values):
        bits = WIDEST_BITS
    else:
        bits = _grid_bits([data for v in values for data in _numbers(v)])
    s, t = 43 + 4 * bits // 30, 450 if by_order else 330
    need = cells * (36 + s) + 2 * rows * (t + s) + columns * (1350 + 4 * s) + 80 * p * q + 20000
    for v in values:
        if _converted(v, always):
            need += 45 * _cells(v) + 430 * _columns(v)
        # (a packed vector's numbers are made as they are read)
        need += 32 * sum(len(data) for data in _numbers(v) if hasattr(data, "take"))
    # (R's message names the result; the 80 bytes for each of its cells hold it)
    return mem.reserve(p * q, "double", extra_bytes=max(need - 64 * p * q, 0))


# median(): the list of the values that aren't missing, their selection's lists (median.py, at_middle_ranks) and one
# sort of them, 50 bytes a number at most, within a double's 64; a sample of up to 8,000 sorted beside them.  Strings
# are ordered by their keys; complex numbers by their real parts, and equal ones are told apart by their text.
MEDIAN_SAMPLE_BYTES = 20 * 8000
MEDIAN_SHORT = 4000
MEDIAN_COMPLEX_BYTES = 320


def _reserve_median(args):
    x = _arg(args, "x")
    n = _cells(x)
    extra = MEDIAN_SAMPLE_BYTES if n > MEDIAN_SHORT else 0
    if isinstance(x, RVector) and x.type == "character":
        from .collate import key_bytes
        return mem.reserve(1, "character", (n, "character"), extra_bytes=extra + key_bytes(x.data))
    if isinstance(x, RVector) and x.type == "complex":
        return mem.reserve(1, "complex", extra_bytes=extra + MEDIAN_COMPLEX_BYTES * n)
    return mem.reserve(1, "double", (n, "double"), extra_bytes=extra)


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


def _median(sess, call, args):
    from .median import median
    with _reserve_median(args):
        return median(sess, call, args)


def _var(sess, call, args):
    from .spread import r_var
    with _reserve_spread(args):
        return r_var(sess, call, args)


def _sd(sess, call, args):
    from .spread import r_sd
    with _reserve_spread(args, always=True):
        return r_sd(sess, call, args)


def _cov(sess, call, args):
    from .spread import r_cov
    with _reserve_spread(args):
        return r_cov(sess, call, args)


def _cor(sess, call, args):
    from .spread import r_cor
    with _reserve_spread(args):
        return r_cor(sess, call, args)


JOINED = {"median": _median, "quantile": _quantile, "IQR": _iqr, "mad": _mad, "var": _var, "sd": _sd, "cov": _cov,
          "cor": _cor}
