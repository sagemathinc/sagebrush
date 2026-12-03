# Sage mode's int/Integer boundary (design/integer.md section 3, lib/_int_boundary.py): each result has
# Sage's type, a Python int where Sage gives one and an Integer otherwise; and a Python int keeps Python's
# semantics (int(7)/int(2) is a float).
def k(v):
    return type(v).__name__
M = matrix(ZZ, [[1, 2, 3], [4, 5, 6]])
print('ZZ matrix', k(M.nrows()), k(M.ncols()), [k(v) for v in M.dimensions()], [k(v) for v in M.pivots()], k(M.rank()))
print('det', k(matrix(ZZ, [[1, 2], [3, 4]]).det()), k(matrix(QQ, [[1, 2], [3, 4]]).det()))
print('ratio', M.nrows() / M.ncols(), M.rank() / 2, int(7) / int(2), 7 / 2)
for F in [GF(2), GF(3), GF(4), GF(101)]:
    A = matrix(F, [[1, 0], [0, 1]])
    print(F, k(A.rank()), k(A.nrows()))
R.<t> = PowerSeriesRing(QQ); L.<u> = LaurentSeriesRing(QQ)
print('valuation', k((t^2 + O(t^5)).valuation()), k((u^-1 + u).valuation()), k(ZZ(12).valuation(2)), k(QQ(3/4).valuation(2)))
print('prod', k(prod([2, 3])), k(prod([int(2), int(3)])), k(prod([])), k(prod(range(1, 4))), k(prod(int(i) for i in [2, 3])), k(prod(i for i in [2, 3])))
print('sum', k(sum([2, 3])), k(sum([int(2), int(3)])), k(sum(range(3))), k(sum([])), k(sum(int(i) for i in [2])), k(sum(i for i in [2])))
print('Integer', k(ZZ(10).nbits()), k(ZZ(10).ndigits()), k(ZZ(5).kronecker(3)), k(legendre_symbol(2, 7)), [k(v) for v in ZZ(12).digits()])
print('factor', [(k(p), k(e)) for p, e in factor(360)])
x = polygen(QQ)
f = 3*x^4 + x
print('poly', k(f.degree()), [k(v) for v in f.exponents()], [k(v) for v in f.dict()], [k(v) for v in f.coefficients()])
print('QQ', k(QQ(3/4).numerator()), k(QQ(3/4).denominator()), k(QQ(7/2).floor()), k(QQ(7/2).ceil()), k(round(QQ(7/2))))
print('parents', parent(1), parent(int(1)), k(1), k(int(1)), k(ZZ(int(1))), k(Integer(int(5))))
print('lists', [k(v) for v in list(range(3))], [k(v) for v in srange(3)], [k(v) for v in prime_range(10)], [k(v) for v in divisors(12)])
print('nf', k(QuadraticField(-1).number_of_roots_of_unity()), k(CyclotomicField(5).number_of_roots_of_unity()), k(QuadraticField(-1).degree()))
# (no product with an A to G type here: Sage's type for those depends on the Cartan types the session made before)
print('cartan', [k(CartanType(ct).rank()) for ct in [[['G', 2], ['F', 4]], ['A', 3], ['B', 2], ['E', 6], ['F', 4], ['G', 2], ['A', 2, 1], ['G', 2, 1]]])
for F in [GF(2), GF(3), GF(4)]:
    C = LinearCode(matrix(F, [[1, 0, 1, 1], [0, 1, 1, F.gen()]]))
    print('code', F, k(C.dimension()), k(C.length()), k(C.dual_code().dimension()))
# (a fresh code for each: Sage caches a code's decoders by equal arguments, so (int(1), int(2)) would get (1, 2)'s)
print('interval', [[k(t) for t in LinearCode(matrix(GF(2), [[1, 0, 0, 1, 1], [0, 1, 0, 1, 0], [0, 0, 1, 0, 1]])).decoder("InformationSet", w).decoding_interval()] for w in [1, int(2), (1, 2), (int(1), 2), (int(1), int(2))]])
S = sandpiles.Diamond()
print('sandpile', sorted({k(v) for v in SandpileConfig(S, {1: 1, 2: 0, 3: 2}).fire_vertex(1)}), sorted({k(v) for v in SandpileConfig(S, {int(1): 1, int(2): 0, int(3): 2}).fire_vertex(int(1))}), sorted({k(v) for v in SandpileConfig(S, [1, 0, 2])}))
G = Graph({1: [2], 2: [3, 4], 4: [5]})
print('path', [k(v) for v in G.shortest_path(1, 5)], [k(v) for v in graphs.PathGraph(4).shortest_path(0, 3)], [k(v) for v in G.shortest_path(int(1), int(5))])
