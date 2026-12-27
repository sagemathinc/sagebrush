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
