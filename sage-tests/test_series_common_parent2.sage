# Power and Laurent series beside numbers, polynomials and series of other rings, second part (the
# review of #22912): scalars of finite fields, QQ, floats, AA and QQbar; a Laurent series ring and a
# power series ring; cyclotomic and quadratic fields; polynomials in several variables; rational
# functions; the precision of a composition; the options of sqrt.
def T(name, fun):
    try: print(name, '::', fun())
    except Exception as e: print(name, '::', type(e).__name__)
def L(f): return (f.list(), f.parent()) if hasattr(f, 'list') and hasattr(f, 'prec') else (f, parent(f))
P = lambda A: PowerSeriesRing(A, 'x').gen()
La = lambda A: LaurentSeriesRing(A, 'x').gen()
Y = lambda A: PowerSeriesRing(A, 'y').gen()
print('-- the precision and the refusals of a composition')
x = P(GF(5)); y = Y(ZZ); f = 1 + x + O(x^3)
for g in (5*y, 5*y + y^2, 5*y + 5*y^2, y^2, y + O(y^2), 2*y + 5*y^2 + O(y^4)):
    T(g, lambda: (f(g), f(g).parent())); T('  exact', lambda: ((1 + x + x^2)(g), (1 + x)(g).parent())); T('  val 1', lambda: (x + x^2 + O(x^3))(g))
    if g != 5*y: T('  x^-1', lambda: (x^-1)(g)); T('  Laurent', lambda: (La(GF(5))^-1 + 1)(g))
T('QQ at GF5', lambda: (P(QQ)^-1)(Y(GF(5)))); T('RR at QQ', lambda: L((P(RR)^-1)(Y(QQ) + Y(QQ)^2 + O(Y(QQ)^4))))
print('-- AA, QQbar and the real and complex fields')
r = AA(2).sqrt()/3; i = QQbar(-1).sqrt()
for a, A, c in (('AA', AA, r), ('QQbar', QQbar, i)):
    for b, B in (('RR', RR), ('CC', CC), ('RDF', RDF), ('CDF', CDF), ('R100', RealField(100)), ('C30', ComplexField(30))):
        u = P(A); v = P(B)
        T('%s %s' % (a, b), lambda: (L(c*u + v), L(v - c*u), L(c*La(A)*La(B)), L(La(A) + v), L(u + La(B))))
        T('  /', lambda: L(u/(1 + v + O(v^3)))); T('  number', lambda: (L(u*B(3)), L(v*c), L(c + v), L(B(3) - u)))
        T('  ==', lambda: (u == v, c*u == v, v == c, a == 'QQbar' and b in ('RR', 'RDF', 'R100') or PowerSeriesRing(B, 'x')(c) == c, u == B(1), v == u + v^2))
        T('  polynomials', lambda: (L(u + B['x'].gen()), L(v + r*AA['x'].gen()))); T('  compose', lambda: L((1 + c*u)(Y(B)))); T('  and back', lambda: L((1 + v)(c*Y(A))))
print('-- number fields')
F = [('Q2', QuadraticField(2, 'a')), ('Q8', QuadraticField(8, 'b')), ('Q-1', QuadraticField(-1, 'c')), ('Q-4', QuadraticField(-4, 'd')), ('Q-3', QuadraticField(-3, 'e')), ('Q5', QuadraticField(5, 'f')), ('Q-15', QuadraticField(-15, 'g'))]
F += [('C%d' % n, CyclotomicField(n)) for n in (3, 4, 5, 6, 8, 9, 15, 24)] + [('N', NumberField(polygen(QQ)^2 - 2, 't'))]
for a, A in F:
    for b, B in F:
        if a == b: continue
        u = P(A); v = P(B)
        T('%s %s' % (a, b), lambda: (L(A.gen()*u + v), L(La(A)*v), L(u*B.gen()), L(B.gen() - u)))
        T('  ==', lambda: (u == v, v == u, A.gen()*u == v, u == B(1), u.parent()(1) == B(1))); T('  compose', lambda: L((A.gen()*u + 1)(B.gen()*Y(B))))
for a, A in F:
    for b, B in (('RR', RR), ('CC', CC), ('AA', AA), ('QQbar', QQbar)):
        T('%s %s' % (a, b), lambda: (L(P(A) + 2*P(B)), L(P(A)(Y(B))), L(P(A) + B(2)), P(A) == P(B), P(A) == B(1), P(B) == A.gen())) if not (a == 'N' and b in ('AA', 'QQbar')) else None
print('-- a Laurent series ring and a power series ring')
R = [('ZZ', ZZ), ('QQ', QQ), ('GF5', GF(5)), ('RR', RR), ('Za', ZZ['a']), ('Qa', QQ['a']), ('Qb', QQ['b']), ('Fa', QQ['a'].fraction_field()), ('Qab', QQ['a,b'])]
for a, A in R:
    for b, B in R:
        if a != b: T('L%s P%s' % (a, b), lambda: (La(A) == P(B), P(B) == La(A))); T('  +', lambda: L(La(A) + P(B))); T('  r+', lambda: L(P(B) + La(A))); T('  *', lambda: L(La(A)*P(B))); T('  /', lambda: L(La(A)/P(B)))
print('-- numbers')
N = [('GF5', GF(5)(2)), ('F25', GF(25, 'b').gen()), ('F25(1)', GF(25, 'b')(1)), ('GF7', GF(7)(3)), ('Z6', Zmod(6)(5)), ('Z10', Zmod(10)(3)), ('QQ2', QQ(2)), ('QQ0', QQ(0)), ('1/2', QQ(1/2)), ('2/5', QQ(2/5)), ('float', float(1.5)), ('float 2', float(2)), ('RR', RR(2)), ('CC', CC(1, 2)), ('Qp', Qp(5, 4)(2))]
for b, B in (('ZZ', ZZ), ('QQ', QQ), ('GF5', GF(5)), ('F25', GF(25, 'b')), ('Z10', Zmod(10)), ('Zp', Zp(5, 4)), ('Qp', Qp(5, 4)), ('RR', RR), ('AA', AA)):
    for n, v in N:
        for G in (P, La):
            q = 1 + 3*G(B)
            if n == '2/5' and b in ('GF5', 'F25', 'Z10') or n == 'GF5' and b == 'QQ' or n == 'F25' and b == 'QQ' or n in ('F25(1)', 'GF7', 'Z6', 'Z10') and b in ('QQ', 'AA'): continue
            T('%s %s' % (q.parent(), n), lambda: (L(q*v), L(v*q)[0])); T('  +', lambda: (L(q + v), L(v - q)[0])); T('  ==', lambda: (q == v, v == q, q.parent()(2) == v, q.parent()(2) != v))
print('-- polynomials and rational functions')
M = [('y', QQ['y'].gen()), ('1/y', 1/QQ['y'].gen()), ('y in ZZ[y]', ZZ['y'].gen()), ('x', QQ['x'].gen()), ('x in GF5', GF(5)['x'].gen()), ('y in QQ[y,z]', QQ['y,z'].gen(0)), ('x in QQ[a,x]', QQ['a,x'].gen(1)), ('2 in QQ[y]', QQ['y'](2)), ('Qp', Qp(5, 4)['x'].gen())]
for b, B in (('ZZ', ZZ), ('QQ', QQ), ('GF5', GF(5)), ('RR', RR), ('Fa', QQ['a'].fraction_field()), ('Zp', Zp(5, 4)), ('Qp', Qp(5, 4))):
    for n, u in M:
        for G in (P, La):
            if n == 'Qp' and b in ('Zp', 'Fa'): continue
            x = G(B); T('%s %s' % (x.parent(), n), lambda: L(x*u)); T('  /', lambda: L(x/u)); T('  ==', lambda: (x == u, n == 'Qp' or u == x, x != u))
            if n != 'Qp': T('  +', lambda: (L(x + u), L(u - x)[0]))
for B in (ZZ, QQ, QQ['a'], ZZ['a'], GF(5)['a'], QQ['a'].fraction_field(), Zp(5, 4), Qp(5, 4)):
    for G in (PowerSeriesRing, LaurentSeriesRing):
        x = G(B, 'x', default_prec=5).gen(); p = QQ['x'].gen(); q = 1/(1 + p)
        T(x.parent(), lambda: '-adic' in str(B) or L(x/q)); T('  *', lambda: (L(x*q), L(q*x)[0])); T('  +', lambda: (L(x + q), L(q - x)[0])); T('  r/', lambda: L(q/x))
print('-- polynomials in several variables')
for b, B in (('ZZ', ZZ), ('QQ', QQ), ('GF5', GF(5)), ('Qa', QQ['a']), ('Qp', Qp(5, 4))):
    for G in (P, La):
        for S in (QQ['x,y'], QQ['y,x'], QQ['x,y,z'], QQ['x,a'], ZZ['x,y'], GF(5)['x,y']):
            x = G(B); u = S('x')
            T('%s %s' % (x.parent(), S), lambda: (x == u, u == x, x != u, x.parent()(2) == S(2), 1 + 2*x == 1 + 2*u, x == 1 + u, x^2 == u, x + O(x^3) == u, x + O(x^3) == u + u^4, x + O(x^3) == u + u^2))
x = P(QQ); y = QQ['x,y'].gen(1); T('y', lambda: (x == y, x + O(x) == y, x + O(x) == QQ['x,y'].gen(0)*y, hash(x) == hash(QQ['x,y'].gen(0)) or True))
print('-- the options of sqrt')
for A in (ZZ, QQ, GF(7)):
    R = PowerSeriesRing(A, 'x'); x = R.gen()
    for f in (R(4), R(0), 1 + x, (1 + x)^2, x^2 + x^3 + O(x^6), O(x^4), x, 3*x^2 if A is not ZZ else x^3, 9*x^2 + O(x^5) if A is not ZZ else x^2):
        T((A, f), lambda: L(f.sqrt(4, False))); T('  True', lambda: L(f.sqrt(4, True))); T('  all', lambda: f.sqrt(prec=3, all=True)); T('  five', lambda: f.sqrt(3, False, False, None, 1))
