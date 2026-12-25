"""Where the statistics written from public documentation meet Rill: quantiles.py (quantile, IQR), mad.py (mad),
spread.py (var, sd, cov, cor) and median.py (median).  Nothing here computes a statistic.  The numbers in brackets in
those files are the rows of rill-tests/basis/<function>/BASIS.md.

- The helpers those files ask for: a class test that reads lists too, as.double()'s numbers, sort()'s order of
  strings.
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


# ---------------------------------------------------------------- what is reserved

# beside the numbers, for each: the sorted copy's slot and up to 4 bytes while sorting (rill-tests/basis/quantile/DESIGN.md,
# For the callers)
SORTED_BYTES = 12
QUANTILE_BYTES = 32
# a number a packed vector makes as it is read
MADE_BYTES = 32


def quantile_values_bytes(n, probs):
    """What quantiles.quantile_values holds for n numbers beside its caller's list, with its result."""
    return SORTED_BYTES * n + QUANTILE_BYTES * probs


def _arg(args, name):
    return next((v for n, v in args if n == name), None)


def _vectors(value):
    """The vectors in an argument: itself, or a list's elements, those of lists inside it too."""
    if isinstance(value, RList):
        return [v for e in value.data for v in _vectors(e)]
    return [value] if isinstance(value, RVector) else []


def _numbers(value):
    """The data of the numeric vectors in an argument."""
    return [v.data for v in _vectors(value) if v.type in ("logical", "integer", "double")]


def _cells(value):
    """How many elements an argument has, a list's in all its vectors."""
    return sum(len(v.data) for v in _vectors(value))


def _made(value):
    """The bytes of the numbers that a packed argument makes as they are read."""
    return MADE_BYTES * sum(len(data) for data in _numbers(value) if hasattr(data, "take"))


def _columns(value):
    """How many variables an argument has, those of matrices and data frames inside a data frame one by one."""
    if isinstance(value, RList):
        return sum(max(_columns(e), 1) for e in value.data)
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


# quantile() and IQR(), for each element of x.  The places of those that aren't missing (a list, 9 bytes with its reserve,
# and whole numbers of 32), their values in a list (9), sorted (12): 62.  A list, a data frame or a POSIXlt, is made one
# vector first: a list (9) and a number (32) more.  Strings go through a set (155 while it grows) and a list of its
# elements, or through a table of ranks (100 and a whole number), beside places and values (50).  Complex numbers are
# sorted by pairs (80 bytes and two numbers), beside the same.  For each probability: the number and its percentage, the
# latter as a decimal, rounded, and as text, each in a list.
SAMPLE_BYTES = 64
LIST_SAMPLE_BYTES = 112
STRING_SAMPLE_BYTES = 216
COMPLEX_SAMPLE_BYTES = 224
PROB_BYTES = 640
CALL_BYTES = 20000


def _sample_bytes(x):
    n = _cells(x)
    if isinstance(x, RList):
        return LIST_SAMPLE_BYTES * n + _made(x)
    kind = getattr(x, "type", None)
    each = {"character": STRING_SAMPLE_BYTES, "complex": COMPLEX_SAMPLE_BYTES}.get(kind, SAMPLE_BYTES)
    return each * n + _made(x)


def _reserve_quantile(args):
    x, probs = _arg(args, "x"), _arg(args, "probs")
    p = 5 if probs is None else _cells(probs)
    kind = x.type if isinstance(x, RVector) and x.type in ("character", "complex") else "double"
    return mem.reserve(p, kind, extra_bytes=_sample_bytes(x) + PROB_BYTES * p + CALL_BYTES)


def _reserve_iqr(args):
    return mem.reserve(1, "double", extra_bytes=_sample_bytes(_arg(args, "x")) + CALL_BYTES)


# mad(): rill-tests/basis/mad/DESIGN.md, Memory.  For each number of x and of the centre at most 43 bytes of lists, 9 more
# with na.rm = TRUE, and two whole numbers on the grid the values and the centre share, twice a distance taking two bits
# more than a value.  A whole number is 24 bytes and 4 for each 30 bits, with one such digit more than it needs, in a block
# of 16s (and 2 for the pools' ends).  Two units of time are brought to seconds (20 bits more); a POSIXlt's parts are added
# up to seconds (64 more, and a number in a list).  The grid of complex numbers' distances isn't known beforehand.
MAD_LIST_BYTES = 52
UNIT_BITS, PARTS_BITS = 20, 64


def _reserve_mad(args):
    x, center, constant = _arg(args, "x"), _arg(args, "center"), _arg(args, "constant")
    both = [x, center]
    if any(v.type == "complex" for value in both for v in _vectors(value)):
        bits = WIDEST_BITS
    else:
        bits = _grid_bits([itertools.chain(*(data for value in both for data in _numbers(value)))])
    bits += 2 + UNIT_BITS * any(has_class(v, "difftime") for v in both)
    each = MAD_LIST_BYTES
    if any(isinstance(v, RList) for v in both):
        bits, each = bits + PARTS_BITS, each + 9 + MADE_BYTES
    whole = -(-(24 + 4 * (-(-bits // 30) + 1)) // 16) * 16 + 2
    n = _cells(x) + _cells(center)
    return mem.reserve(1 if constant is None else _cells(constant), "double",
                       extra_bytes=n * (each + 2 * whole) + _made(x) + _made(center) + CALL_BYTES)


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
    return any(v.type == type for v in _vectors(value))


def _reserve_spread(args, always=False):
    x, y = _arg(args, "x"), _arg(args, "y")
    values = [v for v in (x, y) if v is not None and v is not NULL]
    method = _arg(args, "method")
    method = method.data[0] if isinstance(method, RVector) and method.type == "character" and method.data else ""
    by_order, by_rank = (method or "").startswith("k"), (method or "").startswith("s")
    cells = sum(map(_cells, values))
    # (sd() reads one vector, whatever its extents)
    wide = [1 if always else _columns(v) for v in values]
    p, q = wide if len(wide) == 2 else 2 * (wide or [1])
    rows = max([_cells(v) // max(k, 1) for v, k in zip(values, wide)], default=0)
    if by_order or by_rank:
        bits = RANKS_BITS
    elif any(_has(v, "character") or _has(v, "complex") for v in values):
        bits = WIDEST_BITS
    else:
        bits = _grid_bits([data for v in values for data in _numbers(v)])
    # (what spread.py refuses for its columns before it builds them, affordable(), isn't reserved)
    from .spread import CELL_BYTES, COLUMN_BYTES, MOST_BYTES
    if COLUMN_BYTES * sum(wide) > MOST_BYTES:
        wide = [k if isinstance(v, RList) else 1 for v, k in zip(values, wide)]
    if COLUMN_BYTES * sum(wide) + CELL_BYTES * p * q > MOST_BYTES:
        p = q = 1
    s, t = 43 + 4 * bits // 30, 450 if by_order else 330
    need = cells * (36 + s) + 2 * rows * (t + s) + sum(wide) * (COLUMN_BYTES + 4 * s) + CELL_BYTES * p * q + 20000
    for v, k in zip(values, wide):
        if _converted(v, always):
            need += 45 * _cells(v) + 430 * k
        need += _made(v)
    # (R's message names the result; the 80 bytes for each of its cells hold it)
    return mem.reserve(p * q, "double", extra_bytes=max(need - 64 * p * q, 0))


# median(): the list of the values that aren't missing, their selection's lists (median.py, at_middle_ranks) and one
# sort of them, 50 bytes a number at most, within a double's 64; a sample of up to 8,000 sorted beside them.  Strings
# are ordered by their keys; complex numbers by pairs of numbers; the elements of a list (versions, a POSIXlt) by a key
# and their place in x, each a tuple.
MEDIAN_SAMPLE_BYTES = 20 * 8000
MEDIAN_SHORT = 4000
MEDIAN_COMPLEX_BYTES = 320
MEDIAN_LIST_BYTES = 448


def _reserve_median(args):
    x = _arg(args, "x")
    n = _cells(x)
    extra = MEDIAN_SAMPLE_BYTES if n > MEDIAN_SHORT else 0
    if isinstance(x, RVector) and x.type == "character":
        from .collate import key_bytes
        return mem.reserve(1, "character", (n, "character"), extra_bytes=extra + key_bytes(x.data))
    if isinstance(x, RVector) and x.type == "complex":
        return mem.reserve(1, "complex", extra_bytes=extra + MEDIAN_COMPLEX_BYTES * n)
    if isinstance(x, RList):
        return mem.reserve(1, "double", extra_bytes=extra + MEDIAN_LIST_BYTES * (n + len(x.data)))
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
