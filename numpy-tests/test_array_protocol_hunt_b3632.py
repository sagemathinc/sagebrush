# Array-like inputs (no ndarray subclass needed). Compare with NumPy 2.5.1 and SciPy 1.18.1.
import sys
import numpy as np
from scipy import special as sp

sys.tracebacklimit = 0


def check(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, str(e))


class W(list):
    def __array_wrap__(self, arr, context=None, return_scalar=False):
        return arr * 2


class Veto(W):
    def __array_wrap__(self, arr, context, return_scalar):
        raise ValueError("veto")


class Trace(W):
    def __array_wrap__(self, arr, context, return_scalar):
        info = None
        if context is not None:
            func, args, index = context
            info = (func.__name__, len(args), args[0] is self, args[-1] is self, index)
        return type(arr).__name__, arr.shape, arr.tolist(), info, return_scalar


class C:
    def __init__(self):
        self.n = 0

    def __array__(self, dtype=None, copy=None):
        self.n += 1
        return np.array([self.n], dtype=dtype)


class Scalar(Trace):
    def __array__(self, dtype=None, copy=None):
        return np.array(2, dtype=dtype)


w = W([1])
t = Trace([1, 2])
check("add", lambda: np.add(w, 1))
check("sum", lambda: np.sum(w))
check("sum type", lambda: type(np.sum(w)).__name__)
check("transpose", lambda: np.transpose(w))
check("expit", lambda: sp.expit(W([0])))
check("veto", lambda: np.add(Veto([1]), 1))
check("sum veto", lambda: np.sum(Veto([1])))
check("special veto", lambda: sp.expit(Veto([0])))
check("transpose veto", lambda: np.transpose(Veto([1])))
check("right", lambda: np.add(1, t))
check("two hooks", lambda: np.add(t, w))
check("explicit dtype", lambda: np.multiply(t, 2, dtype=float))
check("scalar hook", lambda: np.negative(Scalar()))
check("no hook", lambda: np.add(t, 1, subok=False))
check("out", lambda: np.add(t, 1, out=np.empty(2, int)))
check("out None", lambda: np.add(t, 1, out=(None,)))
check("reduce", lambda: np.add.reduce(t))
check("keepdims", lambda: np.sum(t, keepdims=True))
check("accumulate", lambda: np.add.accumulate(t))
check("prod", lambda: np.prod(t))
check("max", lambda: np.max(t))
check("all", lambda: np.all(t))
check("transpose context", lambda: np.transpose(t))
check("reshape scalar", lambda: np.reshape(Trace([1]), ()))
check("take scalar", lambda: np.take(t, 1))
check("argmin", lambda: np.argmin(t))
check("cumsum", lambda: np.cumsum(t))
check("clip", lambda: np.clip(t, 0, 1))
check("matmul", lambda: np.matmul(t, t))
check("degrees", lambda: np.degrees(Trace([0])))
check("conjugate", lambda: np.conjugate(t))
check("gcd", lambda: np.gcd(2, t))
check("float power", lambda: np.float_power(t, 2))
check("heaviside", lambda: np.heaviside(t, 1))
check("nextafter", lambda: np.nextafter(t, t))
check("subok type", lambda: np.add(w, 1, subok=1))
check("reduction out", lambda: np.sum(t, out=np.array(0)))
check("reduction array", lambda: np.add.reduce(t, out=...))
check("no scalar", lambda: np.add(Scalar(), 1, out=...))
check("special context", lambda: sp.expit(Trace([0])))
check("special alias", lambda: sp.digamma is sp.psi)
check("special subok", lambda: sp.expit(Trace([0]), subok=False))
check("mean unwrapped", lambda: np.mean(t))
check("outer unwrapped", lambda: np.add.outer(t, w))
check("sort unwrapped", lambda: np.sort(t))
check("argsort", lambda: np.argsort(t))
check("swapaxes", lambda: np.swapaxes(t, 0, 0))
check("squeeze", lambda: np.squeeze(t))
check("repeat", lambda: np.repeat(t, 2))
check("searchsorted", lambda: np.searchsorted(t, 1))
check("nonzero", lambda: np.nonzero(t))
check("round", lambda: np.round(t))
t.__array_priority__ = 3
check("priority", lambda: np.add(w, t))
check("special priority", lambda: sp.xlogy(W([0]), t))


class Legacy(W):
    def __array_wrap__(self, arr):
        return "legacy", arr.tolist()


class Reject(W):
    def __array_wrap__(self, arr, context=None, return_scalar=False):
        raise TypeError("rejected")


check("old signature", lambda: np.add(Legacy([1]), 1))
check("hook TypeError", lambda: np.add(Reject([1]), 1))


def write(f):
    a = np.array([1])
    b = f(a)
    b[0] = 9
    return b is a, a.tolist(), b.tolist()


check("asanyarray copy", lambda: write(lambda a: np.asanyarray(a.view(), copy=True)))
check("asarray copy", lambda: write(lambda a: np.asarray(a, copy=True)))
check("asanyarray False", lambda: write(lambda a: np.asanyarray(a, copy=False)))
check("impossible cast", lambda: np.asanyarray(np.array([1]), dtype=float, copy=False))
check("array None", lambda: write(lambda a: np.array(a, subok=True, copy=None)))
check("astype False", lambda: write(lambda a: a.astype(int, subok=True, copy=False)))
check("astype cast", lambda: write(lambda a: a.astype(float, copy=False)))
check("strided", lambda: write(lambda a: a[::-1].astype(int, copy=False)))


def strided(f):
    a = np.arange(6)
    v = a[::2]
    b = f(v)
    b[1] = 9
    return b is v, a.tolist()


check("strided K", lambda: strided(lambda a: np.array(a, copy=None)))
check("strided C", lambda: strided(lambda a: np.array(a, copy=None, order="C")))
check("astype K", lambda: strided(lambda a: a.astype(int, copy=False)))
check("astype C", lambda: strided(lambda a: a.astype(int, copy=False, order="C")))


def broadcast(a):
    b, c = np.broadcast_arrays(a, a, subok=True)
    return b is a, c is a, b.flags.writeable


check("broadcast", lambda: broadcast(np.array([1])))
check("readonly", lambda: broadcast(np.broadcast_to(np.array([1]), (2,))))
check("broadcast write", lambda: write(lambda a: np.broadcast_arrays(a, a)[0]))


def scalar(f):
    r = f(np.array(1))
    return type(r).__name__, r.item()


check("scalar add", lambda: scalar(lambda z: np.add(z, 1, subok=False)))
check("scalar default", lambda: scalar(lambda z: np.add(z, 1)))
check("scalar methods", lambda: scalar(lambda z: np.add(z, 1).view().copy().reshape(()).transpose()))
check("scalar ravel", lambda: np.add(np.array(1), 1).ravel().tolist())
check("scalar out", lambda: scalar(lambda z: np.add(z, 1, out=z)))
check("empty tuple", lambda: scalar(lambda z: z.view()[()]))


def ellipsis():
    z = np.array(1)
    b = z.view()[...]
    print("ellipsis type", type(b).__name__, b.shape, b.flags.writeable)
    b[...] = 9
    return z.item()


check("ellipsis write", ellipsis)
check("ellipsis tuple", lambda: scalar(lambda z: z[(Ellipsis,)]))
check("index ellipsis", lambda: type(np.array([1])[0, ...]).__name__)


def count(f):
    c = C()
    result = f(c)
    return result.tolist(), c.n


check("add out", lambda: count(lambda c: np.add(c, 1, out=np.array([0]))))
check("two inputs", lambda: count(lambda c: np.add(c, c, out=np.array([0]))))
check("reduce out", lambda: count(lambda c: np.add.reduce(c, out=np.array(0))))
check("reduce initial", lambda: count(lambda c: np.add.reduce(c, initial=None)))
check("accumulate out", lambda: count(lambda c: np.add.accumulate(c, out=np.array([0]))))
check("special once", lambda: count(lambda c: sp.expit(c) > 0))
check("mask out", lambda: count(lambda c: np.multiply(c, 2, where=[True], out=np.array([0]))))
check("dtype out", lambda: count(lambda c: np.add(c, 1, dtype=float, out=np.array([0.]))))


# Overlapping protocols: delegate first, wrap only a computed result.
class Override(Trace):
    def __array_ufunc__(self, func, method, *args, **kw):
        return func.__name__, method, sorted(kw), kw.get("dtype") is bool

    def sum(self, **kw):
        return "own sum", sorted(kw)


both = Override([1, 2])
check("own before override", lambda: np.sum(both))
check("override before wrap", lambda: np.max(both, keepdims=False))
check("logical override", lambda: np.all(both))
check("bare override", lambda: np.add(both, 1))
check("explicit override", lambda: np.add(both, 1, where=True))
check("reflected override", lambda: np.ndarray.__radd__(np.array(5), both))
check("reflected wrap", lambda: np.ndarray.__radd__(np.array(5), t))
check("direct wrap", lambda: np.array(5) + Trace([1, 2]))
check("priority defers", lambda: np.array(5).__add__(t) is NotImplemented)
check("priority concat", lambda: np.array(5) + t)
check("multi-output contexts", lambda: [v[3] for v in sp.airy(t)])
