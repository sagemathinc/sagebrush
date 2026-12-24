# Matrices of polynomials and of fractions times an inexact number: the entries' own products (a symbolic matrix takes
# the number into SR).
X, Y = ZZ['X,Y'].gens(); M = matrix([[X, 1], [Y^2, X + 2]])
q = QQ['t'].gen(); t = RR['t'].gen(); N = matrix([[1/q, 1]]); P = matrix([[t, 1]]); Q = matrix([[q, 1], [2, q^2]])
for c in [RR(1/2), RDF(1/2), CC(1, 1), CDF(1, 1), RealField(100)(1/2)]:
    print(M*c == c*M); print(M*c)
for c in [RR(1/2), RDF(1/2), RealField(100)(1/2)]:
    print(Q*c); print(c*Q)
for c in [RR(1/2), RDF(1/2)]:
    print((N*c)[0,1], (c*N)[0,1])
print(P*float(0.5), float(0.5)*P, P*RR(1/2), RR(1/2)*P)
var('z'); S = matrix([[z, 1]])
print(S*RDF(0.5), S*RR(0.5), S*float(0.5), matrix(SR, [[1, 2]])*RDF(0.5), matrix(SR, [[1, 2]])*float(0.25))
