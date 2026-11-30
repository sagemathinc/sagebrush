# numpy.linalg.lstsq's KNOWN rows (B112): exactly rank-deficient systems whose leftover singular value is near
# eps max(s), at the cutoff, so NumPy 2.5.1 and Sagebrush land on different sides of it (the Householder updates'
# BLAS summation order). b112_known.json records NumPy's rank and exact residual for each; here each answer must
# stay a least-squares answer within the fixture's tolerance: its exact residual at most NumPy's times (1 + tol),
# its rank within one of NumPy's at the same cutoff. A row whose residual check is recorded as not met says so.
import json
from fractions import Fraction
import numpy as np

known = json.load(open("b112_known.json"))
tol = known["tolerance"]
for r in known["rows"]:
    A, b = np.array(r["a"]), np.array(r["b"])
    x, _, rank, _ = np.linalg.lstsq(A, b, rcond=r["rcond"])
    res = [sum(Fraction(float(A[i, j])) * Fraction(float(x[j])) for j in range(A.shape[1])) - Fraction(float(b[i]))
           for i in range(A.shape[0])]
    res = float(sum(t * t for t in res)) ** 0.5
    print(r["row"], r["shape"], "rcond", r["rcond"], "rank within one:", abs(int(rank) - r["numpy_rank"]) <= 1)
    if r["residual_check"]:
        print("  residual within tolerance:", res <= r["numpy_residual"] * (1 + tol))
    else:
        print("  residual check: not met (recorded in b112_known.json)")
