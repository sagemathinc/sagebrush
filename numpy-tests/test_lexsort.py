# lexsort: the last key primary, NaN last, -0 equal to 0, ties stable; keys as a sequence or a 2-d array; axis; errors
import numpy as np

nan, inf = np.nan, np.inf
# The default float argsort can permute equal keys. Stable argsort and
# lexsort must preserve their original order, including on a strided axis.
for dtype in (np.float32, np.float64):
    keys = np.array([[0, 2, 2, 3, 4, 1], [2, 2, 1, 1, 1, 0]], dtype=dtype).T
    print(np.argsort(keys, axis=0), np.argsort(keys, axis=0, stable=True), np.lexsort((keys,), axis=0))
ties = [0., 2., 2., 3., 4., 1.]
for kind in ("STABLE", "MergeSort", "s", b"stable", b"M", "q"):
    order = np.argsort(ties, kind=kind)
    print(kind, order.dtype, order.tolist(), np.array(ties).argsort(kind=kind).tolist())
print(np.argsort([1., nan, 0., 0.]), np.argsort([inf, inf, 0., 0.]))
print(np.argsort(np.arange(256.) % 5).tolist())
print(np.lexsort(([2, 0, 1, 1, -1, 1], [0, nan, 0, -0.0, nan, 0])))
print(np.lexsort(([0.0, -0.0, 0.0, -0.0],)))
print(np.lexsort(([3, 1, 2, 0], [inf, -inf, nan, inf])))
print(np.lexsort(([1, 1, 1], [nan, nan, nan])))
print(np.lexsort(([5, 4, 3, 2, 1], [1, 1, 0, 0, 1], ["b", "a", "b", "a", "a"])))
print(np.lexsort(np.array([[3, 1, 2], [1, 1, 0]])))
print(np.lexsort(([[3, 1], [2, 0]], [[1, 1], [0, 0]]), axis=0))
print(np.lexsort(([[3, 1, 2], [2, 0, 0]], [[1, 1, 0], [0, 0, 0]]), axis=1))
print(np.lexsort(([[3, 1, 2], [2, 0, 0]],), axis=-2))
k = np.arange(24.0).reshape(2, 3, 4) % 5
print(np.lexsort((k, -k % 3), axis=1))
print(np.lexsort(([1 + 2j, 1 + 1j, complex(nan, 0), 1 + 1j],)))
print(np.lexsort(([True, False, True], [1, 1, 0])))
print(np.lexsort((np.array([], float),)), np.lexsort(([5],)), np.lexsort([5]))
class Keys:
    def __init__(self, values):
        self.values = values

    def __len__(self):
        return len(self.values)

    def __getitem__(self, i):
        return self.values[i]


print(np.lexsort(Keys(([2, 1], [1, 0]))), np.lexsort(range(3)), np.lexsort("ab"))
for a in (-2, -1, 0, 1):
    try:
        print(np.lexsort([5], axis=a))
    except Exception as e:
        print(type(e).__name__, e)
r = np.lexsort(([1, 2, 3],))
print(r.dtype, r.flags.c_contiguous)
for bad in [lambda: np.lexsort(()), lambda: np.lexsort(5), lambda: np.lexsort(([1, 2], [1, 2, 3])),
            lambda: np.lexsort(([[3, 1], [2, 0]],), axis=2), lambda: np.lexsort(([1, 2],), axis=None),
            lambda: np.lexsort(([1, 2], [[1, 2]])), lambda: np.lexsort({0: [1, 2]}),
            lambda: np.lexsort(x for x in [[1, 2]]), lambda: np.lexsort(np.array(5))]:
    try:
        print(bad())
    except Exception as e:
        print(type(e).__name__, e)
import types
# an object array's items as keys, a fresh owning result, a mapping refused, keys with no elements

a = np.empty(1, dtype=object); a[0] = [3, 1, 2]
print(np.lexsort(a))
r = np.lexsort(([3, 1, 2],)); print(r.flags.owndata, r.base is None, r.flags.c_contiguous)
r2 = np.lexsort(np.arange(12).reshape(2, 2, 3) % 5, axis=0); print(r2, r2.flags.owndata, r2.base is None)
try:
    print(np.lexsort(types.MappingProxyType({0: [3, 1, 2]})))
except TypeError as e:
    print("TypeError", e)
e = np.lexsort((np.empty((0, 2**20 + 1), dtype="uint8"),), axis=0); print(e.shape, e.dtype)
e = np.lexsort((np.empty((3, 0)),), axis=0); print(e.shape, e.dtype)
