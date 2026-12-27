"""A numpy.matrix given to NumPy's functions that make arrays, and beside it in like=: what it is converted to, its
class, whose memory the result has; and those functions' neighbouring answers without a matrix.
"""
import warnings

import numpy as np

warnings.simplefilter("ignore")
m = np.matrix([1])
n = np.matrix([[1, 2], [3, 4]])


class A:
    def __array__(self, dtype=None, copy=None):
        return np.array([16777217], dtype=dtype or np.float32)


class S(np.matrix):
    pass


class Args(np.matrix):
    def __array_function__(self, f, types, args, kw):
        return f.__name__, [t.__name__ for t in types], args, sorted(kw.items())


class Count(np.matrix):
    def __array_function__(self, f, types, args, kw):
        return kw.get("count", -1)


class NoneOf(np.matrix):
    __array_function__ = None


def show(r):
    if isinstance(r, (np.ndarray, np.matrix)):
        return "%s %s %s %s %s" % (type(r).__name__, r.dtype, r.shape, r.strides, np.asarray(r).tolist())
    return repr(r)


def run(title, *lines, message=False):
    print("#", title)
    for line in lines:
        try:
            print(line, "->", show(eval(line, dict(globals(), i=np.array([1]), q=np.matrix([[1, 2]])))))
        except Exception as e:
            print(line, "->", type(e).__name__, *([e] if message else []))

run("the dtype asked for is asked of the items' own __array__",
    "np.array([A()], int, like=m)", "np.array([A()], int)", "np.array([A(), A()], np.float64, like=m)", "np.array((A(),), int, like=i)",
    "np.array([[A()], [A()]], np.int64, ndmax=3)", "np.array([A()], int, ndmax=5)", "np.array([A()], complex, like=m)", "np.array([A()], like=m)",
    "np.array([A()], np.float32, ndmax=2)", "np.array([A()], bool, like=m)", "np.array([[A(), A()]], object, like=m)", "np.array([A()], object, ndmax=1).shape",
    "np.array([A()], 'foo', ndmax=2)", "np.array([[1, 2], [3]], int, like=m)", "np.array([[1, 2]], int, ndmax=1)", "np.array([[1, 2], [3]], object, ndmax=1).shape")
