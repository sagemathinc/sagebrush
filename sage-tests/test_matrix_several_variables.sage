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
# one scalar, fractions among them (they can be called, and are no function of the place), and dicts
R.<x,y> = QQ[]; K = R.fraction_field(); S = QQ['x,y,z'].fraction_field()
def t(s):
    try:
        r = sage_eval(s, locals=globals()); print(s, '->', r.dimensions(), r.list(), r.base_ring() == r[0,0].parent())
    except Exception as e:
        print(s, '->', type(e).__name__)
for s in ["identity_matrix(K,2)", "matrix(K,2,2,x/y)", "matrix(K,2,x/y)", "matrix(K,2,3,1)", "matrix(K,2,3,0)", "matrix(K,2,3,x)", "zero_matrix(S,2,2)", "matrix(R,2,2,K(x))", "matrix(R,2,2,1/(y+1))", "matrix(2,2,x/y)", "matrix(2,x/y)", "matrix(QQ,2,2,x/y)", "matrix(QQ,2,K(1/2))", "matrix(K,2,2,lambda i,j: (x+i)/(y+j))", "matrix(R,2,2,{(1,1):1/y,(-1,-1):0},sparse=False)", "matrix(R,2,2,{(1,1):1/y,(-1,-1):0})", "matrix(R,2,2,{(-1,-1):0,(1,1):1/y},sparse=False)", "matrix(R,2,2,{(1,1):y,(-1,-1):0})", "matrix(R,2,2,{(1,1):y,(-1,-1):0},sparse=False)", "matrix(R,2,2,{(-3,1):y},sparse=False)"]:
    t(s)
