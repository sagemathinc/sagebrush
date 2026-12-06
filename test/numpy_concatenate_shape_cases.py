# np.concatenate's shape checks as NumPy's: each array against the first, its
# number of dimensions and then every dimension but the axis, in NumPy's words
# with the index of the array that differs (test/numpy-concatenate-shape.test.ts).
import numpy as np


def show(label, f):
    try:
        a = f()
    except Exception as e:
        print(label, "ERR", type(e).__name__, e)
        return
    print(label, str(a.dtype), a.shape, a.tolist())


z = np.zeros
CASES = [
    ("column against row", ([[1], [2]], [[3, 4]]), 0),
    ("1-D against 2-D", ([1, 2], [[3]]), 0),
    ("2-D against 1-D", ([[3]], [1, 2]), 0),
    ("wider second", ([[1, 2]], [[3, 4, 5]]), 0),
    ("taller second, axis 1", ([[1, 2]], [[3], [4]]), 1),
    ("3-D middle", (z((2, 3, 4)), z((2, 5, 4))), 0),
    ("3-D last", (z((2, 3, 4)), z((2, 3, 5))), 1),
    ("3-D first, axis -1", (z((2, 3, 4)), z((3, 3, 4))), -1),
    ("third array differs", (z((2, 3)), z((1, 3)), z((1, 4))), 0),
    ("third array's dimensions", (z((2, 3)), z((1, 3)), z((3,))), 0),
    ("two dimensions differ", (z((2, 3, 4)), z((2, 5, 6))), 0),
    ("matching along axis 0", ([[1, 2]], [[3, 4], [5, 6]]), 0),
    ("matching along axis 1", ([[1], [2]], [[3, 4], [5, 6]]), 1),
    ("empty against filled", (z((0, 3)), z((2, 3))), 0),
    ("empty width differs", (z((0, 3)), z((2, 2))), 0),
]
for label, arrays, axis in CASES:
    show(label, lambda: np.concatenate(arrays, axis=axis))
# the same checks for string and object arrays (their own concatenation paths)
for d in ("U1", "object"):
    show(d + " wider first", lambda: np.concatenate((np.array([[1, 2]], dtype=d), np.array([[3]], dtype=d))))
    show(d + " wider second", lambda: np.concatenate((np.array([[3]], dtype=d), np.array([[1, 2]], dtype=d))))
    show(d + " third array's dimensions", lambda: np.concatenate((np.array([[1]], dtype=d), np.array([[2]], dtype=d), np.array([3], dtype=d))))
    show(d + " matching", lambda: np.concatenate((np.array([[1, 2]], dtype=d), np.array([[3, 4]], dtype=d))))
