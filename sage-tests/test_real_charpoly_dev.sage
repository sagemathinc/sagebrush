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
# what is decided from these polynomials is decided before rounding, though coefficients round to 0
t, h = RDF('1e-200'), 2^(-540)
for F in (RDF, CDF):
    for A in (matrix(F, [[t, 0, 0, 0], [0, 1, 1, 0], [0, -1, -1, 0], [0, 0, 0, -t]]), matrix(F, [[0, t], [t, 0]]), matrix(F, [[t, 0], [0, t]]), matrix(F, [[t, 1], [0, -t]]), matrix(F, [[0, t], [-t, 0]]), diagonal_matrix(F, [1, 1, h, -h]), matrix(F, [[t, t], [-t, -t]])):
        print(7, A.is_nilpotent(), '|', A.fcp(), '|', A.minpoly().degree())
# a negative number that rounds to 0 gives -0
def parts(x):
    return [float(y).hex() for y in ((x.real(), x.imag()) if hasattr(x, 'imag') else (x,))]
for F in (RDF, CDF):
    A = diagonal_matrix(F, [1, 1, h, -h])
    print(8, parts(A.adjugate()[0, 0]), parts(A.adjugate()[0, 1]), parts(A.charpoly()[0]), parts(A.minpoly()[0]), parts(A.minpoly()[1]))
print(8, parts(diagonal_matrix(CDF, [1, CDF(0, h), -h]).adjugate()[0, 0]), parts(diagonal_matrix(CDF, [CDF(h, 1), h]).charpoly()[0]))
for rnd in ('RNDN', 'RNDU', 'RNDD', 'RNDZ'):
    F = RealField(40, rnd=rnd); w = F(2)^(-2^61 - 5); A = diagonal_matrix(F, [1, w, -w]); B = diagonal_matrix(F, [w, 1, w])
    print(8, rnd, A.adjugate()[0, 0], (-w)*w, B.adjugate()[1, 1], w*w, A.charpoly()[1], A.minpoly()[1], B.charpoly()[0], A.is_nilpotent())
# against the exact numbers, zeros with their signs
from fractions import Fraction
def double(q):
    return float(Fraction(int(q.numerator()), int(q.denominator()))).hex()
done = [0]*4
for t in range(60):
    n, k = 2 + rand(4), rand(3)
    A = matrix(RDF, n, n, [RDF((rand(7) - 3)*2^(-rand([600, 1000, 400][k]))) for _ in range(n^2)])
    if t % 3 == 0: A[n - 1] = A[0]
    E = matrix(QQ, n, n, [exact(x) for x in A.list()]); f = E.charpoly()
    done[0] += [float(x).hex() for x in A.charpoly().list()] == [double(c) for c in f.list()]
    done[1] += [float(x).hex() for x in A.minpoly().list()] == [double(c) for c in E.minpoly().list()]
    done[2] += [float(x).hex() for x in A.adjugate().list()] == [double(c) for c in E.adjugate().list()]
    done[3] += A.is_nilpotent() == (f == f.parent().gen()^n)
print(9, done == [60]*4, done)
# powers of 2 very far apart
F = RealField(64); z = F(2)^(-(2^53)); C = ComplexField(64)
A = matrix(F, 9, 9, lambda i, j: z if (i, j) == (0, 1) else int(i == j))
print(10, A.minpoly(), matrix(F, 9, 9, lambda i, j: z if i == j else 1).minpoly(), diagonal_matrix(F, [z, z, 1]).minpoly().list())
print(10, matrix(C, 9, 9, lambda i, j: C(0, z) if (i, j) == (0, 1) else C(0, 1)*int(i == j)).minpoly())
print(10, matrix(F, 9, 9, lambda i, j: z if (i, j) == (0, 1) else (i*j) % 5 + int(i == j)).minpoly())
M = matrix(RealField(80), 10, 10, lambda i, j: RealField(80)(2)^(10^6) if i == j else i - j)
print(10, M.minpoly().list(), M.adjugate()[0, 0], M.adjugate()[0, 1])
M = matrix(F, 10, 10, lambda i, j: (z if (i + j) % 3 else 1/z) if j >= i else 0)
print(10, M.charpoly().list()[:3], M.adjugate()[0, 0], M.adjugate()[0, 9], M.is_nilpotent())
M = matrix(F, 9, 9, lambda i, j: F(3)^i*F(2)^((7^(i + 9*j)) % 2^50 - 2^49))
print(10, M.charpoly()[8], M.trace(), M.charpoly()[0] == (-1)^9*M.det(), M.adjugate().nrows())
# coefficients above all doubles
print(11, matrix(RDF, [[1e200, 0], [0, 2e200]]).fcp())
# against coefficients and cofactors from Python's integers and fractions (Faddeev and LeVerrier's recursion), rounded here
def fraction(x):
    q = exact(x)
    return Fraction(int(q.numerator()), int(q.denominator()))
def near(q, p):
    if q == 0: return q
    a, b = abs(q.numerator), q.denominator
    e = a.bit_length() - b.bit_length() - p
    if a*2**max(-e, 0) >= b*2**max(e, 0)*2**p: e += 1
    m, r = divmod(a*2**max(-e, 0), b*2**max(e, 0))
    if 2*r > b*2**max(e, 0) or 2*r == b*2**max(e, 0) and m % 2: m += 1
    return Fraction(m)*Fraction(2)**e*(1 if q > 0 else -1)
def exactly(A):
    n = int(A.nrows()); a = [[fraction(x) for x in r] for r in A.rows()]
    d = max(x.denominator for r in a for x in r)  # (a power of 2)
    a = [[int(x*d) for x in r] for r in a]
    M, cs = [[int(i == j) for j in range(n)] for i in range(n)], [int(1)]
    for k in range(1, n + 1):
        adj = M
        M = [[sum(x*M[l][j] for l, x in enumerate(r) if x) for j in range(n)] for r in a]
        cs.append(-sum(M[i][i] for i in range(n))//int(k))
        for i in range(n): M[i][i] += cs[-1]
    return [Fraction(c, d**k) for k, c in enumerate(cs)][::-1], [Fraction(x if n % 2 else -x, d**(n - 1)) for r in adj for x in r]
def agrees(A):
    cs, adj = exactly(A); p = int(A.base_ring().precision())
    return [[fraction(x) for x in A.charpoly().list()] == [near(c, p) for c in cs], [fraction(x) for x in A.adjugate().list()] == [near(c, p) for c in adj], sum(1 for i, c in enumerate(adj) if c and (i//int(A.nrows()) + i) % int(2))]
# exponents thousands apart, below and above 8 x 8; the last number counts cofactors of odd places that aren't 0
two = RR(2)
print(12, agrees(matrix(RR, 3, [3*two^5000, 1, two^(-4000), 5, 7*two^3000, two^(-6000)/3, two^2500, 1/3, 11*two^(-5000)])))
print(12, agrees(matrix(RR, 3, [two^20000, 1, 0, 1, two^(-20000)*(1 - two^(-40)), 0, 0, 0, 2])), matrix(RR, [[two^20000, 1], [1, two^(-20000)*(1 - two^(-40))]]).charpoly()[0] == -two^(-40))
print(12, agrees(matrix(RR, 4, 4, lambda i, j: (3*i - 2*j + 1)*two^(3000*((i*i + 2*j) % 5) - 6000))))
for n in (9, 10):
    print(12, n, agrees(matrix(RR, n, n, lambda i, j: (i + 2*j + 1)*two^(3000*((i + j) % 3) - 3000) if j in (i, i + 1) or (i, j) == (n - 1, 0) else 0)))
# a coefficient that the first pass, with the entries cut off, gets wrong
print(13, agrees(matrix(RR, 3, [two^1500, 1, 0, 1, two^(-1500)*(1 + two^(-40)), 0, 0, 0, 1])))
A = matrix(RDF, 9, 9, lambda i, j: {(0, 0): 2.0^300, (0, 1): 1, (1, 0): 1, (1, 1): 2.0^(-300)*(1 + 2.0^(-40))}.get((int(i), int(j)), int(i == j)))
print(13, [float(x) for x in A.charpoly().list()] == [float(near(c, 53)) for c in exactly(A)[0]], A.charpoly()[0], A.minpoly()[0], A.adjugate()[8, 8])
# above the largest double with either sign
A = diagonal_matrix(RDF, [1e200, -1e200, 1]); B = diagonal_matrix(CDF, [CDF(0, 1e200), CDF(1e200, 0), 1])
print(14, A.charpoly().list(), A.minpoly().list(), A.adjugate().list()); print(14, [float(x).hex() for x in (B.adjugate()[2, 2].imag(), B.charpoly()[0].imag())], diagonal_matrix(RDF, [1e200, 2e200]).charpoly().list())
# results that are subnormal doubles; 3*(1 - 2^(-60))/2 of the least one is rounded down
A = matrix(RDF, 3, [2.0^(-530)/3, 1.7*2.0^(-535), 2.0^(-540), -1.1*2.0^(-532), 1.3*2.0^(-534), 2.0^(-531), 2.0^(-538), 2.0^(-537)/7, 1.9])
cs, adj = exactly(A)
print(15, [float(x).hex() for x in A.charpoly().list()] == [float(c).hex() for c in cs], [float(x).hex() for x in A.adjugate().list()] == [float(c).hex() for c in adj], sum(1 for c in cs + adj if 0 < abs(c) < Fraction(2)**(-1022)), A.adjugate()[2, 2])
A = diagonal_matrix(RDF, [3*(1 + 2.0^(-30))*2.0^(-530), (1 - 2.0^(-30))*2.0^(-545), -1]); cs, adj = exactly(A)
print(15, [float(x).hex() for x in A.charpoly().list()] == [float(c).hex() for c in cs], [float(x).hex() for x in A.adjugate().list()] == [float(c).hex() for c in adj], A.charpoly()[0], A.minpoly()[0], A.adjugate()[2, 2])
