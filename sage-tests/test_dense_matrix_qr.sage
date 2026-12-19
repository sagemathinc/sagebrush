# Adapted from Computational Mathematics with SageMath (CC BY-SA 4.0).
# Sage 10.10, real double QR iteration, including the small residuals.
m = matrix(RDF, [[1,2,3,4],[1,0,2,6],[1,8,4,-2],[1,5,-10,-20]])
Aref = transpose(m)*m
A = copy(Aref)
for i in range(0,20):
    Q, R = A.QR()
    A = R*Q
    print(A.str(lambda x: RR(x).str(digits=8)))
print(matrix(RDF,[[1,2],[0,3]]).QR())
