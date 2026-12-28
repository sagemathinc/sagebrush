# Membership, sums, decimals, ranks and coordinates in free modules and vector spaces; accessors of morphisms
def out(f):
    try: return str(f()).replace('\n', ';')
    except Exception as e: return type(e).__name__
print(out(lambda: 0 in QQ^2), out(lambda: [1, 2] in QQ^2), out(lambda: vector([1, 2]) in QQ^2))
Q2 = QQ^2; Z2 = ZZ^2
spaces = {'QQ^2': Q2, 'QQ^1': VectorSpace(QQ, 1), 'QQ^0': VectorSpace(QQ, 0), 'ZZ^2': Z2, 'subspace': Q2.subspace([[1, 2]]), 'own basis': Q2.span_of_basis([[2, 4]]), 'own basis of QQ^2': Q2.span_of_basis([[2, 4], [0, 3]]),
  'kernel QQ': matrix(QQ, [[2, -1]]).right_kernel(), 'kernel ZZ': matrix(ZZ, [[2, -1]]).right_kernel(), 'span ZZ': Z2.span([[2, 0], [0, 1]]), 'zero space': Q2.subspace([]), 'row space': matrix(QQ, [[1, 2], [2, 4]]).row_space(), 'GF(7)^2': GF(7)^2, 'zero lattice': Z2.span([])}
values = {'0': 0, '1': 1, 'QQ(0)': QQ(0), 'RR(0)': RR(0), 'int 0': int(0), 'float 0': float(0), 'None': None, "''": '', "'12'": '12', '[1, 2]': [1, 2], '(1, 2)': (1, 2), '[1/2, 1]': [1/2, 1], '[]': [], '[0, 0]': [0, 0], '{}': {},
  'ZZ (1, 2)': vector([1, 2]), 'QQ (1, 2)': vector(QQ, [1, 2]), 'QQ (1/2, 1)': vector(QQ, [1/2, 1]), 'RR (1, 2)': vector(RR, [1, 2]), 'RR (1/2, 1)': vector(RR, [1/2, 1]), 'RDF (1, 2)': vector(RDF, [1, 2]), 'CC (1, 2)': vector(CC, [1, 2]), 'AA (1, 2)': vector(AA, [1, 2]), 'QQbar (1, 2)': vector(QQbar, [1, 2]), 'GF(7) (1, 2)': vector(GF(7), [1, 2]), 'GF(5) (1, 2)': vector(GF(5), [1, 2]), '(1, 2, 3)': vector([1, 2, 3]), '()': vector([])}
for n, V in spaces.items(): print(n, 'has', [m for m, v in values.items() if v in V])
for R in (GF(2), GF(5), Zmod(4), Zmod(6), GF(4, 'u'), RR, QQ, AA):
    for e in ([2], [1], [0]): print(R, e, [vector(R, e) in W for W in (ZZ^1, (ZZ^1).span([[2]]), (ZZ^1).span([[1]]), QQ^1, (QQ^1).span_of_basis([[2]]), (ZZ^1).span([]))])
for n, V in spaces.items():
    for m in ('0', 'RR(0)', '[1, 2]', '(1, 2)', '[1/2, 1]', 'ZZ (1, 2)', 'QQ (1/2, 1)', 'RR (1, 2)'): print(n, m, out(lambda: V(values[m])), out(lambda: V.coordinates(values[m])))

# A vector of an integer module and one of a rational space with a basis of its own
s = (ZZ^1).gen(0) + (QQ^1).span_of_basis([[2]]).gen(0); print(s, s.parent().coordinates(s))
integer = {'e1': Z2.gen(0), 'span': Z2.span([[1, 2]]).gen(0), 'span 3': Z2.span([[3, 0]]).gen(0), 'own': Z2.span_of_basis([[2, 4]]).gen(0), 'own 2': Z2.span_of_basis([[1, 1], [0, 1]]).gen(0), 'plain': vector([1, 2])}
rational = {'e1': Q2.gen(0), 'own': Q2.span_of_basis([[2, 4]]).gen(0), 'own 2': Q2.span_of_basis([[2, 0], [0, 3]]).gen(1), 'own 5': Q2.span_of_basis([[0, 5]]).gen(0), 'subspace': Q2.subspace([[1, 2]]).gen(0), 'plain': vector(QQ, [1, 2])}
def parent(s): P = s.parent(); return s, P, P.coordinates(s)
for a, u in integer.items():
    for b, w in rational.items(): print(a, b, [out(lambda: parent(t)) for t in (u + w, w + u, u - w, w - u)])

# Decimals are the fractions they stand for
for n, r in {'0.1, 0.3': [[0.1, 0.3]], '1/2, 1/4': [[0.5, 0.25]], 'RR(1/3)': [[RR(1/3), 1.0]], 'pi': [[RR(pi), 1]], 'float': [[float(0.1), float(0.3)]], 'RDF': [[RDF(0.1), RDF(0.3)]], 'mixed': [[0.1, 3/10]], 'dependent': [[0.1, 0.3], [1, 3]], 'small': [[1e-20, 3e-20]], 'long': [[0.123456789012, 1]]}.items():
    print(n, out(lambda: Q2.span_of_basis(r)), out(lambda: Q2.span(r)), out(lambda: vector([1, 3]) in Q2.span_of_basis(r)), out(lambda: Q2(r[0])), out(lambda: Q2.coordinates(r[0])))

# Ranks given as other numbers; coordinates of the wrong length
for r in (1.0, 2.0, 1.5, RDF(2), float(2), 3/2, -1, AA(2), SR(2)): print(r, *[out(f) for f in (lambda: FreeModule(ZZ, r), lambda: FreeModule(QQ, r), lambda: VectorSpace(QQ, r), lambda: VectorSpace(GF(5), r))])
for n in ('QQ^2', 'ZZ^2', 'subspace', 'own basis', 'span ZZ', 'zero lattice'):
    for v in ([], [1], [1, 2, 3], vector([1]), 1): print(n, v, out(lambda: spaces[n].coordinates(v)), out(lambda: spaces[n].coordinate_vector(v)))

# Morphisms of modules with a basis
E = CombinatorialFreeModule(QQ, [1, 2]); F = CombinatorialFreeModule(QQ, ['a']); f = E.module_morphism(lambda i: i*F.term('a'), codomain=F); g = E.module_morphism(diagonal=lambda i: 2*i, codomain=E)
print(out(lambda: (f.domain(), f.codomain(), f.on_basis()(2), f(E.term(2)))), out(lambda: (g.on_basis()(2), g(E.term(2)), g.parent().domain(), Hom(E, F).codomain())), out(lambda: len({f, g})), out(lambda: E.module_morphism(diagonal=1, codomain=E)))
