# Generated from ../test_infinity_powers.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_5 = Integer(5); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_1p5 = RealNumber('1.5'); _sage_const_2p0 = RealNumber('2.0'); _sage_const_3p0 = RealNumber('3.0'); _sage_const_70 = Integer(70); _sage_const_100 = Integer(100); _sage_const_0 = Integer(0); _sage_const_0p0 = RealNumber('0.0'); _sage_const_8 = Integer(8); _sage_const_10 = Integer(10); _sage_const_1p2 = RealNumber('1.2'); _sage_const_0p5 = RealNumber('0.5')# Powers of the infinities and to them, and the logarithm of a conjugated negative number (#17476, #18686).
x = var('x')
print(_sage_const_1 /SR(-oo), _sage_const_5 /SR(-oo), x/SR(-oo), SR(oo)**-_sage_const_2 , SR(-oo)**-_sage_const_3 , SR(-oo)**(-_sage_const_1 /_sage_const_2 ), SR(-oo)**-_sage_const_1p5 )
print(SR(-oo)**_sage_const_2 , SR(-oo)**_sage_const_3 , SR(-oo)**_sage_const_2p0 , SR(-oo)**_sage_const_3p0 , SR(-oo)**RDF(_sage_const_2 ), SR(-oo)**(_sage_const_2 **_sage_const_70 ), SR(oo)**(_sage_const_1 /_sage_const_3 ), (-_sage_const_2 *SR(oo))**_sage_const_3 )
print(_sage_const_2 **SR(oo), _sage_const_2 **SR(-oo), (_sage_const_1 /_sage_const_2 )**SR(oo), (_sage_const_1 /_sage_const_2 )**SR(-oo), exp(SR(oo)), exp(SR(-oo)))
print((_sage_const_1 /x).subs(x=-oo), (x**_sage_const_2 ).subs(x=-oo), (x**_sage_const_3 ).subs(x=-oo), (x**_sage_const_2  + _sage_const_1 /x).subs(x=-oo))
print(limit(_sage_const_1 /x, x=-oo), limit(x**_sage_const_3 , x=-oo), limit(exp(x)*x**_sage_const_2 , x=-oo), limit(_sage_const_1 /x**_sage_const_3 , x=-oo))
f = SR('log(conjugate(x))')
print(f.subs(x=CC(-_sage_const_2 )), f.subs(x=CDF(-_sage_const_2 )), f.subs(x=RR(-_sage_const_2 )), f.subs(x=ComplexField(_sage_const_100 )(-_sage_const_2 )))
print(f.subs(x=CC(_sage_const_2 )), f.subs(x=CC(-_sage_const_2 , _sage_const_1 )), f.subs(x=CC(_sage_const_0 , _sage_const_1 )), SR('log(-conjugate(x))').subs(x=CC(_sage_const_2 )), log(SR(CC(-_sage_const_2 , -_sage_const_0p0 ))))
print(log(CC(-_sage_const_2 )), log(CC(-_sage_const_2 ).conjugate()), log(CDF(-_sage_const_2 )), log(ComplexField(_sage_const_100 )(-_sage_const_2 ).conjugate()), log(CC(_sage_const_2 )), log(CC(_sage_const_0 )), log(CDF(_sage_const_0 )))
print(log(-CC(_sage_const_8 ), _sage_const_2 ), log(CC(-_sage_const_2 ).conjugate(), _sage_const_10 ), log(CDF(-_sage_const_2 ).conjugate(), _sage_const_2p0 ), log(-CC(_sage_const_8 ), CC(_sage_const_3 )), log(CDF(-_sage_const_1p2 )))
print(log(CC(-_sage_const_1 ).conjugate()), log(CC(-I)**_sage_const_2 ), log(CC(-I)**_sage_const_2 , _sage_const_10 ), log(CDF(-_sage_const_1 ).conjugate()), log(CC(-_sage_const_1 )))
print([[(s.lhs(), s.rhs()) for s in v] for v in (solve(x == oo, x), solve(SR(-oo)**_sage_const_3  == x, x), solve(x == _sage_const_2 **SR(-oo), x))], solve(x == -oo, x, solution_dict=True))
# a logarithm to a base on the cut: CDF reads the sign of a zero imaginary part, and CC does over a positive base
b = CC(-_sage_const_2 ).conjugate(); d = CDF(-_sage_const_2 ).conjugate(); var('y')
print(log(b, b).real(), log(CDF(_sage_const_2 ), d), log(CDF(_sage_const_3 ), d).imag() > _sage_const_0 , log(d, d), log(d, -_sage_const_2 ), log(CDF(-_sage_const_2 ), d), log(d, x), log(d, _sage_const_1 /_sage_const_2 ))
print(log(CC(-_sage_const_1 ).conjugate(), e), log(b, _sage_const_2 ), log(b, _sage_const_2p0 ), log(b, CC(_sage_const_3 )), log(b, x), log(b, pi), log(b, CC(_sage_const_1 , _sage_const_1 )), log(b, I))
print(log(-_sage_const_2p0 , b).real(), log(CC(_sage_const_3 ), b).imag() < _sage_const_0 , log(_sage_const_5 , b), log(x, b), log(ComplexField(_sage_const_100 )(-_sage_const_2 ).conjugate(), _sage_const_2p0 ))
print(exp(y*log(x)).subs(x=b, y=I), (x**y).subs(x=b, y=I), (x**I).subs(x=b), log(x).subs(x=b), exp(y*log(x)).subs(x=b, y=_sage_const_1 /_sage_const_2 ), exp(y*log(x)).subs(x=b, y=_sage_const_1  + I))
# real powers of the infinities, and real numbers to them
print(SR(-oo)**(-sqrt(_sage_const_2 )), SR(oo)**(-pi), SR(oo)**pi, SR(oo)**sqrt(_sage_const_2 ), SR(oo)**(-log(_sage_const_2 )), SR(-oo)**RealField(_sage_const_100 )(_sage_const_3 ), SR(-oo)**RealField(_sage_const_100 )(_sage_const_2 ), SR(-oo)**RealField(_sage_const_100 )(-_sage_const_3 ))
print((_sage_const_1 /_sage_const_2 )**SR(oo), (_sage_const_1 /_sage_const_2 )**SR(-oo), (_sage_const_3 /_sage_const_2 )**SR(oo), (-_sage_const_1 /_sage_const_2 )**SR(oo), _sage_const_0p5 **SR(oo), _sage_const_2 **SR(oo), Integer(_sage_const_2 )**SR(-oo))
# x == oo, whatever the options and the assumptions
print((solve(x == oo, x), solve(x == oo, x, multiplicities=False), solve(x == oo, x, explicit_solutions=True), solve(x == oo, x, multiplicities=True), solve(x == -oo, x, multiplicities=True)))
assume(y > _sage_const_0 ); print((solve(x == oo, x), solve(x == -oo, x))); forget()