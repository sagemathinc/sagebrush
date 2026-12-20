# NumPy 2.5.1. Keep the operator protocol independent of any SciPy implementation.
import sys
import numpy as np

sys.tracebacklimit = 0


def row(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, str(e))


class Operator:
    shape = (3, 2)
    ndim = 2
    __array_ufunc__ = None

    def __mul__(self, x):
        return x + 10

    def __rmul__(self, x):
        return x - 10

    def __rmatmul__(self, x):
        return "reflected"


class NoArray:
    shape = (7,)
    ndim = 1

    def __array__(self, *args, **kwargs):
        raise RuntimeError("coerced")


h = Operator()
x = np.array([1, 2])
row("shape", lambda: np.shape(NoArray()))
row("ndim", lambda: np.ndim(NoArray()))
row("fallback", lambda: (np.shape([[2]]), np.ndim([[2]])))
row("array", lambda: (np.asarray(h).shape, np.asarray(h).item() is h))
row("left", lambda: (np.dot(h, x).dtype, np.dot(h, x)))
row("right", lambda: np.dot(x, h))
row("scalar", lambda: np.dot(h, 2))
row("matrix", lambda: np.dot(h, x[:, None]))
row("empty", lambda: np.dot(h, x[:0]).shape)
row("matmul left", lambda: np.matmul(h, x))
row("matmul right", lambda: np.matmul(x, h))
row("reflected", lambda: x @ h)
row("reverse slot", lambda: h @ x)
row("boxed", lambda: np.dot(np.asarray(h), x[::-1]))


def assign(shape, source):
    target = np.empty(shape)
    target[...] = np.ones(source)
    return target


for shape, source in [((2,), (3,)), ((2,), (1, 1, 3)), ((2, 2), (1, 3, 2)), ((2,), (1, 2))]:
    row((shape, source), lambda: assign(shape, source))


def invalid():
    with np.errstate(invalid="ignore"):
        v = np.float64(np.inf)
        return [bool(np.signbit(z)) for z in (v * 0., v + (-v), v * 0., v + (-v))]


row("nan signs", invalid)
