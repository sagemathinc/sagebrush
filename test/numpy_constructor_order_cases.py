# np.zeros, ones, empty and full with order: dtype, shape, strides, flags and values, and
# NumPy's errors for an order these constructors don't take (test/numpy-constructor-order.test.ts).
import numpy as np


def desc(a, values=True):
    f = a.flags
    d = (str(a.dtype), a.shape, a.strides, f.c_contiguous, f.f_contiguous, f.owndata)
    return d + (a.tolist(),) if values else d


for o in ("C", "F", "c", "f", None):
    print(repr(o), desc(np.zeros((2, 3), order=o)))
    print(repr(o), desc(np.ones((2, 3, 4), dtype=int, order=o)))
    print(repr(o), desc(np.empty((2, 3), order=o), False))
    print(repr(o), desc(np.full((2, 3), 7, order=o)))
    print(repr(o), desc(np.full((3, 2), [1, 2], order=o)))
print(desc(np.zeros(3, order="F")), desc(np.zeros((), order="F")), desc(np.ones([4, 2], "i4", "F")))
a = np.zeros((2, 3), order="F")
a[1, 2] = 5
print(a.tolist(), desc(a.T, False), a.tobytes(order="A").hex())
for make in (lambda o: np.zeros(2, order=o), lambda o: np.ones(2, order=o),
             lambda o: np.empty(2, order=o), lambda o: np.full(2, 1, order=o)):
    for o in ("A", "K", "k", "X", "", "Fortran", 1):
        try:
            make(o)
            print(repr(o), "no error")
        except Exception as e:
            print(repr(o), type(e).__name__, e)
