# numpy.linalg.lstsq's B112 rows near the cutoff: exactly rank-deficient systems whose leftover singular value is
# near eps max(s), at the cutoff, so NumPy 2.5.1 and Sagebrush compute it on different sides of it (the Householder
# updates' BLAS summation order). b112_known.json records NumPy's rank and exact residual for each. Sagebrush's
# noise check (src/runtime/numpy_linalg.ts gelsd) answers each as NumPy does: the rank must be NumPy's and the exact
# residual at most NumPy's times (1 + tol), on both sides. Then the deviations, where NumPy's answer is wrong: each
# side's own answer asserted (exit status 1, which run.py reports, if it changes), the printed lines the same.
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

# Deviation 2: the 6 x 2 row's A (two equal columns) at rcond = NaN, where dgelsd's cutoff keeps every singular value:
# NumPy 2.5.1 keeps the rounding residue s[-1] = 7.5e-16 (rank 2, x = [3.85e15, -3.85e15], exact residual 6.48,
# that of x = 0); the noise check drops it as NumPy's default cutoff would (rank 1, x = [0.075, 0.075], exact
# residual 6.34, the least-squares one).
c = [-4.0, -2, 2, 6, -2, 4]
A, b = np.array([c, c]).T, np.array([-4.0, -3, -3, -2, 0, 2])
x, _, rank, _ = np.linalg.lstsq(A, b, rcond=np.nan)
res = residual(A, x, b)
print("6 x 2, rcond NaN: residual at most 6.49:", res <= 6.49)
if SAGEBRUSH and (int(rank) != 1 or abs(res - 6.340346993658944) > 1e-9):
    fail("6 x 2 rcond NaN", "rank %d, residual %.6g; recorded 1, 6.34" % (int(rank), res))
if not SAGEBRUSH and int(rank) != 2:
    fail("6 x 2 rcond NaN", "NumPy's rank %d; recorded 2" % int(rank))
print("  deviation asserted")
