# Eigenvalues, eigenvectors and diagonalization: the 77 inputs of the
# specification (package 3), each with its checks.
#
# "T<k>" lines and the answers under them are printed by Sage 10.10 too, the
# "check" lines are ours.  Over number fields and over GF(p^k), p^k > 2, the
# order of the eigenvalues is our own (test at the end); there the answers are
# printed as a sorted set, each eigenvalue with its multiplicity and vectors.
R.<x> = QQ[]
NaN = RR('NaN')

def companion_matrix(f):
    c = f.list(); n = len(c) - 1
    return matrix(QQ, n, n, [-c[i] if j == n - 1 else int(i == j + 1) for i in range(n) for j in range(n)])

def bd(*fs):
    return block_diagonal_matrix([companion_matrix(f) for f in fs], subdivide=False)

K2 = QuadraticField(2, 'a'); Ki = QuadraticField(-1, 'i1'); C3 = CyclotomicField(3); C5 = CyclotomicField(5)
N = NumberField(x^2 - 2, 'b'); F3 = NumberField(x^3 - 2, 'c'); F4 = GF(4, 'u'); F9 = GF(9, 'v'); FB = GF(3^12, 't')
a = K2.gen(); i1 = Ki.gen(); z5 = C5.gen(); b = N.gen(); c = F3.gen(); v = F9.gen(); t = FB.gen()
CI = CC.gen()

def show(name, f):
    try:
        print("  %s: %s" % (name, str(f()).replace("\n", "\n      ")))
    except Exception as e:
        print("  %s: %s" % (name, type(e).__name__))

def fails(f):
    try:
        f()
    except Exception as e:
        return type(e).__name__

def as_set(pairs):
    return sorted(str((l, e, [list(w) for w in vs])) for l, vs, e in pairs)

def is_echelon(rows):
    """Reduced row echelon form without zero rows."""
    last, lead = -1, []
    for r in rows:
        j = next((j for j, y in enumerate(r) if y != 0), None)
        if j is None or j <= last or r[j] != 1:
            return False
        last = j; lead.append(j)
    return all(r[j] == int(i == k) for i, r in enumerate(rows) for k, j in enumerate(lead))

def into(K, y):
    """y in K; for K = QQbar and a field without embedding, by b = 2^(1/2), c = 2^(1/3)."""
    if K is QQbar and y.parent() in (N, F3):
        d = y.parent().degree(); s = QQbar(2)^(1/d)
        return sum((QQbar(k) * s^i for i, k in enumerate(y.list())), QQbar(0))
    return K(y)

def times(M, w, left, K):
    n = M.nrows()
    return [sum((into(K, M[j, i] if left else M[i, j]) * w[j] for j in range(n)), K(0)) for i in range(n)]

def exact_checks(M):
    """Section 5 for exact fields: the list of the checks that fail."""
    bad = []
    def want(what, ok):
        if not ok: bad.append(what)
    K = M.base_ring(); n = M.nrows(); F = QQ if K is ZZ else K
    chi = M.change_ring(F).charpoly(); fs = [(g, e) for g, e in chi.factor()] if n else []
    split = sum(g.degree() * e for g, e in fs if g.degree() == 1)
    finite = K.characteristic() != 0
    both = {}
    for side in ("left", "right"):
        f = getattr(M, "eigenvectors_" + side)
        for extend in (False, True):
            if extend and split < n and (finite or fails(M.eigenvalues) == "ValueError"):
                want("refusal " + side, fails(f) in ("NotImplementedError", "ValueError")); continue
            ps = f(extend=extend); both[side, extend] = ps
            want("multiplicities " + side, sum(e for _, _, e in ps) == (n if extend else split))
            for l, vs, e in ps:
                P = l.parent()
                want("basis " + side, 1 <= len(vs) <= e and is_echelon([list(w) for w in vs]))
                want("A v = l v " + side, all(all(p == l * q for p, q in zip(times(M, w, side == "left", P), w)) for w in vs))
    for extend in (False, True):
        if ("left", extend) in both:
            l, r = both["left", extend], both["right", extend]
            want("left against right", [(p[0], len(p[1]), p[2]) for p in l] == [(p[0], len(p[1]), p[2]) for p in r])
            if finite and extend: continue
            ev = M.eigenvalues(extend=extend)
            want("eigenvalues", list(ev) == [p[0] for p in r for _ in range(p[2])] if not finite else
                 sorted(map(str, ev)) == sorted(str(p[0]) for p in r for _ in range(p[2])))
            if not extend and n:
                X = chi.parent().gen(); q = chi // prod([(X - F(p[0]) if F is not QQ else X - QQ(p[0])) for p in r for _ in range(p[2])], chi.parent()(1))
                want("quotient without a root", all(g.degree() > 1 for g, _ in q.factor()))
            if extend and n and not finite:
                want("roots", all(sum((into(p[0].parent(), k) * p[0]^i for i, k in enumerate(chi.list())), p[0].parent()(0)) == 0 for p in r))
                C = ComplexField(400); E = RealField(400)(2)^-300
                s = [C(into(QQbar, z)) for z in ev]; big = 1 + max(abs(z) for z in s)
                want("trace", abs(sum(s) - C(into(QQbar, F(M.trace())))) < big * E)
                want("determinant", abs(prod(s) - C(into(QQbar, F(M.det())))) < big^n * E)
    if K is not ZZ:
        d = M.is_diagonalizable()
        want("is_diagonalizable", d == (split == n and sum(len(p[1]) for p in both["right", False]) == n))
        want("agreement", d == (fails(M.diagonalization) is None))
        if d and n:
            D, P = M.diagonalization()
            want("A P = P D", M * P == P * D and P.det() != 0 and all(D[i, j] == 0 for i in range(n) for j in range(n) if i != j))
            want("order of D", D.diagonal() == [p[0] for p in both["right", False] for _ in range(p[2])])
    return bad

def exact(x):
    """A real or complex number of finite precision in Q(I)."""
    y = x.imag()
    return x.real().exact_rational(), y.exact_rational() if hasattr(y, "exact_rational") else QQ(y)

def float_checks(M):
    """Section 5 for RealField(p) and ComplexField(p), in rational arithmetic."""
    bad = []
    n, p = M.nrows(), M.base_ring().precision()
    def norm2(ws): return sum(u^2 + w^2 for u, w in ws)
    A = [[exact(M[i, j]) for j in range(n)] for i in range(n)]
    size2 = norm2([z for r in A for z in r])
    for side in ("right", "left"):
        ps = getattr(M, "eigenvectors_" + side)()
        if len(ps) != n: bad.append("number")
        for l, vs, e in ps:
            w, m = [exact(z) for z in vs[0]], exact(l)
            for i in range(n):
                row = [A[j][i] if side == "left" else A[i][j] for j in range(n)]
                d = (sum(s[0]*z[0] - s[1]*z[1] for s, z in zip(row, w)) - m[0]*w[i][0] + m[1]*w[i][1],
                     sum(s[0]*z[1] + s[1]*z[0] for s, z in zip(row, w)) - m[0]*w[i][1] - m[1]*w[i][0])
                if norm2([d]) > (4*n)^2 * QQ(4)^-p * 2 * (size2 + norm2([m])): bad.append("residual " + side)
            if not (1 - n*QQ(2)^-p)^2 <= norm2(w) <= (1 + n*QQ(2)^-p)^2: bad.append("norm " + side)
    return bad

def refused(M):
    return [fails(f) for f in (M.eigenvalues, M.eigenvectors_left, M.eigenvectors_right, M.is_diagonalizable, M.diagonalization)]


print("T1: matrix(QQ,0,0)"); M = matrix(QQ,0,0)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T2: matrix(ZZ,1,1,[-7])"); M = matrix(ZZ,1,1,[-7])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T3: matrix(QQ,1,1,[10^40/3])"); M = matrix(QQ,1,1,[10^40/3])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T4: matrix(ZZ,2,2,[2,0,0,3])"); M = matrix(ZZ,2,2,[2,0,0,3])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T5: matrix(QQ,2,2,[0,2,1,0])"); M = matrix(QQ,2,2,[0,2,1,0])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T6: matrix(QQ,2,2,[0,-1,1,0])"); M = matrix(QQ,2,2,[0,-1,1,0])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T7: matrix(QQ,2,2,[3,1,0,3])"); M = matrix(QQ,2,2,[3,1,0,3])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T8: matrix(QQ,2,2,[4,6,1/2,-7/3])"); M = matrix(QQ,2,2,[4,6,1/2,-7/3])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T9: matrix(ZZ,3,3,range(9))"); M = matrix(ZZ,3,3,range(9))
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T10: matrix(ZZ,4,4,range(16))"); M = matrix(ZZ,4,4,range(16))
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T11: matrix(QQ,3,3,[5,4,2,4,5,2,2,2,2])"); M = matrix(QQ,3,3,[5,4,2,4,5,2,2,2,2])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T12: matrix(QQ,3,3,[1]*9)"); M = matrix(QQ,3,3,[1]*9)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T13: zero_matrix(QQ,4)"); M = zero_matrix(QQ,4)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T14: identity_matrix(ZZ,6)"); M = identity_matrix(ZZ,6)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T15: diagonal_matrix(QQ,[3,-5,1/2,3,-5,0])"); M = diagonal_matrix(QQ,[3,-5,1/2,3,-5,0])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T16: diagonal_matrix(QQ,[10^30/7,-10^30/7,1/10^30,0,1,1])"); M = diagonal_matrix(QQ,[10^30/7,-10^30/7,1/10^30,0,1,1])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T17: matrix(QQ,4,4,[-4,6,3,3,-3,5,3,3,3,-6,-4,-3,-3,6,3,2])"); M = matrix(QQ,4,4,[-4,6,3,3,-3,5,3,3,3,-6,-4,-3,-3,6,3,2])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T18: matrix(QQ,2,2,[123456789012345678901/3,1/987654321,-5/7,10^20])"); M = matrix(QQ,2,2,[123456789012345678901/3,1/987654321,-5/7,10^20])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T19: matrix(QQ,3,3,[2,1,0,0,2,1,0,0,2])"); M = matrix(QQ,3,3,[2,1,0,0,2,1,0,0,2])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T20: matrix(QQ,4,4,[2,1,0,0,0,2,0,0,0,0,2,0,0,0,0,5])"); M = matrix(QQ,4,4,[2,1,0,0,0,2,0,0,0,0,2,0,0,0,0,5])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T21: companion_matrix((x^2-2)^2)"); M = companion_matrix((x^2-2)^2)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T22: companion_matrix((x^2+1)^2*(x-1))"); M = companion_matrix((x^2+1)^2*(x-1))
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T23: companion_matrix(x^3-2)"); M = companion_matrix(x^3-2)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T24: companion_matrix(x^3-3*x+1)"); M = companion_matrix(x^3-3*x+1)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T25: companion_matrix(x^4+1)"); M = companion_matrix(x^4+1)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T26: companion_matrix(x^4-2)"); M = companion_matrix(x^4-2)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T27: companion_matrix(x^4-2*x^3+4*x^2-3*x+1)"); M = companion_matrix(x^4-2*x^3+4*x^2-3*x+1)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T28: companion_matrix(x^4-10*x^2+1)"); M = companion_matrix(x^4-10*x^2+1)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T29: companion_matrix(x^5-x-1)"); M = companion_matrix(x^5-x-1)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T30: companion_matrix(x^6+x^3+1)"); M = companion_matrix(x^6+x^3+1)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T31: companion_matrix(x^6+3)"); M = companion_matrix(x^6+3)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T32: companion_matrix(x^6-10^12*x+1)"); M = companion_matrix(x^6-10^12*x+1)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T33: companion_matrix((x-1)*(x-2)*(x-3)*(x-4)*(x-5)*(x-6))"); M = companion_matrix((x-1)*(x-2)*(x-3)*(x-4)*(x-5)*(x-6))
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T34: bd(x^2-2,x^2-2,x+1)"); M = bd(x^2-2,x^2-2,x+1)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T35: bd(x^2+1,x^2-2,x,x-1)"); M = bd(x^2+1,x^2-2,x,x-1)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T36: bd(x^2+x+1,x^2-x+1,x^2-3)"); M = bd(x^2+x+1,x^2-x+1,x^2-3)
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", exact_checks(M))

print("T37: matrix(QQ,2,3,range(6))"); M = matrix(QQ,2,3,range(6))
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
print("  check:", refused(M))

print("T38: matrix(K2,2,2,[0,2,1,0])"); M = matrix(K2,2,2,[0,2,1,0])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show("set of eigenvectors_left()", lambda: as_set(M.eigenvectors_left()))
show("set of eigenvectors_right()", lambda: as_set(M.eigenvectors_right()))
print("  check:", exact_checks(M))

print("T39: matrix(K2,2,2,[0,a,1,0])"); M = matrix(K2,2,2,[0,a,1,0])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
print("  check:", exact_checks(M))

print("T40: matrix(K2,3,3,[a,1,0,0,a,0,0,0,-a])"); M = matrix(K2,3,3,[a,1,0,0,a,0,0,0,-a])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show("set of eigenvectors_left()", lambda: as_set(M.eigenvectors_left()))
show("set of eigenvectors_right()", lambda: as_set(M.eigenvectors_right()))
print("  check:", exact_checks(M))

print("T41: diagonal_matrix(K2,[a,-a,1,a+1,1-a,2*a])"); M = diagonal_matrix(K2,[a,-a,1,a+1,1-a,2*a])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show("set of eigenvectors_left()", lambda: as_set(M.eigenvectors_left()))
show("set of eigenvectors_right()", lambda: as_set(M.eigenvectors_right()))
print("  check:", exact_checks(M))

print("T42: matrix(K2,2,2,[10^25/7*a,1,1,-10^25/7*a])"); M = matrix(K2,2,2,[10^25/7*a,1,1,-10^25/7*a])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
print("  check:", exact_checks(M))

print("T43: matrix(Ki,2,2,[1,i1,0,2])"); M = matrix(Ki,2,2,[1,i1,0,2])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show("set of eigenvectors_left()", lambda: as_set(M.eigenvectors_left()))
show("set of eigenvectors_right()", lambda: as_set(M.eigenvectors_right()))
print("  check:", exact_checks(M))

print("T44: matrix(Ki,2,2,[0,i1,1,0])"); M = matrix(Ki,2,2,[0,i1,1,0])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
print("  check:", exact_checks(M))

print("T45: matrix(C3,3,3,[0,0,1,1,0,0,0,1,0])"); M = matrix(C3,3,3,[0,0,1,1,0,0,0,1,0])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show("set of eigenvectors_left()", lambda: as_set(M.eigenvectors_left()))
show("set of eigenvectors_right()", lambda: as_set(M.eigenvectors_right()))
print("  check:", exact_checks(M))

print("T46: diagonal_matrix(C5,[z5,z5^2,z5^3,1,z5,0])"); M = diagonal_matrix(C5,[z5,z5^2,z5^3,1,z5,0])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
show("set of eigenvectors_left()", lambda: as_set(M.eigenvectors_left()))
show("set of eigenvectors_right()", lambda: as_set(M.eigenvectors_right()))
print("  check:", exact_checks(M))

print("T47: matrix(N,2,2,[0,b,1,0])"); M = matrix(N,2,2,[0,b,1,0])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
print("  check:", exact_checks(M))

print("T48: matrix(N,3,3,[b,0,0,0,0,3,0,1,0])"); M = matrix(N,3,3,[b,0,0,0,0,3,0,1,0])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show("set of eigenvectors_left()", lambda: as_set(M.eigenvectors_left()))
show("set of eigenvectors_right()", lambda: as_set(M.eigenvectors_right()))
print("  check:", exact_checks(M))

print("T49: matrix(F3,3,3,[0,0,2,1,0,0,0,1,0])"); M = matrix(F3,3,3,[0,0,2,1,0,0,0,1,0])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
print("  check:", exact_checks(M))

print("T50: diagonal_matrix(F3,[c,-c,c^2,c^2-c,1,c+1])"); M = diagonal_matrix(F3,[c,-c,c^2,c^2-c,1,c+1])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('is_diagonalizable(QQbar)', lambda: M.is_diagonalizable(QQbar))
show("set of eigenvectors_left()", lambda: as_set(M.eigenvectors_left()))
show("set of eigenvectors_right()", lambda: as_set(M.eigenvectors_right()))
print("  check:", exact_checks(M))

print("T51: matrix(GF(2),2,2,[0,1,1,1])"); M = matrix(GF(2),2,2,[0,1,1,1])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
print("  check:", exact_checks(M))

print("T52: matrix(GF(2),3,3,[1,1,0,1,1,0,0,0,1])"); M = matrix(GF(2),3,3,[1,1,0,1,1,0,0,0,1])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
print("  check:", exact_checks(M))

print("T53: matrix(GF(5),3,3,range(9))"); M = matrix(GF(5),3,3,range(9))
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show("set of eigenvectors_left()", lambda: as_set(M.eigenvectors_left()))
show("set of eigenvectors_right()", lambda: as_set(M.eigenvectors_right()))
print("  check:", exact_checks(M))

print("T54: matrix(GF(7),4,4,range(16))"); M = matrix(GF(7),4,4,range(16))
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show("set of eigenvectors_left()", lambda: as_set(M.eigenvectors_left()))
show("set of eigenvectors_right()", lambda: as_set(M.eigenvectors_right()))
print("  check:", exact_checks(M))

print("T55: matrix(GF(7),4,4,[2,1,0,0,0,2,0,0,0,0,5,0,0,0,0,2])"); M = matrix(GF(7),4,4,[2,1,0,0,0,2,0,0,0,0,5,0,0,0,0,2])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show("set of eigenvectors_left()", lambda: as_set(M.eigenvectors_left()))
show("set of eigenvectors_right()", lambda: as_set(M.eigenvectors_right()))
print("  check:", exact_checks(M))

print("T56: matrix(F4,2,2,[0,1,1,1])"); M = matrix(F4,2,2,[0,1,1,1])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('diagonalization()', lambda: M.diagonalization())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show("set of eigenvectors_left()", lambda: as_set(M.eigenvectors_left()))
show("set of eigenvectors_right()", lambda: as_set(M.eigenvectors_right()))
print("  check:", exact_checks(M))

print("T57: diagonal_matrix(F9,[v,v+1,v,0,2,1])"); M = diagonal_matrix(F9,[v,v+1,v,0,2,1])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show("set of eigenvectors_left()", lambda: as_set(M.eigenvectors_left()))
show("set of eigenvectors_right()", lambda: as_set(M.eigenvectors_right()))
print("  check:", exact_checks(M))

print("T58: diagonal_matrix(FB,[t,-t,t+1,t+2,1,0])"); M = diagonal_matrix(FB,[t,-t,t+1,t+2,1,0])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show("set of eigenvectors_left()", lambda: as_set(M.eigenvectors_left()))
show("set of eigenvectors_right()", lambda: as_set(M.eigenvectors_right()))
print("  check:", exact_checks(M))

print("T59: matrix(GF(1180591620717411303449),2,2,[1,2,0,3])"); M = matrix(GF(1180591620717411303449),2,2,[1,2,0,3])
show('is_diagonalizable()', lambda: M.is_diagonalizable())
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show("set of eigenvectors_left()", lambda: as_set(M.eigenvectors_left()))
show("set of eigenvectors_right()", lambda: as_set(M.eigenvectors_right()))
print("  check:", exact_checks(M))

print("T60: matrix(RealField(2),2,2,[2,1,1,3])"); M = matrix(RealField(2),2,2,[2,1,1,3])
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
print("  check:", float_checks(M))

print("T61: matrix(RealField(2),2,2,[1,2,3,1])"); M = matrix(RealField(2),2,2,[1,2,3,1])
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
print("  check:", float_checks(M))

print("T62: matrix(RR,2,2,[1,2,2,4])"); M = matrix(RR,2,2,[1,2,2,4])
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
print("  check:", float_checks(M))

print("T63: matrix(RR,2,2,[0.1,0.3,0.2,0.6])"); M = matrix(RR,2,2,[0.1,0.3,0.2,0.6])
print("  check:", float_checks(M))

print("T64: matrix(RR,2,2,[1e-20,1,1,1])"); M = matrix(RR,2,2,[1e-20,1,1,1])
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
print("  check:", float_checks(M))

print("T65: matrix(RR,2,2,[1e-200,0,0,1e-200])"); M = matrix(RR,2,2,[1e-200,0,0,1e-200])
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
print("  check:", refused(M))

print("T66: matrix(RR,4,4,[1/(i+j+1) for i in range(4) for j in range(4)])"); M = matrix(RR,4,4,[1/(i+j+1) for i in range(4) for j in range(4)])
print("  check:", float_checks(M))

print("T67: matrix(RealField(200),6,6,[1/(i+j+1) for i in range(6) for j in range(6)])"); M = matrix(RealField(200),6,6,[1/(i+j+1) for i in range(6) for j in range(6)])
print("  check:", float_checks(M))

print("T68: matrix(RealField(100),2,2,[0,-1,1,0])"); M = matrix(RealField(100),2,2,[0,-1,1,0])
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
print("  check:", float_checks(M))

print("T69: matrix(RealField(100),2,2,[3,1,0,3])"); M = matrix(RealField(100),2,2,[3,1,0,3])
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
print("  check:", refused(M))

print("T70: matrix(RealField(53),3,3,[1,2,3,4,5,6,7,8,9])"); M = matrix(RealField(53),3,3,[1,2,3,4,5,6,7,8,9])
print("  check:", float_checks(M))

print("T71: matrix(RealField(20),3,3,[1/10,2/10,3/10,4/10,5/10,6/10,7/10,8/10,9/10])"); M = matrix(RealField(20),3,3,[1/10,2/10,3/10,4/10,5/10,6/10,7/10,8/10,9/10])
print("  check:", float_checks(M))

print("T72: matrix(RealField(53),4,3,[1,2,3,2,4,6,1,1,1,0,5,1])"); M = matrix(RealField(53),4,3,[1,2,3,2,4,6,1,1,1,0,5,1])
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
print("  check:", refused(M))

print("T73: matrix(RealField(100),2,3,[1,2,3,4,5,6])"); M = matrix(RealField(100),2,3,[1,2,3,4,5,6])
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
print("  check:", refused(M))

print("T74: matrix(ComplexField(100),2,2,[1+CI,2,3,4])"); M = matrix(ComplexField(100),2,2,[1+CI,2,3,4])
print("  check:", float_checks(M))

print("T75: matrix(CC,2,2,[CI,1,-1,CI])"); M = matrix(CC,2,2,[CI,1,-1,CI])
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
print("  check:", float_checks(M))

print("T76: matrix(ComplexField(200),3,3,[CI,1/3,2,1,-CI,1/7,0,1,1+CI])"); M = matrix(ComplexField(200),3,3,[CI,1/3,2,1,-CI,1/7,0,1,1+CI])
print("  check:", float_checks(M))

print("T77: matrix(RR,2,2,[NaN,1,1,1])"); M = matrix(RR,2,2,[NaN,1,1,1])
show('eigenvalues()', lambda: M.eigenvalues())
show('eigenvalues(extend=False)', lambda: M.eigenvalues(extend=False))
show('eigenvectors_left()', lambda: M.eigenvectors_left())
show('eigenvectors_right()', lambda: M.eigenvectors_right())
show('eigenvectors_right(extend=False)', lambda: M.eigenvectors_right(extend=False))
print("  check:", refused(M))

# ---- our order (rule 3 of the specification), one line per kind of field
print("order over GF(7):", [l for l, _, _ in matrix(GF(7), 4, 4, range(16)).eigenvectors_right()])
print("order over GF(9):", [l for l, _, _ in diagonal_matrix(F9, [v, v + 1, 0, 2, 1, 2*v]).eigenvectors_right()])
print("order over GF(3^12):", [l for l, _, _ in diagonal_matrix(FB, [t, -t, t^2, t + 1, 2, 0]).eigenvectors_right()])
print("order over Q(sqrt(2)):", diagonal_matrix(K2, [a, -a, 1, a + 1, 1 - a, 2*a, 0]).eigenvalues())
print("order over Q(c), c^3 = 2:", diagonal_matrix(F3, [c, -c, c^2, c^2 - c, 1, c + 1]).eigenvalues())
print("multiplicity first:", diagonal_matrix(K2, [1, 1, a, 5]).eigenvalues())

# ---- over QQbar and AA the multiplicity doesn't count
D = diagonal_matrix(QQ, [3, 3, 1/2, 0, -5, -5])
print([list(D.diagonalization(F)[0].diagonal()) == [-5, -5, 0, 1/2, 3, 3] for F in (QQbar, AA)])
M = bd(x^4 - 2, x^2 + 1, x); Q = M.diagonalization(QQbar)
print(Q[0].diagonal(), M.change_ring(QQbar) * Q[1] == Q[1] * Q[0])
print(bd(x^2 + 1).is_diagonalizable(AA), fails(lambda: bd(x^2 + 1).diagonalization(AA)), bd((x^2 - 2)^2).is_diagonalizable(QQbar))

# ---- base_field, extend and other
M = matrix(QQ, 2, 2, [0, 2, 1, 0])
print(M.diagonalization(N)[0].diagonal() in ([b, -b], [-b, b]), M.is_diagonalizable(GF(7)), M.is_diagonalizable(GF(5)))
print([fails(lambda: M.is_diagonalizable(F)) for F in (ZZ, QQ['t'], RR, CC, RDF, CDF, RealField(100), RIF, SR, 'abc', 5)])
print([fails(lambda: f()) for f in (lambda: matrix(K2, 1, 1, [a]).is_diagonalizable(QQ), lambda: matrix(QQ, 1, 1, [1/5]).is_diagonalizable(GF(5)),
                                    lambda: matrix(RR, 1, 1, [2]).is_diagonalizable(QQbar), lambda: matrix(N, 1, 1, [b]).is_diagonalizable(QQbar))])
print([fails(lambda: M.eigenvectors_right(extend=e)) for e in (0, 1, None)], fails(lambda: M.eigenvectors_left(None, True)))
print([fails(lambda: M.eigenvectors_right(o)) for o in (M, 5, 'x', False)], M.eigenvalues(0), M.eigenvalues(1))
print(matrix(RR, 2, 2, [0.1, 0, 0, 1]).diagonalization(QQ)[0].diagonal(), fails(matrix(Zmod(6), 2, 2, [1, 0, 0, 2]).eigenvectors_right))
print([x.parent() for x in (matrix(ZZ, 1, 1, [2]).eigenvalues()[0], bd(x, x^2 - 2).eigenvalues(extend=False)[0], matrix(RR, 1, 1, [2]).eigenvalues()[0])])
print([M.eigenvalues().universe(), M.eigenvalues(extend=False).universe(), (M^2).eigenvalues().universe()])
print((M^2).eigenvectors_right()[0][1][0].parent())
M = matrix(ZZ, 3, 3, [2, 1, 0, 0, 2, 0, 0, 0, 3])
print(M.eigenspaces_right()); print(M.eigenmatrix_right()); print(M.eigenmatrix_left())


# ---- fields with an embedding that isn't real; entries and names of number fields
def told(name, f):
    try: r = f()
    except Exception as e: r = "%s: %s" % (type(e).__name__, e)
    print("%s: %s" % (name, str(r).replace("\n", " / ")))
G = QuadraticField(-1, 'i'); i = G.gen(); M = matrix(G, 2, 2, [0, 1, -1, 0])
told("roots I and -I", lambda: [M.is_diagonalizable(F) for F in (None, AA, QQbar)])
told("over AA", lambda: [matrix(G, 2, 2, r).is_diagonalizable(AA) for r in ([1, 0, 0, 2], [0, i, -i, 0], [1, 0, 0, i])] + [fails(lambda: M.diagonalization(AA))])
for F in (QQbar, AA):
    told("no embedding, rational entries, %s" % F, lambda: matrix(N, 2, 2, [0, 2, 1, 0]).diagonalization(F)[0].diagonal())
    told("a field with generator t, %s" % F, lambda: matrix(QuadraticField(2, 't'), 2, 2, [0, 1, 3, 0]).diagonalization(F)[0].diagonal())
told("a field with generator t", lambda: matrix(QuadraticField(2, 't'), 2, 2, [0, 1, 3, 0]).eigenvectors_right())
told("algorithm", lambda: [diagonal_matrix(G, [1, 2]).eigenvalues(algorithm=t) for t in ('sage', None)] + [matrix(RR, 1, 1, [1]).eigenvalues(algorithm=t) for t in ('sage', 'flint', 'mpmath', 'pari', None)])
told("no such algorithm", lambda: matrix(RR, 1, 1, [1]).eigenvalues(algorithm='x'))
s = K2.gen(); y = polygen(K2, 'y'); E4 = K2.extension(y^2 - s, 'u')
told("order over a relative field", lambda: [diagonal_matrix(E4, r).diagonalization()[0].diagonal() for r in ([1, 2, -s, s], [s, 3, 0, s - 1, 1], [-s, -2, 2*s, 2, 1/2])])
for F in (QQbar, AA):
    told("order over %s" % F, lambda: [diagonal_matrix(F, r).eigenvalues() for r in ([1, 2], [-1, 0, 3], [1, 1, 2], [1, 2, 2])])
    told("the same for eigenvectors", lambda: [[l for l, _, _ in f()] for D in [diagonal_matrix(F, [1, 2, 0, 0])] for f in (D.eigenvectors_left, D.eigenvectors_right)])
told("complex ones", lambda: [diagonal_matrix(QQbar, [QQbar(i), 1, -QQbar(i), 2]).eigenvalues(), matrix(AA, 3, 3, [0, -1, 0, 1, 0, 0, 0, 0, 5]).eigenvalues()])
told("universe of an empty sequence", lambda: [matrix(F, 2, 2, [0, 3, 1, 0]).eigenvalues(extend=False).universe() for F in (QQ, ZZ, G, K2)])

# ---- a cubic field: each entry is one polynomial in one root (ours: the eigenvalues for the field's embedding)
F6 = NumberField(x^3 - 2, 'c', embedding=1.26); c = F6.gen(); cc = AA(2)^(1/3)
into_AA = lambda e: sum(QQ(k) * cc^j for j, k in enumerate(F6(e).list()))
for n, rows in ((3, [1, c, 2, c^2, 0, 1, 1, c, 3]), (6, [((k*j + k) % 3) * c^((k + j) % 3) + (k - j) % 4 for k in range(6) for j in range(6)])):
    M = matrix(F6, n, n, rows); ps = M.eigenvectors_right(); C = ComplexField(300); R = [[C(into_AA(e)) for e in r] for r in M.rows()]
    small = lambda l, w: all(abs(sum(p * q for p, q in zip(r, w)) - l * w[k]) < C(2).real()^-200 for k, r in enumerate(R))
    print("cubic field:", len(ps), [str(l)[:12] for l, _, _ in ps][:3], all(small(C(l), [C(e) for e in v]) for l, vs, _ in ps for v in vs))

# ---- parts of eigenvectors that are tiny, or next to a tie
for k in (100, 300, 600, 1000):
    v = [vs[0] for l, vs, _ in matrix(CC, 2, 2, [0, 0, CC(1, 2^-k), 1]).eigenvectors_right() if l == 0][0]
    print("a tiny part, 2^-%d:" % k, (v[1] / v[0]).imag() * 2^k)
for k in (20, 80, 500, 2000):
    # (the kernel is spanned by (7, 3, 2, 1 + s, 1); 7/|v| is below 7/8, a tie, for s > 0)
    s = 2^-k
    f = lambda s: matrix(RealField(2), 5, 5, [1,-1,-2,0,0, 0,2,0,0,-6, 0,0,4,0,-8, 0,0,-4*s,8,-8, 0,0,0,0,0]).eigenvectors_right()[0][1][0][0]
    print("next to a tie, 2^-%d:" % k, f(s), f(-s), f(0), RealField(2)(7/RealField(4200)(64 + 2*s + s^2).sqrt()))
