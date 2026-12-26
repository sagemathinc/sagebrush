"""Regenerate the .out with CPython 3.14, NumPy 2.5.1 and SciPy 1.18.1."""
import warnings
from random import Random
import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import factorized, splu, spsolve, spsolve_triangular

nan = float("nan")


def show(name, f):
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        try:
            x = f()
            value = "%s %s %s" % (x.dtype, x.shape, " ".join(
                ("%.5g" % v if x.dtype.kind != "c" else "%.5g,%.5g" % (v.real, v.imag))
                for v in (x.ravel().round(4 if x.dtype.itemsize < 16 and x.dtype.name != "float64" else 9) + 0).tolist()))
        except Exception as e:
            value = type(e).__name__ + ": " + str(e)
    print(name, value, [w.category.__name__ for w in caught])


# Integer matrices. Elimination leaves pivots that are equal or differ by
# rounding, but the solution is the same with each of them.
rng = Random(12)
for k in range(30):
    n = rng.choice([4, 6, 9, 14])
    a = np.array([[rng.randint(-3, 3) if rng.random() < .4 else 0 for _ in range(n)] for _ in range(n)], float)
    a += np.eye(n) * (k % 3)
    if np.linalg.matrix_rank(a) < n or np.linalg.cond(a) > 1e3:
        continue
    b = np.arange(1., n + 1)
    show("pivot%d csc" % k, lambda: spsolve(sp.csc_matrix(a), b))
    show("pivot%d csr" % k, lambda: spsolve(sp.csr_array(a), np.column_stack([b, b[::-1]])))
    show("pivot%d T" % k, lambda: splu(sp.csc_matrix(a)).solve(b, "T"))
    show("pivot%d complex" % k, lambda: factorized(sp.csc_matrix(a * (1+1j)))(b.astype(complex)))

# NaN is never a pivot.
for i, a in enumerate(([[nan, 1], [1, 2]], [[2, nan], [1, 2]], [[2, 1], [nan, 2]],
                       [[2, 1, 0], [1, 3, 0], [0, 0, nan]])):
    c = sp.csc_matrix(np.array(a, float))
    b = np.arange(1., len(a) + 1)
    show("nan%d spsolve" % i, lambda: spsolve(c, b))
    show("nan%d splu" % i, lambda: splu(c).solve(b))

rng = Random(9)
for i in range(12):
    n = 4 + i % 4
    a = np.array([[rng.randint(-5, 5) for _ in range(n)] for _ in range(n)], float) + 9 * np.eye(n)
    a[rng.randrange(n), rng.randrange(n)] = nan
    for make in (sp.csc_matrix, sp.csr_array):
        show("nan in %d %s" % (i, make.__name__), lambda: spsolve(make(a), np.ones(n)))
    show("nan in %d splu" % i, lambda: splu(sp.csc_matrix(a)).solve(np.ones(n)))
last = 2 * np.eye(4) + 1
last[3, 3] = nan
show("nan last", lambda: spsolve(sp.csc_matrix(last), np.ones(4)))
for t in (0, .5):
    show("nan threshold %s" % t, lambda: splu(sp.csc_matrix([[nan, 0], [1, 1]]), diag_pivot_thresh=t).U.diagonal())

# A singular matrix whose last pivot isn't zero with every choice among equal ones.
hidden = np.array([[3, 4, 0, 0], [1, 0, 2, -4], [2, -2, 0, -14], [-2, 2, -1, 14]])
for dtype in (np.float32, float):
    show("singular " + dtype.__name__, lambda: spsolve(sp.csc_matrix(hidden.astype(dtype)), np.arange(1, 5).astype(dtype)))
    show("singular splu " + dtype.__name__, lambda: splu(sp.csc_matrix(hidden.astype(dtype))).solve(np.ones(4, dtype)))

# The last block's determinant is a prime of the exact test.
p = 1518669660
block = np.array([[2, 1, 0, 0, 0, 0], [1, 0, 1, 0, 0, 0], [0, 1, 0, 1, 0, 0], [0, 1, 0, 1 + 2.**-28, 0, 0],
                  [0, 0, 0, 0, p, -20306453], [0, 0, 0, 0, 1, p]])
show("prime determinant", lambda: spsolve(sp.csc_matrix(block), block @ np.ones(6), permc_spec="NATURAL").round(6))

# Entries stored twice are added; True stays True.
show("twice bool", lambda: spsolve_triangular(sp.csr_array(([True]*4, [0, 0, 0, 1], [0, 1, 4]), shape=(2, 2)), [1, 3], unit_diagonal=True))
show("twice float", lambda: spsolve_triangular(sp.csr_array(([1., 2, 3, 4], [0, 0, 0, 1], [0, 1, 4]), shape=(2, 2)), [1, 3]))
show("lower=2", lambda: spsolve_triangular(sp.csr_array([[1, 0, 0], [2, 1, 0], [2, 2, 1]]), [1, 2, 3], lower=2))

rng = Random(5)
for k, dtype in enumerate((float, np.float32, complex, np.complex64, int, np.int8, bool) * 3):
    n = rng.choice([1, 3, 6])
    t = np.array([[rng.randint(-4, 4) if i > j and rng.random() < .6 else 0 for j in range(n)] for i in range(n)])
    t = t + np.diag([rng.choice([-3, 2, 5]) for _ in range(n)])
    b = np.array([[rng.randint(-5, 5) for _ in range(2)] for _ in range(n)])
    if np.dtype(dtype).kind == "c":
        t = t * (2-1j)
    t = t.astype(dtype)
    for make in (sp.csc_array, sp.csr_matrix):
        name = "tri%d %s " % (k, make.__name__)
        show(name + "lower", lambda: spsolve_triangular(make(t), b))
        show(name + "upper", lambda: spsolve_triangular(make(t.T), b[:, 0], lower=False))
        show(name + "unit", lambda: spsolve_triangular(make(t), b.astype(np.float32), unit_diagonal=True))
low = np.array([[2., 0], [1, 4]])
show("zero", lambda: spsolve_triangular(sp.csr_array([[1., 0], [2, 0]]), [1, 2]))
show("dense", lambda: spsolve_triangular(low, [2, 9]))
show("coo", lambda: spsolve_triangular(sp.coo_array(low), [2, 9]))
show("shape", lambda: spsolve_triangular(sp.csc_array(np.ones((2, 3))), [1, 2]))
show("rhs", lambda: spsolve_triangular(sp.csr_array(low), [1, 2, 3]))
show("rhs0", lambda: spsolve_triangular(sp.csr_array(low), 1.))
show("sparse rhs", lambda: spsolve_triangular(sp.csr_array(low), sp.csr_array(low)))
show("no columns", lambda: spsolve_triangular(sp.csc_array(low), np.ones((2, 0))))
show("nan", lambda: spsolve_triangular(sp.csc_array([[2., 0, 0], [nan, 4, 0], [0, 0, 1]]), [2, 9, 3]))
