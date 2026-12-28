# Kernels, row spaces and column spaces of matrices of polynomials and of their fractions: which vectors are in them.
# The ring is named, matrix(R, ...). Rows printed by Sage 10.10. SKIP: what is refused here or differs, with the reasons in the deviations file.
R = QQ['x']; x = R.gen(); F = R.fraction_field(); y = F.gen();
SKIP = set('''1x0 right_kernel basis in; 1x0 right_kernel f1/x; 1x0 right_kernel sums in; two right_kernel basis in; two right_kernel f1/x; two right_kernel sums
in; x1 right_kernel f1/xx'''.replace('\n', ' ').split('; '))
Ms = {'12': matrix(R, [[1, 2]]), 'x1': matrix(R, [[x, 1]]), '1x0': matrix(R, [[1, x, 0]]), 'two': matrix(R, [[x, x^2, 1], [1, x, 0]]), 'c120': matrix(R, [[1, 2, 0]]),
      'F12': matrix(F, [[1, 2]]), 'Fx1': matrix(F, [[y, 1]]), 'F10': matrix(F, [[1, 0]]), 'F1x0': matrix(F, [[1, y, 0]]), 'F120': matrix(F, [[1, 2, 0]]), 'Frk1': matrix(F, [[1/y, 2, 3], [1, 2*y, 3*y]]),
      'F0': matrix(F, 2, 2, 0), 'Fno': matrix(F, 0, 2), 'Fdiag': matrix(F, [[1, y], [y, y^2 + 1]]), 'QF': matrix(QQ, [[1, 2]]).change_ring(F), 'QR': matrix(QQ, [[1, 2]]).change_ring(R)}
def vectors(n):
    pad = [0]*(n - 2)
    if n == 1:
        return {'0': vector([0]), '1': vector([1]), 'x': vector([x])}
    return {'0': vector([0]*n), 'q0': vector(QQ, [0]*n), 'x0': vector(R, [0]*n), 'f0': vector(F, [0]*n), 'gf0': vector(GF(5), [0]*n), '2-1': vector([2, -1] + pad), '-1x': vector([-1, x] + pad),
            '-x1': vector([-x, 1] + pad), 'x-xx': vector([x, -x^2] + pad), 'f-x1': vector([-y, 1] + pad), 'f1/x': vector([1, -1/y] + pad), 'f1/xx': vector([1/y, -1] + pad), '12': vector([1, 2] + pad),
            '1/2': vector([1/2, 1] + pad), 'zx': vector(ZZ['x'], [-ZZ['x'].gen(), 1] + pad), 'gf': vector(GF(5), [2, 4] + pad), 'end': vector([0]*(n - 1) + [1]), 'endx': vector([0]*(n - 1) + [x]),
            'long': vector([0]*(n + 1)), 'list': [0]*n, 'zero': 0, 'one': 1}

def show(name, f):
    if name in SKIP:
        return
    try:
        r = str(f()).replace('\n', ' / ')
    except Exception:
        r = 'refused'
    print(name, '|', r)

for m, M in Ms.items():
    field = M.base_ring().is_field()  # (of polynomials: only what is in the kernels)
    for k in ('right_kernel', 'left_kernel', 'row_space', 'column_space')[:4 if field else 2]:
        V = lambda: getattr(M, k)()
        n = M.ncols() if k in ('right_kernel', 'row_space') else M.nrows()
        a = m + ' ' + k
        if field:
            show(a, V)
            show(a + ' base', lambda: V().base_ring())
        show(a + ' dim', lambda: (V().dimension(), V().degree(), V() == V()))
        show(a + ' basis in', lambda: [b in V() for b in V().basis()])
        show(a + ' sums in', lambda: [2*b in V() for b in V().basis()] + [vector([x*c for c in b]) in V() for b in V().basis()])
        for v, w in vectors(n).items():
            show(a + ' ' + v, lambda: w in V())
    if field:
        show(m + ' rows in', lambda: [r in M.row_space() for r in M.rows()] + [c in M.column_space() for c in M.columns()])
