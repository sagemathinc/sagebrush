# scipy.linalg.subspace_angles and polar (engine/algo-linear-subspace) against SciPy 1.18.1, whose output is linear_subspace.expected.
import warnings
import numpy as np
from scipy.linalg import polar, subspace_angles

warnings.simplefilter("ignore")
nan, inf = np.nan, np.inf


def said(x, digits=9):
    if isinstance(x, (tuple, list)):
        return type(x).__name__ + " " + "; ".join(said(y, digits) for y in x)
    x = np.asarray(x)
    if x.dtype in (np.float32, np.complex64):
        digits = min(digits, 4)
    z = np.round(x.astype(complex), digits).ravel() + 0
    return (f"{x.dtype} {x.shape} " + " ".join(f"{v.real:.{digits}g}" + (f"{v.imag:+.{digits}g}j" if v.imag else "") for v in z.tolist())).rstrip()


def show(tag, f, *args, digits=9, **named):
    try:
        print(tag, said(f(*args, **named), digits))
    except Exception as e:
        print(tag, type(e).__name__, e)


A = np.arange(6.0).reshape(3, 2) ** 2
B = A[:, :1] + 1
E = np.eye(5)
z = A + 1j * A[::-1]
# the angles
show("angles", subspace_angles, A, B)
show("lists of integers", subspace_angles, [[1, 0], [0, 1], [0, 0]], [[1], [1], [1]])
show("complex", subspace_angles, z, B)
show("other dimensions", subspace_angles, E[:, :3], np.cos(np.arange(20.0)).reshape(5, 4))
show("more columns than rows", subspace_angles, np.cos(np.arange(6.0)).reshape(2, 3), [[1.0], [2.0]])
show("dependent columns", subspace_angles, np.outer([1.0, 2, 3], [1, 2, 3]), [[1.0], [0], [0]])
show("no transposition of complex columns", subspace_angles, [[1], [1j]], [[1], [-1j]])
show("small angle", lambda: subspace_angles([[1.0], [0]], [[1.0], [1e-9]]) * 1e9, digits=6)
show("single precision", subspace_angles, A.astype(np.float32), B.astype(np.float32))
show("single and double", subspace_angles, A.astype(np.float32), B, digits=5)
# (columns dependent to single precision count once, in complex numbers too)
C = np.array([[1, 3], [3, 9.000001], [7, 21]], np.float32)
show("dependent in float32", subspace_angles, C, np.array([[1, 0], [0, 1], [0, 0]], np.float32))
show("independent in float64", subspace_angles, C.astype(float), E[:3, :2], digits=5)
show("dependent in complex64", subspace_angles, C * np.complex64(1 + 1j), E[:3, :2].astype(np.float32))
show("float32 second", subspace_angles, E[:3, :2], C, digits=5)
show("batch", subspace_angles, np.stack([A, A + E[:3, :2]]), B)
show("backwards, every other", subspace_angles, E[::-2, ::-2], np.arange(1.0, 7)[::2, None])
frozen = np.asfortranarray(A)
frozen.flags.writeable = False
show("read-only", subspace_angles, frozen, B)
for tag, args in [("zero", (A * 0, A)), ("no columns", (A[:, :0], A)), ("no rows", (A[:0], A[:0])), ("rows", (A, A[:2])), ("nan", (A, [[nan], [1], [2]])),
                  ("one dimension", ([1.0, 2.0], A)), ("a number", (A, 3.0)), ("object", (np.array([[1, 2]], object), A)), ("text", ([["a"]], A)),
                  ("no batches", (np.empty((0, 3, 2)), A)), ("batches that don't fit", (np.stack([A, A]), np.stack([A, A, A]))), ("one is missing", (A,))]:
    show(tag, subspace_angles, *args)
# the polar decomposition
for side in ("right", "left"):
    show(side, polar, A, side)
    show(side + ", complex", polar, z, side=side)
    show(side + ", wide", polar, A.T + 1, side)
    show(side + ", single precision", polar, A.astype(np.float32), side)
    show(side + ", complex64", polar, z.astype(np.complex64), side)
    show(side + ", no rows", polar, A[:0], side)
    show(side + ", no columns", polar, A[:, :0].astype(np.complex64), side)
    show(side + ", batch", polar, np.stack([A, A + 1]), side)
show("integers", polar, [[2, 1], [-1, 3]])
show("int8", polar, np.array([[2, 1], [-1, 3]], np.int8))
show("backwards", polar, A[::-1, ::-1])
show("read-only", polar, frozen)
show("zero", polar, np.zeros((2, 3)))
for tag, args in [("side", (A, "up")), ("nan", ([[nan, 1]],)), ("inf", ([[1, inf]], "left")), ("one dimension", ([1.0, nan],)), ("None", (None,)),
                  ("object", (np.array([[1, 2]], object),)), ("text", ([["a"]],)), ("no batches", (np.empty((0, 2, 2)), "up")), ("nothing", ())]:
    show(tag, polar, *args)
# larger ones, by what they promise (the numbers differ in rounding)
r = np.random.RandomState(1)
for m, n in [(120, 70), (70, 120), (200, 9), (90, 90)]:
    for k in (0, 1):
        X, Y = (r.standard_normal((m, n)) + 1j * k * r.standard_normal((m, n)) for _ in range(2))
        for side in ("right", "left"):
            u, p = polar(X, side)
            I = u.conj().T @ u if m >= n else u @ u.conj().T
            print(m, n, u.dtype, side, abs((u @ p if side == "right" else p @ u) - X).max() < 1e-12, abs(I - np.eye(min(m, n))).max() < 1e-12,
                  abs(p - p.conj().T).max() < 1e-12)
        t = subspace_angles(X, Y[:, :5])
        print(t.shape, said(t, 7), bool((np.diff(t) <= 0).all()))

# what a call is let to grow to (`need`, engine/algos-linear/src/subspace.rs) is enough: none is refused after its start.  A tiny call
# before each makes the module give up a large instance, whose free memory would hide a `need` that is too small.  (SciPy has no
# bound: nothing is counted.)
started, refused = 32, 0
try:
    import _algos
    import _skltree
except ImportError:
    _skltree = None
if _skltree:
    started = 0
    _skltree._test_bound(200 * 1024 * 1024)
    for m, n, k, kind in [(341, 341, 897, "d"), (204, 431, 30, "D"), (129, 361, 129, "D"), (95, 95, 115, "f"), (138, 138, 187, "d"), (74, 74, 139, "D"),
                          (30, 298, 5, "F"), (220, 40, 35, "f"), (129, 35, 40, "D"), (4000, 3, 2, "d"), (13, 5, 400, "F")]:
        X, Y = ((r.standard_normal((m, j)) + (1j * r.standard_normal((m, j)) if kind in "DF" else 0)).astype(kind) for j in (n, k))
        Y[:, -1] = Y[:, 0]
        for f in [lambda: subspace_angles(X, Y), lambda: polar(X)] + ([lambda: polar(X, "left")] if m < 4000 else []):
            polar([[1.0]])
            before = _algos._state()[1]
            try:
                f()
                started += 1
            except MemoryError:
                refused += _algos._state()[1] > before  # (an instance given up: it had started)
    _skltree._test_bound(None)
print("started, refused after the start:", started, refused)
