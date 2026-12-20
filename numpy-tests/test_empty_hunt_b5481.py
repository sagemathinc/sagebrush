"""B5481 constructor arguments against NumPy 2.5.1. Never read array contents."""
import sys
import numpy as np

sys.tracebacklimit = 0


class Dimensions(int):
    def __len__(self):
        return 1

    def __getitem__(self, i):
        return (2,)[i]


class BadLength(Dimensions):
    def __len__(self):
        raise ValueError("no length")


class BadItems(Dimensions):
    def __getitem__(self, i):
        raise ValueError("no items")


class LengthOnly(int):
    def __len__(self):
        return 1


class Override:
    def __array_function__(self, *args):
        return 7


class Inherited(Override):
    pass


class Plain:
    pass


instance = Plain()
instance.__array_function__ = lambda *args: 7


def show(label, make, **kw):
    try:
        a = make(**kw)
        d, f = a.dtype, a.flags
        assert a.device == "cpu"
        print(label, a.shape, d, d.char, d.byteorder, type(d).__name__, d.type.__name__,
              a.strides, f.c_contiguous, f.f_contiguous, f.owndata, f.writeable)
    except Exception as e:
        print(label, type(e).__name__, str(e))


def dispatch(make, like):
    # #20639: NumPy dispatches. Until supported, require the exact refusal,
    # including for inherited overrides.
    try:
        result = make(shape=0, like=like)
    except Exception as e:
        print("override", sys.implementation.name == "pyjs" and type(e) is NotImplementedError
              and str(e) == "__array_function__ (NEP 18) is not supported yet")
    else:
        print("override", sys.implementation.name == "cpython" and type(result) is int and result == 7)


def full(**kw):
    return np.full(fill_value=1, **kw)


def full_like(a, **kw):
    return np.full_like(a, 1, **kw)


for direct, sibling in ((np.empty, np.empty_like), (np.zeros, np.zeros_like),
                        (np.ones, np.ones_like), (full, full_like)):
    print(direct.__name__)
    prototype = np.zeros((2, 3), dtype="q", order="F")

    def like(**kw):
        return sibling(prototype, **kw)

    for make in (direct, like):
        for dt in (np.dtypes.Int32DType, np.dtypes.UInt64DType, np.dtypes.Complex64DType,
                   np.dtypes.StrDType, np.dtypes.ObjectDType, "q", "=q", "<q", "Q", "l",
                   np.longlong, np.ulonglong, np.dtype("q"), np.str_("i4"), b"i4"):
            show("dtype", make, shape=(2, 3), dtype=dt)
        for dt in (np.array(1), np.array([1], object), "float_", "complex_", np.dtype):
            show("invalid dtype", make, shape=0, dtype=dt)
        for shape in (Dimensions(3), LengthOnly(3), BadLength(3), BadItems(3), (Dimensions(3),),
                      range(2, 4), range(68), np.int64(2), np.array(2),
                      np.array([2], object), np.array([], object), np.array([3, 2], object)[::-1]):
            show("shape", make, shape=shape)
        for device in (None, "cpu", "gpu"):
            show("device", make, shape=1, device=device)
        show("F", make, shape=(2, 3), dtype="q", order="F")
    show("inherited dtype", like)
    show("changed rank", like, shape=(2, 3, 4))
    show("C", like, order="C")
    prototype = np.zeros((2, 3, 4)).transpose(2, 0, 1)
    show("permuted", like, dtype="q")
    prototype = np.zeros((3, 6)).T[::2]
    show("sliced", like, dtype=np.dtypes.Int32DType)
    show("sliced A", like, order="A")
    for value in (None, prototype, [], instance):
        show("like", direct, shape=0, like=value)
    for value in (Override(), Inherited()):
        dispatch(direct, value)

for code in ("b", "h", "H", "i", "I", "L", "n", "N", "p", "P", "ushort", "uintc", "ulong", "longlong", "ulonglong"):
    show(code, np.empty, shape=0, dtype=code)

show("keyword prototype", np.empty_like, prototype=np.empty((2, 3), "Q"))
show("broadcast fill", np.full_like, a=np.zeros((2, 3, 4)).transpose(2, 0, 1), fill_value=[1, 2, 3], dtype="q")
