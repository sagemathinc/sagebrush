# Compare the public results, storage effects and exceptions with NumPy and SciPy.
import sys
from decimal import Decimal
from fractions import Fraction
import numpy as np
from scipy import special

sys.tracebacklimit = 0


def check(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, str(e))


def copied(make, flag):
    a = np.array([1])
    b = make(a, copy=flag)
    b[0] = 9
    return b is a, a.tolist()


for make in (np.array, np.asarray, np.asanyarray):
    check("true scalar", lambda: copied(make, np.bool_(True)))
    check("one", lambda: copied(make, 1))
    check("zero", lambda: copied(make, 0))
    check("false cast", lambda: make(np.array([1]), dtype=float, copy=np.bool_(False)))
check("string copy", lambda: copied(np.array, "False"))


def layout(a, order="K"):
    b = np.asanyarray(a, copy=True, order=order)
    before = b.ravel(order="K").tolist()
    b.flat[1] = 9
    return b.strides, before, b.ravel()[1].item(), a.ravel()[1].item()


a = np.arange(4).reshape(2, 2).T
check("Fortran", lambda: layout(a))
check("Fortran singleton", lambda: layout(a[:, None, :]))
check("zero stride", lambda: layout(np.broadcast_to(np.arange(3), (2, 3))))
check("Fortran A", lambda: layout(a, "A"))
check("explicit C", lambda: layout(a, "C"))
check("permuted", lambda: layout(np.arange(12).reshape(2, 2, 3).transpose(1, 2, 0)))


def cast_layout(a):
    b = np.asarray(a, dtype=np.float32)
    return b.strides, b.ravel(order="K").tolist()


check("cast permuted", lambda: cast_layout(np.arange(12).reshape(2, 2, 3).transpose(1, 2, 0)))
check("cast broadcast", lambda: cast_layout(np.broadcast_to(np.arange(3), (2, 3))))


def nonnumeric(dt):
    a = np.array([[1, 2], [3, 4]], dtype=dt).T
    b = np.asanyarray(a, copy=True)
    b[0, 1] = 9
    return b.strides, b.tolist(), a.tolist()


check("string layout", lambda: nonnumeric("U2"))
check("object layout", lambda: nonnumeric(object))


def object_cast(make, a, target, order):
    b = make(a, dtype=target, order=order, copy=True)
    return b.strides, b.ravel(order="K").tolist(), b.tolist(), b.flags.owndata


# Cast both ways. A cast with order A keeps even a noncontiguous stride
# permutation, whereas explicit C and F override the source layout.
for src, dst in ((object, float), (object, int), (int, object), (float, object),
                 (bool, object), (complex, object)):
    c = np.array([[1, 2], [3, 4]], dtype=src)
    f = np.array([[1, 2], [3, 0]], dtype=src, order="F")
    x = np.array([[0, 1, 2, 3], [4, 5, 6, 7]], dtype=src)
    for a in (c, f, c.T, x[:, ::2], x.T[::2], x.reshape(2, 2, 2).transpose(1, 2, 0)):
        for name in ("asarray", "asanyarray"):
            for order in ("K", "A", "C", "F", None):
                check((name, a.dtype.name, dst.__name__, a.strides, order),
                      lambda: object_cast(getattr(np, name), a, dst, order))


def copy_protocol():
    class Wrapper:
        calls = 0

        def __array__(self, dtype=None, copy=None):
            self.calls += 1
            return np.arange(4).reshape(2, 2).T

    x = Wrapper()
    b = np.copy(x)
    return x.calls, b.strides, b.tolist()


check("copy protocol", copy_protocol)


def stat(f, dt):
    r = f(np.array(2j, dtype=dt))
    return r.dtype.name, r.item()


for f in (np.nanvar, np.nanstd):
    check(f.__name__, lambda: stat(f, np.complex128))
    check(f.__name__, lambda: stat(f, np.complex64))

q = np.add(np.array(1), 1)
for key in (True, False, np.bool_(True), np.array(True), np.array(False), (None, True), 0, [True]):
    check("index", lambda: q[key].tolist())
check("flatten", lambda: q.flatten().tolist())
check("cumsum", lambda: q.cumsum().tolist())
check("cumprod", lambda: q.cumprod().tolist())
check("repeat", lambda: q.repeat(2).tolist())
check("take", lambda: q.take(0).item())
check("strides", lambda: q.strides)
check("initial", lambda: q.sum(initial=2).item())
check("complex prod", lambda: np.add(np.array(2j), 1).prod().item())

check("complex infinity", lambda: np.complex128(complex(float("inf"), 0)).prod().item())

check("reduce positional", lambda: np.add.reduce([1, 2], 0, None, ...))
check("accumulate positional", lambda: np.add.accumulate([1, 2], 0, None, ...))
check("matmul positional", lambda: np.matmul([1], [2], ...))
check("add positional", lambda: np.add(1, 2, ...))
check("tuple positional", lambda: np.add(1, 2, (None,)))
check("two outputs", lambda: np.add([1], [2], None, out=None))
check("reduce duplicate", lambda: np.add.reduce([1, 2], 0, None, None, out=None))
check("accumulate duplicate", lambda: np.add.accumulate([1, 2], 0, None, None, out=None))
check("tuple keyword", lambda: np.add(1, 2, out=(None,)).item())
check("ellipsis keyword", lambda: type(np.add.reduce([1, 2], out=...)).__name__)
check("accumulate keyword", lambda: np.add.accumulate([1, 2], out=...).tolist())
check("positional tail", lambda: np.add.reduce([1, 2], 0, None, None, True, 3).tolist())


def padded(a, flag):
    b = np.array(a, ndmin=2, subok=True, copy=flag)
    b[0, 1] = 9
    return b.strides, a.tolist()


for flag in (None, False, True):
    check("ndmin", lambda: padded(np.arange(6)[::2], flag))
check("negative stride", lambda: padded(np.arange(3)[::-1], False))
check("readonly", lambda: padded(np.broadcast_to(np.array([1]), (3,)), False))


def unicode_cast(dt):
    a = np.array(["a", "b"], dtype="U2")
    b = a.astype(dt, subok=True, copy=False)
    return b is a, b.dtype.itemsize


for dt in (str, np.str_, "U", "U2", "U1"):
    check("unicode", lambda: unicode_cast(dt))


class Mask:
    def __init__(self):
        self.n = 0

    def __array__(self, dtype=None, copy=None):
        self.n += 1
        self.dtype = dtype
        return np.array([self.n == 1])


def masked(f, *args):
    m = Mask()
    r = f(*args, where=m, out=np.array([0.]))
    return m.n, m.dtype == np.dtype(bool), r.tolist()


check("multiply mask", lambda: masked(np.multiply, [2], [2]))
check("power mask", lambda: masked(np.power, [2], [2]))
check("square mask", lambda: masked(np.square, [2]))


def cyclic(f):
    x = []
    x.append(x)
    return f(x)


class SelfArray:
    def __array__(self, dtype=None, copy=None):
        return self


check("self hook", lambda: np.array(SelfArray(), copy=False))
check("cyclic input", lambda: cyclic(np.array))
check("cyclic mask", lambda: cyclic(lambda x: np.square([2], where=x, out=np.array([0]))))


def mixed():
    a, x = np.arange(2), np.array([1])
    b, c = np.broadcast_arrays(a, x, subok=True)
    flags = b is a, b.flags.writeable, c.flags.writeable
    b[0] = 9
    c[1] = 7
    return flags, a.tolist(), x.tolist(), c.tolist()


check("mixed", mixed)
check("readonly source", lambda: np.broadcast_arrays(np.arange(2), np.broadcast_to(np.array([1]), (1,)))[1].flags.writeable)


class Wrapped(list):
    def __array_wrap__(self, a, context=None, return_scalar=False):
        return context[0].__name__, len(context[1]), context[1][0] is self


check("Riemann", lambda: special.zeta(Wrapped([2])))
check("Hurwitz", lambda: special.zeta(Wrapped([2]), 1))


def rows(f, mask):
    a = np.array([[1, 2], [3, 4]])
    f(a, 10, out=a, where=mask)
    return a.tolist()


for f in (np.add, np.multiply):
    check(f.__name__ + " column", lambda: rows(f, [np.array([True]), np.array([False])]))
check("full mask", lambda: rows(np.add, [np.array([True, False]), np.array([True, True])]))
check("expanded mask", lambda: rows(np.add, [[np.array([True]), np.array([False])]]))


def buffer_mask(mask):
    a = np.array([2, 3])
    np.add(a, 10, out=a, where=mask)
    return a.tolist()


check("bool buffer", lambda: buffer_mask(memoryview(bytes([1, 0])).cast("?")))
check("unsafe buffer", lambda: buffer_mask(bytearray([1, 0])))
check("unsafe view", lambda: buffer_mask(memoryview(bytes([1, 0])).cast("h")))
check("reversed buffer", lambda: buffer_mask(memoryview(bytes([1, 0])).cast("?")[::-1]))


def take_out():
    out = np.zeros(2, dtype=int)
    r = np.int64(7).take([0, 0], out=out)
    return r is out, out.tolist()


check("take out", take_out)
check("take wrap", lambda: np.int64(7).take(1, mode="wrap").item())
check("take axis", lambda: np.int64(7).take(0, axis=0).item())
check("take clip", lambda: np.int64(7).take([[-2, 1]], axis=-1, mode="clip").tolist())
check("take bounds", lambda: np.int64(7).take(1))
check("take shape", lambda: np.int64(7).take(0, out=np.zeros(2, dtype=int)))
check("take bad mode", lambda: np.int64(7).take(0, mode=b"bad"))


def take_strided():
    out = np.zeros(4, dtype=int)
    view = out[::2]
    r = np.int64(7).take([1, -2], axis=-1, out=view, mode="wrap")
    return r is view, out.tolist()


check("take strided", take_strided)


def take_write(a, indices, axis, mode, value, method, out=None):
    if method:
        b = a.take(indices, axis=axis, mode=mode, out=out)
    else:
        b = np.take(a, indices, axis=axis, mode=mode, out=out)
    before = b.tolist()
    b.flat[0] = value
    return b is out, before, b.tolist(), a.tolist()


for mode, i in (("raise", 0), ("wrap", 2), ("clip", 2)):
    for dt, value in ((int, 9), (float, 9.5), (bool, False), (complex, 9j), (str, "x"), (object, None)):
        check("take row " + mode + " " + dt.__name__,
              lambda: take_write(np.array([[1, 2], [3, 4]], dtype=dt), i, 0, mode, value, True))
    check("take column " + mode, lambda: take_write(np.arange(6).reshape(3, 2), np.array(i), -1, mode, 9, False))
    check("take repeated " + mode, lambda: take_write(np.arange(4).reshape(2, 2), [[i, i]], 0, mode, 9, True))
    check("take flat " + mode, lambda: take_write(np.arange(4).reshape(2, 2), [i, i], None, mode, 9, False))
    check("take 0d " + mode, lambda: take_write(np.array(7), [i], 0, mode, 9, True))
    check("take scalar " + mode, lambda: take_write(np.int64(7), [i], None, mode, 9, False))
    check("take into " + mode, lambda: take_write(np.arange(4).reshape(2, 2), i, 0, mode, 9, False, np.zeros(2, int)))


def take_object():
    item = [1, 2]
    a = np.empty((1, 1), dtype=object)
    a[0, 0] = item
    b = a.take(0, axis=0)
    out = np.empty((), dtype=object)
    r = np.take(a, 0, out=out)
    same = b[0] is item and r[()] is item
    b[0] = None
    r[()] = None
    return same, r is out, a[0, 0] is item


check("take object", take_object)
check("take cast", lambda: take_write(np.array(["1", "2"]), [1, 0], None, "wrap", 9, False, np.zeros(2, int)))
check("take invalid out cast", lambda: np.take(np.array([1]), [0], out=np.empty(1, object)))


def transposed():
    return np.arange(4).reshape(2, 2).T


def flat_slice():
    a = transposed()
    a.flat[1:3] = [7, 8]
    first = a.tolist()
    a.flat[::-1] = [5, 6, 7]
    return first, a.tolist()


def flat_live():
    a = transposed()
    it = iter(a.flat)
    next(it)
    a[0, 1] = 9
    return next(it).item()


def flat_copy():
    a = transposed()
    it = a.flat
    copy = it.copy()
    a[0, 1] = 9
    return copy.tolist()


def flat_cursor():
    it = transposed().flat
    next(it)
    it.copy()
    return iter(it) is it, next(it).item(), it[2].item(), next(it).item()


check("flat copy", flat_copy)
check("flat slice", flat_slice)
check("flat live", flat_live)
check("flat next", lambda: next(transposed().flat).item())
check("flat cursor", flat_cursor)


def warned(f):
    import warnings
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        result = f()
        return result, [(x.category.__name__, str(x.message)) for x in w]


def broadcast_write(explicit=False):
    a, b = np.broadcast_arrays(np.arange(2), np.array([1]))
    if explicit:
        b.flags.writeable = True
    b[1] = 7
    first = b.tolist()
    b[0] = 8
    return first, b.tolist()


check("flat true", lambda: warned(lambda: transposed().flat[True].tolist()))
check("flat false", lambda: warned(lambda: transposed().flat[False].tolist()))


def broadcast_flags():
    a, b = np.broadcast_arrays(np.arange(2), np.array([1]))
    before = b.flags.writeable, b.flags.num
    b[0] = 7
    return before, b.flags.writeable, b.flags.num


check("broadcast flags", lambda: warned(broadcast_flags))
check("broadcast write", lambda: warned(broadcast_write))
check("broadcast explicit", lambda: warned(lambda: broadcast_write(True)))
check("product warning", lambda: warned(lambda: np.complex128(complex(float("inf"), 0)).prod().item()))
check("product finite", lambda: warned(lambda: np.complex128(2j).prod().item()))


def typed_broadcast(dt):
    a = np.array(["a"], dtype=dt)
    view = np.broadcast_to(a, (2,))
    b, _ = np.broadcast_arrays(a, np.arange(2))
    b[1] = "b"
    b[0] = "c"
    return view.flags.writeable, a.tolist(), view.tolist(), b.tolist()


def ordered_buffer():
    buf = bytearray([1, 2, 3])
    a = np.asarray(memoryview(buf)[::-1], order="C", copy=True)
    buf[1] = 7
    return a.dtype.name, a.tolist(), a.strides


def reflected(x):
    result = x - np.array(2)
    return type(result).__name__, str(result)


check("ordered buffer", ordered_buffer)
check("reflected int", lambda: reflected(5))
check("reflected decimal", lambda: reflected(Decimal(5)))
check("reflected fraction", lambda: reflected(Fraction(5, 2)))
check("string broadcast", lambda: warned(lambda: typed_broadcast(str)))
check("object broadcast", lambda: warned(lambda: typed_broadcast(object)))


class Override:
    def __array_ufunc__(self, func, method, *args, **kw):
        return func.__name__, method, kw.get("subok"), len(kw.get("out", ()))


class WrapF:
    def __array__(self, dtype=None, copy=None):
        return np.arange(6).reshape(2, 3).T
    def __array_wrap__(self, arr, context=None, return_scalar=False):
        return arr.strides, arr.tolist(), return_scalar


def mixed_flat():
    a = np.arange(6).reshape(2, 3).T
    it = a.flat
    first = next(it).item()
    a.flat[[1, 3]] = [90, 80]
    second = next(it).item()
    it[[0, 4]] = [30, 40]
    return first, second, next(it).item(), a.tolist()


check("flat live fancy", mixed_flat)
check("matmul override", lambda: np.matmul(Override(), [1], subok=False))
check("matmul out", lambda: np.matmul([1], [2], out=Override(), subok=True))
check("masked wrap F", lambda: np.add(WrapF(), 1, out=None, where=[[True, True]], order="F"))
check("copy A", lambda: np.asanyarray(np.arange(12).reshape(2, 2, 3).transpose(1, 2, 0), dtype=float, order="A", copy=True).strides)
check("no copy F", lambda: np.array(WrapF(), copy=False, order="F", ndmin=3).strides)


def quiet_scalar(mode):
    # Selecting or testing one scalar signals nothing, whatever the error state.
    with np.errstate(all=mode, call=lambda *a: print("called", a)):
        return [[repr(getattr(v, n)()) for n in ("any", "all", "min", "max", "argmin", "argmax")]
                for v in (np.float64(2.5), np.float64("nan"), np.float32("inf"), np.int64(3), np.bool_(True))]


def quiet_callers(mode):
    with np.errstate(all=mode, call=lambda *a: print("called", a)):
        return np.geomspace(1, 1000, 4).tolist(), float(np.percentile([1.0, 2.0, 3.0], 50))


for mode in ("raise", "call"):
    check("scalar reductions " + mode, lambda: quiet_scalar(mode))
    check("reduction callers " + mode, lambda: quiet_callers(mode))
