# np.zeros, ones, empty and full with order: dtype, shape, strides, flags and values, and
# NumPy's errors for an order these constructors don't take (test/numpy-constructor-order.test.ts).
import itertools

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
# (#6829's review, round 2) a str or bytes subclass's own characters, not its __str__ or decode; the dtype read
# once; the fill read before the shape when it gives the dtype; fills that broadcast, in F order.
S = type("S", (str,), {"__str__": lambda self: "F"})
B = type("B", (bytes,), {"decode": lambda self, *a: "F"})
for make in (np.zeros, np.ones, np.empty, lambda s, **k: np.full(s, 2, **k)):
    print(desc(make((2, 3), order=S("C")), False), desc(make((2, 3), order=B(b"C")), False))
    dtypes = iter((np.dtype("int32"), np.dtype("float64")))
    Dt = type("Dt", (), {"dtype": property(lambda self: next(dtypes))})
    print(desc(make((2, 3), dtype=Dt(), order="F"), False))
for o in ("C", "F"):
    try:
        np.full(1.5, [[1], [2, 3]], order=o)
    except Exception as e:
        print(o, type(e).__name__, str(e)[:40])
for s, v in (((4, 3), np.arange(3.0)), ((2, 3, 4), np.arange(12).reshape(3, 4)), ((2, 3, 4), [[1], [2], [3]]),
             ((2, 3), [[5, 6, 7]]), ((3, 2), [1.5, 2])):
    for dt in (None, "i4", "U3", object):
        print(s, dt, desc(np.full(s, v, dtype=dt, order="F")))
# (#6829's tests hold) an empty array is a fresh one with all-zero strides in any order, as NumPy's: the witness,
# np.empty((2, 0, 3), order='F'), then each constructor over empty shapes of 1 to 4 dimensions, C and F.
print(np.empty((2, 0, 3), order="F").strides)
for make in (np.zeros, lambda s, **k: np.ones(s, dtype="i4", **k), np.empty, lambda s, **k: np.full(s, 7, **k),
             lambda s, **k: np.full(s, np.arange(s[-1], dtype="i2"), **k)):
    for s in ((0,), (3, 0), (0, 3), (2, 0, 3), (2, 3, 0), (2, 0, 3, 4), (1, 2, 0, 1)):
        print(s, [desc(make(s, order=o)) for o in ("C", "F")])
# (#6829's review, round 3) with no dtype, full takes the fill's own dtype, as NumPy's array(fill_value).dtype: a
# U5 fill keeps its width, an object array stays object. Then each dtype kind's fill as a Python scalar, a 0-d and
# a 1-d array, C and F order, and an assignment that a narrower or other dtype would truncate, cast or refuse.
# (bytes, datetime64, timedelta64 and structured dtypes, S, M, m and V, are not in Sagebrush yet.)
a = np.full(2, np.array("", dtype="U5"))
a[0] = "apple"
print(desc(a))
for o in ("C", "F"):
    a = np.full((2, 2), np.array([1, 2], dtype=object), order=o)
    a[0, 0] = 1.5
    print(o, desc(a))
for kind, py, dt, item, after in (("b", True, np.bool_, False, 2), ("i", 7, np.int8, 3, 127), ("i", -7, "i4", 3, 2 ** 31 - 1),
                                  ("u", None, np.uint16, 3, 65535), ("f", 1.5, np.float32, 2.25, 1.1),
                                  ("c", 1 + 2j, np.complex64, 3j, 0.1 + 0.2j), ("U", "ab", "U3", "xyz", "abcdefgh"),
                                  ("O", None, object, 1, 1.5)):
    fills = [("0d", np.array(item, dtype=dt)), ("1d", np.array([item, item], dtype=dt))]
    for name, v in [("py", py)] + fills if py is not None or kind == "O" else fills:
        for o in ("C", "F"):
            try:
                a = np.full((2, 2), v, order=o)
                d = desc(a)
                a[0, 0] = after
                print(kind, name, o, d, a.dtype, a.tolist())
            except Exception as e:
                print(kind, name, o, type(e).__name__, e)
# (#6829's review, round 4) an F-order full is the C one laid out in F order, its items as they are: a mixed
# object fill keeps its str and its int (NumPy's a[0, 1] * 2 is 4, not '22'). Then a sweep of fills, shapes,
# orders and dtypes: each item's repr, type, double and self-equality, or the error's type. (Casting object,
# None or bytes items to float64 or U5 is not all in Sagebrush yet; those pairs are left out.)
v = np.array(["x", 2], dtype=object)
for o in ("C", "F"):
    a = np.full((2, 2), v, order=o)
    print(o, desc(a), a[0, 1] * 2)
    a[0, 1] = 2
    print(o, a[0, 1] == a[1, 1], type(a[1, 1]).__name__)


def items(*xs):
    a = np.empty(len(xs), dtype=object)
    for i, x in enumerate(xs):
        a[i] = x
    return a


def item(x):
    a = np.empty((), dtype=object)
    a[()] = x
    return a


def show(x):
    try:
        d = repr(x * 2)
    except Exception as e:
        d = "ERR " + type(e).__name__
    return (repr(x), type(x).__name__, d, repr(x == x))


ALL, O = (None, object, np.float64, "U5"), (None, object)
for fill, dts in ((lambda: np.array(["x", 2], dtype=object), ALL), (lambda: np.array([None, 1.5], dtype=object), O + (float,)),
                  (lambda: np.array([1, "a", None], dtype=object), O), (lambda: items([1], 2), ALL),
                  (lambda: np.array([1 + 2j, "s"], dtype=object), O + ("U5",)), (lambda: items([1, 2], [3]), ALL),
                  (lambda: items([1, 2], [3], []), O), (lambda: item([1, 2]), O), (lambda: np.array(5, dtype=object), O),
                  (lambda: ["x", 2], ALL), (lambda: [1.5, 2, 3], ALL), (lambda: np.array([5], dtype=object), ALL),
                  (lambda: np.array([["x"], [2]], dtype=object), ALL), (lambda: np.array([[1], [2]]), ALL),
                  (lambda: np.array("ab", dtype="U5"), O + ("U5",)), (lambda: np.array([1 + 2j, 0, 1j], dtype="c8"), ALL),
                  (lambda: None, O + (float,)), (lambda: "ab", O + ("U5",)), (lambda: np.array(True), ALL)):
    for s in ((), (3,), (2, 2), (2, 0, 3), (2, 2, 2)):
        for dt in dts:
            row = []
            for o in ("C", "F"):
                try:
                    a = np.full(s, fill(), dtype=dt, order=o)
                    row.append((str(a.dtype), a.shape, a.strides, a.flags.f_contiguous,
                                [show(a[i]) for i in itertools.product(*map(range, a.shape))]))
                except Exception as e:
                    row.append("ERR " + type(e).__name__)
            print(s, dt, row)
