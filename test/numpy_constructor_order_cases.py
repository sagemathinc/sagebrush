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
# (#6829's review) object and str arrays, shapes as arrays and strings, bytes orders, a str subclass's own
# characters, each dimension read once and in order, and NumPy's order of checks: the shape, the dtype, the
# order, then the array (a negative or too large shape); NumPy's scalar types by their full names.
for o in ("F", b"F", b"f", b"C"):
    print(repr(o), desc(np.full((2, 3), None, order=o)), desc(np.full((2, 3), "ab", order=o)))
    print(repr(o), desc(np.zeros((2, 3), dtype=object, order=o)), desc(np.ones((2, 3), dtype="U3", order=o)))
    print(repr(o), desc(np.empty((3, 2), dtype=object, order=o)), desc(np.full((3, 2), [None, 1], order=o)))
    print(repr(o), desc(np.zeros(np.array([2, 3]), order=o)), desc(np.ones(np.array([], int), order=o)),
          desc(np.empty("", order=o), False), desc(np.full(np.array([2, 2]), 1.5, order=o)))


class Order(str):
    def upper(self):
        return "F"


class D:
    def __index__(self):
        return next(dims)


class Foo:
    pass


for make in (lambda s, **k: np.zeros(s, **k), lambda s, **k: np.ones(s, **k), lambda s, **k: np.empty(s, **k),
             lambda s, **k: np.full(s, 1, **k)):
    print(desc(make((2, 3), order=Order("C")), False))
    dims = iter((2, 3))
    print(desc(make((D(), D()), order="F"), False))
    for s, k in (((2 ** 40, 2 ** 40, -1), {"order": "F"}), (1.5, {"order": "z"}), (2, {"dtype": "wrong", "order": "z"}),
                 (None, {"order": "F"}), (-1, {"order": "z"}), ((2, 3), {"order": b"A"}), ((2, 3), {"order": b"K"}),
                 ((2, 3), {"order": b"bad"}), ((2, 3), {"order": np.int64(1)}), ((2, 3), {"order": np.float64(1)}),
                 ((2, 3), {"order": bytearray(b"F")}), ((2, 3), {"order": Foo()})):
        try:
            make(s, **k)
            print(repr(s), sorted(k), "no error")
        except Exception as e:
            print(repr(s), sorted(k), type(e).__name__, e)
try:
    np.full(2, [[1], [2, 3]], order="z")
except Exception as e:
    print(type(e).__name__, str(e)[:40])
