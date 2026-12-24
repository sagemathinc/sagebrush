# Generated from ../test_algebraic_conversions.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_7 = Integer(7); _sage_const_2p0 = RealNumber('2.0'); _sage_const_2p5 = RealNumber('2.5'); _sage_const_8 = Integer(8); _sage_const_10 = Integer(10); _sage_const_20 = Integer(20); _sage_const_60 = Integer(60); _sage_const_400 = Integer(400); _sage_const_4 = Integer(4); _sage_const_9 = Integer(9); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_100 = Integer(100); _sage_const_5 = Integer(5); _sage_const_2600 = Integer(2600); _sage_const_2601 = Integer(2601); _sage_const_5000 = Integer(5000); _sage_const_2000 = Integer(2000)# Conversions and comparisons of algebraic numbers, symbolic constants and
# quotient ring elements that gave wrong answers or crashed (#19427, #19420,
# #20556, #20559, #21821, #21323, #21334, #19649, #20519, #20744, #19875, #20475)
from decimal import Decimal
def row(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
# #19427: Integer of a symbolic expression is exact or an error
row("Integer(SR(3/2))", lambda: Integer(SR(_sage_const_3 /_sage_const_2 )))
row("Integer(pi)", lambda: Integer(pi))
row("ZZ(sqrt(2))", lambda: ZZ(sqrt(_sage_const_2 )))
row("Integer(-e)", lambda: Integer(-e))
row("Integer(SR(7))", lambda: Integer(SR(_sage_const_7 )))
row("Integer(SR(2.0))", lambda: Integer(SR(_sage_const_2p0 )))
row("Integer(SR(2.5))", lambda: Integer(SR(_sage_const_2p5 )))
row("Integer(log(8)/log(2))", lambda: Integer(log(_sage_const_8 )/log(_sage_const_2 )))
row("Integer, large", lambda: (Integer(_sage_const_10 **_sage_const_20 *log(_sage_const_8 )/log(_sage_const_2 )), Integer((log(_sage_const_8 )/log(_sage_const_2 ))**_sage_const_60 )))
row("Integer, larger", lambda: Integer(SR(_sage_const_10 )**_sage_const_400 *log(_sage_const_4 )/log(_sage_const_2 )) == _sage_const_2 *_sage_const_10 **_sage_const_400 )
row("Integer, large, not equal", lambda: Integer(_sage_const_10 **_sage_const_20 *log(_sage_const_8 )/log(_sage_const_2 ) + pi/_sage_const_10 **_sage_const_9 ))
row("Integer(SR.var('x'))", lambda: Integer(SR.var('x')))
row("Integer(oo)", lambda: Integer(oo))
row("Integer(float('inf'))", lambda: Integer(float('inf')) is None)
row("Integer(2.0), ZZ(float(3))", lambda: (Integer(_sage_const_2p0 ), ZZ(float(_sage_const_3 ))))
row("Integer(2.5)", lambda: Integer(_sage_const_2p5 ))
# #19420: nor is a Decimal truncated
row("ZZ(Decimal('2.5'))", lambda: ZZ(Decimal('2.5')))
row("is_power_of Decimal", lambda: ZZ(_sage_const_4 ).is_power_of(Decimal('2.5')))
# #20556, #20559
for F in (AA, QQbar):
    t = F['t'].gen()
    row("squarefree", lambda: ((t - _sage_const_1 )**_sage_const_2 ).squarefree_decomposition())
    row("squarefree 2", lambda: (_sage_const_3 *(t - _sage_const_1 )**_sage_const_2 *(t**_sage_const_2  + _sage_const_1 )).squarefree_decomposition())
    row("is_one", lambda: (F(_sage_const_1 ).is_one(), F(_sage_const_2 ).is_one(), (F(_sage_const_2 ).sqrt()**_sage_const_2 /_sage_const_2 ).is_one()))
    row("is_unit", lambda: (F(_sage_const_2 ).sqrt().is_unit(), F(_sage_const_0 ).is_unit()))
    row("inverse series", lambda: (t + _sage_const_1 ).inverse_series_trunc(_sage_const_4 ))
# #21821: F[['t']] is a power series ring
for F in (AA, QQbar, RR, CC, RDF, CDF, RealField(_sage_const_100 ), ComplexField(_sage_const_100 ), QQ, NumberField(polygen(QQ, 'x')**_sage_const_2  - _sage_const_2 , 'a')):
    row("F[['t']]", lambda: F[['t']])
    row("F['t']", lambda: F['t'])
    row("1/(1 - t)", lambda: _sage_const_1 /(_sage_const_1  - F[['t']].gen() + O(F[['t']].gen()**_sage_const_3 )))
# #21323: equality with the inexact fields
row("gens", lambda: (AA['t'].gen() == RR['t'].gen(), QQbar['t'].gen() == CC['t'].gen(), AA['t'].gen() == RR['s'].gen()))
row("constants", lambda: (AA['t'](_sage_const_2 ) == RR(_sage_const_2 ), QQbar['t'](_sage_const_2 ) == CC(_sage_const_2 ), AA['t'](_sage_const_2 ) == _sage_const_2p0 , _sage_const_2p0  == AA['t'](_sage_const_2 ), AA['t'](_sage_const_2 ) == RDF(_sage_const_2 )))
row("unequal", lambda: (AA['t'](_sage_const_2 ) == RR(_sage_const_3 ), AA['t'](_sage_const_2 ) != RR(_sage_const_2 ), AA['t'].gen() == RR(_sage_const_2 ), AA['t'](_sage_const_0 ) == RR(_sage_const_0 ), AA['t'](_sage_const_0 ) == RR(_sage_const_1 )))
row("thirds", lambda: AA['t'](AA(_sage_const_1 )/_sage_const_3 ) == RR['t'](_sage_const_1 /_sage_const_3 ))
# #21334: a zero base has no negative power, with a modulus or without
for F in (AA, QQbar):
    t = F['t'].gen()
    row("pow(0, -1, m)", lambda: pow(t - t, -_sage_const_1 , t**_sage_const_2  + _sage_const_1 ))
    row("pow(0, -1)", lambda: (t - t)**-_sage_const_1 )
    row("pow(t, 5, m)", lambda: pow(t, _sage_const_5 , t**_sage_const_2  + _sage_const_1 ))
# #19649, #20744
latex.extra_preamble('')
latex.add_to_preamble('P'); latex.add_to_preamble('P'); latex.add_to_preamble('Q')
print(latex.extra_preamble())
latex.extra_preamble('')
v = var('al', n=_sage_const_2 , latex_name='A')
print(latex(v[_sage_const_0 ] - v[_sage_const_1 ])); print(latex(v[_sage_const_0 ]**_sage_const_2 *v[_sage_const_1 ] + sin(v[_sage_const_1 ])))
print(latex(_sage_const_1 /v[_sage_const_0 ])); print(latex(sqrt(v[_sage_const_0 ]))); print(latex(x**v[_sage_const_1 ])); print(latex(v[_sage_const_0 ]/v[_sage_const_1 ]))
a = var('a', n=_sage_const_3 , latex_name='B')
print(latex(_sage_const_1 /a[_sage_const_0 ] + a[_sage_const_1 ])); print(latex(sqrt(a[_sage_const_2 ]))); print(latex(x**a[_sage_const_0 ]))
# #20519
A = matrix(SR, _sage_const_1 , _sage_const_1 ); A[:, :] = [['2golden_ratio']]
row("golden_ratio", lambda: (A[_sage_const_0 , _sage_const_0 ].variables(), A[_sage_const_0 , _sage_const_0 ].n()))
row("log2", lambda: (SR('log2').variables(), SR('log2').n(), bool(SR('log2') == log(_sage_const_2 ))))
row("golden_ratio identity", lambda: bool(SR('golden_ratio')**_sage_const_2  == SR('golden_ratio') + _sage_const_1 ))
row("golden_ratio digits", lambda: SR('golden_ratio').n(_sage_const_100 ))
catalan = var('catalan'); row("declared", lambda: SR('catalan + 1').variables())
# #19875, #20475
X = QQ['X'].gen(); K = NumberField(X**_sage_const_2  - _sage_const_2 , 'u'); Q = X.parent().quotient(X**_sage_const_2  - _sage_const_2 , 'u'); w = Q.gen()
row("quotient hash", lambda: (w**_sage_const_2  in {_sage_const_2 }, w**_sage_const_2  == _sage_const_2 , hash(w**_sage_const_2 ) == hash(_sage_const_2 ), len({w, w + _sage_const_0 , w**_sage_const_2 , _sage_const_2 })))
row("is_zero, is_one", lambda: ((w**_sage_const_2  - _sage_const_2 ).is_zero(), w.is_zero(), (w**_sage_const_2  - _sage_const_1 ).is_one(), w.is_one()))
row("Q(K.gen())", lambda: (Q(K.gen()), Q(K.gen() + _sage_const_1 /_sage_const_2 ), Q(K.gen()).parent() is Q))
row("K(Q.gen())", lambda: (K(w), K(w + _sage_const_1 /_sage_const_2 )*K.gen(), K(w).parent() is K))
Y = K['Y'].gen(); L = K.extension(Y**_sage_const_2  - _sage_const_3 , 'v')
row("K(L.gen()^2)", lambda: (K(L.gen()**_sage_const_2 ), K(L.gen()**_sage_const_2 ).parent() is K))
row("K(L.gen())", lambda: K(L.gen()))
row("relative is_zero", lambda: (L.zero().is_zero(), L.one().is_one(), L.gen().is_zero()))
row("relative field to its base", lambda: (K(L(_sage_const_2 )), (L(K.gen()) + K.gen()).parent() is L))
row("K(L(a))", lambda: K(L(K.gen())))  # (Sage: a ValueError, although L(a) == a)
# a quotient ring over QQ and the number fields: the same field only in the same variable
X = QQ['X'].gen(); Y = QQ['Y'].gen()
K = NumberField(X**_sage_const_2  - _sage_const_2 , 'a'); a = K.gen(); Q = X.parent().quotient(X**_sage_const_2  - _sage_const_2 , 'w'); w = Q.gen()
v = Y.parent().quotient(Y**_sage_const_2  - _sage_const_2 , 'v').gen()
row("another variable", lambda: (v == a, a == v, v != a, v.parent()(a), v.parent()(_sage_const_2 ) == K(_sage_const_2 )))
row("K(v)", lambda: K(v))
row("w == a", lambda: (w == a, a == w, w**_sage_const_2  + w == _sage_const_2  + a, w == a + _sage_const_1 , w in K, a in Q, v in K, a in v.parent()))
for n, f in (("ideal", lambda: K.ideal(_sage_const_2 )), ("order", lambda: K.ring_of_integers()), ("class group", lambda: K.class_group()),
             ("unit group", lambda: K.unit_group()), ("prime", lambda: K.primes_above(_sage_const_2 )[_sage_const_0 ]), ("list", lambda: [_sage_const_0 , _sage_const_1 ])):
    row(n, lambda: (w == f(), f() == w, w != f()))
    row(n + " in Q", lambda: K.ideal(_sage_const_2 ) in Q)
g = _sage_const_2 *X**_sage_const_2  - _sage_const_3 ; H = NumberField(g, 'h'); D = X.parent().quotient(g, 'd'); E = X.parent().quotient(X**_sage_const_2  - _sage_const_3 /_sage_const_2 , 'e')
row("non-monic", lambda: (H(D.gen()), D(H.gen()), H(D.gen()**_sage_const_2 ), H(E.gen()), E(H.gen()), D.gen() == H.gen(), H.gen() == E.gen()))
row("other modulus", lambda: (X.parent().quotient(X**_sage_const_2  - _sage_const_3 , 'w')(a), X.parent().quotient(X**_sage_const_2  - _sage_const_3 , 'w').gen() == a))
row("K(other modulus)", lambda: K(X.parent().quotient(X**_sage_const_2  - _sage_const_3 , 'w').gen()))
row("over ZZ", lambda: (ZZ['X'].quotient(ZZ['X'](X**_sage_const_2  - _sage_const_2 ), 'w')(a), K(ZZ['X'].quotient(ZZ['X'](X**_sage_const_2  - _sage_const_2 ), 'w').gen())))
row("over ZZ, 1/3", lambda: ZZ['X'].quotient(ZZ['X'](X**_sage_const_2  - _sage_const_2 ), 'w')(a + _sage_const_1 /_sage_const_3 ))
row("fields in two variables", lambda: (NumberField(Y**_sage_const_2  - _sage_const_2 , 'a'), NumberField(Y**_sage_const_2  - _sage_const_2 , 'a') == K, NumberField(X**_sage_const_2  - _sage_const_2 , 'a') is K))
# the inexact fields beside AA, QQbar and a relative number field, in both orders
L = K.extension(K['T'].gen()**_sage_const_2  - _sage_const_3 , 'b')
for R in (RR, RDF, CC, CDF, RealField(_sage_const_100 ), ComplexField(_sage_const_100 )):
    S = R['t']
    for A in (AA, QQbar, L):
        P = A['t']
        row("gen, gen", lambda: (P.gen() == S.gen(), S.gen() == P.gen(), P.gen() == R['u'].gen(), R['u'].gen() == P.gen()))
        row("constants", lambda: [(P(c) == R(c), R(c) == P(c), P(c) == S(c), S(c) == P(c), P(c) != S(c)) for c in (_sage_const_0 , _sage_const_2 , _sage_const_1 /_sage_const_2 , _sage_const_1 /_sage_const_3 )])
        row("elements", lambda: [(A(c) == R(c), R(c) == A(c), A(c) == S(c), S(c) == A(c)) for c in (_sage_const_0 , _sage_const_2 , _sage_const_1 /_sage_const_3 )])
        row("linear", lambda: (P.gen()/_sage_const_2  + _sage_const_1  == S.gen()/_sage_const_2  + _sage_const_1 , S.gen()/_sage_const_2  + _sage_const_1  == P.gen()/_sage_const_2  + _sage_const_1 , P.gen()/_sage_const_3  == S.gen()/_sage_const_3 ))
for R in (CC, CDF, ComplexField(_sage_const_100 )):
    i, S, P = QQbar(I), R['t'], QQbar['t']
    row("I", lambda: (P(i) == S(R(I)), S(R(I)) == P(i), P(i) == R(I), R(I) == P(i), i == S(R(I)), P(-i) == S(R(I))))
    row("sqrt(2)", lambda: (P(QQbar(_sage_const_2 ).sqrt()) == S(R(_sage_const_2 ).sqrt()), P(i*QQbar(_sage_const_2 ).sqrt()) == R(_sage_const_0 , R(_sage_const_2 ).sqrt().real())))
# a zero base and a constant modulus
for F in (AA, QQbar):
    P = F['t']; t = P.gen()
    row("zero base", lambda: pow(P(_sage_const_0 ), -_sage_const_1 , P(_sage_const_1 )))
    row("zero base, 2", lambda: pow(P(_sage_const_0 ), -_sage_const_2 , P(_sage_const_2 )))
# Integer of complex, inexact and large constants
for n, c in (("I", I), ("SR(I)", SR(I)), ("CC(2)", SR(CC(_sage_const_2 ))), ("CDF(2)", SR(CDF(_sage_const_2 ))), ("C100(2)", SR(ComplexField(_sage_const_100 )(_sage_const_2 ))), ("2*I", _sage_const_2 *I)):
    row("Integer " + n, lambda: Integer(c))
    row("ZZ " + n, lambda: ZZ(c))
    row("is_power_of " + n, lambda: ZZ(_sage_const_4 ).is_power_of(c))
row("I^2", lambda: (Integer(I**_sage_const_2 ), ZZ(SR(I)**_sage_const_4 ), ZZ(sqrt(-_sage_const_2 )*sqrt(-_sage_const_8 )), ZZ(exp(I*pi))))
for n, c in (("2.0", SR(_sage_const_2p0 )), ("RDF(2)", SR(RDF(_sage_const_2 ))), ("log", log(_sage_const_8 )/log(_sage_const_2 )), ("7", SR(_sage_const_7 ))):
    row("an Integer: " + n, lambda: (ZZ(c).parent(), Integer(c).parent(), ZZ(c)**(-_sage_const_1 ), ZZ(c).is_prime(), int(c)))
row("3^2600", lambda: (Integer((log(_sage_const_8 )/log(_sage_const_2 ))**_sage_const_2600 ) == _sage_const_3 **_sage_const_2600 , ZZ(-(log(_sage_const_8 )/log(_sage_const_2 ))**_sage_const_2601 ) == -_sage_const_3 **_sage_const_2601 ))
row("10^5000", lambda: ZZ(SR(_sage_const_10 )**_sage_const_5000 *log(_sage_const_4 )/log(_sage_const_2 )) == _sage_const_2 *_sage_const_10 **_sage_const_5000 )
row("10^2000, not equal", lambda: ZZ(SR(_sage_const_10 )**_sage_const_2000 *log(_sage_const_4 )/log(_sage_const_2 ) + pi/_sage_const_10 **_sage_const_9 ))
row("Decimal NaN", lambda: ZZ(Decimal('NaN')))
row("Decimal Infinity", lambda: ZZ(Decimal('Infinity')) is None)
# a latex_name that looks like another variable's
u = var('u', n=_sage_const_2 , latex_name='m_{0}'); m = var('m_', n=_sage_const_2 , latex_name='M')
print(latex(u[_sage_const_0 ] + _sage_const_1 )); print(latex(u[_sage_const_0 ]*m[_sage_const_0 ] + u[_sage_const_1 ]**m[_sage_const_1 ])); print(latex(m[_sage_const_0 ] + u[_sage_const_1 ]))
p, q = var('pp', latex_name=r'\mathit{qq}'), var('qq', latex_name=r'\mathit{pp}')
print(latex(p - _sage_const_2 *q)); print(latex(p)); print(latex(q))
th, k1, k10 = var('th', latex_name=r'\theta'), var('k_1', latex_name='K'), var('k_10')
print(latex(th**_sage_const_2  + _sage_const_1 )); print(latex(k1 + k10))