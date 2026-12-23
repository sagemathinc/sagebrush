# Comparisons whose operands need care before the loop runs: a Python number beside a complex64 array (it is the nearest
# complex64 first), complex orderings with out=, where= and order=, transposed, reversed and Fortran-ordered string
# arrays against objects, and an array that __array__ gives, which a comparison leaves as it is.
import warnings, operator as O
import numpy as np
def show(f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try: r = f()
        except Exception as e: r = type(e).__name__
    return r.tolist() if hasattr(r, "tolist") else r, [str(x.message) for x in w]
OPS = ("eq", "ne", "lt", "le", "gt", "ge")
z = np.array([[.1, .2, 1], [2, .1 + 1j, np.nan]], np.complex64)
m = np.array([[True, False, True], [True, True, False]])
for a in (z, z.T, z[:, ::-1], z.astype(complex), z[0, 0], z.real):
    for q in (.1, .1 + 1j, 1, True, 1j, 2**70, np.float64(.1), np.float32(.1), np.complex64(.1), np.complex128(.1), np.array(.1), [.1, .2] if a.shape == (3, 2) else [.1, .2, 1]):
        print(type(a).__name__, a.shape, a.dtype, repr(q), *[(show(lambda: getattr(O, p)(a, q)), show(lambda: getattr(O, p)(q, a))) for p in OPS])
for f in (np.less, np.less_equal, np.greater, np.greater_equal, np.equal, np.not_equal):
    for q in (.1, 1j, 2**70, np.array([.1, 1, 2]), np.array([.1, 1, 2], np.float32), None):
        o = np.zeros((2, 3), bool)
        print(f.__name__, repr(q), show(lambda: f(q, z, out=o)), show(lambda: f(z, q, where=m, out=o)), show(lambda: f(z, q, where=m[0], out=np.ones((2, 3), bool), order="F")))
    print(f.__name__, [show(lambda: f(z[1, 2], q, where=w, out=np.ones((), bool))) for q in (.1, 1j) for w in (True, False)])
# (each sum rounds the float32 nearest the Python number plus an element)
b = np.arange(1, 400, dtype=np.float32) / 7
b = (b - 1j * b[::-1]).astype(np.complex64)
for q in (.1, .1 + .3j, 1 / 3, -7.7, 3, np.float32(.1), np.float64(.1)):
    print(repr(q), [(sum((x := f(b, q)).tobytes()), sum(f(q, b).tobytes()), str(x.dtype)) for f in (np.add, np.subtract, np.multiply, np.divide)])
s = np.array([["a", "b", "1"], ["c", "None", "a"]])
for n, a in (("C", s), ("T", s.T), ("F", np.array(s.tolist(), order="F")), ("rev", s[:, ::-1]), ("revT", s.T[::-1]), ("col", s[:, 1:2]), ("3d", s[None].transpose(2, 0, 1)), ("step", s[:, ::2].T), ("0", s[:0].T)):
    for q in (None, "a", {}, ["a", None], ["a", "b", None], np.array([[None], ["a"]], object), np.array([["1", b"a", 2.5]], object)):
        print(n, repr(q), *[(show(lambda: getattr(O, p)(a, q)), show(lambda: getattr(O, p)(q, a))) for p in OPS])
class W:
    def __init__(s, a): s.a = a
    def __array__(s, dtype=None, copy=None): return s.a
for a in (np.arange(3), np.array([.1, 1, 2]), np.array(["1", "2", "3"]), np.array([1, b"2", 3], object), np.int64(1)):
    w = np.array([1, b"2", 3], object)
    print(show(lambda: a == W(w)), show(lambda: W(w) != a), show(lambda: np.equal(a, W(w))), w.tolist())
