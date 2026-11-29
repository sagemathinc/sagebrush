# B112, the eigen and singular-value family: np.linalg.eig, eigvals, eigh, eigvalsh, svd, svdvals, cond, qr and
# cholesky against NumPy 2.5. Decompositions that are not unique (eigenvectors' signs and phases, the SVD's
# singular vectors) are compared through their defining equations; values to 10 significant digits relative to
# the output's scale; errors, messages and dtypes exactly.
import numpy as np

L = np.linalg
nan, inf = np.nan, np.inf


def f(x):
    x = float(x)
    if x != x:
        return "nan"
    return "0" if x == 0 else "%.10g" % x


def cs(z):
    return f(z.real) + "," + f(z.imag)


def run(tag, fn):
    try:
        r = fn()
    except Exception as e:
        print(tag, "->", type(e).__name__, e)
        return None
    return r


# eig at every scale: dgeev scales the matrix into a safe range (1e-200 i was 0, 1e200 i inf); eigenvalues / s to
# 10 digits, and the residual |A v - v w| / |A|
M3 = np.array([[1.0, 2, 0.5], [-3, 0.25, 4], [2, -1, -2]])
S3 = np.array([[2.0, 1, -1], [1, -3, 0.5], [-1, 0.5, 4]])
for e in range(-300, 301, 20):
    s = 10.0 ** e
    for A in (np.array([[0, -s], [s, 0]]), np.array([[s, s], [-s, s]]), M3 * s, np.array([[s, 1.0], [0, -s]])):
        w, v = L.eig(A)
        k = sorted(w, key=lambda z: (round(z.real / s, 8), round(z.imag / s, 8)))
        r = np.max(np.abs(A @ v - v * w)) / np.max(np.abs(A))
        print("eig", e, " ".join(cs(z / s) for z in k), bool(r < 1e-12), bool(np.all(np.isfinite(v))))
    print("eigvals", e, " ".join(cs(z / s) for z in sorted(L.eigvals(np.array([[0, -s], [s, 0]])), key=lambda z: z.imag)))
    # eigh: dsyevd's scaling ([[0, 1e308], [1e308, 0]] gave -inf)
    for A in (np.array([[0, s], [s, 0]]), S3 * s):
        w, v = L.eigh(A)
        r = np.max(np.abs(A @ v - v * w)) / np.max(np.abs(A))
        print("eigh", e, " ".join(f(z / s) for z in w), bool(r < 1e-12), " ".join(f(z / s) for z in L.eigvalsh(A)))
for s in (1e308, 1.7e308, 5e-324, 1e-310):
    print("eigh edge", s, L.eigh(np.array([[0, s], [s, 0]])).eigenvalues.tolist(), L.eigvalsh(np.array([[0.0, s], [s, 0]])).tolist())
for t in (1e155, 1e-162):
    w = L.eigvals(np.array([[0, -t], [t, 0]]))
    print("eigvals", t, [f(x) for x in sorted((z / t).imag for z in w)])


# the SVD of mixed-scale matrices (a subnormal column norm made the reflection non-orthogonal: 1.0009 for 1), the
# singular values / s[0] to 1e-12, with reconstruction, orthogonality and order
def chk(tag, A):
    s = L.svd(A, compute_uv=False)
    u, s2, vh = L.svd(A, full_matrices=False)
    uf, s3, vhf = L.svd(A)
    sc = float(np.max(np.abs(A)))
    rec = np.max(np.abs((u * s2) @ vh - A)) / sc
    orth = max(np.max(np.abs(uf.T @ uf - np.eye(uf.shape[0]))), np.max(np.abs(vhf @ vhf.T - np.eye(vhf.shape[0]))))
    print(tag, " ".join(f(round(x / s[0], 12)) for x in s[:4]), bool(np.max(np.abs(s - s2)) <= 1e-12 * sc),
          bool(rec < 1e-12), bool(orth < 1e-12), bool(np.all(s[1:] <= s[:-1])))


chk("svd 1", np.array([[1e-322, 5e-323], [5e-323, 1]]))
chk("svd 2", np.array([[5e-323, 1], [1e-322, 5e-323]]))
chk("svd 3", np.array([[1, 5e-323], [5e-323, 1e-322]]))
chk("svd 4", np.array([[1e-320, 2e-320, 1.0], [3e-320, -1e-320, 2.0], [1e-321, 4e-321, -1.0]]))
chk("svd 5", np.array([[2.0, 1e-320, 3e-320], [1.0, 2e-320, 1e-320]]))
chk("svd 6", np.array([[1e-310, 1], [1e-310, 1]]))
t = 5e-324
chk("svd 7", np.array([[0, 1, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [-t, 0, t, -t]]))
d = 2.0 ** -26
chk("svd 8", np.array([[0, 1, 0], [1, -d, 0], [-d, 0, 0]]))
chk("svd 9", np.array([[0, 1, 0], [1, -d, 0], [-d, 0, 0]]).T)
G = np.arange(1, 16 * 15 + 1).reshape(16, 15) % 7 - 3.0
for tag, j in (("svd col", 0), ("svd row", 1), ("svd plain", 2)):
    A = G.copy()
    if j == 0:
        A[:, 0] = np.arange(16) * 1e-322
    elif j == 1:
        A[0, :] = np.arange(15) * 1e-322
    chk(tag, A)
    chk(tag + " T", A.T.copy())
for e in (-300, -200, 200, 300):
    chk("svd scale %d" % e, M3 * 10.0 ** e)

# svd(hermitian=True): eigh of the lower triangle, |eigenvalues| descending, the signs (copysign) in Vh
for A in ([[0.0, 1], [0, 0]], [[0.0, 0], [1, 0]], [[1.0, 2], [2, -3]], [[2.0, 1, 0], [1, -5, 0], [0, 0, 0]], [[1.0, 0, 0], [0, -1, 0], [0, 0, 3]],
          [[4.0, 9, 9], [1, 2, 9], [-1, 3, -6]]):
    A = np.array(A)
    s = L.svd(A, hermitian=True, compute_uv=False)
    u, s2, vh = L.svd(A, hermitian=True)
    T = np.tril(A) + np.tril(A, -1).T
    print("herm", " ".join(f(x) for x in s), " ".join(f(x) for x in s2), bool(np.max(np.abs((u * s2) @ vh - T)) < 1e-12 * max(1, np.max(np.abs(T)))),
          bool(np.max(np.abs(u.T @ u - np.eye(len(A)))) < 1e-12))
B = np.array([[[2.0, 1, 0], [1, -5, 0], [0, 0, 0]], [[1, 0, 0], [0, -1, 0], [0, 0, 3]]])
r = L.svd(B, hermitian=True)
print("herm stack", r.U.shape, r.S.shape, r.Vh.shape, r.S.round(12).tolist(), L.svdvals(B).round(12).tolist())
print("herm empty", [x.shape for x in L.svd(np.zeros((2, 0, 0)), hermitian=True)], L.svd(np.zeros((2, 0, 0)), hermitian=True, compute_uv=False).shape)
print("herm f32", [x.dtype for x in L.svd(np.eye(2, dtype=np.float32), hermitian=True)], L.svd(np.eye(2, dtype=np.float32), hermitian=True, compute_uv=False).dtype)
for x in ([1.0, 2], [[1.0, 2, 3], [4, 5, 6]]):
    run("herm error", lambda: L.svd(np.array(x), hermitian=True))

# UPLO: either case; anything else a ValueError before the array is looked at
U2 = np.array([[0.0, 1], [0, 0]])
for u in ("u", "l", "U", "L"):
    print("UPLO", u, [f(x) for x in L.eigh(U2, UPLO=u).eigenvalues], [f(x) for x in L.eigvalsh(U2, UPLO=u)], L.eigh(U2, u).eigenvectors.shape)
for u in ("x", "", "UL", "lower"):
    run("UPLO %r" % u, lambda: L.eigh(U2, UPLO=u))
    run("UPLO %r h" % u, lambda: L.eigvalsh(U2, UPLO=u))
run("UPLO bad array", lambda: L.eigh([1.0, 2], UPLO="q"))

# the SVD of a NaN or an Inf: LinAlgError, as dgesdd refuses it; cond gives NaN (Inf without a NaN)
for A in ([[nan]], [[inf]], [[1.0, nan], [0, 1]], [[1.0, 0, 0], [0, -inf, 0]], [[[1.0, 0], [0, 1]], [[nan, 0], [0, 1]]]):
    A = np.array(A)
    for uv in (False, True):
        run("svd nonfinite", lambda: L.svd(A, compute_uv=uv))
    run("svdvals nonfinite", lambda: L.svdvals(A))
    print("cond", A.shape, L.cond(A), L.cond(A, -2))
print("svd empty stack", [x.shape for x in L.svd(np.full((0, 2, 2), nan))])
print("cond zero", L.cond(np.zeros((2, 2))), L.cond(np.array([[[1.0, 0], [0, 0]], [[2, 0], [0, 1]]])).tolist())

# eigh of a NaN or an Inf: n = 1 is the entry and the vector 1; n = 2 as dsyevd steps through it (eigvalsh: dsterf)
for a in (nan, inf, -inf):
    w, v = L.eigh(np.array([[a]]))
    print("eigh 1x1", a, w.tolist(), v.tolist(), L.eigvalsh(np.array([[a]])).tolist())
vals = (nan, inf, -inf, 0.0, 2.5, -1.0, 1e300)
for a in vals:
    for b in vals:
        for c in vals:
            if np.all(np.isfinite([a, b, c])):
                continue
            A = np.array([[a, b], [b, c]])
            w, v = L.eigh(A)
            print("eigh 2x2", a, b, c, w.tolist(), v.tolist(), L.eigvalsh(A).tolist(), L.eigh(np.tril(A), UPLO="L").eigenvalues.tolist())

# cholesky: engine/nd refuses a matrix with an Inf; NumPy's rule (the loop) factors it
A = 4 * np.eye(48)
A[0, -1] = inf
for upper in (True, False):
    for X in (A, A.T.copy()):
        r = run("chol inf", lambda: L.cholesky(X, upper=upper))
        if r is not None:
            m = np.isnan(r)
            print("chol inf", upper, int(m.sum()), float(np.where(m, 0, r)[np.isfinite(np.where(m, 0, r))].sum()), r[0, -1], r[-1, 0], r[-1, -1])
A = 4 * np.eye(64)
A[10, 10] = inf
r = L.cholesky(A)
print("chol inf diag", int(np.isnan(r).sum()), r[10, 10], r[11, 11])

# qr of an upper triangular matrix: dlarfg's tau = 0 for a column with nothing below the diagonal, Q = I, R = A
for A in ([[inf]], [[nan]], [[2.0]], [[-2.0]], [[2.0], [0]], [[1.0, 2, 3], [0, -4, 5]], [[1.0, 2], [0, 3], [0, 0]], [[inf, 1], [0, nan]], [[0.0, 1], [0, 0]]):
    A = np.array(A)
    for mode in ("reduced", "complete"):
        q, r = L.qr(A, mode=mode)
        print("qr", A.tolist(), mode, np.abs(q).tolist(), q.shape, r.tolist(), r.shape)
    print("qr r", L.qr(A, mode="r").tolist())

# float32 in, float32 (complex64) out
F = np.array([[2.0, 1], [1, 3]], dtype=np.float32)
print("f32 eig", [x.dtype for x in L.eig(F)], L.eigvals(F).dtype)
print("f32 eigh", [x.dtype for x in L.eigh(F)], L.eigvalsh(F).dtype, L.eigvalsh(F).round(5).tolist())
print("f32 svd", [x.dtype for x in L.svd(F)], L.svd(F, compute_uv=False).dtype, L.svdvals(F).round(5).tolist())
print("f32 qr", [x.dtype for x in L.qr(F)], L.qr(F, mode="r").dtype, [x.dtype for x in L.qr(F, mode="complete")])
print("f32 chol", L.cholesky(F).dtype, L.cholesky(F, upper=True).round(5).tolist())
print("f32 stack", [x.dtype for x in L.svd(np.stack([F, F]))], L.eigh(np.stack([F, F])).eigenvalues.dtype, [x.dtype for x in L.svd(np.zeros((0, 2, 2), np.float32))])
print("int eig", [x.dtype for x in L.eigh(np.eye(2, dtype=np.int32))], L.svd(np.eye(2, dtype=np.int64), compute_uv=False).dtype)
