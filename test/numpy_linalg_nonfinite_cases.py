# det, slogdet, inv and solve of matrices with an Inf or NaN: elimination skips no row for them. test/numpy-linalg-nonfinite.test.ts runs this;
# the output expected is NumPy 2.5.1's for this file.
import numpy as np
nan, inf = np.nan, np.inf
def show(name, f):
    try: r = np.asarray(f())
    except np.linalg.LinAlgError as e: r = "LinAlgError: %s" % e
    print(name, r if isinstance(r, str) else np.array2string(r, separator=", ").replace("\n", ""))
for A in ([[1, nan], [0, 1]], [[1, 0], [nan, 1]], [[1, inf], [0, 1]], [[2, nan, 1], [0, 1, 0], [0, 0, 1]], [[3, 0, 0], [0, 2, inf], [0, 0, 1]], [[nan]], [[0, 0], [0, nan]]):
    print(A)
    show(" det", lambda: np.linalg.det(A))
    show(" slogdet", lambda: np.hstack(np.linalg.slogdet(A)))
    show(" inv", lambda: np.linalg.inv(A))
    show(" solve", lambda: np.linalg.solve(A, np.arange(1., len(A) + 1)))
# a finite matrix, and an Inf or NaN on the right
for b in ([nan, 1], [1, nan], [inf, 1], [1, inf], [[1, nan], [0, 1]]):
    show("eye %r" % (b,), lambda: np.linalg.solve(np.eye(2), b))
    show("triangle %r" % (b,), lambda: np.linalg.solve([[2, 0], [1, 1]], b))
# the larger sizes, which other code factors
for n in (40, 300):
    for v in (nan, inf):
        A = np.eye(n); A[3, 7] = v
        x = np.linalg.solve(A, np.ones(n)); y = np.linalg.inv(A)
        print(n, v, np.linalg.det(A), np.linalg.slogdet(A)[1], np.isnan(x).sum(), np.isnan(y).sum())
        b = np.ones(n); b[5] = v
        print(n, v, np.isnan(np.linalg.solve(np.eye(n), b)).sum())
