"""scipy.linalg.qz and ordqz as SciPy 1.18.1: arguments, types, errors, factors and spectra.

Regenerate the .expected file with CPython 3.14.10, NumPy 2.5.1 and SciPy
1.18.1, OPENBLAS_NUM_THREADS=1 and OPENBLAS_CORETYPE=Haswell, without the
" ** On entry to" lines LAPACK itself prints. "spectrum" rows
hold homogeneous eigenvalues (alpha, beta) and are compared as multisets.
The other rows compare entry by entry, to rounding: their pencils are small
and well conditioned, where the order, signs and phases of LAPACK's factors
are reproducible. scipy_qz_properties.py checks the rest. The pencils of
"docs" rows are SciPy's docstring examples (see NOTICE.md).
"""
import sys
sys.tracebacklimit = 0
import json
import warnings
import numpy as np
from scipy.linalg import LinAlgWarning, ordqz, qz


def encode(x):
    if isinstance(x, (tuple, list)):
        return [encode(v) for v in x]
    if x is None or isinstance(x, (str, bool, int)):
        return x
    a = np.asarray(x)
    if a.dtype.kind in "iub":
        return [a.dtype.name, list(a.shape), str(a.tolist())]
    # (json has no NaN: a string, compared exactly)
    parts = [[v if v == v else "nan" for v in part.ravel().tolist()]
             for part in ((a.real, a.imag) if a.dtype.kind == "c" else (a,))]
    return [a.dtype.name, list(a.shape)] + parts


def row(name, x):
    print(name, json.dumps(encode(x)))


def attempt(name, f, *args, **kwargs):
    """f's result, or its error, and the warnings SciPy gives either way."""
    with warnings.catch_warnings(record=True) as seen:
        warnings.simplefilter("always")
        try:
            result = f(*args, **kwargs)
        except Exception as e:
            result = [type(e).__name__, str(e)]
    # (SciPy 1.18 also deprecates bool arrays here; Sagebrush's scipy.linalg doesn't warn of that anywhere yet)
    kept = [[w.category.__name__, str(w.message)] for w in seen if issubclass(w.category, LinAlgWarning)]
    row(name, [result, kept])


def layout(name, f, *args, **kwargs):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        result = f(*args, **kwargs)
    print(name, json.dumps([type(result).__name__] + [[x.dtype.name, list(x.shape)] for x in result]))


def spectrum(name, a, b, output="real"):
    aa, bb, alpha, beta, q, z = ordqz(a, b, sort=lambda x, y: x != x, output=output)
    pairs = np.stack([alpha.real, alpha.imag, np.asarray(beta).real]).T
    print("spectrum", name, json.dumps(pairs.tolist()))


def positive(result):
    """Rows of AA and BB and columns of Q negated where BB's diagonal is negative: LAPACK leaves such signs in the
    2 x 2 blocks it reorders, against the documented form, and Sagebrush doesn't."""
    aa, bb, alpha, beta, q, z = result
    if aa.dtype.kind != "c":
        sign = np.where(np.diag(bb) < 0, -1., 1.)
        aa, bb, q = aa * sign[:, None], bb * sign[:, None], q * sign
    return aa, bb, alpha, beta, q, z


A = np.array([[1, 2, -1], [5, 5, 5], [2, 4, -8]])
B = np.array([[1, 1, -3], [3, 1, -1], [5, 6, -2]])
C = np.array([[2, 5, 8, 7], [5, 2, 2, 8], [7, 5, 6, 6], [5, 4, 4, 8]])
D = np.array([[0, 6, 0, 0], [5, 0, 2, 1], [5, 2, 6, 6], [4, 7, 7, 7]])
E = np.eye(2)
S = [[1., 2.], [-3., 1.]]
SORTS = ("lhp", "rhp", "iuc", "ouc")

# ---- factors
# (The complex form of the docs' qz pencil isn't here: which eigenvalue of a conjugate pair the first shift takes
# is a tie that rounding decides, and the factors follow it.)
for output in ("real", "complex", "r", "c"):
    if output in ("real", "r"):
        row("docs-qz-" + output, qz(A, B, output=output))
    for sort in SORTS:
        row("docs-ordqz-%s-%s" % (output, sort), positive(ordqz(C, D, sort=sort, output=output)))
row("docs-ordqz-default", positive(ordqz(C, D)))
row("callable-real", positive(ordqz(C, D, sort=lambda a, b: a.imag != 0)))
row("callable-complex", positive(ordqz(C, D, sort=lambda a, b: abs(a) < 3 * abs(b), output="complex")))
row("callable-one-of-a-pair", positive(ordqz(C, D, sort=lambda a, b: a.imag < 0)))
row("callable-all", positive(ordqz(C, D, sort=lambda a, b: np.ones(4, dtype=bool))))
row("callable-none", positive(ordqz(C, D, sort=lambda a, b: [0, 0, 0, 0])))
row("callable-list", positive(ordqz(C, D, sort=lambda a, b: [.5, 1.5, 0, 1])))
row("complex-input", qz(A + 1j * B.T, B - 1j * A))
row("complex-a", qz(A + 1j * B.T, B))
row("complex-b", qz(A, B - 1j * A))
for sort in SORTS:
    row("complex-input-" + sort, positive(ordqz(C + 1j * D.T, D - 1j * C, sort=sort)))
rng = np.random.RandomState(3)
for n in (2, 3, 4, 5, 6):
    P, Q = rng.randint(-9, 10, (n, n)), rng.randint(-9, 10, (n, n))
    row("integer-%d" % n, qz(P, Q))
    if n != 3:  # (there a tie in the exchange of blocks decides signs)
        row("integer-%d-ouc" % n, positive(ordqz(P, Q, sort="ouc")))
    row("integer-complex-%d" % n, qz(P + 1j * Q.T, Q))
row("order-one", positive(ordqz([[-2.]], [[-1.]])))
row("order-one-zero", positive(ordqz([[0.]], [[0.]])))
row("order-one-complex", positive(ordqz([[3 + 4j]], [[2j]])))
row("triangular", qz(np.triu(C), np.triu(D + 1)))
row("triangular-negative-b", qz(np.triu(C), -np.triu(D + 1)))
row("permuted-triangular", qz(np.tril(C), np.tril(D + 1)))
row("infinite-order-one", positive(ordqz([[5.]], [[0.]], sort="ouc")))
row("infinite-diagonal", positive(ordqz(np.diag([1., 0, 0, 2]), np.diag([1., 0, 1, 0]), sort="ouc")))

# These need the exceptional shift of the tenth step without progress, and no twentieth: LAPACK's shifts, so its factors.
for name, weights in (("3", [2, 1, 1]), ("4", [3, 3, 1, 1]), ("4b", [2, 3, 1, 3]), ("6", [2, 3, 1, 3, 3, 2])):
    n = len(weights)
    row("ten-steps-" + name, qz(np.diag(weights) @ (np.eye(n, k=-1) + np.eye(n, k=n-1)), np.eye(n)))

# ---- the names in an array, as SciPy's comparison accepts them
for sort in (np.array("lhp"), np.array(["ouc"]), np.str_("iuc")):
    row("sort-%s" % str(sort).strip("[']"), positive(ordqz(C, D, sort=sort)))

# ---- types
KINDS = ("bool", "int8", "uint8", "int16", "uint16", "int32", "uint32", "int64", "uint64", "float32", "float64",
         "complex64", "complex128")
for kind in KINDS:
    for output in ("real", "complex"):
        layout("type-%s-%s" % (kind, output), qz, np.array([[1, 2], [0, 1]], dtype=kind),
               np.array([[1, 0], [1, 1]], dtype=kind), output=output)
for one in ("int8", "int32", "float32", "float64", "complex64", "complex128"):
    for two in ("int8", "int32", "float32", "float64", "complex64", "complex128"):
        layout("types-%s-%s" % (one, two), ordqz, np.array([[1, 2], [0, 1]], dtype=one),
               np.array([[1, 0], [1, 1]], dtype=two))
layout("batch", qz, np.arange(18.).reshape(2, 3, 3), np.eye(3))
layout("batch-ordqz", ordqz, np.eye(3), np.arange(36.).reshape(2, 2, 3, 3), output="complex")
f = ordqz(np.array(C, dtype=np.float32), np.array(D, dtype=np.float32), sort="rhp")
row("float32-close", [bool(abs(x - y).max() < 2e-5) for x, y in zip(f, ordqz(C, D, sort="rhp"))])
seen = []
ordqz(np.array(C, dtype=np.complex64), D.astype(np.float32), sort=lambda a, b: seen.extend([a.dtype.name, b.dtype.name]) or [1]*4)
ordqz(C, D, sort=lambda a, b: seen.extend([a.dtype.name, b.dtype.name]) or [1]*4)
print("callable-types", json.dumps(seen))
for overwrite in (False, True):
    for order in "CF":
        a, b = np.array(S, order=order), np.array([[1., 2.], [3., 5.]], order=order)
        a0, b0 = a.copy(), b.copy()
        aa, bb, q, z = qz(a, b, overwrite_a=overwrite, overwrite_b=overwrite)
        print("overwrite", overwrite, order, aa is a, bb is b, np.array_equal(a, a0), np.array_equal(b, b0))
print("fortran", [x.flags.f_contiguous for x in ordqz(C, D)])

# ---- errors, in SciPy's order
three = np.eye(3)
bad = np.array([[np.nan, 1.], [1., 1.]])
for name, args, kwargs in (
        ("nan", (bad, E), {}), ("inf-b", (E, [[np.inf, 1.], [1., 1.]]), {}),
        ("shape", (np.ones((2, 3)), E), {}), ("shapes", (three, E), {}), ("one-dimensional", (np.ones(3), three), {}),
        ("scalar", (3, 4), {}), ("empty", (np.ones((0, 0)), np.ones((0, 0))), {}),
        ("empty-complex", (np.ones((0, 0)), np.ones((0, 0))), {"output": "complex"}),
        ("empty-single", (np.ones((0, 0), np.float32), np.ones((0, 0), np.float32)), {}),
        ("output", (E, E), {"output": "zz"}), ("output-first", (np.ones(3), bad), {"output": "zz"}),
        ("batches", (np.ones((2, 3, 3)), np.ones((3, 3, 3))), {}),
        ("empty-batch", (np.ones((0, 3, 3)), three), {})):
    attempt("error-qz-" + name, qz, *args, **kwargs)
    attempt("error-ordqz-" + name, ordqz, *args, **kwargs)
attempt("error-sort", qz, E, E, sort="lhp")
attempt("error-sort-first", qz, bad, E, sort="lhp", output="zz")
attempt("error-ordqz-sort", ordqz, E, E, sort="zzz")
attempt("error-ordqz-names", ordqz, E, E, sort=np.array(["lhp", "rhp"]))
attempt("error-ordqz-array", ordqz, E, E, sort=np.array("left"))
attempt("error-ordqz-none", ordqz, E, E, sort=None)
for lwork in (0, 1, 3.5, 27, 28, -2):
    attempt("lwork-real-%s" % lwork, qz, E, E, lwork=lwork)
    attempt("lwork-complex-%s" % lwork, qz, E, E, output="complex", lwork=lwork)
for name, lwork in (("large", 2**31), ("larger", 2**40), ("list", [50]), ("list-of-two", [50, 5]), ("nested", [[50]]),
                    ("array", np.array([50])), ("small-array", np.array([5])), ("no-items", []), ("text", "50"),
                    ("letter", "x"), ("nan", np.nan), ("inf", np.inf), ("complex", 1 + 0j), ("bool", True), ("dict", {}),
                    ("none-item", [None])):
    attempt("lwork-" + name, qz, E, E, lwork=lwork)
    attempt("lwork-complex-" + name, qz, E, E, output="complex", lwork=lwork)
# An int comes first, then int(), a complex number's real part, and a sequence's first item. (Classes whose items lead
# elsewhere, or back to themselves.)
Own = type("Own", (int,), {"__getitem__": lambda self, i: self})
Other = type("Other", (int,), {"__getitem__": lambda self, i: 3, "__int__": lambda self: 3})
OwnFloat = type("OwnFloat", (float,), {"__getitem__": lambda self, i: self})
Convertible = type("Convertible", (), {"__int__": lambda self: 50, "__getitem__": lambda self, i: 3})
Index = type("Index", (), {"__index__": lambda self: 50, "__getitem__": lambda self, i: self})
ListInt = type("ListInt", (list,), {"__int__": lambda self: 50})
OwnComplex = type("OwnComplex", (complex,), {"__getitem__": lambda self, i: 3})
Items = type("Items", (), {"__getitem__": lambda self, i: [50.5]})


def fail(self, *args):
    raise KeyError("mine")


Raises = type("Raises", (), {"__getitem__": fail})
RaisesInt = type("RaisesInt", (), {"__int__": fail})
RaisesIntItems = type("RaisesIntItems", (), {"__int__": fail, "__getitem__": lambda self, i: 50})
for name, lwork in (("own-item", Own(50)), ("own-item-small", Own(1)), ("own-item-large", Own(2**40)), ("other-item", Other(50)),
                    ("float-own-item", OwnFloat(50.5)), ("convertible", Convertible()), ("index", Index()),
                    ("list-int", ListInt([3])), ("complex-item", OwnComplex(50 + 1j)), ("items", Items()),
                    ("own-item-listed", [Own(50)]), ("raises", Raises()), ("raises-int", RaisesInt()),
                    ("raises-int-items", RaisesIntItems()), ("large-listed", [2**40]), ("numpy-nan", np.float64("nan")),
                    ("complex-nan", complex("nan")), ("array-of-order-0", np.array(50)), ("nested-text", [["50"]]),
                    ("range", range(50, 52)), ("bytes", b"50"), ("bad-bytes", [b"5x"])):
    attempt("lwork-" + name, qz, E, E, lwork=lwork)
    attempt("lwork-complex-" + name, qz, E, E, output="complex", lwork=lwork)
attempt("lwork-empty", qz, np.ones((0, 0)), np.ones((0, 0)), lwork=100)
for name, answer in (("scalar", True), ("short", [True]), ("long", [True] * 3), ("matrix", np.ones((2, 2)))):
    attempt("select-" + name, ordqz, E, E, sort=lambda a, b: answer)
for name, answer in (("column", [[0], [0], [1]]), ("row", [[0, 0, 1]]), ("three-axes", [[[0, 0, 1]]]),
                     ("short-column", [[0], [1]]), ("long-row", [[0, 0, 1, 1]]), ("one", [[1]]),
                     ("no-columns", np.ones((3, 0))), ("four-axes", np.ones((2, 1, 3, 1)))):
    attempt("select-" + name, ordqz, np.diag([1., 2., 3.]), three, sort=lambda a, b: answer)
attempt("select-one-scalar", ordqz, [[2.]], [[1.]], sort=lambda a, b: True)
# Items that are no 32-bit integers: errors in a list, a cast in an array.
nan, inf = float("nan"), float("inf")
for name, answer in (("nan", [0, nan]), ("nan-tuple", (nan, 0)), ("numpy-nan", [0, np.float32(nan)]), ("nested-nan", [[0, nan]]),
                     ("inf", [0, inf]), ("minus-inf", [-inf, 0]), ("complex", [0, 1j]), ("complex-zero", [0, 0j]),
                     ("numpy-complex", [0, np.complex128(1 + 1j)]), ("nan-first", [nan, 1j]), ("complex-first", [1j, nan]),
                     ("large", [0, 2**32]), ("larger", [0, 2**31]), ("largest", [0, 2**31 - 1]), ("below", [-2**31 - 1, 0]),
                     ("least", [-2**31, 0]), ("huge", [0, 2**70]), ("numpy-large", [0, np.int64(2**32)]), ("float-large", [0, 2.**32]),
                     ("float-huge", [0, 1e300]), ("text", ["0", "1"]), ("bad-text", ["0", "x"]), ("none-item", [0, None]),
                     ("object", [0, object()]), ("convertible", [0, Convertible()]), ("dict", {0: 1}), ("nan-long", [0, 1, nan]),
                     ("nan-short", [nan]), ("fractions", [.5, 1.5]),
                     ("array-nan", np.array([0, nan])), ("array-inf", np.array([0, inf])), ("array-complex", np.array([1j, 1 + 1j])),
                     ("array-large", np.array([2**32, 2**32 + 1])), ("array-objects", np.array([0, 1], object)),
                     ("array-object-nan", np.array([0, nan], object)), ("array-object-large", np.array([0, 2**32], object)),
                     ("array-nan-long", np.array([0, 1, nan]))):
    attempt("select-" + name, ordqz, np.diag([1., 2.]), E, sort=lambda a, b: answer)
for kind, output in (("f", "real"), ("d", "real"), ("F", "complex"), ("D", "complex")):
    for name, answer in (("nan", [0, nan]), ("complex", [0, 1j]), ("large", [0, 2**32]), ("shape", np.zeros((0, 3)))):
        attempt("select-%s-%s" % (name, kind), ordqz, E.astype(kind), E.astype(kind), sort=lambda a, b: answer, output=output)
# shapes: an empty array's axes are checked as another's
for n in (1, 2, 3):
    for shape in ((0,), (1,), (2,), (3,), (0, 0), (0, 1), (1, 0), (0, 2), (2, 0), (0, 3), (3, 0), (1, 1), (2, 2), (1, 0, 3), (0, 3, 1), (0, 2, 3),
                  (2, 3, 0), (3, 1, 2)):
        attempt("select-shape-%d-%s" % (n, "x".join(map(str, shape))), ordqz, np.eye(n), np.eye(n), sort=lambda a, b: np.zeros(shape))
attempt("select-none", ordqz, E, E, sort=lambda a, b: None)

# ---- the iteration gives up
for output in ("real", "complex"):
    for name, a, b in (("a", [[np.nan, 1.], [1., 1.]], E), ("three", np.where(three > 0, np.nan, 1.), three)):
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            qz(a, b, output=output, check_finite=False)
        print("no-convergence", output, name, [(x.category.__name__, str(x.message)) for x in w])

# ---- B at the end of the range, with nothing to exchange: exact
for name, b in (("least-normal", 2. ** -1022), ("below", 1e-308), ("subnormal", 5e-324 * 3)):
    for output in ("real", "complex"):
        for sort in ("lhp", "rhp"):
            result = ordqz(np.diag([1., 2.]), np.diag([b, 2 * b]), sort=sort, output=output)
            print("tiny", name, output, sort, *(x.real.tolist() for x in result))

# ---- spectra
spectrum("docs", A, B)
spectrum("docs-complex", A, B, output="complex")
for n in (7, 10, 16, 24):
    P, Q = rng.randint(-9, 10, (n, n)), rng.randint(-9, 10, (n, n))
    spectrum("integer-%d" % n, P, Q)
    spectrum("integer-complex-%d" % n, P + 1j * Q.T, Q - 1j * P)
    R = np.triu(Q) + 0.
    for k in (1, n//2, n-1):
        R[k, k] = 0
    spectrum("infinite-%d" % n, np.triu(P, -1), R)
    spectrum("infinite-complex-%d" % n, np.triu(P + 1j * Q.T, -1), R)
    R = Q.copy()
    R[:, 2] = R[:, 0]
    spectrum("singular-b-%d" % n, P, R)
    spectrum("singular-a-%d" % n, R, P)
    spectrum("definite-%d" % n, P + P.T, Q @ Q.T + np.eye(n))
    spectrum("scaled-%d" % n, P * 2. ** 480, Q * 2. ** -480)
