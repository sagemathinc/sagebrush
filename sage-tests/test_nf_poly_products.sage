# vectors and matrices over a number field, RR or QQ times polynomials, order
# elements and vectors of them: the values as Sage 10.10
R.<x> = QQ[]; Z.<t> = ZZ[]; M2.<X,Y> = QQ[]
K.<a> = NumberField(polygen(QQ)^2 + 5); O = K.maximal_order(); r = QuadraticField(2, 'r').gen()
def show(*fs):
    for f in fs:
        try:
            print(f())
        except (TypeError, ArithmeticError) as e:
            print(type(e).__name__)
A = matrix([[a, 1], [2, 3]]); B = matrix([[r, 1], [2, 3]]); C = matrix([[a, 1/2], [2, O(a)]])
v = vector([x, 1]); w = vector([O(a), O(1)])
for M in (A, B, C):
    show(lambda: M*x, lambda: x*M, lambda: M*v, lambda: v*M, lambda: M*vector([x, 1, 2]))
show(lambda: A*w, lambda: w*A, lambda: C*w, lambda: w*C, lambda: B*w)
show(lambda: vector(QQ, [1/2, 2])*vector(Z, [t, 2]), lambda: vector(RR, [1.5, 2])*v, lambda: v*vector(RDF, [1.5, -2]), lambda: vector(RR, [1.5, 2]) + v, lambda: v - vector(RDF, [1.5, -2]), lambda: vector(QQ, [1/2, 2]) + vector(M2, [X, Y]))
show(lambda: vector(Z, [t, 2])*matrix(RR, [[1, 2], [3, 4]]), lambda: matrix(CDF, [[1, I], [3, 4]])*vector(R, [x, 1]), lambda: A*vector(R, [x, 1]))
show(lambda: v/matrix([[1, 2], [3, 4]]), lambda: vector(Z, [t, 2])/matrix([[1, 2], [3, 5]]), lambda: v/matrix(RDF, [[1, 2], [3, 4.5]]), lambda: vector(Z, [t, 2])/matrix(RR, [[1, 2], [3, 4.5]]))
