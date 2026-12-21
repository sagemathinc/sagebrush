# NumPy 2.5.1: NaNs sort last for real arrays, with four groups for complex.
import sys
import numpy as np

sys.tracebacklimit = 0
nan = np.nan


def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, str(e))


def related(v):
    for f in (np.sort, np.argsort, np.unique):
        show(lambda: f(v).tolist())
    show(lambda: np.isin(v, v).tolist())
    show(lambda: np.isin(v, [nan, 2.], invert=True).tolist())


for dtype in (np.float32, np.float64):
    a = np.array([1., 3., 5.], dtype=dtype)
    v = np.array([nan, 2., nan, 4., nan], dtype=dtype)
    h = np.array([1., 3., 5., nan, nan], dtype=dtype)
    related(v)
    for side in ("left", "right"):
        show(lambda: np.searchsorted(a, v, side).tolist())
        show(lambda: h.searchsorted(v, side).tolist())
        show(lambda: h.searchsorted(nan, side))
        show(lambda: h.searchsorted(np.array([np.inf, 5., -np.inf, nan]).reshape(2, 2), side).tolist())
        show(lambda: np.searchsorted(v, [nan, 4., 5.], side, sorter=[1, 3, 0, 2, 4]).tolist())
        show(lambda: np.searchsorted(h[::-1], v[::2], side, sorter=np.arange(4, -1, -1)).tolist())
    for bins in (a, h, h[::-1], v, [5., 5., 3., 1.], [nan, 1., 3.]):
        for right in (False, True):
            show(lambda: np.digitize(v, bins, right=right).tolist())

for dtype in (np.complex64, np.complex128):
    z = np.array([complex(nan, 2), complex(1, nan), complex(nan, nan), complex(-1, nan),
                  complex(nan, -2), 3+4j, 1j, complex(nan, 2), complex(nan, nan)], dtype=dtype)
    related(z)
    show(lambda: np.unique(z, equal_nan=False).tolist())
    show(lambda: [x.tolist() for x in np.unique(z, return_counts=True)])
    show(lambda: np.digitize(z, [1., 3., 5.]))
    for side in ("left", "right"):
        show(lambda: np.searchsorted(np.sort(z), z, side).tolist())
        show(lambda: z.searchsorted(z, side, sorter=np.argsort(z)).tolist())
        show(lambda: np.searchsorted(np.sort(z), [nan, 1., 3.], side).tolist())

# numpy#15499: object comparisons tie unordered pairs. A batch can differ from
# separate scalar searches because the previous result bounds the next search.
v = np.array([nan, 2., nan, 4., nan], dtype=object)
related(v)
show(lambda: np.digitize(v, v))
for a in (np.array([1., 3., 5.], dtype=object), np.array([1., 3., 5., nan, nan], dtype=object)):
    for side in ("left", "right"):
        show(lambda: np.searchsorted(a, v, side).tolist())
        show(lambda: [int(a.searchsorted(x, side)) for x in v])
        show(lambda: np.searchsorted(a[::-1], v, side, sorter=np.arange(len(a) - 1, -1, -1)).tolist())

class One:
    def __hash__(self):
        return hash(1)

    def __eq__(self, x):
        return isinstance(x, int) and x == 1


one = One()
show(lambda: np.isin(np.array([1], object), np.array([one], object)).tolist())
for invert in (False, True):
    show(lambda: np.isin(np.array([one, 1, nan], object), [one, nan], invert=invert).tolist())
    show(lambda: np.isin([{"x": 1}], [{"x": 1}], invert=invert).tolist())

# Combine kind validation with object comparisons and the numeric stable sort.
class Both(One):
    def __ne__(self, x):
        return True


objects = np.array([[Both(), nan], [1, {"x": 1}]], object)
tests = np.array([1, nan, {"x": 1}], object)
for invert in (False, True):
    show(lambda: np.isin(objects, tests, kind="sort", invert=invert).tolist())
    show(lambda: np.isin([nan, 4., 3., nan], [nan, 4.] * 20, kind="sort", invert=invert).tolist())
show(lambda: np.isin(objects, tests, kind="table"))

for side in ("left", "right"):
    show(lambda: np.searchsorted([], "x", side))
    show(lambda: np.searchsorted(["1.0", "nan"], nan, side))
    show(lambda: np.searchsorted([1, 3], ["1"], side).tolist())
    show(lambda: np.searchsorted(np.array([], object), [1j], side).tolist())
    floats = np.array([1.3, nan], np.float32)
    show(lambda: np.searchsorted(["1.3", "nan"], floats, side).tolist())
    show(lambda: np.searchsorted(floats, ["1.3", "nan"], side, sorter=[0, 1]).tolist())

show(lambda: np.digitize(["1"], []).tolist())
show(lambda: np.digitize(["1"], [1, 2]).tolist())
# The bins are monotone numerically, but "100" sorts before "90".
# The second insertion point depends on the first search's lower bound.
bins = np.arange(0, 101, 10)
for scores, right in ((["79", "80"], False), (["80", "81"], True)):
    show(lambda: np.digitize(scores, bins, right=right).tolist())
    show(lambda: np.digitize(scores, bins[::-1], right=right).tolist())
    side = "left" if right else "right"
    show(lambda: np.searchsorted(bins[::-1], scores, side, sorter=np.arange(10, -1, -1)).tolist())

for bins in (["1", "2"], [[1], [2], [1]], [["1"]], 1):
    show(lambda: np.digitize([nan], bins).tolist())

# No NaT support in Sagebrush. Check the exact refusal at construction
# independently of NumPy's search positions.
for dtype in ("datetime64[D]", "timedelta64[D]"):
    if sys.implementation.name == "pyjs":
        for data in ([1, 3, "NaT"], ["NaT"]):
            try:
                np.array(data, dtype=dtype)
            except NotImplementedError as e:
                assert str(e) == f"dtype '{dtype}': datetime64 and timedelta64 are not supported by sagebrush's numpy yet"
            else:
                raise AssertionError("expected unsupported datetime dtype")
    else:
        a = np.array([1, 3, "NaT"], dtype=dtype)
        v = np.array(["NaT"], dtype=dtype)
        assert np.searchsorted(a, v, "left").tolist() == [2]
        assert np.searchsorted(a, v, "right").tolist() == [3]
        a = np.array([1, 3, 5, "NaT", "NaT"], dtype=dtype)
        v = np.array(["NaT", 2, "NaT", 4, "NaT"], dtype=dtype)
        assert a.dtype.kind in "Mm" and v.dtype == a.dtype
        assert a.searchsorted(v, "left").tolist() == [3, 1, 3, 2, 3]
        assert a.searchsorted(v, "right").tolist() == [5, 1, 5, 2, 5]
    print(dtype, "NaT outcome as recorded")
