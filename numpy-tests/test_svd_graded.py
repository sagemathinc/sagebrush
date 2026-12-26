# np.linalg.svd of a matrix whose singular values are of very different sizes: each to its own relative accuracy, as
# LAPACK's dbdsqr finds them, not 0 for one that is small beside the largest
import numpy as np


def show(tag, A):
    A = np.array(A, float)
    u, s, vh = np.linalg.svd(A, full_matrices=False)
    t, one = s[0], np.eye(len(s))
    ok = abs((u * s) @ vh - A).max() <= 1e-13 * t and abs(u.T @ u - one).max() < 1e-13 and abs(vh @ vh.T - one).max() < 1e-13
    print(tag, ["%.9g" % x for x in s], bool(ok), np.allclose(np.linalg.svdvals(A), s, rtol=1e-12, atol=0), np.linalg.matrix_rank(A))


for t in (1e-300, 1e-200, 1e-50, 1e-17, 1e-10):
    show("upper", [[t, 1, 0], [0, 1, 1], [0, 0, 1]])
    show("four", [[t, 1, 0, 0], [0, 1, 1, 0], [0, 0, 1, 1], [0, 0, 0, 1]])
    show("column", [[t, 0], [t, 1]])
    show("tall", [[t, 0], [t, 1], [0, 0], [0, 0], [0, 0]])
    show("wide", [[1, 1, 0, 0, 0], [0, t, 0, 0, 0]])

# beside an identity
A = np.eye(13)
A[10:, 10:] = [[1e-50, 1, 0], [0, 1, 1], [0, 0, 1]]
show("identity", A)

# a subnormal entry; a tall matrix, whose QR is taken first
show("subnormal", [[1e-310, 0], [1e-310, 1]])
show("subnormal tall", [[1e-310, 0], [1e-310, 1], [0, 0], [0, 0], [0, 0]])

# a tall one whose small value the QR keeps, and its transpose
A = np.array([[0, 0, 1e-50], [1, 1, 0], [1, -1, 1e-50], [0, 0, 0], [0, 0, 0]])
show("tall small column", A)
show("wide small row", A.T)
print("%.9g" % np.linalg.cond(A), np.linalg.matrix_rank(A, tol=0), np.linalg.matrix_rank(A.T, tol=0))
show("201 rows", [[1e-50, 1, 0], [0, 1, 1], [0, 0, 1]] + [[0, 0, 0]] * 198)

# entries far from 1: scaled no further than they need, so the small ones stay
print(["%.9g" % x for x in np.linalg.svdvals([[1e200, 1e200], [0, 1e-150]])])
print(["%.9g" % x for x in np.linalg.svdvals([[1e-150, 0, 0], [0, 1e-306, 1e-306], [0, 0, 1e-306]])])

# two small ones that are equal, and a stack: each matrix by itself
t = 2.0 ** -60
show("pair", [[1, 0, 0], [0, 0, t], [0, t, 0]])
print(["%.9g" % x for x in np.linalg.svdvals(np.array([[[1e-50, 1], [0, 1]], [[2.0, 0], [0, 3]]])).ravel()])

# the small one's vectors: pinv and cond follow
B = np.array([[1e-50, 1, 0], [0, 1, 1], [0, 0, 1]])
print("%.9g" % np.linalg.cond(B), "%.9g" % (np.linalg.svd(B)[2][2] * [1, 0, 0]).sum().__abs__())
print(np.linalg.matrix_rank(np.ones((4, 4))), np.linalg.matrix_rank(np.zeros((3, 3))), np.linalg.svdvals(np.zeros((3, 3))).tolist())
