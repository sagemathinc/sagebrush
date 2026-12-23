# Adapted from Computational Mathematics with SageMath (CC BY-SA 4.0).
# Sage 10.10, real double QR iteration. Entries are printed to 1e-6
# absolute: the residuals below that are rounding noise that differs
# between LAPACK builds (Sage itself prints different ones on different
# machines), so they print as 0.
m = matrix(RDF, [[1,2,3,4],[1,0,2,6],[1,8,4,-2],[1,5,-10,-20]])
Aref = transpose(m)*m
A = copy(Aref)
for i in range(0,20):
    Q, R = A.QR()
    print((Q*R - A).norm() < 1e-12*A.norm(), (Q.transpose()*Q - 1).norm() < 1e-14,
          all(R[i,j] == 0 for i in range(4) for j in range(i)))
    A = R*Q
    print(A.str(lambda x: RR(round(x, 6) + 0.0).str(digits=8)))
B = matrix(RDF,[[1,2],[0,3]])
Q, R = B.QR()
print(Q, R, Q*R == B, sep="\n")
print(matrix(RDF,[[2]]) * matrix(RDF,[[3]]), RR(0).str(digits=8))

# A subnormal column still has a finite unit Householder vector.
Q, R = matrix(RDF,[[1e-310],[1e-310]]).QR()
print((Q*R).list())
