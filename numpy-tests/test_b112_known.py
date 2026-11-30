# numpy.linalg.lstsq's KNOWN rows (B112): exactly rank-deficient systems whose leftover singular value is near
# eps max(s), at the cutoff, so NumPy 2.5.1 and Sagebrush land on different sides of it (the Householder updates'
# BLAS summation order). b112_known.json records NumPy's rank and exact residual for each; here each answer must
# stay a least-squares answer within the fixture's tolerance: its exact residual at most NumPy's times (1 + tol),
# its rank within one of NumPy's at the same cutoff. A row whose residual check isn't met carries a "pinned"
# outcome instead: asserted (exit status 1, which run.py reports) under Sagebrush, NumPy's recorded rank and
# residual asserted under NumPy, the printed lines the same on both sides.
import json
import sys
from fractions import Fraction
import numpy as np

SAGEBRUSH = sys.implementation.name != "cpython"
known = json.load(open("b112_known.json"))
tol = known["tolerance"]


def fail(row, what):
    sys.exit("KNOWN row %s of b112_known.json changed (%s): it needs re-review" % (row, what))


for r in known["rows"]:
    A, b = np.array(r["a"]), np.array(r["b"])
    x, _, rank, _ = np.linalg.lstsq(A, b, rcond=r["rcond"])
    res = [sum(Fraction(float(A[i, j])) * Fraction(float(x[j])) for j in range(A.shape[1])) - Fraction(float(b[i]))
           for i in range(A.shape[0])]
    res = float(sum(t * t for t in res)) ** 0.5
    print(r["row"], r["shape"], "rcond", r["rcond"], "rank within one:", abs(int(rank) - r["numpy_rank"]) <= 1)
    if r["residual_check"]:
        print("  residual within tolerance:", res <= r["numpy_residual"] * (1 + tol))
        continue
    p = r["pinned"]
    if SAGEBRUSH:
        d = np.array(p["direction"], dtype=float)
        along = abs(float(x @ d) / float(np.sqrt(d @ d)))
        if int(rank) != p["rank"]:
            fail(r["row"], "rank %d, pinned %d" % (int(rank), p["rank"]))
        if not along > p["min_component"]:
            fail(r["row"], "|x| along %s is %.3g, pinned > %.3g: noise direction no longer kept" % (p["direction"], along, p["min_component"]))
        if abs(res - p["residual"]) > p["residual_rtol"] * p["residual"]:
            fail(r["row"], "exact residual %.6g, pinned %.6g" % (res, p["residual"]))
    elif int(rank) != r["numpy_rank"] or abs(res - r["numpy_residual"]) > 1e-9 * r["numpy_residual"]:
        fail(r["row"], "NumPy's rank %d and residual %.6g, recorded %d and %.6g" % (int(rank), res, r["numpy_rank"], r["numpy_residual"]))
    print("  residual check not met; pinned outcome asserted")
