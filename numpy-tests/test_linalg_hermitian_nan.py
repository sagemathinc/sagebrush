# np.linalg.svd/matrix_rank/pinv with hermitian=True take NumPy's path, the symmetric eigendecomposition (issue
# #3727): singular values |eigvalsh| in descending order, U eigh's eigenvectors in that order, Vh = (U copysign(1,
# w))^T. And eigh/eigvalsh report LAPACK's "Eigenvalues did not converge" where NumPy 2.5.1 (OpenBLAS dsyevd) does
# for a matrix with a NaN or an Inf: a 3 x 3 NaN matrix raises, a 2 x 2 doesn't; eigvalsh's dsterf and eigh's
# dsteqr split the tridiagonal differently, eigh past 25 rows (divide and conquer) doesn't raise, and dsytrd's
# blocked panels past 32 rows spread a NaN that its unblocked loop doesn't.
import numpy as np

nan, inf = np.nan, np.inf
L = np.linalg


def outcome(f):
    try:
        f()
        return "."
    except L.LinAlgError as e:
        assert str(e) == "Eigenvalues did not converge", e
        return "R"


def raises(A):
    """eigvalsh, eigh, eigvalsh(UPLO='U'), eigh(UPLO='U'), matrix_rank(hermitian=True), svd(hermitian=True)"""
    A = np.array(A, dtype=float)
    return "".join(outcome(f) for f in (lambda: L.eigvalsh(A), lambda: L.eigh(A), lambda: L.eigvalsh(A, "U"),
                                        lambda: L.eigh(A, "U"), lambda: L.matrix_rank(A, hermitian=True),
                                        lambda: L.svd(A, hermitian=True)))


# the issue: an n x n NaN matrix
for n in (1, 2, 3, 4, 25, 26, 40):
    A = np.full((n, n), nan)
    print("NaN %d x %d" % (n, n), raises(A))
print("rank of the 2 x 2 NaN matrix", L.matrix_rank(np.full((2, 2), nan), hermitian=True))
print("rank of a stack of 2 x 2 NaN matrices", L.matrix_rank(np.full((3, 2, 2), nan), hermitian=True))
print("rank of the 3 x 3 Inf matrix", outcome(lambda: L.matrix_rank(np.full((3, 3), inf), hermitian=True)))

# where the NaN or Inf is
cases = {
    "coupled": [[1, nan, 0], [nan, 1, 1], [0, 1, 1]],
    "corner": [[1, 0, nan], [0, 1, 0], [nan, 0, 1]],
    "upper triangle only": [[1, nan, 0], [0, 1, 0], [0, 0, 1]],
    "lower triangle only": [[1, 5, 5], [nan, 1, 5], [0, 0, 1]],
    "2 x 2 NaN block": [[nan, nan, 0], [nan, nan, 0], [0, 0, 1]],
    "NaN diagonal": [[nan, 0, 0], [0, nan, 0], [0, 0, nan]],
    "one NaN on the diagonal": [[nan, 0, 0], [0, 1, 0], [0, 0, 2]],
    "NaN in the middle": [[1, 1, 0], [1, nan, 0], [0, 0, 2]],
    "-Inf coupled": [[1, -inf, 0], [-inf, 1, 1], [0, 1, 1]],
    "Inf on the diagonal": [[inf, 1, 1], [1, 1, 1], [1, 1, 1]],
    "NaN and Inf": [[0.4, nan, 0.002], [nan, -0.3, -0.9], [0.002, -0.9, inf]],
}
for name, A in cases.items():
    print(name, raises(A))

# past dsytrd's crossover (32 rows): an Inf next to the diagonal, in the first column or further in
for n in (32, 33, 40, 64, 65):
    for k in (0, n // 2, n - 2):
        for diag in (0.0, 1.0):
            A = np.eye(n) * diag
            A[k + 1, k] = A[k, k + 1] = inf
            print("n=%d Inf at (%d, %d) diagonal %g" % (n, k + 1, k, diag), raises(A)[:4])

# random sparse symmetric and nonsymmetric matrices with a few NaN and Inf entries
rng = np.random.default_rng(3727)
rows = []
for t in range(240):
    n = int(rng.choice([3, 4, 5, 6, 8, 12, 25, 26, 33, 40]))
    A = rng.standard_normal((n, n))
    A[rng.random((n, n)) < rng.choice([0.0, 0.5, 0.8, 0.95])] = 0
    for _ in range(int(rng.integers(1, 4))):
        i, j = rng.integers(0, n, 2)
        A[i, j] = rng.choice([nan, inf, -inf, nan])
    if rng.random() < 0.5:
        A = np.tril(A) + np.tril(A, -1).T
    rows.append(raises(A)[:4])
print("random:", " ".join(rows))

# finite matrices: the singular values, U and Vh up to the eigenvectors' signs (diag(Vh U) is copysign(1, w), also
# for w = 0), ranks and pseudoinverses
def r(x):
    """to 12 digits (the eigensolvers differ in the last bits), -0.0 as 0.0"""
    return (np.round(np.asarray(x, dtype=float), 12) + 0.0).tolist()


for A in ([[-3.0, 0, 0], [0, 1, 0], [0, 0, 0]], [[2.0, 1, 0], [1, 2, 1], [0, 1, 2]], [[1.0, 2], [2, 4]],
          [[0.0, 0], [0, 0]], [[-1.0, 0], [0, 1]], np.diag([5.0, -7, 0, 2, -1e-20])):
    A = np.array(A)
    u, s, vh = L.svd(A, hermitian=True)
    print(r(s), r(L.svd(A, compute_uv=False, hermitian=True)), r(np.abs(u)), r(u * s @ vh), r(np.diag(vh @ u)),
          L.matrix_rank(A, hermitian=True), r(L.pinv(A, hermitian=True)))
S = np.array([[[4.0, 1], [1, 3]], [[0.0, 2], [2, 0]]])
print(r(L.svd(S, compute_uv=False, hermitian=True)), L.matrix_rank(S, hermitian=True).tolist())
f = np.array([[2.0, 1], [1, -2]], dtype=np.float32)
u, s, vh = L.svd(f, hermitian=True)
print(u.dtype, s.dtype, vh.dtype, r(s), L.svd(f, compute_uv=False, hermitian=True).dtype, L.matrix_rank(f, hermitian=True))
print(L.svd(np.zeros((0, 0)), hermitian=True)[1].shape, L.svd(np.zeros((2, 0, 0)), compute_uv=False, hermitian=True).shape)
try:
    L.matrix_rank(np.ones((2, 3)), hermitian=True)
except L.LinAlgError as e:
    print("2 x 3:", e)

# far from 1: eigh scales by a power of 2 as dsyevd scales (at 1e200 the eigenvalues were NaN, at 1e-200 wrong),
# so the Hermitian SVD, rank and pseudoinverse keep their accuracy
T = np.array([[2.0, 1, 0], [1, 2, 1], [0, 1, 2]])
for sc in (1e200, 1e-200, 1e300, 1e-300, 2.0 ** -1060):
    A = T * sc
    u, s, vh = L.svd(A, hermitian=True)
    print("scaled %g" % sc, r(s / sc), r(L.svd(A, compute_uv=False, hermitian=True) / sc), r(L.eigvalsh(A) / sc),
          r(L.eigh(A, "U")[0] / sc), r(np.abs(u)), L.matrix_rank(A, hermitian=True), r(L.pinv(A, hermitian=True) * sc))

# a NaN in a scaled matrix: the iteration deflates where e^2 underflows (dsterf: e^2 <= eps^2 |d d'|; dsteqr, for
# the eigenvectors: e^2 <= eps^2 |d| |d'| + safmin), so 1e-200 doesn't raise and 1e-160 raises only for eigvalsh
for sc in (1e-200, 1e-160, 1e-155, 1e200):
    print("NaN scaled %g" % sc, raises(np.array([[nan, 1.0, 0], [1, 2, 1], [0, 1, 2]]) * sc))

# 1 x 1: dsyevd gives the entry itself (NaN, -0) and the eigenvector 1
for x in (nan, -0.0, 0.0, -2.0, inf):
    A = np.array([[x]])
    u, s, vh = L.svd(A, hermitian=True)
    print("1 x 1 %r" % x, L.eigvalsh(A).tolist(), [v.tolist() for v in L.eigh(A)], u.tolist(), s.tolist(), vh.tolist(),
          (vh @ u)[0, 0], L.pinv(A, hermitian=True).tolist(), L.matrix_rank(A, hermitian=True))
