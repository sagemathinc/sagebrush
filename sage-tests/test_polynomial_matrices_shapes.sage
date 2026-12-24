# Operands whose shapes don't fit are refused before their rings meet: with x in QQ[x],
# vector([x, 2, 3]) + vector([4, 5]) was (x + 4, 7).  For each pair of rings and each operator, the pairs of
# shapes that have a result, for all pairs of ten shapes; the same list for every pair of rings.
import operator as op
x = QQ['x'].gen(); y = QQ['x,y'].gen(1); g = GF(5)['x'].gen(); k = QuadraticField(2, 'k')['x'].gen()
P = [(x, QQ(2/3)), (QQ(2/3), x), (x, y), (y, x), (x, 1/(x + 1)), (1/y, x), (g, GF(5)(3)), (ZZ(2), g), (ZZ['x'].gen(), y), (k, x)]
O = [('+', op.add), ('-', op.sub), ('*', op.mul), ('dot', lambda a, b: a.dot_product(b)), ('cross', lambda a, b: a.cross_product(b)),
     ('stack', lambda a, b: a.stack(b))]
S = ['s', 'v1', 'v2', 'v3', 'm11', 'm12', 'm21', 'm22', 'm23', 'm32']

def make(e, s):
    if s == 's':
        return e
    z = e.parent()
    if s[0] == 'v':
        return vector([e] + [z(i) for i in range(1, int(s[1]))])
    m, n = int(s[1]), int(s[2])
    return matrix([[e if i == j else z(i + j) for j in range(n)] for i in range(m)])

def shape(v):
    return 'm%d%d' % v.dimensions() if hasattr(v, 'nrows') else 'v%d' % len(v) if hasattr(v, 'dot_product') else 's'

for name, f in O:
    seen = []
    for a, b in P:
        r = []
        for s in S:
            for t in S:
                if s == t == 's':
                    continue
                try:
                    r.append('%s,%s:%s' % (s, t, shape(f(make(a, s), make(b, t)))))
                except (TypeError, ArithmeticError, AttributeError):
                    pass
        if r not in seen:
            seen.append(r)
    print(name, len(seen), ' '.join(seen[0]))

# the two reports, and their relatives
A = matrix([[x, 1], [2, x]]); u = vector([x, 2, 3]); v = vector([4, 5])
def kind(f):
    try:
        return f()
    except (TypeError, ArithmeticError) as e:
        return type(e).__name__
print([kind(lambda: f(p, q)) for f in (op.add, op.sub, op.mul) for p, q in ((u, v), (v, u), (A, v), (v, A), (A, u), (u, A), (A, matrix([[4, 5]])))])
print(kind(lambda: vector([x]) + y), kind(lambda: y - vector([x])), kind(lambda: v.dot_product(x)), kind(lambda: matrix(QQ, [[1, 2]]).stack(x)))
print(u + vector([4, 5, 6]), u * vector([4, 5, 6]), A * v, v * A, A == matrix([[4, 5]]), u == v)
