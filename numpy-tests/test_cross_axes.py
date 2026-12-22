# np.cross and np.linalg.cross against NumPy 2.5.1 (#21174).
import sys
from itertools import count
import numpy as np

sys.tracebacklimit = 0


def show(name, a, b, f=np.cross, **kw):
    try:
        r = f(a, b, **kw)
        print(name, r.dtype, r.shape, r.tolist())
    except Exception as e:
        print(name, type(e).__name__, str(e))


u, v = [1, 2, 3], [3, 4, 5]
show("2x2", u[:2], v[:2])
show("2x3", u[:2], v)
show("3x2", u, v[:2])
show("4x3", u + [4], v)
show("scalar", 1, v)
show("0-d", u, np.array(2), axis=1)
show("3x3", u, v)

a = np.array([u, v])
b = np.array([[0, 1, 0], [1, 0, 0]])
show("axisa", a.T, b, axisa=0)
show("axisb", a, b.T, axisb=-2)
show("axisc", a, b, axisc=0)
show("override", a.T, b.T, axis=-2, axisa=7, axisb=7, axisc=7)
show("square", np.arange(9).reshape(3, 3), v, axisa=0)
show("broadcast", a[:, None, :], b, axisc=-2)
show("different ranks", u, b, axisc=1)
show("empty", np.empty((0, 3)), v, axisc=0)
show("mismatch", a, np.ones((4, 3)))
show("bad a", u, b, axisa=1)
show("bad b", a, v, axisb=-2)
show("bad c", u, b, axisc=2)
show("bad axis", a, b, axis=-3)
show("bad vector axis", a, b, axis=0)
show("mismatch before axisc", a, np.ones((4, 3)), axisc=2)

x = np.array(u).reshape((3,) + (1,) * 33)
show("32 batch axes", x[:, 0], v, axisa=0)
show("33 batch axes", x, v, axisa=0)
show("rank before axisc", x.T, v, axisc=34)
show("axisb before rank", x.T, v, axisb=1)
show("length before rank", x.T, v[:2])
show("rank before mismatch", a, np.ones((1,) * 32 + (4, 3)))
show("first excess rank", x.T, x.T[None])

show("int8", np.array([78, 61, 3], np.int8), np.array([2, 7, 88], np.int8))
show("bool", a > 0, b > 0)
show("bool+int", a > 0, b)
show("float32", a.astype(np.float32), b.astype(np.int16))
show("complex", np.array([1j, 2, 3], np.complex64), b.astype(np.float32))
show("object vector", np.array([2**61 + 1, 2, 3], object), v)
show("object stack", a.astype(object), b.astype(object), axisc=0)


class Weight:
    def __rmul__(self, v):
        return next(calls)


calls = count()
show("object passes", np.ones((2, 3), object), [Weight()] * 3)
show("object promotion", np.arange(12).reshape(2, 2, 3).transpose(1, 0, 2), [Weight()] * 3)
show("object first error", np.array([[1, 2, None], [1, 10**400, 3]], object), [1., 2., 3.])


class Term:
    def __init__(self, n):
        self.n = n

    def __mul__(self, other):
        trace.append(f"{self.n}*{other}")
        return self

    def __sub__(self, other):
        trace.append(f"{self.n}-{other.n}")
        return self.n - other.n

    def __isub__(self, other):
        raise AssertionError("in-place subtraction")


trace = []
terms = np.array([Term(i) for i in range(12)], object).reshape(2, 2, 3)
show("object transposed", terms.transpose(1, 0, 2), v)
print("object order", " ".join(trace))

show("linalg", a.T, b.T, np.linalg.cross, axis=0)
show("linalg 2x2", u[:2], v[:2], np.linalg.cross)
show("linalg 2x3", u[:2], v, np.linalg.cross)
show("linalg 3x2", u, v[:2], np.linalg.cross)
show("linalg scalar", 1, v, np.linalg.cross)
show("linalg axis", a, b, np.linalg.cross, axis=2)
