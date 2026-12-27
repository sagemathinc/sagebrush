# solve_right over inexact fields: the shortest solution over RDF and CDF, several right-hand sides at once,
# and consistent systems with rounded entries in any order of rows (last digits of doubles are not compared)
import itertools, random
def out(f):
    try: return str(f()).replace('\n', ';')
    except Exception as e: return type(e).__name__
def near(t):
    t = CC(t); r = [RDF(round(float(u), 9)) + RDF(0) for u in (t.real(), t.imag())]; return r[0] if not r[1] else tuple(r)
def digits(f):
    try: x = f()
    except Exception as e: return type(e).__name__
    return x.base_ring(), [near(t) for t in x.list()]

print(digits(lambda: matrix(RDF, [[1, 1]]).solve_right(vector(RDF, [2]))))
print(digits(lambda: matrix(RDF, [[1, 2, 3], [4, 5, 6]]).solve_right(vector(RDF, [7, 8]))))
systems = {'1x2': ([[1, 1]], [2]), '2x3': ([[1, 2, 3], [4, 5, 6]], [7, 8]), 'rank 1': ([[1, 1, 1], [2, 2, 2]], [3, 6]), 'zero column': ([[1, 0, 1]], [2]), 'zero side': ([[1, 1]], [0]), 'zero': ([[0, 0]], [0]),
  'tall': ([[1, 2], [3, 4], [5, 6]], [5, 11, 17]), 'tall of rank 1': ([[1, 1], [2, 2], [3, 3]], [2, 4, 6]), 'square': ([[2, 1], [1, 3]], [3, 4]), 'fractions': ([[1/2, 1/3, 1/5]], [1]), 'uneven': ([[1, 1000]], [1])}
R64 = RealField(64)
for n, (A, b) in systems.items():
    for F, G in ((RDF, RDF), (CDF, CDF), (RR, RR), (CC, CC), (R64, R64), (QQ, RDF), (RDF, QQ), (RDF, ZZ), (R64, RDF), (RDF, RR), (RDF, CDF), (CC, RDF)):
        if G is ZZ and n == 'fractions': continue
        k = len(b); B = matrix(G, k, 2, [t for x in b for t in (x, -3*x)])
        print(n, F, G, *digits(lambda: matrix(F, A).solve_right(vector(G, b))), *digits(lambda: matrix(F, A).solve_right(B)), *digits(lambda: matrix(F, A).transpose().solve_left(vector(G, b))))
print(digits(lambda: matrix(CDF, [[1, I]]).solve_right(vector(CDF, [2]))), digits(lambda: matrix(CDF, [[1, I], [2, 2*I]]).solve_right(vector(CDF, [2, 4]))), digits(lambda: matrix(RDF, [[1, 2]]).solve_right(vector(CDF, [I]))))
print([out(lambda: matrix(F, *A).solve_right(vector(F, b))) for F in (RDF, CDF, RR) for A, b in (((2, 0), [0, 0]), ((0, 2), []), ((0, 0), []))])

# Two right-hand sides at once: each as by itself
A = matrix(RR, [[5, 1], [1, 1/5], [0, 1]])
for e in (0, 20, 40, 43, 44, 60):
    B = matrix(RR, [[8/3, 0], [8/15, 0], [1, 2^e]]); print(e, out(lambda: A.solve_right(B)), out(lambda: A.solve_right(B.column(0))), out(lambda: A.solve_right(B.column(1))))
def terms(F, A, X): return matrix(F, A.nrows(), A.ncols(), [abs(t) for t in A.list()]) * matrix(F, X.nrows(), X.ncols(), [abs(t) for t in X.list()])
random.seed(int(11))
for F in (RR, CC, RealField(100)):
    good = 0
    for t in range(60):
        n = random.choice([1, 2, 3]); m = n + random.choice([1, 2]); k = random.choice([2, 3])
        Q = matrix(QQ, m, n, [random.choice([0, 1, 5, -2, 1/3, 7/5, 1/10]) for _ in range(m*n)]); X = matrix(QQ, n, k, [random.choice([0, 1, -3, 1/3, 8/15]) for _ in range(n*k)])
        X = X * diagonal_matrix(QQ, [2^random.choice([-60, -20, 0, 0, 20, 60]) for _ in range(k)])
        A = matrix(F, m, n, Q.list()); B = matrix(F, m, k, (Q*X).list()); Y = A.solve_right(B); T = terms(F, A, Y)
        good += all(abs(r) <= 1e-6*(abs(b) + s) for r, b, s in zip((A*Y - B).list(), B.list(), T.list()))
    print(F, good >= 50)

# A system whose right-hand side is rounded has a solution whatever the order of its rows
rows = [[0, 1], [1, 3], [1, 0]]; x = [0, 1/3]
for F in (RR, CC, RealField(100), RealField(20), RDF, CDF):
    for q in itertools.permutations(range(3)):
        A = matrix(F, [rows[i] for i in q]); w = A*vector(F, x); print(F, q, digits(lambda: A.solve_right(w)))
