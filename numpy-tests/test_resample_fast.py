import numpy as np

# The small calls of a resampling loop, each on its fast path and its edges: np.median of a whole array (odd and
# even lengths, ints, floats, zeros of either sign, NaN, strided and 2-D input, empty), an integer-array gather from
# a 1-D array (negative and out-of-range indices, index dtypes, strided indices and data, float32 bits, a 2-D index),
# a float store a[i] = x (negative and out-of-range i, Python and NumPy values), and randint with Python ints


def show(f):
    try:
        r = f()
        print(repr(r), getattr(r, "dtype", type(r).__name__))
    except Exception as e:
        print(type(e).__name__, e)


x = np.array([3.5, -1.0, 2.25, 8.0, 0.5])
for v in (x, x[:4], np.array([7]), np.array([4, 1, 3, 2]), np.array([5, 9, 1], dtype=np.int32),
          np.array([1, 2], dtype=np.uint8), np.array([0.0, -0.0, 1.0]), np.array([-0.0, 0.0]), np.array([-1.0, 0.0, 1.0]),
          np.array([1.0, np.nan, 2.0]), x[::2], x[::-1], np.arange(12.0).reshape(3, 4), np.arange(12.0).reshape(3, 4).T,
          np.array([1e308, 1e308]), np.array([True, False, True]), np.array([2.5, 1.5], dtype=np.float32),
          np.array([], dtype=float), np.array([2**52 + 1, 2**52 + 3])):
    show(lambda: np.median(v))
show(lambda: np.median([3, 1, 2]))
show(lambda: np.median(x, axis=0))
show(lambda: np.median(x, keepdims=True))
p = np.arange(10.0) * 1.5
for idx in (np.array([0, 9, -1, -10, 3]), np.array([2, 2], dtype=np.int32), np.array([1, 0], dtype=np.uint8),
            np.array([[1, 2], [3, 4]]), np.array([0, 1, 2, 3, 4, 5])[::2], np.array([10]), np.array([-11]),
            np.array([], dtype=int)):
    show(lambda: p[idx])
show(lambda: p[::3][np.array([0, 3, -1])])
f32 = np.array([1.5, -2.0, 3.25], dtype=np.float32)
show(lambda: f32[np.array([2, 0])])
show(lambda: np.array([1 + 2j, 3j])[np.array([1, 0])])
show(lambda: np.array([[1, 2], [3, 4]])[np.array([1, 0])])
a = np.zeros(4)
for k, v in ((0, 1.5), (-1, 2.0), (2, 7), (1, np.float64(0.25)), (4, 1.0), (-5, 1.0), (3, True)):
    try:
        a[k] = v
        print(k, a.tolist())
    except Exception as e:
        print(k, type(e).__name__, e)
np.random.seed(3)
r1 = np.random.randint(0, 50, 8)
np.random.seed(3)
r2 = np.random.randint(np.int64(0), 50, size=(8,))
print(r1.tolist() == r2.tolist(), r1.dtype)
show(lambda: np.random.randint(5, 5, 3))
show(lambda: np.random.randint(0, 5, -1))
show(lambda: np.random.randint(0, 5, 0))
