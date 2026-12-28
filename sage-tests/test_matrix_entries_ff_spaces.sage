# Which vectors are in the row and column spaces of matrices over the fractions of GF(5)['x'], GF(2)['x'] and GF(9)['x'], the ring named;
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
        M = matrix(F, rows)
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
for name, M in (('x1', matrix(R, [[x, 1]])), ('1x0', matrix(R, [[1, x, 0]])), ('12', matrix(R, [[1, 2]])), ('two', matrix(R, [[x, x^2, 1], [1, x, 0]])), ('fractions', matrix(F, [[1, y, 0]]))):
    W = M.right_kernel()
    print(name, 'basis', [ask(lambda: w in W) for b in W.basis() for w in (b, vector(b), copy(b), b[:], W(b), W(vector(b)), list(b), tuple(b))], [ask(lambda: g in W) for g in W.gens()])
    b = W.basis()[0]; c = b + vector([1] + [0]*(W.degree() - 1))
    print(name, 'others', c in W, vector(list(c)) in W, ask(lambda: W(c)), ask(lambda: W([0]*W.degree())), 0 in W, 1 in W, b in matrix([[x, 1, 1, 1]]).right_kernel())
