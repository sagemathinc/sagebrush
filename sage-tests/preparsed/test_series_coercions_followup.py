# Generated from ../test_series_coercions_followup.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_90 = Integer(90); _sage_const_7 = Integer(7); _sage_const_20 = Integer(20); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_0p5 = RealNumber('0.5'); _sage_const_4 = Integer(4); _sage_const_3 = Integer(3); _sage_const_6 = Integer(6); _sage_const_5 = Integer(5); _sage_const_8 = Integer(8); _sage_const_10 = Integer(10); _sage_const_52 = Integer(52); _sage_const_0p49 = RealNumber('0.49'); _sage_const_0p99 = RealNumber('0.99'); _sage_const_0p995 = RealNumber('0.995'); _sage_const_1p1 = RealNumber('1.1'); _sage_const_0p25 = RealNumber('0.25'); _sage_const_0p251 = RealNumber('0.251'); _sage_const_0p26 = RealNumber('0.26'); _sage_const_0p36 = RealNumber('0.36'); _sage_const_0p599 = RealNumber('0.599'); _sage_const_0p6 = RealNumber('0.6'); _sage_const_0p75 = RealNumber('0.75'); _sage_const_0p85 = RealNumber('0.85'); _sage_const_0p9 = RealNumber('0.9'); _sage_const_1p01 = RealNumber('1.01'); _sage_const_0p2 = RealNumber('0.2')# Series, fractions, quotients, conversions, MILP types, polyhedra, LLL options and p-adic
# printing: where two rings meet, and which options and conversions are refused.
# The values are SageMath 10.10's.
import operator
from fractions import Fraction

def show(name, f):
    try:
        r = f()
        r = str(r).replace('\n', ' / ')
    except Exception as e:
        r = '%s %s' % (type(e).__name__, str(e).split('\n')[_sage_const_0 ][:_sage_const_90 ] if type(e).__name__ in ('KeyError', 'RuntimeError', 'NameError') else '')
    print(name, '=>', r)

def with_ring(r):
    return '%s in %s' % (r, r.parent())

Z, Q, F = [PowerSeriesRing(k, 'x') for k in (ZZ, QQ, GF(_sage_const_7 ))]
LZ, LQ, LF = [LaurentSeriesRing(k, 'x') for k in (ZZ, QQ, GF(_sage_const_7 ))]

print('# composition: the precision and the valuation come before the common ring')
for s in ['Z([1,7])(F([0,1],3))', 'Z([1,7],4)(F([0,1],3))', 'Z([1,0,7])(F([0,1],3))', 'Z([7,1])(F([0,1],3))',
          'F([1,1],4)(Z([7,1]))', 'F([1,1])(Z([7,1]))', 'F([1,1],4)(Z([0,7]))', 'F([1,1],4)(Z([0,1,7],5))',
          'Z([1,1],4)(F([0,2,1],3))', 'Q([1,1],4)(F([0,1],3))', 'Q(1)(F(0))', 'F([1,1],4)(Z(0))',
          'LZ([7,1])(F([0,1],3))', 'F([1,1],4)(Z.gen())']:
    show(s, lambda: with_ring(sage_eval(s, globals())))

print('# real and complex series with algebraic numbers')
R20 = RealField(_sage_const_20 )
for k in [RR, CC, RDF, CDF, R20, QQ, AA, QQbar]:
    s = PowerSeriesRing(k, 'x')(_sage_const_2 )
    for c in [QQbar(_sage_const_2 ), AA(_sage_const_2 ), PowerSeriesRing(QQbar, 'x')(_sage_const_2 ), PowerSeriesRing(AA, 'x')(_sage_const_2 )]:
        for op in (operator.add, operator.mul, operator.eq, operator.ne):
            for a, b in ((s, c), (c, s)):
                show('%s %s %s' % (a.parent(), op.__name__, b.parent()), lambda: op(a, b) if op in (operator.eq, operator.ne) else op(a, b).parent())

print('# square roots stay in the ring where the root is')
for s in ['Z([1],4)', 'Z([4],4)', 'Z(9)', 'LZ.gen()^2', '4*LZ.gen()^2', 'LZ([1,2,1])', 'LQ.gen()^2', 'F([1],4)', 'Q([1,2,1],4)',
          "PowerSeriesRing(Zp(3,4),'x')([1],4)", "PowerSeriesRing(Zp(3,4),'x')([4],4)"]:
    show('sqrt ' + s, lambda: with_ring(sage_eval(s, globals()).sqrt()))

print('# == with a polynomial in several variables')
for s in [Q.gen(), F.gen(), Z(_sage_const_1 ), LQ.gen(), Q(_sage_const_0 )]:
    for g in [QQ['x,y'].gen(_sage_const_0 ), QQ['x,y'].gen(_sage_const_1 ), ZZ['x,y'](_sage_const_1 ), GF(_sage_const_7 )['x,y'].gen(_sage_const_0 ), QQ['u,v'].gen(_sage_const_0 ), QQ['x,y'](_sage_const_0 )]:
        show('%s ? %s' % (with_ring(s), with_ring(g)), lambda: (s == g, g == s, s != g, g != s))

print('# Python numbers with a series over GF(7)')
for c in [float(_sage_const_0p5 ), float(_sage_const_1 ), Fraction(int(_sage_const_1 ), int(_sage_const_2 )), complex(_sage_const_1 , _sage_const_1 ), None, 'a', [_sage_const_1 ]]:
    for op in (operator.add, operator.sub, operator.mul, operator.truediv, operator.eq):
        if type(c) is Fraction or (type(c) is str and op is operator.mul):
            continue
        show('%s F(1) %r' % (op.__name__, c), lambda: op(F(_sage_const_1 ), c))
        show('%s %r F(1)' % (op.__name__, c), lambda: op(c, F(_sage_const_1 )))

print('# fractions with numbers')
K = ZZ['x'].fraction_field()
x = ZZ['x'].gen()
for c in [RR(_sage_const_2 ), RDF(_sage_const_2 ), CC(_sage_const_2 ), QQbar(_sage_const_2 ), AA(_sage_const_2 ), _sage_const_2 , _sage_const_1 /_sage_const_2 , GF(_sage_const_7 )(_sage_const_2 )]:
    show('K(2) and %s in %s' % (c, parent(c)), lambda: (K(_sage_const_2 ) == c, c == K(_sage_const_2 ), K(_sage_const_2 ) != c, K(x) == c))
    show('1/x + %s in %s' % (c, parent(c)), lambda: parent(_sage_const_1 /x + c))
show('(1/x + RR(2))(1)', lambda: (_sage_const_1 /x + RR(_sage_const_2 ))(_sage_const_1 ))
show('(1/x - RR(2))(1)', lambda: (_sage_const_1 /x - RR(_sage_const_2 ))(_sage_const_1 ))
show('(RR(2)*(1/x))(4)', lambda: (RR(_sage_const_2 )*(_sage_const_1 /x))(_sage_const_4 ))

Kn = QuadraticField(_sage_const_2 , 'a')
n = Kn.gen()
f = n/Kn['x'].gen()
for s in ["f == RR(2)", "RR(2) == f", "f != RR['x'].gen()", "f == float(0)", "f - f == RR(0)", "f*RR(0)", "f/RR(0)", "f*Kn['x'].gen() == RR(2)", "f == QQbar(2).sqrt()/QQbar['x'].gen()",
          "1/Kn['x'].gen() + 1/x", "1/x + Kn['x'].gen()", "Kn(2) + 1/x", "Kn(1) - 1/(x + 1)", "n + 1/x", "1/x*n", "n/(x + 1)"]:
    show(s, lambda: sage_eval(s, globals()))

print('# series over unrelated number fields')
fields = [('a', QuadraticField(_sage_const_2 , 'a')), ('b', QuadraticField(_sage_const_3 , 'b')), ('i', QuadraticField(-_sage_const_1 , 'i')), ('w', CyclotomicField(_sage_const_3 , 'w'))]
for m, k in fields:
    for n, l in fields:
        for c in (_sage_const_0 , _sage_const_1 ):
            A = PowerSeriesRing(k, 'x')(c)
            B = PowerSeriesRing(l, 'x')(c)
            C = LaurentSeriesRing(l, 'x')(c)
            show('%s %s %s' % (m, n, c), lambda: (A == B, A != B, A == C, C == A))

print('# HiGHS: a binary variable is an integer variable')
for solver in ('HiGHS', 'GLPK'):
    p = MixedIntegerLinearProgram(solver=solver)
    v = p.new_variable(integer=True, nonnegative=True)
    p.set_max(v[_sage_const_0 ], _sage_const_1 )
    show(solver, lambda: (p.is_integer(v[_sage_const_0 ]), p.is_binary(v[_sage_const_0 ]), p.is_real(v[_sage_const_0 ])))
    p.set_binary(v)
    show(solver, lambda: (p.is_integer(v[_sage_const_1 ]), p.is_real(v[_sage_const_1 ]), p.is_integer(v[_sage_const_0 ])))
    p.set_max(v[_sage_const_1 ], _sage_const_1 )
    p.set_integer(v)
    show(solver, lambda: (p.is_integer(v[_sage_const_1 ]), p.is_real(v[_sage_const_1 ])))

print('# zero rays and lines')
for k in (RDF, QQ, ZZ):
    for d in (_sage_const_1 , _sage_const_2 ):
        for w in ('rays', 'lines'):
            show('%s %s %s' % (k, w, d), lambda: Polyhedron(base_ring=k, **{w: [[_sage_const_0 ]*d]}))
            show('%s %s %s with a vertex' % (k, w, d), lambda: Polyhedron(vertices=[[_sage_const_1 ]*d], base_ring=k, **{w: [[_sage_const_0 ]*d]}))
show('ambient_dim', lambda: Polyhedron(vertices=[[_sage_const_0 ]], ambient_dim=_sage_const_3 /_sage_const_2 ))

print('# what enters the arithmetic of a quotient ring')
for k in (QQ, GF(_sage_const_2 ), Zmod(_sage_const_6 ), QuadraticField(_sage_const_2 , 'a')):
    P = k['x,y']
    a = P.quotient([P.gen(_sage_const_0 )**_sage_const_2 ]).gen(_sage_const_0 )
    for c in [SR(_sage_const_1 ), SR.var('x'), QQbar(_sage_const_1 ), AA(_sage_const_1 ), {(_sage_const_0 , _sage_const_0 ): _sage_const_1 }, {}, [_sage_const_1 ], (_sage_const_1 ,), 'x', None, _sage_const_1 , GF(_sage_const_2 )(_sage_const_1 ), GF(_sage_const_3 )(_sage_const_1 ), Zmod(_sage_const_4 )(_sage_const_1 ),
              QuadraticField(_sage_const_2 , 'a').gen(), P.gen(_sage_const_1 ), P.base_ring()['z'].gen(), ZZ['x'].gen(), QQ['x,y'].gen(_sage_const_0 ), ZZ['x,y'].fraction_field()(_sage_const_1 )]:
        for op in (operator.add, operator.mul):
            show('%s %s %s' % (k, op.__name__, c), lambda: with_ring(op(a, c)))
            show('%s %s %s' % (c, op.__name__, k), lambda: with_ring(op(c, a)) if type(c) is not str or op is operator.add else None)
        show('%s == %s' % (k, c), lambda: (a == c, a != c, a.parent()(_sage_const_1 ) == c))
P2, P4 = GF(_sage_const_2 )['x,y'], GF(_sage_const_4 , 'g')['x,y']
a, b = P2.quotient([P2.gen(_sage_const_0 )**_sage_const_2 ]).gen(_sage_const_0 ), P4.quotient([P4.gen(_sage_const_0 )**_sage_const_2 ]).gen(_sage_const_0 )
show('quotients over GF(2) and GF(4)', lambda: (with_ring(a + b), with_ring(b*(a + _sage_const_1 )), a == b, a != b))

print('# conversions of polynomials between rings')
half = QQ['x,y'].gen(_sage_const_0 )/_sage_const_2 
for s in ["ZZ['x'](half)", "ZZ['x'](2*half)", "ZZ['x'](QQ['x,y'](1/2))", "ZZ['x'](QQ['x'].gen()/2)", "ZZ['x,y'](half)", "ZZ['x,y'](QQ['x'].gen()/2)",
          "ZZ['x,y']('x/2')", "GF(7)['x,y'](RR['x'].gen() + RR('1.5'))", "GF(7)['x,y'](RR['x'].gen() + 1)", "GF(7)['x,y'](RR['x'](2))", "GF(7)['x,y'](RDF['x'].gen())",
          "GF(7)['x,y'](RR['x,y'].gen(0)*RR('1.5'))", "GF(7)['x,y'](RR['x,y'].gen(0)*2)", "GF(7)['x,y'](QQ['x'].gen()/2)", "GF(7)['x,y'](QQ['x'](1/2))", "GF(7)['x,y'](half)",
          "GF(7)['x,y'](AA(3/2))", "GF(7)['x,y'](QQbar(3/2))", "GF(7)['x,y'](AA['x,y'].gen(0)*AA(3/2))", "Zmod(6)['x,y'](RR['x'].gen())", "Zmod(49)['x,y'](QQ['x'].gen()/2)",
          "QQ['x,y'](RR['x'].gen())", "QQ['x,y'](CC['x'].gen()^2 - CC['x'].gen())", "QQ['x,y'](2*RR['x'].gen())", "QQ['x,y'](AA['x'].gen()*AA(2).sqrt())", "ZZ['x,y'](AA['x'].gen()/2)", "QQ['x,y'](RR['x'](1))", "QQ['x,y'](AA['x'].gen()/2)", "ZZ['x,y'](RR['y'].gen())", "GF(7)['x,y'](RR('1.5'))",
          "QQ['x,y'].monomial(2)", "QQ['x,y'].monomial(2, 1)", "QQ['x,y'].monomial((2, 1))", "RR['x,y'].monomial(2)", "factor(ZZ['x'].gen(), limit=1)", "factor(12, limit=3)"]:
    show(s, lambda: with_ring(sage_eval(s, globals())) if not s.startswith('factor') else sage_eval(s, globals()))

print('# names of Groebner basis algorithms')
I = QQ['x,y'].ideal([QQ['x,y'].gen(_sage_const_0 )**_sage_const_2  - QQ['x,y'].gen(_sage_const_1 )])
for s in ['', 'bogus', 'libsingular', 'libsingular:', 'libsingular:bogus', 'libsingular:std', 'libsingular:slimgb', 'libsingular:groebner', 'libsingular:stdhilb',
          'libsingular:Std', 'libsingular:std:x', 'singular', 'singular:std', 'singular:bogus', 'singular:', 'Singular', 'Singular:std', 'toy', 'toy:', 'toy:buchberger',
          'toy:buchberger2', 'toy:d_basis', 'toy:bogus', 'magma:bogus', 'msolve:bogus', 'giac:bogus', 'macaulay', 'polybori']:
    show(repr(s), lambda: list(I.groebner_basis(s)))

print('# LLL options')
A = matrix(ZZ, [[_sage_const_1 , _sage_const_2 , _sage_const_3 ], [_sage_const_4 , _sage_const_5 , _sage_const_6 ], [_sage_const_7 , _sage_const_8 , _sage_const_10 ]])
for fp in [None, 'fp', 'ld', 'xd', 'rr', 'qd', 'bogus', '', _sage_const_0 , _sage_const_1 ]:
    for alg in ('fpLLL:wrapper', 'fpLLL:heuristic', 'fpLLL:fast', 'pari', 'NTL:LLL'):
        show('fp=%r %s' % (fp, alg), lambda: A.LLL(fp=fp, algorithm=alg).nrows())
for prec in [-_sage_const_2 , -_sage_const_1 , _sage_const_0 , _sage_const_1 , _sage_const_52 , 'a', None]:
    for alg in ('fpLLL:wrapper', 'fpLLL:proved', 'pari', 'NTL:LLL'):
        show('prec=%r %s' % (prec, alg), lambda: A.LLL(prec=prec, algorithm=alg).nrows())
for d, e in [(None, _sage_const_0p49 ), (None, _sage_const_0p5 ), (None, _sage_const_0p99 ), (None, _sage_const_0p995 ), (None, _sage_const_1 ), (None, _sage_const_1p1 ), (_sage_const_0p25 , None), (_sage_const_0p251 , None), (_sage_const_0p26 , None),
             (_sage_const_0p36 , _sage_const_0p599 ), (_sage_const_0p36 , _sage_const_0p6 ), (_sage_const_0p75 , _sage_const_0p85 ), (_sage_const_0p75 , _sage_const_0p9 ), (_sage_const_1p01 , None)]:
    for alg in ('fpLLL:wrapper', 'pari', 'NTL:LLL'):
        show('delta=%s eta=%s %s' % (d, e, alg), lambda: A.LLL(delta=d, eta=e, algorithm=alg).nrows())
show('several', lambda: A.LLL(fp='bogus', prec=-_sage_const_2 ))
show('several', lambda: A.LLL(fp='bogus', eta=_sage_const_0p2 ))
show('several', lambda: A.LLL(prec=_sage_const_2 , eta=_sage_const_0p2 ))
show('no rows', lambda: matrix(ZZ, _sage_const_0 , _sage_const_0 ).LLL(fp='bogus', prec=-_sage_const_2 , eta=_sage_const_2 ).nrows())

print('# p-adic bars with signed digits, and the print options of a sum')
for p in (_sage_const_2 , _sage_const_3 , _sage_const_5 ):
    for kw in [dict(), dict(show_prec=False), dict(print_sep=':'), dict(show_prec='bigoh')]:
        R = Qp(p, _sage_const_3 , print_mode='bars', print_pos=False, **kw)
        print(p, kw, [str(R(n)) for n in (_sage_const_0 , _sage_const_1 , -_sage_const_1 , _sage_const_2 , p, -p, p + _sage_const_2 , _sage_const_1 /p, -_sage_const_1 /p, -_sage_const_1 /p**_sage_const_2 , _sage_const_1 /(p + _sage_const_1 ))])
opts = [dict(), dict(print_mode='bars'), dict(print_mode='bars', print_sep=':'), dict(print_mode='bars', print_pos=False), dict(print_mode='bars', show_prec=False),
        dict(print_mode='bars', print_sep='+', print_pos=False), dict(print_mode='digits'), dict(print_mode='digits', print_alphabet='abc'),
        dict(print_mode='digits', show_prec=False), dict(print_mode='terse'), dict(print_mode='terse', print_pos=False), dict(print_mode='val-unit'),
        dict(print_pos=False), dict(show_prec=False), dict(print_max_terms=_sage_const_1 ), dict(print_max_terms=_sage_const_2 )]
for u in opts:
    print(u, [str(Zp(_sage_const_3 , _sage_const_3 , **u)(_sage_const_1 ) - Zp(_sage_const_3 , _sage_const_3 , **w)(_sage_const_2 )) for w in opts])