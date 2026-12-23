# Series, fractions, quotients, conversions, MILP types, polyhedra, LLL options and p-adic
# printing: where two rings meet, and which options and conversions are refused.
# The values are SageMath 10.10's.
import operator
from fractions import Fraction

def show(name, f):
    try:
        r = f()
        r = str(r).replace('\n', ' / ')
    except Exception as e:
        r = '%s %s' % (type(e).__name__, str(e).split('\n')[0][:90] if type(e).__name__ in ('KeyError', 'RuntimeError', 'NameError') else '')
    print(name, '=>', r)

def with_ring(r):
    return '%s in %s' % (r, r.parent())

Z, Q, F = [PowerSeriesRing(k, 'x') for k in (ZZ, QQ, GF(7))]
LZ, LQ, LF = [LaurentSeriesRing(k, 'x') for k in (ZZ, QQ, GF(7))]

print('# composition: the precision and the valuation come before the common ring')
for s in ['Z([1,7])(F([0,1],3))', 'Z([1,7],4)(F([0,1],3))', 'Z([1,0,7])(F([0,1],3))', 'Z([7,1])(F([0,1],3))',
          'F([1,1],4)(Z([7,1]))', 'F([1,1])(Z([7,1]))', 'F([1,1],4)(Z([0,7]))', 'F([1,1],4)(Z([0,1,7],5))',
          'Z([1,1],4)(F([0,2,1],3))', 'Q([1,1],4)(F([0,1],3))', 'Q(1)(F(0))', 'F([1,1],4)(Z(0))',
          'LZ([7,1])(F([0,1],3))', 'F([1,1],4)(Z.gen())']:
    show(s, lambda: with_ring(sage_eval(s, globals())))

print('# real and complex series with algebraic numbers')
R20 = RealField(20)
for k in [RR, CC, RDF, CDF, R20, QQ, AA, QQbar]:
    s = PowerSeriesRing(k, 'x')(2)
    for c in [QQbar(2), AA(2), PowerSeriesRing(QQbar, 'x')(2), PowerSeriesRing(AA, 'x')(2)]:
        for op in (operator.add, operator.mul, operator.eq, operator.ne):
            for a, b in ((s, c), (c, s)):
                show('%s %s %s' % (a.parent(), op.__name__, b.parent()), lambda: op(a, b) if op in (operator.eq, operator.ne) else op(a, b).parent())

print('# square roots stay in the ring where the root is')
for s in ['Z([1],4)', 'Z([4],4)', 'Z(9)', 'LZ.gen()^2', '4*LZ.gen()^2', 'LZ([1,2,1])', 'LQ.gen()^2', 'F([1],4)', 'Q([1,2,1],4)',
          "PowerSeriesRing(Zp(3,4),'x')([1],4)", "PowerSeriesRing(Zp(3,4),'x')([4],4)"]:
    show('sqrt ' + s, lambda: with_ring(sage_eval(s, globals()).sqrt()))

print('# == with a polynomial in several variables')
for s in [Q.gen(), F.gen(), Z(1), LQ.gen(), Q(0)]:
    for g in [QQ['x,y'].gen(0), QQ['x,y'].gen(1), ZZ['x,y'](1), GF(7)['x,y'].gen(0), QQ['u,v'].gen(0), QQ['x,y'](0)]:
        show('%s ? %s' % (with_ring(s), with_ring(g)), lambda: (s == g, g == s, s != g, g != s))

print('# Python numbers with a series over GF(7)')
for c in [float(0.5), float(1), Fraction(int(1), int(2)), complex(1, 1), None, 'a', [1]]:
    for op in (operator.add, operator.sub, operator.mul, operator.truediv, operator.eq):
        if type(c) is Fraction or (type(c) is str and op is operator.mul):
            continue
        show('%s F(1) %r' % (op.__name__, c), lambda: op(F(1), c))
        show('%s %r F(1)' % (op.__name__, c), lambda: op(c, F(1)))

print('# fractions with numbers')
K = ZZ['x'].fraction_field()
x = ZZ['x'].gen()
for c in [RR(2), RDF(2), CC(2), QQbar(2), AA(2), 2, 1/2, GF(7)(2)]:
    show('K(2) and %s in %s' % (c, parent(c)), lambda: (K(2) == c, c == K(2), K(2) != c, K(x) == c))
    show('1/x + %s in %s' % (c, parent(c)), lambda: parent(1/x + c))
show('(1/x + RR(2))(1)', lambda: (1/x + RR(2))(1))
show('(1/x - RR(2))(1)', lambda: (1/x - RR(2))(1))
show('(RR(2)*(1/x))(4)', lambda: (RR(2)*(1/x))(4))

Kn = QuadraticField(2, 'a')
n = Kn.gen()
f = n/Kn['x'].gen()
for s in ["f == RR(2)", "RR(2) == f", "f != RR['x'].gen()", "f == float(0)", "f - f == RR(0)", "f*RR(0)", "f/RR(0)", "f*Kn['x'].gen() == RR(2)", "f == QQbar(2).sqrt()/QQbar['x'].gen()",
          "1/Kn['x'].gen() + 1/x", "1/x + Kn['x'].gen()", "Kn(2) + 1/x", "Kn(1) - 1/(x + 1)", "n + 1/x", "1/x*n", "n/(x + 1)"]:
    show(s, lambda: sage_eval(s, globals()))

print('# series over unrelated number fields')
fields = [('a', QuadraticField(2, 'a')), ('b', QuadraticField(3, 'b')), ('i', QuadraticField(-1, 'i')), ('w', CyclotomicField(3, 'w'))]
for m, k in fields:
    for n, l in fields:
        for c in (0, 1):
            A = PowerSeriesRing(k, 'x')(c)
            B = PowerSeriesRing(l, 'x')(c)
            C = LaurentSeriesRing(l, 'x')(c)
            show('%s %s %s' % (m, n, c), lambda: (A == B, A != B, A == C, C == A))

print('# HiGHS: a binary variable is an integer variable')
for solver in ('HiGHS', 'GLPK'):
    p = MixedIntegerLinearProgram(solver=solver)
    v = p.new_variable(integer=True, nonnegative=True)
    p.set_max(v[0], 1)
    show(solver, lambda: (p.is_integer(v[0]), p.is_binary(v[0]), p.is_real(v[0])))
    p.set_binary(v)
    show(solver, lambda: (p.is_integer(v[1]), p.is_real(v[1]), p.is_integer(v[0])))
    p.set_max(v[1], 1)
    p.set_integer(v)
    show(solver, lambda: (p.is_integer(v[1]), p.is_real(v[1])))

print('# zero rays and lines')
for k in (RDF, QQ, ZZ):
    for d in (1, 2):
        for w in ('rays', 'lines'):
            show('%s %s %s' % (k, w, d), lambda: Polyhedron(base_ring=k, **{w: [[0]*d]}))
            show('%s %s %s with a vertex' % (k, w, d), lambda: Polyhedron(vertices=[[1]*d], base_ring=k, **{w: [[0]*d]}))
show('ambient_dim', lambda: Polyhedron(vertices=[[0]], ambient_dim=3/2))

print('# what enters the arithmetic of a quotient ring')
for k in (QQ, GF(2), Zmod(6), QuadraticField(2, 'a')):
    P = k['x,y']
    a = P.quotient([P.gen(0)^2]).gen(0)
    for c in [SR(1), SR.var('x'), QQbar(1), AA(1), {(0, 0): 1}, {}, [1], (1,), 'x', None, 1, GF(2)(1), GF(3)(1), Zmod(4)(1),
              QuadraticField(2, 'a').gen(), P.gen(1), P.base_ring()['z'].gen(), ZZ['x'].gen(), QQ['x,y'].gen(0), ZZ['x,y'].fraction_field()(1)]:
        for op in (operator.add, operator.mul):
            show('%s %s %s' % (k, op.__name__, c), lambda: with_ring(op(a, c)))
            show('%s %s %s' % (c, op.__name__, k), lambda: with_ring(op(c, a)) if type(c) is not str or op is operator.add else None)
        show('%s == %s' % (k, c), lambda: (a == c, a != c, a.parent()(1) == c))
P2, P4 = GF(2)['x,y'], GF(4, 'g')['x,y']
a, b = P2.quotient([P2.gen(0)^2]).gen(0), P4.quotient([P4.gen(0)^2]).gen(0)
show('quotients over GF(2) and GF(4)', lambda: (with_ring(a + b), with_ring(b*(a + 1)), a == b, a != b))

print('# conversions of polynomials between rings')
half = QQ['x,y'].gen(0)/2
for s in ["ZZ['x'](half)", "ZZ['x'](2*half)", "ZZ['x'](QQ['x,y'](1/2))", "ZZ['x'](QQ['x'].gen()/2)", "ZZ['x,y'](half)", "ZZ['x,y'](QQ['x'].gen()/2)",
          "ZZ['x,y']('x/2')", "GF(7)['x,y'](RR['x'].gen() + RR('1.5'))", "GF(7)['x,y'](RR['x'].gen() + 1)", "GF(7)['x,y'](RR['x'](2))", "GF(7)['x,y'](RDF['x'].gen())",
          "GF(7)['x,y'](RR['x,y'].gen(0)*RR('1.5'))", "GF(7)['x,y'](RR['x,y'].gen(0)*2)", "GF(7)['x,y'](QQ['x'].gen()/2)", "GF(7)['x,y'](QQ['x'](1/2))", "GF(7)['x,y'](half)",
          "GF(7)['x,y'](AA(3/2))", "GF(7)['x,y'](QQbar(3/2))", "GF(7)['x,y'](AA['x,y'].gen(0)*AA(3/2))", "Zmod(6)['x,y'](RR['x'].gen())", "Zmod(49)['x,y'](QQ['x'].gen()/2)",
          "QQ['x,y'](RR['x'].gen())", "QQ['x,y'](CC['x'].gen()^2 - CC['x'].gen())", "QQ['x,y'](2*RR['x'].gen())", "QQ['x,y'](AA['x'].gen()*AA(2).sqrt())", "ZZ['x,y'](AA['x'].gen()/2)", "QQ['x,y'](RR['x'](1))", "QQ['x,y'](AA['x'].gen()/2)", "ZZ['x,y'](RR['y'].gen())", "GF(7)['x,y'](RR('1.5'))",
          "QQ['x,y'].monomial(2)", "QQ['x,y'].monomial(2, 1)", "QQ['x,y'].monomial((2, 1))", "RR['x,y'].monomial(2)", "factor(ZZ['x'].gen(), limit=1)", "factor(12, limit=3)"]:
    show(s, lambda: with_ring(sage_eval(s, globals())) if not s.startswith('factor') else sage_eval(s, globals()))

print('# names of Groebner basis algorithms')
I = QQ['x,y'].ideal([QQ['x,y'].gen(0)^2 - QQ['x,y'].gen(1)])
for s in ['', 'bogus', 'libsingular', 'libsingular:', 'libsingular:bogus', 'libsingular:std', 'libsingular:slimgb', 'libsingular:groebner', 'libsingular:stdhilb',
          'libsingular:Std', 'libsingular:std:x', 'singular', 'singular:std', 'singular:bogus', 'singular:', 'Singular', 'Singular:std', 'toy', 'toy:', 'toy:buchberger',
          'toy:buchberger2', 'toy:d_basis', 'toy:bogus', 'magma:bogus', 'msolve:bogus', 'giac:bogus', 'macaulay', 'polybori']:
    show(repr(s), lambda: list(I.groebner_basis(s)))

print('# LLL options')
A = matrix(ZZ, [[1, 2, 3], [4, 5, 6], [7, 8, 10]])
for fp in [None, 'fp', 'ld', 'xd', 'rr', 'qd', 'bogus', '', 0, 1]:
    for alg in ('fpLLL:wrapper', 'fpLLL:heuristic', 'fpLLL:fast', 'pari', 'NTL:LLL'):
        show('fp=%r %s' % (fp, alg), lambda: A.LLL(fp=fp, algorithm=alg).nrows())
for prec in [-2, -1, 0, 1, 52, 'a', None]:
    for alg in ('fpLLL:wrapper', 'fpLLL:proved', 'pari', 'NTL:LLL'):
        show('prec=%r %s' % (prec, alg), lambda: A.LLL(prec=prec, algorithm=alg).nrows())
for d, e in [(None, 0.49), (None, 0.5), (None, 0.99), (None, 0.995), (None, 1), (None, 1.1), (0.25, None), (0.251, None), (0.26, None),
             (0.36, 0.599), (0.36, 0.6), (0.75, 0.85), (0.75, 0.9), (1.01, None)]:
    for alg in ('fpLLL:wrapper', 'pari', 'NTL:LLL'):
        show('delta=%s eta=%s %s' % (d, e, alg), lambda: A.LLL(delta=d, eta=e, algorithm=alg).nrows())
show('several', lambda: A.LLL(fp='bogus', prec=-2))
show('several', lambda: A.LLL(fp='bogus', eta=0.2))
show('several', lambda: A.LLL(prec=2, eta=0.2))
show('no rows', lambda: matrix(ZZ, 0, 0).LLL(fp='bogus', prec=-2, eta=2).nrows())

print('# p-adic bars with signed digits, and the print options of a sum')
for p in (2, 3, 5):
    for kw in [dict(), dict(show_prec=False), dict(print_sep=':'), dict(show_prec='bigoh')]:
        R = Qp(p, 3, print_mode='bars', print_pos=False, **kw)
        print(p, kw, [str(R(n)) for n in (0, 1, -1, 2, p, -p, p + 2, 1/p, -1/p, -1/p^2, 1/(p + 1))])
opts = [dict(), dict(print_mode='bars'), dict(print_mode='bars', print_sep=':'), dict(print_mode='bars', print_pos=False), dict(print_mode='bars', show_prec=False),
        dict(print_mode='bars', print_sep='+', print_pos=False), dict(print_mode='digits'), dict(print_mode='digits', print_alphabet='abc'),
        dict(print_mode='digits', show_prec=False), dict(print_mode='terse'), dict(print_mode='terse', print_pos=False), dict(print_mode='val-unit'),
        dict(print_pos=False), dict(show_prec=False), dict(print_max_terms=1), dict(print_max_terms=2)]
for u in opts:
    print(u, [str(Zp(3, 3, **u)(1) - Zp(3, 3, **w)(2)) for w in opts])
