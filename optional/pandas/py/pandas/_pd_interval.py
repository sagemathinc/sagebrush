"""Intervals, as qcut's categories hold them (pandas' Interval, IntervalDtype
and IntervalIndex, as pandas 3.1 makes them from a float64 array of bin
edges).

- Interval(left, right, closed): a bounded interval of two numbers, prints as
  '(0.5, 1.0]', and tests membership with `in`;
- IntervalDtype: 'interval[float64, right]', as an IntervalIndex reports it;
- IntervalIndex: the intervals between consecutive edges
  (_pd_from_breaks), each an Interval of numpy float64 ends, as pandas boxes
  them.

Building an IntervalIndex or an IntervalDtype directly, and the interval
methods pandas has beyond these (overlaps, set operations, interval_range,
cut), are not in the subset.
"""

from decimal import Decimal

import numpy as np

from ._pd_column import Column
from ._pd_datetime import Timestamp
from ._pd_index import Index

__all__ = ["Interval", "IntervalDtype", "IntervalIndex"]

_CLOSED = ("right", "left", "both", "neither")


def _refuse(what):
    return NotImplementedError("pandas.%s is not in Sagebrush's pandas 0.x subset" % what)


def _number(v):
    return isinstance(v, (int, float, np.integer, np.floating)) and not isinstance(v, (bool, np.bool_))


class Interval(object):
    """An interval between two numbers, closed on the right by default."""

    __slots__ = ("_pd_left", "_pd_right", "_pd_closed")

    def __init__(self, left, right, closed="right"):
        # (pandas' order: the ends' types, then closed, then the ends' order)
        # (pandas' own error for ends that are not numbers, Timestamps or Timedeltas: bools, strings, None, ...)
        if not all(_number(v) or isinstance(v, Timestamp) for v in (left, right)):
            raise ValueError("Only numeric, Timestamp and Timedelta endpoints are allowed when constructing an Interval.")
        if closed not in _CLOSED:
            raise ValueError("invalid option for 'closed': %s" % (closed,))
        if not (_number(left) and _number(right)):
            # (Timestamp ends are valid in pandas but not in the subset)
            raise _refuse("Interval of %s and %s ends (numbers only)" % (type(left).__name__, type(right).__name__))
        if not left <= right:
            raise ValueError("left side of interval must be <= right side")
        self._pd_left = left
        self._pd_right = right
        self._pd_closed = closed

    @property
    def left(self):
        return self._pd_left

    @property
    def right(self):
        return self._pd_right

    @property
    def closed(self):
        return self._pd_closed

    @property
    def closed_left(self):
        return self._pd_closed in ("left", "both")

    @property
    def closed_right(self):
        return self._pd_closed in ("right", "both")

    @property
    def open_left(self):
        return not self.closed_left

    @property
    def open_right(self):
        return not self.closed_right

    @property
    def mid(self):
        # (as pandas: no fallback, so Python int ends past float's range raise its OverflowError)
        return 0.5 * (self._pd_left + self._pd_right)

    @property
    def length(self):
        return self._pd_right - self._pd_left

    @property
    def is_empty(self):
        return self._pd_left == self._pd_right and self._pd_closed != "both"

    def __contains__(self, key):
        if isinstance(key, Interval):
            # (an interval inside another, through the key's left, right and closed as a subclass may define them:
            # each end inside, strictly only where this interval is open and the key closed, as pandas 3.1 tests it)
            closed = key.closed
            strict_left = self.open_left and closed in ("left", "both")
            strict_right = self.open_right and closed in ("right", "both")
            return bool((self._pd_left < key.left if strict_left else self._pd_left <= key.left)
                        and (key.right < self._pd_right if strict_right else key.right <= self._pd_right))
        if isinstance(key, np.ndarray) and key.ndim > 0 and key.size == 1:
            # (pandas takes the truth of an array's comparison as a scalar's: an empty or longer array's is ambiguous)
            raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
        # (a number, a bool as 0 or 1; anything else raises the comparison's TypeError, as in pandas; the right end
        # compared only when the key is past the left one)
        if not (self._pd_left <= key if self.closed_left else self._pd_left < key):
            return False
        if isinstance(key, Decimal) and isinstance(self._pd_right, np.integer):
            # (CPython's Decimal compares with a Rational through its numerator, and refuses a NumPy integer's, which
            # is not an int: pandas 3.1 raises this for `key <= right`)
            raise TypeError("argument must be an integer")
        return bool(key <= self._pd_right if self.closed_right else key < self._pd_right)

    def __eq__(self, other):
        if not isinstance(other, Interval):
            return NotImplemented
        return bool(self._pd_left == other._pd_left and self._pd_right == other._pd_right
                    and self._pd_closed == other._pd_closed)

    def __ne__(self, other):
        r = self.__eq__(other)
        return r if r is NotImplemented else not r

    def __hash__(self):
        return hash((self._pd_left, self._pd_right, self._pd_closed))

    def __repr__(self):
        return "Interval(%s, %s, closed=%r)" % (self._pd_left, self._pd_right, self._pd_closed)

    def __str__(self):
        return "%s%s, %s%s" % ("[" if self.closed_left else "(", self._pd_left, self._pd_right,
                               "]" if self.closed_right else ")")


class IntervalDtype(object):
    """The dtype of an IntervalIndex: its ends' dtype and closed side."""

    name = "interval"
    kind = "O"
    str = "|O08"

    def __init__(self, subtype=None, closed=None):
        raise _refuse("IntervalDtype(...)")

    @classmethod
    def _pd_new(cls, subtype, closed):
        d = cls.__new__(cls)
        d._pd_subtype = np.dtype(subtype)
        d._pd_closed = closed
        return d

    @property
    def subtype(self):
        return self._pd_subtype

    @property
    def closed(self):
        return self._pd_closed

    def __str__(self):
        return "interval[%s, %s]" % (self._pd_subtype, self._pd_closed)

    __repr__ = __str__

    def __eq__(self, other):
        if isinstance(other, str):
            return other in ("interval", str(self))
        return isinstance(other, IntervalDtype) and other._pd_subtype == self._pd_subtype and other._pd_closed == self._pd_closed

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return hash(str(self))


class IntervalIndex(Index):
    """An Index of Intervals between consecutive bin edges, all closed on
    one side."""

    __slots__ = ("_pd_closed",)

    def __init__(self, data=None, closed=None, dtype=None, copy=False, name=None, verify_integrity=True):
        raise _refuse("IntervalIndex(...)")

    @classmethod
    def _pd_new(cls, intervals, closed, name=None):
        ix = object.__new__(cls)
        ix._pd_col = Column("object", list(intervals))
        ix._pd_name = name
        ix._pd_map = None
        ix._pd_budget = None
        ix._pd_closed = closed
        return ix

    @classmethod
    def _pd_from_breaks(cls, breaks, closed="right", name=None):
        """IntervalIndex.from_breaks of numbers, as float64 ends (pandas'
        checks and messages for ends out of order or missing on one side)."""
        b = np.array([float(v) for v in breaks], dtype=np.float64)
        left, right = b[:-1], b[1:]
        n = max(len(b) - 1, 0)
        lmask = [left[i] == left[i] for i in range(n)]
        rmask = [right[i] == right[i] for i in range(n)]
        if lmask != rmask:
            raise ValueError("missing values must be missing in the same location both left and right sides")
        bad = [i for i in range(n) if lmask[i] and left[i] > right[i]]
        if bad:
            raise ValueError("left side of interval must be <= right side; offending intervals (position: interval): "
                             + ", ".join("%d: (%s, %s)" % (i, left[i], right[i]) for i in bad[:5]))
        nan = float("nan")
        return cls._pd_new([Interval(left[i], right[i], closed) if lmask[i] else nan for i in range(n)], closed, name)

    @property
    def dtype(self):
        return IntervalDtype._pd_new("float64", self._pd_closed)

    @property
    def closed(self):
        return self._pd_closed

    @property
    def left(self):
        return Index(np.array([v.left if isinstance(v, Interval) else np.nan for v in self.tolist()], dtype=np.float64))

    @property
    def right(self):
        return Index(np.array([v.right if isinstance(v, Interval) else np.nan for v in self.tolist()], dtype=np.float64))

    def _pd_ends(self):
        return [(v.left, v.right) if isinstance(v, Interval) else (np.nan, np.nan) for v in self.tolist()]

    @property
    def is_monotonic_increasing(self):
        # (the intervals in order of (left, right); a missing one makes it False, as for any Index)
        e = self._pd_ends()
        return all(a == a for a, _ in e) and all(e[i] <= e[i + 1] for i in range(len(e) - 1))

    @property
    def is_monotonic_decreasing(self):
        e = self._pd_ends()
        return all(a == a for a, _ in e) and all(e[i] >= e[i + 1] for i in range(len(e) - 1))

    @property
    def is_overlapping(self):
        # (in order of (left, right), missing ones left out, an interval overlaps another only if it overlaps the
        # next; ends that meet overlap when both are closed, so only for closed='both'; unless closed='both', an
        # interval with left == right is empty and overlaps nothing, so it is left out too)
        both = self._pd_closed == "both"
        e = sorted((a, b) for a, b in self._pd_ends() if a == a and (both or a != b))
        return any(e[i + 1][0] <= e[i][1] if both else e[i + 1][0] < e[i][1] for i in range(len(e) - 1))

    @property
    def is_non_overlapping_monotonic(self):
        # (each interval ends before the next starts, or starts after the next ends; a missing one compares False)
        e = self._pd_ends()
        r = range(len(e) - 1)
        if self._pd_closed == "both":
            return all(e[i][1] < e[i + 1][0] for i in r) or all(e[i][0] > e[i + 1][1] for i in r)
        return all(e[i][1] <= e[i + 1][0] for i in r) or all(e[i][0] >= e[i + 1][1] for i in r)

    def _pd_positions(self, label):
        """An Interval's position; a number's is that of the interval
        holding it (pandas' get_loc), a list when several do."""
        if isinstance(label, (bool, np.bool_)):
            raise KeyError("%s: boolean label can not be used without a boolean index" % (label,))
        if isinstance(label, (int, float, np.integer, np.floating)) and label == label:
            at = [i for i, v in enumerate(self.tolist()) if isinstance(v, Interval) and label in v]
            if not at:
                raise KeyError(label)
            return at[0] if len(at) == 1 else at
        return Index._pd_positions(self, label)

    def __contains__(self, key):
        # (`in` is exact: an Interval of the index or a missing value, never a number inside one, as pandas')
        if isinstance(key, (bool, np.bool_)) or (isinstance(key, (int, float, np.integer, np.floating)) and key == key):
            return False
        return Index.__contains__(self, key)

    def copy(self, name=None):
        return IntervalIndex._pd_new(self.tolist(), self._pd_closed, self._pd_name if name is None else name)

    def _pd_take(self, positions):
        vals = self.tolist()
        return IntervalIndex._pd_new([vals[i] for i in positions], self._pd_closed, self._pd_name)

    def __getitem__(self, i):
        r = Index.__getitem__(self, i)
        if isinstance(r, Index):
            return IntervalIndex._pd_new(r.tolist(), self._pd_closed, self._pd_name)
        return r

    def equals(self, other):
        return isinstance(other, IntervalIndex) and self.tolist() == other.tolist() and self._pd_closed == other._pd_closed

    def __repr__(self):
        # (pandas' Index repr: the Intervals padded to one width and wrapped at the display width, then dtype=, name=
        # and length= past max_seq_items)
        from ._pd_repr import index_repr
        return index_repr(self)

    __str__ = __repr__
