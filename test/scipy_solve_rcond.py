# scipy.linalg.solve and inv of nearly singular and of triangular matrices, run by scipy-solve-rcond.test.ts. Runs under
# SciPy 1.18.1 too, apart from the lines marked "differs".
import warnings
import numpy as np
from scipy import linalg as L

ours = not hasattr(L, "bandwidth")


def warned(f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        r = f()
    seen = [str(x.message) for x in w if issubclass(x.category, L.LinAlgWarning)]
    assert len(seen) <= 1, seen
    return r, seen[0] if seen else ""


def singular(f):
    try:
        f()
    except L.LinAlgError:
        return True
    return False


def near(gap, dtype="f8"):
    q = np.array([[2, 1, 1], [1, 3, 1], [3, 4, 2]], dtype)
    q[2, 2] += gap
    return q


ways = {
    "solve": lambda a: L.solve(a, a @ np.ones(len(a), a.dtype)),
    "matrix": lambda a: L.solve(a, np.eye(len(a), dtype=a.dtype)),
    "transposed": lambda a: L.solve(a, np.ones(len(a), a.dtype), transposed=a.dtype.kind != "c"),
    "overwrite": lambda a: L.solve(np.array(a, order="F"), np.ones(len(a), a.dtype), overwrite_a=True),
    "gen": lambda a: L.solve(a, np.ones(len(a), a.dtype), assume_a="gen"),
    "inv": L.inv,
}
hilbert = np.array([[1 / (i + j + 1) for j in range(12)] for i in range(12)])
wide = np.array([[1, 1e17], [0, 1.0]])
count = 0
# (matrices well past the limit on either side: at the limit itself, rounding decides)
for name, a, bad in (
    ("near 1e-13", near(1e-13), False), ("near 1e-15", near(1e-15), True),
    ("single 1e-4", near(1e-4, "f4"), False), ("single 1e-6", near(1e-6, "f4"), True),
    ("hilbert 8", hilbert[:8, :8], False), ("hilbert 12", hilbert, True),
    ("upper", wide, True), ("lower", wide.T, True), ("diagonal", np.diag([1, 1e-17, 2]), True),
    ("small", np.eye(3) * 1e-300 + near(1) * 1e-301, False), ("large", near(1) * 1e300, False),
    ("spd 20", np.eye(20) + 1, False), ("spd 20, bad", np.diag(10.0 ** -np.arange(20)) + np.full((20, 20), 1e-25), True),
):
    for kind in (1, 1j):
        for way, f in ways.items():
            m = a if kind == 1 else (a * 1j).astype("c8" if a.dtype == np.float32 else "c16")
            text = warned(lambda: f(m))[1]
            assert bool(text) == bad, (name, kind, way, text)
            if bad:
                assert text.startswith("An ill-conditioned matrix detected: slice 0 has rcond = "), text
            count += 1

# (nothing to warn about in an empty one)
for shape in ((0, 0), (2, 0, 0), (0, 3, 3)):
    for dt in ("f4", "f8", "c8", "c16"):
        r, text = warned(lambda: L.inv(np.zeros(shape, dt)))
        assert r.shape == shape and r.dtype == np.dtype(dt) and text == "", (shape, dt, r.dtype)

# rcond itself: the 1-norms are 1 + 1e17 (both), and an estimate of a 2 x 2 matrix's is exact
for f in (lambda: L.solve(wide, [1, 1]), lambda: L.inv(wide), lambda: L.inv(wide * 1j)):
    rc = float(warned(f)[1].split("= ")[1].rstrip("."))
    assert abs(rc / 1e-34 - 1) < 1e-12, rc

# a float32 matrix with a float64 right-hand side is solved in double: no warning
assert warned(lambda: L.solve(near(1e-6, "f4"), np.ones(3)))[1] == ""
# the solvers that take factors or bands say nothing
assert warned(lambda: L.solve_banded((0, 1), [[0, 1e17], [1, 1]], [1, 1]))[1] == ""
assert warned(lambda: L.lu_solve(L.lu_factor(hilbert), np.ones(12)))[1] == ""

# A triangular matrix with a 0 on its diagonal is singular. Elimination with row interchanges leaves a rounding error
# in the 0's place for some of these, and with it a solution of the size of 1e16.
rng = np.random.RandomState(3)
for n in range(3, 9):
    for _ in range(12):
        t = np.tril(rng.randint(-3, 4, (n, n))).astype(float)
        t[np.arange(n), np.arange(n)] = rng.randint(1, 8, n)
        k = rng.randint(n)
        t[k, k] = 0
        for m, how in ((t, "lower triangular"), (t.T, "upper triangular")):
            for z in (m, m * (1 + 2j)):
                b = np.ones(n)
                assert singular(lambda: L.solve(z, b)) and singular(lambda: L.inv(z)), z.tolist()
                assert singular(lambda: L.solve(z + 5 * (z.T != 0) * (z == 0), b, assume_a=how)), z.tolist()
                count += 1
# and a triangular inverse has its zeros exactly
t = np.tril(np.arange(1.0, 26).reshape(5, 5) % 7 + 1)
assert not np.triu(L.inv(t), 1).any() and not np.tril(L.inv(t.T), -1).any()
assert abs(L.inv(t) @ t - np.eye(5)).max() < 1e-12

# an Inf or NaN that check_finite=False lets through reaches the determinant
nan, inf = float("nan"), float("inf")
for m, want in (([[2, nan], [0, 2]], nan), ([[inf, 0], [0, 1]], inf), ([[1, 2], [inf, 3]], -inf), ([[0, inf], [1, 0]], -inf),
                ([[1, 1], [1, inf]], inf), ([[2, inf, 0], [0, 2, 0], [0, 0, 2]], nan)):
    got = float(L.det(np.array(m, float), check_finite=False))
    assert got == want or got != got and want != want, (m, got)
assert L.solve([[2, 1], [1, 3]], [nan, 1.0], check_finite=False).tolist() != [0.0, 0.0]

# An exactly singular matrix that is the identity but for a 2 x 2 block of equal numbers: Cholesky's factorization of it
# has a rounding error where the 0 should be (and SciPy's inv, which takes it, gives numbers of the size of 2e15)
for n in (12, 16, 17, 18, 40):
    for at in (0, 5, n - 2):
        a = np.eye(n)
        a[at:at+2, at:at+2] = 2
        b = np.arange(n) + 1.0
        for f in (lambda: L.solve(a, b), lambda: L.solve(a, b, assume_a="gen"), lambda: L.solve(a, b, assume_a="sym"),
                  lambda: L.solve(a, b, transposed=True), lambda: L.solve(a, b + 1j), lambda: L.solve(a * (1 + 1j), b)):
            assert singular(f), (n, at)
        assert not ours or singular(lambda: L.inv(a)), (n, at)
        a[at+1, at+1] += 2.0 ** -51
        x, text = warned(lambda: L.solve(a, b, assume_a="sym"))
        assert abs(x[at] * -2.0 ** -51 - 1) < 1e-9, (n, at, x[at])
        assert text or n < 17 or at, (n, at)    # (LAPACK's estimate misses it for some)

    # (the block's two rows apart: SciPy's symmetric solver lets some of these through)
    a = np.eye(n)
    a[np.ix_([1, n - 2], [1, n - 2])] = 2
    for m in (a, a.astype("f4")):
        assert singular(lambda: L.solve(m, m[0], assume_a="gen")), n
        assert not ours or singular(lambda: L.solve(m, m[0])) and singular(lambda: L.solve(np.stack([np.eye(n), m]), m[0])), n

# The same block of any number: v * (1 / v) isn't 1 for 49, 98, 103, 107, ..., so an elimination that multiplies by a
# pivot's reciprocal leaves a rounding error in the 0's place (for 107 at 17 rows, a solution of 7e13)
for n in (12, 16, 17, 18, 40):
    a, b = np.eye(n), np.arange(float(n))
    for v in range(1, 1001):
        a[:2, :2] = v
        assert singular(lambda: L.solve(a, b)), (n, v)
        assert not ours or singular(lambda: L.inv(a)), (n, v)
a = np.eye(17)
a[:2, :2] = 49
a[1, 1] += 2.0 ** -47
assert abs(L.solve(a, np.arange(17.0))[0] * -2.0 ** -47 - 1) < 1e-9

# a complex64 matrix with a float64 right-hand side is solved in double precision
a = (near(1.0) + 1j * near(0.5)[::-1]).astype("c8")
x = L.solve(a, [1.0, 2.0, 4.0])
assert x.dtype == "c16" and abs(a.astype("c16") @ x - [1, 2, 4]).max() < 1e-14

# The condition number is that of the matrix as given, also with transposed. For a matrix that isn't triangular it is
# made of the largest row sum and the inverse's largest column sum
def rcond(f):
    return float(warned(f)[1].split("= ")[1].rstrip("."))


a, one = np.eye(12), np.ones(12)
a[1:, 0] = 1e7
for f in (lambda: L.solve(a, one), lambda: L.solve(a, one, transposed=True), lambda: L.inv(a)):
    assert abs(rcond(f) * (1 + 11e7) ** 2 - 1) < 1e-9
assert warned(lambda: L.solve(a.T, one))[1] == "" == warned(lambda: L.solve(a.T, one, transposed=True))[1]
a, one = np.eye(12), np.ones(12)
a[0, 1:], a[1:, 0] = 3e7, 1e-12
for f in (lambda: L.solve(a, one), lambda: L.solve(a, one, assume_a="gen"), lambda: L.inv(a), lambda: L.inv(a * 1j)):
    assert abs(rcond(f) / 1.0097676400488533e-16 - 1) < 1e-6

# single precision: an inverse past its range
tiny = np.array([[1e-40, 1e-40], [0, 1e-40]], "f4")
assert warned(lambda: L.solve(tiny, np.full(2, 1e-40, "f4")))[1] and warned(lambda: L.inv(tiny))[1]

# an Inf or NaN in a right-hand side, and one that arises in one component only
x = L.solve([[2.0, 1.0], [0.0, 1.0]], [1 + 2j, complex(0, nan)], check_finite=False)
assert np.isnan(x).all() and x.dtype == complex
for d in (np.diag([0.5, 1]), np.diag([0.5 + 0j, 1])):
    assert str(L.solve(d, [1 + 1e308j, 1]).tolist()) == "[(2+infj), (1+0j)]"
for how in (None, "lower triangular"):
    assert singular(lambda: L.solve([[4.0, 0, 0], [3, 0, 0], [5, -1, 3]], [1, 1, nan], check_finite=False, assume_a=how))
assert warned(lambda: L.solve([[1.0, 0], [0, nan]], [1.0, 1], check_finite=False))[1] == ""
for m, want in (([[0, 0], [0, nan]], 0), ([[inf, 0], [0, 0]], 0), ([[inf, 0], [inf, 1]], inf), ([[inf, 0], [inf, -1]], -inf),
                ([[1, inf, 1], [1, 1, 1], [0, -1, -1]], inf)):
    assert float(L.det(np.array(m, float), check_finite=False)) == want, m

# scipy.sparse.linalg.inv doesn't warn
import scipy.sparse, scipy.sparse.linalg
assert warned(lambda: scipy.sparse.linalg.inv(scipy.sparse.csc_array(near(1e-15))))[1] == ""

if ours:
    # differs: SciPy 1.18.1 gives 1e+17, the reciprocal of a diagonal matrix's rcond, and numbers these 0 and 1
    text = warned(lambda: L.solve(np.diag([1, 1e-17]), [1, 1]))[1]
    assert text == "An ill-conditioned matrix detected: slice 0 has rcond = 1e-17.", text
    text = warned(lambda: L.inv(np.stack([np.eye(2), wide, wide.T])))[1]
    assert text.count("slice") == 2 and "slice 1 has" in text and "slice 2 has" in text, text
print("ok", count)
