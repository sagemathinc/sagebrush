# Generated from ../test_algebraic_conversions.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_7 = Integer(7); _sage_const_2p0 = RealNumber('2.0'); _sage_const_2p5 = RealNumber('2.5'); _sage_const_8 = Integer(8); _sage_const_10 = Integer(10); _sage_const_20 = Integer(20); _sage_const_60 = Integer(60); _sage_const_400 = Integer(400); _sage_const_4 = Integer(4); _sage_const_9 = Integer(9); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_100 = Integer(100); _sage_const_5 = Integer(5)# Conversions and comparisons of algebraic numbers, symbolic constants and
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