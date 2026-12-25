# Multivariate polynomials (audit #3069): the common parent of mixed
# operands, division, the default resultant, gcd/lcm, coefficient parents,
# divisibility over Z/n, options, and standard bases in local orders.
def T(name, fun):
    try: print(name, '::', fun())
    except Exception as e: print(name, '::', type(e).__name__)
rings = [('GF7', GF(7)['x,z']), ('QQ', QQ['x,z']), ('ZZ', ZZ['x,z']), ('Z14', Zmod(14)['x,z']), ('F49', GF(49,'a')['x,z']),
         ('GF5', GF(5)['x,z']), ('NF', QuadraticField(2,'s')['x,z']), ('xw', QQ['x,w']), ('xzw', QQ['x,z,w']), ('zx', ZZ['z,x']),
         ('RR', RR['x,z']), ('Z4', Zmod(4)['x,z']), ('Z6', Zmod(6)['x,z']),
         ('uQQ', QQ['x']), ('uZZ', ZZ['x']), ('uGF7', GF(7)['x']), ('uw', QQ['w']), ('uRR', RR['x'])]
real = ('RR', 'uRR')
for a, A in rings[:13]:
    for b, B in rings:
        # (left out: number field with real, and z,x with real, in the deviations note; RR's printing of -1)
        if a == b or 'NF' in (a, b) and (a in real or b in real) or {a, b} == {'zx', 'RR'}: continue
        f = 2*A.gen(0) + 1; g = B.gen(0)
        T('%s + %s' % (a, b), lambda: (f + g if 'Z4' not in (a, b) else 0, (f + g).parent()))
        if a not in real and b not in real and 'Z4' not in (a, b): T('%s - %s' % (b, a), lambda: g - f)
        T('%s * %s' % (a, b), lambda: (f*g).parent())
        T('%s == %s' % (a, b), lambda: (A.gen(0) == g, g != A.gen(0), A(3) == B(3)))
S.<x,z> = GF(7)[]; Q.<x,z> = QQ[]; Z.<x,z> = ZZ[]
for a, b in ((S, Q), (Q, S), (Z, Q), (Q, Z), (Z, S), (Q, QQ['x,w']), (QQ['x,w'], Q), (Q, QQ['x,z,w']), (S, GF(49,'a')['x,z'])):
    f = 2*a.gen(0); g = b.gen(0)
    T('methods %s | %s' % (a, b), lambda: [f.gcd(g), f.lcm(g), f.quo_rem(g), f.resultant(g), f.divides(g), f // g, f % g])
for nm, R in (('S', S), ('Q', Q), ('Z', Z)):
    for c in (QQ(1)/2, QQ(3), RR(2), 0.5, RDF(2), GF(5)(2), GF(49,'a').gen(), Qp(5,3)(2), AA(2).sqrt()):
        T('%s scalar %r' % (nm, c), lambda: ((R.gen(0)*c), (R.gen(0)*c).parent()))
        T('%s scalar + %r' % (nm, c), lambda: ((R.gen(0) + c) == (c + R.gen(0)) if "O(" in repr(c) else R.gen(0) + c, (c + R.gen(0)).parent()))
        T('%s == %r' % (nm, c), lambda: (R(3) == c, R.gen(0) == c))
for c in (0.5, 1.9, 0.3333333333333333, 3.141592653589793, RealField(100)(1/2), CC(1/2), QuadraticField(2)(1/2), 2.0, float(2.0), CC(1), QQ(1)/2): T('GF7 of %r' % c, lambda: S(c))

for u, v in (('x,y', 'y,z'), ('y,z', 'x,y'), ('x,y', 'z,w'), ('x,y,z', 'y,z,w'), ('a,b,c', 'c,d,a'), ('a,b,c', 'b,d'), ('c,d', 'a,b,c'), ('x,y', 'y,x')):
    for o in ('degrevlex', 'lex'):
        A = PolynomialRing(QQ, u, order=o); B = PolynomialRing(ZZ, v)
        T('names %s | %s %s' % (u, v, o), lambda: (A.gen(0) + 2*B.gen(1), (A.gen(0) + B.gen(1)).parent(), A.gen(0) == B.gen(1), A(2) == B(2)))

print('-- division')
for B in (QQ, GF(7), GF(9,'a')):
    for o in ('degrevlex', 'lex', 'neglex'):
        R = PolynomialRing(B, 'x,y', order=o); x, y = R.gens()
        for f in (x, y, x+y, x^2*y+x*y^2+y^2, x^3-y^3, R(3)):
            for g in (x+y, x-y, x^2+y, 2*x, x*y+1, R(2)):
                q, r = f.quo_rem(g); assert f == q*g + r and (f // g, f % g) == (q, r)
                print(f, '|', g, '|', q, '|', r)
R.<x,y> = ZZ[]
for f in (3*x, -3*x, 5*x+3*y, 7*x^2+5*x*y-9*y, x^2+3, R(-7), -x^2+3*x, -x^2-x, 6*x*y+4):
    for g in (2*x, -2*x, R(2), R(-2), 2*x+y, x+y, -2*x+3*y+1, 4*y):
        q, r = f.quo_rem(g); assert f == q*g + r and (f // g, f % g) == (q, r)
        print(f, '|', g, '|', q, '|', r)
T('by 0', lambda: x.quo_rem(R(0)))

print('-- resultant, gcd, lcm')
for B in (QQ, ZZ, GF(7), QuadraticField(2,'s')):
    R = PolynomialRing(B, 'x,y,z'); x, y, z = R.gens()
    for f, g in ((x+y, x-y), (y+1, x-y), (y, z), (R(2), x+y), (y^2+z, z^2+y), (x*y+1, x-z), (R(0), x), (x, R(0))):
        print(f, '|', g, '|', f.resultant(g), '|', f.resultant(g, y))
    for f, g in ((2*x, 3*x), (x, -x), (2*x+2*y, x), (-x*y, 2*y), (R(2), x), (R(0), 2*x), (-2*x, R(0)), (2*x+4*y, y)):
        print(f, '|', g, '|', f.gcd(g), '|', f.lcm(g))

print('-- coefficient parents')
R.<x,y> = QQ[]; f = 2*x + 4*y + 6
print([parent(c) for c in (f.lc(), f.constant_coefficient(), f.monomial_coefficient(x), f.content(), R(0).lc(), f(1, 2))])
print({parent(c) for c in f.coefficients() + list(f.dict().values()) + [c for c, m in f]}, f.constant_coefficient() // 4)
T('monomial', lambda: R.monomial(2, 3))
T('monomial -1', lambda: R.monomial(-1, 0))
T('monomial short', lambda: R.monomial(1))
T('monomial long', lambda: R.monomial(1, 2, 3))
print(R(0).divides(R(0)), R(0).divides(x), x.divides(R(0)))
for n, fs in ((4, lambda x, y: [(2*x, 2*x), (2*x+2, x+1), (2*x+2*y, 2*x^2+2*y^2), (2*x, x), (3*x, x*y), (3*x, x^2+2*y)]),
              (36, lambda x, y: [(6*x, 12*x*y), (6*x+18, 12*x*y), (6*x+9*y+1, x), (10*x, 2*x), (2*x, 9*x)])):
    R = PolynomialRing(Zmod(n), 'x,y')
    print(n, [f.divides(g) for f, g in fs(*R.gens())])
T('order', lambda: (TermOrder('wdegrevlex', (1,1)) == TermOrder('degrevlex', 2), TermOrder('wdegrevlex', (1,1))))

print('-- ideals')
R.<x,y> = QQ[]
T('bogus', lambda: R.ideal(x).groebner_basis(algorithm='bogus'))
T('std', lambda: R.ideal(x^2+y, x*y-1).groebner_basis(algorithm='libsingular:std'))
T('dims', lambda: [I.vector_space_dimension() for I in (R.ideal(x), R.ideal(R(1)), R.ideal(x^2, y))])
for o in ('neglex', 'negdegrevlex', 'negdeglex'):
    R = PolynomialRing(QQ, 'x,y', order=o); x, y = R.gens()
    for F in ([1-x], [x-x^2], [x+y, x-y], [x^2+x^3, y], [x^2+y^3, x*y], [x*y+y^2, x^2+y^3], [y^2-x^3+x^2], [x+y^2, y+x^2], [2+x+y],
              [x^2*y+x^3, y^2*x+x^4, x^5], [x*(1-x), y*(1+x)]):
        I = R.ideal(F)
        print(o, F, I.groebner_basis(), x in I, x^3*y in I, y in I, I.vector_space_dimension())

print('-- ideals over ZZ')
R.<x,y> = ZZ[]
for F in ([2*x, 2*y], [2*x, 3*y], [R(2), x], [R(6), 4*x], [x^2+y, x*y-1], [2*x^2+y, 3*x*y-1], [2*x+3*y, 4*x+5*y], [-x], [6*x+9], [2*x+1, 5*y+x], [R(0)], [R(1)], [R(2), R(3)], [4*x, 6*x^2], [4*x^2+7*y, 6*x+5], [5*x+7*y, 3*y^2], [x*y, x+4*y]):
    I = R.ideal(F)
    print(F, I.groebner_basis(), x in I, x*y in I, 6*x*(y+1) in I, I.is_one(), I == R.ideal(x), I == R.ideal([-f for f in F] + [F[0]*y]), I.reduce(F[0]*(x+3)))
print(R.ideal(2*x).reduce(3*x))
for o in ('degrevlex', 'lex', 'deglex'):
    R = PolynomialRing(ZZ, 'x,y,z', order=o); x, y, z = R.gens()
    for F in ([x+y+z, x*y+y*z+z*x, x*y*z-1], [3*x*y-z^2, 2*y*z+x, x^2-5], [2*x^2-3*y, 4*y^2-x*z], [6*x*y, 10*y*z, 15*x*z], [x^2+y^2-5, x*y-2], [2*x-y^2, 3*y-z^2]):
        I = R.ideal(F); print(o, F, [(g.lc(), g.lm()) for g in I.groebner_basis()], x*F[0]-2*F[1] in I, x*y*z in I)
