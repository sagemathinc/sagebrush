# charpoly, minpoly and adjugate of real and complex matrices are those of the stored numbers, rounded once
for F in (RR, RDF, CC, CDF):
    print(1, matrix(F, [[1e10, 0], [0, 1]]).charpoly(), '|', matrix(F, [[1e8, 1], [1, 1e-8]]).charpoly(), '|', matrix(F, [[1e-16, 0], [0, 2/3]]).charpoly())
    print(2, matrix(F, [[1, 2, 3], [1e-17, 5, 6], [7, 8, 1e10]]).charpoly())
    print(3, matrix(F, [[1e-16, 0], [0, 1]]).charpoly().list(), matrix(F, [[2e-16, 0], [0, 1]]).charpoly().list())
print(4, matrix(RDF, [[1e200, 1], [1, 1e200]]).charpoly(), '|', matrix(RDF, [[1e-200, 0], [0, 1e-200]]).minpoly())
print(4, matrix(RR, [[2, 0, 0], [0, 2, 0], [0, 0, 5]]).minpoly(), '|', matrix(CC, [[1/3, 0], [0, 1/3]]).minpoly())
print(5, matrix(RR, [[1e8, 1], [1, 1e-8]]).adjugate().list(), matrix(RDF, 2, 2).adjugate().list())
# the exact polynomials and cofactors, over QQ and Q(I)
state = [2026]
def rand(n):
    state[0] = (state[0]*6364136223846793005 + 1442695040888963407) % 2^64
    return (state[0] >> 20) % n
def number(kind):
    k = rand(8) if kind else 1
    if k == 0: return QQ(0)
    if k < 3: return QQ(rand(19) - 9)
    if k == 3: return QQ(rand(100) - 50)/2^30
    if k == 4: return QQ(rand(100))/10^17
    if k == 5: return QQ(rand(100))*10^10
    if k == 6: return QQ(rand(2^40))/2^40
    return QQ(rand(199) - 99)/100*QQ(10)^(rand(81) - 40)
def exact(x):
    return QQ(x.exact_rational()) if hasattr(x, 'exact_rational') else QQ(float(x).as_integer_ratio()[0])/QQ(float(x).as_integer_ratio()[1])
K = QuadraticField(-1, 'i')
for F in (RR, RDF, RealField(100), RealField(24), RealField(53, rnd='RNDU'), CC, CDF, ComplexField(100)):
    G = {CC: RR, CDF: RDF, ComplexField(100): RealField(100)}.get(F, F); cx = G is not F; done = [0, 0, 0]; count = 20 if cx else 45
    for t in range(count):
        n = 1 + rand(4 if cx else 7 if t % 9 else 8); kind = t % 5
        a = [[number(kind) if j <= i or kind != 2 else QQ(0) for i in range(n)] for j in range(n)]
        b = [[number(kind) if cx and t % 3 else QQ(0) for i in range(n)] for j in range(n)]
        if kind == 3 and n > 1: a[-1], b[-1] = a[0], b[0]
        A = matrix(F, n, n, [F(G(x), G(y)) if cx else F(x) for r, s in zip(a, b) for x, y in zip(r, s)])
        E = matrix(K, n, n, [exact(x.real()) + exact(x.imag())*K.gen() for x in A.list()]) if cx else matrix(QQ, n, n, [exact(x) for x in A.list()])
        near = lambda c: F(*(G(u) for u in c.list())) if cx else F(c)
        done[0] += A.charpoly().list() == [near(c) for c in E.charpoly().list()]
        done[1] += A.minpoly().list() == [near(c) for c in E.minpoly().list()]
        done[2] += A.adjugate().list() == [near(c) for c in E.adjugate().list()]
    print(6, F, done == [count]*3, done)
