"""Order statistics without sorting, over the kernel of engine/algo-records-quantiles: what quantiles and medians of
large arrays are made of.

The caller says which places of the sorted rows it reads; the kernel finds the values there in linear time.  Where a
quantile lies and how two neighbours are combined stays the caller's, since NumPy, SciPy and MATLAB each round that in
their own way and the pack doesn't round it at all: at 0.1 of 30 values, `numpy.quantile(method="inverted_cdf")` is the
3rd, and the pack, which knows that the double 0.1 is above 1/10, gives the 4th.
"""

import math

import numpy as np
import _algos


class Rows:
    """The sorted rows (last axis) of an array, known at some places: indexed as the sorted array itself would be, by
    [..., places] or, for one row, [places].  A place that wasn't foreseen is looked up, or the array is sorted for it."""

    def __init__(self, a):
        self.shape, self.dtype, self.size = a.shape, a.dtype, a.size
        self._data, self._at, self._found = np.ascontiguousarray(a), {}, None

    def find(self, places):
        """Whether the values at these places are known now; no for NaN, and for zeros of both signs, whose order in the
        sorted array only sorting tells."""
        # (one place at a time in numpy.quantile: the places known already are not walked)
        new = sorted({k for k in places if k not in self._at})
        if not new:
            return True
        got = _algos.call("records", "places", (self._data, np.array(new, dtype=np.uint32)), (self._data.size // self.shape[-1],))
        if type(got) is int:
            return False
        got = got[0]
        if not got.all() and bool(np.signbit(np.where(self._data == 0, self._data, 0.0)).any()):
            return False
        got = got.reshape(self.shape[:-1] + (len(new),))
        base = len(self._at)
        self._at.update((k, base + i) for i, k in enumerate(new))
        self._found = got if self._found is None else np.concatenate((self._found, got), axis=-1)
        return True

    def __getitem__(self, key):
        if type(key) is tuple:
            key = key[1]
        n = self.shape[-1]
        if isinstance(key, slice):
            key = np.arange(n)[key]
        k = np.asarray(key)
        places = [int(i) + n if i < 0 else int(i) for i in k.reshape(-1).tolist()]
        for i, at in zip(k.reshape(-1).tolist(), places):
            if not 0 <= at < n:  # (as the sorted array)
                raise IndexError(f"index {i} is out of bounds for axis {len(self.shape) - 1} with size {n}")
        if not self.find(places):
            self._found, self._at = np.sort(self._data, axis=-1), {i: i for i in range(n)}
        at = [self._at[i] for i in places]
        return self._found[..., np.array(at).reshape(k.shape) if k.ndim else at[0]]


def rows(a, places):
    """The sorted rows of an array, known at `places`; None where the caller has to sort: another type than float64 and
    float32 (integers sort faster than they are selected here), NaN, zeros of both signs, no places, or in a large array more
    than one in five hundred (reading them one by one then takes longer than sorting)."""
    if not places or 200_000 <= a.size < len(places) * 500 or a.dtype not in (np.float64, np.float32):
        return None
    r = Rows(a)
    return r if r.find(places) else None


def middle(n):
    """The places numpy.median reads: the middle one or two, and the last, where a NaN would be."""
    return [max(n // 2 - 1, 0), n // 2, n - 1]


def between(n, p, first, count):
    """The places p of the way from `first` over `count` places, and the next ones: what scipy.stats.iqr (its method
    "linear") and MATLAB's quantile read."""
    found = {min(max(k, 0), n - 1) for x in np.asarray(p).reshape(-1).tolist() if 0 <= x <= 1
             for i in [math.floor(first + x * (n + count))] for k in (i, i + 1)}
    return list(found)


def quantile(n, q, method):
    """The places numpy.quantile reads (its method's index rounded down, and the next), and the last."""
    if q.dtype.kind not in "iubf" or not q.size:
        return None
    from numpy import _quantile_virtual_index
    shift = {"inverted_cdf": 1, "closest_observation": 1.5}.get(method)
    found = {n - 1}
    for p in q.reshape(-1):
        if not 0 <= p <= 1:
            return None  # (the caller says what is wrong with it)
        if shift is not None:
            v = n * p - shift
        elif method in ("lower", "higher", "nearest"):
            v = (n - 1) * p
        else:
            v = _quantile_virtual_index(method, n, p)
        k = math.floor(float(v))
        found.update((min(max(k, 0), n - 1), min(max(k + 1, 0), n - 1)))
    return list(found)
