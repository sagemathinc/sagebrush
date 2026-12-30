# every operation on A.stack(B) and A.augment(B) as on the same matrix typed in, over 21 rings of coefficients:
# fractions of polynomials and quotient rings (in four files, test_matrix_joins_operations*.sage); the .out files have the answers of Sage 10.10
from copy import copy
def ask(name, f):
    try: r = str(f()).replace('\n', ' ')
    except Exception as e: r = '!' + type(e).__name__
    print(name, '|', r, flush=True)
def text(r):
    if isinstance(r, (list, tuple)): return [text(x) for x in r]
    if hasattr(r, 'nrows'): return [[str(x) for x in v] for v in r.rows()]
    return str(r)
def answer(f, M):
    try: return str(text(f(M)))
    except Exception as e: return '!' + type(e).__name__
def changed(k, x):
    def f(M): N = copy(M); N[k] = x; return N
    return f
BASES = [('ZZ', ZZ), ('QQ', QQ), ('GF2', GF(2)), ('GF5', GF(5)), ('GF7', GF(7)), ('GF4', GF(4, 'a')), ('GF25', GF(25, 'c')), ('Z6', Zmod(6)), ('RR', RR), ('RR100', RealField(100)), ('RDF', RDF), ('CC', CC), ('CDF', CDF), ('AA', AA), ('QQbar', QQbar),
         ('Qs2', QuadraticField(2, 's')), ('Qi', QuadraticField(-1, 'i')), ('C5', CyclotomicField(5)), ('RIF', RIF), ('Qp5', Qp(5, 6)), ('Zp5', Zp(5, 6))]
KINDS = {'series': lambda B: PowerSeriesRing(B, 'q'), 'Laurent': lambda B: LaurentSeriesRing(B, 'q'), 'polynomials': lambda B: PolynomialRing(B, 'x'), 'in x, y': lambda B: PolynomialRing(B, 'x, y'), 'fractions': lambda B: PolynomialRing(B, 'x').fraction_field(),
         'quotient': lambda B: PolynomialRing(B, 'x').quotient(PolynomialRing(B, 'x').gen()^2 + 1, 'w')}
def joined(P, e, g):
    rows = [[P(e), P(g), P(1)], [P(1), P(g), P(2)]]
    return matrix(rows), matrix(rows[:1]).stack(matrix(rows[1:])), matrix([r[:2] for r in rows]).augment(matrix([r[2:] for r in rows]))

# --- the operations: few over every ring, all over some
s2 = lambda M: M[:2, :2]
NUM = (2, -3, int(3), 1/2, 2.5, float(2.5), RDF(1.5), RealField(100)(1.5), CC(1, 2), CDF(1, 2), I, RIF(3), AA(2).sqrt(), QQbar(-2).sqrt(), QuadraticField(2, 's').gen(), GF(5)(3), pi, 0, True)
def numbers(NUM, O):
    for i, c in enumerate(NUM):
        n = '%s %s' % (i, c)
        for o, f in (('M*', lambda M, c=c: M*c), ('*M', lambda M, c=c: c*M), ('M/', lambda M, c=c: M/c), ('+', lambda M, c=c: s2(M) + c), ('-M', lambda M, c=c: c - s2(M)), ('==', lambda M, c=c: [s2(M) == c, c == s2(M)])): O[o + ' ' + n] = f
def few(P, e, g):
    O = {'-M/2': lambda M: -M/2, '(M+M)/2': lambda M: (M + M)/2, 'M*M/4': lambda M: s2(M)*s2(M)/4, 'M/3': lambda M: M/int(3), 'P': lambda M: M.change_ring(P), 'QQ[[q]]': lambda M: M.change_ring(QQ[['q']]), 'RR[[q]]': lambda M: M.change_ring(RR[['q']]), 'Laurent': lambda M: M.change_ring(LaurentSeriesRing(QQ, 'q')), 'SR': lambda M: M.change_ring(SR),
         'M(1)': lambda M: M(1), 'subs': lambda M: M.subs(x=2), 'apply_map': lambda M: M.apply_map(lambda t: t + t), 'det': lambda M: s2(M).det(), 'inverse': lambda M: s2(M).inverse(), '^3': lambda M: s2(M)^3, '^-1': lambda M: s2(M)^-1, 'trace': lambda M: s2(M).trace()/2, 'copy': lambda M: [copy(M) == M, M != M, M == 0], 'T': lambda M: M*M.T,
         'rows': lambda M: [M[0]/2, M.row(0)*2.5, M.rows()[0]*M.rows()[1], M.column(1)*g, M[:, 1], M.list()[1] + 1], 'M*g': lambda M: M*g, 'M/g': lambda M: M/g}
    numbers((2, 2.5, RIF(3), I), O); return O
def all_of(P, e, g):
    O = few(P, e, g); numbers(NUM, O)
    for n in ('nrows', 'ncols', 'dimensions', 'rows', 'columns', 'list', 'dict', 'is_square', 'str', 'subdivisions', 'transpose', 'rank', 'pivots', 'right_kernel_matrix', 'is_zero', 'echelon_form', 'rref', 'smith_form', 'is_symmetric', 'diagonal', 'denominator', 'is_mutable', 'left_nullity', 'right_nullity', 'hermite_form', 'LU', 'elementary_divisors', 'variables', 'expand', 'dense_matrix'):
        O[n] = lambda M, n=n: getattr(M, n)()
    for n in ('is_square', 'rank', 'det', 'charpoly', 'minpoly', 'is_invertible', 'is_singular', 'adjugate', 'eigenvalues', 'is_symmetric', '__invert__', 'norm'): O['square ' + n] = lambda M, n=n: getattr(s2(M), n)()
    O.update({'iter': lambda M: [list(r) for r in M], '[1:, :2]': lambda M: M[1:, :2], 'parts': lambda M: M.matrix_from_rows_and_columns([1, 0], [1]), 'block': lambda M: block_matrix([[M, M]]), 'block diagonal': lambda M: block_diagonal_matrix(M, matrix([[1]])), 'matrix(M)': matrix, 'stack v': lambda M: M.stack(vector([1, 2, 3])), 'sum': lambda M: sum([M, M, M]),
              '^0': lambda M: s2(M)^0 == 1, '^-2': lambda M: s2(M)^-2, 'hash': lambda M: (lambda N: (N.set_immutable(), hash(N) == hash(N))[1])(copy(M)), 'lines': lambda M: (lambda N: (N.subdivide([1], [1]), N.str())[1])(copy(M))})
    for i, A in enumerate((matrix(ZZ, 2, 2, [1, 2, 3, 5]), matrix(QQ, 2, 2, [1/2, 2, 3, 5]), matrix(RR, 2, 2, [1.5, 2, 3, 5]), matrix(GF(5), 2, 2, [1, 2, 3, 4]), matrix(CC, 2, 2, [CC(1, 2), 2, 3, 5]), matrix([[RIF(1), 2], [3, 5]]), matrix(SR, 2, 2, [pi, 2, 3, 5]), matrix([[g, e], [1, g]]), matrix([[g, e]]).stack(matrix([[1, g]])), matrix([[QQ['x'].gen(), 1], [1, 2]]))):
        for o, f in (('A*M', lambda M, A=A: A*M), ('M*A', lambda M, A=A: s2(M)*A), ('A+M', lambda M, A=A: A + s2(M)), ('M-A', lambda M, A=A: s2(M) - A), ('==', lambda M, A=A: [A == s2(M), s2(M) == A, s2(M) != A]), ('M/A', lambda M, A=A: s2(M)/A), ('solve', lambda M, A=A: s2(M).solve_right(A)), ('A solve', lambda M, A=A: A.solve_right(M)), ('augment', lambda M, A=A: M.augment(A)), ('A stack', lambda M, A=A: A.stack(s2(M)))): O['%s %s' % (o, i)] = f
    for i, v in enumerate((vector(ZZ, [1, 2]), vector(QQ, [1/2, 2]), vector(RR, [1.5, 2]), vector(GF(5), [1, 2]), vector(SR, [pi, 2]), vector([g, e]))):
        for o, f in (('v*M', lambda M, v=v: v*M), ('M*v', lambda M, v=v: s2(M)*v), ('solve v', lambda M, v=v: s2(M).solve_right(v)), ('augment v', lambda M, v=v: M.augment(v))): O['%s %s' % (o, i)] = f
    return O
ALL = (('series', 'QQ'), ('series', 'RR'), ('series', 'GF7'), ('Laurent', 'RIF'), ('Laurent', 'CC'), ('polynomials', 'Qp5'), ('quotient', 'QQ'))
def worse(O, T, M):  # the operations that the typed matrix answers and the joined one refuses, or answers otherwise
    return [n for n, f in O.items() for t in (answer(f, T),) if t[0] != '!' and answer(f, M) != t]
for kind in ('fractions', 'quotient'):
    for b, B in BASES:
        if (kind, b) in (('fractions', 'Z6'),) or kind == 'fractions' and b in ('RDF', 'CC', 'CDF', 'RIF', 'Qp5', 'Zp5') or b == 'RIF' and kind not in ('series', 'Laurent') or kind == 'in x, y' and b in ('Qp5', 'Zp5') or kind == 'quotient' and b not in ('ZZ', 'QQ', 'GF2', 'GF5', 'GF7', 'GF4', 'GF25', 'Z6', 'AA', 'QQbar'): continue
        P = KINDS[kind](B); g = P.gens()[0]; e = 1 + g; T, J, A = joined(P, e, g); O = (all_of if (kind, b) in ALL else few)(P, e, g)
        ask('%s over %s' % (kind, b), lambda: [worse(O, T, J), worse(O, T, A)])
