# NumPy's __array__ protocol: an object with an __array__ method stands for
# the array it returns, in np.array/np.asarray, nested in lists, as a
# ufunc operand and on either side of an ndarray operator.  Every printed
# line is one t() case (a repr's newlines escaped), and each case builds its
# own objects.
import sys
import numpy as np

sys.tracebacklimit = 0


def t(label, f):
    try:
        r = f()
        print(label, repr(r).replace("\n", "\\n"), getattr(r, "dtype", ""))
    except Exception as e:
        print(label, type(e).__name__ + ":", e)


class A:
    """__array__ with NumPy 2's dtype and copy parameters"""

    def __array__(self, dtype=None, copy=None):
        return np.array([1.0, 2.0])


class B:
    """__array__ that returns a list, not an array"""

    def __array__(self, dtype=None, copy=None):
        return [1, 2]


class C:
    """__array__ with no parameters"""

    def __array__(self):
        return np.arange(3)


t("asarray", lambda: np.asarray(A()))
t("array", lambda: np.array(A()))
t("asarray dtype", lambda: np.asarray(A(), dtype=int))
t("array dtype float32", lambda: np.array(A(), dtype=np.float32))
t("list of", lambda: np.array([A(), A()]))
t("nested", lambda: np.array([[A()], [A()]]))
t("mixed list", lambda: np.array([A(), [3.0, 4.0]]))
t("tuple of", lambda: np.array((A(), A())))
t("not an array", lambda: np.asarray(B()))
t("no parameters", lambda: np.asarray(C()))
t("ufunc add", lambda: np.add(A(), 1))
t("ufunc sqrt", lambda: np.sqrt(A()))
t("sum", lambda: np.sum(A()))
t("mean", lambda: np.mean(A()))
t("concatenate", lambda: np.concatenate([A(), A()]))
t("ndarray + obj", lambda: np.arange(2.0) + A())
t("obj + ndarray", lambda: A() + np.arange(2.0))
t("ndarray += obj", lambda: (lambda a: (a.__iadd__(A()), a)[1])(np.zeros(2)))
t("ndarray == obj", lambda: np.arange(2.0) == A())
t("where", lambda: np.where(np.array([True, False]), A(), 0))
t("dot", lambda: np.dot(A(), A()))
t("shape", lambda: np.shape(A()))
t("a new array each call", lambda: (lambda a: np.asarray(a) is np.asarray(a))(A()))
t("int scalar", lambda: np.asarray(3))
t("float scalar", lambda: np.asarray(2.5))
t("numpy scalar", lambda: np.asarray(np.float64(1.5)))
t("ndarray itself", lambda: (lambda a: np.asarray(a) is a)(np.arange(2)))


class Rec:
    """__array__ that records how it was called"""

    def __init__(self):
        self.calls = []

    def __array__(self, *args, **kw):
        self.calls.append((args, sorted(kw.items())))
        return np.array([1.0, 2.0])


def rec(f):
    r = Rec()
    return f(r).tolist(), r.calls


class Pos:
    """__array__ that applies the dtype it is given"""

    def __array__(self, dtype=None):
        return np.array([1.0, 2.0], dtype=dtype)


class Req:
    """__array__ whose dtype is required: called with it, or with nothing"""

    def __array__(self, dtype, copy=None):
        return np.array([7, 8], dtype=dtype)


class St:
    @staticmethod
    def __array__(dtype=None, copy=None):
        return np.array([5.0])


class Cl:
    @classmethod
    def __array__(cls, dtype=None, copy=None):
        return np.array([6.0])


class Err:
    def __array__(self, dtype=None, copy=None):
        raise TypeError("the method's own TypeError")


class LS(list):
    """a list subclass with __array__: its array, not its items"""

    def __array__(self, dtype=None, copy=None):
        return np.array([9.0, 9.0])


class TS(tuple):
    def __array__(self, dtype=None, copy=None):
        return np.array([8.0, 8.0])


def instance_attr():
    o = type("X", (), {})()
    o.__array__ = lambda *a, **k: np.array([0.0])
    return np.asarray(o)


# how __array__ is called: no arguments, the dtype positionally, copy= from np.array
t("called by asarray", lambda: rec(lambda r: np.asarray(r)))
t("called by asarray dtype", lambda: rec(lambda r: np.asarray(r, dtype=np.float32)))
t("called by array", lambda: rec(lambda r: np.array(r)))
t("called by array copy False", lambda: rec(lambda r: np.array(r, copy=False)))
t("called in a list", lambda: rec(lambda r: np.array([r, r])))
t("called in a list dtype", lambda: rec(lambda r: np.array([r], dtype=int)))
t("dtype applied by the method", lambda: np.asarray(Pos(), dtype=np.float32))
t("dtype required, given", lambda: np.asarray(Req(), dtype=float))
t("staticmethod", lambda: np.asarray(St()))
t("classmethod", lambda: np.asarray(Cl()))
t("instance attribute", instance_attr)
t("the method's error", lambda: np.asarray(Err()))
t("list subclass", lambda: np.asarray(LS([1, 2, 3])))
t("tuple subclass", lambda: np.asarray(TS((1, 2, 3))))
t("list subclass in a list", lambda: np.array([LS([1, 2, 3]), [1.0, 2.0]]))
# either order among sequences and arrays, and true mismatches
t("sequence then object", lambda: np.array([[3.0, 4.0], A()]))
t("object then sequence", lambda: np.array([A(), [3.0, 4.0]]))
t("ndarray then object", lambda: np.array([np.zeros(2), A()]))
t("object then ndarray", lambda: np.array([A(), np.zeros(2)]))
t("sequence then object dtype", lambda: np.array([[3, 4], A()], dtype=np.float32))
t("mismatch, sequence first", lambda: np.array([[3.0, 4.0, 5.0], A()]))
t("mismatch, object first", lambda: np.array([A(), [3.0, 4.0, 5.0]]))
t("mismatch, deeper", lambda: np.array([[A(), [1.0, 2.0]], [[1.0, 2.0], [3.0]]]))
# NumPy's message names the shape detected (no protocol involved)
for i, v in enumerate([[[3.0, 4.0, 5.0], [1.0, 2.0]], [[1, 2], 3], [1, [2, 3]], [[[1, 2], [3]], [[4, 5], [6, 7]]],
                       [[[1], [2]], [[3], [4, 5]]], [[1, 2], [[3, 4]]]]):
    t("inhomogeneous %d" % i, lambda v=v: np.array(v))


# a method without copy= under np.array: NumPy 2's fallback (one retry without
# copy, a DeprecationWarning, then a copy for copy=True and a refusal for
# copy=False); the warnings each case raises are printed with it
def tw(label, f):
    import warnings
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            out = repr(r).replace("\n", "\\n")
        except Exception as e:
            out = type(e).__name__ + ": " + str(e).replace("\n", "\\n")
    print(label, out, [(x.category.__name__, str(x.message)) for x in w])


class D:
    """__array__ with dtype but no copy parameter"""

    def __array__(self, dtype=None):
        return np.arange(3, dtype=dtype)


class Store:
    """__array__ that returns the array it keeps, accepting copy="""

    def __init__(self):
        self.data = np.arange(3.0)

    def __array__(self, dtype=None, copy=None):
        return self.data


class StoreLegacy:
    """__array__ that returns the array it keeps, without copy="""

    def __init__(self):
        self.data = np.arange(3.0)

    def __array__(self, dtype=None):
        return self.data


class OwnCopyError:
    """__array__ whose own TypeError isn't the copy keyword's"""

    def __array__(self, dtype=None, copy=None):
        raise TypeError("my own error about copy")


class DRec:
    """__array__ without copy= that records the dtype it is given"""

    def __init__(self):
        self.calls = []

    def __array__(self, dtype=None):
        self.calls.append(dtype)
        return np.arange(3.0)


def drec(f):
    d = DRec()
    return f(d).dtype, d.calls


def isolation(cls, f):
    s = cls()
    a = f(s)
    a[0] = 99.0
    return s.data.tolist(), a is s.data


tw("no-copy method, array", lambda: np.array(C()))
tw("no-copy method, array copy False", lambda: np.array(C(), copy=False))
tw("no-copy method, asarray", lambda: np.asarray(C()))
tw("no-copy method in a list", lambda: np.array([C(), C()]))
tw("dtype-only method, array", lambda: np.array(D()))
tw("dtype-only method, array dtype", lambda: np.array(D(), dtype=np.float32))
tw("dtype-only method, asarray dtype", lambda: np.asarray(D(), dtype=np.float32))
tw("dtype-only method, the retry keeps the dtype", lambda: drec(lambda d: np.array(d, dtype=np.float32)))
tw("stored data, array (method trusted)", lambda: isolation(Store, np.array))
tw("stored data, asarray", lambda: isolation(Store, np.asarray))
tw("stored data, legacy, array copies", lambda: isolation(StoreLegacy, np.array))
tw("stored data, legacy, asarray shares", lambda: isolation(StoreLegacy, np.asarray))
tw("own TypeError, no retry", lambda: np.array(OwnCopyError()))


def copied(f, dtype, flag):
    a = np.array([1, 2], dtype=dtype)
    b = f(a[::-1], copy=flag)
    b[0] = 9
    return a.tolist(), b.tolist()


for flag in (True, np.bool_(True), 1):
    for dtype in (int, str, object):
        for f in (np.array, np.asarray):
            t("copy " + f.__name__, lambda: copied(f, dtype, flag))


def copy_layout(a, **kw):
    b = np.asarray(a, copy=True, **kw)
    layout = b.strides, b.flags.owndata, b.ravel(order="K").tolist()
    b[...] = 9
    return layout, a.tolist()


for dtype in (int, str, object):
    a = np.array([[0, 1, 2], [3, 4, 5]], dtype=dtype).T
    t("asarray transpose", lambda: copy_layout(a))
    t("asarray transpose C", lambda: copy_layout(a, order="C"))
a = np.arange(12).reshape(2, 2, 3).transpose(1, 2, 0)[:, ::-1]
t("asarray K cast", lambda: copy_layout(a, dtype=float, order="K"))
t("asarray A cast", lambda: copy_layout(a, dtype=float, order="A"))
t("asarray A DType cast", lambda: copy_layout(a, dtype=np.dtypes.Float32DType, order="A"))
t("array A implicit copy", lambda: np.array(a, dtype=float, order="A", copy=None).strides)
t("asarray A", lambda: copy_layout(a, order="A"))
t("asarray F", lambda: copy_layout(a, order="F"))
t("asarray broadcast", lambda: copy_layout(np.broadcast_to(np.arange(3), (2, 3))))

cycle = []
cycle.append(cycle)
t("recursive string array", lambda: np.asarray(cycle, dtype=str))
t("recursive after protocol", lambda: np.asarray([A(), cycle]))
t("recursive search", lambda: np.searchsorted(cycle, 1))
cycle.append(cycle)
t("recursive pair after protocol", lambda: np.asarray([A(), cycle]))


# copy=False with a method without copy=: refused before the method runs again
class Count:
    """__array__ without copy= that counts its calls"""

    def __init__(self):
        self.n = 0

    def __array__(self, dtype=None):
        self.n += 1
        return np.arange(3)


class RaiseBody:
    def __array__(self, dtype=None):
        raise RuntimeError("the body ran")


class ListBody:
    def __array__(self, dtype=None):
        return [1, 2]


def counted(copy):
    c = Count()
    try:
        r = repr(np.array(c, copy=copy))
    except ValueError as e:
        r = "ValueError: " + str(e).split("\n")[0]
    return r, c.n


tw("legacy copy False, the method not run again", lambda: counted(False))
tw("legacy default copy, the method run once", lambda: counted(True))
tw("legacy copy False, a raising body", lambda: np.array(RaiseBody(), copy=False))
tw("legacy copy False, a body returning a list", lambda: np.array(ListBody(), copy=False))


# an object array from the method: kept, with dtype=object too (the method given the object dtype), its shape the
# method's (sympy's Matrix gives a 2-D object array; it was a 0-d array of the object itself)
class ObjBody:
    def __array__(self, dtype=None, copy=None):
        print("called with", dtype)
        a = np.empty((2, 1), dtype=object)
        a[0, 0] = "x"
        a[1, 0] = 1
        return a


for f in [lambda: np.array(ObjBody()), lambda: np.array(ObjBody(), dtype=object), lambda: np.asarray(ObjBody(), dtype=object)]:
    r = f()
    print(r.shape, r.dtype, r.tolist())
# an explicit object dtype looks __array__ up once; with another dtype, an object array the method returns is
# refused as before (Codex review of bdd8a0f9)
class _CountedLookup:
    n = 0

    @property
    def __array__(self):
        type(self).n += 1
        k = type(self).n
        return lambda dtype=None, copy=None: np.array([k])


print("object dtype lookups", np.array(_CountedLookup(), dtype=object).tolist(), _CountedLookup.n)


class _ObjReturn:
    def __array__(self, dtype=None, copy=None):
        return np.array([1], dtype=object)


for kw in ({"dtype": int, "copy": False},):
    try:
        print("object return cast", np.array(_ObjReturn(), **kw).tolist())
    except ValueError as e:
        print("object return cast ValueError")


# a list or tuple subclass with the protocol, an explicit object dtype: __array__ looked up once
for _base in (list, tuple):
    class _SeqOnce(_base):
        n = 0

        @property
        def __array__(self):
            type(self).n += 1
            if type(self).n > 1:
                raise AttributeError("__array__ looked up twice")
            return lambda dtype=None, copy=None: np.array([1])

    print("sequence subclass lookups", _base.__name__, np.array(_SeqOnce([1]), dtype=object).tolist(), _SeqOnce.n)

t("asarray-copy-order", lambda: np.asarray(np.arange(6).reshape(2, 3), copy=1, order="F").strides)
t("copy-empty-string", lambda: np.asarray(np.arange(3), copy="", order="C"))
t("buffer-copy-zero", lambda: np.asarray(bytearray(b"ab"), dtype=np.int16, copy=0))
t("copy-flag-string", lambda: np.asarray(np.arange(3), copy="yes"))
t("buffer-copy-false", lambda: np.asarray(bytearray(b"ab"), dtype=np.int16, copy=False))
