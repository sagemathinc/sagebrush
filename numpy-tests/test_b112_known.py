# numpy.linalg.lstsq's KNOWN rows (B112): exactly rank-deficient systems whose leftover singular value is near
# eps max(s), at the cutoff, so NumPy 2.5.1 and Sagebrush land on different sides of it (the Householder updates'
# BLAS summation order). b112_known.json records each side's rank and exact residual, and each side's own are
# asserted (exit status 1, which run.py reports, if one changes); the printed lines, the same on both sides, check
# that each answer stays a least-squares answer within the fixture's tolerance: its rank within one of NumPy's at
# the same cutoff and, where "residual_check" is set, its exact residual at most NumPy's times (1 + tol). A row
# whose residual check isn't met carries a "pinned" outcome: Sagebrush's x along the noise direction is asserted too.
# Then row 2090's scaled, NaN-column and one-ulp-from-singular variants (each side's own answer asserted), a genuine small singular value (NumPy's answer asserted on both sides), the deviation, where NumPy's answer is
# wrong (each side's own asserted), and the rcond = NaN rows, whose digits are rounding noise (their rank and
# magnitude asserted on both sides, Sagebrush's digits too).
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
    if r["rcond"] == 1:
        print(r["row"], "numpy#33427: separate rank and residual for the unit cutoff")
    else:
        print(r["row"], r["shape"], "rcond", r["rcond"], "rank within one:", abs(int(rank) - r["numpy_rank"]) <= 1)
    if r["residual_check"]:
        print("  residual within tolerance:", res <= r["numpy_residual"] * (1 + tol))
    else:
        print("  residual check not met; pinned outcome asserted")
    side = "sagebrush" if SAGEBRUSH else "numpy"
    if int(rank) != r[side + "_rank"] or abs(res - r[side + "_residual"]) > 1e-9 * r[side + "_residual"]:
        fail(r["row"], "%s rank %d, residual %.10g; recorded %d, %.10g" % (side, int(rank), res, r[side + "_rank"], r[side + "_residual"]))
    p = r.get("pinned")
    if SAGEBRUSH and p:
        d = np.array(p["direction"], dtype=float)
        along = abs(float(x @ d) / float(np.sqrt(d @ d)))
        if not along > p["min_component"]:
            fail(r["row"], "|x| along %s is %.3g, pinned > %.3g: noise direction no longer kept" % (p["direction"], along, p["min_component"]))

# Row 2090's variants (r0745 review): A and b scaled by 2^600 or 2^-600, and b beside a column with a NaN. Each side
# answers as at row 2090 (dgelsd's rank depends on A's singular values alone, and powers of 2 scale them exactly):
# NumPy rank 1, x = [0.075, 0.075]; Sagebrush rank 2, x = [1.28e15, -1.28e15]. Each side's own answer asserted.
c = np.array([[-4.0, -2, 2, 6, -2, 4]] * 2).T
b = np.array([-4.0, -3, -3, -2, 0, 2])
for name, A, B in [("2^600", c * 2.0 ** 600, b * 2.0 ** 600), ("2^-600", c * 2.0 ** -600, b * 2.0 ** -600),
                   ("NaN column", c, np.array([b, [1, 0, 0, 0, 0, np.nan]]).T)]:
    x, _, rank, _ = np.linalg.lstsq(A, B, rcond=0)
    x = x if x.ndim == 1 else x[:, 0]
    print("2090 variant", name, "rank within one:", abs(int(rank) - 1) <= 1)
    want = [1284586453546238.5, -1284586453546239.0] if SAGEBRUSH else [0.075, 0.075]
    if int(rank) != (2 if SAGEBRUSH else 1) or not np.allclose(x, want, rtol=1e-12, atol=0):
        fail("2090 variant " + name, "rank %d, x %r; recorded %d, %r" % (int(rank), x.tolist(), 2 if SAGEBRUSH else 1, want))

# Row 2090 one ulp from singular (r0950 review): A[2, 1] = 2 + 2^-51. Its true smallest singular value is 3.06e-16
# (Gram determinant / trace, exact), 0.11 eps max(s) and below both cutoffs (1.40e-15 at rcond 0, 1.90e-15 at 1.5e-16).
# Each side's computed one is rounding of order eps max(s) = 2.8e-15: NumPy's 8.7e-16 (rank 1, x = [0.075, 0.075]),
# Sagebrush's 2.34e-15 (rank 2, x = [1.35e15, -1.35e15]). A near-cutoff KNOWN variant: each side's own answer asserted.
A = c.copy()
A[2, 1] = 2 + 2.0 ** -51
for rc in (0, 1.5e-16):
    x, _, rank, _ = np.linalg.lstsq(A, b, rcond=rc)
    print("2090 one ulp from singular, rcond", rc, "rank within one:", abs(int(rank) - 1) <= 1)
    want = [1346927782130755.2, -1346927782130755.8] if SAGEBRUSH else [0.075, 0.075]
    if int(rank) != (2 if SAGEBRUSH else 1) or not np.allclose(x, want, rtol=1e-12, atol=0):
        fail("2090 one ulp from singular, rcond %r" % rc, "rank %d, x %r; recorded %d, %r" % (int(rank), x.tolist(), 2 if SAGEBRUSH else 1, want))

# A genuine small singular value: A = [[1, 3], [2d, -d]], d = 2^-53, det -7d exactly, s[-1] = 2.46e-16 = 0.35 eps
# max(s), above the cutoff 1e-30 max(s): rank 2 and NumPy's residual 1.25 (x ~ 4e15, its rounding), asserted on both
# sides. (Rounding residues of exactly singular matrices, the KNOWN rows above, are as large relative to max(s), so no
# tie-break by size or residual tells them from this one.)
d53 = 2.0 ** -53
A = np.array([[1, 3], [2 * d53, -d53]])
b = np.array([11.0, 1])
x, _, rank, _ = np.linalg.lstsq(A, b, rcond=1e-30)
res = residual(A, x, b)
print("[[1, 3], [2d, -d]] rcond 1e-30: rank", int(rank), "residual %.6g" % res)
if int(rank) != 2 or res != 1.25:
    fail("[[1, 3], [2d, -d]]", "rank %d, residual %r; NumPy's 2, 1.25" % (int(rank), res))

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

# rcond = NaN: dgelsd keeps every singular value, rounding residues included, and so does Sagebrush. x along a residue's direction is 1/s times a rounding residue (about 1e14 to 1e15 here), so its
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
