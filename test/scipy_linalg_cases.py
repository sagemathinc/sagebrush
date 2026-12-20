"""SciPy 1.18.1 linalg tutorial and docstring examples (see NOTICE.md).

The tutorial runs in order. Omit drawing, seed unseeded generators and
record expressions (including print arguments) as numerical rows. Regenerate
the .expected file with CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1,
OPENBLAS_NUM_THREADS=1. Each examples section starts with fresh locals.
"""
import sys
sys.tracebacklimit = 0
import json
import warnings
import numpy as np
from scipy import linalg as la


def encode(x):
    if isinstance(x, (tuple, list)):
        return [encode(v) for v in x]
    if x is None or isinstance(x, str):
        return x
    a = np.asarray(x)
    if a.dtype.kind in "iuOb":
        return [str(a.dtype), a.shape, str(a.tolist())]
    values = [str(a.dtype), a.shape, a.real.ravel().tolist()]
    if a.dtype.kind == "c":
        values.append(a.imag.ravel().tolist())
    return values


def row(name, x):
    print(name, json.dumps(encode(x)))


def run(f):
    try:
        f()
    except Exception as e:
        print(f.__name__, type(e).__name__, str(e))


@run
def examples_guide():
    import numpy as np
    A = np.asmatrix('[1 2;3 4]')
    row("guide-3", A)
    row("guide-4", A.I)
    b = np.asmatrix('[5 6]')
    row("guide-6", b)
    row("guide-7", b.T)
    row("guide-8", A * b.T)
    import numpy as np
    from scipy import linalg
    A = np.array([[1, 2], [3, 4]])
    row("guide-12", A)
    row("guide-13", linalg.inv(A))
    b = np.array([[5, 6]])
    row("guide-15", b)
    row("guide-16", b.T)
    row("guide-17", A * b)
    row("guide-18", A.dot(b.T))
    b = np.array([5, 6])
    row("guide-20", b)
    row("guide-21", b.T)
    row("guide-22", A.dot(b))
    import numpy as np
    from scipy import linalg
    A = np.array([[1, 3, 5], [2, 5, 1], [2, 3, 8]])
    row("guide-26", A)
    row("guide-27", linalg.inv(A))
    row("guide-28", A.dot(linalg.inv(A)))
    import numpy as np
    from scipy import linalg
    A = np.array([[1, 2], [3, 4]])
    row("guide-32", A)
    b = np.array([[5], [6]])
    row("guide-34", b)
    row("guide-35", linalg.inv(A).dot(b))
    row("guide-36", A.dot(linalg.inv(A).dot(b)) - b)
    row("guide-37", np.linalg.solve(A, b))
    row("guide-38", A.dot(np.linalg.solve(A, b)) - b)
    import numpy as np
    from scipy import linalg
    A = np.array([[1, 2], [3, 4]])
    row("guide-42", A)
    row("guide-43", linalg.det(A))
    import numpy as np
    from scipy import linalg
    A = np.array([[1, 2], [3, 4]])
    row("guide-47", A)
    row("guide-48", linalg.norm(A))
    row("guide-49", linalg.norm(A, 'fro'))
    row("guide-50", linalg.norm(A, 1))
    row("guide-51", linalg.norm(A, -1))
    row("guide-52", linalg.norm(A, np.inf))
    import numpy as np
    from scipy import linalg
    rng = np.random.default_rng(12345)
    c1, c2 = (5.0, 2.0)
    i = np.r_[1:11]
    xi = 0.1 * i
    yi = c1 * np.exp(-xi) + c2 * xi
    zi = yi + 0.05 * np.max(yi) * rng.standard_normal(len(yi))
    A = np.c_[np.exp(-xi)[:, np.newaxis], xi[:, np.newaxis]]
    c, resid, rank, sigma = linalg.lstsq(A, zi)
    xi2 = np.r_[0.1:1.0:100j]
    yi2 = c[0] * np.exp(-xi2) + c[1] * xi2
    row("fit", (c, resid, rank, sigma, yi2))
    import numpy as np
    from scipy import linalg
    A = np.array([[1, 2], [3, 4]])
    la, v = linalg.eig(A)
    l1, l2 = la
    row("guide-76", (l1, l2))
    row("guide-77", v[:, 0])
    row("guide-78", v[:, 1])
    row("guide-79", np.sum(abs(v ** 2), axis=0))
    v1 = np.array(v[:, 0]).T
    row("guide-81", linalg.norm(A.dot(v1) - l1 * v1))
    import numpy as np
    from scipy import linalg
    A = np.array([[1, 2, 3], [4, 5, 6]])
    row("guide-85", A)
    M, N = A.shape
    U, s, Vh = linalg.svd(A)
    Sig = linalg.diagsvd(s, M, N)
    U, Vh = (U, Vh)
    row("guide-90", U)
    row("guide-91", Sig)
    row("guide-92", Vh)
    row("guide-93", U.dot(Sig.dot(Vh)))
    from scipy import linalg
    A = np.asmatrix('[1 3 2; 1 4 5; 2 3 6]')
    T, Z = linalg.schur(A)
    T1, Z1 = linalg.schur(A, 'complex')
    T2, Z2 = linalg.rsf2csf(T, Z)
    row("guide-99", T)
    row("guide-100", T2)
    row("guide-101", abs(T1 - T2))
    row("guide-102", abs(Z1 - Z2))
    T, Z, T1, Z1, T2, Z2 = map(np.asmatrix, (T, Z, T1, Z1, T2, Z2))
    row("guide-104", abs(A - Z * T * Z.H))
    row("guide-105", abs(A - Z1 * T1 * Z1.H))
    row("guide-106", abs(A - Z2 * T2 * Z2.H))
    from scipy import special, linalg
    rng = np.random.default_rng(12345)
    A = rng.random((3, 3))
    B = linalg.funm(A, lambda x: special.jv(0, x))
    row("guide-111", A)
    row("guide-112", B)
    row("guide-113", linalg.eigvals(A))
    row("guide-114", special.jv(0, linalg.eigvals(A)))
    row("guide-115", linalg.eigvals(B))
    import numpy as np
    from scipy.linalg import inv
    a = np.asarray([[2, 1], [0, 1]])
    a_inv = inv(a)
    row("guide-120", a_inv)
    row("guide-121", a)
    a_inv = inv(a, overwrite_a=True)
    row("guide-123", a_inv)
    row("guide-124", a)
    af = np.asarray(a, order='F', dtype=np.float64)
    a_inv = inv(af, overwrite_a=True)
    row("guide-127", a_inv)
    row("guide-128", af)
    row("guide-129", np.shares_memory(af, a_inv))
@run
def examples_inv():
    import numpy as np
    from scipy import linalg
    a = np.array([[1.0, 2.0], [3.0, 4.0]])
    row("inv-4", linalg.inv(a))
    row("inv-5", a @ linalg.inv(a))
    a = np.stack((np.eye(2), [[1, 2], [3, 4]]))
    row("inv-7", linalg.inv(a))
    a = np.stack((np.eye(2), [[1, 2], [3, 4]]))
    row("inv-9", linalg.inv(a, assume_a='diagonal'))


@run
def examples_solve():
    import numpy as np
    a = np.array([[3, 2, 0], [1, -1, 0], [0, 5, 1]])
    b = np.array([2, 4, -1])
    from scipy.linalg import solve
    x = solve(a, b)
    row("solve-6", x)
    row("solve-7", a @ x == b)
    a = np.arange(12).reshape(3, 2, 2)
    A = a.transpose(0, 2, 1) @ a
    b = np.ones(2)
    row("solve-11", solve(A, b))
    row("solve-12", solve(A, b, assume_a='pos'))
    a = np.stack((np.eye(2), np.arange(1, 5).reshape(2, 2)))
    b = [1, 1]
    row("solve-15", solve(a, b, assume_a='diagonal'))


@run
def examples_solve_triangular():
    import numpy as np
    from scipy.linalg import solve_triangular
    a = np.array([[3, 0, 0, 0], [2, 1, 0, 0], [1, 0, 1, 0], [1, 1, 1, 1]])
    b = np.array([4, 2, 4, 2])
    x = solve_triangular(a, b, lower=True)
    row("solve_triangular-6", x)
    row("solve_triangular-7", a.dot(x))


@run
def examples_solve_banded():
    import numpy as np
    from scipy.linalg import solve_banded
    ab = np.array([[0, 0, -1, -1, -1], [0, 2, 2, 2, 2], [5, 4, 3, 2, 1], [1, 1, 1, 1, 0]])
    b = np.array([0, 1, 2, 2, 3])
    x = solve_banded((1, 2), ab, b)
    row("solve_banded-6", x)


@run
def examples_solveh_banded():
    import numpy as np
    from scipy.linalg import solveh_banded
    ab = np.array([[4, 5, 6, 7, 8, 9], [2, 2, 2, 2, 2, 0], [-1, -1, -1, -1, 0, 0]])
    b = np.array([1, 2, 2, 3, 3, 3])
    x = solveh_banded(ab, b, lower=True)
    row("solveh_banded-6", x)
    hb = np.array([[0, 2 - 1j, 1j, -2 - 1j], [8, 5, 9, 6]])
    b = np.array([1, 1 + 1j, 1 - 2j, 0])
    x = solveh_banded(hb, b)
    row("solveh_banded-10", x)


@run
def examples_det():
    import numpy as np
    from scipy import linalg
    a = np.array([[1, 2, 3], [4, 5, 6], [7, 8, 9]])
    row("det-4", linalg.det(a))
    b = np.array([[0, 2, 3], [4, 5, 6], [7, 8, 9]])
    row("det-6", linalg.det(b))
    c = np.array([[[[1.0, 2.0], [3.0, 4.0]], [[5.0, 6.0], [7.0, 8.0]]], [[[9.0, 10.0], [11.0, 12.0]], [[13.0, 14.0], [15.0, 16.0]]], [[[17.0, 18.0], [19.0, 20.0]], [[21.0, 22.0], [23.0, 24.0]]]])
    row("det-8", linalg.det(c))
    row("det-9", linalg.det(c[0, 0]))


@run
def examples_norm():
    import numpy as np
    from scipy.linalg import norm
    a = np.arange(9) - 4.0
    row("norm-4", a)
    b = a.reshape((3, 3))
    row("norm-6", b)
    row("norm-7", norm(a))
    row("norm-8", norm(b))
    row("norm-9", norm(b, 'fro'))
    row("norm-10", norm(a, np.inf))
    row("norm-11", norm(b, np.inf))
    row("norm-12", norm(a, -np.inf))
    row("norm-13", norm(b, -np.inf))
    row("norm-14", norm(a, 1))
    row("norm-15", norm(b, 1))
    row("norm-16", norm(a, -1))
    row("norm-17", norm(b, -1))
    row("norm-18", norm(a, 2))
    row("norm-19", norm(b, 2))
    row("norm-20", norm(a, -2))
    row("norm-21", norm(b, -2))
    row("norm-22", norm(a, 3))
    row("norm-23", norm(a, -3))


@run
def examples_lstsq():
    import numpy as np
    from scipy.linalg import lstsq
    x = np.array([1, 2.5, 3.5, 4, 5, 7, 8.5])
    y = np.array([0.3, 1.1, 1.5, 2.0, 3.2, 6.6, 8.6])
    M = x[:, np.newaxis] ** [0, 2]
    row("lstsq-7", M)
    p, res, rnk, s = lstsq(M, y)
    row("lstsq-9", p)
    xx = np.linspace(0, 9, 101)
    yy = p[0] + p[1] * xx ** 2
    M1 = np.hstack((M, np.zeros((7, 1))))
    M2 = x[:, np.newaxis] ** [0, 2, 1]
    MM = np.stack((M1, M2))
    x, res, rnk, s = lstsq(MM, y)
    row("lstsq-23", x)
    row("lstsq-24", rnk)


@run
def examples_pinv():
    import numpy as np
    from scipy import linalg
    rng = np.random.default_rng(12345)
    A = rng.standard_normal((9, 6))
    B = linalg.pinv(A)
    row("pinv-6", np.allclose(A @ B @ A, A))
    row("pinv-7", np.allclose(B @ A @ B, B))
    row("pinv-8", np.allclose((A @ B).conj().T, A @ B))
    row("pinv-9", np.allclose((B @ A).conj().T, B @ A))
    a = np.stack((np.zeros((3, 3)), np.eye(3)))
    p, ranks = linalg.pinv(a, return_rank=True)
    row("pinv-12", p.shape)
    row("pinv-13", ranks)


@run
def examples_pinvh():
    import numpy as np
    from scipy.linalg import pinvh
    rng = np.random.default_rng(12345)
    a = rng.standard_normal((9, 6))
    a = np.dot(a, a.T)
    B = pinvh(a)
    row("pinvh-7", np.allclose(a, a @ B @ a))
    row("pinvh-8", np.allclose(B, B @ a @ B))


@run
def examples_eig():
    import numpy as np
    from scipy import linalg
    a = np.array([[0.0, -1.0], [1.0, 0.0]])
    row("eig-4", linalg.eigvals(a))
    b = np.array([[0.0, 1.0], [1.0, 1.0]])
    row("eig-6", linalg.eigvals(a, b))
    a2 = np.stack((a, 2 * a))
    row("eig-8", linalg.eigvals(a2))
    a = np.array([[3.0, 0.0, 0.0], [0.0, 8.0, 0.0], [0.0, 0.0, 7.0]])
    b = 2 * np.eye(3)
    row("eig-11", linalg.eigvals(a, b, homogeneous_eigvals=True))
    a = np.array([[0.0, -1.0], [1.0, 0.0]])
    w, vr = linalg.eig(a)
    row("eig-14", w)
    row("eig-15", vr)
    row("eig-16", a @ vr[:, 0] - w[0] * vr[:, 0])
    row("eig-17", a @ vr[:, 1] - w[1] * vr[:, 1])
    w, vl, vr = linalg.eig(a, left=True, right=True)
    row("eig-19", vl * np.sqrt(2))
    row("eig-20", vr * np.sqrt(2))


@run
def examples_eigh():
    import numpy as np
    from scipy.linalg import eigh
    A = np.array([[6, 3, 1, 5], [3, 0, 5, 1], [1, 5, 6, 2], [5, 1, 2, 2]])
    w, v = eigh(A)
    row("eigh-5", np.allclose(A @ v - v @ np.diag(w), np.zeros((4, 4))))
    w = eigh(A, eigvals_only=True)
    A = np.array([[34, -4, -10, -7, 2], [-4, 7, 2, 12, 0], [-10, 2, 44, 2, -19], [-7, 12, 2, 79, -34], [2, 0, -19, -34, 29]])
    row("eigh-8", eigh(A, eigvals_only=True, subset_by_value=[-np.inf, 10]))
    w, v = eigh(A, subset_by_index=[1, 1])
    row("eigh-10", w)
    row("eigh-11", v.shape)


@run
def examples_eigvals():
    import numpy as np
    from scipy import linalg
    a = np.array([[0.0, -1.0], [1.0, 0.0]])
    row("eigvals-4", linalg.eigvals(a))
    b = np.array([[0.0, 1.0], [1.0, 1.0]])
    row("eigvals-6", linalg.eigvals(a, b))
    a2 = np.stack((a, 2 * a))
    row("eigvals-8", linalg.eigvals(a2))
    a = np.array([[3.0, 0.0, 0.0], [0.0, 8.0, 0.0], [0.0, 0.0, 7.0]])
    b = 2 * np.eye(3)
    row("eigvals-11", linalg.eigvals(a, b, homogeneous_eigvals=True))


@run
def examples_eigvalsh():
    import numpy as np
    from scipy.linalg import eigvalsh
    A = np.array([[6, 3, 1, 5], [3, 0, 5, 1], [1, 5, 6, 2], [5, 1, 2, 2]])
    w = eigvalsh(A)
    row("eigvalsh-5", w)


@run
def examples_svd():
    import numpy as np
    from scipy import linalg
    rng = np.random.default_rng(12345)
    m, n = (9, 6)
    a = rng.standard_normal((m, n)) + 1j * rng.standard_normal((m, n))
    U, s, Vh = linalg.svd(a)
    row("svd-7", U.shape)
    sigma = np.zeros((m, n))
    for i in range(min(m, n)):
        sigma[i, i] = s[i]
    a1 = U @ sigma @ Vh
    row("svd-11", np.allclose(a, a1))
    U, s, Vh = linalg.svd(a, full_matrices=False)
    row("svd-13", U.shape)
    S = np.diag(s)
    row("svd-15", np.allclose(a, U @ S @ Vh))
    s2 = linalg.svd(a, compute_uv=False)
    row("svd-17", np.allclose(s, s2))
    aa = np.stack((a, 2 * a))
    row("svd-19", linalg.svdvals(aa)[0] == linalg.svdvals(a))
    row("svd-20", linalg.svdvals(aa)[1] == 2 * linalg.svdvals(a))


@run
def examples_svdvals():
    import numpy as np
    from scipy.linalg import svdvals
    m = np.array([[1.0, 0.0], [2.0, 3.0], [1.0, 1.0], [0.0, 2.0], [1.0, 0.0]])
    row("svdvals-4", svdvals(m))
    mm = np.stack((m, 2 * m))
    row("svdvals-6", svdvals(mm))
    t = np.linspace(0, np.pi, 2000)
    u = np.array([np.cos(t), np.sin(t)])
    row("svdvals-9", np.linalg.norm(m @ u, axis=0).max())
    v = np.array([0.1, 0.3, 0.9, 0.3])
    p = np.outer(v, v)
    row("svdvals-12", svdvals(p))
    from scipy.stats import ortho_group
    orth = ortho_group.rvs(4)
    row("svdvals-15", svdvals(orth))


@run
def examples_diagsvd():
    import numpy as np
    from scipy.linalg import diagsvd
    vals = np.array([1, 2, 3])
    row("diagsvd-4", diagsvd(vals, 3, 4))
    row("diagsvd-5", diagsvd(vals, 4, 3))


@run
def examples_lu():
    import numpy as np
    from scipy.linalg import lu
    A = np.array([[2, 5, 8, 7], [5, 2, 2, 8], [7, 5, 6, 6], [5, 4, 4, 8]])
    p, l, u = lu(A)
    row("lu-5", np.allclose(A, p @ l @ u))
    row("lu-6", p)
    p, _, _ = lu(A, p_indices=True)
    row("lu-8", p)
    row("lu-9", np.allclose(A, l[p, :] @ u))
    rng = np.random.default_rng(12345)
    A = rng.uniform(low=-4, high=4, size=[3, 2, 4, 8])
    p, l, u = lu(A)
    row("lu-13", p.shape)
    row("lu-14", np.allclose(A, p @ l @ u))
    PL, U = lu(A, permute_l=True)
    row("lu-16", np.allclose(A, PL @ U))


@run
def examples_lu_factor():
    import numpy as np
    from scipy.linalg import lu_factor
    A = np.array([[2, 5, 8, 7], [5, 2, 2, 8], [7, 5, 6, 6], [5, 4, 4, 8]])
    lu, piv = lu_factor(A)
    row("lu_factor-5", piv)
    def pivot_to_permutation(piv):
        perm = np.arange(len(piv))
        for i in range(len(piv)):
            perm[i], perm[piv[i]] = (perm[piv[i]], perm[i])
        return perm
    p_inv = pivot_to_permutation(piv)
    row("lu_factor-8", p_inv)
    L, U = (np.tril(lu, k=-1) + np.eye(4), np.triu(lu))
    row("lu_factor-10", np.allclose(A[p_inv] - L @ U, np.zeros((4, 4))))
    p = np.argsort(p_inv)
    row("lu_factor-12", p)
    row("lu_factor-13", np.allclose(A - L[p] @ U, np.zeros((4, 4))))
    P = np.eye(4)[p]
    row("lu_factor-15", np.allclose(A - P @ L @ U, np.zeros((4, 4))))


@run
def examples_lu_solve():
    import numpy as np
    from scipy.linalg import lu_factor, lu_solve
    A = np.array([[2, 5, 8, 7], [5, 2, 2, 8], [7, 5, 6, 6], [5, 4, 4, 8]])
    b = np.array([1, 1, 1, 1])
    lu, piv = lu_factor(A)
    x = lu_solve((lu, piv), b)
    row("lu_solve-7", np.allclose(A @ x - b, np.zeros((4,))))


@run
def examples_cholesky():
    import numpy as np
    from scipy.linalg import cholesky
    a = np.array([[1, -2j], [2j, 5]])
    L = cholesky(a, lower=True)
    row("cholesky-5", L)
    row("cholesky-6", L @ L.T.conj())


@run
def examples_cho_factor():
    import numpy as np
    from scipy.linalg import cho_factor
    A = np.array([[9, 3, 1, 5], [3, 7, 5, 1], [1, 5, 9, 2], [5, 1, 2, 6]], dtype=float, order='F')
    A_ref = np.copy(A)
    c, low = cho_factor(A)
    row("cho_factor-6", c)
    row("cho_factor-7", np.allclose(c.T @ c - A, np.zeros((4, 4))))
    c, low = cho_factor(A, overwrite_a=True)
    row("cho_factor-9", c)
    row("cho_factor-10", np.allclose(np.triu(c).T @ np.triu(c) - A_ref, np.zeros((4, 4))))


@run
def examples_cho_solve():
    import numpy as np
    from scipy.linalg import cho_factor, cho_solve
    A = np.array([[9, 3, 1, 5], [3, 7, 5, 1], [1, 5, 9, 2], [5, 1, 2, 6]])
    c, low = cho_factor(A)
    x = cho_solve((c, low), [1, 1, 1, 1])
    row("cho_solve-6", np.allclose(A @ x - [1, 1, 1, 1], np.zeros(4)))


@run
def examples_qr():
    import numpy as np
    from scipy import linalg
    rng = np.random.default_rng(12345)
    a = rng.standard_normal((9, 6))
    q, r = linalg.qr(a)
    row("qr-6", np.allclose(a, np.dot(q, r)))
    row("qr-7", q.shape)
    r2 = linalg.qr(a, mode='r')
    row("qr-9", np.allclose(r, r2))
    q3, r3 = linalg.qr(a, mode='economic')
    row("qr-11", q3.shape)
    q4, r4, p4 = linalg.qr(a, pivoting=True)
    d = np.abs(np.diag(r4))
    row("qr-14", np.all(d[1:] <= d[:-1]))
    row("qr-15", np.allclose(a[:, p4], np.dot(q4, r4)))
    P = np.eye(p4.size)[p4]
    row("qr-17", np.allclose(a, np.dot(q4, r4) @ P))
    row("qr-18", np.allclose(a @ P.T, np.dot(q4, r4)))
    row("qr-19", q4.shape)
    q5, r5, p5 = linalg.qr(a, mode='economic', pivoting=True)
    row("qr-21", q5.shape)
    P = np.eye(6)[:, p5]
    row("qr-23", np.allclose(a @ P, np.dot(q5, r5)))


@run
def examples_rq():
    import numpy as np
    from scipy import linalg
    rng = np.random.default_rng(12345)
    a = rng.standard_normal((6, 9))
    r, q = linalg.rq(a)
    row("rq-6", np.allclose(a, r @ q))
    row("rq-7", r.shape)
    r2 = linalg.rq(a, mode='r')
    row("rq-9", np.allclose(r, r2))
    r3, q3 = linalg.rq(a, mode='economic')
    row("rq-11", r3.shape)


@run
def examples_schur():
    import numpy as np
    from scipy.linalg import schur, eigvals
    A = np.array([[0, 2, 2], [0, 1, 2], [1, 0, 1]])
    T, Z = schur(A)
    row("schur-5", T)
    row("schur-6", Z)
    T2, Z2 = schur(A, output='complex')
    row("schur-8", T2)
    row("schur-9", eigvals(T2))
    _, _, sdim = schur(A, output='complex', sort=lambda x: x.imag > 1e-15)
    row("schur-11", sdim)
    _, _, sdim = schur(A, output='real', sort=lambda x, y: y > 1e-15)
    row("schur-13", sdim)


@run
def examples_rsf2csf():
    import numpy as np
    from scipy.linalg import schur, rsf2csf
    A = np.array([[0, 2, 2], [0, 1, 2], [1, 0, 1]])
    T, Z = schur(A)
    row("rsf2csf-5", T)
    row("rsf2csf-6", Z)
    T2, Z2 = rsf2csf(T, Z)
    row("rsf2csf-8", T2)
    row("rsf2csf-9", Z2)


@run
def examples_hessenberg():
    import numpy as np
    from scipy.linalg import hessenberg
    A = np.array([[2, 5, 8, 7], [5, 2, 2, 8], [7, 5, 6, 6], [5, 4, 4, 8]])
    H, Q = hessenberg(A, calc_q=True)
    row("hessenberg-5", H)
    row("hessenberg-6", np.allclose(Q @ H @ Q.conj().T - A, np.zeros((4, 4))))


@run
def examples_expm():
    import numpy as np
    from scipy.linalg import expm, sinm, cosm
    row("expm-3", expm(np.zeros((3, 2, 2))))
    a = np.array([[1.0, 2.0], [-1.0, 3.0]])
    row("expm-5", expm(1j * a))
    row("expm-6", cosm(a) + 1j * sinm(a))


@run
def examples_logm():
    import numpy as np
    from scipy.linalg import logm, expm
    a = np.array([[1.0, 3.0], [1.0, 4.0]])
    b = logm(a)
    row("logm-5", b)
    row("logm-6", expm(b))


@run
def examples_sqrtm():
    import numpy as np
    from scipy.linalg import sqrtm
    a = np.array([[1.0, 3.0], [1.0, 4.0]])
    r = sqrtm(a)
    row("sqrtm-5", r)
    row("sqrtm-6", r.dot(r))


@run
def examples_funm():
    import numpy as np
    from scipy.linalg import funm
    a = np.array([[1.0, 3.0], [1.0, 4.0]])
    row("funm-4", funm(a, lambda x: x * x))
    row("funm-5", a.dot(a))


@run
def examples_sinm():
    import numpy as np
    from scipy.linalg import expm, sinm, cosm
    a = np.array([[1.0, 2.0], [-1.0, 3.0]])
    row("sinm-4", expm(1j * a))
    row("sinm-5", cosm(a) + 1j * sinm(a))


@run
def examples_cosm():
    import numpy as np
    from scipy.linalg import expm, sinm, cosm
    a = np.array([[1.0, 2.0], [-1.0, 3.0]])
    row("cosm-4", expm(1j * a))
    row("cosm-5", cosm(a) + 1j * sinm(a))


@run
def examples_tanm():
    import numpy as np
    from scipy.linalg import tanm, sinm, cosm
    a = np.array([[1.0, 3.0], [1.0, 4.0]])
    t = tanm(a)
    row("tanm-5", t)
    s = sinm(a)
    c = cosm(a)
    row("tanm-8", s.dot(np.linalg.inv(c)))


@run
def examples_null_space():
    import numpy as np
    from scipy.linalg import null_space
    A = np.array([[1, 1], [1, 1]])
    ns = null_space(A)
    row("null_space-5", ns * np.copysign(1, ns[0, 0]))
    from numpy.random import default_rng
    rng = default_rng(12345)
    B = rng.random((3, 5))
    Z = null_space(B)
    row("null_space-10", Z.shape)
    row("null_space-11", np.allclose(B.dot(Z), 0))
    row("null_space-12", Z.T.dot(Z))


@run
def examples_orth():
    import numpy as np
    from scipy.linalg import orth
    A = np.array([[2, 0, 0], [0, 5, 0]])
    row("orth-4", orth(A))
    row("orth-5", orth(A.T))


@run
def examples_matrix_rank():
    import numpy as np
    from numpy.linalg import matrix_rank
    row("matrix_rank-3", matrix_rank(np.eye(4)))
    I = np.eye(4)
    I[-1, -1] = 0.0
    row("matrix_rank-5", matrix_rank(I))
    row("matrix_rank-6", matrix_rank(np.ones((4,))))
    row("matrix_rank-7", matrix_rank(np.zeros((4,))))


@run
def examples_block_diag():
    import numpy as np
    from scipy.linalg import block_diag
    A = [[1, 0], [0, 1]]
    B = [[3, 4, 5], [6, 7, 8]]
    C = [[7]]
    P = np.zeros((2, 0), dtype='int32')
    row("block_diag-7", block_diag(A, B, C))
    row("block_diag-8", block_diag(A, P, B, C))
    row("block_diag-9", block_diag(1.0, [2, 3], [[4, 5], [6, 7]]))


@run
def examples_toeplitz():
    from scipy.linalg import toeplitz
    row("toeplitz-2", toeplitz([1, 2, 3], [1, 4, 5, 6]))
    row("toeplitz-3", toeplitz([1.0, 2 + 3j, 4 - 1j]))


@run
def examples_circulant():
    from scipy.linalg import circulant
    row("circulant-2", circulant([1, 2, 3]))
    row("circulant-3", circulant([[1, 2, 3], [4, 5, 6]]))


@run
def examples_hankel():
    from scipy.linalg import hankel
    row("hankel-2", hankel([1, 17, 99]))
    row("hankel-3", hankel([1, 2, 3, 4], [4, 7, 7, 8, 9]))


@run
def examples_hilbert():
    from scipy.linalg import hilbert
    row("hilbert-2", hilbert(3))


@run
def examples_invhilbert():
    from scipy.linalg import invhilbert
    row("invhilbert-2", invhilbert(4))
    row("invhilbert-3", invhilbert(4, exact=True))
    row("invhilbert-4", invhilbert(16)[7, 7])
    row("invhilbert-5", invhilbert(16, exact=True)[7, 7])


@run
def examples_companion():
    from scipy.linalg import companion
    row("companion-2", companion([1, -10, 31, -30]))


def case(name, f):
    try:
        row(name, f())
    except Exception as e:
        print(name, json.dumps([type(e).__name__, str(e)]))


a = np.array([[1., 2.], [3., 4.]])
b = np.array([1., 2.])
z = a + 1j * a.T
h = np.array([[4., 1.], [1., 3.]])
d = np.diag([2., 3.])
wide = np.ones((2, 3))
singular = np.ones((2, 2))
case("inverse-complex", lambda: la.inv(z))
case("solve-pos", lambda: la.solve([[4., 0.], [1., 3.]], b, lower=True, assume_a="pos"))
case("solve-transpose", lambda: la.solve(a, b, transposed=True, assume_a="gen"))
case("solve-band", lambda: la.solve(h, b, assume_a="banded"))
case("solve-tridiagonal", lambda: la.solve(h, b, assume_a="tridiagonal"))
case("solve-triangular", lambda: la.solve_triangular(z, b, trans="C", unit_diagonal=True))
case("band-rhs", lambda: la.solve_banded((1, 0), [[2., 3.], [1., 0.]], a, overwrite_ab=True))
case("band-positive", lambda: la.solveh_banded([[0., 1.], [4., 3.]], b.copy(), overwrite_b=True))
case("det-complex", lambda: la.det(z))
case("norm-axes", lambda: la.norm(np.stack((a, h)), 1, axis=(2, 1), keepdims=True))
case("norm-complex", lambda: la.norm(z, "nuc"))
case("gelsy", lambda: la.lstsq(a, b, lapack_driver="gelsy", cond=0.1))
case("gelss", lambda: la.lstsq(a, b, lapack_driver="gelss", cond=1.))
case("gelsd", lambda: la.lstsq(np.vstack((a, b)), [2., 1., 3.], lapack_driver="gelsd"))
case("pinv-cut", lambda: la.pinv(d, atol=2., rtol=0., return_rank=True))
case("pinvh-cut", lambda: la.pinvh(-d, rtol=0.7, return_rank=True))
case("eig-both", lambda: la.eig(a, left=True))
case("eig-left", lambda: la.eig(a, left=True, right=False))
case("eig-diagonal", lambda: la.eig(d, h * np.eye(2)))
case("eigh-type", lambda: la.eigh(h, d, type=2, eigvals_only=True))
case("eigvalsh-bounds", lambda: la.eigvalsh(d, subset_by_value=(2., 3.)))
case("eigvalsh-index", lambda: la.eigvalsh(h, d, subset_by_index=(0, 0)))
case("svd-driver", lambda: la.svd(a, lapack_driver="gesvd"))
case("lu-complex", lambda: la.lu(z, permute_l=True))
case("lu-indices", lambda: la.lu(a, p_indices=True))
case("lu-adjoint", lambda: la.lu_solve(la.lu_factor(z), b, trans=2))
case("cho-lower", lambda: la.cho_solve(la.cho_factor(h, lower=True), b))
case("qr-raw", lambda: la.qr(a, mode="raw", pivoting=True))
case("qr-pivot", lambda: la.qr(a, pivoting=True))
case("rq-square", lambda: la.rq(a))
case("schur-rhp", lambda: la.schur(a, sort="rhp"))
case("schur-unit", lambda: la.schur(np.diag([2., 1., 0.5]), sort="iuc")[2])
case("log-jordan", lambda: la.logm([[2., 1.], [0., 2.]]))
case("sqrt-negative", lambda: la.sqrtm(-d))
case("funm-error", lambda: la.funm(a, np.exp, disp=False))
case("block-stack", lambda: la.block_diag(np.stack([a, h]), b))
case("toeplitz-stack", lambda: la.toeplitz(a))
case("kron", lambda: np.kron(a, b))
case("error-alias", lambda: la.LinAlgError is np.linalg.LinAlgError)
case("singular-inverse", lambda: la.inv(singular))
case("singular-solve", lambda: la.solve(singular, b))
case("solve-trans-complex", lambda: la.solve(z, b, transposed=True))
case("solve-shape", lambda: la.solve(a, [1, 2, 3]))
case("triangular-singular", lambda: la.solve_triangular(np.zeros((2, 2)), b))
case("triangular-shape", lambda: la.solve_triangular(a, [1]))
case("bad-band", lambda: la.solve_banded((1, 1), a, b))
case("band-singular", lambda: la.solve_banded((1, 1), np.zeros((3, 2)), b))
case("band-indefinite", lambda: la.solveh_banded(singular, b))
case("cho-shape", lambda: la.cho_solve((a, False), [1]))
case("bad-eig", lambda: la.eig(a, wide))
case("bad-eigh", lambda: la.eigh(h, np.eye(3)))
case("bad-subset", lambda: la.eigh(h, subset_by_index=[0, 2]))
case("bad-rank", lambda: la.pinvh(a, atol=-1))
case("bad-diagsvd", lambda: la.diagsvd(b, 3, 4))
case("bad-schur", lambda: la.schur(wide))
case("bad-root", lambda: la.sqrtm(wide))
case("bad-log", lambda: la.logm(wide))
case("bad-companion", lambda: la.companion([0, 1]))
case("finite", lambda: la.hessenberg([[np.inf]]))
case("unchecked", lambda: la.solve_triangular([[1., 1.], [np.nan, 1.]], b, check_finite=False))
case("bad-cho-list", lambda: la.cho_factor([[2., 1.], [1., 2.]]))
case("empty-lu", lambda: la.lu(np.zeros((0, 2))))
case("empty-schur", lambda: la.schur(np.empty((0, 0)), 'complex'))
case("empty-log", lambda: la.logm(np.empty((0, 0))))
case("empty-funm", lambda: la.funm(np.empty((0, 0)), np.exp))
case("bad-eig-list", lambda: la.eigvals([[1, 2]]))
case("bad-tri-scalar", lambda: la.solve_triangular(d, 1))
case("hess-small", lambda: la.hessenberg(z, calc_q=True))
case("lower-schur", lambda: la.schur([[1., 0.], [2., 3.]]))
case("bad-band-size", lambda: la.solveh_banded([[5], [1]], [2]))
case("empty-gelss", lambda: la.lstsq(a, np.ones((2, 0)), lapack_driver="gelss"))
case("qr-eye", lambda: la.qr(np.eye(3)))
case("shared", lambda: np.shares_memory(a, a.T))
case("disjoint", lambda: np.shares_memory(a, a.copy()))
case("eig-homogeneous", lambda: la.eig(a, np.diag([1., 2.]), left=True, homogeneous_eigvals=True))
case("eig-infinite", lambda: la.eig(a, np.diag([1., 0.]), left=True, homogeneous_eigvals=True))
case("gelsy-rank", lambda: la.lstsq(a, b, lapack_driver="gelsy", cond=2.))
case("gelsy-wide", lambda: la.lstsq(np.array([[1., 2., 3.], [4., 5., 6.]]), b, lapack_driver="gelsy"))
case("gelsd-deficient", lambda: np.isnan(la.lstsq(np.ones((3, 2)), [1., 2., 3.])[1]))
case("complex-j0", lambda: __import__("scipy.special", fromlist=["jv"]).jv(0, 1+1j))


@run
def examples_kron():
    # SciPy 1.18 removed scipy.linalg.kron; these are NumPy's kron examples.
    kron = np.kron
    row("kron-2", kron([1, 10, 100], [5, 6, 7]))
    row("kron-3", kron([5, 6, 7], [1, 10, 100]))
    row("kron-4", kron(np.eye(2), np.ones((2, 2))))
    a = np.arange(100).reshape((2, 5, 2, 5))
    b = np.arange(24).reshape((2, 3, 4))
    c = kron(a, b)
    row("kron-8", c.shape)
    I = (1, 3, 0, 2)
    J = (0, 2, 1)
    J1 = (0,) + J
    S1 = (1,) + b.shape
    K = tuple(np.array(I) * np.array(S1) + np.array(J1))
    row("kron-14", c[K] == a[I] * b[J])


from numpy import linalg as LA
case("LinAlgError-2", lambda: LA.inv(np.zeros((2, 2))))
case("symmetric-pair", lambda: la.eigh(h))
case("symmetric-repeat", lambda: la.eigh(np.eye(2)))
case("generalized-vectors", lambda: la.eigh(h, d))
case("wide-basis", lambda: la.svd(np.random.default_rng(47).standard_normal((4, 6))))


# Regression and boundary cases. Include the container type where SciPy's
# batch wrappers differ from the single-matrix return convention.
from scipy.stats import ortho_group

I = np.eye(2)
signed = np.array([[-0., 1.], [1., 0.]])
empty = np.empty((0, 2, 2))
big = np.array([[0., 1.e20], [0., 0.]])
spread = np.diag([1.e200, 1.e-200])
pair = np.array([[1., 2.], [-2., -1.]])
M = np.asmatrix([[1, 2], [3, 4]])
B = np.stack([I, I])


def signed_pair():
    w, v = la.eigh(signed)
    return w, v, np.allclose(signed @ v, v * w), la.pinvh(signed)


case("signed-zero", signed_pair)
case("empty-svd", lambda: la.svd(empty))
case("empty-thin", lambda: la.svd(np.empty((3, 0, 2, 3), dtype=np.complex64), False))
case("empty-qr", lambda: la.qr(empty))
case("empty-eig", lambda: la.eig(empty))
case("empty-eigvals", lambda: la.eigvals(empty))
case("empty-pinv", lambda: la.pinv(empty, return_rank=True))
case("transposed-rhs", lambda: la.solve(I, [1j, 2j], transposed=True))
case("large-expm", lambda: la.expm(1j * big))
case("large-trig", lambda: (la.sinm(big), la.cosm(big), la.tanm(big)))
case("large-jordan", lambda: la.expm(I + big))
case("empty-core-solve", lambda: la.solve(np.empty((3, 0, 0)), np.empty(0)))
# Normalize tiny entries so absolute comparison tolerances cannot hide zeros.
case("spread-schur", lambda: la.schur(spread)[0][1, 1] * 1.e200)
case("spread-root", lambda: la.sqrtm(spread)[1, 1] * 1.e100)
case("spread-log", lambda: la.logm(spread))
case("spread-pinv", lambda: la.pinv(spread, rtol=0, return_rank=True))
case("spread-null", lambda: la.null_space(spread, rcond=0))
case("tiny-imaginary", lambda: la.sqrtm([[-1.e-26]]) * 1.e13)
case("large-pencil", lambda: la.eigvals(1.e200 * np.array([[2., 1.], [1., 3.]]), 1.e200 * I))
case("schur-axis", lambda: [la.schur(pair, sort=side)[2] for side in ("lhp", "rhp")])
case("mixed-mul", lambda: (type(I * M).__name__, I * M))
case("mixed-matmul", lambda: M @ np.array([1, 2]))
case("complex-matrix-inv", lambda: np.asmatrix([[1j]]).I)
case("array-no-copy", lambda: np.array(I, order="F", copy=False))
case("asarray-no-copy", lambda: np.asarray(I, order="F", copy=False))
case("array-no-copy-view", lambda: np.shares_memory(I, np.asarray(I.T, order="F", copy=False)))
case("ortho-integer", lambda: ortho_group.rvs(2, random_state=0))


def seeded():
    np.random.seed(42)
    q = ortho_group.rvs(2)
    np.random.seed(42)
    return q, np.array_equal(q, ortho_group.rvs(2))


case("ortho-global", seeded)


def overwrite(f, order):
    a = np.array([[4., 0.], [0., 9.]], order=order)
    r = f(a, overwrite_a=True)
    return np.shares_memory(a, r[0] if isinstance(r, tuple) else r), a


def solve_in_place(f, a):
    b = np.array([4., 9.])
    x = f(a, b, overwrite_b=True)
    return np.shares_memory(b, x), b


for order in ("C", "F"):
    for f in (la.cholesky, la.lu_factor, la.schur):
        case("overwrite-" + f.__name__ + order, lambda: overwrite(f, order))
for f, arg in ((la.solve, d), (la.solve_triangular, d), (la.cho_solve, la.cho_factor(d)),
               (la.lu_solve, la.lu_factor(d)), (la.solveh_banded, np.array([[2., 3.]]))):
    case("overwrite-" + f.__name__, lambda: solve_in_place(f, arg))
for driver in ("gelss", "gelsy", "gelsd"):
    case("residues-" + driver, lambda: la.lstsq(I, [1j, 2j], lapack_driver=driver)[1])
case("root-complex64", lambda: la.sqrtm(I.astype("complex64")))
case("log-float32", lambda: la.logm(I.astype("float32")))
case("batch-containers", lambda: [type(x).__name__ for x in
     (la.schur(B), la.rq(B), la.lu_factor(B), la.pinvh(B, return_rank=True),
      la.hessenberg(B, calc_q=True), la.funm(B, np.exp, disp=False), la.qr(B), la.svd(B))])
case("schur-work", lambda: la.schur(I, lwork=1))
case("rq-work", lambda: la.rq(I, lwork=1))
case("qr-work", lambda: la.qr(I, lwork=1))
case("negative-null", lambda: la.null_space(I, rcond=-1))
case("negative-orth", lambda: la.orth(I, rcond=-1))
case("unchecked-gesvd", lambda: np.isnan(la.svd([[np.nan]], check_finite=False, lapack_driver="gesvd")[1]))
case("unchecked-gesdd", lambda: la.svd([[np.nan]], check_finite=False))
case("unchecked-slice", lambda: la.svd(np.stack((I, I * np.nan)), check_finite=False))
case("empty-lstsq", lambda: la.lstsq(np.empty((0, 3, 2), dtype="complex64"), np.ones(3, dtype="float32")))
case("empty-complex-chol", lambda: la.cholesky(empty.astype("complex64")))
case("spread-log-extreme", lambda: la.logm(np.diag([1.e250, 1.e-250])))
case("spread-zero-cutoff", lambda: la.pinv(np.array([[1., 0.], [0., 1e-20], [0., 0.]]), rtol=0, return_rank=True))
case("work-complex", lambda: la.schur(I, output="complex", lwork=1))
case("work-rq-wide", lambda: la.rq(np.eye(2, 3), lwork=2))
case("work-qr-boundary", lambda: la.qr(I, lwork=2))
case("complex-residual", lambda: la.lstsq(np.eye(3, 2), [1j, 2j, 3j])[1])


def overwrite_system():
    a = np.array([[4., 1.], [1., 3.]], order="F")
    b = np.array([[2., 3.], [1., 2.]], order="F")
    x = la.solve(a, b, overwrite_a=True, overwrite_b=True)
    return a, b, np.shares_memory(b, x)


case("overwrite-system", overwrite_system)
case("empty-functions", lambda: [f(empty.astype("complex64")) for f in (la.sqrtm, la.expm, la.inv, la.det)])
case("empty-tan", lambda: la.tanm(empty))
case("empty-batch-log", lambda: la.logm(empty))
case("empty-sin", lambda: la.sinm(empty))


def overwrite_general():
    a = np.array([[1., 2.], [3., 4.]], order="F")
    x = la.solve(a, [1., 2.], overwrite_a=True)
    return a, x


case("overwrite-general", overwrite_general)


# SciPy 1.18 removed scipy.linalg.kron
case("no-kron", lambda: hasattr(la, "kron"))

# Integer LAPACK promotion, including a mixed signed/unsigned pair.
for dtype in ("int8", "int16", "uint8", "uint16", "int32", "bool"):
    eye = np.eye(1, dtype=dtype)
    rhs = np.ones(1, dtype=dtype)
    for f in (la.cho_factor, la.cholesky, la.eigh, la.eigvalsh, la.inv, la.lu, la.lu_factor,
              la.null_space, la.orth, la.pinv, la.pinvh, la.qr, la.rq, la.svd, la.svdvals,
              la.eig, la.eigvals, la.schur):
        case(f.__name__ + "-" + dtype, lambda: f(eye))
    for f in (la.solve_triangular, la.solveh_banded, la.solve, la.lstsq):
        case(f.__name__ + "-" + dtype, lambda: f(eye, rhs))
    case("cho-solve-" + dtype, lambda: la.cho_solve((eye, False), rhs))
    case("band-" + dtype, lambda: la.solve_banded((0, 0), eye, rhs))
    case("sqrt-" + dtype, lambda: la.sqrtm(np.eye(2, dtype=dtype)))
case("mixed-small", lambda: la.solve_triangular(np.eye(2, dtype="int16"), np.ones(2, dtype="uint16")))
case("mixed-solve", lambda: la.solve(np.eye(2, dtype="int16"), np.ones(2, dtype="float32")))
case("lu-column", lambda: la.lu_factor([1, 2, -4]))
case("lu-scalar", lambda: la.lu_factor(3))
case("lu-no-rows", lambda: la.lu_factor([]))
case("lu-batch-empty", lambda: la.lu(np.empty((0, 2, 3))))
case("lu-indices-empty", lambda: la.lu(np.empty((0, 3, 2)), p_indices=True))
case("lstsq-no-columns", lambda: la.lstsq(np.empty((2, 0)), [1, 2]))
case("lstsq-zero", lambda: la.lstsq(np.empty((0, 0)), []))
case("lstsq-zero-rhs", lambda: la.lstsq(np.empty((0, 0)), np.empty((0, 2))))
case("lstsq-list-rhs", lambda: la.lstsq(np.eye(2), [1, 2]))
case("sqrt-short", lambda: la.sqrtm(np.array([[4]], dtype=np.int16)))
case("sqrt-nan", lambda: np.isnan(la.sqrtm([[np.nan]])))
case("sqrt-inf", lambda: np.isposinf(la.sqrtm([[np.inf]])))
for f in (la.sinm, la.cosm):
    case(f.__name__ + "-nan", lambda: np.isnan(f([[0, np.nan], [0, 0]])))
    case(f.__name__ + "-inf", lambda: np.isnan(f([[0, np.inf], [0, 0]])))
    case(f.__name__ + "-diag", lambda: np.isnan(f([[np.nan, 0], [0, 1]])))
case("tan-nan", lambda: la.tanm([[0, np.nan], [0, 0]]))
case("circulant-zero", lambda: la.circulant(np.empty((0, 2))))
case("toeplitz-zero", lambda: la.toeplitz(np.empty((0, 2))))
case("eigvalsh-zero", lambda: la.eigvalsh(np.empty((0, 2, 2))))
case("hankel-scalar", lambda: la.hankel(1))
case("hankel-row-scalar", lambda: la.hankel([1], 2))
case("hankel-column-scalar", lambda: la.hankel(1, [1]))
case("hilbert-float", lambda: la.hilbert(2.5))

case("symmetric", lambda: la.issymmetric(h))
case("symmetric-tol", lambda: la.issymmetric([[1., 2.], [2.01, 4.]], atol=.02))
case("symmetric-complex", lambda: la.issymmetric([[1., 2j], [-2j, 3.]]))
case("hermitian", lambda: la.ishermitian([[1., 2j], [-2j, 3.]]))
case("imag-diag", lambda: la.ishermitian([[1j]]))
case("asymmetric", lambda: la.issymmetric(wide))
case("bandwidth", lambda: la.bandwidth([[0, 1, 2], [0, 3, 4]]))
case("power", lambda: la.fractional_matrix_power([[4.]], .5))
case("power-negative", lambda: la.fractional_matrix_power(h, -.25))
case("polar", lambda: la.polar(h))
case("polar-left", lambda: la.polar(np.array([[1., 2., 3.], [4., 5., 6.]]), "left"))
case("tri-eigh", lambda: la.eigh_tridiagonal([2, 2], [1]))
case("tri-eigvals", lambda: la.eigvalsh_tridiagonal([2, 2, 2], [1, 1], select="i", select_range=(0, 1)))
case("tri-length", lambda: la.eigh_tridiagonal([2, 2], []))
case("band-eig", lambda: la.eig_banded([[2, 3]]))
case("band-values", lambda: la.eigvals_banded([[2, 2, 2], [1, 1, 0]], lower=True))
case("procrustes", lambda: la.orthogonal_procrustes(I, [[0, 1], [-1, 0]]))
case("angles", lambda: la.subspace_angles(np.eye(3, 2), [[1.], [0.], [1.]]))
case("angles-same", lambda: la.subspace_angles(I, I))

upper = np.array([[99., 1., 1.], [4., 4., 4.]])
case("band-chol", lambda: la.cholesky_banded(upper))
case("band-chol-low", lambda: la.cholesky_banded([[4., 4.], [1., 0.]], lower=True))
case("band-chol-fail", lambda: la.cholesky_banded([[1., -1.]]))
case("band-cho-solve", lambda: la.cho_solve_banded((la.cholesky_banded(upper), False), [1, 2, 3]))
case("toeplitz-solve", lambda: la.solve_toeplitz([2, 1], [1, 2]))
case("toeplitz-pair", lambda: la.solve_toeplitz(([3, 2j], [0, 1]), I))
case("toeplitz-minor", lambda: la.solve_toeplitz([0, 1], [1, 2]))
case("toeplitz-product", lambda: la.matmul_toeplitz(([1, 2], [0, 3, 4]), [1, 2, 3]))
case("circ-solve", lambda: la.solve_circulant([2, 1], [1, 2]))
case("circ-singular", lambda: la.solve_circulant([1, 1], [1, 2]))
case("circ-least", lambda: la.solve_circulant([1, 1], [1, 2], singular="lstsq"))
case("sylvester", lambda: la.solve_sylvester(h, [[2.]], [[3.], [5.]]))
case("lyap", lambda: la.solve_lyapunov([[-1.]], [[2.]]))
case("lyap-continuous", lambda: la.solve_continuous_lyapunov(-h, a))
case("lyap-discrete", lambda: la.solve_discrete_lyapunov(a / 10, I))
case("care", lambda: la.solve_continuous_are(I, I, I, I))
case("dare", lambda: la.solve_discrete_are(I, I, I, I))
case("ldl-lower", lambda: la.ldl(h))
case("ldl-upper", lambda: la.ldl(h, lower=False))

case("hadamard", lambda: la.hadamard(4))
case("hadamard-order", lambda: la.hadamard(3))
case("pascal", lambda: la.pascal(4))
case("pascal-lower", lambda: la.pascal(4, "lower", exact=False))
case("invpascal", lambda: la.invpascal(4))
case("invpascal-upper", lambda: la.invpascal(4, "upper"))
case("helmert", lambda: la.helmert(3))
case("helmert-full", lambda: la.helmert(4, full=True))
case("leslie", lambda: la.leslie([1, 2, 3], [4, 5]))
case("fiedler", lambda: la.fiedler([1, -3, 4]))
case("fiedler-companion", lambda: la.fiedler_companion([2, 3, -1, 4, 5, 6]))
for mode in ("full", "valid", "same"):
    case("convolution-" + mode, lambda: la.convolution_matrix([1, 2, 3, 4], 3, mode))
case("khatri-rao", lambda: la.khatri_rao([[1, 2], [3, 4]], [[5, 6], [7, 8]]))
case("sketch", lambda: la.clarkson_woodruff_transform(np.eye(4), 2, seed=1))
case("sketch-single", lambda: la.clarkson_woodruff_transform(I, 1, seed=1))
case("sinh", lambda: la.sinhm(a))
case("cosh", lambda: la.coshm(a))
case("tanh", lambda: la.tanhm(a))
case("sign", lambda: la.signm(np.diag([-3., 0., 2.])))
case("sign-indefinite", lambda: la.signm([[2., 1.], [1., -2.]]))
case("frechet", lambda: la.expm_frechet(a, h))
case("frechet-only", lambda: la.expm_frechet(h, a, compute_expm=False))
case("exp-condition", lambda: la.expm_cond(a))

case("balance", lambda: la.matrix_balance(h))
case("balance-scale", lambda: la.matrix_balance([[1, 100], [1, 1]], separate=True))
case("balance-permute", lambda: la.matrix_balance([[1, 0], [1, 2]]))
case("real-block", lambda: la.cdf2rdf(np.array([1j, -1j]), np.array([[1, 1], [1j, -1j]])))
case("real-pair", lambda: la.cdf2rdf(np.array([1., 2.]), I))
case("qz", lambda: la.qz([[-1.]], [[-2.]]))
case("ordqz", lambda: la.ordqz(np.diag([-1., 1.]), d))
case("cs", lambda: la.cossin(I, 1, 1))
case("cs-angle", lambda: la.cossin(np.array([[.8, .6], [-.6, .8]]), 1, 1, separate=True))
case("qr-product", lambda: la.qr_multiply(a, h))
case("qr-left", lambda: la.qr_multiply(h, b, mode="left", pivoting=True))
case("qr-insert", lambda: la.qr_insert(I, I, np.ones(2), 1))
case("qr-delete", lambda: la.qr_delete(I, I, 0))
case("qr-update", lambda: la.qr_update(I, I, np.ones(2), np.ones(2)))
case("qr-delete-column", lambda: la.qr_delete(np.eye(3), np.eye(3), 1, which="col"))
case("qr-insert-column", lambda: la.qr_insert(I, I, np.ones(2), 0, which="col"))
case("blas-callable", lambda: [callable(la.get_blas_funcs), callable(la.get_lapack_funcs),
                              callable(la.find_best_blas_type)])
case("blas-prefix", lambda: tuple(map(str, la.find_best_blas_type((I.astype("int16"),)))))
case("blas-layout", lambda: tuple(map(str, la.find_best_blas_type((I.astype("complex64").T, I)))))
case("qr-update-sign", lambda: la.qr_update(I, I, np.array([.1, -1.]), np.array([1., -2.])))
case("qr-insert-sign", lambda: la.qr_insert(I, I, np.array([.1, -3.]), 1))
case("tri-select-type", lambda: la.eigh_tridiagonal([1, 2], [1], select="i", select_range=(0., 1.)))
case("balance-shape", lambda: la.matrix_balance(wide))
case("lu-empty-short", lambda: la.lu_factor(np.empty((0, 2), dtype=np.int16)))
case("circ-single", lambda: la.solve_circulant(np.array([2, 1], np.float32), np.array([1, 2], np.float32)))
case("circ-empty", lambda: la.solve_circulant([], []))
case("conv-nonintegral", lambda: la.convolution_matrix([1, 2], 1.5))
case("root-neg-inf", lambda: np.isposinf(la.sqrtm([[-np.inf]]).imag))

# Regression cases against SciPy 1.18.1 and NumPy 2.5.1. Scale before
# comparing so even subnormal squares cannot hide behind absolute tolerance.


def warned(f):
    with warnings.catch_warnings(record=True) as records:
        warnings.simplefilter("always")
        result = f()
    return result, [(type(w.message).__name__, str(w.message)) for w in records]


def gram(lib, full):
    # The basis of the null space is not unique.
    u, s, vh = lib.svd([[1, 0, 0], [1.1e-8, 0, 0], [0, 0, 0]], full_matrices=full)
    return u.T @ u, s, vh @ vh.T, (u * s) @ vh


def rotation(lib, scale, vectors):
    m = np.array([[0, scale], [-scale, 0]])
    if not vectors:
        return lib.eigvals(m) / scale
    w, v = lib.eig(m)
    return w / scale, (m / scale) @ v - v * (w / scale), np.sum(abs(v)**2, axis=0)


def nan_pattern(x):
    return np.isnan(x), np.where(np.isnan(x), 0., x)


dependent = [[2, 0, 1], [1, 1, 1], [3, 1, 2]]
psd = [[10, 10], [10, 10]]
chain = np.array([[0., 1., 0.], [1., 0., 1.], [0., 1., 0.]])
tiny = np.array([3e-23], np.float32)
for lib, prefix in ((la, "sp"), (np.linalg, "np")):
    case("01-" + prefix, lambda: lib.solve(dependent, [1, 0, 0]))
    case("02-" + prefix, lambda: lib.inv(dependent))
    case("03-" + prefix, lambda: lib.cholesky(psd))
    for full in (True, False):
        case("04-" + prefix + str(full), lambda: gram(lib, full))
    for scale in (1.e-200, 1.e200):
        for vectors in (True, False):
            case("06-" + prefix + str(scale) + str(vectors), lambda: rotation(lib, scale, vectors))
        case("07-" + prefix + str(scale), lambda: lib.eigvalsh(chain * scale) / scale)
    case("08-" + prefix, lambda: float(lib.norm(tiny)) / float(tiny[0]))
case("05-scaled", lambda: la.expm([[0, 1.e-10], [1.e10, 0]]) * [[1, 1.e10], [1.e-10, 1]])
case("07-values", lambda: la.eigh(chain * 1.e200, eigvals_only=True) / 1.e200)
case("09-triangular", lambda: la.solve_triangular([[2]], [4]))
case("10-row", lambda: la.solve([[2]], [2, 4]))
case("10-scalar", lambda: la.solve(2, 4))
case("11-lu", lambda: warned(lambda: la.lu_factor([[0.]])))
ill = np.diag([1., 1.e-20])
case("12-solve", lambda: warned(lambda: la.solve(ill, [1, 1])))
case("12-inv", lambda: warned(lambda: la.inv(ill)))
case("13-solve", lambda: la.solve([[1]], [1j]))
case("13-inv", lambda: la.inv([[1j]]))
case("13-det", lambda: la.det([[1j]]))
case("14-eigh", lambda: la.eigh([[1+0j]])[0])
case("14-svd", lambda: la.svd([[1j]], compute_uv=False))
case("14-norm", lambda: la.norm([[1j]], 2))
case("14-chol", lambda: la.cholesky([[4, 1j], [-1j, 2]]))
case("14-qr", lambda: la.qr([[1j]]))
case("14-lu", lambda: la.lu([[1j]]))
case("14-exp", lambda: la.expm([[0, 1j], [1j, 0]]))
case("15-lu", lambda: la.lu_factor([[[1]]])[1])
case("15-pos", lambda: la.solve([[[1]]], [1], assume_a="pos"))
for structure in ("banded", "tridiagonal"):
    case("16-" + structure, lambda: la.solve([[1]], [1], assume_a=structure))
case("17-pivot", lambda: la.qr([[1]], pivoting=True)[-1])
case("17-raw", lambda: la.qr([[1]], mode="raw")[1])
case("18-pencil", lambda: la.eigvals([[1]], [[2]]))
case("18-left", lambda: la.eig([[1]], left=True)[1])
case("19-subset", lambda: la.eigh([[1]], subset_by_index=[0, 0])[0])
case("19-gesvd", lambda: la.svd([[1]], lapack_driver="gesvd")[1])
case("20-small", lambda: la.inv(np.array([[1]], np.int8)))
nonfinite = [[np.nan, 0], [0, 1]]
case("22-solve", lambda: nan_pattern(la.solve(nonfinite, [1, 1], check_finite=False)))
case("22-inv", lambda: nan_pattern(la.inv(nonfinite, check_finite=False)))
case("23-inf", lambda: la.expm([[-np.inf, 0], [0, 0]]))
case("24-rhs", lambda: la.solve([[0]], np.empty((1, 0))))
case("24-batch", lambda: la.solve(np.empty((2, 0, 0)), []))
case("25-lu", lambda: la.lu(np.empty((0, 0))))
case("25-svd", lambda: la.svd(np.empty((0, 1, 1)))[1])
case("26-work", lambda: la.qr(np.eye(2), lwork=1))
case("27-string", lambda: la.det([["1"]]))
case("27-object", lambda: warned(lambda: la.norm(np.array([1], object))))
case("28-zero", lambda: la.solve([[0]], [1]))
case("lu-third-pivot", lambda: warned(lambda: la.lu_factor(dependent)))
case("pivot-near", lambda: warned(lambda: la.solve([[1., 1.], [1., 1.+2.**-52]], [1., 1.])))
case("chol-rounding", lambda: la.cholesky([[2., 2.], [2., 2.]], lower=True))
case("exp-extreme", lambda: la.expm([[0., -1.e-200], [1.e200, 0.]]) * [[1., 1.e200], [1.e-200, 1.]])
case("eig-triangle", lambda: np.linalg.eigvalsh([[0., 1.e200], [1.e-200, 0.]]) / 1.e-200)
case("norm-tiny", lambda: la.norm(np.array([3.e-23, -4.e-23], np.float32)) / 1.e-23)
case("norm-large", lambda: la.norm(np.array([3.e30, -4.e30], np.float32)) / 1.e30)
case("complex-lu-batch", lambda: la.lu(np.array([[[1j]], [[2j]]], np.complex64)))
case("warn-batch", lambda: warned(lambda: la.solve(np.stack((ill, ill * 2)), [1, 1])))
case("warn-gen", lambda: warned(lambda: la.solve([[1., 1.], [0., 1.e-20]], [1, 1], assume_a="gen")))
case("warn-triangular", lambda: warned(lambda: la.inv([[1., 1.], [0., 1.e-20]])))
case("warn-single", lambda: warned(lambda: la.inv(np.diag(np.array([1., 1.e-9], np.float32)))))
case("warn-threshold", lambda: warned(lambda: la.solve(np.diag([1., 2.**-52]), [1, 1])))
case("exp-byte-matrix", lambda: la.expm(np.eye(2, dtype=np.uint8)))
for kind in ("float32", "complex64", "complex128", "int16"):
    matrix = np.array(dependent, dtype=kind)
    case("dependent-lu-" + kind, lambda: warned(lambda: la.lu_factor(matrix)))
    case("dependent-solve-" + kind, lambda: la.solve(matrix, np.ones(3, dtype=kind)))
    case("dependent-inv-" + kind, lambda: la.inv(matrix))
case("det-zero-complex", lambda: np.signbit(la.det(np.array(dependent, complex)).real))
case("det-zero-singleton", lambda: np.signbit(la.det([[-0.]])))
