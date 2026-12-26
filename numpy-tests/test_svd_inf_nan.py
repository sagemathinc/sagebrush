# np.linalg.svd of a matrix with an Inf: its singular values are NaN and there is no error, as in NumPy 2.5.1 (norm of
# order 2 and cond follow it).  hermitian=True of a 2 x 2 is the same, and with a NaN its values alone are never finite.  U and Vh are not compared:
# NumPy's are whatever LAPACK's arithmetic on NaN leaves, Sagebrush's are NaN.
import numpy as np

L = np.linalg
nan, inf = np.nan, np.inf


def run(f):
    try:
        with np.errstate(all="ignore"):
            return np.asarray(f()).tolist()
    except L.LinAlgError as e:
        return "LinAlgError: " + str(e)


for c in ([[inf, 0], [0, 1.0]], [[1, 0], [inf, 1.0]], [[1, inf], [0, 1.0]], [[1, 2, 3], [2, -inf, 1], [3, 1, 2.0]],
          [[1, 2], [3, inf], [5, 6.0]], [[1, 0, 0], [0, 0, inf]], [[inf, inf], [inf, inf]],
          [[1, nan], [0, 1.0]], [[nan, inf], [0, 1.0]]):
    a = np.array(c)
    for t in (float, np.float32):
        m = a.astype(t)
        print(c, t.__name__, "svdvals", run(lambda: L.svd(m, compute_uv=False)), "s", run(lambda: L.svd(m)[1]),
              "norm", run(lambda: L.norm(m, 2)), "cond", run(lambda: L.cond(m)), "rank", run(lambda: L.matrix_rank(m)))
    for full in (True, False):
        try:
            r = L.svd(a, full_matrices=full)
            print("  shapes", full, [x.shape for x in r], [x.dtype.name for x in r])
        except L.LinAlgError as e:
            print("  shapes", full, e)

# one such matrix leaves the others of its stack as they are
s = np.array([[[3.0, 0], [0, 2]], [[inf, 0], [0, 1]], [[0, 5], [1, 0]]])
print("stack", np.round(L.svd(s, compute_uv=False), 12).tolist(), np.round(L.svd(s)[1], 12).tolist(), L.matrix_rank(s).tolist())

# hermitian=True, a NaN or an Inf in the lower triangle: some singular value is NaN (NumPy's first), and an entry above
# the diagonal isn't read
for c in ([[nan]], [[inf, 0], [0, 1.0]], [[1, 0], [inf, 1.0]]):
    print("hermitian", c, bool(np.isnan(L.svd(np.array(c), hermitian=True)[1][0])))
for c in ([[nan, 0], [0, 1.0]], [[1, 0], [0, nan]], [[1, 0], [nan, 1.0]]):
    print("hermitian", c, "rank", L.matrix_rank(np.array(c), hermitian=True))
# (of three rows and more: NumPy's eigenvalues do not converge.  A NaN on the diagonal leaves the other values)
a = np.array([[1, 2, 3], [2, inf, 1], [3, 1, 2.0]])
b = np.array([[1, 0, inf], [0, 2, 0], [inf, 0, 3.0]])
for f in (lambda: L.svd(a, compute_uv=False, hermitian=True), lambda: L.matrix_rank(a, hermitian=True),
          lambda: L.svd(b, hermitian=True)[1], lambda: L.matrix_rank(b, hermitian=True)):
    print("hermitian 3 x 3 with an Inf", run(f).split(":")[0])
d = np.diag([1.0, nan, 3])
print("diagonal with a NaN", L.svd(d, hermitian=True)[1], L.pinv(d, hermitian=True).tolist(), L.pinv(np.diag([nan, 1.0]), hermitian=True).tolist(),
      L.matrix_rank(np.diag([nan, 1.0]).astype(complex), hermitian=True))
for x in (nan, inf):
    a = np.array([[3.0, x], [0, 2.0]])
    print("hermitian, above the diagonal", x, L.svd(a, compute_uv=False, hermitian=True).tolist(), L.matrix_rank(a, hermitian=True))
print("hermitian 3 x 3", run(lambda: L.svd(np.array([[1, 2, 3], [2, nan, 1], [3, 1, 2.0]]), hermitian=True)).split(":")[0])
