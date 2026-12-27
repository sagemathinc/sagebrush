"""Tests of lib/_matlab_rank.py."""
import numpy as np

import _matlab_rank as rr

rng = np.random.default_rng(20261227)
count = 0


def real(Z):
    # The real matrix that acts as Z does (Sagebrush's numpy.linalg has no complex ones).
    Z = np.asarray(Z)
    return np.block([[Z.real, -Z.imag], [Z.imag, Z.real]]) if Z.dtype.kind == "c" else Z


def norm(Z, axis=None):
    Z = np.abs(np.asarray(Z))
    return np.sqrt(np.sum(Z * Z, axis=axis))


def ok(cond, *what):
    global count
    count += 1
    if not cond:
        raise AssertionError(what)


def qrp(A):
    """Textbook Householder QR, column pivoting; its pivoting takes the norms anew at each step."""
    # Scaled to about 1 by a power of two first, as xGELSY scales; undone in R.
    e = rr._exponent(np.asarray(A))
    R = rr._ldexp(np.asarray(A), -e)
    m, n = R.shape
    Q = np.eye(m, dtype=R.dtype)
    p = np.arange(n)
    for k in range(min(m, n)):
        j = k + int(np.argmax(norm(R[k:, k:], axis=0)))
        R[:, [k, j]] = R[:, [j, k]]
        p[[k, j]] = p[[j, k]]
        x = R[k:, k]
        s = norm(x)
        if s == 0:
            continue
        v = x.copy()
        v[0] += (x[0] / abs(x[0]) if x[0] != 0 else 1) * s
        v = v / norm(v)
        R[k:, k:] -= 2 * np.outer(v, v.conj() @ R[k:, k:])
        R[k + 1:, k] = 0
        Q[:, k:] -= 2 * np.outer(Q[:, k:] @ v, v.conj())
    return Q, rr._ldexp(R, e), p


def lstsq(A, B, single=False):
    Q, R, p = qrp(A)
    r, tol = rr.rank(*A.shape, R, single)
    return rr.solve(R, p, Q.conj().T @ B, r), r, tol


# 1. Values of tol, rank and x printed on the pages.  (matrix, tol, rank)
printed = [
    ("decomposition: ones(3)", np.ones((3, 3)), "1.153778e-15", 1),
    ("mrdivide: C'", np.array([[1., 2, 1], [0, 0, 0]]), "1.332268e-15", 1),
    ("lsqminnorm", np.array([[1., 2, 3], [4, 5, 9], [6, 7, 13]]),
     "1.072041e-14", 2),
]
for name, A, text, r in printed:
    _, R, _ = qrp(A)
    got = rr.rank(*A.shape, R)
    ok(got[0] == r and f"{got[1]:.6e}" == text, name, got)
    print(f"{name:24} printed rank {r} tol {text}   ours {got[0]} {got[1]:.6e}")

# LAPACK Working Note 176, Example 2.4: only |R(1,1)|, the largest column norm,
# is needed.  N = blkdiag(A, B + B'), 600 by 600, B = K(300, .4630); first 560
# columns.  A is taken to be a Kahan matrix too (its columns are shorter).
c, n = .4630, 300
s = np.sqrt(1 - c * c)
K = np.diag(s ** np.arange(n)) @ (np.eye(n) - c * np.triu(np.ones((n, n)), 1))
R = np.zeros((560, 560))
R[0, 0] = norm((K + K.T)[:, :260], axis=0).max()
t = rr.tolerance(600, 560, R)
ok(f"{t:.4e}" == "1.0994e-12", t)
print(f"{'LAWN 176, 600 by 560':24} printed          tol 1.0994e-12     ours   {t:.4e}")

pages = [
    ("mrdivide", [[1, 2, 1], [0, 0, 0]], [1, 2], [0, .5, 0]),
    ("decomposition", np.ones((3, 3)), [1, 1, 1], [1, 0, 0]),
    ("lsqminnorm 1", [[2, 3]], [8], [0, 8 / 3]),
    ("mldivide", [[1, 2, 0], [0, 4, 3]], [8, 18], [0, 4, 2 / 3]),
    ("systems", [[6, 8, 7, 3], [3, 5, 4, 1]], [7, 8], [0, 17 / 7, 0, -29 / 7]),
]
for name, A, b, x in pages:
    X, r, _ = lstsq(np.array(A, float), np.array(b, float))
    ok(np.allclose(X, x, rtol=1e-13, atol=0 if 0 in x else 1e-15), name, X, x)
    print(f"{name:24} x = {X}")
t = np.array([0, .3, .8, 1.1, 1.6, 2.3])
X, r, _ = lstsq(np.c_[np.ones(6), np.exp(-t)],
                np.array([.82, .72, .63, .60, .55, .50]))
ok([f"{v:.4f}" for v in X] == ["0.4760", "0.3413"], X)

# 2. Random matrices of known rank against numpy.
for cplx in (False, True):
    for dt, scales in ((np.float64, (1, 1e-300, 1e300)), (np.float32, (1, 1e-30, 1e30))):
        eps = np.finfo(dt).eps
        for m, n in ((1, 1), (7, 3), (3, 7), (40, 12), (12, 40), (30, 30), (90, 60)):
            for r in sorted({0, 1, min(m, n) // 2, min(m, n)}):
                def rand(*shape):
                    Z = rng.standard_normal(shape)
                    return Z + 1j * rng.standard_normal(shape) if cplx else Z
                # Orthonormal factors and singular values in [1, 2].
                U = qrp(rand(m, r))[0][:, :r]
                V = qrp(rand(n, r))[0][:, :r]
                A0 = (U * rng.uniform(1, 2, r)) @ V.conj().T
                B = rand(m, 2)
                ctype = np.result_type(dt, np.complex64) if cplx else dt
                for sc in scales:
                    A = (A0 * sc).astype(ctype)
                    B1 = B.astype(ctype)
                    X, got, tol = lstsq(A, B1)
                    tag = (cplx, dt, m, n, r, sc)
                    ok(got == r, tag, got, tol)
                    ok(np.isfinite(tol) and np.all(np.isfinite(X)), tag)
                    ok(X.dtype == ctype, tag, X.dtype)
                    ok(np.count_nonzero(np.any(X != 0, axis=1)) <= r, tag)
                    A1 = (A0.astype(ctype) if dt is np.float32 else A0)
                    ok(np.linalg.matrix_rank(real(A1)) == (2 * r if cplx else r), tag)
                    Y = np.linalg.lstsq(real(A0), real(B), rcond=1e-10)[0]
                    X0 = X.astype(np.result_type(X, np.float64)) * sc
                    res = norm(A0 @ X0 - B)
                    best = norm(real(A0) @ Y - real(B)) / (2**.5 if cplx else 1)
                    room = 500 * max(m, n) * eps * norm(B)
                    ok(abs(res - best) <= room * (1 + norm(X0)), tag, res, best)

# 3. Zero and empty matrices.
for m, n in ((3, 2), (2, 3), (1, 1)):
    X, r, tol = lstsq(np.zeros((m, n)), np.ones(m))
    ok(r == 0 and tol == 0 and X.shape == (n,) and not X.any())
for m, n in ((0, 3), (3, 0), (0, 0)):
    ok(rr.rank(m, n, np.zeros((min(m, n), n))) == (0, 0.0))
    X = rr.solve(np.zeros((min(m, n), n)), np.arange(n), np.zeros((m, 2)), 0)
    ok(X.shape == (n, 2) and not X.any())

# 4. The ends of the range.
top = np.finfo(float).max
r, tol = rr.rank(2, 2, np.diag([top, top]))
ok(r == 2 and np.isfinite(tol))
r, tol = rr.rank(2, 2, np.diag([top * (1 + 1j), top]))   # |R11| > realmax
ok(r == 2 and np.isclose(tol / top, 2 * 2**-52 * np.sqrt(2)))
ok(np.allclose(rr.solve(np.diag([top, top]), [0, 1], np.array([top, top / 2]), 2), [1, .5]))
ok(np.allclose(rr.solve(np.diag([top * (1 + 1j), top]), [0, 1],
                        np.array([top * (1 + 1j), top]), 2), [1, 1]))
eta = 2.0**-1074
ok(rr.rank(3, 3, np.diag([1e-310, 1e-310, 3 * eta])) == (2, 3 * eta))
ok(rr.rank(3, 3, np.diag([eta, 0, 0]))[0] == 1)       # not a zero matrix
ok(rr.solve(np.array([[4e-310]]), [0], np.array([2e-310]), 1)[0] == .5)
ok(rr.solve(np.array([[1e-300]]), [0], np.array([1e300]), 1)[0] == np.inf)

# 5. The rule itself: strict inequality, stop at the first small entry, single.
e = 2.0**-52
ok(rr.rank(4, 3, np.diag([1, 4 * e, 0])) == (1, 4 * e))
ok(rr.rank(4, 3, np.diag([1, 4 * e * (1 + e), 0]))[0] == 2)
ok(rr.rank(3, 3, np.diag([1, 1e-20, 1e-3]))[0] == 1)
ok(rr.tolerance(4, 3, np.eye(3), single=True) == 4 * 2.0**-23)
ok(rr.tolerance(4, 3, np.eye(3, dtype=np.float32)) == 4 * 2.0**-23)
ok(rr.rank(2**24, 1, np.ones((1, 1)), single=True) == (1, 2.0))


# 6. Refused.
def refused(f, *a):
    try:
        f(*a)
    except ValueError:
        return True
    return False


for bad in (np.nan, np.inf, -np.inf, complex(0, np.nan)):
    ok(refused(rr.tolerance, 2, 2, np.array([[1, bad], [0, 1]])))
    ok(refused(rr.rank, 2, 2, np.array([[1, bad], [0, 1]])))
    ok(refused(rr.solve, np.diag([bad, 1]), [0, 1], np.ones(2), 2))
    ok(refused(rr.solve, np.eye(2), [0, 1], np.array([1, bad]), 2))
ok(refused(rr.solve, np.eye(2), [1, 2], np.ones(2), 2))      # 1-based perm
ok(refused(rr.solve, np.diag([1., 0]), [0, 1], np.ones(2), 2))
print(count, "checks passed")
