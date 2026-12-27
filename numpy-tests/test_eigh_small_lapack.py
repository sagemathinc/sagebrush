# np.linalg.eigh of up to 25 rows: LAPACK's steps, so the eigenvectors have NumPy's signs and an exact zero stays 0
import numpy as np


def show(tag, A, digits=9):
    A = np.array(A, float)
    for uplo in "LU":
        w, v = np.linalg.eigh(A, uplo)
        t = abs(w).max() or 1.0
        print(tag, uplo, ["%.*g" % (digits, x) for x in w], [["%.6f" % (round(x, 6) + 0.0) for x in row] for row in v.tolist()],
              bool(abs(A @ v - v * w).max() <= 1e-14 * len(A) * t), bool(abs(v.T @ v - np.eye(len(A))).max() < 1e-13))


# 2 x 2: an exact zero, a tiny off-diagonal, a zero trace, both ends of the range
for m in ([[1, 1], [1, 1]], [[2, 2], [2, 2]], [[4, 2], [2, 1]], [[1, 2], [2, 4]], [[2, 1], [1, 3]], [[2, 3], [3, -2]], [[0, 1], [1, 0]],
          [[1, 1e-17], [1e-17, 1]], [[3, 1e-300], [1e-300, 3]], [[0, 0], [0, 0]], [[1e300, 1e300], [1e300, -1e300]]):
    show("two", m)
print(np.linalg.eigvalsh([[1, 1], [1, 1]]).tolist(), np.linalg.eigvalsh([[4, 2], [2, 1]]).tolist())
# diagonal: the entries in order, -0.0 kept
for d in ([-0.0, 2], [0.0, -0.0, 1], [3.0, 1, 2, 1], [2.0, -1, -1, 5, 0]):
    w, v = np.linalg.eigh(np.diag(d))
    print("diagonal", w.tolist(), v.tolist())

show("three", [[2, -1, 0], [-1, 2, -1], [0, -1, 2]])
show("three", [[1, 2, 3], [2, 4, 5], [3, 5, 6]])
show("uneven", [[1e8, 1e3, 1], [1e3, 3, 1], [1, 1, 1]], 6)
r = np.random.default_rng(12)
for n in (4, 5, 8, 13, 24, 25):
    A = r.integers(-9, 10, (n, n)).astype(float)
    A += A.T
    if n < 10:
        show("integers", A)
    else:
        # (the signs of each vector's largest entry)
        for uplo in "LU":
            w, v = np.linalg.eigh(A, uplo)
            print("integers", n, uplo, "%.9g" % w[0], "".join("+-"[int(c[abs(c).argmax()] < 0)] for c in v.T))
A = np.array([[[2.0, 1], [1, 2]], [[1, 1], [1, 1]]])
print("stack", np.linalg.eigh(A)[0].tolist(), np.linalg.eigh(A.astype(np.float32))[1].dtype)

# the last bits of the reduction to a tridiagonal decide a sign, and whether a simple eigenvalue 0 is exactly 0: the
# operations are in the order of LAPACK's dsytd2 with OpenBLAS's dsymv and dsyr2 (the same on every processor for 3 x 3)
import hashlib
import itertools


def six(x):
    return (np.round(x, 6) + 0).tolist()


L = np.linalg
print("signs", six(L.eigh(np.array([[0, 1, 1], [1, 0, 1], [1, 1, -1.0]]))[1]), six(L.eigh(np.array([[1, 0, 1], [0, 1, 1], [1, 1, 1.0]]), "U")[1]))
print("a graph's exact 0", L.eigh(np.array([[2, -1, -1], [-1, 2, -1], [-1, -1, 2]]))[0].tolist())
A = np.array([[9.0, 15.0], [15.0, 25.0]])
for k in (600, -600):
    for u in "LU":
        print("singular, times 2 **", k, u, L.eigvalsh(A * 2.0 ** k, u)[0], L.eigh(A * 2.0 ** k, u)[0][0])
print("uneven rows", six(L.eigh(np.array([[1e8, -4, -4], [-4, -4, 1], [-4, 1, -4.0]]), "U")[1]))
# (26 rows, of which two are joined: the solver for up to 25 rows is chosen by the whole matrix)
A = np.diag(1e8 + np.arange(26))
A[0, 0] = A[2, 2] = 2
A[0, 2] = A[2, 0] = 1
print("26 rows", six(L.eigh(A, "U")[1][:3, 0]))
values, vectors = hashlib.sha256(), hashlib.sha256()
for t in itertools.product((-1, 0, 1), repeat=6):
    A = np.zeros((3, 3))
    A[np.triu_indices(3)] = t
    A = A + np.triu(A, 1).T
    for u in "LU":
        w, V = L.eigh(A, u)
        values.update(w.tobytes())
        vectors.update(str(six(V)).encode())
print("all 3 x 3 of -1, 0, 1: every bit of the eigenvalues, the vectors to 6 digits", values.hexdigest(), vectors.hexdigest())
