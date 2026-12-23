# searchsorted and digitize search in NumPy's sort order: NaN after every
# number, +inf too, as a value searched for and as an edge; a complex number
# by real part, then imaginary part, NaNs last; digitize's decreasing bins
# searched reversed on the same side (test/numpy-nan-search.test.ts; the
# expected output, .out, is NumPy 2.5.1's)
import numpy as np

nan, inf = np.nan, np.inf


def show(label, f):
    try:
        r = f()
        print(label, "->", repr(r) if np.ndim(r) == 0 else (r.dtype, r.tolist()))
    except Exception as e:
        print(label, "->", type(e).__name__, e)


def obj(*xs):
    a = np.empty(len(xs), dtype=object)
    a[:] = xs
    return a


# the issue's four
show("digitize nan, decreasing", lambda: np.digitize([nan], [2, 1, 0]))
show("digitize nan edge", lambda: np.digitize([0.5, 1.5, nan], [0, 1, nan]))
show("searchsorted nan left", lambda: np.searchsorted([0, 1, 2], [nan, 0.5, 3, -1], side="left"))
show("searchsorted nan edge right", lambda: np.searchsorted([0, 1, nan], [0.5, 1.5, nan], side="right"))
# NaN against +inf and -inf, both sides
for side in ("left", "right"):
    show(f"searchsorted inf/nan {side}", lambda: np.searchsorted([-inf, 0, inf, nan, nan], [nan, inf, -inf, 0, 1e308], side=side))
    show(f"searchsorted all-nan {side}", lambda: np.searchsorted([nan, nan], [nan, 0, inf], side=side))
    show(f"searchsorted int array, nan {side}", lambda: np.searchsorted(np.array([1, 2, 3]), [nan, 2, 2.5], side=side))
    show(f"searchsorted float32 {side}", lambda: np.searchsorted(np.array([0, 1, nan], np.float32), np.array([nan, 1, 0.5], np.float32), side=side))
    show(f"searchsorted float32 a, float scalar {side}", lambda: np.searchsorted(np.array([0.1, nan], np.float32), 0.1, side=side))
# scalars
show("searchsorted scalar nan", lambda: np.searchsorted([0, 1, 2], nan))
show("searchsorted scalar inf right", lambda: np.searchsorted([0, inf, nan], inf, side="right"))
show("searchsorted 2-D v", lambda: np.searchsorted([0, 1, nan], [[nan, 0], [1, 2]]))
show("searchsorted method", lambda: np.array([0.0, 1.0, nan]).searchsorted([nan, 1.0], side="right"))
show("searchsorted empty a", lambda: np.searchsorted(np.array([]), [nan, 1.0]))
# sorter=
show("searchsorted sorter", lambda: np.searchsorted([nan, 2, 0, 1], [nan, 1.5, -1], sorter=[2, 3, 1, 0]))
show("searchsorted sorter right", lambda: np.searchsorted([nan, 2, 0, nan], [nan, 2], side="right", sorter=np.argsort([nan, 2, 0, nan])))
# complex: lexicographic, R + Rj < R + nanj < nan + Rj < nan + nanj
c = np.array([1 + 1j, 2 - 1j, complex(0, nan), complex(3, nan), complex(nan, -5), complex(nan, 0), complex(nan, nan)])
for side in ("left", "right"):
    show(f"searchsorted complex {side}", lambda: np.searchsorted(c, [complex(nan, nan), complex(nan, -1), complex(5, nan), 2 + 0j, complex(inf, 0), complex(0, inf), nan, 1 + 1j], side=side))
show("searchsorted complex a, float v", lambda: np.searchsorted(np.array([1 + 0j, complex(1, nan)]), [1.0, nan, inf]))
show("searchsorted float a, complex v", lambda: np.searchsorted([0.0, 1.0, nan], [1j, complex(1, nan), complex(nan, 0)]))
# digitize: increasing and decreasing, right=False and True, NaN as x and as edge
for right in (False, True):
    show(f"digitize ties increasing right={right}", lambda: np.digitize([0, 1, 2, 3, nan, inf, -inf], [0, 1, 2], right=right))
    show(f"digitize ties decreasing right={right}", lambda: np.digitize([0, 1, 2, 3, nan, inf, -inf], [2, 1, 0], right=right))
    show(f"digitize nan edge increasing right={right}", lambda: np.digitize([0, 1, inf, nan], [0, 1, nan], right=right))
    show(f"digitize nan edge decreasing right={right}", lambda: np.digitize([0, 0.5, 1, inf, nan], [nan, 1, 0], right=right))
    show(f"digitize repeated leading edges right={right}", lambda: np.digitize([1, 0.5, nan], [1, 1, 0], right=right))
    show(f"digitize all-nan edges right={right}", lambda: np.digitize([nan, 1], [nan, nan], right=right))
show("digitize scalar nan", lambda: np.digitize(nan, [0, 1]))
show("digitize scalar", lambda: np.digitize(1.5, [2, 1]))
show("digitize int x, decreasing", lambda: np.digitize(np.array([3, 2, 1, 0]), [2, 1]))
show("digitize float32", lambda: np.digitize(np.array([0.5, nan], np.float32), np.array([0, 1], np.float32)))
show("digitize 2-D x", lambda: np.digitize([[nan, 0.5], [1.5, -1]], [0, 1]))
show("digitize empty bins", lambda: np.digitize([nan, 1], []))
show("digitize one bin", lambda: np.digitize([nan, 0, 1], [0]))
show("digitize not monotonic", lambda: np.digitize([1], [0, 2, 1]))
show("digitize complex x", lambda: np.digitize([1j], [0, 1]))
show("digitize 2-D bins", lambda: np.digitize([1], [[0, 1]]))
# sort and argsort already put NaN last
show("sort", lambda: np.sort([nan, 1, -inf, inf, nan, 0]))
show("argsort", lambda: np.argsort([nan, 1, inf, -inf]))
show("sort complex", lambda: np.sort(np.array([complex(nan, nan), complex(nan, 0), complex(1, nan), 1 + 1j, 0j])))
# strings, bytes and objects search by their own <, through NumPy's generic
# search (its range kept from the last key's)
show("searchsorted strings", lambda: np.searchsorted(["a", "c"], ["b"]))
show("searchsorted strings method right", lambda: np.array(["a", "c", "e"]).searchsorted(["b", "e", "a"], side="right"))
show("searchsorted strings sorter", lambda: np.searchsorted(["e", "a", "c"], ["d", "a"], sorter=[1, 2, 0]))
show("searchsorted bytes", lambda: np.searchsorted(np.array([b"a", b"c"]), b"b"))
show("searchsorted unsorted strings", lambda: np.searchsorted(["d", "a", "c", "b", "e"], ["c", "a", "e", "b"]))
show("searchsorted object nan", lambda: np.searchsorted(np.array([3, 1, nan, 2], dtype=object), [2.5, nan]))
show("searchsorted object nan right", lambda: np.searchsorted(np.array([3, 1, nan, 2], dtype=object), [2.5, nan], side="right"))
# bins cast to float64 under the safe rule
show("digitize complex bins", lambda: np.digitize([0.5], np.array([0j, 1 + 0j])))
show("digitize object bins", lambda: np.digitize([2], np.array([1, 3], dtype=object)))
show("digitize string bins", lambda: np.digitize([0.5], np.array(["a", "b"])))
show("digitize uint64 bins", lambda: np.digitize([0.5, 2], np.array([1, 2], np.uint64)))
show("digitize bool bins", lambda: np.digitize([0.5], np.array([False, True])))
# NumPy's numeric binary search on interior NaNs and unsorted arrays
show("digitize interior nan edges right=True", lambda: np.digitize([nan], [0, 1, nan, 2, nan, 3], right=True))
show("digitize interior nan edges right=False", lambda: np.digitize([nan, 1.5, 2.5], [0, 1, nan, 2, nan, 3]))
show("searchsorted interior nan", lambda: np.searchsorted([0, nan, 1, 2], [nan, 0.5, 1, 3]))
show("searchsorted unsorted left", lambda: np.searchsorted([3, 1, 4, 1, 5, 9, 2, 6], [0, 1, 2, 3, 4, 5, 6, 7, 10]))
show("searchsorted unsorted right", lambda: np.searchsorted([3, 1, 4, 1, 5, 9, 2, 6], [0, 1, 2, 3, 4, 5, 6, 7, 10], side="right"))
show("searchsorted unsorted nan sorter", lambda: np.searchsorted([nan, 2, 0, 1, nan], [nan, 1, 0.5], sorter=[2, 0, 3, 1, 4]))
show("searchsorted unsorted complex", lambda: np.searchsorted([complex(1, nan), 0j, complex(nan, 0), 1 + 1j], [complex(0, 1), complex(nan, nan), 1 + 1j]))
show("searchsorted sorter out of range", lambda: np.searchsorted([0.0, 1.0], [0.5], sorter=[0, 2]))
# the same search in the runtime (real arrays, no sorter), in lib/numpy (scalars, bools, complex, sorter=)
for side in ("left", "right"):
    show(f"searchsorted unsorted ints {side}", lambda: np.searchsorted(np.array([0, 4, 0, 2, 0]), [3, 1, 1, 0, 5], side=side))
    show(f"searchsorted unsorted scalars {side}", lambda: np.array([np.searchsorted([0, 4, 0, 2, 0], x, side=side) for x in (3, 1, 0, 5)]))
    show(f"searchsorted interior nans {side}", lambda: np.searchsorted([0, 1, nan, 1, nan, 2], [nan, inf, 1, 0.5, 2], side=side))
    show(f"searchsorted interior nans, float32, reversed view {side}", lambda: np.searchsorted(np.array([2, nan, 1, nan, 1, 0], np.float32)[::-1], [[nan, 1], [2, 3]], side=side))
    show(f"searchsorted unsorted bools {side}", lambda: np.searchsorted([True, False, True, False, False], [True, False], side=side))
    show(f"searchsorted unsorted complex, mixed {side}", lambda: np.searchsorted([0, 4j, 0, complex(0, nan), 0], [3j, 1, nan], side=side))
    show(f"searchsorted unsorted by sorter {side}", lambda: np.searchsorted([2, 1, 5, 4, 5, 2, 4, 3, 2], [2, 3, 6], side=side, sorter=[3, 4, 2, 0, 8, 6, 7, 5, 1]))
show("digitize interior nan, decreasing", lambda: np.digitize([4, 0.5, nan], [3.5, nan, 2, 1, nan, 1], right=True))
# a sorter index is checked where the search reads it: never wrapped, not refused where unread
show("sorter negative", lambda: np.searchsorted([0.0, 1.0], [0.5], sorter=[0, -1]))
show("sorter negative, objects", lambda: np.searchsorted(obj(0, 1), [0.5], sorter=[0, -1]))
show("sorter out of range, unread", lambda: np.searchsorted([4, 5], [inf], sorter=[-3, 1]))
show("sorter out of range, no values", lambda: np.searchsorted([3], [], sorter=[6]))
show("sorter out of range, no values, not the pivot", lambda: np.searchsorted([3, 4], [], sorter=[2, 0]))
show("sorter too short", lambda: np.searchsorted([0.0, 1.0], [0.5], sorter=[1]))
show("sorter too long", lambda: np.searchsorted([0.0, 1.0], [0.5], sorter=[0, 1, 1]))
# the bins' rank is checked before their dtype, as NumPy's _monotonicity
show("digitize 2-D object bins", lambda: np.digitize([0.5], np.array([[0, 1]], dtype=object)))
show("digitize scalar complex bins", lambda: np.digitize([0.5], 1j))
show("digitize 2-D complex bins", lambda: np.digitize([0.5], np.array([[0j, 1j]])))
show("digitize scalar string bins", lambda: np.digitize([0.5], "a"))


# objects through NumPy's generic search: a[i] < key asked first, then
# a[i] > key, a[i] on the left both times; the keys compared with each other
# the same way (the range kept from the last key's)
class Key:
    def __lt__(self, other):
        if isinstance(other, (int, Key)):
            return isinstance(other, int) and other >= 0
        return NotImplemented

    def __gt__(self, other):
        if isinstance(other, Key):
            return False
        if isinstance(other, int) and other < 0:
            return True
        return NotImplemented

    def __repr__(self):
        return "Key()"


class Lt:
    # (only __lt__: a > b is b < a reflected)
    def __init__(self, v):
        self.v = v

    def __lt__(self, other):
        return self.v < (other.v if isinstance(other, Lt) else other)


class GtLe:
    # (only __gt__ and __le__: a < b is b > a reflected)
    def __init__(self, v):
        self.v = v

    def __gt__(self, other):
        return self.v > (other.v if isinstance(other, GtLe) else other)

    def __le__(self, other):
        return self.v <= (other.v if isinstance(other, GtLe) else other)


for side in ("left", "right"):
    show(f"searchsorted Key {side}", lambda: np.searchsorted(obj(-1), obj(Key(), 0), side=side))
    show(f"searchsorted Key keys reversed {side}", lambda: np.searchsorted(obj(-1), obj(0, Key()), side=side))
    show(f"searchsorted Key in a {side}", lambda: np.searchsorted(obj(-2, -1), obj(Key()), side=side))
    show(f"searchsorted only __lt__ {side}", lambda: np.searchsorted(obj(Lt(1), Lt(2), Lt(2), Lt(3)), obj(Lt(2), Lt(0), Lt(5), Lt(2)), side=side))
    show(f"searchsorted only __lt__, int keys {side}", lambda: np.searchsorted(obj(Lt(1), Lt(2), Lt(3)), obj(2, 0), side=side))
    show(f"searchsorted only __lt__, int a {side}", lambda: np.searchsorted(obj(1, 2, 3), obj(Lt(2)), side=side))
    show(f"searchsorted only __gt__/__le__ {side}", lambda: np.searchsorted(obj(GtLe(1), GtLe(2), GtLe(2), GtLe(3)), obj(GtLe(2), GtLe(0), GtLe(5), GtLe(2)), side=side))
    show(f"searchsorted only __gt__/__le__, int keys {side}", lambda: np.searchsorted(obj(GtLe(1), GtLe(2), GtLe(3)), obj(2, 4), side=side))
    show(f"searchsorted only __gt__/__le__, int a {side}", lambda: np.searchsorted(obj(1, 2, 3), obj(GtLe(2)), side=side))
