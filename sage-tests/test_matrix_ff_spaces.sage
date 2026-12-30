# Which vectors are in the row and column spaces of matrices over the fractions of GF(5)['x'], GF(2)['x'] and GF(9)['x'];
# and that a vector of our own basis is in its space. Rows printed by Sage 10.10. SKIP: refused here, as the deviations file says.
SKIP = set()

def ask(f):
    try:
        return str(f()).replace('\n', ' / ')
    except Exception:
        return 'refused'

def vectors(K):
    p = K.characteristic(); k = GF(p); z = ZZ['x'].gen(); r = k['x'].gen(); s = K['x'].gen(); t = K['x'].fraction_field().gen(); q = QQ['x'].gen()
    return {'zero': [vector([0, 0]), vector(QQ, [0, 0]), vector(k, [0, 0]), vector(K, [0, 0]), vector(k['x'], [0, 0]), vector(ZZ['x'], [0, 0]), vector([0*t, 0*t])],
            'ZZ': [vector([1, 2]), vector([2, 4]), vector([1, 0]), vector([0, 1]), vector([1, 1]), vector([2, -1]), vector([5, 0]), vector([6, 7]), vector([p, 1]), vector([p, 2*p]), vector([1, 2, 0])],
            'QQ': [vector(QQ, [1, 2]), vector([1/7, 2/7]), vector([1/7, 1]), vector(QQ, [2, 1])],
            'GF(p)': [vector(k, [1, 2]), vector(k, [1, 0]), vector(k, [1, 1]), vector(k, [2, -1])], 'K': [vector(K, [1, 2]), vector(K, [1, 1]), vector([K.gen(), 2*K.gen()]), vector([K.gen(), 1])],
            'GF(p)[x]': [vector([r, 2*r]), vector([-1, r]), vector([r, 1]), vector([r^2, r]), vector(k['x'], [1, 2])], 'K[x]': [vector([s, 2*s]), vector([-1, s]), vector([s, 1])], 'ZZ[x]': [vector([z, 2*z]), vector([z, 7*z]), vector([-1, z]), vector([z, 1])],
            'fractions': [vector([1/t, 2/t]), vector([1, 1/t]), vector([-1/t, 1]), vector([t, 1/t])], 'QQ[x]': [vector([q, 2*q]), vector(QQ['x'], [0, 0])], 'GF(7)': [vector(GF(7), [0, 0]), vector(GF(7), [1, 2]), vector(GF(7)['x'], [0, 0])],
            'other': [vector(k['y'], [0, 0]), vector(ZZ['y'], [1, 2]), vector(RR, [0, 0]), vector(RR, [1, 2]), vector(SR, [0, 0])], 'no vector': [0, 1, [0, 0], (0, 0), [1, 2], (1, 2), 'ab', None]}

for name, K in (('GF(5)', GF(5)), ('GF(2)', GF(2)), ('GF(9)', GF(9, 'a'))):
    F = K['x'].fraction_field(); x = F.gen()
    Ms = {'12': [[1, 2]], 'x1': [[x, 1]], 'xx': [[x, 2*x], [1, 2]], '1/x': [[x, 0], [0, 1/x]], 'columns': [[1, 2, x], [2, 4, 2*x]], '0': [[0, 0]]}
    for m, rows in Ms.items():
        M = matrix([[F(c) for c in r] for r in rows])
        for k in ('row_space', 'column_space'):
            V = ask(lambda: getattr(M, k)().degree())
            if V != '2':
                continue
            V = getattr(M, k)()
            for n, vs in vectors(K).items():
                if ' '.join((name, m, k, n)) not in SKIP:
                    print(name, m, k, n, '|', [ask(lambda: v in V) for v in vs])
            if ' '.join((name, m, k, 'basis')) not in SKIP:
                print(name, m, k, 'basis', '|', [ask(lambda: w in V) for b in V.basis() for w in (b, vector(b), 2*b, x*b, b/x, vector(list(b)), V(b), copy(b), b[:])], V.dimension(), all(r in V for r in V.basis_matrix().rows()))

R = QQ['x']; x = R.gen(); F = R.fraction_field(); y = F.gen()
for name, M in (('x1', matrix([[x, 1]])), ('1x0', matrix([[1, x, 0]])), ('12', matrix([[R(1), 2]])), ('two', matrix([[x, x^2, 1], [1, x, 0]])), ('fractions', matrix([[1, y, 0]]))):
    W = M.right_kernel()
    print(name, 'basis', [ask(lambda: w in W) for b in W.basis() for w in (b, vector(b), copy(b), b[:], W(b), W(vector(b)), list(b), tuple(b))], [ask(lambda: g in W) for g in W.gens()])
    b = W.basis()[0]; c = b + vector([1] + [0]*(W.degree() - 1))
    print(name, 'others', c in W, vector(list(c)) in W, ask(lambda: W(c)), ask(lambda: W([0]*W.degree())), 0 in W, 1 in W, b in matrix([[x, 1, 1, 1]]).right_kernel())

# The methods that take a vector: its entries come into the space's ring first, those of a vector for coordinates only where
# its ring goes there; also over the fractions of GF(7)['x'] and QQ['x'], and kernels.
def of(c):
    return c, c.base_ring()

METHODS = (('coordinates', lambda V, v: V.coordinates(v)), ('coordinate_vector', lambda V, v: of(V.coordinate_vector(v))), ('call', lambda V, v: of(V(v))),
           ('subspace', lambda V, v: V.subspace([v]).basis()), ('span', lambda V, v: V.span([v, v]).basis()))

def typed(K, F):
    p = K.characteristic() or 5; k = GF(p) if K is not QQ else QQ; z = ZZ['x'].gen(); r = k['x'].gen(); t = F.gen(); q = QQ['x'].gen(); o = GF(3)
    return {'ZZ': [vector(c) for c in ([0, 0], [1, 2], [p, 2*p], [-1, -2], [3, 1], [p, 0], [1, 1], [10, 7], [1, 2, 0])], 'QQ': [vector(QQ, c) for c in ([0, 0], [1, 2], [1/11, 2/11], [p, 2*p], [-1/3, -2/3])],
            'GF(p)': [vector(k, c) for c in ([0, 0], [1, 2], [1, 1], [-1, -2])], 'ZZ[x]': [vector(ZZ['x'], c) for c in ([0, 0], [1, 2], [z, 2*z], [p*z, z], [-1, z], [z, 1])],
            'GF(p)[x]': [vector(k['x'], c) for c in ([0, 0], [1, 2], [r, 2*r], [-1, r], [r, 1])], 'fractions': [vector(F, c) for c in ([0, 0], [1, 2], [1/t, 2/t], [-1/t, 1], [t, 1/t])],
            'QQ[x]': [vector(QQ['x'], c) for c in ([0, 0], [1, 2], [q, 1])], 'GF(3)': [vector(o, [0, 0]), vector(o, [1, 2]), vector(o['x'], [1, 2])], 'lists': [[0, 0], [1, 2], (p, 2*p), [-1, -2], [3, 1], [z, 2*z], [1/t, 2/t], [1/11, 2/11], ['1', '2'], [1], [1, 2, 3], 0, 1]}

def table(name, V, vs):
    print(name, V.basis())
    for n, l in vs.items():
        for m, f in METHODS:
            print(name, n, m, '|', [ask(lambda: f(V, v)) for v in l])

for name, K in (('GF(2)', GF(2)), ('GF(5)', GF(5)), ('GF(7)', GF(7)), ('QQ', QQ)):
    F = K['x'].fraction_field(); x = F.gen()
    for m, rows in (('x 2x', [[x, 2*x]]), ('x 1', [[x, 1]]), ('full', [[x, 1], [1, x]]), ('columns', [[1, 2, x], [2, 4, 2*x]]), ('0', [[0, 0]])):
        M = matrix([[F(c) for c in r] for r in rows])
        for k in ('row_space', 'column_space', 'right_kernel')[:3 if K is QQ else 2]:
            if getattr(M, 'nrows' if k == 'column_space' else 'ncols')() == 2:
                table(' '.join((name, m, k)), getattr(M, k)(), typed(K, F))
    V = matrix([[x, F(0), F(1)], [F(0), F(1), F(2)], [F(0), F(0), x]]).row_space(); A = V.subspace(V.basis()[:1])
    print(name, V.coordinates(vector([5, 7, 9])), V.coordinates([x, 2, 1/x]), A.basis(), A == V, V.span(V.basis()) == V, V.subspace(V) == V, V.span([]).dimension(), V.span([[x, x^2, 1], [1, x, 1]]).basis())
    if K is not QQ and K is not GF(2):
        for L in (QuadraticField(2, 'a'), QuadraticField(-1, 'i'), CyclotomicField(5)):
            print(name, L.degree(), [ask(lambda: v in W) for W in (V, matrix([[x, F(1)]]).row_space()) for v in (vector(L, [0]*W.degree()), vector(L, [1, 2, 0][:W.degree()]), vector([L.gen()] + [0]*(W.degree() - 1)))])

W = matrix([[R.gen(), 1]]).right_kernel(); b = W.basis()[0]
print([ask(lambda: W.coordinates(v)) for v in (b, vector(b), [0, 0], 0, vector([0, 0]), vector([1, 2]), vector([1]))], ask(lambda: matrix([[R(0), R(0)]]).right_kernel().coordinates(vector([1, x]))))
