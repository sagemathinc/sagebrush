# The entries of vector(R, ...) as R converts them: strings, residues, None, intervals
def show(f):
    try:
        r = f()
    except (TypeError, ZeroDivisionError) as e:
        r = type(e).__name__
    print(r)

R = QQ['x,y']
# a string: x^2/2 is (x^2)/2
for s in ['x^2/2 + y', '(x+y)^3/3', 'x*y/2/3', '-x^2/4', '4/2*x', 'x^(4/2)', '1/2/2', 'x/y', 'x/(y-y)', '0.1*x', '1.5', 'z', 'x y']:
    show(lambda: R(s))
    show(lambda: vector(R, [s, 1]))
show(lambda: vector(R, 2, ['x^2/2', 1]))
show(lambda: vector(R, {1: 'x^2/2'}))
for S in [ZZ['x,y'], GF(5)['x,y'], RR['x,y'], RDF['x,y']]:
    for s in ['x^2/2 + y', 'x*y/3', 'x/2', '-x^2/4', 'x // 2']:
        if S.base_ring() is ZZ or 'x // 2' != s:
            show(lambda: vector(S, [s, 1]))
show(lambda: GF(4, 'a')['x,y']('a*x + x/3'))
show(lambda: QQ['t']['x,y']('t*x/2 + 1.5'))
F = Frac(R)
for s in ['x/y', 'x^-1', '(x^2-y^2)/(x-y)', '3^-1']:
    show(lambda: vector(F, [s, 1]))
# a residue by its representative, None as 0, an interval that is one number
for S in [R, QuadraticField(2, 'a')['x,y'], QQ['t']['x,y'], F]:
    show(lambda: vector(S, [GF(5)(3), Zmod(6)(5), GF(2)(1), AA(2), None]))
show(lambda: vector(R, [RIF(1), 1]))
show(lambda: vector(R, [GF(4, 'a').gen(), 1]))
show(lambda: vector(R, [AA(2).sqrt(), 1]))

# intervals: a real number is the point it is
for x in [RIF(0.1), RIF(RR(0.1)), RIF(float(0.1)), RIF('0.1'), RIF(1/3), RIF(0.1, 0.2), RealIntervalField(100)(0.1)]:
    print(x, x.endpoints(), x == x, x - x == 0)
for K in [RIF, RealIntervalField(100)]:
    v = vector(K, [0.1, 1])
    print(v, v == v, v != v, v - v == 0, v - v, 2*v, v + v, v[1]*v)
    for w in [v + v, 2*v, v/2, -v, v + vector(QQ, [1, 2]), 0*v]:
        print(w.base_ring() is K or w.base_ring() == K)
    print(vector(K, [1, 2]) == vector(QQ, [1, 2]), vector(K, [1, 2]) == vector([1, 3]), v == vector(list(v)))
    v = vector(K, [1/3, 1])
    print(v == v, v != v)

# the ring kept, and == with rational vectors, over Laurent series and a quotient ring
L.<s> = LaurentSeriesRing(QQ)
Q.<b> = QQ['t'].quotient(QQ['t'].gen()^2 + 1)
for K, g in [(L, 1/s), (Q, b)]:
    v = vector(K, [g, 1])
    for w in [v + v, 2*v, v*2, v/2, v - v, g*v, v + vector(QQ, [1, 2])]:
        print(w, w.base_ring() is K)
    print(v == v, vector(K, [1, 0]) == vector(QQ, [1, 0]), v == vector([1, 2]), v == vector(list(v)))

# == and != between vectors over two rings: where Sage has a ring that takes both
Qx = QQ['x']; x = Qx.gen(); Pxy = QQ['x,y']
rings = [('ZZ', ZZ), ('QQ', QQ), ('Qx', Qx), ('Zx', ZZ['x']), ('Qt', QQ['t']), ('Qxy', Pxy), ('FQx', Frac(Qx)), ('G5', GF(5)), ('G5x', GF(5)['x']),
         ('K', QuadraticField(2, 'a')), ('CDF', CDF), ('QQbar', QQbar)]
new = [('RIF', RIF), ('R100', RealIntervalField(100)), ('Lx', LaurentSeriesRing(QQ, 'x')), ('Ls', LaurentSeriesRing(QQ, 's')),
       ('Q', Qx.quotient(x^2 + 1)), ('Q3', Qx.quotient(x^3 - 2, 'c')), ('Q5', GF(5)['x'].quotient(GF(5)['x'].gen()^2 + 2, 'b'))]
for n, R in new:
    for m, S in rings + new:
        out = []
        for a, b in [([1, 2], [1, 2]), ([1, 2], [1, 3]), ([0, 0], [0, 0]), ([1, 2], [0, 0])]:
            v, w = vector(R, a), vector(S, b)
            out += [v == w, v != w, w == v, w != v]
        if n[0] in 'LQ' and m in ('Qx', 'Zx', 'Qxy', 'FQx', 'G5x', n):
            v, w = vector(R, [R.gen(), 1]), vector(S, [S.gen(0), 1])
            out += [v == w, w == v, v == vector(S, [S.gen(0)^2, 1]), v != w]
        print(n, m, ''.join('T' if t else 'F' for t in out))
print(vector(RIF, [RIF(0, 1), 1]) == vector(Qx, [0, 1]), vector(RIF, [1/3, 1]) == vector(Qx, [1/3, 1]), vector(RIF, [1, 2]) == vector(Qx, [1, x]))
