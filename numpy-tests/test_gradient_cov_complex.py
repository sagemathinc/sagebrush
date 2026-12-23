"""gradient, ediff1d, cov and corrcoef: complex data, the result's dtype, boolean input, weights, ddof beyond the
samples, empty input and the refusals (#23390, #3021), each with its warnings, but for the arithmetic's own (a division by
zero, an invalid value) and mean's on no samples, which the runtime does not give. A covariance is rounded to five digits: its last bit is dot's."""
import itertools
import warnings
from decimal import Decimal
from fractions import Fraction

import numpy as np


def show(label, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            r = r if isinstance(r, tuple) else (r,)
            if label.startswith(("cov", "corr")):
                r = [np.round(x, 5) for x in r]
            r = "; ".join("%s %s %s %r" % (type(x).__name__, x.dtype, x.shape, x) for x in r) or "()"
        except Exception as e:
            r = type(e).__name__ + ": " + str(e)
    print(label, "|", r, "|", [(x.category.__name__, str(x.message)) for x in w
                              if "encountered in" not in str(x.message) and str(x.message) != "Mean of empty slice"])


# the examples of the two issues
show("complex", lambda: np.gradient(np.array([1 + 1j, 2 - 1j, 3j])))
show("imaginary", lambda: np.gradient(np.arange(4) * 1j))
show("float32", lambda: np.gradient(np.array([1, 2, 4], dtype=np.float32)))
show("ediff1d float32", lambda: np.ediff1d(np.array([1, 2, 4], dtype=np.float32), to_begin=9))
show("bool", lambda: np.gradient(np.array([True, False, True])))
show("ediff1d bool", lambda: np.ediff1d(np.array([True, False])))
show("cov ddof", lambda: np.cov([0, 1], ddof=3))
show("cov empty", lambda: np.cov(np.empty((0, 2)), [0, 1]))
show("corrcoef empty", lambda: np.corrcoef(np.empty((0, 2)), [0, 1]))
show("cov complex list", lambda: np.cov([0, 1j]))
show("cov complex", lambda: np.cov(np.array([0, 1j])))
show("cov half ddof", lambda: np.cov([0, 1], ddof=.5))
show("cov 3-d", lambda: np.cov(np.zeros((1, 1, 1))))
show("cov fweights", lambda: np.cov([0, 1], fweights=[1, 2]))
show("corrcoef dtype", lambda: np.corrcoef([0, 1], dtype=np.float32))
show("corrcoef scalar", lambda: np.corrcoef([0, 1]))

# gradient: data x spacing x keywords
Z = np.arange(12).reshape(3, 4)
F = {"ints": [1, 4, 9, 16], "f4": np.array([1, 4, 9], np.float32),
     "u1": np.array([1, 250, 3], np.uint8), "bools": np.array([True, False, True, True]), "complex": [1j, 2, 3 + 1j],
     "c8": np.array([1, 2j, 3, 4 - 1j], np.complex64), "complex 2-d": (Z ** 2) * (1 - 2j), "f4 2-d": (Z ** 2).astype(np.float32),
     "F order": np.asfortranarray(Z ** 2 * 1j), "one": [1], "0-d": 3.0, "empty": [], "nan": [1., np.nan, 2, 5],
     "3-d": np.arange(27).reshape(3, 3, 3) ** 2, "strided": (np.arange(8) * 1j)[::2]}
H = {"none": (), "2": (2,), "f4 step": (np.float32(.5),), "3 coords": ([0, 1, 3],),
     "4 coords": ([0, 1, 3, 4],), "even coords": ([0, 2, 4, 6],), "two": (1, 2), "two coords": ([0., 1, 3], [0, 1, 3, 5]),
     "mixed": (2, [0, 1, 3, 5]), "u1 coords": (np.array([5, 3, 0], np.uint8),), "f4 coords": (np.array([0, 1, 3, 4], np.float32),),
     "complex coords": ([0, 1j, 3, 4],), "2-d coords": ([[0, 1], [2, 3]],), "three": (1, 2, 3)}
for (fn, f), (hn, h) in itertools.product(F.items(), H.items()):
    for k in ({}, {"edge_order": 2}, {"axis": 0}, {"axis": -1, "edge_order": 2}, {"axis": (1, 0)}):
        show("gradient %s, %s, %s" % (fn, hn, k), lambda: np.gradient(f, *h, **k))
for k in ({"axis": ()}, {"axis": 2}, {"axis": (0, 0)}, {"edge_order": 3}, {"edge_order": 0}):
    show("gradient %s" % k, lambda: np.gradient(Z, **k))
for f in (F["complex"], F["c8"], F["complex 2-d"]):
    for k in ({}, {"edge_order": 2}):
        show("complex step, %s" % k, lambda: np.gradient(f, 2j, **k))
for f in ([1, 2, 4], np.array([1, 2, 4], np.float32), [[1, 2, 4], [2, 5, 9], [3, 0, 1]], [1j, 2, 4]):
    for hn, h in (("1j", 1j), ("complex128", np.complex128(1j)), ("complex64", np.complex64(1j)), ("0-d", np.array(1j)),
                  ("coords", [0, 1j, 3])):
        for k in ({}, {"edge_order": 2}, {"edge_order": 2, "axis": 0}):
            show("gradient %s, complex step %s, %s" % (np.asarray(f).dtype, hn, k), lambda: np.gradient(f, h, **k))
show("Fraction coords", lambda: np.gradient([1., 2, 4], [Fraction(1, 2), 1, 2]))
show("Decimal step", lambda: np.gradient([1., 2, 4], Decimal(2)))
show("big coords", lambda: np.gradient([1., 2, 4], [0, 1, 2 ** 64]))
LARGE = [2 ** 62, 2 ** 62 + 4, 3]
show("large integers", lambda: np.gradient(LARGE, [0, 1, 3]))
show("large coords", lambda: np.gradient([1, 2, 4], [0, 2 ** 60, 2 ** 62]))
show("cov of large integers", lambda: np.cov(LARGE) / 2. ** 120)
show("cov with large integers", lambda: np.cov([[1, 2, 4]], LARGE) / 2. ** 120)
show("corrcoef with large integers", lambda: np.corrcoef([1, 2, 4j], LARGE))
for v in (["1", "2"], [1, None], [b"1", b"2"]):
    for g in (np.cov, np.corrcoef, np.gradient):
        try:
            g(np.array(v, object))
            print(v, g.__name__, "accepted")
        except TypeError:
            print(v, g.__name__, "TypeError")
show("object data", lambda: np.gradient(np.array([1, 2.5, 4], object)))
show("Fraction data", lambda: np.gradient([Fraction(1, 2), 3, 5], [0, 1, 3]))
show("the input is kept", lambda: (lambda a: (np.gradient(a), a))(np.array([1, 2j, 4])))

# ediff1d: data x ends
E = {"ints": [1, 2, 4], "f4": np.array([1, 2, 4], np.float32), "u1": np.array([5, 3, 4], np.uint8), "complex": [1j, 2, 5],
     "c8": np.array([1j, 2, 5], np.complex64), "bools": [True, False, True], "one": [7], "empty": [], "2-d": [[1, 2], [4, 9]],
     "0-d": 5}
B = {"9": 9, "-1": -1, "300": 300, "float": 1.5, "complex": 2j, "list": [7, 8], "f8": np.array([1.5]), "2-d": [[1, 2], [3, 4]],
     "empty": [], "bool": True, "text": "a"}
for en, e in E.items():
    show("ediff1d %s" % en, lambda: np.ediff1d(e))
    for bn, b in B.items():
        show("ediff1d %s, to_begin %s" % (en, bn), lambda: np.ediff1d(e, to_begin=b))
        show("ediff1d %s, to_end %s" % (en, bn), lambda: np.ediff1d(e, to_end=b))
        show("ediff1d %s, both %s" % (en, bn), lambda: np.ediff1d(e, b, [1]))

for en, e in {"objects": np.array([1, 3, 7], object), "large": [2 ** 80, 2 ** 80 + 1], "Fraction": [Fraction(1, 2), Fraction(3), 5],
              "Decimal": [Decimal("1.5"), Decimal(4)], "mixed": np.array([1, 2.5, 1j], object), "one": np.array([1], object),
              "none": np.array([], object), "2-d": np.array([[1, 3], [6, 10]], object), "True": np.array([True, False], object),
              "text": ["b", "c"], "text objects": np.array(["b", "c"], object)}.items():
    for bn, b in ({"none": None} | {k: B[k] for k in ("9", "float", "list", "empty", "text")} | {"Fraction": Fraction(1, 3)}).items():
        show("ediff1d %s, to_begin %s" % (en, bn), lambda: np.ediff1d(e, to_begin=b))
        show("ediff1d %s, to_end %s" % (en, bn), lambda: np.ediff1d(e, to_end=b))

# equal samples in single precision: no residue of the mean's rounding
for v, n in itertools.product((1e10j, 1.1j, 1.1, .1 + .7j, 3.3e-5, 7.77 - 1.23j), (2, 3, 5, 7, 11, 20)):
    for dt in (np.complex64, np.float32):
        if dt is np.complex64 or type(v) is float:
            show("cov of %d times %r in %s" % (n, v, dt.__name__), lambda: np.cov([v] * n, dtype=dt))
            show("corrcoef of %d times %r in %s" % (n, v, dt.__name__), lambda: np.corrcoef([v] * n, dtype=dt))
show("corrcoef near equal", lambda: np.corrcoef([1.1, 1.1, 1.1000001], [1, 2, 3], dtype=np.complex64))

# cov and corrcoef: data x keywords
C = np.array([[1 + 2j, 0, 2], [1j, 3, 1 - 1j]])
M = {"complex": C, "c8": C.astype(np.complex64), "ints": [[1, 2, 3], [4, 5, 9]], "1-d": [1, 2, 4], "column": [[1], [2], [4]], "row": [[1, 2, 4]],
     "f4": np.array([[1, 2, 7], [3, 5, 4]], np.float32), "bools": np.array([[True, False, True], [False, True, True]]),
     "nan": [[1, np.nan, 2], [2, 3, 5]], "inf": [1., np.inf, 2], "constant": [[1, 1, 1], [2, 3, 4]], "no samples": [[]],
     "empty": [], "0 x 3": np.empty((0, 3)), "3 x 0": np.empty((3, 0)), "0-d": 5, "one sample": [[1.], [2.]]}
K = ({}, {"rowvar": False}, {"bias": True}, {"bias": True, "ddof": 1}, {"ddof": 0}, {"ddof": 2}, {"ddof": 3}, {"ddof": 5},
     {"ddof": -1}, {"ddof": 1.5}, {"ddof": 1.}, {"fweights": [1, 2, 1]}, {"aweights": [.25, .5, 1.25]},
     {"fweights": [1, 1, 2], "aweights": [1, 2, 3.]}, {"fweights": [1, 1, 2], "aweights": [1, 2, 3.], "ddof": 0},
     {"fweights": [1, 0, 0]}, {"fweights": [1.5, 1, 1]}, {"fweights": [-1, 1, 1]}, {"fweights": [1, 2]}, {"fweights": [[1, 2, 3]]},
     {"aweights": [[1, 2, 3]]}, {"aweights": [1, 2]}, {"aweights": [-1, 2, 3]}, {"aweights": [0, 0, 0]}, {"dtype": np.float32},
     {"dtype": np.float64}, {"dtype": np.complex64})
for (mn, m), k in itertools.product(M.items(), K):
    show("cov %s, %s" % (mn, k), lambda: np.cov(m, **k))
    if not set(k) - {"rowvar", "dtype"}:
        show("corrcoef %s, %s" % (mn, k), lambda: np.corrcoef(m, **k))
Y = {"ints": [1, 2, 5], "complex": [1, 3, 2j], "f4": np.array([1, 2, 5], np.float32), "short": [1, 2], "2-d": [[3, 1, 2], [0, 5, 1]],
     "column": [[1], [2], [5]], "0 x 3": np.empty((0, 3)), "3-d": np.zeros((1, 1, 3))}
for mn in ("complex", "ints", "1-d", "column", "f4", "0 x 3"):
    for (yn, y), k in itertools.product(Y.items(), ({}, {"rowvar": False})):
        show("cov %s with %s, %s" % (mn, yn, k), lambda: np.cov(M[mn], y, **k))
        show("corrcoef %s with %s, %s" % (mn, yn, k), lambda: np.corrcoef(M[mn], y, **k))
a = np.array([[1., 2, 4], [3, 5, 9]])
show("cov keeps its input", lambda: (np.cov(a), np.corrcoef(a), a))
