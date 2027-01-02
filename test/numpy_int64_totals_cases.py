# Sums, products and sums of products of int64 and uint64 past 2**53, each a single number: exact in 64 bits, wrapped
# round as NumPy wraps it. The expected output, numpy_int64_totals_cases.out, is NumPy 2.5.1's for this file.
import warnings
import numpy as np

warnings.simplefilter("ignore")


def show(label, f):
    try:
        x = f()
    except Exception as e:
        return print(label, type(e).__name__, e)
    print(label, repr(x), type(x).__name__)


i, u = np.int64, np.uint64
odd = np.array([2**52 + 1, 2**52 + 2, 2**52 + 4, -6], i)
high = np.array([2**62, 2**62 - 2**10, 5, 11], i)  # (just below 2**63)
over = np.array([2**62, 2**62, 7], i)  # (2**63 + 7: wraps)
low = np.array([-2**62, -2**62, -3], i)  # (-2**63 - 3: wraps)
edge = np.array([-2**62, -2**62], i)
un = np.array([2**63, 2**62, 2**62 - 2**11, 9], u)
uover = np.array([2**63, 2**63, 2**53 - 1, 4], u)
one = np.array([3, -5, 7, 9], i)
for name, a in [("odd", odd), ("high", high), ("over", over), ("low", low), ("edge", edge), ("un", un), ("uover", uover)]:
    n = len(a)
    w = np.arange(1, n + 1).astype(a.dtype)
    show(name + " sum", lambda: a.sum())
    show(name + " np.sum axis", lambda: np.sum(a, axis=0))
    show(name + " add.reduce", lambda: np.add.reduce(a))
    show(name + " nansum", lambda: np.nansum(a))
    show(name + " initial", lambda: a.sum(initial=3))
    show(name + " where", lambda: np.sum(a, where=np.arange(n) != 1))
    show(name + " where initial", lambda: np.sum(a, where=np.arange(n) != 0, initial=2))
    show(name + " reversed", lambda: a[::-1].sum())
    show(name + " two axes", lambda: np.stack([a, a[::-1], a]).sum())
    show(name + " two axes named", lambda: np.stack([a, a[::-1], a]).T.sum(axis=(0, 1)))
    show(name + " prod", lambda: np.prod(a))
    show(name + " prod w", lambda: (a[:2] - a.dtype.type(1 << 20)).prod())
    show(name + " multiply.reduce", lambda: np.multiply.reduce(a[1:]))
    show(name + " prod initial", lambda: np.prod(a[-2:], initial=5))
    show(name + " prod where", lambda: np.prod(a, where=np.arange(n) != 1))
    show(name + " dot", lambda: a.dot(w))
    show(name + " np.dot", lambda: np.dot(w, a))
    show(name + " matmul", lambda: a @ w)
    show(name + " np.matmul", lambda: np.matmul(a[::-1], w))
    show(name + " vdot", lambda: np.vdot(a, w))
    show(name + " inner", lambda: np.inner(a, w))
    show(name + " self dot", lambda: a @ a)
    show(name + " tensordot", lambda: np.tensordot(a, w, 1)[()])
    show(name + " tensordot 2", lambda: np.tensordot(np.stack([a, w]), np.stack([w, a]))[()])
    show(name + " einsum", lambda: np.einsum("i,i", a, w))
    show(name + " einsum 1", lambda: np.einsum("i->", a))
    show(name + " einsum 3", lambda: np.einsum("i,i,i", a, w, a))
    show(name + " einsum ij", lambda: np.einsum("i,j->", a, w))
    show(name + " trace", lambda: np.trace(np.diag(a)))
    show(name + " a.trace", lambda: np.diag(a).trace())
    show(name + " [()]", lambda: a.sum()[()])
    show(name + " into int64", lambda: np.sum(a, dtype=i))
    show(name + " into uint64", lambda: np.sum(a, dtype=u))
small = np.array([2**31 - 1, 2**31 - 2, -2**31, 2**31 - 3], np.int32)
for t in (np.int8, np.int16, np.int32):
    x = np.array([np.iinfo(t).max] * 11 + [3], t)
    show("%s sum" % t.__name__, lambda: x.sum())
    show("%s prod" % t.__name__, lambda: x.prod())
    show("%s prod dtype" % t.__name__, lambda: x.prod(dtype=t))
for t in (np.uint8, np.uint16, np.uint32):
    x = np.array([np.iinfo(t).max] * 11 + [3], t)
    show("%s prod" % t.__name__, lambda: x.prod())
show("int32 dtype int64", lambda: np.add.reduce(small, dtype=i))
show("int32 with int64 dot", lambda: small @ np.array([2**30, 2**30, 1, 3], i))
show("bool with int64 dot", lambda: np.array([True, False, True]) @ over)
show("int64 with uint64", lambda: one @ np.array([2**60, 1, 2, 3], u))
show("int64 with float64", lambda: odd @ np.array([1.0, 1.0, 1.0, 1.0]))
show("sum as float64", lambda: odd.sum(dtype=np.float64))
show("mean", lambda: over.mean())
show("empty sum", lambda: np.array([], i).sum())
show("empty prod", lambda: np.array([], u).prod())
show("empty dot", lambda: np.array([], i) @ np.array([], i))
show("empty initial", lambda: np.array([], i).sum(initial=2**60))
show("0-d sum", lambda: np.array(2**60, i).sum())
show("2-d of one", lambda: np.array([[2**60]], i).sum())
show("factorial 25", lambda: np.arange(1, 26).prod())
show("factorial 20", lambda: np.arange(1, 21).prod())
show("cancels", lambda: np.array([2**62, 2**62, 1, -2**62, -2**62], i).sum())
show("cancels rows", lambda: np.array([[2**52, 1], [2**52, 2], [1, 3], [-2**52, 4], [-2**52, 5]], i).sum(axis=0))
show("cancels matmul", lambda: np.array([[2**40, 1, -2**40]], i) @ np.array([[2**14, 1], [5, 6], [2**14, 1]], i))
f = np.array([2.5, -1.75, 3.99])
g = np.array([2.0, 1.5, -0.5])
k = np.array([3, 2**53 - 3, 5], i)
h = np.array([[1.5, 2.0], [3.0, -4.5]])
for t, f, h in ((i, f, h), (u, abs(f), abs(h))):
    e = lambda s, *a: lambda: np.einsum(s, *a, dtype=t, casting="unsafe")
    show("einsum of floats", e("i,i->", f, g))
    show("einsum of one float operand", e("i->", f))
    show("einsum of float32 and bool", e("i,i->", f.astype(np.float32), np.array([True, False, True])))
    show("einsum of three, floats and integers", e("i,i,i->", f, k, g))
    show("einsum of floats, a table", e("i,j->", f, k))
    show("einsum of floats, a trace", e("ii->", h))
    show("einsum of floats, same_kind", lambda: np.einsum("i,i->", f, g, dtype=t, casting="same_kind"))


class Whole:
    def __init__(self, v):
        self.v = v

    def __int__(self):
        return self.v


m = np.array([3, -(2**53)], i)
for t, big in ((i, 2**62 + 1), (u, 2**63 + 9)):
    for label, x in (("an object", Whole(big)), ("its own type", t(big)), ("another type", (u if t is i else i)(2**62 + 1)),
                     ("a float", 2.0**60), ("a bool", True), ("a 0-d array", np.array(7, np.int16)), ("a NumPy float", np.float64(3.0))):
        show("%s initial %s" % (t.__name__, label), lambda: np.sum(m, initial=x, dtype=t))
        show("%s initial %s, prod" % (t.__name__, label), lambda: np.prod(np.array([3, 5], i), initial=x, dtype=t))
        show("%s initial %s, reduce" % (t.__name__, label), lambda: np.add.reduce(m, initial=x, dtype=t))
        show("%s initial %s, where" % (t.__name__, label), lambda: np.sum(m, initial=x, dtype=t, where=[True, False]))
