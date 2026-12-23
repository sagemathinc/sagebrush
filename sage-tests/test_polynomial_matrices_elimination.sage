# Inverses, solutions, echelon forms, ranks and pivots of matrices over K[x, y] (and ZZ[x, y]) and their fractions.
# (The base rings only over QQ: Sagebrush keeps the others over SR.)
def r(n, f):
    try: s = str(f())
    except Exception as e: s = type(e).__name__
    print(n, s)
K.<a> = QuadraticField(2)
for n, R in (('QQ', QQ['x,y']), ('GF5', GF(5)['x,y']), ('K', K['x,y']), ('ZZ', ZZ['x,y']), ('GF4', GF(4,'c')['x,y'])):
    p, q = R.gens(); one = R(1)
    A = matrix([[1, p], [0, 1]]); B = matrix([[p, 1], [1, q]]); C = matrix([[p, q], [p^2, p*q]]); D = matrix([[p, q, 1], [1, p, q]])
    I = matrix([[1/p, 1], [1, q]])
    for m in ('inverse()', 'rref()', 'rank()', 'pivots()', 'nullity()', 'is_invertible()', 'subs(x=2)', 'det()', 'solve_right(vector([0, 1]))', 'solve_left(vector([0, 1]))',
              'solve_right(vector([p, 1]))', 'solve_right(vector([1/p, 1]))', 'solve_right(vector([p, p*p]))', 'solve_right(B)', 'solve_right(vector([1]))', 'echelon_form()'):
        for s, M in (('A', A), ('B', B), ('C', C), ('D', D), ('I', I)):
            if n != "QQ" and "subs" in m or n == "ZZ" and (m == 'echelon_form()' or s in 'BDI' and m in ('rank()', 'pivots()', 'nullity()')): continue  # (refused by one of the two)
            def f():
                v = eval('M.' + m)
                if n == 'QQ' and hasattr(v, 'base_ring') and hasattr(v, 'list') and s != 'I' and 'subs' not in m: return v.list(), v.base_ring()
                return v.list() if hasattr(v, 'list') and hasattr(v, 'base_ring') and m != 'det()' else v
            r('%s %s.%s' % (n, s, m), f)
    print(n, B*B.inverse() == 1, B*B.solve_right(vector([p, q])) == vector([p, q]), (~A)^2 == A^-2, D*D.solve_right(B) == B)
w = GF(5)['x'].gen(); W = matrix([[w, 1], [1, w]]); print(W.adjugate(), W*W.adjugate() == W.det()*identity_matrix(2), matrix([[1, w], [0, 1]]).adjugate())
for n, R in (('QQ', QQ['x,y']), ('GF5', GF(5)['x,y']), ('K', K['x,y']), ('ZZ', ZZ['x,y'])):
    p, q = R.gens(); f = p*q/q
    print(n, matrix([[1/p, q]]) == matrix([[1/p, q]]), matrix([[f, q]]) == matrix([[p, q]]), matrix([[p, q]]) != matrix([[f, q]]), matrix([[f, 1/p]]) == matrix([[p, 1/p]]), matrix([[f, q]]) == matrix([[q, q]]))
    print(n, matrix([[1/p, q]]).stack(vector([p, q])).list(), matrix([[p, q]]).stack(vector([1/p, p/q])).list(), matrix([[p, q]]).augment(matrix([[1, 1/q]])).list())
