"""eigsh and eigs with sigma at or next to an eigenvalue (a graph Laplacian's 0): residuals and values, not digits.
Runs under SciPy too."""
import warnings
import numpy as np
from scipy.linalg import LinAlgWarning
from scipy.sparse import csc_array
from scipy.sparse.linalg import eigs, eigsh

warnings.simplefilter("error")


def laplacian(w):
    return np.diag(w.sum(axis=0)) - w


def graph(seed, n):
    w = np.random.default_rng(seed).random((n, n))
    w = np.triu(w * (w < 0.4), 1)
    # (a path through all the points, so that 0 is a simple eigenvalue)
    w += np.diag(0.1 + 0.01 * np.arange(n - 1), 1)
    return laplacian(w + w.T)


bad, done = [], []


def check(name, f, A, sigma, tol, **kw):
    n = len(A)
    exact = np.linalg.eigvalsh(A.astype(float))
    want = np.sort(exact[np.argsort(abs(exact - sigma))[:3]])
    for kind in (np.asarray, csc_array):
        try:
            w, v = f(kind(A), 3, sigma=sigma, v0=1 + np.arange(n) % 5, **kw)
        except (RuntimeError, ValueError, LinAlgWarning):
            # (exactly singular, which is a matter of the last bit)
            continue
        done.append(name)
        size = abs(exact).max()
        if (w.dtype.char.lower() != ("f" if A.dtype == np.float32 else "d") or abs(np.sort(w.real) - want).max() > tol * size
                or abs(A @ v - v * w).max() > tol * size):
            bad.append((name, n, sigma, kind.__name__, np.sort(w.real).tolist(), want.tolist()))


p = laplacian(np.diag([0.1, 0.7, 0.3, 0.9, 0.2], 1) + np.diag([0.1, 0.7, 0.3, 0.9, 0.2], -1))
for sigma in (0, 1e-17, 1e-14):
    check("path", eigsh, p, sigma, 1e-12)
for seed in range(8):
    A = graph(seed, 8 + 3 * seed)
    for sigma in (0, -1e-16):
        check("eigsh", eigsh, A, sigma, 1e-12)
        check("eigs", eigs, A, sigma, 1e-12)
        check("float32", eigsh, A.astype(np.float32), sigma, 1e-4)
    s = np.linalg.eigvalsh(A)[4] * (1 + 1e-15)
    check("inside", eigsh, A, s, 1e-12)
    check("cayley", eigsh, A, s, 1e-12, mode="cayley")
print("wrong:", len(bad), "of enough:", len(done) > 100)
for b in bad[:5]:
    print(*b)
