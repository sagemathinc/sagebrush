"""Run with CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1 for the .out file."""
import sys
sys.tracebacklimit = 0
import numpy as np
import warnings
from scipy.linalg import eig, eigh
from scipy.sparse.linalg import eigs, eigsh, LinearOperator, aslinearoperator, svds
from scipy.sparse.linalg import cg, gmres, bicgstab, minres, spsolve, inv, norm, expm_multiply

# The "ties" row compares the local ordering of tied Ritz scores with NumPy's
# default argsort on the reference platform.
try:
    from scipy.sparse.linalg._eigen import _ritz_order
except ImportError:
    _ritz_order = np.argsort

warnings.simplefilter("ignore")


def row(name, f):
    try:
        print(name, repr(f()))
    except Exception as e:
        print(name, type(e).__name__ + ":", str(e))


# Examples adapted from SciPy 1.18.1 tutorial/arpack.rst (BSD 3-Clause, see NOTICE.md).
# Lines 93-196. The random displays are excluded
# from exact comparison. Check their values and eigenvectors up to sign.
def symmetric():
    np.set_printoptions(suppress=True)
    rng = np.random.default_rng(314)
    X = rng.random((100, 100)) - 0.5
    X = np.dot(X, X.T)
    evals_all, evecs_all = eigh(X)
    evals_large, evecs_large = eigsh(X, 3, which='LM', rng=314)
    print("112", np.allclose(evals_all[-3:], evals_large),
          np.allclose(abs(np.dot(evecs_large.T, evecs_all[:, -3:])), np.eye(3)))
    for line, options in [(127, dict(which='SM')), (138, dict(which='SM', tol=1E-2)),
                          (151, dict(which='SM', maxiter=5000)), (170, dict(sigma=0, which='LM'))]:
        evals_small, evecs_small = eigsh(X, 3, rng=314, **options)
        print(line, np.allclose(evals_all[:3], evals_small, rtol=1e-3),
              np.allclose(abs(np.dot(evecs_small.T, evecs_all[:, :3])), np.eye(3), atol=1e-2))
    evals_mid, evecs_mid = eigsh(X, 3, sigma=1, which='LM')
    i_sort = np.argsort(abs(1. / (1 - evals_all)))[-3:]
    return (np.allclose(np.sort(evals_all[i_sort]), evals_mid),
            np.allclose(np.max(abs(np.dot(evecs_mid.T, evecs_all[:, i_sort])), axis=1), 1.))


row("190-196", symmetric)


class Diagonal(LinearOperator):
    def __init__(self, diag, dtype='float32'):
        self.diag = diag
        super().__init__(dtype=dtype, shape=(diag.size, diag.size))

    def _matvec(self, x):
        return self.diag*x

    def _rmatvec(self, x):
        return self.diag*x


def diagonal():
    N = 100
    rng = np.random.default_rng(235)
    d = rng.normal(0, 1, N).astype(np.float64)
    D = np.diag(d)
    Dop = Diagonal(d, dtype=np.float64)
    evals_all, evecs_all = eigh(D)
    evals_large, evecs_large = eigsh(Dop, 3, which='LA', maxiter=1e3)
    return (np.allclose(evals_all[-3:], evals_large),
            np.allclose(abs(np.dot(evecs_large.T, evecs_all[:, -3:])), np.eye(3)))


row("224-246", diagonal)


class FirstDerivative(LinearOperator):
    def __init__(self, N, dtype='float32'):
        self.N = N
        super().__init__(dtype=dtype, shape=(N, N))

    def _matvec(self, x):
        y = np.zeros(self.N, self.dtype)
        y[1:-1] = (0.5*x[2:]-0.5*x[0:-2])
        return y

    def _rmatvec(self, x):
        y = np.zeros(self.N, self.dtype)
        y[0:-2] = y[0:-2] - (0.5*x[1:-1])
        y[2:] = y[2:] + (0.5*x[1:-1])
        return y


# The tutorial sorts with the default argsort, whose order of ties NumPy doesn't define (it depends on the
# processor). The conjugate pairs tie here, so this copy asks for a stable sort.
def derivative():
    N = 21
    D = np.diag(0.5*np.ones(N-1), k=1) - np.diag(0.5*np.ones(N-1), k=-1)
    D[0] = D[-1] = 0
    Dop = FirstDerivative(N, dtype=np.float64)
    evals_all, evecs_all = eig(D)
    evals_large, evecs_large = eigs(Dop, 4, which='LI', rng=314)
    evals_all_imag = evals_all.imag
    isort_imag = np.argsort(np.abs(evals_all_imag), stable=True)
    evals_all_imag = evals_all_imag[isort_imag]
    evals_large_imag = evals_large.imag
    isort_imag = np.argsort(np.abs(evals_large_imag), stable=True)
    evals_large_imag = evals_large_imag[isort_imag]
    print("290", repr(evals_all_imag[-4:]))
    print("292", repr(evals_large_imag))
    return (np.allclose(D @ evecs_large, evecs_large * evals_large),
            np.allclose(Dop.rmatvec(np.ones(N)), D.T @ np.ones(N)))


row("263-289", derivative)
row("ties", lambda: _ritz_order(np.array([3., 3., 1., 1.])))
row("stable", lambda: np.argsort(np.array([3., 3., 1., 1.]), stable=True))

A = np.array([[4., 1.], [1., 3.]])
b = np.array([1., 2.])
L = aslinearoperator(A)
F = LinearOperator((2, 2), matvec=lambda x: A @ x, rmatvec=lambda x: A.T @ x)


class Block(LinearOperator):
    def _matmat(self, X):
        return A @ X

    def _adjoint(self):
        return L


P = Block(float, A.shape)
Z = aslinearoperator(np.array([[1j, 2.], [1., 3j]]))
row("operator", lambda: (L, L.shape, str(L.dtype), L.H, L.T, F, F.adjoint(), P, P.H))
row("subclass", lambda: (P.matvec(b), P.rmatvec(b), P.matmat(A)))
row("left product", lambda: b @ Z)
row("columns", lambda: (L.matvec(b[:, None]), F.matmat(A), F.rmatmat(A)))
row("transpose", lambda: (Z.H @ b, Z.T @ b, Z.rmatvec(b)))
row("composition", lambda: (L @ F, L + F, 2 * F, ((2 * L + F) @ P).dot(b)))
row("adjoint", lambda: (Z @ (Z + 2 * Z)).H @ b)
row("operator identity", lambda: (aslinearoperator(L) is L, L.H is L.H, L.H.H is L))
row("batch", lambda: L.matvec(np.vstack([b, b])))
row("inferred", lambda: LinearOperator((3, 3), lambda x: x))
row("matvec shape", lambda: F.matvec(np.ones(3)))
row("matmat shape", lambda: L.matmat(np.ones((1, 2))))
row("dot shape", lambda: L @ np.ones(3))
row("bad scalar", lambda: L @ 1)
row("missing adjoint", lambda: LinearOperator((2, 2), lambda x: x).rmatvec(b))
row("bad sum", lambda: L + aslinearoperator(np.eye(3)))

D = np.diag([-10., -5., -2., 1., 3., 4., 7., 9.])
v = np.ones(8)
for w in ["LM", "SM", "LA", "SA", "BE"]:
    row("eigsh " + w, lambda: eigsh(D, 3, which=w, v0=v)[0])
    row("values " + w, lambda: eigsh(D, 3, which=w, v0=v, return_eigenvectors=False))
for mode in ["normal", "buckling", "cayley"]:
    for shift in [2.25, 3.1]:
        row("shift " + mode + " " + str(shift),
            lambda: eigsh(np.diag(np.arange(1., 9.)), 3, sigma=shift, mode=mode,
                          v0=v, ncv=8, return_eigenvectors=False))
B = np.diag(np.arange(1., 9.))
for w in ["LM", "SM", "LR", "SR"]:
    row("eigs " + w, lambda: eigs(B, 2, which=w, v0=v, return_eigenvectors=False))
for n in [4, 5, 6, 7]:
    row("Arnoldi order " + str(n),
        lambda: eigs(B[:n, :n], min(3, n - 2), which="SM", v0=v[:n])[0])
row("eigs shift", lambda: eigs(B, 2, sigma=2.4, v0=v)[0])
C = np.zeros((8, 8))
for j in range(0, 8, 2):
    C[j, j + 1], C[j + 1, j] = j + 1, -j - 1
    C[j, j] = C[j + 1, j + 1] = j + 1
for w in ["LI", "SI"]:
    row("eigs " + w, lambda: eigs(C, 2, which=w, v0=v)[0])
row("eigs odd", lambda: eigs(C, 1, which="LI", v0=v)[0])
T = np.diag(np.arange(1., 9.) + 1j * np.arange(8., 0., -1))
row("imaginary signed", lambda: eigs(T, 2, which="SI", v0=v)[0])
row("Hermitian", lambda: eigsh(B + 0j, 2, which="LA", v0=v)[0])
row("shift restart", lambda: eigsh(B, 2, sigma=2.4, v0=v, ncv=7, return_eigenvectors=False))
row("short loose", lambda: eigsh(B, 2, which="LA", v0=v, ncv=4, maxiter=1,
                                  tol=0.2, return_eigenvectors=False))
row("narrow restart", lambda: eigsh(B, 2, which="SM", v0=v, ncv=3, return_eigenvectors=False))


def partial():
    from scipy.sparse.linalg import ArpackNoConvergence
    try:
        eigsh(B, 2, which="LA", v0=v, ncv=4, maxiter=1, tol=0.1)
    except ArpackNoConvergence as exc:
        return (str(exc), exc.eigenvalues, exc.eigenvectors)


row("partial", partial)
row("single", lambda: eigsh(B.astype(np.float32), 1, v0=v, return_eigenvectors=False).dtype)
row("fallback", lambda: eigsh(A, 2, return_eigenvectors=False))
row("k", lambda: eigsh(B, 0))
row("eigs k", lambda: eigs(B, 0))
row("op fallback", lambda: eigsh(L, 2))
row("square", lambda: eigs(C[:, :2], 1))
row("which", lambda: eigsh(D, 2, which="LR"))
row("complex", lambda: eigsh(B + 0j, 2, which="BE"))
row("mode", lambda: eigsh(B, 2, sigma=0, mode="bad"))
row("ncv", lambda: eigs(B, 2, ncv=3))
row("zero operator", lambda: eigsh(B * 0, 2, v0=v))
row("invariant", lambda: eigsh(np.eye(8), 2, v0=v, ncv=4)[0])
row("v0", lambda: eigsh(B, 2, v0=v * 0))
row("maxiter", lambda: eigsh(D, 2, maxiter=0))
for f in [eigsh, eigs]:
    row("no convergence " + f.__name__, lambda: f(np.diag(np.arange(1., 101.)), 3,
                                                   v0=np.ones(100), maxiter=1))
R = np.vstack([B, np.zeros(8)])
row("svds", lambda: svds(R, 2, v0=v, return_singular_vectors=False))
row("svds SM", lambda: svds(R, 2, which="SM", v0=v, return_singular_vectors=False))
row("svds u", lambda: svds(R, 2, return_singular_vectors="u", v0=v)[2])


def singular_vectors():
    rect = np.array([[1., 2., 0.], [0., 1., 1.], [3., 0., 1.], [0., 0., 4.]])
    u, s, vh = svds(aslinearoperator(rect), 2, v0=np.ones(3))
    return (s, np.allclose(rect @ vh.T, u * s), np.allclose(u.T @ rect, s[:, None] * vh))


row("singular vectors", singular_vectors)
row("svds k", lambda: svds(B, 8))
row("svds ncv", lambda: svds(B, 2, ncv=8))
row("svds v0", lambda: svds(B, 2, v0=v * 0))
row("svds tol", lambda: svds(B, 2, tol=-1))

# The reference uses CSR. Exercise the toarray protocol even before the
# sparse container package is installed in the runtime.
try:
    from scipy.sparse import csr_array
except ImportError:
    class csr_array:
        def __init__(self, a):
            self.a, self.shape, self.dtype = a, a.shape, a.dtype

        def toarray(self):
            return self.a.copy()


S = csr_array(A)
row("sparse k", lambda: eigsh(S, 2))
row("sparse singular shift", lambda: eigs(csr_array(B), 2, sigma=1.))
row("sparse singular inv", lambda: inv(csr_array(A * 0)))
row("sparse rectangular", lambda: inv(csr_array(A[:, :1])))
row("sparse operator", lambda: aslinearoperator(S) @ b)
row("sparse eigen", lambda: eigsh(csr_array(B), 2, v0=v, return_eigenvectors=False))
row("spsolve", lambda: spsolve(S, b))
row("spsolve dense", lambda: spsolve(A, b[:, None], permc_spec="NATURAL"))
row("spsolve rhs", lambda: spsolve(S, v))
row("sparse norm", lambda: (norm(S), norm(S, 1), norm(S, axis=0)))
row("sparse inv", lambda: inv(S).toarray())
row("dense norm", lambda: norm(A))
row("dense inv", lambda: inv(A))
H = np.array([[2., 1j], [-1j, 2.]])
row("complex solve", lambda: spsolve(H, b))
row("complex exponential", lambda: expm_multiply(H, b))
row("exponential", lambda: expm_multiply(S, b))
row("interval", lambda: expm_multiply(A, b, start=0., stop=1., num=3, endpoint=False))
row("interval error", lambda: expm_multiply(A, b, start=0., stop=1., num=1))

for f in [cg, bicgstab, gmres, minres]:
    row(f.__name__, lambda: f(L, b, rtol=1e-9, x0=np.ones(2)))
    row(f.__name__ + " limited", lambda: f(S, b, maxiter=1))
    row(f.__name__ + " zero", lambda: f(A, b * 0))
    row(f.__name__ + " shape", lambda: f(A, v))
row("cg atol", lambda: cg(A, b, atol=3.))
row("cg callback", lambda: cg(A, b, M=aslinearoperator(np.eye(2)), callback=lambda x: print("step", x)))
row("bicgstab breakdown", lambda: bicgstab(np.zeros((2, 2)), b))
row("gmres restart", lambda: gmres(A, b, restart=1, maxiter=2))
row("minres x0 shift", lambda: minres(A, b, shift=0.5, x0=b, maxiter=1))
row("minres shift", lambda: minres(A, b, shift=0.5))
row("bad atol", lambda: cg(A, b, atol=-1))

# With vectors, the order follows Schur deflation even on diagonal input.
for n, offset, k, choices in [(8, .61, 3, ["LM"]), (8, .61, 6, ["LM"]),
                                (10, .42, 8, ["LM", "SM", "LR", "SR"])]:
    A = np.diag(np.arange(1., n+1) - n*offset)
    for which in choices:
        row(f"Schur {n} {which} {k}", lambda: eigs(A, k, which=which, v0=np.ones(n))[0])


# The first operator application exposes the random draw requested by GETV0.
def first_product():
    starts = []
    op = LinearOperator((6, 6), matvec=lambda x: starts.append(x.copy()) or x*np.arange(1., 7.), dtype=float)
    eigs(op, 2, rng=42)
    return starts[0]


row("GETV0", first_product)


def restart_cases():
    rng = np.random.default_rng(14)
    a = rng.normal(size=(8, 8))
    c = a + 1j*rng.normal(size=(8, 8))
    for kind, matrix in [("real", a), ("complex", c)]:
        def solve():
            w, v = eigs(matrix, 3, ncv=6, v0=np.ones(8), maxiter=100)
            return w, np.allclose(matrix @ v, v*w)

        row("restart " + kind, solve)
        row("limited " + kind, lambda: eigs(matrix, 3, ncv=6, v0=np.ones(8), maxiter=1))
    row("wide svds", lambda: svds(a[:5], 2, rng=15, return_singular_vectors=False))
    row("limited svds", lambda: svds(a, 2, ncv=4, v0=np.ones(8), maxiter=1))


restart_cases()


# 372 calls. Seed the solver independently from the matrix generator, so
# v0=None exercises a reproducible start. Compare repr without sorting.
def grid():
    n = 8
    gen = np.random.default_rng(564)
    d = np.arange(1., n+1) - n*.61
    D = np.diag(d)
    T = D + np.diag(np.ones(n-1), 1) + np.diag(np.ones(n-1), -1)
    positive = np.diag(np.arange(1., n+1)) + np.diag(np.ones(n-1), 1) + np.diag(np.ones(n-1), -1)
    for f in [eigsh, eigs]:
        row("tridiagonal vectors " + f.__name__, lambda: f(positive, 2, v0=np.ones(n))[1])
    R = gen.normal(size=(n, n))
    C = R + 1j*gen.normal(size=(n, n))
    for start in [np.ones(n), None]:
        for shift in [None, .375]:
            for k in [2, 3, 6]:
                for name, A, f, choices in [
                        ("tri", T, eigsh, ["LM", "SM", "LA", "SA", "BE"]),
                        ("symmetric", R + R.T, eigsh, ["LM", "SM", "LA", "SA", "BE"]),
                        ("diag", D, eigs, ["LM", "SM", "LR", "SR", "LI", "SI"]),
                        ("real", R, eigs, ["LM", "SM", "LR", "SR", "LI", "SI"]),
                        ("complex", C, eigs, ["LM", "SM", "LR", "SR", "LI", "SI"])]:
                    for which in choices:
                        label = f"{name} {which} {k} {shift} {start is None}"
                        row(label, lambda: f(A, k, which=which, sigma=shift, v0=start, rng=315)[0])
    for k in [1, 2, 3, 4, 5, 6]:
        for which in ["LM", "SM"]:
            row(f"svds {which} {k}", lambda: svds(R, k, which=which, rng=315, return_singular_vectors=False))
            row(f"CSR {which} {k}", lambda: eigsh(csr_array(T), k, which=which, rng=315, return_eigenvectors=False))
            row(f"op {which} {k}", lambda: eigsh(aslinearoperator(T), k, which=which, rng=315, return_eigenvectors=False))


grid()


# With no eigenvectors, DNAUP2 performs two more passes on the whole
# array before sorting the converged prefix. Equal keys can cross.
for n in [6, 9, 12]:
    a = np.random.default_rng(100+n).normal(size=(n, n))
    for k in [3, n-2]:
        for which in ["LM", "SM", "LR", "SR", "LI", "SI"]:
            row(f"values only {n} {k} {which}",
                lambda: eigs(a, k, which=which, rng=45, return_eigenvectors=False))
