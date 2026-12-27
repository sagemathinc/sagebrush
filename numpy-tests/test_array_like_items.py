# Items of a list that make their own arrays (__array__), read into an object array and by np.vectorize: expanded into
# their elements when all fit one shape, else kept whole.
import numpy as np
from fractions import Fraction


class A:
    def __init__(self, v):
        self.v = v

    def __array__(self, dtype=None, copy=None):
        return np.array(self.v, dtype)

    def __repr__(self):
        return "A(%r)" % (self.v,)


class B(list):
    def __array__(self, dtype=None, copy=None):
        return np.array([7, 8], dtype)


class Bad:
    def __array__(self, dtype=None, copy=None):
        raise ValueError("no")


def show(name, f):
    try:
        r = f()
        print(name, r.shape, r.dtype, [type(v).__name__ for v in r.ravel()], r.tolist())
    except Exception as e:
        print(name, type(e).__name__, e)


kinds = np.vectorize(lambda x: type(x).__name__, otypes=[object])
twice = np.vectorize(lambda x: x * 2)
two = A([[1, 2], [3, 4]])
for q in ([A([1, 2, 3]), A([1, 2])], [A([1, 2]), A([3, 4.5])], [A(3), A(4)], [1, A([1, 2])], [A([1, 2]), 1], [A(3), A([1])],
          [two, [[1, 2], [3, 4]]], [two, [A([1, 2]), A([3, 4])]], [A([]), A([])], [A([None, "x"])], [A(["a", "b"]), A(["c", "d"])],
          (A([1, 2]), [3, 4]), [A([1, 2]), np.array([3, 4])], [np.array([1, 2]), A([3, 4])], [[A([1, 2])], [A([3, 4])]],
          [[A([1, 2])], [A([3])]], [B(), B()], [B(), [1, 2]], [Fraction(1, 2), A([1])], [A([[1], [2]]), A([[3], [4]]), [[5], [6]]]):
    show("object %r" % (q,), lambda: np.array(q, dtype=object))
    show("kinds %r" % (q,), lambda: kinds(q))
for q in ([A([1, 2]), A([3, 4])], [A([1, 2]), A([3, 4.5])], [[A([1, 2])], [A([3, 4])]], [A([1, 2]), [3, 4]], [B(), B()]):
    show("twice %r" % (q,), lambda: twice(q))
show("raises", lambda: np.array([Bad(), 1], dtype=object))


class Refuses(Bad):
    def __init__(self, *shape):
        self.shape = shape

    def __array__(self, dtype=None, copy=None):
        raise NotImplementedError("not here")

    def __iter__(self):
        return iter([1, 2])


for q in ([Refuses(2), 1], [Refuses(2), Refuses(2)]):
    show("refuses", lambda: np.array(q, dtype=object))
    show("refuses", lambda: kinds(q))
