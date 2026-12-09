# lexsort: the last key primary, NaN last, -0 equal to 0, ties stable; keys as a sequence or a 2-d array; axis; errors
import numpy as np

nan, inf = np.nan, np.inf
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
r = np.lexsort(([1, 2, 3],))
print(r.dtype, r.flags.c_contiguous)
for bad in [lambda: np.lexsort(()), lambda: np.lexsort(5), lambda: np.lexsort(([1, 2], [1, 2, 3])),
            lambda: np.lexsort(([[3, 1], [2, 0]],), axis=2), lambda: np.lexsort(([1, 2],), axis=None),
            lambda: np.lexsort(([1, 2], [[1, 2]]))]:
    try:
        print(bad())
    except Exception as e:
        print(type(e).__name__, e)
