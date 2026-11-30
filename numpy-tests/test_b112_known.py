# numpy.linalg.lstsq's B112 rows near the cutoff: exactly rank-deficient systems whose leftover singular value is
# near eps max(s), at the cutoff, so NumPy 2.5.1 and Sagebrush compute it on different sides of it (the Householder
# updates' BLAS summation order). b112_known.json records NumPy's rank and exact residual for each. Sagebrush's
# noise check (src/runtime/numpy_linalg.ts gelsd) answers each as NumPy does: the rank must be NumPy's and the exact
# residual at most NumPy's times (1 + tol), on both sides. Then the deviation, where NumPy's answer is wrong, each
# side's own answer asserted, and the rcond = NaN rows, whose digits are rounding noise: their rank and magnitude
# asserted on both sides, Sagebrush's digits too (exit status 1, which run.py reports, if one changes), the printed
# lines the same.
import json
import sys
from fractions import Fraction
import numpy as np

SAGEBRUSH = sys.implementation.name != "cpython"
known = json.load(open("b112_known.json"))
tol = known["tolerance"]


def fail(row, what):
    sys.exit("row %s of test_b112_known.py changed (%s): it needs re-review" % (row, what))


def residual(A, x, b):
    res = [sum(Fraction(float(A[i, j])) * Fraction(float(x[j])) for j in range(A.shape[1])) - Fraction(float(b[i]))
           for i in range(A.shape[0])]
    return float(sum(t * t for t in res)) ** 0.5


for r in known["rows"]:
    A, b = np.array(r["a"]), np.array(r["b"])
    x, _, rank, _ = np.linalg.lstsq(A, b, rcond=r["rcond"])
    res = residual(A, x, b)
    print(r["row"], r["shape"], "rcond", r["rcond"], "rank as NumPy's:", int(rank) == r["numpy_rank"],
          "residual within tolerance:", res <= r["numpy_residual"] * (1 + tol))
    if int(rank) != r["numpy_rank"] or not res <= r["numpy_residual"] * (1 + tol):
        fail(r["row"], "rank %d, residual %.6g; NumPy's %d, %.6g" % (int(rank), res, r["numpy_rank"], r["numpy_residual"]))

# Deviation 1: A = I + 10 N (31 x 31, N the shift), whose smallest singular value is 9.9e-31 (1 / |A^-1|, A^-1's
# entries (-10)^(j-i)), below the cutoff 1e-30 max(s) = 1.1e-29: rank 30. NumPy 2.5.1 (dgelsd's divide and conquer)
# computes s[-1] = 3.06e-28, 309 times too large, and keeps it (rank 31, x[0] = 3.24e27, where A^-1 b's is 1e30);
# Sagebrush's s[-1] is the true one to 1e-14, and its rank 30.
A = np.eye(31) + 10 * np.eye(31, k=1)
x, _, rank, s = np.linalg.lstsq(A, np.eye(31)[-1], rcond=1e-30)
print("I + 10 N, rcond 1e-30: s[-1] below 1e-27:", bool(s[-1] < 1e-27))
if SAGEBRUSH and (int(rank) != 30 or abs(s[-1] - 9.9e-31) > 1e-3 * 9.9e-31):
    fail("I + 10 N", "rank %d, s[-1] %.6g; recorded 30, 9.9e-31" % (int(rank), s[-1]))
if not SAGEBRUSH and (int(rank) != 31 or abs(s[-1] - 3.060107451777704e-28) > 1e-6 * 3.06e-28):
    fail("I + 10 N", "NumPy's rank %d, s[-1] %.6g; recorded 31, 3.06e-28" % (int(rank), s[-1]))
print("  deviation asserted")

# rcond = NaN: dgelsd keeps every singular value, rounding residues included, and so does Sagebrush (the noise check
# never runs there). x along a residue's direction is 1/s times a rounding residue (about 1e14 to 1e15 here), so its
# digits depend on BLAS order: the rank and x's magnitude printed and asserted on both sides, Sagebrush's own x and
# exact residual asserted too. NumPy's digits differ between OpenBLAS's kernels (the rank-1 3 x 3's x[0] is
# -6.27e13 with Haswell's, -4.18e14 with Sandybridge's, -1.90e15 by default), so only the Haswell values are recorded,
# for reference, not asserted.
c = [-4.0, -2, 2, 6, -2, 4]
nan_rows = [
    ("rank-1 3 x 3", np.array([[1.0, 2, 3], [2, 4, 6], [3, 6, 9]]), np.ones(3), 3, 1e13,
     [-418135425202882.9, -104533856300720.52, 209067712601441.38], 1.0222142021122578,
     [-62720313780432.516, 313601568902162.6, -188160941341297.53], 1.2606964221215193),
    ("6 x 2 equal columns", np.array([c, c]).T, np.array([-4.0, -3, -3, -2, 0, 2]), 2, 1e14,
     [1284586453546238.5, -1284586453546239.0], 8.602325267042627,
     [3853759360638717.5, -3853759360638717.5], 6.48074069840786),
]


def lstsq_nan(A, b):
    # (under NumPy, standard output closed at the file-descriptor level: OpenBLAS's xerbla reports dlascl's NaN
    # argument there)
    if SAGEBRUSH:
        return np.linalg.lstsq(A, b, rcond=np.nan)
    import ctypes
    import os
    sys.stdout.flush()
    saved, null = os.dup(1), os.open(os.devnull, os.O_WRONLY)
    os.dup2(null, 1)
    try:
        return np.linalg.lstsq(A, b, rcond=np.nan)
    finally:
        ctypes.CDLL(None).fflush(None)
        os.dup2(saved, 1)
        os.close(saved)
        os.close(null)


for name, A, b, rk, big, sb_x, sb_res, np_x, np_res in nan_rows:
    x, _, rank, _ = lstsq_nan(A, b)
    res = residual(A, x, b)
    print(name, "rcond NaN: rank", int(rank), "max |x| above %g:" % big, bool(np.max(np.abs(x)) > big))
    if int(rank) != rk or not np.max(np.abs(x)) > big or SAGEBRUSH and (x.tolist() != sb_x or res != sb_res):
        fail(name + " rcond NaN", "rank %d, x %r, residual %r; recorded %d, %r, %r" % (int(rank), x.tolist(), res, rk, sb_x, sb_res))
print("  rcond NaN rows asserted")
