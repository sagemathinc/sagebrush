# QQ matrix and vector products at and past the engine route's thresholds (engine-bypass audit #1): the products,
# their parents, and the same products entry by entry with scalar arithmetic only
set_random_seed(0)
def rat(i, j, s):
    return QQ((i * 7 + j * 3 + s) % 23 - 11) / QQ((i + 2 * j + s) % 13 + 1)
def mat(R, n, m, s):
    return matrix(R, n, m, [rat(i, j, s) for i in range(n) for j in range(m)])
def by_entries(A, B):
    return matrix(QQ, A.nrows(), B.ncols(), [sum([A[i, k] * B[k, j] for k in range(A.ncols())], QQ(0)) for i in range(A.nrows()) for j in range(B.ncols())])
for (n, k, m) in [(2, 2, 2), (8, 8, 8), (8, 8, 9), (5, 11, 3), (16, 16, 16), (32, 32, 32), (1, 600, 1), (40, 1, 40), (0, 5, 3), (3, 0, 4)]:
    A, B = mat(QQ, n, k, 1), mat(QQ, k, m, 2)
    C = A * B
    print((n, k, m), C.parent(), C == by_entries(A, B), sum(C.list()), C[0, 0] if n and m else None)
    Z = mat(ZZ, n, k, 3) if False else matrix(ZZ, n, k, [(i * 5 + j) % 7 - 3 for i in range(n) for j in range(k)])
    print("ZZ*QQ", (Z * B).parent(), Z * B == by_entries(Z, B), "QQ*ZZ", (A * Z.transpose()).parent() if n == k else None)
for (n, k) in [(4, 4), (8, 8), (8, 9), (64, 64), (100, 3), (1, 65)]:
    A = mat(QQ, n, k, 4)
    v = vector(QQ, [rat(j, 1, 5) for j in range(k)])
    w = A * v
    print((n, k), w.parent(), w == vector(QQ, [sum([A[i, j] * v[j] for j in range(k)], QQ(0)) for i in range(n)]), sum(w))
    u = vector(ZZ, [(j % 5) - 2 for j in range(k)])
    print("QQ*ZZvec", (A * u).parent(), sum(A * u))
# integral results stay in QQ; zero and negative entries; large denominators
H = matrix(QQ, 24, 24, lambda i, j: 1 / (i + j + 1))
print((H * H).parent(), (H * H)[23, 23], (H * H.inverse()) == identity_matrix(QQ, 24))
