"""B5481 constructor arguments against NumPy 2.5.1. Read only initialized values."""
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


# Check values and storage as well as metadata. Only read initialized arrays.
def check(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, str(e))


for n in (4, 6):
    p = np.zeros((2, n), int).T[::2]
    check("fill rows", lambda: np.full_like(p, [[[1, 2]]]).tolist())
    check("fill columns", lambda: np.full_like(p, np.arange(n // 2).reshape(1, 1, -1, 1)).tolist())
check("broadcast", lambda: np.full(1, [1, 2]).tolist())
check("broadcast K", lambda: np.full_like(p, [[[1, 2, 3]]]).tolist())
check("integer None", lambda: np.full_like(np.zeros(1, np.int16), None).tolist())

# Drop the extra unit axis and validate broadcasting before casting object items.
for order in "CF":
    items = np.fromiter([[], [1, 2]], dtype=object).reshape(1, 1, 2)
    check("object truth " + order, lambda: np.full((2, 2), items, dtype=bool, order=order, device="cpu").tolist())
    values = np.array([[[1, 300]]], dtype=object)
    check("shape before cast " + order, lambda: np.full((2, 1), values, dtype=np.uint8, order=order, device="cpu").tolist())
    check("object overflow " + order, lambda: np.full((2, 2), values, dtype=np.uint8, order=order, device="cpu").tolist())



def complex_fill():
    import warnings
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        a = np.full_like(np.zeros(1, int), 2 + 1j)
    return a.tolist(), [(w.category.__name__, str(w.message)) for w in caught]


check("complex fill", complex_fill)


def converted(make, copy):
    a = np.ones(1, src)
    b = make(a, dtype=dst, copy=copy)
    b[0] = 9
    return b is a, b.dtype.char, a.tolist()


for src, dst in (("q", np.int64), (np.ulonglong, np.uint64), ("l", np.longlong), ("L", np.ulonglong)):
    a = np.ones(1, src)
    for make in (np.array, np.asarray):
        for copy in (False, None, True):
            check((make.__name__, a.dtype.char, copy), lambda: converted(make, copy))
    check("copy dtype", lambda: np.array(a, dtype=dst).dtype.char)
    check("astype", lambda: (a.astype(dst, copy=False) is a, a.astype(dst).dtype.char))
    check("add", lambda: np.add(a, a, dtype=dst).dtype.char)
    check("reduce", lambda: np.add.reduce(a, dtype=dst).dtype.char)
    check("fmax reduce", lambda: np.fmax.reduce(a, dtype=dst).dtype.char)
    check("accumulate", lambda: np.add.accumulate(a, dtype=dst).dtype.char)
    check("promote", lambda: np.promote_types(a.dtype.char, np.dtype(dst).char).char)
    check("descriptor", lambda: (a.dtype.num, a.dtype.char, repr(a.dtype.type(1))))

for values in ([1, np.longlong(2)], [np.longlong(2), 1]):
    check("mixed fill", lambda: np.full(2, values).dtype.char)
check("signed overflow", lambda: np.full(1, 2**63, dtype="q").tolist())
check("unsigned overflow", lambda: np.full(1, 2**64, dtype="Q").tolist())


# A write distinguishes a genuine copy from a view even when values agree.
def clipped(make, flag):
    a = np.array([-1, 2])
    b = make(a, copy=flag(a))
    b[b < 0] = 0
    return a.tolist(), b.tolist()


def written(a, b):
    before = b.ravel(order="K").tolist()
    b[(0,) * b.ndim] = 9
    return before, b is a, b.dtype.char, b.strides, b.flags.c_contiguous, b.tolist(), a.tolist()


def contiguous(make):
    a = np.arange(6)
    return written(a, make(a[::2], copy=None, order="C"))


for make in (np.array, np.asarray):
    for label, flag in (("any", lambda a: np.any(a < 0)), ("bool", lambda a: np.bool_(True)),
                        ("one", lambda a: 1), ("truthy", lambda a: [1]), ("false", lambda a: np.bool_(False))):
        check((make.__name__, label), lambda: clipped(make, flag))
    check((make.__name__, "contiguous"), lambda: contiguous(make))
    for width in ("U2", np.dtype("U2")):
        a = np.ones(2, "U2")
        check((make.__name__, "same width"), lambda: written(a, make(a, dtype=width, copy=False)))
    for dt in (int, "U1", object):
        a = np.arange(6).astype(dt).reshape(2, 3).T
        check((make.__name__, "transpose"), lambda: written(a, make(a, copy=True)))
        check((make.__name__, "F"), lambda: written(a.T, make(a.T, copy=True, order="F")))
        check((make.__name__, "no copy C"), lambda: written(a, make(a, copy=False, order="C")))
    a = np.arange(24).reshape(2, 3, 4).transpose(1, 2, 0)[:, ::-2]
    check((make.__name__, "strided K"), lambda: written(a, make(a, copy=True)))
    check((make.__name__, "no copy cast"), lambda: written(a, make(a, dtype=float, copy=False)))


def flat_write():
    a = np.arange(6).reshape(2, 3).T
    b = np.asarray(a, copy=True)
    flat = b.flat
    flat[1] = 9
    return int(flat[1]), b.tolist(), a.tolist()


check("flat write", flat_write)
for make in (np.array, np.asarray):
    a = np.arange(6).reshape(2, 3).T
    check("flat snapshot", lambda: written(a, make(a.flat)))
for order in (2, np.ones(2, "U2")):
    check("copy bad order", lambda: np.copy(np.ones(2, "U2"), order))
a = np.arange(6).reshape(2, 3).T
check("copy K", lambda: written(a, np.copy(a, order="k")))
for dt in (object, int, "U2", np.int32):
    a = np.array(["1", "2"], dt)
    check("astype class", lambda: written(a, a.astype(np.dtypes.Int32DType, copy=False)))
    a = np.array(["1", "2"], dt)
    check("constructor class", lambda: written(a, np.asarray(a, dtype=np.dtypes.Int32DType)))
for dt in ("U1", object):
    a = np.ones(3, dt)
    check("same dtype view", lambda: written(a, a.view(a.dtype)))
a = np.ones(3, "U1")
check("unsized str", lambda: written(a, a.astype(str, copy=False)))
for op in (np.fmax, np.fmin):
    a = np.array([1, -3, 2**60], "q")
    check(op.__name__, lambda: written(a, op(a, a[::-1], dtype=np.int64)))


class Failed:
    def __getitem__(self, i):
        raise ValueError("no items")

    def __repr__(self):
        return "Failed()"


class LateFailure(int):
    def __getitem__(self, i):
        if i < 64:
            return 1
        raise ValueError("end")


class LongShape:
    def __getitem__(self, i):
        return range(77)[i]


class ListShape(list):
    def __iter__(self):
        return iter((3, 2))


class ScalarShape(np.int64):
    def __getitem__(self, i):
        return (2, 3)[i]


check("failed", lambda: np.zeros(Failed()).shape)
check("late failure", lambda: np.empty(LateFailure(4)).shape)
check("dimension count", lambda: np.empty("x" * 67).shape)
check("sequence count", lambda: np.empty(LongShape()).shape)
check("list shape", lambda: np.zeros(ListShape([2])).shape)
check("scalar shape", lambda: np.empty(ScalarShape(4)).shape)
for make in (np.empty_like, np.zeros_like, np.ones_like, full_like):
    check("subok", lambda: make([1], subok=None).shape)
check("subok float", lambda: np.empty_like([1], subok=1.25).shape)
for make in (np.empty, np.zeros, np.ones, full):
    show("device first", make, shape=1, order="A", device="gpu")
    show("like first", make, shape=1, order="K", like=[])


# Until implemented, pin each refusal and the exact result on the reference.
def unavailable(label, f, expected, message):
    try:
        result = f()
    except Exception as e:
        print(label, sys.implementation.name == "pyjs" and type(e) is NotImplementedError and str(e) == message)
    else:
        print(label, sys.implementation.name == "cpython" and result == expected)


for make in (np.empty, np.zeros):
    unavailable("dispatch K", lambda: make(1, order="K", like=Override()), 7,
                "__array_function__ (NEP 18) is not supported yet")
unavailable("view dtype", lambda: np.ones(1).view(np.int64).shape, (1,),
            "ndarray.view with a reinterpretation of storage is not supported yet")
unavailable("buffer export", lambda: memoryview(np.array([2, 3], "q")).format, "q",
            "NumPy ndarray buffer export is not supported yet")
unavailable("subarray", lambda: np.empty(0, "(1,)q").shape, (0, 1),
            "NumPy subarray dtypes are not supported yet")
