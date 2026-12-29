"""Tests of lib/_matlab_rank.py."""
from fractions import Fraction as F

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

# 7. Wide range, against exact rational arithmetic.
def cf(z):
    z = complex(z)
    return F(z.real), F(z.imag)


def exact(T, c):
    """The exact solution of T x = c as pairs (re, im) of fractions."""
    n = len(c)
    x = [None] * n
    for i in range(n - 1, -1, -1):
        re, im = cf(c[i])
        for j in range(i + 1, n):
            a, b = cf(T[i, j])
            re -= a * x[j][0] - b * x[j][1]
            im -= a * x[j][1] + b * x[j][0]
        a, b = cf(T[i, i])
        s = a * a + b * b
        x[i] = (re * a + im * b) / s, (im * a - re * b) / s
    return x


def bound(T, x):
    """The size of the error of substitution, row by row from the last: the
    rounding of the row's terms plus the errors of the entries below, over the
    diagonal entry.  |re|+|im| stands for the
    modulus above and max(|re|, |im|) below."""
    n = len(x)
    up = [[sum(map(abs, cf(T[i, j]))) for j in range(n)] for i in range(n)]
    w = [F(0)] * n
    for i in range(n - 1, -1, -1):
        s = sum(up[i][j] * (x[j] + w[j]) for j in range(i, n))
        w[i] = s / max(map(abs, cf(T[i, i])))
    return w


def compare(T, C, X, info, tag):
    """X is the exact solution up to the bound and one rounding into range."""
    n = T.shape[0]
    top, eta = F(float(info.max)), F(2)**(-149 if info is sgl else -1074)
    real = not np.any(np.imag(T))
    for k in range(C.shape[1]):
        x = exact(T, C[:, k])
        if real:        # the two parts are separate systems
            w = list(zip(*(bound(T, [abs(v[q]) for v in x]) for q in (0, 1))))
        else:
            w = [(v, v) for v in bound(T, [abs(v[0]) + abs(v[1]) for v in x])]
        for i in range(n):
            z = complex(X[i, k])
            for q, got in enumerate((z.real, z.imag)):
                err = 8 * (n + 2) * F(2)**-53 * w[i][q] + eta
                err += F(float(info.eps)) * abs(x[i][q])
                if np.isinf(got):
                    ok(abs(x[i][q]) + err >= top and
                       (x[i][q] > 0) == (got > 0), tag, i, k, got)
                else:
                    ok(abs(F(got) - x[i][q]) <= err, tag, i, k, got,
                       float(w[i][q]) if w[i][q] < top else "big")


dbl, sgl = np.finfo(np.float64), np.finfo(np.float32)
X, r, _ = lstsq(np.array([[1., 0], [0, 1], [0, 0]]), np.array([1e300, 1e-100, 0]))
ok(r == 2 and X[0] == 1e300 and X[1] == 1e-100, X)
b = np.array([1e308, 1e-308, 1., 5e-324, -1e200])
X = rr.solve(np.eye(5), np.arange(5), np.c_[b, b[::-1], b * 0 + 1], 5)
ok(np.array_equal(X, np.c_[b, b[::-1], b * 0 + 1]))
z = np.array([complex(1e300, 1e-100), complex(-1e-308, 1e308)])
ok(np.array_equal(rr.solve(np.eye(2), [1, 0], z, 2), z[::-1]))
ok(np.array_equal(rr.solve(np.eye(2) + 0j, [0, 1], z, 2), z))
f = np.array([1e38, 1e-38, 1e-45], np.float32)
ok(np.array_equal(rr.solve(np.eye(3, dtype=np.float32), [0, 1, 2], f, 3), f))
# Finite results whose plain intermediates overflow; one overflowing entry
# leaves the others alone.
T = np.array([[1e300, 1e300], [0, 1e-10]])
X = rr.solve(T, [0, 1], np.array([1e300, 1e10]), 2)
ok(abs(X[0] + 1e20) <= 1e5 and abs(X[1] - 1e20) <= 1e5, X)
X = rr.solve(np.diag([1., 1e-200, 1]), [0, 1, 2], np.array([1e-100, 1e200, 3]), 3)
ok(X[0] == 1e-100 and np.isposinf(X[1]) and X[2] == 3, X)

wide = 0
for trial in range(240):
    cplx, single, narrow = trial % 2, trial // 2 % 2, trial // 4 % 2
    n = 1 + trial % 5
    info, cls = (sgl, np.float32) if single else (dbl, np.float64)
    span = 37 if single else 307

    def draw(shape, span):
        def part():
            v = rng.uniform(1, 10, shape) * rng.choice([-1, 1], shape)
            return v * 10.0 ** rng.integers(-span, span + 1, shape)
        v = part() * (rng.random(shape) < .8)
        return v + 1j * part() if cplx else v
    # Half with an ordinary R and a wide C, half with both wide.
    T = np.triu(draw((n, n), 1 if narrow else span))
    if trial % 3 == 0:
        T = T.real
    T[np.diag_indices(n)] = np.where(np.diag(T) == 0, 1, np.diag(T))
    T = T.astype(np.result_type(cls, np.complex64) if np.iscomplexobj(T) else cls)
    C = draw((n, 3), span)
    C = C.astype(np.result_type(cls, np.complex64) if cplx else cls)
    p = rng.permutation(n)
    X = rr.solve(T, p, C, n)
    compare(T, C, X[p], info, ("wide", trial, n, cplx, single))
    # The path for wide data must be right on ordinary data as well.
    T = np.triu(rng.uniform(1, 2, (n, n))).astype(complex if cplx else float)
    C = draw((n, 2), 2)
    compare(T, C, rr._substitute_wide(T, C, np.result_type(T, C)), dbl,
            ("ordinary", trial))
    wide += not rr._substitute(T, C, np.result_type(T, C))[1].all()
ok(wide == 0, wide)      # ordinary data stay on the ordinary path


# 8. _matlab._qr_solve: the columns' lengths it keeps from step to step are right (then |R(k,k)| never grows, as each
# pivot is the longest column left), also where rows are only swapped; and it doesn't find those of finished columns
# again, which made eye(600,500)\\b thirteen times slower.
import _matlab as mm

seen, cells = [], 0
plain_solve, plain_norms = rr.solve, mm._col_norms


def watched_solve(R, perm, C, r):
    seen.append(np.array(R))
    return plain_solve(R, perm, C, r)


def counted_norms(M):
    global cells
    cells += M.size
    return plain_norms(M)


rr.solve, mm._col_norms, mm.warning_ = watched_solve, counted_norms, lambda *a: None
for trial in range(300):
    m = 2 + trial % 11
    n = 1 + trial * 7 % 12
    A = np.round(rng.standard_normal((m, n)) * 3) * (rng.random((m, n)) < (.2, .4, 1)[trial % 3])
    if trial % 5 == 0:
        A = A + 1j * np.round(rng.standard_normal((m, n))) * (A != 0)
    mm._qr_solve(A, np.ones((m, 2)))
    d = np.abs(np.diagonal(seen.pop()))
    ok(np.all(d[1:] <= d[:-1] * (1 + 1e-11) + 1e-13), "pivots", trial, d)
for A in (np.eye(120, 100), np.eye(120, 100)[::-1], np.diag(np.arange(1., 121))[:, :100]):
    cells = 0
    b = rng.random((120, 3))
    x = mm._qr_solve(A, b)
    # (one count for all columns at the start, and one column a step)
    ok(cells <= 3 * A.size, "cells", cells)
    # (blocked reflections: some units of the last place of b's largest entries)
    ok(np.allclose(A @ x, np.where(np.any(A != 0, axis=1)[:, None], b, 0), rtol=0, atol=4e-15))
rr.solve, mm._col_norms = plain_solve, plain_norms
print(count, "checks passed")
