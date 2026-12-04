# B112, the eigen and singular-value family: np.linalg.eig, eigvals, eigh, eigvalsh, svd, svdvals, cond, qr and
# cholesky against NumPy 2.5. Decompositions that are not unique (eigenvectors' signs and phases, the SVD's
# singular vectors) are compared through their defining equations; values to 10 significant digits relative to
# the output's scale; errors, messages and dtypes exactly.
import numpy as np
import sys
sagebrush = sys.implementation.name != "cpython"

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
# above the range, always scaled: unscaled, this one came back finite and wrong (+-8e307)
A = np.array([[8e307, 1e308], [1e308, -8e307]])
w, v = L.eigh(A)
print("eigh 8e307", [f(x) for x in w], [f(x) for x in L.eigvalsh(A)], bool(np.max(np.abs(A @ v - v * w)) / 1e308 < 1e-15),
      sorted(f(z.real) for z in L.eigvals(A)))
for s in (1e308, 1.7e308, 5e-324, 1e-310):
    print("eigh edge", s, L.eigh(np.array([[0, s], [s, 0]])).eigenvalues.tolist(), L.eigvalsh(np.array([[0.0, s], [s, 0]])).tolist())
# a matrix above the range that needs no scaling keeps its small eigenvalues (dgeev's scaling gives 1.1 * 2^-510 or 0)
for d in (2.0 ** -510, 2.0 ** -515, 2.0 ** -536, 1e-300):
    w = L.eigvals(np.diag([1.1 * 2.0 ** 1023, d]))
    wh = L.eigvalsh(np.diag([1.1 * 2.0 ** 1023, d]))
    # (Sagebrush keeps d exactly; NumPy's scaled dgeev and dsyevd give d, about 1.1 d or 0, depending on the rounding)
    near = lambda x: x == 0 or abs(x / d - 1) < 1e-6 or abs(x / d - 1.1) < 0.01
    print("eig big+small", near(float(min(abs(w)))), near(float(min(wh))), f(max(abs(w)) / 2.0 ** 1023), f(max(wh) / 2.0 ** 1023))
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
# subnormals that arise only in the bidiagonalization (entries 2^-1022): the WebAssembly kernel made 2.414 into 3.166
A = np.eye(16, 15, k=-1)
A[0, 0] = 1
A[0, 1:3] = 2.0 ** -1022
A[1, 1:3] = -2.0 ** -1022
A[2, 2] = 2
chk("svd 2^-1022", A)
chk("svd 2^-1022 T", A.T.copy())
A = np.eye(16, 15, k=-1)
A[0, 0] = 1
A[1, :3] = 2.0 ** -536
A[2, 2] = 2
chk("svd 2^-536", A)
chk("svd 2^-536 T", A.T.copy())
# a wrong small block beside a large one (2^-551 beside 2^-30): the kernel's check covers orthogonality too
A = np.eye(16, 15, k=-1)
A[0, 0] = A[2, 1] = A[3, 2] = 2.0 ** -30
A[1, :3] = 2.0 ** -551
A[2, 2] = 2.0 ** -29
u, S, vh = L.svd(A, full_matrices=False)
print("svd small block", f(S[-1] / 2.0 ** -30), bool(np.max(np.abs(vh @ vh.T - np.eye(15))) < 1e-15), bool(np.max(np.abs(u.T @ u - np.eye(15))) < 1e-15))
# a coupled block's tiny singular value: |det| over the others' product, not 0
for A in ([[1e-300, 1, 0], [0, 1, 1], [0, 0, 1]], [[1e-17, 1, 0], [0, 1, 1], [0, 0, 1]], [[1e-300, 1, 0, 0], [0, 1, 1, 0], [0, 0, 1, 1], [0, 0, 0, 1]]):
    A = np.array(A, float)
    s = L.svd(A, compute_uv=False)
    print("svd coupled", [f(x) for x in s[:-1]], f(round(s[-1] * np.prod(s[:-1]) / abs(np.linalg.det(A)), 10)), f(L.svdvals(A)[-1] / s[-1]))
    chk("svd coupled", A)
# graded matrices (dbdsqr's relative tests and zero-shift sweeps): every singular value to its relative accuracy, and
# its vectors: the part of U S Vh of t's scale (column 0, column 2, row 2) over t is A's (to rounding, not to the
# largest entry's scale)
for t in (-1e-300, 1e-300, 1e-200, 1e-50, 1e-17, 3e-16, 1e-10):
    for A, part in ((np.array([[t, 1, 0], [0, 1, 1], [0, 0, 1]]), lambda X: X[:, 0]), (np.array([[1, 0, 0], [0, t, t], [0, 0, t]]), lambda X: X[:, 2]),
                    (np.array([[1, 1, 0], [0, 1, 1], [0, 0, t]]), lambda X: X[2])):
        u, s, vh = L.svd(A)
        print("svd graded", t, [f(round(x / t, 10)) for x in s if abs(x) < 1e-5], [f(round(x, 10)) for x in part((u * s) @ vh) / t],
              [f(round(x / t, 10)) for x in L.svd(A, compute_uv=False) if abs(x) < 1e-5])
    Z = np.zeros((6, 6))
    Z[:3, :3] = Z[3:, 3:] = np.array([[t, 1, 0], [0, 1, 1], [0, 0, 1]])
    print("svd graded blocks", t, [f(round(x / t, 10)) for x in L.svd(Z, compute_uv=False)[-2:]], f(round(L.cond(Z, -2) / t, 9)))
# with a block beside it: Sagebrush keeps 1e-310 (dlasv2); NumPy's dbdsdc gives 1e-310 or 0 by platform
s = L.svd(np.array([[1e-310, 0, 0], [1e-310, 1, 0], [0, 0, 2]]), compute_uv=False)
print("svd block", s[:2].tolist(), s[2] == 0 or abs(s[2] / 1e-310 - 1) < 1e-6)
chk("svd block", np.array([[1e-310, 0, 0], [1e-310, 1, 0], [0, 0, 2]]))
# a small singular value of a two-column matrix to its relative accuracy (dlasv2), not 0 or its absolute error
for A in ([[1e-310, 0], [1e-310, 1]], [[1e-17, 0], [1e-17, 1]], [[1, 1e-17], [0, 1e-17]], [[1e-310, 1], [0, 0]], [[2, 3], [1e-300, 1e-300]],
          [[1e-310, 0], [1e-310, 1], [0, 0], [0, 0], [0, 0]], [[1, 1e-20], [1, -1e-20]], [[1e-30, 1], [0, 1e-30]], [[1e-310, 1e-310], [0, 1]]):
    A = np.array(A, float)
    s = L.svd(A, compute_uv=False)
    print("svd small", f(s[0]), f(s[1] / s[0] if s[1] else 0) if s[1] < 1e-100 else f(round(s[1] / s[0], 12)))
    chk("svd small", A)

# svd(hermitian=True): eigh of the lower triangle, |eigenvalues| descending, the signs (copysign) in Vh
for A in ([[0.0, 1], [0, 0]], [[0.0, 0], [1, 0]], [[1.0, 2], [2, -3]], [[2.0, 1, 0], [1, -5, 0], [0, 0, 0]], [[1.0, 0, 0], [0, -1, 0], [0, 0, 3]],
          [[4.0, 9, 9], [1, 2, 9], [-1, 3, -6]]):
    A = np.array(A)
    s = L.svd(A, hermitian=True, compute_uv=False)
    u, s2, vh = L.svd(A, hermitian=True)
    T = np.tril(A) + np.tril(A, -1).T
    print("herm", " ".join(f(x) for x in s), " ".join(f(x) for x in s2), bool(np.max(np.abs((u * s2) @ vh - T)) < 1e-12 * max(1, np.max(np.abs(T)))),
          bool(np.max(np.abs(u.T @ u - np.eye(len(A)))) < 1e-12))
# signed zeros: a diagonal matrix's eigh is its sorted diagonal (dsteqr's selection sort), -0 kept, so the sign goes
# into Vh
for D in ([-0.0, 2], [0.0, -0.0, 1], [3.0, 1, 2, 1], [2.0, -1, -1, 5, 0]):
    w, v = L.eigh(np.diag(D))
    u, s, vh = L.svd(np.diag(D), hermitian=True)
    print("eigh diag", w.tolist(), np.signbit(w).tolist(), v.tolist(), L.eigvalsh(np.diag(D)).tolist(), s.tolist(), np.diag(vh @ u).tolist())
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

# the SVD of a NaN or an Inf, as NumPy 2.5.1's: a NaN anywhere is LinAlgError (dgesdd refuses it); a matrix with an
# Inf and no NaN has NaN singular values and no error (its U and Vh are LAPACK's arithmetic on NaN: only their
# shapes here). cond follows svd (a NaN raises; an Inf's NaN ratio is Inf), and so do pinv and matrix_rank
for A in ([[nan]], [[inf]], [[-inf]], [[1.0, nan], [0, 1]], [[inf, 0], [0, 1]], [[1.0, 0, 0], [0, -inf, 0]], [[1.0, 2], [3, inf], [5, 6]],
          [[[1.0, 0], [0, 1]], [[nan, 0], [0, 1]]], [[[1.0, 0], [0, 2]], [[inf, 0], [0, 1]]]):
    A = np.array(A)
    for uv in (False, True):
        for fm in (True, False):
            r = run("svd nonfinite", lambda: L.svd(A, full_matrices=fm, compute_uv=uv))
            if r is not None:
                print("svd nonfinite", A.shape, uv, fm, [x.shape for x in r] if uv else r.tolist(), r[1].tolist() if uv else "")
    r = run("svdvals nonfinite", lambda: L.svdvals(A))
    if r is not None:
        print("svdvals nonfinite", r.tolist())
    for p in (None, 2, -2):
        r = run("cond nonfinite", lambda: L.cond(A, p))
        if r is not None:
            print("cond", A.shape, p, r)
    r = run("rank nonfinite", lambda: L.matrix_rank(A))
    if r is not None:
        print("rank", r)
# hermitian=True: NumPy's eigh of the lower triangle, where a NaN or an Inf makes LAPACK's iteration fail or pass NaNs
# through as it goes; Sagebrush computes those as master did (the SVD of each whole matrix: its LinAlgError, "SVD did
# not converge" where NumPy's says "Eigenvalues ..."), never a rank or a pinv read from NaN eigenvalues (Codex reviews
# of 55d40b71 and 6c80e4eb). Where NumPy raises, a LinAlgError; where it computes, refused or NumPy's value
def run_type(tag, fn):
    try:
        return fn()
    except Exception as e:
        print(tag, "->", type(e).__name__)
for A in ([[1.0, 2, 3], [2, nan, 1], [3, 1, 0]], S3 + np.diag([nan, 0, 0]), np.where(np.eye(3, k=-2) + np.eye(3, k=2) > 0, inf, S3),
          np.where(np.eye(3, k=-2) + np.eye(3, k=2) > 0, -inf, S3)):
    A = np.array(A)
    r = run_type("rank hermitian nonfinite", lambda: L.matrix_rank(A, hermitian=True))
    if r is not None:
        print("rank hermitian", r)
    r = run_type("pinv hermitian nonfinite", lambda: L.pinv(A, hermitian=True))
    if r is not None:
        print("pinv hermitian", r.tolist())
    r = run_type("svd hermitian nonfinite", lambda: L.svd(A, compute_uv=False, hermitian=True))
    if r is not None:
        print("svd hermitian", r.tolist())
for A, want in (([[1.0, nan], [nan, 1]], 0), ([[1.0, 2], [nan, 1]], 0)):
    try:
        got = L.matrix_rank(np.array(A), hermitian=True) == want
    except L.LinAlgError:
        got = True
    print("rank hermitian of a NaN off the diagonal: refused or NumPy's", want, got)
# a stack with a NaN in one matrix, tol=1 (master's and NumPy's [2, 0]); and an empty stack of large matrices, no mask
# built for it (Codex review of 6c80e4eb)
print("rank hermitian stack with a NaN, tol=1", L.matrix_rank(np.array([[[2.0, 0], [0, 2]], [[nan, 0], [0, 1]]]), tol=1, hermitian=True).tolist())
print("svd hermitian of an empty stack of 65537 x 65537", L.svd(np.empty((0, 65537, 65537)), compute_uv=False, hermitian=True).shape)
# a NaN in one matrix of a stack leaves a finite one's rank and pseudo-inverse as alone (Codex review of c08c8ba7)
A = np.array([[[1.0, 1.0], [1.0, 1.0]], [[nan, 0.0], [0.0, 0.0]]])
print("rank hermitian stack, a finite matrix beside a NaN one, tol=1e-16", L.matrix_rank(A, tol=1e-16, hermitian=True).tolist())
print("pinv hermitian stack, a finite matrix beside a NaN one, rcond=0", np.round(L.pinv(A, rcond=0, hermitian=True)[0], 12).tolist())
# U and Vh of an Inf: permutations (dbdsqr's sort of the scaled diagonal) when the Infs are on the diagonal, NaN for
# an Inf off it in a 2 x 2 (but the swap for Vh with the Infs in the first column), a row or a column; pinv follows
# (0 or NaN)
for A in ([[inf]], [[inf], [0]], [[inf, 0]], [[inf], [0], [0], [0], [0]], [[0, 0, 0], [0, inf, 0], [0, 0, inf]], [[1, 0, 0], [0, inf, 0], [0, 0, 1]],
          [[inf, 0, 0, 0], [0, inf, 0, 0]], [[inf, 1], [1, 1]], [[0, inf], [0, 1]], [[1, 1], [1, inf]], [[inf, inf], [1, 1]], [[1, 2], [3, inf], [5, 6]],
          [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, inf, 0], [0, 0, 0, 1]]):
    A = np.array(A, float)
    for fm in (True, False):
        u, s, vh = L.svd(A, full_matrices=fm)
        print("svd inf", A.tolist(), fm, s.tolist(), u.tolist(), vh.tolist())
    print("pinv inf", L.pinv(A).tolist())
for A in ([[0, 0], [inf, 0]], [[inf, 0], [inf, 0]], [[1, 2], [inf, 3]], [[0, inf, 0]], [[inf, 0, inf]], [[0], [inf], [inf]]):
    A = np.array(A, float)
    for fm in (True, False):
        u, s, vh = L.svd(A, full_matrices=fm)
        print("svd inf off", A.tolist(), fm, s.tolist(), u.tolist(), vh.tolist())
    print("pinv inf off", L.pinv(A).tolist())
# the reduced factors of a long row or column with an Inf: 1 x 1 and 1 x n (n x 1 and 1 x 1), never an n x n
for A in (np.zeros((1, 50000)), np.zeros((50000, 1))):
    A.flat[-1] = inf
    u, s, vh = L.svd(A, full_matrices=False)
    print("svd inf long", A.shape, u.shape, s.tolist(), vh.shape, u.ravel()[:3].tolist(), vh.ravel()[:3].tolist(),
          int(np.isnan(u).sum()), int(np.isnan(vh).sum()))
# where dbdsqr doesn't converge on the scaled matrix (an Inf first, from 3 x 3), LinAlgError, and pinv's
for A in (np.diag([inf, 1, inf]), np.diag([inf, 0, 0, inf]), np.array([[inf, 1, 0], [0, 1, 0], [0, 0, inf]])):
    run("svd inf", lambda: L.svd(A))
    run("pinv inf", lambda: L.pinv(A))
    print("svd inf values", L.svd(A, compute_uv=False).tolist())
run("cond 1-d", lambda: L.cond(np.array([1.0])))
for p in (None, -2):
    run("cond 1-d", lambda: L.cond(np.array([1.0]), p))
print("pinv inf", L.pinv(np.array([[inf]])).tolist(), L.pinv(np.array([[inf, 0], [0, 1]])).tolist())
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
# below the diagonal R is +0 whatever zero A has there
r = L.qr(np.array([[1.0, 0.0], [-0.0, 2.0]]), mode="r")
print("qr -0", np.signbit(r).tolist(), np.signbit(L.qr(np.array([[1.0, 0.0], [-0.0, 2.0]]))[1]).tolist())

# float32 in, float32 (complex64) out
F = np.array([[2.0, 1], [1, 3]], dtype=np.float32)
print("f32 eig", [x.dtype for x in L.eig(F)], L.eigvals(F).dtype)
print("f32 eigh", [x.dtype for x in L.eigh(F)], L.eigvalsh(F).dtype, L.eigvalsh(F).round(5).tolist())
print("f32 svd", [x.dtype for x in L.svd(F)], L.svd(F, compute_uv=False).dtype, L.svdvals(F).round(5).tolist())
print("f32 qr", [x.dtype for x in L.qr(F)], L.qr(F, mode="r").dtype, [x.dtype for x in L.qr(F, mode="complete")])
print("f32 chol", L.cholesky(F).dtype, L.cholesky(F, upper=True).round(5).tolist())
print("f32 stack", [x.dtype for x in L.svd(np.stack([F, F]))], L.eigh(np.stack([F, F])).eigenvalues.dtype, [x.dtype for x in L.svd(np.zeros((0, 2, 2), np.float32))])
print("f32 array-like", L.qr([[np.float32(4)]])[0].dtype, L.qr([[np.float32(4)]], mode="r").dtype, L.cholesky([[np.float32(4)]]).dtype,
      L.svd([[np.float32(4)]])[1].dtype, L.eigh([[np.float32(4)]])[0].dtype)
print("int eig", [x.dtype for x in L.eigh(np.eye(2, dtype=np.int32))], L.svd(np.eye(2, dtype=np.int64), compute_uv=False).dtype)

# A symmetric 2 x 2 solved as dsyevd solves it (dlaev2; dsteqr's split test): an exact zero eigenvalue stays exactly 0,
# so svd(hermitian=True), matrix_rank and pinv don't count it (B112 review); a negligible off-diagonal gives the
# identity's vectors
for m in ([[1.0, 1.0], [1.0, 1.0]], [[1.0, 1e-17], [1e-17, 1.0]], [[3.0, 1e-300], [1e-300, 3.0]], [[2.0, 3.0], [3.0, 2.0]],
          [[-1.0, 2.0], [2.0, -1.0]], [[0.0, 1.0], [1.0, 0.0]], [[5.0, 2.0], [2.0, -3.0]]):
    m = np.array(m)
    w, v = np.linalg.eigh(m)
    print("eigh2", m.tolist(), w.tolist(), v.tolist(), np.linalg.eigvalsh(m).tolist(), np.linalg.eigvalsh(m, UPLO="U").tolist())
    print("herm2", np.linalg.svd(m, hermitian=True, compute_uv=False).tolist(), int(np.linalg.matrix_rank(m, hermitian=True, tol=1e-16)),
          (np.linalg.pinv(m, hermitian=True, rcond=0).round(12) + 0.0).tolist())  # (+ 0.0: a BLAS residue of order 1e-17 rounds to a signed zero)

# dsyevd's own scaling (sigma = 2^485 / max|a|, not a power of two) and dsteqr's/dsterf's block scaling and second
# split test, which a symmetric 2 x 2 goes through as in LAPACK: an exact rank-one matrix scaled to 2^485 keeps its
# zero eigenvalue (B112 review); tiny and huge entries
t = 2.0 ** 485
A = t * np.array([[1., 7.], [7., 49.]])
print("scaled r1", (L.eigvalsh(A) / t).tolist(), int(L.matrix_rank(A, hermitian=True, tol=1e-16)), (t * L.pinv(A, hermitian=True, rcond=0)).round(12).tolist())
for e in (-1060, -1000, -600, -486, -405, 300, 486, 900):
    # (not a diagonal one: Sagebrush keeps a diagonal's entries exactly, where LAPACK's scaling round trip can move
    # them 1 ulp, and loses a tiny one beside a huge one, eig-accuracy.test.ts)
    for m in ([[1., 7.], [7., 49.]], [[0.3, -1.7], [-1.7, 2.9]], [[1.0, 1e-12], [1e-12, 2.0]]):
        m = np.array(m) * 2.0 ** e
        w, v = L.eigh(m)
        ws = [L.eigvalsh(m), L.eigvalsh(m, UPLO="U")]
        if m[0, 0] * 49 == m[1, 1]:
            # (exactly rank one: its 0 eigenvalue, which LAPACK's dlaev2 gives as rounding noise (-2.3e74 beside 1e92 at
            # 2^300) and Sagebrush exactly, is asserted below (KNOWN); both within LAPACK's rounding of 0)
            print("scaled", e, "rank one", w[1], (np.round(np.abs(v), 12) + 0.0).tolist(), [x[1] for x in ws],
                  all(abs(x[0]) <= 8 * 2.0 ** -52 * abs(x[1]) for x in [w] + ws))
            if sagebrush and any(x[0] != 0 for x in [w] + ws):
                sys.exit("the rank-one KNOWN row of test_b112_eig.py changed (2^%d): it needs re-review" % e)
            continue
        print("scaled", e, w.tolist(), v.tolist(), ws[0].tolist(), ws[1].tolist())

# (KNOWN: graded 2 x 2s whose small eigenvalue LAPACK's dlaev2 cancels away (the Codex review of faf13a82): NumPy gives
# 1.69e-226 for the exact 0 of [[2^-750, 2^-540], [2^-540, 2^-330]], and for [[2^-750, 2^-539], [2^-539, 2^-330]] the
# same +1.69e-226 for -3 * 2^-750, so a wrong rank and pinv; Sagebrush the determinant over the large eigenvalue, the
# determinant exact, asserted here; the large eigenvalue and the vectors as NumPy's)
for b, want in ((-540, 0.0), (-539, -3 * 2.0 ** -750)):
    g = np.array([[2.0 ** -750, 2.0 ** b], [2.0 ** b, 2.0 ** -330]])
    w, v = L.eigh(g)
    print("graded", b, w[1], (np.round(np.abs(v), 12) + 0.0).tolist(), L.eigvalsh(g)[1])
    got = (w[0], L.eigvalsh(g)[0], int(L.matrix_rank(g, hermitian=True, tol=0)))
    # (and the large eigenvalue's vector, accurate: (2^(b+330), 1) to rounding, which NumPy's identity isn't)
    if sagebrush and (got != (want, want, 1 if want == 0 else 2) or abs(abs(v[0, 1]) / 2.0 ** (b + 330) - 1) > 1e-15):
        sys.exit("the graded KNOWN row of test_b112_eig.py changed (%r, %r): it needs re-review" % (got, v.tolist()))

# (the Codex review of 7fc05060: a subnormal-scaled matrix keeps its representable eigenvalue h, as NumPy, master and
# Sage 10.10; and where the small eigenvalue is corrected, the vectors are corrected with it, so pinv is the inverse:
# KNOWN for [[0, 2^-512], [2^-512, 2^-400]], where NumPy's eigh drops the off-diagonal (dsteqr's second split test))
hh = 2.0 ** -1074
s = hh * np.array([[-4., 4.], [4., -3.]])
print("subnormal", L.eigvalsh(s).tolist(), L.eigh(s)[0].tolist(), int(L.matrix_rank(s, hermitian=True, tol=0)))
q = np.array([[0., 2.0 ** -512], [2.0 ** -512, 2.0 ** -400]])
P = L.pinv(q, hermitian=True, rcond=0)
print("split off-diagonal", L.eigvalsh(q).tolist(), L.eigh(q)[0][1])
if sagebrush and ((q @ P).tolist() != [[1.0, 0.0], [0.0, 1.0]] or P[1, 0] != 2.0 ** 512 or P[1, 1] != 0
                  or L.eigh(q)[0][0] != -(2.0 ** -624)):
    sys.exit("the split off-diagonal KNOWN row of test_b112_eig.py changed (%r): it needs re-review" % (P.tolist(),))

# (the Codex review of a8f83729: at the overflow edge the large eigenvalue is LAPACK's, correctly rounded, DBL_MAX or
# Inf as the exact one rounds, where the accurate path's few-ulp error would cross it either way; the small eigenvalue
# Sagebrush's accurate one where NumPy's has lost its digits (KNOWN, asserted against the exact 1.6362673138995588e292))
big = np.array([[2.9283780572952755e307, 6.638362241725224e307], [6.638362241725224e307, 1.5048553291327883e308]])
with np.errstate(all="ignore"):
    print("overflow edge DBL_MAX", L.eigvalsh(big)[1], L.eigh(big)[0][1], int(L.matrix_rank(big, hermitian=True)),
          L.pinv(big, hermitian=True)[1, 1])
if sagebrush and abs(L.eigvalsh(big)[0] / 1.6362673138995588e292 - 1) > 4 * 2.0 ** -52:
    sys.exit("the overflow-edge KNOWN row of test_b112_eig.py changed (%r): it needs re-review" % (L.eigvalsh(big).tolist(),))
s = 2.0 ** 1023
inf_edge = np.array([[0., s - 2.0 ** 970], [s - 2.0 ** 970, 1.5 * s]])
with np.errstate(all="ignore"):
    print("overflow edge Inf", L.eigvalsh(inf_edge).tolist(), L.eigh(inf_edge)[0].tolist(), int(L.matrix_rank(inf_edge, hermitian=True)))
# (the NUMERIC review of 98116fd4: an eigenvalue at or past 2^1023 correctly rounded, in double-double: [[MAX/2,
# MAX/2], [MAX/2, 2^1023]]'s rounds to DBL_MAX, 2^969 below the tie, where NumPy's LAPACK gives Inf (KNOWN, asserted))
mx = np.finfo(np.float64).max
tie = np.array([[mx / 2, mx / 2], [mx / 2, 2.0 ** 1023]])
print("overflow edge below the tie", L.eigvalsh(tie)[0])
if sagebrush and (L.eigvalsh(tie)[1] != mx or L.eigh(tie)[0][1] != mx):
    sys.exit("the below-the-tie KNOWN row of test_b112_eig.py changed (%r): it needs re-review" % (L.eigvalsh(tie).tolist(),))
# (the Codex review of 186182ef: a root 2^-109 below the overflow threshold, nearer than double-double resolves: the
# DBL_MAX-or-Inf decision is made exactly, in integers; a finite value below the edge stays LAPACK's)
near = np.array([[8.988465540373002e307, 8.988465942188733e307], [8.988465942188733e307, 8.988465272495846e307]])
with np.errstate(all="ignore"):
    print("overflow edge 2^-109 below", L.eigvalsh(near)[1], L.eigh(near)[0][1], int(L.matrix_rank(near, hermitian=True)))
