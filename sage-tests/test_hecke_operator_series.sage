# A cusp converted by diagonal_matrix, and a Hecke operator beside constants of nested polynomials, series and matrices (outputs from Sage 10.10)
def tried(f):
    try:
        return f()
    except (TypeError, ValueError, AttributeError, ArithmeticError):
        return 'refused'
c = Cusp(1/2)
print(diagonal_matrix(QQ, [c, 1]))
print(diagonal_matrix(QQ, [1, c]).det(), diagonal_matrix(QQ, [c]), diagonal_matrix(QQ, [c, 1]).base_ring(), diagonal_matrix(ZZ, [Cusp(3), 1]).list(), diagonal_matrix(GF(5), [c, 1]).list())
print([tried(lambda: diagonal_matrix(*a)) for a in [(QQ, [Cusp(oo), 1]), (ZZ, [c, 1]), ([c, 1],)]])
# a series and a polynomial take no cusp, by * or by /
rings = [ZZ[['q']], QQ[['q']], GF(5)[['q']], LaurentSeriesRing(ZZ, 'q'), LaurentSeriesRing(QQ, 'q'), ZZ['q'], QQ['q'], ZZ['q,r'], QQ['q,r']]
print([tried(lambda: R.gen()/c) for R in rings], [tried(lambda: R.gen()*c) for R in rings])
# x equals an operator over QQ when x is a constant, at every level of its ring
T = CuspForms(11).T(1); T5 = CuspForms(11, 2, base_ring=GF(5)).T(1)
Z = ZZ[['q']]; Q = QQ[['q']]; LZ = LaurentSeriesRing(ZZ, 'q'); LQ = LaurentSeriesRing(QQ, 'q'); q = Z.gen(); x = ZZ['x'].gen()
def both(T, xs):
    print([(T == a, a == T, T != a, a != T) for a in xs])
both(T, [Q['x'](1), Q['x,y'](1), LQ['x'](1), LQ['x,y'](1), LZ(1), LQ(1), QQ['x'][['t']](1), QQ['x']['y'](1), Z['x'](1), Z['x,y'](1), LZ['x'](1)])
both(T, [Q['x'](2), Q['x']([1, Q.gen()]), Q['x'](1 + Q.gen()), Q['x'].gen(), Q['x,y'].gen(0) + 1, Z['x'](1 + 5*q), Z['x,y'](1 + 5*q), 1 + 5*q, 1 + 5*LZ.gen(), 1 + 5*x])
both(T, [matrix([[a]]) for a in [Z(1), Q(1), LQ(1), ZZ['x'](1), QQ['x'](1)]])
both(T, [matrix([[a]]) for a in [1 + 5*q, Q.gen(), Q(2), 1 + 5*x]])
both(T, [matrix([[Q(a) for a in r] for r in m]) for m in [[[1, 0], [0, 1]], [[1, Q.gen()], [0, 1]], [[1, 0], [0, 2]]]])
# over GF(5) each coefficient goes to GF(5) first; no ring over QQ maps there
both(T5, [1 + 5*q, 1 + q, Z['x'](1 + 5*q), Z['x,y'](1), Z['x'](q), 1 + 5*x, matrix([[1 + 5*q]]), matrix([[Z(1)]]), matrix([[1 + 5*x]]), matrix([[1 + q]]), Zmod(25)['x'](1)])
both(T5, [Q['x'](1), Q['x,y'](1), LQ['x'](1), QQ['x'](1), matrix([[Q(1)]]), matrix([[QQ['x'](1)]])])
