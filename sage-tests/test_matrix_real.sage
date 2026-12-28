# Determinant, inverse and solve_right over RealField(p) and ComplexField(p).
# "sage:" lines are printed by Sage 10.10 too.  Every other answer is
# compared with exact rational arithmetic on the stored entries: it is the
# exact answer, rounded once in the rounding mode of its field.
import random
rnd = random.Random(int(2026))
NaN = RR('NaN')
Qi = QuadraticField(-1, 'i')

def fails(f):
    try:
        f()
    except Exception as e:
        return type(e).__name__

def is_complex(F): return 'Complex' in str(F)

def exact(M):
    """The stored entries, over QQ or Q(i)."""
    if not is_complex(M.base_ring()):
        return matrix(QQ, M.nrows(), M.ncols(), [y.exact_rational() for y in M.list()])
    return matrix(Qi, M.nrows(), M.ncols(), [Qi([y.real().exact_rational(), y.imag().exact_rational()]) for y in M.list()])

def rounded(F, q):
    """q in QQ or Q(i), rounded once into F."""
    if not is_complex(F): return F(QQ(q))
    R = RealField(F.precision()); re, im = Qi(q).list()
    return F(R(re), R(im))

def same(F, xs, qs):
    return len(xs) == len(qs) and all(y == rounded(F, q) for y, q in zip(xs, qs))

def basic_solution(A, B):
    """The basic solution of the first independent rows, exactly: A[:, columns]^-1 on the pivots."""
    K, m, n = A.base_ring(), A.nrows(), A.ncols()
    rows, cols = A.transpose().pivots(), A.pivots()
    X = [[K(0)] * B.ncols() for _ in range(n)]
    if cols:
        S = matrix(K, len(rows), len(cols), [A[i, j] for i in rows for j in cols])
        Y = S.inverse() * matrix(K, len(rows), B.ncols(), [B[i, j] for i in rows for j in range(B.ncols())])
        for i, j in enumerate(cols):
            X[j] = [Y[i, k] for k in range(B.ncols())]
    return [y for r in X for y in r]

def unsolvable(A):
    """A right-hand side orthogonal to the columns of A."""
    v = A.transpose().right_kernel().basis()[0]
    return [x.conjugate() for x in v] if A.base_ring() is not QQ else list(v)

def check(M, B):
    """Which of det, inverse, solve_right (a matrix and a vector) are not the exact answer rounded."""
    F, A, bad = M.base_ring(), exact(M), []
    if M.is_square():
        d = A.det()
        if M.det() != rounded(F, d): bad.append("det")
        if d != 0:
            if not same(F, M.inverse().list(), A.inverse().list()): bad.append("inverse")
        elif fails(M.inverse) != "ZeroDivisionError": bad.append("singular")
    q = basic_solution(A, exact(B))
    if not same(F, M.solve_right(B, check=False).list(), q): bad.append("solve_right")
    if not same(F, list(M.solve_right(B.column(0), check=False)), q[::B.ncols()]): bad.append("vector")
    # (a system with an exact solution isn't refused, and one far from any is)
    if A * matrix(A.base_ring(), M.ncols(), B.ncols(), q) == exact(B) and not same(F, M.solve_right(B).list(), q): bad.append("checked")
    if M.nrows() > A.rank() and fails(lambda: M.solve_right(vector(F, unsolvable(A)))) != "ValueError": bad.append("not refused")
    return bad

def show(name, f):
    try:
        print("  sage: %s: %s" % (name, str(f()).replace("\n", "\n      ")))
    except Exception as e:
        print("  sage: %s: %s" % (name, type(e).__name__))

# ---- the inputs T60 to T77 of the specification
I_ = CC.gen()
inputs = [
    ('T60', ['det'], lambda: matrix(RealField(2),2,2,[2,1,1,3])),
    ('T61', ['det'], lambda: matrix(RealField(2),2,2,[1,2,3,1])),
    ('T62', ['det', 'inverse', 'solve'], lambda: matrix(RR,2,2,[1,2,2,4])),
    ('T63', ['det'], lambda: matrix(RR,2,2,[0.1,0.3,0.2,0.6])),
    ('T64', ['det', 'inverse', 'solve'], lambda: matrix(RR,2,2,[1e-20,1,1,1])),
    ('T65', ['det', 'inverse', 'solve'], lambda: matrix(RR,2,2,[1e-200,0,0,1e-200])),
    ('T66', [], lambda: matrix(RR,4,4,[1/(i+j+1) for i in range(4) for j in range(4)])),
    ('T67', [], lambda: matrix(RealField(200),6,6,[1/(i+j+1) for i in range(6) for j in range(6)])),
    ('T68', ['det', 'solve'], lambda: matrix(RealField(100),2,2,[0,-1,1,0])),
    ('T69', ['det', 'inverse', 'solve'], lambda: matrix(RealField(100),2,2,[3,1,0,3])),
    ('T70', ['det', 'inverse', 'solve'], lambda: matrix(RealField(53),3,3,[1,2,3,4,5,6,7,8,9])),
    ('T71', [], lambda: matrix(RealField(20),3,3,[1/10,2/10,3/10,4/10,5/10,6/10,7/10,8/10,9/10])),
    ('T72', ['det', 'inverse', 'solve'], lambda: matrix(RealField(53),4,3,[1,2,3,2,4,6,1,1,1,0,5,1])),
    ('T73', ['det', 'inverse', 'solve'], lambda: matrix(RealField(100),2,3,[1,2,3,4,5,6])),
    ('T74', ['det', 'inverse'], lambda: matrix(ComplexField(100),2,2,[1+I_,2,3,4])),
    ('T75', ['det', 'inverse', 'solve'], lambda: matrix(CC,2,2,[I_,1,-1,I_])),
    ('T76', ['det'], lambda: matrix(ComplexField(200),3,3,[I_,1/3,2,1,-I_,1/7,0,1,1+I_])),
    ('T77', ['det'], lambda: matrix(RR,2,2,[NaN,1,1,1])),
]
for name, agree, make in inputs:
    M = make(); m = M.nrows(); F = M.base_ring(); w = vector(F, range(1, m + 1))
    print("%s: %s x %s over %s" % (name, m, M.ncols(), F))
    if "det" in agree: show("det", M.det)
    if "inverse" in agree: show("inverse", M.inverse)
    if "solve" in agree: show("solve_right", lambda: M.solve_right(w, check=False))
    if name == "T77":
        print("  NaN:", M.det(), fails(M.inverse), fails(lambda: M.solve_right(w)))
    else:
        print("  wrong:", check(M, matrix(F, m, 2, [1, 0, 2, 1] + [i for i in range(3, 2*m - 1)])))

# ---- the matrices of 3.4 of the specification: exact answers, where Sage's differ
G2 = matrix(RR, 3, 3, [k/10 for k in range(1, 10)])
print("k/10:", G2.det(), check(G2, matrix(RR, 3, 1, [1, 2, 3])))
print("2 bits:", matrix(RealField(2), 2, 2, [2, 1, 1, 3]).inverse().list())
Z = RealField(100, rnd='RNDZ'); M = matrix(Z, 2, 2, [3, 1, 1, 3])
print("RNDZ:", M.inverse().list(), M.det())
print("no negative zero:", matrix(RR, 2, 2, [1, 0, 0, -1]).inverse().list())
print("infinity:", matrix(RR, 2, 2, [RR('inf'), 1, 1, 1]).det(), fails(matrix(RR, 2, 2, [RR('inf'), 1, 1, 1]).inverse))

# ---- systems without a solution: refused, or with check=False the first independent rows
A = matrix(RR, 4, 3, [1, 2, 3, 4, 5, 6, 7, 8, 10, 1, 1, 1])
print(fails(lambda: A.solve_right(vector(RR, [1, 0, 0, 7]))), A.solve_right(vector(RR, [1, 0, 0, 7]), check=False) == matrix(RR, 3, 3, A.list()[:9]).solve_right(vector(RR, [1, 0, 0])))
print("sage:", matrix(RR, 2, 2, [1, 1, 2, 2]).solve_right(vector(RR, [1, 5]), check=False))

# ---- the common field, and refusals
M, L = matrix(RealField(100), 2, 2, [1, 2, 3, 5]), matrix(ComplexField(30), 2, 2, [1, 2, 3, 5])
def field(M, w): return M.solve_right(w).base_ring()
print("sage:", [field(M, vector(F, [1, 2])) for F in (ZZ, QQ, RealField(200), RealField(20), RR, ComplexField(60), CC, RDF, CDF)])
print("sage:", [field(L, vector(F, [1, 2])) for F in (ZZ, RealField(20), RR, ComplexField(20), RDF, CDF)])
print("sage:", field(matrix(QQ, 2, 2, [1, 2, 3, 5]), vector(RealField(70), [1, 2])))
print("sage:", [fails(lambda: M.solve_right(w)) for w in (vector(RR, [1]), [1, 2], (1, 2), None, 5, vector(GF(5), [1, 2]))])
print("sage:", matrix(RR, 2, 2, [1, 2, 3, 4]).solve_right(matrix(RR, 2, 0)).dimensions(), matrix(RR, 0, 0).det(), matrix(RR, 0, 0).inverse().dimensions())
print("sage:", fails(matrix(RR, 2, 3).det), fails(matrix(RR, 2, 3).inverse), matrix(RR, 2, 3).solve_right(vector(RR, [0, 0])))
print("sage:", matrix(RR, 2, 2, [1, 2, 3, 4]).inverse().is_immutable(), ~matrix(RR, 1, 1, [4]), matrix(RR, 2, 2, [2, 0, 0, 1])^-2)

# ---- random matrices; sizes over 8 go through interval elimination
def entry(F, kind):
    p = F.precision()
    def real():
        if kind == "small": return QQ(rnd.randint(-3, 3))
        s = QQ(rnd.getrandbits(p) - 2^(p - 1)) / 2^p
        return s * 2^rnd.randint(-60, 60) if kind == "wide" else s
    if not is_complex(F): return F(real())
    R = RealField(p); return F(R(real()), R(real()))

fields = [RealField(2), RealField(10), RR, RealField(100), RealField(300), RealField(40, rnd='RNDU'), RealField(40, rnd='RNDD'),
          RealField(40, rnd='RNDZ'), CC, ComplexField(2), ComplexField(100)]
for F in fields:
    bad, count = [], 0
    for kind in ("small", "random", "wide"):
        for m, n in ((1, 1), (2, 2), (3, 3), (4, 4), (5, 5), (3, 5), (5, 3), (2, 6)) + (((11, 11),) if kind != "small" or not is_complex(F) else ()):
            M = matrix(F, m, n, [entry(F, kind) for _ in range(m * n)]); B = matrix(F, m, 2, [entry(F, kind) for _ in range(2 * m)])
            bad += check(M, B); count += 1
    # of rank 2, with exact products
    P = matrix(F, 4, 2, [rnd.randint(-1, 1) for _ in range(8)]) * matrix(F, 2, 4, [rnd.randint(-1, 1) for _ in range(8)])
    bad += check(P, matrix(F, 4, 2, [entry(F, "small") for _ in range(8)]))
    print(F, "matrices:", count + 1, "wrong:", bad)

# ---- eigenvalues: correctly rounded, by the sign of the characteristic polynomial
def eigenvalues_wrong(M):
    f = exact(M).charpoly(); C = M.eigenvalues(); bad = 0
    for z in C:
        if z.imag() == 0:
            q = z.real().exact_rational()
            if f(q) == 0: continue
            h = abs(q) * QQ(2)^(-z.prec())  # (at least half an ulp)
            if f(q - h) * f(q + h) > 0: bad += 1
    return bad, len(C) == M.nrows()
for F in (RealField(2), RealField(20), RR, RealField(100)):
    print("eigenvalues over", F, [eigenvalues_wrong(matrix(F, n, n, [entry(F, "random") for _ in range(n * n)])) for n in (1, 2, 3, 6, 10)])
S = matrix(RR, 4, 4, [0, 3, 0, 0, -3, 0, 0, 0, 0, 0, 0, 1/3, 0, 0, -1/3, 0])
print("exactly imaginary:", S.eigenvalues())
print("a tie:", matrix(RR, 2, 2, [1, 2^-64, 2^-64, 1]).eigenvalues(), matrix(RealField(64), 2, 2, [1 + 2^-63, 2^-64, 2^-64, 1 + 2^-63]).eigenvalues())
print("repeated:", matrix(RR, 3, 3, [2, 1, 0, 0, 2, 0, 0, 0, 5]).eigenvalues(), fails(matrix(RR, 3, 3, [2, 0, 0, 0, 2, 0, 0, 0, 5]).eigenvectors_right))
print("tiny entries:", matrix(RR, 2, 2, [1, 1e-200, 0, 2]).eigenvectors_right())

# ---- fields of the right-hand side
def told(name, f):
    try: r = f()
    except Exception as e: r = type(e).__name__
    print("%s: %s" % (name, str(r).replace("\n", " / ")))
C5 = CyclotomicField(5); K2 = QuadraticField(2, 'a')
told("sage: over Q(I)", lambda: (matrix(RR, 1, 1, [1]).solve_right(vector(Qi, [Qi.gen()])), matrix(RealField(100), 1, 1, [4]).solve_right(vector(Qi, [Qi.gen()]))))
told("sage: over Q(z5)", lambda: (matrix(RR, 1, 1, [1]).solve_right(vector(C5, [C5.gen()])), matrix(RR, 1, 1, [1]).solve_right(matrix(C5, 1, 2, [C5.gen(), 1]))))
told("sage: over Q(sqrt(2))", lambda: matrix(RealField(30), 1, 1, [1]).solve_right(vector(K2, [K2.gen()])))
told("sage: no embedding", lambda: matrix(RR, 1, 1, [1]).solve_right(vector(NumberField(polygen(QQ)^2 - 2, 'b'), [polygen(QQ).parent()(0)])))

# ---- no unknowns
told("sage: size", lambda: matrix(RR, 0, 900).solve_right(matrix(RR, 0, 900)).dimensions())
told("sage: 0 = 0", lambda: (matrix(RR, 2, 0).solve_right(vector(RR, [0, 0])), matrix(RR, 2, 0).solve_right(vector(RR, [1, 0]), check=False)))
told("1 = 0", lambda: matrix(RR, 2, 0).solve_right(vector(RR, [1, 0])))
told("a column 1 = 0", lambda: matrix(CC, 2, 0).solve_right(matrix(CC, 2, 2, [0, 1, 0, 0])))

# ---- infinities
for r in ([oo,1,1,1], [1,1,1,oo], [-oo,1,1,1], [1,oo,1,1], [oo,oo,1,1], [oo,1,1,0], [oo,1,1,oo], [NaN,1,1,1]):
    told("sage: det %s" % r, lambda: [matrix(F, 2, 2, r).det() for F in (RR, RealField(100))])

# ---- the real eigenmatrix has the rounding mode of its field, eigenvalues are rounded to nearest
for m in ('RNDN', 'RNDU', 'RNDD', 'RNDZ'):
    F = RealField(8, rnd=m); D, P = matrix(F, 2, 2, [0, 1, 2, 0]).eigenmatrix_right(); w = RealField(100)(2).sqrt()
    print("eigenmatrix,", m, [t.exact_rational() for t in D.diagonal()] == [F(t).exact_rational() for t in (-w, w)], D.base_ring() is F, P.base_ring() is F)
print("eigenvalues, two modes:", *[matrix(RealField(60, rnd=m), 2, 2, [1, 1, 1, 0]).eigenvalues() for m in ('RNDD', 'RNDU')])

# ---- exponents far apart
R = RealField(64); d, e = R(2)^(2^53 - 1), R(2)^(-(2^53 - 2)); v = matrix(R, 2, 2, [1, d, d, d]).solve_right(vector(R, [e, e]))
print("exponents beyond 2^53:", v[0] == 0, v[1] == R(2)^(-(2^54 - 3)))
# (the exact inverse of [[1, 3], [2^k, 5]] is [[5, -3], [-2^k, 1]]/(5 - 3 2^k))
for F in (RealField(64), ComplexField(64)):
    for k in (100000, 300000, 10^12):
        t = R(2)^k; M = matrix(F, 2, 2, [1, 3, t, 5]); B = M.inverse()
        print("2^%d:" % k, B[0, 0] == F(R(-5)/3/t), B[0, 1] == F(1/t), B[1, 0] == F(R(1)/3), B[1, 1] == F(R(-1)/3/t), M.det() == -3*t,
              M.solve_right(vector(F, [3, 5])).list() == [0, 1])

# ---- entries of very different sizes, of size 2^(-6(i + j)); the least eigenvalues are checked by their sum and product
rnd = random.Random(int(5)); A = matrix(RR, 20, 20, [RR(rnd.random()) * RR(2)^(-6*(i + j)) for i in range(20) for j in range(20)])
C = ComplexField(64); z = A.eigenvalues(); p = prod(z) / C(exact(A).det())
print("graded:", len(z), abs(sum(z) - C(exact(A).trace())) < 2^-55, abs(p - 1) < 2^-55)
