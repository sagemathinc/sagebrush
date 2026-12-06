# Cost of the candidate factor-and-solve paths for the Newton matrix M = I - h*l0*J, n x n.
# (a) dense LU with partial pivoting on Python lists: factor once, then solve per Newton iteration
# (b) np.linalg.inv once per refactor, then a matrix-vector product per iteration
# (c) np.linalg.solve per iteration (refactors every time)
import time
import numpy as np


def lu_factor_py(A):
    n = len(A)
    a = [row[:] for row in A]
    piv = list(range(n))
    for k in range(n):
        p = max(range(k, n), key=lambda i: abs(a[i][k]))
        if p != k:
            a[k], a[p] = a[p], a[k]
            piv[k], piv[p] = piv[p], piv[k]
        akk = a[k][k]
        rk = a[k]
        for i in range(k + 1, n):
            ri = a[i]
            m = ri[k] / akk
            ri[k] = m
            for j in range(k + 1, n):
                ri[j] -= m * rk[j]
    return a, piv


def lu_solve_py(F, b):
    a, piv = F
    n = len(a)
    y = [b[p] for p in piv]
    for i in range(n):
        ri = a[i]
        s = y[i]
        for j in range(i):
            s -= ri[j] * y[j]
        y[i] = s
    for i in range(n - 1, -1, -1):
        ri = a[i]
        s = y[i]
        for j in range(i + 1, n):
            s -= ri[j] * y[j]
        y[i] = s / ri[i]
    return y


def per(fn, reps):
    t0 = time.perf_counter()
    for _ in range(reps):
        fn()
    return (time.perf_counter() - t0) / reps * 1e6


rng = np.random.default_rng(0)
print("   n | py factor | py solve | inv once | inv@r | np.solve | (us, wall)")
for n in (2, 3, 5, 8, 10, 15, 20, 30, 50):
    A = np.eye(n) - 0.1 * rng.standard_normal((n, n))
    Al = A.tolist()
    b = rng.standard_normal(n)
    bl = b.tolist()
    reps = max(20, 4000 // (n * n))
    F = lu_factor_py(Al)
    x = lu_solve_py(F, bl)
    assert np.allclose(A @ np.array(x), b)
    Ai = np.linalg.inv(A)
    r = [per(lambda: lu_factor_py(Al), reps), per(lambda: lu_solve_py(F, bl), reps),
         per(lambda: np.linalg.inv(A), reps), per(lambda: (Ai @ np.array(bl)).tolist(), reps),
         per(lambda: np.linalg.solve(A, np.array(bl)).tolist(), reps)]
    print("%4d | %9.1f | %8.1f | %8.1f | %5.1f | %8.1f" % ((n,) + tuple(r)))
