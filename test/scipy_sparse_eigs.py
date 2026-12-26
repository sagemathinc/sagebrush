"""eigs of real nonsymmetric matrices: residuals, not digits. Runs under SciPy too."""
import sys
import numpy as np
import scipy.sparse as sp
from scipy.sparse.linalg import ArpackNoConvergence, eigs


def check(name, a, limit, k, which, sigma=None):
    w, v = eigs(sp.csc_array(a), k=k, which=which, sigma=sigma, v0=np.ones(len(a), a.dtype))
    a = a.astype(float)
    residual = abs(a @ v - v * w).max() / np.linalg.norm(a)
    # A pair may be cut at k, so at most one value lacks its conjugate.
    single = sum(abs(w - x.conjugate()).min() > 1e-3 * abs(x) for x in w)
    ok = residual <= limit and len(w) == k and single <= 1 and np.allclose(np.linalg.norm(v, axis=0), 1)
    print(name, k, which, sigma, "ok" if ok else "WRONG residual %.1e" % residual)


def normal(seed, n=30):
    return np.random.default_rng(seed).standard_normal((n, n))


rows = np.logspace(0, -9, 30)[:, None]
check("scaled rows", normal(5) * rows, 1e-12, 4, "LR")
check("scaled rows, shifted", normal(0) * rows, 1e-12, 5, "LM", 1.7)
check("plain", normal(4), 1e-13, 2, "LM")
check("plain, shifted", normal(6), 1e-12, 2, "SR", 1.7)
check("float32, shifted", normal(6, 25).astype(np.float32), 1e-5, 2, "LR", 1.7)


def toeplitz(n, c):
    d = np.diag(np.ones(n - 1), 1)
    return (2 * np.eye(n) - d + c * d.T).astype(np.float32)


check("float32, far from normal", toeplitz(30, .7), 1e-6, 2, "LM", 0)
check("float32, close pairs", toeplitz(30, -.1), 1e-6, 2, "LM", 0)
check("float32, close real values", toeplitz(40, -.35), 1e-6, 5, "LM", 0)
check("float32, inverse near singular", toeplitz(30, -.1), 1e-6, 2, "LM", 1.7)


def selected(name, a, want, limit, which, **start):
    """Which eigenvalues, not only whether they are some."""
    for vectors in (False, True):
        got = eigs(sp.csc_array(a.astype(np.float32)), k=len(want), which=which, return_eigenvectors=vectors, **start)
        w = np.sort((got[0] if vectors else got).real)
        print(name, vectors, "ok" if np.allclose(w, want, rtol=0, atol=limit) else "WRONG %s" % w)


up = np.diag(np.ones(23), 1)
graph = up + 2 * up.T
selected("float32, Laplacian", np.diag(graph.sum(axis=1)) - graph, [0], 1e-5, "SM", rng=0)
selected("float32, triangular", np.diag(np.arange(1., 25)) + up, [23, 24], 1e-4, "LM", v0=np.ones(24, np.float32))
path = np.diag(np.ones(31), 1)
end = 2 * np.cos(np.pi / 33)
selected("float32, path", path + path.T, [-end, end], 1e-5, "LM", v0=np.arange(1, 33, dtype=np.float32))
# (a start that is exactly orthogonal to every second eigenvector)
path = np.diag(np.ones(59), 1)
end = 2 * np.cos(np.pi / 61)
selected("float32, path and an even start", path + path.T, [-end, end], 1e-5, "LM", v0=np.ones(60, np.float32))

# at the limit one of three wanted values has not converged: no answer, not a wrong one
for vectors in (False, True):
    try:
        print(eigs(sp.csc_array(normal(1, 10)), k=2, which="SI", ncv=5, v0=np.ones(10), return_eigenvectors=vectors))
    except ArpackNoConvergence as e:
        w = np.linalg.eigvals(normal(1, 10))
        right = all(abs(w - x).min() < 1e-10 for x in e.eigenvalues)
        print("no convergence", len(e.eigenvalues), "ok" if right else "WRONG")

if "sagebrush" in sys.argv:
    # (SciPy iterates in single precision here, and its residual is 2e-3)
    check("float32, inverse of size 1e13", toeplitz(40, -.1), 1e-6, 2, "LM", 1.7)
    from scipy.sparse.linalg import LinearOperator, _arpack

    # float32: a second attempt is not the first one again, and noise in the operator does not keep it busy
    seen = []
    a = normal(0, 12).astype(np.float32)

    def product(x):
        seen.append(x.tobytes())
        return a @ x
    try:
        print(eigs(LinearOperator(a.shape, matvec=product, dtype=a.dtype), k=2, which="LR", ncv=5, maxiter=1, rng=8))
    except ArpackNoConvergence:
        print("second attempt", "ok" if len(set(seen)) >= 16 else "WRONG the same again")
    seen.clear()
    a = np.diag(np.arange(1, 101, dtype=np.float32)) + np.diag(np.ones(99, np.float32), 1)
    w = eigs(LinearOperator(a.shape, matvec=product, dtype=a.dtype), k=4, v0=np.ones(100, np.float32))[0]
    print("noisy operator", "ok" if np.allclose(np.sort(w.real), [97, 98, 99, 100], atol=1e-3) and len(seen) < 400
          else "WRONG %s %s" % (w, len(seen)))

    def similar(name, shifts):
        h = np.triu(normal(1, 12), -1) * np.logspace(0, -6, 12)
        old = h.copy()
        q = _arpack._arnoldi_shifts(h, shifts(np.linalg.eigvals(h)), np.finfo(float).eps)
        size = np.linalg.norm(old)
        print(name, np.linalg.norm(q.T @ old @ q - h) < 1e-14 * size, np.linalg.norm(q.T @ q - np.eye(12)) < 1e-13)
    similar("exact shifts", lambda z: z[z.imag != 0])
    similar("pair apart", lambda z: np.array([z[z.imag > 0][0], z[z.imag == 0][0], z[z.imag > 0][0].conjugate()]))
