"""Bisection algorithms with CPython's indexed sequence protocol."""

from operator import index as _index
from sys import maxsize as _maxsize
from _pyjs_types import lookup as _lookup
from types import MappingProxyType as _MappingProxy


def _bounds(lo, hi):
    lo = _index(lo)
    if not -_maxsize - 1 <= lo <= _maxsize:
        raise OverflowError("Python int too large to convert to C ssize_t")
    if hi is not None:
        hi_type = type(hi)
        if not _lookup(hi_type, "__index__")[0]:
            raise TypeError("argument should be integer or None, not '%s'" % hi_type.__name__)
        hi = _index(hi)
        if not -_maxsize - 1 <= hi <= _maxsize:
            raise OverflowError("cannot fit '%s' into an index-sized integer" % hi_type.__name__)
    return lo, hi


def _search(a, x, lo, hi, key, right):
    if lo < 0:
        raise ValueError("lo must be non-negative")
    if hi is None or hi == -1:
        hi = len(a)
    if type(a) is dict or type(a) is _MappingProxy:
        raise TypeError("%s is not a sequence" % type(a).__name__)
    if not _lookup(type(a), "__getitem__")[0]:
        raise TypeError("'%s' object does not support indexing" % type(a).__name__)
    # _bisect tries the same-type comparison slot before the generic rich
    # comparison. NotImplemented disables that shortcut until the call ends.
    same_type = type(x)
    slot = None  # (same_type's __lt__ and its __get__, looked up once per call)
    while lo < hi:
        mid = (lo + hi) // 2
        item = a[mid]
        if key is not None:
            item = key(item)
        left, other = (x, item) if right else (item, x)
        comparison = NotImplemented
        if type(item) is same_type:
            if slot is None:
                found, method = _lookup(same_type, "__lt__")
                slot = (found, method, _lookup(type(method), "__get__") if found else (False, None))
            found, method, (has_get, get) = slot
            if found:
                comparison = (get(method, left, same_type) if has_get else method)(other)
            if comparison is NotImplemented:
                same_type = None
        if comparison is NotImplemented:
            comparison = left < other
        if bool(comparison) == right:
            hi = mid
        else:
            lo = mid + 1
    return lo


def bisect_right(a, x, lo=0, hi=None, *, key=None):
    lo, hi = _bounds(lo, hi)
    return _search(a, x, lo, hi, key, True)


def insort_right(a, x, lo=0, hi=None, *, key=None):
    lo, hi = _bounds(lo, hi)
    pos = _search(a, x if key is None else key(x), lo, hi, key, True)
    if type(a) is list:
        list.insert(a, pos, x)
    else:
        a.insert(pos, x)


def bisect_left(a, x, lo=0, hi=None, *, key=None):
    lo, hi = _bounds(lo, hi)
    return _search(a, x, lo, hi, key, False)


def insort_left(a, x, lo=0, hi=None, *, key=None):
    lo, hi = _bounds(lo, hi)
    pos = _search(a, x if key is None else key(x), lo, hi, key, False)
    if type(a) is list:
        list.insert(a, pos, x)
    else:
        a.insert(pos, x)


bisect = bisect_right
insort = insort_right
