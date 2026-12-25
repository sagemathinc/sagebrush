# The shape and casting checks of concatenate with out=, dtype= and casting=, over many operands.
import itertools
import numpy as np


def t(name, f):
    try:
        r = f()
        print(name, r.dtype.str, r.shape, r.tolist())
    except Exception as e:
        print(name, type(e).__name__, e)


shapes = [(), (0,), (2,), (3,), (0, 2), (2, 0), (1, 2), (2, 2), (2, 3), (1, 2, 2)]
for s, u in itertools.product(shapes, repeat=2):
    a, b = np.ones(s), np.zeros(u, int)
    for axis in (0, 1, -1, -3, None):
        n = (s, u, axis)
        t(n, lambda: np.concatenate([a, b], axis, dtype=float))
        t(n, lambda: np.concatenate([a, b], axis, out=np.zeros((4, 2))))
        t(n, lambda: np.concatenate([a, b], axis, out=np.zeros(4)))
t("none", lambda: np.concatenate([], dtype=float))
t("none, axis None", lambda: np.concatenate([], axis=None, dtype=float))
kinds = ["?", "i1", "u1", "i8", ">i4", "u8", "f4", ">f8", "f8", "c8", "O"]
for k, to in itertools.product(kinds, repeat=2):
    a = np.array([1, 0], dtype=k)
    for casting in ("no", "equiv", "safe", "same_kind", "unsafe"):
        if k in ("c8", "O") and to not in ("c8", "O") and casting == "unsafe":
            continue
        t((k, to, casting), lambda: np.concatenate([a, a], dtype=to, casting=casting))
        t((k, to, casting, "out"), lambda: np.concatenate([a, a], out=np.zeros(4, dtype=to), casting=casting))
# Bytes, which join as text.
b, s = np.array([b"a", b"bcd"]), np.array(["a", "bcd"])
for casting in ("no", "equiv", "safe", "same_kind", "unsafe"):
    for to in (str, "U2", "U3", "U5"):
        t(("bytes", to, casting), lambda: np.concatenate([b, b], dtype=to, casting=casting))
        t(("bytes, str", to, casting), lambda: np.concatenate([b, s], dtype=to, casting=casting))
        t(("bytes, rows", to, casting), lambda: np.vstack([b, b], dtype=to, casting=casting))
    t(("bytes, out", casting), lambda: np.concatenate([b, b], out=np.zeros(4, "U5"), casting=casting))
