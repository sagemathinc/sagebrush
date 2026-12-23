# Generated from ../test_conversions_and_factorizations.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_6 = Integer(6); _sage_const_12 = Integer(12); _sage_const_18 = Integer(18); _sage_const_15 = Integer(15); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_0 = Integer(0); _sage_const_360 = Integer(360); _sage_const_7 = Integer(7); _sage_const_25 = Integer(25); _sage_const_20 = Integer(20); _sage_const_200 = Integer(200); _sage_const_62 = Integer(62); _sage_const_10 = Integer(10); _sage_const_8 = Integer(8); _sage_const_9 = Integer(9); _sage_const_4 = Integer(4); _sage_const_0p5 = RealNumber('0.5')# Factorizations compared with their units; symbolic expressions, dictionaries
# and field elements converted into polynomial rings; exact values of reals.
def p(*fs):
    """The value of each function, or the type of its error."""
    out = []
    for f in fs:
        try:
            out.append(str(f()))
        except Exception as e:
            out.append(type(e).__name__)
    print(*out, sep=' | ')

R = ZZ['x']; (x,) = R._first_ngens(1); K = NumberField(x**_sage_const_2  - _sage_const_2 , names=('a',)); (a,) = K._first_ngens(1)

print("factorizations")
for f, g in [(_sage_const_6 , _sage_const_6 ), (_sage_const_6 , -_sage_const_6 ), (-_sage_const_6 , -_sage_const_6 ), (_sage_const_12 , _sage_const_18 ), (QQ(_sage_const_2 )/_sage_const_15 , QQ(-_sage_const_2 )/_sage_const_15 )]:
    F, G = factor(f), factor(g); print(F == G, F != G, F < G, F <= G, F > G)
f = x**_sage_const_2  - _sage_const_1 
print(f.factor() == (-f).factor(), f.factor() == f.factor(), f.factor() == (_sage_const_2 *f).factor(), f.factor() != (-f).factor())
print(factor(_sage_const_6 ) == [(_sage_const_2 , _sage_const_1 ), (_sage_const_3 , _sage_const_1 )], factor(_sage_const_6 ) == _sage_const_6 , len({factor(_sage_const_6 ), factor(_sage_const_6 ), factor(-_sage_const_6 )}), factor(-_sage_const_6 ).unit(), factor(_sage_const_6 ).unit())
g = GF(_sage_const_5 )['t']([_sage_const_1 , _sage_const_0 , _sage_const_1 ]); print(g.factor() == g.factor(), g.factor() == (_sage_const_2 *g).factor())
h = QQ['x,y'].gen(_sage_const_0 )**_sage_const_2  - _sage_const_1 ; print(h.factor() == h.factor(), h.factor() == (-h).factor())
I = K.ideal(_sage_const_6 ).factor(); print(I == K.ideal(_sage_const_6 ).factor(), I == K.ideal(_sage_const_3 ).factor())
for c in (_sage_const_12 , -_sage_const_12 , _sage_const_360 , _sage_const_1 , -_sage_const_1 ):
    F = R([c]).factor(); print(F, list(F), F.unit(), F.value(), latex(F))
print(factor(SR(_sage_const_15 )/_sage_const_2 , proof=True), factor(SR(_sage_const_12 ), proof=True), factor(SR(x**_sage_const_2  - _sage_const_1 ), proof=True))

print("a symbolic expression into a polynomial ring")
var('t u')
E = [t, t**_sage_const_2  + _sage_const_1 , t/_sage_const_2  + _sage_const_3 , (t + _sage_const_1 )**_sage_const_3 , SR(_sage_const_5 ), SR(_sage_const_1 )/_sage_const_2 , u, u*t, (u + _sage_const_1 )**_sage_const_2  - u**_sage_const_2  - _sage_const_2 *u, pi, sin(t)]
for S in (ZZ, QQ, GF(_sage_const_7 ), GF(_sage_const_25 , 'c'), Zmod(_sage_const_6 )):
    P = S['t']; p(*[lambda e=e: P(e) for e in E])
P = K['t']; p(*[lambda e=e: P(e) for e in E[:_sage_const_6 ]])
print(QQ['t'](t**_sage_const_2 /_sage_const_2 ).parent())

print("dictionaries over inexact fields")
for S in (RR, CC, RealField(_sage_const_20 )):
    P = S['x,y']
    print(P({(_sage_const_1 ,): _sage_const_1 , (_sage_const_1 , _sage_const_0 ): _sage_const_2 })(_sage_const_1 , _sage_const_1 ), P({(_sage_const_0 ,): _sage_const_1 , (_sage_const_0 , _sage_const_0 ): _sage_const_0 })(_sage_const_1 , _sage_const_1 ), P({(_sage_const_1 , _sage_const_0 ): _sage_const_2 , (_sage_const_1 ,): _sage_const_1 })(_sage_const_1 , _sage_const_1 ), P({(_sage_const_0 , _sage_const_1 ): _sage_const_3 , (_sage_const_2 ,): _sage_const_1 })(_sage_const_1 , _sage_const_2 ))
p(lambda: QQ['x,y']({(_sage_const_1 ,): _sage_const_1 , (_sage_const_1 , _sage_const_0 ): _sage_const_2 }), lambda: QQ['x,y']({(_sage_const_1 , _sage_const_0 ): _sage_const_1 , (_sage_const_0 , _sage_const_1 ): _sage_const_2 }))

print("exact values of real numbers")
for S in (RR, RealField(_sage_const_20 ), RealField(_sage_const_200 )):
    p(lambda: S(-_sage_const_3 ).exact_rational().parent(), lambda: S(-_sage_const_3 ).exact_rational(), lambda: S(_sage_const_0 ).exact_rational().parent(),
      lambda: S(_sage_const_1 /_sage_const_2 ).exact_rational(), lambda: S('NaN').exact_rational(), lambda: S(oo).exact_rational())
k = _sage_const_2 **_sage_const_62 
for r in ('RNDU', 'RNDN', 'RNDD', 'RNDZ'):
    S = RealField(_sage_const_10 , rnd=r); y = (S(_sage_const_1 ) >> (k + _sage_const_1 )) << (k + _sage_const_5 ); print(r, y.sign_mantissa_exponent())

print("discrete logarithms of and to units")
for n, b, c in [(_sage_const_2 , _sage_const_1 , _sage_const_0 ), (_sage_const_2 , _sage_const_1 , _sage_const_1 ), (_sage_const_2 , _sage_const_0 , _sage_const_1 ), (_sage_const_7 , _sage_const_3 , _sage_const_3 ), (_sage_const_7 , _sage_const_3 , _sage_const_2 ), (_sage_const_7 , _sage_const_0 , _sage_const_3 ), (_sage_const_7 , _sage_const_3 , _sage_const_0 ), (_sage_const_8 , _sage_const_1 , _sage_const_2 ), (_sage_const_8 , _sage_const_3 , _sage_const_3 ), (_sage_const_9 , _sage_const_4 , _sage_const_2 )]:
    p(lambda: Mod(b, n).log(Mod(c, n)))
p(lambda: Mod(_sage_const_3 , _sage_const_8 ).log(), lambda: Mod(_sage_const_0 , _sage_const_1 ).log(Mod(_sage_const_0 , _sage_const_1 )))

print("a number field element beside a constant polynomial")
print(a == K['y'](a), K['y'](a) == a, a != K['y'](a), a == K['y'].gen(), a == K['y'](_sage_const_1 ), K(_sage_const_2 ) == QQ['y'](_sage_const_2 ), _sage_const_2  == K['y'](_sage_const_2 ))
print(a == K['y,z'](a), K['y,z'](a) == a, a == K['y,z'].gen(_sage_const_0 ), a in K['y'], K['y'](a) in [a])
Y = K['y']; print(_sage_const_1 /_sage_const_2  in Y, Y.gen()**_sage_const_2  in Y, Y.gen() + a in Y, QQ['z'].gen() in Y, 'y' in Y, GF(_sage_const_5 )(_sage_const_1 ) in Y, _sage_const_0p5  in Y, sqrt(_sage_const_2 ) in Y, [_sage_const_1 , _sage_const_2 ] in Y, QQ['y'].gen() in Y)