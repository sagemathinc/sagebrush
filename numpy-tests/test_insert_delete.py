# np.insert and np.delete: positions as an integer, a list, an array, a slice, a mask, of every shape, their values broadcast,
# the errors, the result's type and memory order. As NumPy 2.5.1.
import random
import numpy as np


def said(f, order=True):
    try:
        r = f()
    except Exception as e:
        # (which of two words NumPy finds for values that don't fit depends on the type)
        return "%s: %s" % (type(e).__name__, "values that don't fit" if "broadcast" in str(e) else e)
    return "%s %s %s %s %s %s" % (type(r).__name__, r.dtype, r.shape, r.strides if r.size and order else "", r.flags.fnc if order else "", r.tolist())


rnd = random.Random(7)
A = [np.arange(5), np.arange(6.).reshape(2, 3), np.asfortranarray(np.arange(6).reshape(2, 3)), np.arange(24).reshape(2, 3, 4),
     np.arange(24).reshape(2, 3, 4).transpose(2, 0, 1), np.array(["a", "bcd", "e"]), np.array([1, "x", None], object), np.array(7),
     np.zeros((0, 3)), np.zeros(0, int), [1, 2, 3], np.arange(6)[::-2], np.array([True, False]), np.matrix([[1, 2], [3, 4]]),
     np.arange(4, dtype="i1"), np.array([1 + 2j, 3])]
for x in A:
    y = np.asarray(x)
    for ax in (None, *range(y.ndim), -1, 5):
        n = y.size if ax is None else y.shape[ax] if -y.ndim <= ax < y.ndim else 3
        P = [0, 1, -1, n, n + 1, -n - 1, [0], [n], [0, n], [-1, 0], [1, 1, 0], [], (0, 1), np.array(1), np.array([1]), np.array([0, 1], "i1"),
             np.array([], int), np.array([]), slice(0, 2), slice(None, None, 2), slice(None, None, -1), slice(5, 1), slice(-2, None),
             np.arange(n) % 2 == 0, np.array([True] * (n + 1)), 1.0, [1.0], [0.5, 1], "a", None, [[0, 1]], np.int64(1), [n + 3, 0], 2 ** 70]
        for p in P:
            v = rnd.choice([9, [9], [8, 9], 2.7, [[7], [8]], np.arange(3), np.arange(2), np.arange(6).reshape(2, 3), "zz", [], np.arange(4)])
            print(repr(p), ax, repr(v), "|", said(lambda: np.insert(x, p, v, axis=ax)), "|", said(lambda: np.insert(x, p, 5, axis=ax)), "|",
                  said(lambda: np.delete(x, p, axis=ax), False))
a = np.arange(5)
r = np.delete(a, slice(0, 0)); r[0] = 9; print(a); r = np.insert(a, [], []); r[0] = 9; print(a)
p = np.array([-1, 0]); np.insert(a, p, 1); print(p)
for q in (np.True_, np.False_, True, False, np.array(True), np.array([True]), np.array([[True]]), np.int64(1), np.uint8(2), np.array(1), np.array([1]), np.float64(1), 1.0, None, "1"):
    for a in (np.arange(1), np.arange(4), np.arange(6).reshape(2, 3)):
        for f in (np.delete, lambda a, q, *ax: np.insert(a, q, 9, *ax)):
            for ax in ((), (0,)):
                try:
                    print(repr(q), a.shape, ax, f(a, q, *ax).tolist())
                except Exception as e:
                    print(repr(q), a.shape, ax, type(e).__name__, str(e)[:60])
