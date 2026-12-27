# Data read once, in NumPy's order: sequences of any class (one that is also a number, a list with an __iter__ of its
# own, one shared in the data), numbers that convert themselves, the errors of __array__, np.array's ndmax=, np.full's
# conversions, np.vectorize's outputs and the order it visits broadcast arguments in
import array, warnings
from collections import deque
import numpy as np

n = 0


def tick():
    global n
    n += 1
    return n


def show(name, f):
    # (the result and how often the objects were asked)
    global n
    n = 0
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        try:
            r = f()
            r = (str(r.dtype), r.shape, r.tolist()) if isinstance(r, np.ndarray) else r
        except Exception as e:
            r = f"{type(e).__name__}: {e}"
    print(name, "|", r, "|", n, [w.category.__name__ for w in seen if w.category is not DeprecationWarning])


def put(a, key, v):
    a[key] = v
    return a


def flat(a, key, v):
    a.flat[key] = v
    return a


def did(a, f):
    f(a)
    return a


class Seq:
    def __init__(self, *v): self.v = v
    def __len__(self): return len(self.v)
    def __getitem__(self, i):
        tick()
        return self.v[i]
    def __repr__(self): return "Seq"
class Count(Seq):
    def __getitem__(self, i): return tick() if i < len(self.v) else ()[i]
class Quantity(Seq):
    def __float__(self): return 5.5
class Whole(Quantity):
    def __int__(self): return 4
class Index(Seq):
    def __index__(self): return 6
class Cplx(Quantity):
    def __complex__(self): return 4j
class NoLen(Seq):
    def __len__(self): raise TypeError("no length")
class Unread(Seq):
    def __getitem__(self, i): raise RuntimeError("read")
class Value:
    def __float__(self): return float(tick())
    def __int__(self): return tick()
    def __complex__(self): return complex(tick())
class Items(list):
    def __iter__(self): return iter([7, 8])
class TupleItems(tuple):
    def __iter__(self): return iter([7, 8])
class Length(list):
    def __len__(self): return 1
class Int(int):
    def __int__(self): return 2
    def __float__(self): return 6.5
    def __complex__(self): return 4j
class IntFloat(int):
    def __float__(self): return 6.5
class Float(float):
    def __int__(self): return 2
    def __float__(self): return 6.5
    def __complex__(self): return 4j
class Refuses:
    def __array__(self, dtype=None, copy=None): raise NotImplementedError("cannot")
    def to_numpy(self): return np.array([1, 2])
class Bad:
    def __array__(self, dtype=None, copy=None): raise ValueError("bad")
    def __repr__(self): return "Bad"


KINDS = ("f8", "f4", "i8", "i1", "u1", "c16", "?")

for K in (Quantity, Whole, Index, Cplx, Seq):
    for items in ((9,), (8, 9)):
        for d in KINDS:
            m = (K.__name__, len(items), d)
            show((*m, "a[i]"), lambda: put(np.zeros(2, d), 1, K(*items)))
            show((*m, "a[i, j]"), lambda: put(np.zeros((2, 2), d), (1, 0), K(*items)))
            show((*m, "flat"), lambda: flat(np.zeros((2, 2), d), 1, K(*items)))
            show((*m, "fill"), lambda: did(np.zeros(2, d), lambda a: a.fill(K(*items))))
            show((*m, "a[:]"), lambda: put(np.zeros(2, d), slice(None), K(*items)))
            show((*m, "array"), lambda: np.array([K(*items)], d))

for d in (None, *KINDS, "O", "U3"):
    show((d, "shared"), lambda: (lambda r: np.array([r, r], d))([Count(0)]))
    show((d, "shared twice"), lambda: (lambda r: (lambda q: np.array([q, q], d))([r, r]))([Count(0)]))
    show((d, "full"), lambda: np.full((1, 1), [Count(0)], d))
    show((d, "slice"), lambda: put(np.zeros((1, 1), d), slice(None), [Count(0)]))
    if d != "O":
        show((d, "ragged"), lambda: np.array([Count(0), [1, 2]], d))
        show((d, "ragged after a scalar"), lambda: np.array([1, Count(0)], d))
show("no length", lambda: np.array([NoLen(1), 2]))
show("no length in a float array", lambda: put(np.zeros(2), slice(None), [NoLen(1), 2]))
show("no length twice", lambda: [np.array([[Seq(1)], [NoLen(2)]], object).shape, np.array([Seq(NoLen(2))]).shape])
show("object diagonal", lambda: did(np.zeros((2, 2), object), lambda a: np.fill_diagonal(a, [[1, 2], 3])))

for d in KINDS:
    show((d, "full list"), lambda: np.full(2, [Value()], d))
    show((d, "full pair"), lambda: np.full((2, 2), [Value(), 1], d))
    show((d, "full in F order"), lambda: np.full((2, 2), [Value(), 1], d, "F"))
    show((d, "full sequence"), lambda: np.full((2, 2), Seq(Value(), 7), d))
    show((d, "full object array"), lambda: np.full(2, np.array([Value()]), d))
    show((d, "full scalar"), lambda: np.full(2, Value(), d))
    show((d, "slice"), lambda: put(np.zeros(2, d), slice(None), [Value()]))
    show((d, "indices"), lambda: put(np.zeros(2, d), [0, 1], [Value()]))
    show((d, "row"), lambda: put(np.zeros((2, 2), d), slice(None), [Value(), Value()]))

for K in (Items, TupleItems, Length):
    for d in (None, float, object):
        show((K.__name__, d), lambda: np.array(K([1, 2]), d))
    show((K.__name__, "nested"), lambda: np.array([K([1, 2]), [3, 4]]))
    show((K.__name__, "diagonal"), lambda: did(np.zeros((2, 2), int), lambda a: np.fill_diagonal(a, K([1, 2]))))
    show((K.__name__, "slice"), lambda: put(np.zeros(2), slice(None), K([1, 2])))
    show((K.__name__, "full"), lambda: np.full(2, K([1, 2])))
    show((K.__name__, "text"), lambda: np.array(K("ab")))

for K in (Int, IntFloat, Float):
    for d in (None, *KINDS, "O"):
        m = (K.__name__, d)
        show((*m, "array"), lambda: np.array([K(9)], d))
        show((*m, "0-d"), lambda: np.array(K(9), d))
        show((*m, "a[i]"), lambda: put(np.zeros(1, d), 0, K(9)))
        show((*m, "slice"), lambda: put(np.zeros(1, d), slice(None), [K(9)]))
        show((*m, "full"), lambda: np.full(1, K(9), d))
        show((*m, "fill"), lambda: did(np.zeros(1, d), lambda a: a.fill(K(9))))
        show((*m, "diagonal"), lambda: did(np.zeros((2, 2), d), lambda a: np.fill_diagonal(a, K(9))))

show("ndmax reads no deeper", lambda: np.array([Unread(1)], ndmax=1))
show("ndmax=0", lambda: np.array(Unread(1), ndmax=0))
show("ndmax object", lambda: np.array([Unread(1)], object, ndmax=1).shape)
for d in (None, object):
    show(("ndmax buffer", d), lambda: np.array(array.array("i", [1, 2]), d, ndmax=0))
    show(("ndmax bytearray", d), lambda: np.array(bytearray(b"ab"), d, ndmax=0))
    show(("ndmax array", d), lambda: np.array(np.arange(3), d, ndmax=0))
show("ndmax ragged", lambda: np.array([[1], [2, 3]], ndmax=2))

for data in ([array.array("u")], [array.array("u")] * 2, [[array.array("u")]], [array.array("u"), []], [[], array.array("u")]):
    for d in (None, float, object):
        show(("empty characters", len(data), d), lambda: np.array(data, d))

show("own refusal", lambda: np.array([Refuses()], object))
show("own refusal, vectorize", lambda: np.vectorize(lambda x: x, otypes="O")([Refuses()]))
for data in ([1, Bad()], [Bad(), 1], [[1, 2], Bad()], ["a", Bad()]):
    show("bad array", lambda: np.array(data, object))
show("bad array deeper", lambda: np.array([1, [Bad()]], object))
show("bad array in a slice", lambda: put(np.zeros(2, object), slice(None), [1, Bad()]))
show("bad array on a diagonal", lambda: did(np.zeros((2, 2), object), lambda a: np.fill_diagonal(a, [1, Bad()])))

for v in (np.int64(300), np.int64(-1), np.uint8(200), np.float64(300.7), np.float32(2.5), -1, "300", None, [1, 2], range(2), bytearray(b"ab"),
          np.arange(2), np.arange(1), 2 + 1j, np.complex64(2 + 1j), np.bool_(True), b"x", Quantity(1, 2)):
    for o in "BbildfDUO?":
        show(("vectorize", type(v).__name__, o), lambda: np.vectorize(lambda x: v, otypes=o)([1, 2]) if o != "O" or type(v) is not Quantity else None)
for o in "dfU":
    show(("vectorize deque", o), lambda: np.vectorize(lambda x: deque([1, 2]), otypes=o)([1, 2]))
    show(("vectorize array.array", o), lambda: np.vectorize(lambda x: array.array("i", [1, 2]), otypes=o)([1, 2]))

for a in ((1, np.complex64(3 + 2j), 1), (np.complex64(1 + 1j), 4), (1, 3 + 2j, 1), (np.complex128(3),), (0, 3, np.complex64(1))):
    show(("arange", a), lambda: np.arange(*a, dtype=object))

x, y = np.arange(4).reshape(2, 2), np.arange(24).reshape(2, 3, 4)
wide = np.broadcast_to
for args in ((x.T, wide(x[:, :1], x.shape)), (wide(np.arange(3), (2, 3)),), (wide(np.arange(3)[:, None], (3, 2)),), (wide(y[0], (2, 3, 4)),),
             (wide(y[0].T, (5, 4, 3)),), (wide(y[0].T, (2, 4, 3)), wide(np.arange(3), (2, 4, 3))), (wide(5, (2, 3)),),
             (wide(np.arange(2)[:, None], (2, 3)), np.arange(6).reshape(3, 2).T), (wide(x.astype(object).T, (3, 2, 2)),),
             (y.T, y.astype(object).T), (y[:, :, ::-1], wide(y[0], (2, 3, 4))), (y.transpose(1, 0, 2),), (y[::-1].T,)):
    show("order", lambda: (lambda r: (r.tolist(), r.strides))(np.vectorize(lambda *v: tick(), otypes="i")(*args)))
show("order, broadcast here", lambda: np.vectorize(lambda *v: tick(), otypes="i")(y[0].T, np.arange(3)))
print(np.eye(5, 3, k=4, order="F").tolist())
for d in (object, "O", "object", np.object_, np.dtype(object)):
    show(("arange", str(d)), lambda: [(np.arange(*a, dtype=d).tolist(), np.arange(*a, dtype=d).dtype) for a in ((3,), (1, 4), (1, 9, 3), (0.5, 3))])
show("eye beyond", lambda: [np.eye(5, 3, k=k, order="F").tolist() for k in (3, 4, -5)])


class Big(int):
    pass


for v in (Big(2 ** 70), Big(-2 ** 70), Big(2 ** 63), Big(300), Big(-1)):
    for t in ("i1", "u1", "i4", "i8", "f4", "c16", "?", object) + (("u8",) if v != -1 else ()):
        show(("full of an int subclass", int(v), str(t)), lambda: np.full(2, v, t).tolist())
        show(("full of one", int(v), str(t)), lambda: np.full((), v, t).tolist())
        show(("full, empty", int(v), str(t)), lambda: np.full((0, 2), v, t).shape)
        show(("full_like", int(v), str(t)), lambda: np.full_like([1, 2], v, dtype=t).tolist())


class Endless:
    # (its len() ends in a RecursionError, which NumPy lets through; any other error makes it one object)
    def __init__(self, error):
        self.error = error

    def __len__(self):
        raise self.error("len")

    def __getitem__(self, i):
        raise IndexError(i)


for e in (RecursionError, MemoryError, ValueError, KeyError):
    show(("len", e.__name__), lambda: np.array(Endless(e), object).shape)
    show(("len in a list", e.__name__), lambda: np.array([Endless(e)], object).shape)
    show(("len in an assignment", e.__name__), lambda: np.zeros(2).__setitem__(slice(None), [1, Endless(e)]))
    if e in (RecursionError, MemoryError):
        show(("len as an operand", e.__name__), lambda: np.arange(2) + [1, Endless(e)])
    show(("len as an item", e.__name__), lambda: np.zeros(2, object).__setitem__(slice(None), [1, Endless(e)]))

for t in ("f4", "f8", "c16", "?"):
    for v in (Big(2 ** 53 + 1), Big(-2 ** 62 - 5), Big(2 ** 63 - 1)):
        show(("full past 2**53", int(v), t), lambda: (np.full(2, v, t).tolist(), np.full_like([1, 2], v, dtype=t).tolist()))
for t in ("O", "U20", "U5", "i4", "u1", ">i4"):
    for v in (Big(2 ** 53 + 1), Big(-2 ** 62 - 5), Big(2 ** 63 - 1)):
        show(("full past 2**53, exact", int(v), t), lambda: (np.full(2, v, t).tolist(), np.full((), v, t).tolist(), np.full(0, v, t).shape))


class Objects:
    def __init__(self, *items):
        self.items = items

    def __array__(self, dtype=None, copy=None):
        tick()
        return np.array(self.items, object)


for t in ("i8", "u8"):
    show(("objects from __array__", t), lambda: put(np.zeros(2, t), slice(None), Objects(1, 2)).tolist())
    show(("one object from __array__", t), lambda: put(np.zeros((2, 2), t), 1, Objects(3, 4)).tolist())
for t in ("i8", "u8", "i4", "f8"):
    # (text below the first level, and in arrays)
    show(("text deeper", t), lambda: put(np.zeros((2, 2), t), slice(None), [[1, 2], [3, "4"]]).tolist())
    show(("text in arrays", t), lambda: put(np.zeros(2, t), slice(None), [np.array("1"), np.array("2")]).tolist())
for v in ([[1, [2, 3]], [4, [5, 6]]], [deque([1, 2]), [3, 4]], [Objects(1, 2), [3, 4]], [[1, 2], 3]):
    for depth in (0, 1, 2, 3):
        show(("ndmax", depth, len(str(v)) if "Objects" not in str(v) else "objects"), lambda: (lambda a: (a.shape, a.dtype))(np.array(v, object, ndmax=depth)))

class Holds:
    def __init__(self, a):
        self.a = a
    def __array__(self, dtype=None, copy=None):
        return self.a


# (an __array__ that gives a numpy.matrix, an array)
for m in (np.matrix([[1, 2]]), np.matrix([[1.5, 2], [3, 4]])):
    for d in (None, object, "i4"):
        show(("a matrix from __array__", m.shape, d), lambda: np.array(Holds(m), d))
        show(("in a list", m.shape, d), lambda: np.asarray([Holds(m), Holds(m)], d))
        show(("ndmax", m.shape, d), lambda: np.array(Holds(m), d, ndmax=2))
    show(("assigned", m.shape), lambda: put(np.zeros((2, 2)), slice(None), Holds(m)))
    show(("ndmax=1", m.shape), lambda: np.array(m, ndmax=1))
    show(("subok, ndmax=2", m.shape), lambda: type(np.array(m, subok=True, ndmax=2)).__name__)
    show(("like=", m.shape), lambda: np.array([m, m], like=np.arange(2)))
