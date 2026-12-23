# Multivariate polynomials (audit #3069, second round): when two rings have
# a common one, which precision and term order it has, division through a
# finite field, comparisons, local bases over ZZ and Z/n, division with
# remainder over ZZ, reduction without a change of ring, gcd over QQ.
def T(name, fun):
    try: print(name, '::', fun())
    except Exception as e: print(name, '::', type(e).__name__)
par = lambda f: (f, f.parent())
Z = ZZ['x,y']; x, y = Z.gens(); Q = QQ['x,y']; a, b = Q.gens(); S = GF(7)['x,y']; s, t = S.gens()

print('-- 1, 9: local bases over Z/n and ZZ')
for n in (4, 6, 9):
    for o in ('neglex', 'negdegrevlex', 'negdeglex'):
        R = PolynomialRing(Zmod(n), 'x,y', order=o); X, Y = R.gens()
        for i, g in enumerate((R(1), X, 1 + X, X - X^2, Y + X^2)):
            J = R.ideal(g); T('%s %s %s' % (n, o, i), lambda: (J.is_one(), X in J, X*Y in J))
for o in ('neglex', 'negdegrevlex', 'negdeglex'):
    R = PolynomialRing(ZZ, 'x,y', order=o); X, Y = R.gens()
    for G in ([X], [2*X], [X, Y], [X + Y], [X - X^2], [1 + X], [2*X, 3*Y], [X, X], [-X], [X*Y, X^2], [R(0)], [R(2)], [R(1)], [2*X + Y, X], [X, 1 + X], [-2*X*Y, 4*X], [X + X*Y, Y]):
        J = R.ideal(G); T('ZZ %s %s' % (o, G), lambda: (J.groebner_basis(), X in J, Y in J, X*Y in J, J.is_one()))
    T('ZZ 2+x', lambda: R.ideal(2 + X).groebner_basis())

print('-- 2, 3: division')
for c in (GF(7)(2), GF(7)(0), GF(49, 'c').gen()):
    for nm, f in (('7x+1', 7*a + 1), ('x', a), ('ZZ x', x), ('3', Q(3))):
        T('%s / %s' % (c, nm), lambda: par(c/f))
    T('x * %s' % c, lambda: (a*c, c*a, x*c))
T('x / 2', lambda: (a/GF(7)(2), x/GF(7)(2), a/RR(2), x/RR(2)))
for n in (4, 6, 14):
    for c in (1, 2, 5):
        T('Z/%s %s' % (n, c), lambda: x/Mod(c, n)); T('Z/%s %s r' % (n, c), lambda: Mod(c, n)/x)
        T('Z/%s %s QQ' % (n, c), lambda: a/Mod(c, n)); T('Z/%s %s QQ r' % (n, c), lambda: Mod(c, n)/a)
    T('Z/%s u' % n, lambda: x/Zmod(n)['x'].gen())

print('-- 4: term orders')
for o in ('degrevlex', 'lex', 'neglex'):
    for o2 in ('degrevlex', 'lex', 'deglex'):
        for v, w in (('x,y', 'x,y,z'), ('x,y,z', 'x,y'), ('x,y', 'y,z'), ('x,y', 'x,y'), ('x,y', 'y,x')):
            for B, C in ((QQ, ZZ), (ZZ, QQ), (QQ, QQ), (GF(7), ZZ)):
                A = PolynomialRing(B, v, order=o); D = PolynomialRing(C, w, order=o2)
                T('%s %s | %s %s | %s %s' % (v, o, w, o2, B, C), lambda: (str(A.gen(0) + D.gen(0) - D.gen(0)), (A.gen(0) + D.gen(1)).parent().base_ring()))
                T('==', lambda: (A.gen(0) == D.gen(0), D.gen(0) == A.gen(0), A(1) == D(1)))

print('-- 5: equality through an embedding')
N = QuadraticField(2, 's')['x,y']; f, g = N.gens(); v, u = RR['y,x'].gens()
T('real', lambda: (f*g == u*v, u*v == f*g, f != u*v, f*g + 1 == u*v + 1, f*g + 1 == u*v + 2, f/3 == RR['x'].gen()/3))
for B in (RR, CC, RDF, CDF, AA, QQbar):
    p = B['x'].gen()
    T('%s' % B, lambda: (f == p, p == f, g == p, f == p + 1, 2*f == 2*p, N(2) == B['x'](2), N(2) == B(2), f == B['z'].gen()))
I1 = QuadraticField(-1, 'i')['x,y'].gen()
T('imaginary', lambda: [(I1 == B['x,y'].gen(), B['x'].gen() == I1) for B in (RR, CC, RDF, CDF, AA, QQbar)])
T('no embedding', lambda: NumberField(QQ['z']([-2, 0, 1]), 's')['x,y'].gen() == RR['x,y'].gen())

print('-- 6: precision')
F = (ComplexField(30), RealField(30), CC, RR, RDF, CDF, RealField(100), ComplexField(100), AA, QQbar, QQ)
for A in F:
    for B in F:
        p = A['x,y'].gen()
        T('%s | %s' % (A, B), lambda: [h.parent().base_ring() for h in (p + B(1), B(1) + p, p*B(1), p + B['x,y'].gen(), p + B['x'].gen(), p + B['x,y,z'].gen())])
    T('%s float' % A, lambda: (A['x,y'].gen() + float(1)).parent().base_ring())

print('-- 7: comparisons')
import operator
others = (QQ(2), QQ(1)/2, RR(2.5), float(2.5), a, b, a + 1, QQ['x,y,z'].gen(2), ZZ['x,z'].gen(1), QQ['x'].gen(), QQ['w'].gen(), 2, s)
for l in (x, a, s, x + y, Z(2), Q(2)):
    for r in others:
        T('%s ? %s' % (l, r), lambda: [q(l, r) for q in (operator.lt, operator.le, operator.gt, operator.ge)])

print('-- 8: algorithms')
for alg in ('libsingular', 'toy', 'singular', 'bogus', 'libsingular:bogus', 'toy:bogus'):
    T(alg, lambda: [I.groebner_basis(algorithm=alg) for I in (Q.ideal(a, b), Z.ideal(x, y), S.ideal(s, t))])

print('-- 10: division with remainder over ZZ')
for o in ('degrevlex', 'lex', 'deglex', 'invlex'):
    R = PolynomialRing(ZZ, 'x,y', order=o); X, Y = R.gens()
    for g in (X + Y, 2*X + Y, X^2 + Y, 3*X - 2*Y, -2*X - Y, X*Y + 1, 2*X + 1, 2*Y + 1, X + 2*Y, R(2), 2*X):
        for h in (Y, X, -Y, 3*Y, 5*X, X^2, 2*X + 3*Y, 7*Y^2 - X, R(1), X^2*Y - 3*Y + 2, -5*X - 4*Y, X^3 + Y^3):
            q, r = h.quo_rem(g); assert h == q*g + r and (h//g, h % g) == (q, r)
            print(o, h, '|', g, '|', q, '|', r)

print('-- 11: reduction over ZZ')
for G in ([2*x], [4*x], [4*x, 6*y], [6*x, 4*x*y, 9*y], [2*x + y, 3*y], [12*x, 8*y, 3*x^2]):
    J = Z.ideal(G)
    for h in (x*y, x, y, x + y, x^2*y - x*y + x): print(G, h, [J.reduce(k*h) for k in range(-13, 14)])

print('-- 12: reduction keeps the ring')
E = GF(49, 'a')['x,y']
els = (('x', x), ('a', a), ('s', s), ('e', E.gen()), ('xz', ZZ['x,z'].gen()), ('ux', ZZ['x'].gen()), ('qx', QQ['x'].gen()), ('2', 2), ('1/2', QQ(1)/2), ('F7', GF(7)(3)), ('x/2', a/2))
for m, l in els[:5]:
    for n, r in els:
        T('%s.reduce([%s])' % (m, n), lambda: par(l.reduce([r]))); T('(%s).reduce(%s)' % (m, n), lambda: par(l.parent().ideal(l).reduce(r)))
        if n in ('x', 'a', 's', 'e', 'xz'): T('%s.reduce((%s))' % (m, n), lambda: par(l.reduce(r.parent().ideal(r))))
I = Z.ideal(2*x, 3*y + 1); T('QQ by ZZ', lambda: par((a^2 + 3*b).reduce(I)))
T('GF(7) by ZZ', lambda: ((s^2 + 3*t).reduce(Z.ideal(2*x, 7*y + x)), s.reduce(Z.ideal(7*x + y, x*y))))
L = PolynomialRing(QQ, 'x,y', order='lex'); X, Y = L.gens()
T('orders', lambda: [(h, h.parent().term_order()) for h in ((X.reduce([a - b^2])), L.ideal(X - Y^2).reduce(a), L.ideal(X - Y^2).reduce(x))])

print('-- 14: gcd and lcm')
for f, g in ((2*a + 1, 2*a + 1), (2*a + 1, 4*a + 2), (2*a, 2*a), (a, 2*a + 1), (2*a + 2, a + 1), (-a, -a), (3*a + 3*b, 2*a + 2*b), (6*a + 9, 4*a + 6), (a/2 + b/3, a/2 + b/3), ((2*a + 1)*(b + 3), (2*a + 1)*(3*b + 1)),
             (Q(2), Q(4)), (Q(4), a), (Q(0), 2*a), (-2*a, Q(0)), (1 - 2*a, 1 - 2*a), (6*a, 4*a*b)):
    T('%s | %s' % (f, g), lambda: (f.gcd(g), f.lcm(g)))
for o in ('lex', 'neglex'):
    X, Y = PolynomialRing(QQ, 'x,y', order=o).gens(); T(o, lambda: [f.gcd(f) for f in (1 - 2*X, 3*Y - 2*X, 3*Y^2/5 - 2*X)])
T('functions', lambda: (gcd(2*a + 1, 2*a + 1), lcm(2*a + 1, 2*a + 1), gcd([2*a + 1, 4*a + 2]), lcm([2*a + 1, 4*a + 2])))

print('-- 15: residue rings')
rs = (Zmod(7), GF(7), Zmod(14), Zmod(49), GF(49, 'a'), Zmod(5), GF(2), Zmod(2))
for A in rs:
    for B in rs:
        p = A['x,y'].gen(); T('%s | %s' % (A, B), lambda: [h.parent().base_ring() for h in (p + B['x,y'].gen(), p + B(1), B(1) + p, p + B['x'].gen(), p*B['x,y,z'].gen())]); T('==', lambda: p == B['x,y'].gen())

print('-- 17: division through an inexact scalar')
for f in (a, x):
    for c in (RDF(2), RR(2), CC(2)): T('%s %s' % (f.parent().base_ring(), c), lambda: f.quo_rem(c)); T('%', lambda: f % c)
    T('//', lambda: f // RDF(2))
    for g in (RR['x'].gen(), RR['x,y'].gen(), RDF['y'].gen(), CC['x,y'].gen(1)):
        T('%s by %s' % (f.parent().base_ring(), g.parent()), lambda: (f.quo_rem(g), f % g, f.divides(g), f.divides(RR(0))))
