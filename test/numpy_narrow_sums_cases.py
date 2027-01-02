# Sums in a dtype of 32 bits or fewer whose true total passes 2**53, where a double no longer holds it: wrapped at each
# step, as fixed-width integers. The expected output, numpy_narrow_sums_cases.out, is NumPy 2.5.1's for this file.
import numpy as np


def show(label, f):
    x = f()
    print(label, x.tolist(), x.dtype)


def into(f, shape, t):
    out = np.zeros(shape, t)
    f(out)
    return out


# many values of the dtype itself: 2**21 of them near 2**32, or 2**22 near 2**31, are enough
for t, v, n in ((np.uint32, 2**32 - 3, 2**21 + 9), (np.int32, 2**31 - 6, 2**22 + 9), (np.int32, -2**31 + 4, 2**22 + 9)):
    a = np.full(n, v, t)
    a[1], a[-1] = 6, 10
    name = "%s %d" % (t.__name__, v)
    show(name + " sum", lambda: a.sum(dtype=t))
    show(name + " backwards", lambda: a[::-1].sum(dtype=t))
    show(name + " where", lambda: np.sum(a, dtype=t, where=a != 6, initial=5))
    show(name + " cumsum", lambda: a.cumsum(dtype=t)[-2:])
    show(name + " add.accumulate", lambda: np.add.accumulate(a, dtype=t)[-2:])
    show(name + " einsum i->", lambda: np.einsum("i->", a))
    show(name + " einsum i,i", lambda: np.einsum("i,i", a, np.ones(n, t)))
    show(name + " nansum", lambda: np.nansum(a, dtype=t))
    two = np.stack([a, a[::-1]])
    show(name + " rows", lambda: two.sum(axis=1, dtype=t))
    show(name + " columns", lambda: two.T.sum(axis=0, dtype=t, keepdims=True))
    show(name + " einsum ij->", lambda: np.einsum("ij->", two))
    show(name + " to int16", lambda: a.sum(dtype=np.int16))
# a few 64-bit values into every smaller dtype
wide = np.array([2**61, 7, -2**60, 2**54 + 12, 2**53, -9, 2**57 - 2**6], np.int64)
high = np.array([2**63 + 2**13, 5, 2**61, 2**64 - 2**12, 13], np.uint64)
for a in (wide, high):
    n = len(a)
    for t in (np.int8, np.uint8, np.int16, np.uint16, np.int32, np.uint32):
        name = "%s to %s" % (a.dtype, t.__name__)
        two = np.stack([a, a[::-1], a])
        show(name + " sum", lambda: a.sum(dtype=t))
        show(name + " rows", lambda: two.sum(axis=1, dtype=t))
        show(name + " columns", lambda: two.sum(axis=0, dtype=t))
        show(name + " both", lambda: two.sum(axis=(0, 1), dtype=t))
        show(name + " where", lambda: a.sum(dtype=t, where=np.arange(n) != 1))
        show(name + " initial", lambda: a.sum(dtype=t, initial=4))
        show(name + " out", lambda: into(lambda out: np.sum(a, dtype=t, out=out), (), t))
        show(name + " add.reduce", lambda: np.add.reduce(a, dtype=t))
        show(name + " add.reduceat", lambda: np.add.reduceat(a, [0, 3], dtype=t))
        show(name + " cumsum", lambda: a.cumsum(dtype=t))
        show(name + " cumsum columns", lambda: two.cumsum(axis=0, dtype=t))
        show(name + " cumsum out", lambda: into(lambda out: np.cumsum(a, dtype=t, out=out), n, t))
        show(name + " add.accumulate", lambda: np.add.accumulate(a, dtype=t))
        show(name + " nancumsum", lambda: np.nancumsum(a, dtype=t))
        show(name + " cumulative_sum", lambda: np.cumulative_sum(a, dtype=t))
        show(name + " trace", lambda: np.trace(np.diag(a), dtype=t))
        show(name + " nansum", lambda: np.nansum(a, dtype=t))
        show(name + " einsum i->", lambda: np.einsum("i->", a, dtype=t, casting="unsafe"))
        show(name + " einsum ij->", lambda: np.einsum("ij->", two, dtype=t, casting="unsafe"))
        show(name + " einsum i,i", lambda: np.einsum("i,i", a, a, dtype=t, casting="unsafe"))
# in bool a sum is an or, each value first made a bool
q = np.array([[4, 0, -4], [0, 0, 0]])
show("bool", lambda: q.sum(dtype=bool))
show("bool rows", lambda: q.sum(axis=1, dtype=bool))
show("bool where", lambda: q.sum(dtype=bool, where=q != 0))
show("bool cumsum", lambda: q.cumsum(dtype=bool))
