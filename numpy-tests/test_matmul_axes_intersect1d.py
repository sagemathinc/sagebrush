"""matmul's axes=, a @= x with a forwarding __array_ufunc__, intersect1d of complex and mixed values, int() of a large
0-d array"""
import numpy as np


class W:
    def __init__(self, v):
        self.v = np.asarray(v)

    def __array__(self, dtype=None, copy=None):
        return self.v

    def __array_ufunc__(self, ufunc, method, *inputs, **kw):
        return getattr(ufunc, method)(*[x.v if isinstance(x, W) else x for x in inputs], **kw)


def show(f):
    try:
        r = f()
        print(type(r).__name__, getattr(r, "dtype", ""), np.asarray(r).tolist())
    except Exception as e:
        print(type(e).__name__, e)


for a in (np.array([[1., 2.], [3., 4.]]), np.array([1., 2.]), np.arange(8.).reshape(2, 2, 2)):
    b = view = a.copy()
    b @= W([[0., 1.], [1., 0.]])
    print(b is view, b.tolist())
A, B, v = np.arange(24.).reshape(2, 3, 4), np.arange(24.).reshape(4, 3, 2) + 1, np.arange(4.)
for x, y, axes in ((A, B, [(1, 2), (0, 1), (0, 1)]), (A, A, [(1, 2), (2, 1), (-1, -2)]), (A, v, [(1, 2), 0, 0]), (A, v, [(1, 2), (0,), (1,)]),
                   (v, v, [0, 0, ()]), (v, A, [-1, (2, 0), -1]), (A, A, [(1, 2)]), (A, v, [(1, 2), (0, 1), 0]), (A, A, ((1, 2),) * 3)):
    show(lambda: np.matmul(x, y, axes=axes))

    def into():
        out = np.zeros_like(np.matmul(x, y, axes=axes))
        r = np.matmul(x, y, out, axes=axes)
        return [r is out, out.tolist()]
    if x is not v or y is not v:
        try:
            print(into())
        except Exception as e:
            print(type(e).__name__)
for x, y in (([1+0j, 2, 3+1j], [1, 2]), ([1+1j, 1-1j, 2], [1-1j, 2, 5]), ([1., 2.5, np.nan], [np.nan, 1]), (["b", "a"], ["a", "c"]),
             ([], [1]), ([[1, 2], [3, 3]], [3, 1]), ([True], [1, 2])):
    show(lambda: np.intersect1d(x, y))
for x in (np.array([2**63], dtype=np.uint64)[0, ...], np.array(-2**63), np.array(1e300), np.array(1e16), np.array(-2.5), np.array([2**62])[0]):
    print(int(x), int(x) % 7)
