"""eigsh and eigs with sigma at or next to an eigenvalue (a graph Laplacian's 0): residuals and values, not digits.
Runs under SciPy too, which is wrong for "centered", "tiny cayley" and "complex64": it finds such pairs by luck."""
import warnings
import numpy as np
from scipy.linalg import LinAlgWarning
from scipy.sparse import csc_array
from scipy.sparse.linalg import ArpackNoConvergence, eigs, eigsh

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


def check(name, f, A, sigma, near, k=3, v0=None, **kw):
    n = len(A)
    exact = np.linalg.eigvalsh(A.real.astype(float))
    order = np.argsort(abs(exact - sigma))
    want = np.sort(exact[order[:k]])
    # (the values to a tenth of the distance to the eigenvalues that aren't wanted, however close those are)
    gap = np.array([abs(exact[order[k:]] - x).min() for x in want])
    for kind in (np.asarray, csc_array):
        try:
            w, v = f(kind(A), k, sigma=sigma, v0=1 + np.arange(n) % 5 if v0 is None else v0, **kw)
        except (RuntimeError, ValueError, LinAlgWarning):
            # (exactly singular, which is a matter of the last bit)
            continue
        done.append(name)
        size = abs(exact).max()
        if (w.dtype.char.lower() != ("f" if A.dtype.char in "fF" else "d") or (abs(np.sort(w.real) - want) > np.minimum(near * size, gap / 10)).any()
                or abs(A @ v - v * w).max() > near * size):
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
# eigenvalues that are double, a start that the wanted vectors are orthogonal to, a shift that is nearly 0
check("twice", eigsh, np.kron(np.eye(2), p), 0, 1e-12, k=4)
check("twice eigs", eigs, np.kron(np.eye(2), p), 0, 1e-12, k=4)
check("centered", eigsh, p, 0, 1e-12, v0=np.arange(6) - 2.5)
chain = np.diag(np.ones(6), 1) + np.diag(np.ones(6), -1)
check("complex64", eigs, chain.astype(np.complex64), 1e-15, 1e-5, v0=np.arange(7) + 1)
w, v = eigsh(csc_array(p), 3, sigma=1e-16, mode="cayley")
print("tiny cayley", abs(p @ v - v * w).max() < 1e-12)

# single precision away from an eigenvalue: as before, and a start orthogonal to the wanted vector
chain = np.diag(np.ones(39), 1) + np.diag(np.ones(39), -1)
check("chain32", eigsh, chain.astype(np.float32), .1, 1e-4, k=2, v0=np.ones(40), ncv=6, tol=1e-5)
# second differences: the start has their symmetry, and their eigenvalues are as close as 1/n^2
for n in (40, 150, 500):
    difference = 2 * np.eye(n) - np.diag(np.ones(n - 1), 1) - np.diag(np.ones(n - 1), -1)
    for ncv in (6, 10, None):
        check("difference32", eigsh, difference.astype(np.float32), 0, 1e-4, k=2, v0=np.ones(n), ncv=ncv)
    check("difference", eigsh, difference, 0, 1e-12, k=2, v0=np.ones(n))
    check("difference eigs", eigs, difference, 0, 1e-12, k=2, v0=np.ones(n))
# a bar of a soft and a very stiff half: its small eigenvalues to more digits than eigh has
s = np.r_[np.ones(60), np.full(60, 1e9)]
bar = np.diag(s) + np.diag(np.r_[s[1:], 0]) - np.diag(s[1:], 1) - np.diag(s[1:], -1)
print("stiff", abs(eigsh(csc_array(bar), 3, sigma=0)[0] / [0.0002043547263833186, 0.0032547467519291667, 0.011494866517086035] - 1).max() < 1e-4)
d = csc_array(np.diag(np.arange(1, 17, dtype=np.float32)))
print(np.round(eigsh(d, 2, sigma=.1, which="SM", ncv=5, v0=1 + np.arange(16) % 5)[0]))
try:
    eigsh(csc_array(np.diag(np.arange(1, 41, dtype=np.float32))), 3, sigma=.1, ncv=7, maxiter=3, v0=1 + np.arange(40) % 5)
except ArpackNoConvergence as e:
    print(np.round(e.eigenvalues), e.eigenvalues.dtype, e.eigenvectors.dtype)
S = p + np.eye(6)
for which in ("LM", "SM", "LR", "SR"):
    print(which, *[np.round(eigs(S, 3, sigma=1 + 1e-9, which=which, v0=1 + np.arange(6), return_eigenvectors=False).real, 4)])
w, v = eigsh(S, 3, sigma=1 + 1e-9, which="SM", mode="buckling", v0=1 + np.arange(6))
print("buckling", np.abs(v.T @ S @ v - np.eye(3)).max() < 1e-12)

print("wrong:", len(bad), {name: done.count(name) for name in dict.fromkeys(done)})
for b in bad[:5]:
    print(*b)
