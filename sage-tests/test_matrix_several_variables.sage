# matrix, identity_matrix and zero_matrix over a polynomial ring in several
# variables, given as the first argument (#26806)
for K in [ZZ, QQ, GF(7)]:
    R.<x,y> = PolynomialRing(K)
    A = matrix(R, 2, 2, [x, y, 1, x*y])
    print(A); print(A.parent()); print(A.det(), A.trace(), A*A == A^2, A.transpose())
    print(matrix(R, [[x, 1], [2, y]]), matrix(R, 2, 3), matrix(R, 2, 2, 5), matrix(R, 2, [x, y, 1, 2]))
    print(identity_matrix(R, 2) * A == A, zero_matrix(R, 2, 3), matrix(R, 2, 2, lambda i, j: x^i*y^j))
    for f in [lambda: matrix(R, 2, 2, [x, y, 1]), lambda: matrix(R, [[x, y], [1]])]:
        try:
            print(f())
        except ValueError:
            print("ValueError")
