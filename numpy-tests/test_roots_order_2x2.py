# The order of np.roots for quadratics and of np.linalg.eigvals / eig for 2x2 matrices, signed zeros included:
# np.roots([1, 0, -c^2]) builds the companion matrix [[-0., c^2], [1, 0]] and NumPy gives -c first, as it does for any
# 2x2 matrix with -0 before +0 on the diagonal and real eigenvalues. Values are rounded to 9 digits, so the order
# shows but the last bits don't.
import itertools

import numpy as np


def show(w):
    return "[" + ", ".join("%.9g%+.9gj" % (round(z.real, 9) + 0, round(z.imag, 9) + 0) for z in np.asarray(w, dtype=complex)) + "]"


print("quadratics")
quads = [[1, 0, -1], [1, 0, -4], [1.0, 0.0, -9.0], [-1, 0, 4], [2.5, 0, -10], [1e-3, 0, -1e-3], [1e5, 0, -1e5],
         [1, 0, 1], [1, 0, 4], [1, -3, 2], [1, 3, 2], [1, -5, 0], [3, 6, 0], [1, 0, 0], [1, -4, 4],
         [1, -2, 5], [1, 4, 13], [-2, 4, 6], [1e8, -3e8, 2e8], [0.5, -0.25, -3], [1, 1, 1], [4, 0, -1], [0, 1, 0, -1],
         [1, 0, -1, 0], [-3, 0, 12], [1, 0, -2]]
for p in quads:
    r = np.roots(p)
    print(p, show(r))

print("2x2 matrices")
vals = [0.0, -0.0, 1.0, -1.0, 2.0, -0.5]
for a, b, c, d in itertools.product(vals, repeat=4):
    if a == 0 and d == 0 or b * c > 0 or (a, b, c, d)[:2] == (1.0, 2.0):
        A = np.array([[a, b], [c, d]])
        print(A.tolist(), show(np.linalg.eigvals(A)))
for A in [[[0.0, 3.0], [3.0, 0.0]], [[-0.0, 3.0], [3.0, 0.0]], [[0.0, 3.0], [3.0, -0.0]], [[-0.0, 3.0], [3.0, -0.0]],
          [[-0.0, -2.0], [-8.0, 0.0]], [[-0.0, 1.0], [-1.0, 0.0]], [[2.0, 1.0], [1.0, 2.0]], [[-0.0, 1e-300], [1e-300, 0.0]],
          [[-0.0, 5.0], [0.2, 0.0]], [[1.5, -2.0], [-0.5, 1.5]], [[3.0, 0.0], [1.0, -0.0]], [[-0.0, 0.0], [1.0, 2.0]]]:
    print(A, show(np.linalg.eigvals(np.array(A))))

print("eig of [[-0, c^2], [1, 0]]: values, and each vector up to sign")
for c in [1.0, 2.0, 0.5]:
    A = np.array([[-0.0, c * c], [1.0, 0.0]])
    w, v = np.linalg.eig(A)
    print(c, show(w), [show(v[:, j] * np.sign(v[0, j].real)) for j in range(2)])
