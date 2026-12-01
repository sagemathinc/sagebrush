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
