# == between matrices and vectors over different rings of polynomials and
# their fractions: the images in the ring where the two meet.
R.<x,y> = QQ[]
X = ZZ['x'].gen(); F = ZZ['x'].fraction_field(); q = QQ['x'].gen()
g = GF(7)['x'].gen(); u, v = GF(7)['x,y'].gens(); h = GF(5)['x'].gen()
K.<s> = QuadraticField(2)
k = K['x'].gen()
P = {'ZZ[x]': X, 'QQ[x]': q, 'Frac ZZ[x]': F(X), 'QQ[x,y]': x, 'y': y, 'QQ[y,z]': QQ['y,z'].gen(0),
     'Frac QQ[x,y]': R.fraction_field()(x), 'GF(7)[x]': g, 'GF(7)[x,y]': u, 'Frac GF(7)[x]': g/1, 'GF(5)[x]': h,
     'GF(5)[x,y]': GF(5)['x,y'].gen(0), 'GF(7)[u]': GF(7)['u'].gen(), 'K[x]': k, 'RDF[x]': RDF['x'].gen(),
     'QQbar[x]': QQbar['x'].gen(), 'Z/14[x]': Zmod(14)['x'].gen(), 'QQ[y,x]': QQ['y,x'].gen(1), 'QQ[x,z]': QQ['x,z'].gen(0)}
N = list(P)
print(N)
for a in N:
    M = matrix([[P[a], 1]]); w = vector([P[a], 1])
    r = [M == matrix([[P[b], 1]]) for b in N]
    assert r == [not M != matrix([[P[b], 1]]) for b in N] == [w == vector([P[b], 1]) for b in N]
    print(''.join('=' if e else '.' for e in r), a)
S = matrix([[SR.var('x'), 1]])
print([(S == matrix([[P[a], 1]]), matrix([[P[a], 1]]) == S) for a in N if a not in ('K[x]', 'RDF[x]', 'QQbar[x]')])
# unequal entries stay unequal, and coefficients are compared in the common ring
print([matrix([[X, 8]]) == matrix([[g, 1]]), matrix([[X, 2]]) == matrix([[g, 1]]), matrix([[X, 7*X]]) == matrix([[u, 0]]), matrix([[X, X]]) == matrix([[u, v]])])
print([matrix([[1/F(X), 1]]) == matrix([[1/g, 1]]), matrix([[F(X)/(7*X + 1), 1]]) == matrix([[g, 1]]), matrix([[F(X)/(7*X + 1), 1]]) == matrix([[x, 1]])])
print([matrix([[(1 + F(X))/(2 + F(X)), 1]]) == matrix([[(1 + x)/(2 + x), 1]]), matrix([[(1 + x)/(2 + x), 1]]) == matrix([[(1 + q)/(3 + q), 1]])])
print([matrix(GF(7), [[1, 2]]) == matrix([[ZZ['x'](8), ZZ['x'](9)]]), matrix(GF(7), [[1, 2]]) == matrix([[x^0, 2*x^0]])])
print([matrix([[X, 0], [0, X]]) == b for b in (u, g, x, y, k, SR.var('x'), 1)])
print([matrix([[s*k, 1]]) == matrix([[x, 1]]), matrix([[QQ['x'](1/2), 1]]) == matrix([[RDF['x'](0.5), 1]])])
# several variables meet when the two lists interleave in one way
L = ['x,y', 'y,x', 'y,z', 'x,z', 'z,w', 'x,y,z', 'x,w,y', 'w']
for A in L:
    print(''.join('=' if matrix([[QQ[A](1), QQ[A](2)]]) == matrix([[QQ[B](1), QQ[B](2)]]) else '.' for B in L), A)
