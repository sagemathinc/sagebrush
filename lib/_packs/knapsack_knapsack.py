"""The knapsack problem in exact integers, over the kernel of engine/algo-knapsack-knapsack.

    solve(profits, weights, capacity, bounds=1, *, canonical=False, eps=None, work_limit=None)

chooses how often to take each item so that the profit is the largest possible and the weight at most `capacity`.  It is
sagebrush.optimize.knapsack: none of SciPy, NumPy, scikit-learn, statsmodels, CPython and MATLAB has one like it.
"""

from collections import namedtuple
from operator import index

import numpy as np
import _algos

_TOP = 2**64 - 1
# Below this Sagebrush's NumPy computes with whole numbers; larger ones go through Python's ints.
_EXACT = 2**53
# The memory for tables and lists of states in the first try, and how much more each further one gets.
_FIRST, _MORE = 2**25, 4

Knapsack = namedtuple("Knapsack", "value x weight status upper_bound canonical searched work")


def _whole(values, name):
    """A sequence of whole numbers: an int64 array if all are below 2^53 in size, else a list of Python ints.  None and
    infinity stay in the list as None where they have a meaning, as bounds."""
    if isinstance(values, (str, bytes)):
        raise TypeError(f"{name} must be a sequence of whole numbers")
    if isinstance(values, np.ndarray):
        if values.ndim != 1:
            raise ValueError(f"{name} must be one-dimensional")
        if values.dtype.kind in "iub" and bool(((values > -_EXACT) & (values < _EXACT)).all()):
            return values.astype(np.int64)
        values = values.tolist()
    out, small = [], True
    for v in values:
        if type(v) is not int:
            if name == "bounds" and (v is None or isinstance(v, (float, np.floating)) and v == np.inf):
                out.append(None)
                small = False
                continue
            try:
                v = index(v)
            except TypeError:
                if hasattr(v, "__iter__") and not isinstance(v, str):
                    raise ValueError(f"{name} must be one-dimensional") from None
                raise TypeError(f"{name} must be whole numbers, not {type(v).__name__}: scale them first") from None
        small = small and -_EXACT < v < _EXACT
        out.append(v)
    return np.array(out, dtype=np.int64) if small else out


def _halves(a):
    """The numbers as uint32, the lower half first."""
    out = np.zeros(2 * len(a), np.uint32)
    if not isinstance(a, list) and a.max(initial=0) < 2**32:
        out[::2] = a
    elif isinstance(a, list):
        out[::2], out[1::2] = [v & 0xFFFFFFFF for v in a], [v >> 32 for v in a]
    else:
        out[::2], out[1::2] = a % 2**32, a // 2**32
    return out


def _joined(halves):
    low, high = halves[::2].astype(np.int64), halves[1::2].astype(np.int64)
    if (high < _EXACT >> 32).all():
        return low + high * 2**32
    x = np.empty(len(low), object)
    x[:] = [l + (h << 32) for l, h in zip(low.tolist(), high.tolist())]
    return x


def _small(p, w, b, capacity):
    """What the kernel gets, for arrays."""
    # (an item that is never taken needs no numbers)
    never = (p <= 0) | (w > capacity)
    p, w = np.where(never, 0, p), np.where(never, 0, w)
    free = b is None
    if free and ((w == 0) & (p > 0)).any():
        _endless(np.flatnonzero((w == 0) & (p > 0))[0])
    n = len(p)
    if free:
        most, free = np.zeros(n, np.int64), np.ones(n, np.uint8)
    else:
        most, free = (b if isinstance(b, np.ndarray) else np.full(n, b, np.int64)), None
    ones = free is None and bool((most == 1).all())
    return [_halves(p), _halves(w), None if ones else _halves(most), free]


def _large(p, w, b, capacity):
    """The same for Python's ints, of any size."""
    n = len(p)
    p, w = ([int(v) for v in a] for a in (p, w))
    b = [int(v) if v is not None else None for v in b] if isinstance(b, (list, np.ndarray)) else [b] * n
    free = np.zeros(n, np.uint8)
    for j in range(n):
        if p[j] <= 0 or w[j] > capacity:
            p[j] = w[j] = b[j] = 0
            continue
        if p[j] > _TOP:
            raise ValueError("profits must be below 2**64")
        if b[j] is None:
            if w[j] == 0:
                _endless(j)
            free[j], b[j] = 1, 0
        elif w[j] == 0 and b[j] > _TOP:
            raise ValueError("the bound of an item without weight must be below 2**64")
        else:
            b[j] = min(b[j], _TOP)
    return [_halves(p), _halves(w), _halves(b), free if free.any() else None]


def _endless(j):
    raise ValueError(f"unbounded: item {j} has weight 0, a positive profit and no bound")


def _number(halves):
    return sum(h << 32 * i for i, h in enumerate(halves.tolist()))


def _split(v):
    return v & 0xFFFFFFFF, v >> 32


def _fraction(eps):
    """eps as a fraction of numbers below 2^64, rounded down where it isn't one; 0/0 for an exact solution."""
    if eps is None:
        return 0, 0
    if not 0 <= eps < 1:
        raise ValueError("eps must satisfy 0 <= eps < 1")
    ratio = getattr(eps, "as_integer_ratio", None)
    num, den = map(index, ratio() if ratio else (eps.numerator, eps.denominator))
    if den > _TOP:
        num, den = (num << 63) // den, 2**63
    return (num, den) if num else (0, 0)


def solve(profits, weights, capacity, bounds=1, *, canonical=False, eps=None, work_limit=None):
    """Maximize sum(profits * x) with sum(weights * x) <= capacity and whole numbers 0 <= x <= bounds.

    All numbers are whole and below 2^64: ints, or arrays of an integer type.  `bounds` is one number for all items or one for
    each; None (or infinity) is no bound.  The result has the fields

        value        the profit, a Python int (exact, also above 2^64)
        x            how often each item is taken: int64, or Python ints in an object array if one is 2^53 or more
        weight       the weight of x
        status       "optimal"; "approximate": value >= (1 - eps) * optimum; "limit": work_limit came first
        upper_bound  no choice has a larger profit
        canonical    whether x is proved to be the canonical solution
        searched     False if simple bounds settled it
        work         table cells and states looked at

    An item without profit, or too heavy by itself, is never taken.  canonical=True asks for the one optimal x of least weight
    and, among those, the lexicographically largest; it can take far longer than the value.  eps, between 0 and 1, asks
    for a solution within that ratio only, in time polynomial in the items and 1/eps.

    The problem is NP-hard, so an unlucky one runs until it is stopped or needs more memory than there is (a MemoryError).
    With `work_limit` such a call gives the best solution found, with a bound on what is possible.
    """
    capacity = index(capacity)
    if not 0 <= capacity <= _TOP:
        raise ValueError("capacity must be between 0 and 2**64 - 1")
    p, w = _whole(profits, "profits"), _whole(weights, "weights")
    n = len(p)
    if len(w) != n:
        raise ValueError("profits and weights differ in length")
    if (min(w, default=0) if isinstance(w, list) else w.min(initial=0)) < 0:
        raise ValueError("weights must not be negative")
    single = bounds.ndim == 0 if isinstance(bounds, np.ndarray) else not hasattr(bounds, "__iter__")
    b = _whole([bounds] if single else bounds, "bounds")
    if not single and len(b) != n:
        raise ValueError("bounds and profits differ in length")
    if any(v is not None and v < 0 for v in b) if isinstance(b, list) else (b < 0).any():
        raise ValueError("bounds must not be negative")
    if single:
        b = None if b[0] is None else int(b[0])
    if canonical and eps is not None:
        raise ValueError("canonical=True needs an exact solution: leave eps out")
    large = isinstance(p, list) or isinstance(w, list) or isinstance(b, list) or max(capacity, b if single and b else 0) >= _EXACT
    arrays = (_large if large else _small)(p, w, b, capacity)
    limit = _TOP if work_limit is None else min(index(work_limit), _TOP)
    if limit < 0:
        raise ValueError("work_limit must not be negative")
    num, den = _fraction(eps)

    def numbers(memory):
        return (*_split(capacity), *_split(limit), memory, bool(canonical), *_split(num), *_split(den))

    def room(memory):
        """the MemoryError of a call with this much for its lists, or None"""
        try:
            _algos.room("knapsack", "knapsack", [0 if a is None else a.size for a in arrays], numbers(memory))
        except MemoryError as e:
            return e

    # The kernel gives up when its lists reach the memory it was given.  Most problems need little, so it begins with little and
    # gets more, up to the most there is room for.
    memory, below, got = _FIRST, 0, None
    while True:
        refusal = room(memory)
        if refusal is not None:
            above = memory
            while above - below > max(below // 8, 2**20):
                middle = (above + below) // 2
                if room(middle) is None:
                    below = middle
                else:
                    above = middle
            if below == 0 or got is not None and below <= tried:
                if got is not None and work_limit is not None:
                    break
                raise refusal
            memory = below
        last, got = got, _algos.call("knapsack", "knapsack", arrays, numbers(memory))
        tried = memory
        if type(got) is int:
            if got == -10:
                raise ValueError("a knapsack problem can have at most 2**26 items")
            if got == -12:
                raise OverflowError("the largest profit does not fit in 128 bits")
            raise SystemError(f"knapsack: error {got}")
        status, proved, searched = got[2].tolist()
        if status != 2 and (proved or not canonical):
            break
        # (the same work with more memory: it was the limit on work)
        if work_limit is not None and last is not None and last[1][10:].tolist() == got[1][10:].tolist():
            break
        if refusal is not None:
            if work_limit is not None:
                break
            raise refusal
        below, memory = memory, memory * _MORE

    x, facts = _joined(got[0]), got[1]
    return Knapsack(_number(facts[:4]), x, _number(facts[8:10]), ("optimal", "approximate", "limit")[int(status)],
                    _number(facts[4:8]), bool(proved), bool(searched), _number(facts[10:]))
