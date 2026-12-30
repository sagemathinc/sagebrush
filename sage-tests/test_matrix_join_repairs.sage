# Answers repaired when the two matrix branches were joined (recorded from Sage 10.10).
def show(name, f):
    try: print(name, '|', repr(f()).replace('\n', ' / '))
    except Exception as e: print(name, '|', type(e).__name__)

x = polygen(QQ, 'x'); K.<a> = NumberField(x^2 - 2); F9.<g> = GF(9); X = SR.var('X')

# 1 left eigenspaces over rounded numbers
for R in (RR, RealField(100), CC):
    show('left triangular %s' % R, lambda: matrix(R, 2, [1, 2, 0, 3]).eigenspaces_left())
show('left scalar RR', lambda: matrix(RR, 2, [1, 0, 0, 1]).eigenspaces_left())
show('left multiplicity RR', lambda: matrix(RR, 2, [1, 2, 0, 3]).eigenspaces_left(algebraic_multiplicity=True))
show('left RDF', lambda: matrix(RDF, 2, [1, 0, 0, 1]).eigenspaces_left())
show('right RR', lambda: matrix(RR, 2, [1, 2, 0, 3]).eigenspaces_right())

# 2 eigenvalues outside the field
for R in (ZZ, QQ):
    show('rotation %s' % R, lambda: matrix(R, 2, [0, -1, 1, 0]).eigenspaces_left())
    show('galois %s' % R, lambda: matrix(R, 2, [0, -1, 1, 0]).eigenspaces_right(format='galois', var='w'))
show('rotation GF(7)', lambda: matrix(GF(7), 2, [0, -1, 1, 0]).eigenspaces_left())
for R in (QQ, GF(7), K):
    show('all %s' % R, lambda: matrix(R, 2, [0, 2, 1, 0]).eigenspaces_right(format='all'))

# 3 a block assignment that fails partway keeps the entries before the failure
def partway(R, key, value):
    A = matrix(R, 2, 3, range(6))
    try: A[key] = value; r = 'done'
    except Exception as e: r = type(e).__name__
    return r, A.list()
for R in (ZZ, QQ, GF(7), RDF):
    show('row %s' % R, lambda: partway(R, 0, [7, 8, 'no']))
    show('block %s' % R, lambda: partway(R, (slice(0, 2), slice(0, 2)), [[7, 8], [9, 'no']]))
show('row of half', lambda: partway(ZZ, 1, [7, 1/2, 8]))
show('short row', lambda: partway(QQ, 1, [7, 8]))
show('columns', lambda: partway(QQ, (slice(0, 2), slice(1, 3)), [[1/2, 3], [X, 4]]))

# 4 integer kernels of matrices without rows or columns
for m, n in ((0, 0), (0, 2), (2, 0)):
    show('integer_kernel %s %s' % (m, n), lambda: matrix(QQ, m, n).integer_kernel())
show('integer_kernel halves', lambda: matrix(QQ, 2, [1/2, 1, 1, 2]).integer_kernel())

# 5 span and hash of eigenspaces
A = matrix(QQ, 2, [2, 0, 0, 2]); E = A.eigenspaces_left()[0][1]; V = matrix(QQ, 2, [1, 2, 0, 3]).eigenspaces_left()[0][1]
show('span', lambda: E.span([E.0]))
show('span of halves', lambda: E.span([[1/2, 1]]))
show('empty span', lambda: E.span([]))
show('hash equal', lambda: hash(V) == hash(QQ^2) or hash(V) == hash((QQ^2).subspace(V.basis())))
show('set', lambda: len({V, (QQ^2).subspace(V.basis()), E}))
show('dictionary', lambda: {V: 'line'}[(QQ^2).subspace(V.basis())])

# 6 elementary divisors: a unit is 1, the others as they come
for N, t in (('QQ', polygen(QQ, 't')), ('GF5', polygen(GF(5), 't')), ('GF9', polygen(F9, 't'))):
    show(N + ' unit first', lambda: matrix([[2, 0], [0, t]]).elementary_divisors())
    show(N + ' unit between', lambda: matrix([[t, 0, 0], [0, 2, 0], [0, 0, t]]).elementary_divisors())
    show(N + ' coprime', lambda: matrix([[2*t, 0, 0], [0, 3*t, 0], [0, 0, 4*t + 1]]).elementary_divisors())
    show(N + ' tall', lambda: matrix([[0*t, 0], [0, 2*t], [0, t^2]]).elementary_divisors())
t = polygen(QQ, 't')
show('QQ wide', lambda: matrix([[t, 0, 0], [0, -2, 0]]).elementary_divisors())
show('QQ zero', lambda: matrix(2, 3, [0*t]*6).elementary_divisors())
show('QQ keeps factors', lambda: matrix([[-t, 0], [0, -2*t^2]]).elementary_divisors())
show('ZZ', lambda: matrix(ZZ, 2, [-2, 0, 0, -6]).elementary_divisors())
show('ZZ wide', lambda: matrix(ZZ, 1, 3, [-4, 6, 8]).elementary_divisors())
show('ZZ tall', lambda: matrix(ZZ, 3, 2, [2, 4, 4, 8, 6, 12]).elementary_divisors())

# 7 maxspin of a vector over another ring
J = lambda R, t: matrix(R, 2, [0, 1, t, 0])
for N, R, t, S in (('QQ vector', K, a, QQ), ('ZZ vector', F9, g, ZZ), ('K vector', QQ, 2, K), ('GF3 vector', F9, g, GF(3)), ('ZZ in SR', SR, X, ZZ), ('QQ in RR', RR, 1.5, QQ), ('RR vector', QQ, 1/2, RR)):
    show('maxspin ' + N, lambda: J(R, t).maxspin(vector(S, [1, 1])))
for N, R, t, S in (('K vector', QQ, 2, K), ('QQ in RR', RR, 1.5, QQ), ('RR vector', QQ, 1/2, RR)):
    show('maxspin rings ' + N, lambda: [str(v.base_ring()) for v in J(R, t).maxspin(vector(S, [1, 0]))])

# 8 a callable matrix keeps its ring
f(u, v) = (u*v, u + v)
M = f.derivative()
show('callable', lambda: M)
show('callable ring', lambda: M.base_ring())
show('callable transpose ring', lambda: M.transpose().base_ring())
show('callable product ring', lambda: (M*M).base_ring())
show('callable called', lambda: M(1, 2))
show('callable sum', lambda: (M + M).base_ring())
