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
