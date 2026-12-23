# scipy.linalg.lu_factor in single precision (float32, bool, 8- and 16-bit integers), run by scipy-lu-single.test.ts.
# Different from SciPy on purpose: a pivot that cancelled to nothing is 0, with LinAlgWarning, where SciPy's own
# single-precision arithmetic may leave its rounding error there, say nothing, and solve to large wrong numbers.
import random
import warnings
from fractions import Fraction
import numpy as np
from scipy import linalg as L

random.seed(5)


def exact_rank(rows):
    m, r = [[Fraction(v) for v in row] for row in rows], 0
    for c in range(len(m)):
        p = next((i for i in range(r, len(m)) if m[i][c]), None)
        if p is None:
            continue
        m[r], m[p] = m[p], m[r]
        for i in range(r + 1, len(m)):
            q = m[i][c] / m[r][c]
            m[i] = [a - q * b for a, b in zip(m[i], m[r])]
        r += 1
    return r


def factored(A):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        F = L.lu_factor(A)
    return F, any(issubclass(c.category, L.LinAlgWarning) for c in w)


singular = regular = 0
for dt in ("i1", "i2", "f4"):
    for n in range(2, 9):
        for _ in range(25):
            # (singular: the product of n x (n - 1) and (n - 1) x n integer matrices)
            B = [[random.randint(-3, 3) for _ in range(n - 1)] for _ in range(n)]
            C = [[random.randint(-1, 1) for _ in range(n)] for _ in range(n - 1)]
            A = np.array(B) @ np.array(C)
            F, warned = factored(A.astype(dt))
            assert warned and F[0].dtype == np.float32, (dt, A.tolist())
            singular += 1
            # (not singular: no warning, and the solution right to single precision, by its residual)
            A = [[random.randint(-9, 9) for _ in range(n)] for _ in range(n)]
            if exact_rank(A) < n:
                continue
            A = np.array(A)
            F, warned = factored(A.astype(dt))
            b = np.arange(1, n + 1).astype(dt)
            x = L.lu_solve(F, b).astype(float)
            assert not warned, (dt, A.tolist())
            assert (np.abs(A @ x - b) <= 1e-5 * (np.abs(A).sum() * np.abs(x).max() + n)).all(), (dt, A.tolist())
            regular += 1
# (a small pivot that is no rounding error stays: small rows, and two rows as close as float32 numbers can be)
for A in ([[1, 0], [0, 1e-30]], [[1, 1], [1e-30, -1e-30]], [[1, 1], [1, 1 + 2.0 ** -23]]):
    F, warned = factored(np.array(A, "f4"))
    assert not warned and F[0][1, 1] != 0, A
print("ok", singular, regular > 400)
