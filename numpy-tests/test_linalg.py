import sys
import numpy as np
np.random.seed(7)
def show(name, x, digits=10):
    x = np.asarray(x)
    # + 0.0 turns the -0.0 of rounding noise into 0.0
    print(name, x.shape, x.dtype.kind, (np.round(np.real(x), digits) + 0.0).tolist(), (np.round(np.imag(x), digits) + 0.0).tolist() if x.dtype.kind == "c" else "")
A = np.random.rand(5, 5)
b = np.random.rand(5)
S = A + A.T
show("det", np.linalg.det(A)); show("solve", np.linalg.solve(A, b)); show("inv", np.linalg.inv(A))
show("inv check", np.linalg.inv(A) @ A); show("slogdet", np.linalg.slogdet(A))
w, v = np.linalg.eigh(S)
show("eigh w", w); show("eigh recon", v @ np.diag(w) @ v.T - S); show("eigh orth", v.T @ v)
show("eigvalsh", np.linalg.eigvalsh(S))
w2 = np.linalg.eigvals(A)
show("eig sorted", np.sort_complex(w2) if hasattr(np, "sort_complex") else sorted(w2.tolist(), key=lambda z: (z.real, z.imag)))
w3, v3 = np.linalg.eig(A)
show("eig recon", A @ v3 - v3 * w3, 8)
show("eig norms", np.linalg.norm(v3, axis=0))
R = np.array([[0.0, -1], [1, 0]])
w4, v4 = np.linalg.eig(R)
show("rot eig", sorted(w4.tolist(), key=lambda z: z.imag)); show("rot recon", R @ v4 - v4 * w4)
u, s, vh = np.linalg.svd(np.random.rand(4, 3))
show("svd s", s); show("svd shapes", [u.shape, vh.shape])
M = np.random.rand(4, 3)
u, s, vh = np.linalg.svd(M, full_matrices=False)
show("svd recon", u @ np.diag(s) @ vh - M); show("svd uorth", u.T @ u)
u, s, vh = np.linalg.svd(np.random.rand(3, 5))
show("svd wide", s); show("svd wide shapes", [u.shape, vh.shape]); show("svd full orth", vh @ vh.T)
q, r = np.linalg.qr(M)
show("qr recon", q @ r - M); show("qr orth", q.T @ q); show("qr shapes", [q.shape, r.shape]); show("r lower zero", np.tril(r, -1))
P = S @ S.T + 5 * np.eye(5)
L = np.linalg.cholesky(P)
show("chol", L @ L.T - P); show("chol lower", np.triu(L, 1))
show("pinv", np.linalg.pinv(M) @ M); show("rank", np.linalg.matrix_rank(M)); show("rank1", np.linalg.matrix_rank(np.ones((3, 3))))
x, res, rank, sv = np.linalg.lstsq(np.random.rand(6, 2), np.random.rand(6), rcond=None)
show("lstsq", x); show("res", res); print("rank", rank); show("sv", sv)
for o in [None, 1, 2, np.inf, -np.inf, "fro", "nuc"]:
    show("norm %s" % o, np.linalg.norm(A, o))
for o in [None, 1, 2, np.inf, 0, 3]:
    show("vnorm %s" % o, np.linalg.norm(b, o))
show("cond", np.linalg.cond(A)); show("mpow", np.linalg.matrix_power(A, 3)); show("mpow0", np.linalg.matrix_power(A, 0))
show("stack det", np.linalg.det(np.stack([A, 2 * A]))); show("stack inv", np.linalg.inv(np.stack([A, A]))[1] @ A)
try:
    np.linalg.inv(np.ones((3, 3)))
except np.linalg.LinAlgError as err:
    print("LinAlgError:", err)
try:
    np.linalg.cholesky(-np.eye(2))
except np.linalg.LinAlgError as err:
    print("LinAlgError:", err)

# R2-NUM-F4: QR, SVD and least squares at subnormal and near-overflow scales
for _s in [1e-320, 1e308]:
    _a = np.array([[_s], [_s]])
    _r = np.linalg.qr(_a)[1]
    _x = np.linalg.lstsq(_a, np.array([0.0, _s]), rcond=None)
    print(round(float(abs(_r[0, 0]) / _s), 3), round(float(np.linalg.svd(_a, compute_uv=False)[0] / _s), 3), round(float(_x[0][0]), 12), _x[2], int(np.linalg.matrix_rank(_a)), round(float(np.linalg.cond(_a)), 12))
print(np.round(np.abs(np.linalg.qr(np.array([[1e-320], [1e-320]]))[0]), 6).tolist())
# empty matrices: no singular values; U and V^T the identity of their full sizes, or empty when reduced
for shp in [(0, 0), (0, 3), (2, 0)]:
    Z = np.zeros(shp)
    u, s, vh = np.linalg.svd(Z)
    print("svd empty", shp, u.shape, s.shape, vh.shape, u.tolist(), vh.tolist())
    u, s, vh = np.linalg.svd(Z, full_matrices=False)
    print("svd empty econ", shp, u.shape, s.shape, vh.shape)
    print("svdvals/pinv/rank empty", shp, np.linalg.svd(Z, compute_uv=False).shape, np.linalg.pinv(Z).shape, int(np.linalg.matrix_rank(Z)))
# stacks of empty matrices, and empty stacks (the hardening review on #647)
for shp in [(2, 0, 3), (2, 2, 0), (0, 2, 3), (0, 0, 0)]:
    Z = np.zeros(shp)
    u, s, vh = np.linalg.svd(Z)
    print("svd stack", shp, u.shape, s.shape, vh.shape, u.tolist(), vh.tolist())
    u, s, vh = np.linalg.svd(Z, full_matrices=False)
    print("svd stack econ", shp, u.shape, s.shape, vh.shape)
    print("svdvals/pinv/rank stack", shp, np.linalg.svd(Z, compute_uv=False).shape, np.linalg.pinv(Z).shape, np.linalg.matrix_rank(Z).tolist())
for shp in [(0, 2, 2), (3, 0, 0)]:
    Z = np.zeros(shp)
    print("square stack", shp, np.linalg.det(Z).shape, np.linalg.inv(Z).shape, [x.shape for x in np.linalg.qr(np.zeros(shp))])
# a large empty stack: shapes only, no work or memory proportional to the matrix size (the hardening review on #647 r2)
Z = np.zeros((0, 10000, 10000))
print("big empty stack", [x.shape for x in np.linalg.svd(Z)], np.linalg.svd(Z, compute_uv=False).shape, np.linalg.det(Z).shape, np.linalg.inv(Z).shape, [x.shape for x in np.linalg.qr(Z)], np.linalg.pinv(Z).shape, np.linalg.matrix_rank(Z).shape)
for shp in [(0, 3, 3), (2, 0, 0)]:
    Z = np.zeros(shp)
    print("eig/eigh/slogdet/cholesky stack", shp, [x.shape for x in np.linalg.eig(Z)], [x.dtype.kind for x in np.linalg.eig(Z)], [x.shape for x in np.linalg.eigh(Z)], [x.shape for x in np.linalg.slogdet(Z)], np.linalg.cholesky(Z).shape)
# empty matrices in norm, cond and pinv's dtype (the engine review on #647: NORM-1, COND-2, PINV-3)
def err(f):
    try:
        r = f()
        return repr(r) + " " + str(getattr(r, "dtype", ""))
    except Exception as e:
        return type(e).__name__ + ": " + str(e)
for shp in [(0, 3), (3, 0), (0, 0), (2, 0, 3)]:
    Z = np.zeros(shp)
    ax = (-2, -1)
    print("norm 2/-2/nuc/fro", shp, err(lambda: np.linalg.norm(Z, 2, axis=ax)), err(lambda: np.linalg.norm(Z, -2, axis=ax)), err(lambda: np.linalg.norm(Z, "nuc", axis=ax)), err(lambda: np.linalg.norm(Z, "fro", axis=ax)))
    print("cond", shp, err(lambda: np.linalg.cond(Z)), err(lambda: np.linalg.cond(Z, "fro")), err(lambda: np.linalg.cond(Z, -2)))
# numpy#18527, including an empty batch of empty matrices
for dt in (np.int64, bool, np.float32, np.float64):
    expected = np.float64 if sys.implementation.name == "pyjs" and dt in (np.int64, bool) else dt
    for shape in ((0, 3), (2, 2, 0), (0, 0, 0)):
        inverse = np.linalg.pinv(np.zeros(shape, dtype=dt))
        assert inverse.dtype == expected and inverse.shape == shape[:-2] + shape[-2:][::-1]
# pinv's dtype on an empty stack of nonempty matrices: float64, as NumPy's ordinary path (the engine and hardening reviews PINV-3b)
for dt in (np.int64, bool):
    Z = np.zeros((0, 2, 2), dtype=dt)
    print("pinv empty stack dtype", np.linalg.pinv(Z).dtype, np.linalg.pinv(Z, rcond=1e-10).dtype, np.linalg.pinv(Z, hermitian=True).dtype, np.linalg.pinv(Z).shape)

# #21954: the triangles disagree. Check the seeded random A above with the general eigensolver too.
B = np.array([[1., 0.], [2., 1.]])
batch = np.stack([B, B.T])
for uplo in ("u", "U", "l", "L"):
    show("eigh " + uplo, np.linalg.eigh(B, UPLO=uplo)[0])
    show("eigvalsh " + uplo, np.linalg.eigvalsh(batch, uplo))
for uplo, sym in [("u", np.triu(A) + np.triu(A, 1).T), ("l", np.tril(A) + np.tril(A, -1).T)]:
    expected = np.sort(np.linalg.eigvals(sym))
    print("eigvalsh vs eigvals", uplo, np.allclose(np.linalg.eigvalsh(A, UPLO=uplo), expected, rtol=1e-12, atol=0))
for f in (np.linalg.eigh, np.linalg.eigvalsh):
    for a, uplo in [(B, "X"), (batch, "UL"), (batch[:0], ""), (B + 1j, "X"), (B, None)]:
        print(f.__name__, a.shape, repr(uplo), err(lambda: f(a, UPLO=uplo)))
