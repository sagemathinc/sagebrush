"""concatenate, stack, vstack and hstack with dtype=, out= and casting=: each operand cast by itself under the casting
rule, out's shape checked and out filled and returned; lists of matrices as well.
"""
import warnings

import numpy as np

warnings.simplefilter("ignore")


def t(e, **env):
    try:
        r = eval(e, dict(globals(), **env))
        print(e, "->", type(r).__name__, " ".join(repr(r).split()))
    except Exception as x:
        print(e, "->", type(x).__name__, x)


def filled(f, x, axis, shape, dt, **kw):
    q = np.zeros(shape, dt)
    r = f(x, axis, q, **kw)
    return r is q, q


a = np.array([[-1, 300], [3, 4]])
f, b, c, i1, m = a * 1.5, a > 1, a * 1j, a.astype("i1"), np.matrix(a)
s, o = np.array([["a", "bcd"]]), a.astype(object)
# (uint64 values past 2**53, -1 cast unsafely, are refused here)
DTYPES = ("int", "float", "'U1'", "'U4'", "str", "object", "bool", "'f4'", "'i1'", "complex", "'u8'")
PAIRS = ("[a, a]", "[a, f]", "[f, b]", "[s, a]", "[o, f]", "[c, i1]", "[m, a]", "[[m, m]]", "[[m, m], [f, f]]", "[[1, 2]]")
for x in PAIRS:
    for d in DTYPES:
        t("np.concatenate(%s, dtype=%s)" % (x, d))
        t("np.concatenate(%s, dtype=%s, casting='unsafe')" % (x, d) if d != "'u8'" and x != "[s, a]" else "0")
        t("filled(np.stack, %s, 0, (2, 2, 2), %s)" % (x, d))
        t("filled(np.stack, %s, 0, (1, 2, 2, 2), %s)" % (x, d))
        t("filled(np.concatenate, %s, 0, (4, 2), %s)" % (x, d))
        t("filled(np.concatenate, %s, 0, (2, 2, 2), %s, casting='unsafe')" % (x, d) if d != "'u8'" and x != "[s, a]" else "0")
    for g in ("vstack", "hstack", "stack"):
        t("np.%s(%s, dtype='U4')" % (g, x))
        t("np.%s(%s, dtype=int)" % (g, x))
        if g != "stack" or x != "[m, a]":
            t("np.%s(%s, dtype='f4', casting='safe')" % (g, x))
    t("np.concatenate(%s, casting='no')" % x)
for e in """np.concatenate([a, a], out=np.zeros((4, 2)), dtype=int)
np.stack([a, a], out=np.zeros((2, 2, 2)), dtype=int)
np.stack([a, a], out=np.zeros((2, 2)))
np.stack([[m, m]], 0, np.zeros((2, 2), int))
np.concatenate([a, f[:, :1]], dtype='u1')
np.concatenate([a, f[:, :1]], out=np.zeros(3))
np.concatenate([a, a], axis=None, out=np.zeros((4, 2)))
np.concatenate([a, a], axis=None, out=np.zeros(7))
np.concatenate([a, a], axis=None, out=np.zeros(8))
np.concatenate([a, a], out=np.zeros((2, 4)))
np.concatenate([a, a], out=[1])
np.concatenate([a, a], out=(np.zeros((4, 2)),))
np.concatenate([a], casting='bad')
np.vstack([f, f], casting='bad')
np.hstack([f, f], casting=None)
np.concatenate([], dtype=int)
np.concatenate([a, f], dtype='>f4')
np.vstack([i1, i1], dtype='>i2').dtype.str
np.concatenate([a.astype('>i8'), a.astype('>i8')], dtype='>i8').dtype.str
np.concatenate([a.astype('>i8')], dtype='<i8', casting='no')
np.concatenate([a.astype('>i8')], dtype='<i8', casting='equiv')
filled(np.stack, [a, a], 0, (2, 2, 2), '>i8')
np.stack([], out=1)
np.concatenate([o, o], dtype=str)
np.concatenate([a, [[]]], dtype=float)
np.concatenate([a, a], out=a.repeat(2, 0))""".split("\n"):
    t(e)
