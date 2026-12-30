# is_invertible and is_singular of matrices whose determinant is a unit, a nonunit, or not known well enough
def show(l, f):
    try:
        print(l, "|", f())
    except Exception as e:
        print(l, "|", type(e).__name__)

R.<q> = PowerSeriesRing(QQ); Z = ZZ[['q']]; W.<w> = LaurentSeriesRing(ZZ)
print("-- the ring in which the entries meet")
for l, A in [("q, 1/q", matrix([[q, 1/q], [0, 1]])), ("2 over ZZ, q over QQ", matrix([[Z(2), q], [0, 1]])),
             ("2 over ZZ", matrix([[Z(2), Z.gen()], [0, 1]])), ("q", matrix([[q, q], [0, 1]])),
             ("2, 1/w over ZZ", matrix([[W(2), 1/w], [0, 1]]))]:
    show(l, lambda: (A.is_invertible(), A.transpose().is_invertible()))

print("-- nilpotent coefficients")
P.<a> = Zmod(4)[]; M = Zmod(12)['b, c']; b, c = M.gens(); S4 = Zmod(4)[['s']]; s = S4.gen()
for f in [1 + 2*a, 1 + a, 3 + 2*a + 2*a^5, 2 + a, 2*a, P(2), P(3), 1 + 6*b, 5 + 6*b*c, 1 + 4*b, 6*b, 1 + 2*s, 2 + s, 1 + s]:
    show(f, matrix([[f]]).is_invertible)
show("2 x 2", lambda: matrix([[1 + 2*a, a], [2, 1]]).is_invertible())

print("-- polynomials over power series")
Y.<y> = R[]
for f in [y, Y(q), Y(1 + q), 1 + q*y, Y(0), Y(2)]:
    show(f, matrix([[f]]).is_invertible)

print("-- series over real numbers")
T.<u> = PowerSeriesRing(RR); V.<v> = LaurentSeriesRing(RR)
for f in [T(0), u, u + O(u^2), 1 + u, 1 + O(u), v, V(0), 1/v + O(v)]:
    show(f, matrix([[f]]).is_invertible)

print("-- not known: sagebrush refuses")
I = PowerSeriesRing(RIF, 't'); K = Qp(5); L = LaurentSeriesRing(K, 'u')
for l, f in [("[0, 1]", I([RIF(0, 1)])), ("[1, 2]", I([RIF(1, 2)])), ("0", I(0)), ("O(5^3)", L([K(0, 3)])), ("5", L([K(5)])),
             ("O(5^3) + u", L([K(0, 3), 1])), ("1 + O(q^2)*y", 1 + Y([0, O(q^2)]))]:
    A = matrix([[f]])
    show(l, A.is_invertible); show(l, A.is_singular); show(l, A.rank)

print("-- rational numbers beside series over ZZ")
Z3 = Z[['t']]
for e in [2 + Z.gen(), 2 + w, 2 + Z.gen() + Z3.gen()]:
    J = matrix([[e, 0], [0, 1]]); C = matrix([[e], [0]])
    for c in [QQ(1), QQ(0), 1/2, 1, 0]:
        show((e, c.parent()), lambda: [(A.is_invertible(), A.transpose().is_invertible()) for A in [
            matrix([[e, c], [0, 1]]), matrix(2, 2, {(0, 0): e, (0, 1): c, (1, 1): 1}), matrix([vector([e, 0]), vector([c, 1])]), diagonal_matrix([e, 1 + 0*c]),
            C.augment(matrix(c.parent(), [[c], [1]])), J + matrix(c.parent(), [[0, c], [0, 0]]), matrix(c.parent(), [[0, c], [0, 0]]) - J, J*matrix(c.parent(), [[1, c], [0, 1]]),
            matrix([[e, 0, c], [0, 1, 0]])[:, :2], -matrix([[e, c], [0, 1]]), matrix([[e, c], [0, 1]])^2]])
        show("det", lambda: matrix([[e, c], [0, 1]]).det().parent()); show("scalars", lambda: [(J + c).is_invertible(), (J*c).is_invertible(), (c - J).is_invertible()])

print("-- interval and p-adic coefficients, long exponents")
for B in [RIF, Qp(5), Zmod(4)]:
    x, y = PolynomialRing(B, 'x,y').gens()
    for f in [x^0, x, 1 + x, 2 + 2*x*y, 1 + 2*x]:
        show("", lambda: (matrix([[f]]).is_invertible(), matrix([[f]]).is_singular()))
for B in [Zp(5), RIF]:
    t = B[['q']]['t'].gen()
    show("", lambda: [matrix([[f]]).is_invertible() for f in [t, t^0, 1 + t, 1 + 2*t]])
w = LaurentSeriesRing(QQ, 'w').gen(); show("", lambda: matrix([[w^(2^60)]]).is_invertible())

print("-- vectors over QQ beside series over ZZ")
for e in [2 + Z.gen(), 2 + LaurentSeriesRing(ZZ, 'w').gen(), 2 + Z3.gen()]:
    A = matrix([[e, 0], [0, 1]]); u = vector([e, 0])
    for c in [QQ(1), QQ(0), 1/2, 1]:
        v = vector(c.parent(), [1, 0]); o = c.parent()(1)
        show((e, c.parent()), lambda: [matrix([r, [0, 1]]).is_invertible() for r in [vector([e, c]), A*v, v*A, u + v, v + u, u - v, v - u, u*o, o*u, u/o, -vector([e, c]), sum([u, v]), vector(list(A*v)), matrix([[e, c], [0, 1]]).row(0), column_matrix([[e, c], [0, 1]]).column(0)]])
        show("rings", lambda: [(A*v).base_ring(), (v*A).base_ring(), (u*v).parent()])
s = vector(Z, [2 + Z.gen(), 0]); v = vector(QQ, [1, 0]); I2 = identity_matrix(QQ, 2)
show("in the free module", lambda: [matrix([r, [0, 1]]).is_invertible() for r in [s, s + v, v + s, s - v, v - s, s*QQ(1), QQ(1)*s, s*I2, I2*s, s + vector(QQ[['q']], [0, 1])]])

print("-- intervals beside series, inverses and solutions over the fractions")
for e in [2 + Z.gen(), 2 + LaurentSeriesRing(ZZ, 'w').gen(), 2 + Z.gen() + Z3.gen()]:
    show(e, lambda: [matrix([[e, c], [0, 1]]).is_invertible() for c in [RIF(1), RIF(0), AA(1), AA(0)]])
for e in [Z.gen(), Z3.gen(), QQ[['q']].gen(), GF(5)[['q']].gen(), QQ['x'][['q']].gen(), PowerSeriesRing(RR, 'q').gen(), Qp(5)[['q']].gen()]:
    A = matrix([[e, 0], [0, 1]]); v = vector([e, 0])
    for B in [matrix([[1, e], [0, 1]]), matrix([[1 + e, 0], [0, 1]]), matrix([[1 + e + e.parent()(0).add_bigoh(3), 0], [0, 1]])]:
        show(e, lambda: [X.is_invertible() for X in [A, B, B^-1*A, A*B^-1, B.inverse()*A, B^-2*A, B^-1 + A, B.solve_right(A), A/B, B.adjugate()]])
        show("vectors", lambda: [matrix([r, [0, 1]]).is_invertible() for r in [B^-1*v, v*B^-1, B.solve_right(v), B.solve_left(v)]])
A = matrix([[1 + Z.gen(), Z.gen()], [0, 1]])
show("powers", lambda: [A^-1 == A.inverse(), A^-1*A == 1, A^3 == A*A*A, A^-2*A^2 == 1, A^1 == A, A^0 == 1])

print("-- the inverse over SR")
a = SR.var('a'); q = SR[['q']].gen(); M = matrix([[1 + a*q + O(q^3), q^0], [0*q, q^0]]); N = M^-1
print(SR.is_field(), N[0, 0].parent())
for f in [lambda: N.det(), lambda: N.rank(), lambda: N^-1, lambda: N.is_invertible(), lambda: N.solve_right(vector([q, 1])), lambda: N*vector([q, 1]), lambda: N.adjugate(), lambda: N.trace(), lambda: N^2,
          lambda: (N*matrix([[q, 0], [0, 1]])).is_invertible(), lambda: matrix([[q, 0], [0, 1]]).is_invertible(), lambda: matrix([[q, 0], [0, 1]])^-1]:
    show("", f)
u = LaurentSeriesRing(SR, 'u').gen(); show("Laurent", lambda: [matrix([[u, 0], [0, a*u^0]]).is_invertible(), matrix([[u, a*u], [u, a*u]]).is_singular(), matrix([[u]]).is_invertible()])

print("-- entries and operands of two series rings: where they meet, 2 + q is a unit")
unit = lambda e: matrix([[e]]).is_invertible()
row = lambda v: matrix([v, [0, 1]]).is_invertible()
q = Z.gen(); A = matrix([[1 + q, 0], [0, 1]]); D = matrix([[0, 0], [0, 2 + q]]); s = vector(Z, [2 + q, 0]); u = vector([2 + q, 0]); y = A*vector(QQ, [1, 0])
show("vector(Z, ...) and A*v over QQ", lambda: [row(s + y), row(y + s), row(s - y), row(y - s), unit(s*y), unit(y*s), unit(s.dot_product(y))])
for Q in [QQ[['q']].gen(), LaurentSeriesRing(QQ, 'q').gen(), RR[['q']].gen(), QuadraticField(2, 'b')[['q']].gen(), AA[['q']].gen(), GF(5)[['q']].gen(), LaurentSeriesRing(ZZ, 'q').gen(), Z3.gen(), SR[['q']].gen()]:
    C = matrix([[1 + Q, 0], [0, 1]]); E = matrix([[1 + Q, 0], [0, 2 + q]]); k = vector([0, 1 + Q]); T = matrix([[Q, 0], [0, 0]])
    show(Q.parent(), lambda: [row(s + k), row(k + s), unit((s - k)[0]), unit((u + k)[0]), unit((k + u)[0]), unit(vector([1 + Q, 2 + q])[1]), row(u*C), row(C*u)] + ([row(s*(1 + Q))] if Q.parent().base_ring() is not SR else []))  # (over SR a TypeError)
    show("matrices", lambda: [unit(E[1, 1]), E[1:, 1:].is_invertible(), unit(E.row(1)[1]), E.transpose()[1:, 1:].is_invertible(), (C + D)[1:, 1:].is_invertible(), unit((D + T)[1, 1]), unit((T - D)[1, 1]), unit((C*D)[1, 1]),
         unit((D*C)[1, 1]), unit((-E)[1, 1]), unit(diagonal_matrix([2 + q, 1 + Q])[0, 0]), unit(column_matrix([[2 + q, 0], [0, 1 + Q]])[0, 0]), unit(matrix(2, 2, {(0, 0): 2 + q, (1, 1): 1 + Q})[0, 0]), unit(E.adjugate()[0, 0])])
for F in [QQ, RR, AA, QuadraticField(2, 'b'), RIF]:
    show(F, lambda: [unit(X[0, 0]) for X in [matrix([[2 + q, F(1)], [0, F(1)]]), matrix([[2 + q, F(1)], [0, F(1)]])[:1, :1], matrix([[2 + q, F(1)], [0, F(1)]]).transpose()]])
show("base rings", lambda: [(identity_matrix(QQ, 2)*u).base_ring(), (A*u).base_ring(), (s + y).base_ring(), (s*y).parent()])
I2 = identity_matrix(QQ, 2)
show("a matrix over QQ times a series over ZZ", lambda: [X.is_invertible() for X in [I2*(2 + q), (2 + q)*I2, I2*Z(2), I2 + (1 + q), I2*u[0], identity_matrix(ZZ, 2)*(2 + q)]])
