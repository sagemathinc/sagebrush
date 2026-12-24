# Matrices of polynomials and of fractions times an inexact number: the entries' own products (a symbolic matrix takes
# the number into SR).
X, Y = ZZ['X,Y'].gens(); M = matrix([[X, 1], [Y^2, X + 2]])
q = QQ['t'].gen(); t = RR['t'].gen(); N = matrix([[1/q, 1]]); P = matrix([[t, 1]]); Q = matrix([[q, 1], [2, q^2]])
for c in [RR(1/2), RDF(1/2), CC(1, 1), CDF(1, 1), RealField(100)(1/2)]:
    print(M*c == c*M); print(M*c)
for c in [RR(1/2), RDF(1/2), RealField(100)(1/2)]:
    print(Q*c); print(c*Q)
print(P*float(0.5), float(0.5)*P, P*RR(1/2), RR(1/2)*P)
var('z'); S = matrix([[z, 1]])
print(S*RDF(0.5), S*RR(0.5), S*float(0.5), matrix(SR, [[1, 2]])*RDF(0.5), matrix(SR, [[1, 2]])*float(0.25))
# the same over power and Laurent series and quotient rings, and what comes of the product (sums of its entries)
k = PowerSeriesRing(QQ, 'k').gen(); w = LaurentSeriesRing(QQ, 'w').gen(); a = QQ['t'].quotient(q^2 + 1, 'a').gen()
for e in [k, w, 1/w]:
    A = matrix([[e, 1], [2, e]])
    for c in [RR(1/2), RDF(1/2), CC(1, 1), CDF(1, 1), float(0.5), complex(1, 1)]:
        B = A*c
        print(B == c*A, B[0,0] == c*e, B[0,1] == c, B.det() == c^2*(e^2 - 2), B.trace() == 2*c*e, (B*A)[0,0] == c*e^2 + 2*c, B[1,0])
print(matrix([[a, 1]])*RDF(1/2) == matrix([[a/2, 1/2]]))
F = matrix(2, 2, [1/q, 1, q/(q + 1), 2])
for c in [RR(1/2), RDF(1/2), RR(0)]:
    B = F*c
    print(bool(B.det() == c^2*F.det()), bool((c*F).trace() == c*F.trace()), bool((B*F)[0,0] == c*(F*F)[0,0]), bool((B*vector([1/q, 1]))[0] == c*(1/q^2 + 1)))
print(matrix([[q, 0]])*RR(0), (F/RR(2)).det() == F.det()/4)
