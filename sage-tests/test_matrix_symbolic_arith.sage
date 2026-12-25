# Matrices and vectors over the symbolic ring with ones over AA, QQbar and the
# numerical fields: + - * / and ==, both ways round (expected: Sage 10.10).
def show(name, f):
    try:
        r = f()
        P = r.base_ring() if hasattr(r, 'base_ring') and not hasattr(r, 'is_relational') else None
        r = str(r).replace('\n', ';')
        print(name, '->', r, '|', P)
    except (TypeError, ValueError, ArithmeticError, AttributeError, NotImplementedError) as e:
        print(name, '->', type(e).__name__)

# (AA(3).sqrt() with an expression that isn't a number: a recorded deviation)
def left_out(a, b):
    return {a, b} & {'AA', 't', 'SR(s)'} and {a, b} & {'SR(pi)', 'SR(y)', 'pi', 'y'}

s = AA(3).sqrt(); t = AA(5).sqrt(); i = QQbar(I); y = var('y')
sym = {'SR(s)': matrix(SR, [[s]]), 'SR(pi)': matrix([[pi]]), 'SR(y)': matrix([[y]]), 'SR(2)': matrix(SR, [[2]]), 'SR(i)': matrix(SR, [[i]])}
num = {'AA': matrix([[t]]), 'QQbar': matrix([[i]]), 'RR': matrix(RR, [[2]]), 'RDF': matrix(RDF, [[2]]), 'CC': matrix(CC, [[I]]), 'QQ': matrix([[1/2]]), 'ZZ': matrix([[2]])}
symv = {'SR(s)': vector(SR, [s]), 'SR(pi)': vector([pi]), 'SR(2)': vector(SR, [2])}
numv = {'AA': vector([t]), 'QQbar': vector([i]), 'RR': vector(RR, [2]), 'QQ': vector([1/2]), 'ZZ': vector([2])}
syms = {'pi': pi, 'y': y, 'SR(2)': SR(2)}
nums = {'t': t, 'i': i, 'RR(2)': RR(2), '1/2': 1/2, '2': 2}

print('matrices')
for a, A in sym.items():
    for b, B in num.items():
        if left_out(a, b):
            continue
        for n, U, V in ((a + ', ' + b, A, B), (b + ', ' + a, B, A)):
            show(n + ' +', lambda: U + V)
            show(n + ' -', lambda: U - V)
            show(n + ' *', lambda: U * V)
            show(n + ' ==', lambda: (U == V, U != V))
print('vectors')
for a, A in symv.items():
    for b, B in numv.items():
        if left_out(a, b):
            continue
        for n, U, V in ((a + ', ' + b, A, B), (b + ', ' + a, B, A)):
            show(n + ' +', lambda: U + V)
            show(n + ' -', lambda: U - V)
            show(n + ' *', lambda: U * V)
            show(n + ' ==', lambda: (U == V, U != V))
print('a matrix and a vector')
for a, A in sym.items():
    for b, B in numv.items():
        if left_out(a, b):
            continue
        show(a + ', ' + b, lambda: A * B)
        show(b + ', ' + a, lambda: B * A)
for a, A in num.items():
    for b, B in symv.items():
        if left_out(a, b):
            continue
        show(a + ', ' + b, lambda: A * B)
        show(b + ', ' + a, lambda: B * A)
print('scalars')
for D, E in ((num, syms), (numv, syms), (sym, nums), (symv, nums), ({'AA': num['AA'], 'QQbar': num['QQbar']}, {'i': i, 'RR(2)': RR(2), '2': 2}), ({'AA': numv['AA'], 'QQbar': numv['QQbar']}, {'i': i, 'RR(2)': RR(2), '2': 2})):
    for a, A in D.items():
        for b, c in E.items():
            if left_out(a, b):
                continue
            show(a + ', ' + b + ' *', lambda: A * c)
            show(b + ', ' + a + ' *', lambda: c * A)
            show(a + ', ' + b + ' /', lambda: A / c)
            show(a + ', ' + b + ' ==', lambda: (A == c, c == A))
            if D is not numv and D is not symv:
                show(a + ', ' + b + ' +', lambda: A + c)
                show(b + ', ' + a + ' -', lambda: c - A)

print('the ring stays symbolic, so a later join keeps the exact entry')
C = matrix([[s]]); A = matrix(SR, [[s]])
print(A == C, C == A, (A * C + A).base_ring(), C.change_ring(SR).base_ring(), C.change_ring(SR) == A, (A + C).augment(matrix(RR, [[1/2]])))
print((vector(SR, [1, 2]) * matrix([[1, 2], [3, 4]])).base_ring(), (matrix(QQ, 2, 2) * vector(SR, [1, 2])).base_ring(), (vector(SR, [2, 4]) / 2).base_ring(), (matrix(SR, 0, 2) * vector([1, 2])).base_ring())

print('methods of a matrix or vector over AA or QQbar')
P = matrix([[s, 1], [0, s]]); v = vector([s, 1]); w = vector([i, 0])
print(P.dict(), w.dict(), P.dense_matrix() == P, P.is_mutable(), v.subs(x=1))
print(P.apply_map(lambda t: t + 1), P.apply_map(lambda t: 2, ZZ).base_ring(), matrix([[i]]).apply_map(lambda t: t + pi).base_ring())
print(v.n(), w.n(30), v.numerical_approx(digits=10), v.n().parent())
print((v * i).base_ring(), i * v, v / i, v * RR(2), (v * RDF(2)).base_ring())
show('hash', lambda: hash(v))

print('an algebraic entry is rounded only where it meets a nonzero inexact one')
A = matrix(SR, [[s, 0], [3, s]]); B = matrix(RR, [[0, 1], [0, 0]]); O = zero_matrix(RR, 2)
print((A + B).rank(), (B + A).rank(), (A + B).det(), (B + A).det(), A.rank(), bool(A.det() == 3))
print(A + B, A - B, A * B, B * A, A * identity_matrix(RR, 2))
print(A + O == A, O + A == A, A - O == A, A * O, bool((A + zero_matrix(CC, 2))[0, 0]^2 == 3), bool((A + zero_matrix(RDF, 2))[1, 1]^2 == 3))
print(vector(SR, [s, 1]) + vector(RR, [0, 1]), vector(SR, [s, 1]) * B, B * vector(SR, [s, 1]), matrix(SR, [[s, pi]]) + matrix(RR, [[0, 0]]))
print(A == A + O, matrix(SR, [[s]]) == RR(s), matrix(SR, [[s]]) == matrix(RR, [[s]]), matrix(SR, [[s]]) == RR(2), matrix(SR, [[RR(s)]]) == matrix(SR, [[s]]))
print('matrices over AA and QQbar with numerical ones')
for a, U in (('AA', matrix([[s, 0], [2, s]])), ('QQbar', matrix([[i, 1], [2, s]]))):
    for b, V in (('RR', matrix(RR, [[0, 1], [2, 1/2]])), ('RDF', matrix(RDF, [[0, 1], [2, 1/2]])), ('CC', matrix(CC, [[0, 1], [I, 1/2]])), ('CDF', matrix(CDF, [[0, 1], [I, 1/2]])), ('RealField(30)', matrix(RealField(30), [[0, 1], [2, 1/2]]))):
        for n, X, Y in ((a + ', ' + b, U, V), (b + ', ' + a, V, U)):
            show(n + ' +', lambda: X + Y)
            show(n + ' -', lambda: X - Y)
            show(n + ' *', lambda: X * Y)
