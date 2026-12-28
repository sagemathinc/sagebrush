# D = U*A*V with U and V invertible over ZZ: the transformations themselves aren't unique
import random
random.seed(int(5))
def ok(A):
    D, U, V = A.smith_form()
    d = [D[i, i] for i in range(min(D.dimensions()))]
    return (U*A*V == D and abs(U.det()) == 1 and abs(V.det()) == 1 and all(x >= 0 for x in d)
            and all((b == 0 if a == 0 else b % a == 0) for a, b in zip(d, d[1:]))
            and all(D[i, j] == 0 for i in range(D.nrows()) for j in range(D.ncols()) if i != j))
for m, n in ((1, 1), (2, 2), (2, 3), (3, 2), (4, 4), (5, 3), (3, 6), (6, 6)):
    print(m, n, all(ok(matrix(ZZ, m, n, [random.randint(int(-9), int(9)) for _ in range(m*n)])) for _ in range(10)),
          ok(matrix(ZZ, m, n, [random.randint(int(-10^20), int(10^20)) for _ in range(m*n)])), ok(zero_matrix(ZZ, m, n)))
A = matrix(ZZ, [[1, 2, 3], [4, 5, 6], [7, 8, 9]]); print(ok(A), ok(A.stack(A)), ok(A.augment(2*A)))
