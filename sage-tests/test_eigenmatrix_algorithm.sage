# eigenmatrix_left, eigenmatrix_right and their other names over QQbar and AA, and algorithm= of det, charpoly,
# eigenvalues and eigenvectors_left
def out(f):
    try: return str(f()).replace('\n', ';')
    except Exception as e: return type(e).__name__
print(out(lambda: matrix(QQbar, [[1]]).eigenmatrix_left()), out(lambda: matrix(QQbar, [[1]]).eigenmatrix_right()))
s = QQbar(2).sqrt()
matrices = {'1': [[1]], 'diagonal': [[1, 0], [0, 2]], 'Jordan': [[1, 1], [0, 1]], 'symmetric': [[2, 1], [1, 2]], 'rotation': [[0, 1], [-1, 0]], 'Fibonacci': [[1, 1], [1, 0]], 'identity': [[1, 0], [0, 1]],
  'double': [[2, 0, 0], [0, 2, 0], [0, 0, 1]], 'triangular': [[1, 2, 3], [0, 4, 5], [0, 0, 6]], 'nilpotent': [[0, 1, 0], [0, 0, 1], [0, 0, 0]], '1 to 9': [[1, 2, 3], [4, 5, 6], [7, 8, 9]], 'zero': [[0, 0], [0, 0]]}
for n, r in matrices.items():
    for F in (QQbar, AA):
        if n == 'rotation' and F is AA: continue
        A = matrix(F, r)
        for m in ('eigenmatrix_right', 'eigenmatrix_left', 'right_eigenmatrix', 'left_eigenmatrix'):
            def f(): D, P = getattr(A, m)(); return A*P == P*D if 'right' in m else P*A == D*P, [CC(t).n(20) for t in D.diagonal()], [[CC(t).n(20) for t in v] for v in P.rows()], D.base_ring(), P.base_ring()
            print(n, F, m, out(f))

# The characteristic polynomial is in the ring that R['y'] is, has roots, and exists modulo a composite number
for R in (RR, RealField(100), RDF, CC, CDF, QQbar, AA, GF(7), GF(9, 'a'), QuadraticField(2, 's'), Zmod(6)):
    for r in ([[2]], [[1, 2], [3, 4]], [[1, 2, 3], [4, 5, 6], [7, 8, 10]]):
        A = matrix(R, r); f = A.charpoly('y'); S = R['y']
        print(R, f.parent() is S, out(lambda: f == S(f.list())), f.degree(), f.derivative(), out(lambda: A.minpoly('y').parent() is S) if R != Zmod(6) else f)
print(out(lambda: matrix(RR, [[1, 2], [3, 4]]).charpoly()), out(lambda: matrix(CDF, [[1, 2], [3, 4]]).charpoly()), out(lambda: [(t.n(30), e) for t, e in matrix(RR, [[1, 2], [3, 4]]).charpoly().roots()]), out(lambda: matrix(RR, [[2, 1], [0, 3]]).charpoly() == polygen(RR)^2 - 5*polygen(RR) + 6))

# Names that Sage has
print(out(lambda: matrix(QQbar, 1, 2).eigenmatrix_left()))
rings = [ZZ, QQ, RR, RealField(100), CC, RDF, CDF, QQbar, AA, GF(7), GF(9, 'a')]
for R in rings:
    A = matrix(R, [[1, 2], [3, 4]]); B = matrix(R, [[2]])
    print(R, [out(lambda: A.det(algorithm=a)) for a in ('flint',) + (() if R in (ZZ, QQ, GF(7)) else ('hessenberg', 'padic'))] if R not in (RDF, CDF) else '-', out(lambda: A.charpoly('y', algorithm='flint' if R in (ZZ, QQ) else 'hessenberg')), out(lambda: matrix(R, [[1, 2], [3, 4]]).charpoly('y', 'x')), A.characteristic_polynomial())
    print(R, [out(lambda: [CC(t).n(20) for t in B.eigenvalues(algorithm=a)] if R.characteristic() == 0 else B.eigenvalues(algorithm=a)) for a in ([None, 'sage'] if R not in (RDF, CDF) else ['default'] if R is RDF else [])], [out(lambda: B.eigenvectors_left(algorithm=a)[0][2]) for a in (None, 'sage')] if R not in (RDF, CDF) else '-')
    if R not in (RDF, CDF): print(R, out(lambda: B.eigenvalues(algorithm='x')), out(lambda: B.eigenvectors_left(algorithm='x')), out(lambda: B.eigenvectors_right(algorithm='sage')))

# A name that a ring doesn't have is refused; the matrices are new ones, as Sage keeps an answer that it has given
names = [None, 'flint', 'linbox', 'padic', 'pari', 'ntl', 'generic', 'hessenberg', 'df', 'crt', 'x']
def refused(R, m, a):
    try: getattr(matrix(R, [[1, 1], [0, 2]]), m)(algorithm=a)
    except (TypeError, ValueError, RuntimeError) as e: return True
    return False
for R in (RDF, CDF, GF(2), GF(4, 'a')): print(R, 'det', [out(lambda: matrix(R, [[1, 1], [0, 2]]).det(algorithm=a)) for a in names])
print(ZZ, 'det', [a for a in names[:7] if refused(ZZ, 'det', a)], QQ, [a for a in (None, 'flint', 'pari', 'generic') if refused(QQ, 'det', a)])
for R in (GF(2), GF(7), Zmod(6), RR, RDF, CC, QQbar): print(R, 'charpoly', [a for a in names if refused(R, 'charpoly', a)])
for R in (SR, QQbar, GF(7), RR): print(R, [a for a in ('sage', 'x') if refused(R, 'eigenvalues', a)], [a for a in ('sage', 'x') if refused(R, 'eigenvectors_left', a)], [a for a in (None, 'sage') if refused(R, 'eigenvectors_right', a)])

# What a polynomial over a field can do, the characteristic and the minimal polynomial of a matrix over an inexact one can
for F in (RR, RealField(100), RDF, CC, CDF):
    A = matrix(F, [[2, 0, 0], [0, 4, 0], [0, 0, 16]]); B = matrix(F, [[2, 1], [0, 8]]); x = polygen(F)
    for f, g in ((A.charpoly(), B.charpoly()), (B.minpoly(), A.minpoly()), (B.charpoly(), (x - 2)*x)):
        print(F, CC(f.discriminant()).n(20), f.is_squarefree(), f.valuation(), (x*f).valuation(), f.number_of_terms(), f.gcd(g), f.lcm(g), f.xgcd(g)[0], f.resultant(g), f.radical(), f.power_trunc(2, 2))
        print(F, [h.parent() is F['x'] for h in (f.gcd(g), f.lcm(g), f.xgcd(g)[1], f.radical())], (x^2*(x - 2)).squarefree_decomposition(), [(p, p.parent() is F["x"], e) for p, e in f.squarefree_decomposition()])
