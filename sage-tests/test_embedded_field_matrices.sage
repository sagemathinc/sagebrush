# Matrices over embedded number fields beside scalars, vectors and matrices over SR, AA, QQbar, QQ[t] and inexact fields.
x = SR.var('x'); a = QuadraticField(2).gen(); i1 = QuadraticField(-1).gen(); z = CyclotomicField(5).gen()
import operator as op
def r(f):
    try: return str(f()).replace('\n', ' ')
    except Exception as e: return type(e).__name__
ops = [('+', op.add), ('-', op.sub), ('*', op.mul), ('/', op.truediv), ('==', op.eq)]
exact = [('3', 3), ('1/2', 1/2), ('AA', AA(3).sqrt()), ('QQb', QQbar(-1).sqrt()), ('sqrt3', sqrt(3)), ('pi', pi), ('x', x), ('t', polygen(QQ, 't'))]
inexact = [('RR', RR(1/2)), ('RDF', RDF(1/2)), ('float', float(1/2)), ('CC', CC(1,1)), ('CDF', CDF(1,1)), ('RF100', RealField(100)(2))]
def near(M):
    # inexact answers to 12 digits: the last ones differ (Sage starts from a rounded generator)
    if M in (True, False): return M
    e = M.list()
    return (parent(e[0]), [(CDF(v).real().n(digits=12).str(), CDF(v).imag().n(digits=12).str()) if abs(CDF(v).real()) > 1e-9 and abs(CDF(v).imag()) > 1e-9 else round(float(abs(CDF(v))), 10) for v in e])
for n, A in [('M', matrix([[a,1],[1,2]])), ('N', matrix([[i1,1],[1,2]])), ('R', matrix([[a]]))]:
    print(n, A.base_ring(), r(lambda: A.subs(x=2)), r(lambda: A.eigenvalues()), r(lambda: A.det()), r(lambda: A.charpoly()), r(lambda: A^3), r(lambda: A.is_diagonalizable()))
    for s, c in exact:
        for o, f in ops:
            if s == 't' and o != '*': continue  # (refused: the deviations file)
            print(n, o, s, r(lambda: f(A, c)))
            if o != '/': print(s, o, n, r(lambda: f(c, A)))
        V = matrix([[c, 0], [1, 1]])
        for o, f in ops:
            if o != '/' and n != 'R' and not (s == 't' and o == '=='):
                print(n, o, 'matrix', s, r(lambda: f(A, V))); print('matrix', s, o, n, r(lambda: f(V, A)))
        if s not in ('sqrt3', 'pi', 'x', 't') and n != 'R':
            print(n, 'solve', s, r(lambda: A.solve_right(vector([c, 1]))), r(lambda: A.solve_right(V)))
        if n != 'R' and s != 't': print(n, 'augment', s, r(lambda: A.augment(vector([c, 1])).list()), r(lambda: A.stack(vector([c, 1])).list()))
    for s, c in inexact:
        for o, f in ops:
            print(n, o, s, r(lambda: near(f(A, c))))
            if o != '/': print(s, o, n, r(lambda: near(f(c, A))))
        if n != 'R':
            V = matrix([[c, 0], [1, 1]])
            for o, f in ops:
                if o != '/': print(n, o, 'matrix', s, r(lambda: near(f(A, V)))); print('matrix', s, o, n, r(lambda: near(f(V, A))))
# polynomials beside a matrix over a field with or without an embedding
T.<t> = QQ[]
K0.<k> = NumberField(polygen(QQ)^2 - 2)
for n, A in [('M', matrix([[a,1],[1,2]])), ('K', matrix([[k,1],[1,2]]))]:
    w = vector([t, 1])
    print(n, 'vector t', r(lambda: (A*w, w*A)), r(lambda: A.augment(w).list()), r(lambda: A.stack(w).list()))
