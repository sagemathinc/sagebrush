# Generated from ../test_numeric_zero_powers.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_100 = Integer(100); _sage_const_30 = Integer(30); _sage_const_8 = Integer(8); _sage_const_4 = Integer(4); _sage_const_7 = Integer(7); _sage_const_24 = Integer(24); _sage_const_5 = Integer(5); _sage_const_11 = Integer(11); _sage_const_3p00000000000000000000 = RealNumber('3.00000000000000000000'); _sage_const_0p500000000000000000000 = RealNumber('0.500000000000000000000'); _sage_const_1000000p50000000000000 = RealNumber('1000000.50000000000000'); _sage_const_1p0000000000000000000e30 = RealNumber('1.0000000000000000000e30'); _sage_const_1p0000000000000000000en30 = RealNumber('1.0000000000000000000e-30'); _sage_const_1p0000000000000000000e4000 = RealNumber('1.0000000000000000000e4000'); _sage_const_10 = Integer(10); _sage_const_54 = Integer(54); _sage_const_113 = Integer(113); _sage_const_250 = Integer(250); _sage_const_1001 = Integer(1001); _sage_const_99 = Integer(99); _sage_const_13 = Integer(13); _sage_const_300 = Integer(300); _sage_const_200 = Integer(200); _sage_const_22 = Integer(22); _sage_const_15 = Integer(15); _sage_const_80 = Integer(80); _sage_const_500 = Integer(500); _sage_const_3000 = Integer(3000); _sage_const_20 = Integer(20); _sage_const_52 = Integer(52); _sage_const_1p6 = RealNumber('1.6'); _sage_const_0p6 = RealNumber('0.6'); _sage_const_2p2 = RealNumber('2.2'); _sage_const_0p28 = RealNumber('0.28'); _sage_const_68 = Integer(68); _sage_const_4p1 = RealNumber('4.1'); _sage_const_0p5 = RealNumber('0.5'); _sage_const_0p8 = RealNumber('0.8'); _sage_const_1p2 = RealNumber('1.2'); _sage_const_1p09 = RealNumber('1.09'); _sage_const_6 = Integer(6); _sage_const_53 = Integer(53); _sage_const_64 = Integer(64); _sage_const_1p0 = RealNumber('1.0'); _sage_const_2p0 = RealNumber('2.0'); _sage_const_0p1 = RealNumber('0.1'); _sage_const_1e15 = RealNumber('1e15'); _sage_const_9 = Integer(9); _sage_const_12 = Integer(12); _sage_const_7001 = Integer(7001); _sage_const_1en310 = RealNumber('1e-310')# Powers of 0 and of units to complex exponents, digamma at any precision,
# sums in a coarse real field and embedded quadratic fields, recorded with
# Sage 10.10.  Rows where Sage's own answer is wrong are left out: see
# test_numeric_zero_powers.deviations.md.
import sys
sys.tracebacklimit = _sage_const_0
x = var('x')

def check(f):
    try:
        print(f())
    except Exception as exc:
        print(type(exc).__name__)

# 1. A power of 0 or 1 to a Gaussian exponent is held for display, and
# evaluated by a comparison, an operation or an approximation.
for z in (_sage_const_1 +I, _sage_const_1 /_sage_const_2 +I, _sage_const_2 -_sage_const_3 *I, (_sage_const_1 +I)/_sage_const_2 ):
    check(lambda: (_sage_const_0 **z, parent(_sage_const_0 **z), bool(_sage_const_0 **z == _sage_const_0 ), bool(_sage_const_0 **z != _sage_const_0 ), bool(_sage_const_0  == _sage_const_0 **z), bool(_sage_const_0 **z)))
    check(lambda: (N(_sage_const_0 **z), N(_sage_const_0 **z, _sage_const_100 ), numerical_approx(_sage_const_0 **z, digits=_sage_const_30 ), parent(N(_sage_const_0 **z))))
    check(lambda: (_sage_const_0 **z*_sage_const_2 , _sage_const_0 **z*pi, x*_sage_const_0 **z, _sage_const_1 -_sage_const_0 **z, I*_sage_const_0 **z, -(_sage_const_0 **z), abs(_sage_const_0 **z), _sage_const_0 **z/_sage_const_2 , (_sage_const_0 **z)**_sage_const_2 ))
    check(lambda: (bool(_sage_const_0 **z < _sage_const_1 ), bool(_sage_const_0 **z >= _sage_const_0 ), bool(_sage_const_0 **z <= _sage_const_0 ), bool(_sage_const_0 **z > _sage_const_0 ), bool(_sage_const_0 **z == _sage_const_1 ), bool(_sage_const_0 **z == x)))
check(lambda: (bool(_sage_const_0 **(_sage_const_1 +I) == _sage_const_0 **(_sage_const_2 +I)), bool(_sage_const_0 **(_sage_const_1 +I) + _sage_const_1  == _sage_const_1 ), bool(_sage_const_0 **(_sage_const_1 +I)*x == _sage_const_0 ), bool(_sage_const_0 **(_sage_const_1 +I) + x == x)))
check(lambda: (bool(_sage_const_0 **(_sage_const_1 +I) == QQbar(_sage_const_0 )), bool(QQbar(_sage_const_0 ) == _sage_const_0 **(_sage_const_1 +I)), bool(AA(_sage_const_0 ) >= _sage_const_0 **(_sage_const_1 +I)), bool(_sage_const_0 **(_sage_const_1 +I) == CC(_sage_const_0 ))))
check(lambda: (_sage_const_0 **(_sage_const_1 +I) in [_sage_const_0 ], (_sage_const_0 **(_sage_const_1 +I)).is_zero(), matrix([[_sage_const_0 **(_sage_const_1 +I)]]).is_zero(), (_sage_const_0 **(_sage_const_1 +I)).simplify()))
check(lambda: (sin(_sage_const_0 **(_sage_const_1 +I)), bool(sin(_sage_const_0 **(_sage_const_1 +I)) == _sage_const_0 ), N(cos(_sage_const_0 **(_sage_const_1 +I)) + _sage_const_1 )))
check(lambda: _sage_const_1 /_sage_const_0 **(_sage_const_1 +I))
check(lambda: _sage_const_0 **(_sage_const_1 +I)/_sage_const_0 **(_sage_const_1 +I))
check(lambda: (_sage_const_0 **(_sage_const_1 +I))**(-_sage_const_1 ))
check(lambda: (_sage_const_2 *_sage_const_1 **I, _sage_const_1 -_sage_const_1 **I, _sage_const_1 **I*I, _sage_const_1 **I/_sage_const_2 , _sage_const_1 **I+_sage_const_1 **I, -(_sage_const_1 **I), (_sage_const_1 **I)**_sage_const_2 , (_sage_const_1 **I).simplify()))
check(lambda: (bool(_sage_const_1 **I + _sage_const_1  == _sage_const_2 ), bool(_sage_const_2 *_sage_const_1 **I == _sage_const_2 ), bool(_sage_const_1 **I < _sage_const_2 )))

# 2. Undefined powers: held, then an error once evaluated.
for z in (I, -I, _sage_const_2 *I, I/_sage_const_2 , -_sage_const_1 +I, -_sage_const_1 /_sage_const_2 -_sage_const_2 *I):
    check(lambda: (_sage_const_0 **z, parent(_sage_const_0 **z)))
    check(lambda: N(_sage_const_0 **z))
    check(lambda: N(_sage_const_0 **z, _sage_const_100 ))
    check(lambda: bool(_sage_const_0 **z == _sage_const_0 ))
    check(lambda: _sage_const_0 **z*_sage_const_2 )
    check(lambda: -(_sage_const_0 **z))
check(lambda: bool(_sage_const_0 **I > _sage_const_0 ))
check(lambda: bool(_sage_const_0 **I == oo))
check(lambda: bool(_sage_const_0 **(_sage_const_1 +I) == _sage_const_0 **I))
check(lambda: (_sage_const_0 **I).is_zero())
check(lambda: (_sage_const_0 **I).simplify())
check(lambda: _sage_const_0 **((I**_sage_const_2 )/_sage_const_2 ))
check(lambda: _sage_const_0 **((I**_sage_const_2 )*_sage_const_3 /_sage_const_2 ))
check(lambda: (I-I)**(-_sage_const_1 /_sage_const_2 ))
check(lambda: _sage_const_0 **(-_sage_const_1 /_sage_const_2 ))
check(lambda: _sage_const_0 **((-I**_sage_const_2 )/_sage_const_2 ))
check(lambda: _sage_const_0 **(I**_sage_const_2 ))

# 3. From SR's 0, or by substitution, the power is evaluated at once.
check(lambda: (SR(_sage_const_0 )**(_sage_const_1 +I), _sage_const_0 **SR(_sage_const_1 /_sage_const_2 +I), SR(_sage_const_0 )**SR(_sage_const_2 -I), (x**(_sage_const_1 +I)).subs(x=_sage_const_0 ), (_sage_const_0 **x).subs(x=_sage_const_1 +I), (_sage_const_0 **(x+I)).subs(x=_sage_const_1 )))
check(lambda: SR(_sage_const_0 )**I)
check(lambda: _sage_const_0 **SR(-_sage_const_1 +I))
check(lambda: SR(_sage_const_0 )**((I**_sage_const_2 )/_sage_const_2 ))
check(lambda: (x**I).subs(x=_sage_const_0 ))
check(lambda: (_sage_const_0 **x).subs(x=I-_sage_const_1 ))
check(lambda: ((_sage_const_0 **I).subs(x=_sage_const_1 ), (_sage_const_1 **I).subs(x=_sage_const_1 )))

# 4. Real and complex constant exponents.
check(lambda: (_sage_const_0 **pi, _sage_const_0 **pi + _sage_const_1 , bool(_sage_const_0 **pi == _sage_const_0 ), bool(_sage_const_0 **sqrt(_sage_const_2 ) == _sage_const_0 ), bool(_sage_const_0 **pi < _sage_const_1 ), N(_sage_const_0 **pi + _sage_const_1 ), bool(_sage_const_0 **pi == _sage_const_0 **(_sage_const_1 +pi))))
check(lambda: (bool(_sage_const_0 **(_sage_const_1 +pi*I) == _sage_const_0 ), N(_sage_const_0 **pi) == _sage_const_0 ))
check(lambda: N(_sage_const_0 **(pi*I)))
check(lambda: N(_sage_const_0 **(-_sage_const_1 +pi*I)))
check(lambda: N(_sage_const_0 **(-pi)))
check(lambda: bool(_sage_const_0 **(-pi) == _sage_const_0 ))
check(lambda: bool(_sage_const_0 **(pi*I) == _sage_const_0 ))

# 5. Units to complex powers, and roots, against closed forms.
check(lambda: (bool(I**I == e**(-pi/_sage_const_2 )), bool((-_sage_const_1 )**I == e**(-pi)), bool((-I)**I == e**(pi/_sage_const_2 )), bool(I**(_sage_const_1 +I) == I*e**(-pi/_sage_const_2 ))))
check(lambda: (bool((-_sage_const_1 )**(_sage_const_1 +I) == -(-_sage_const_1 )**I), bool((-_sage_const_1 )**(_sage_const_1 +I) == -e**(-pi)), bool(I**(_sage_const_1 +I) == I*I**I), bool((-_sage_const_1 )**(_sage_const_1 +I) == (-_sage_const_1 )**(_sage_const_1 -I))))
check(lambda: (bool((-_sage_const_1 )**(_sage_const_1 +I) < _sage_const_0 ), bool((-_sage_const_1 )**I > _sage_const_0 ), bool(I**I < _sage_const_1 ), bool(I**I == _sage_const_0 ), bool(I**I == (-_sage_const_1 )**(I/_sage_const_2 ))))
check(lambda: (N(I**I), N((-_sage_const_1 )**I, _sage_const_100 ), N(I**(_sage_const_1 /_sage_const_3 +I)), N((-_sage_const_1 )**(_sage_const_1 /_sage_const_3 +I)), (-_sage_const_1 )**(_sage_const_1 +I)))
check(lambda: (bool((-_sage_const_8 )**(_sage_const_1 /_sage_const_3 ) == _sage_const_1 +I*sqrt(_sage_const_3 )), bool((-_sage_const_8 )**(_sage_const_1 /_sage_const_3 ) == -_sage_const_2 ), bool((-_sage_const_4 )**(_sage_const_1 /_sage_const_4 ) == _sage_const_1 +I), bool((_sage_const_2 *I)**(_sage_const_1 /_sage_const_2 ) == _sage_const_1 +I)))
check(lambda: (bool((-_sage_const_7 +_sage_const_24 *I)**(_sage_const_1 /_sage_const_2 ) == _sage_const_3 +_sage_const_4 *I), bool((-_sage_const_7 -_sage_const_24 *I)**(_sage_const_1 /_sage_const_2 ) == _sage_const_3 -_sage_const_4 *I), bool((-_sage_const_7 -_sage_const_24 *I)**(_sage_const_1 /_sage_const_2 ) == -_sage_const_3 +_sage_const_4 *I)))
check(lambda: (bool((-_sage_const_1 )**(-_sage_const_5 /_sage_const_3 ) == (-_sage_const_1 )**(_sage_const_1 /_sage_const_3 )), bool(I**(-_sage_const_1 /_sage_const_2 ) == (_sage_const_1 -I)/sqrt(_sage_const_2 )), bool((_sage_const_2 +_sage_const_11 *I)**(_sage_const_1 /_sage_const_3 ) == _sage_const_2 +I)))

# 6. Digamma: correctly rounded at every precision.
check(lambda: (psi(_sage_const_3p00000000000000000000 ), parent(psi(_sage_const_3p00000000000000000000 ))))
check(lambda: (psi(-_sage_const_0p500000000000000000000 ), psi(-_sage_const_1000000p50000000000000 )))
check(lambda: (psi(_sage_const_1p0000000000000000000e30 ), psi(_sage_const_1p0000000000000000000en30 ), psi(-_sage_const_1p0000000000000000000en30 ), psi(_sage_const_1p0000000000000000000e4000 )))
for p in (_sage_const_10 , _sage_const_24 , _sage_const_54 , _sage_const_113 , _sage_const_250 ):
    R = RealField(p)
    check(lambda: [psi(R(q)) for q in (_sage_const_1 /_sage_const_3 , -_sage_const_1 /_sage_const_3 , _sage_const_5 /_sage_const_2 , -_sage_const_7 /_sage_const_2 , _sage_const_1001 /_sage_const_7 , -_sage_const_99 /_sage_const_13 , _sage_const_1 /_sage_const_2 **_sage_const_300 , -_sage_const_1 /_sage_const_2 **_sage_const_300 , _sage_const_2 **_sage_const_200 /_sage_const_3 , _sage_const_22 /_sage_const_15 )])
for rnd in ('RNDU', 'RNDD', 'RNDZ'):
    R = RealField(_sage_const_80 , rnd=rnd)
    check(lambda: [psi(R(q)) for q in (_sage_const_5 /_sage_const_3 , -_sage_const_5 /_sage_const_3 , _sage_const_1 /_sage_const_2 **_sage_const_300 , -_sage_const_1 /_sage_const_2 **_sage_const_300 , _sage_const_2 **_sage_const_500 )])
check(lambda: (psi(RealField(_sage_const_100 )(_sage_const_0 )), psi(RealField(_sage_const_100 )(-_sage_const_3 )), psi(RealField(_sage_const_100 )(oo)), psi(RR(_sage_const_2 **_sage_const_3000 /_sage_const_3 ))))

# 7. CC with a real field of fewer bits.
for a in (RealField(_sage_const_20 )(_sage_const_1 /_sage_const_3 ), RealField(_sage_const_2 )(_sage_const_1 ), RealField(_sage_const_52 )(_sage_const_1 /_sage_const_3 ), RealField(_sage_const_20 )(oo), RealField(_sage_const_20 )(_sage_const_0 )):
    check(lambda: (CC(_sage_const_2 ,_sage_const_3 ) + a, a + CC(_sage_const_2 ,_sage_const_3 ), CC(_sage_const_2 ,_sage_const_3 ) - a, a - CC(_sage_const_2 ,_sage_const_3 ), parent(CC(_sage_const_2 ,_sage_const_3 ) + a)))
check(lambda: (CC(_sage_const_1 /_sage_const_3 ,_sage_const_1 /_sage_const_7 ) + RealField(_sage_const_20 )(_sage_const_1 /_sage_const_3 ), RealField(_sage_const_100 )(_sage_const_1 /_sage_const_3 ) + CC(_sage_const_2 ,_sage_const_3 ), CC(_sage_const_1 /_sage_const_3 ,_sage_const_1 /_sage_const_7 ) - RealField(_sage_const_52 )(_sage_const_1 /_sage_const_3 )))

# 8. Embedded quadratic fields meet in the left operand's field.
X = polygen(QQ, 'X')
S = NumberField(X**_sage_const_2 -X-_sage_const_1 , 't', embedding=_sage_const_1p6 )
T = NumberField(X**_sage_const_2 -X-_sage_const_1 , 't', embedding=-_sage_const_0p6 )
C = NumberField(X**_sage_const_2 -X-_sage_const_1 , 't', embedding=CC(-_sage_const_0p6 ))
P, M = NumberField(X**_sage_const_2 -_sage_const_5 , 's', embedding=_sage_const_2p2 ), NumberField(X**_sage_const_2 -_sage_const_5 , 's', embedding=-_sage_const_2p2 )
F, G = NumberField(_sage_const_2 *X**_sage_const_2 +_sage_const_3 *X-_sage_const_1 , 'e', embedding=_sage_const_0p28 ), NumberField(_sage_const_4 *X**_sage_const_2 -_sage_const_68 , 'f', embedding=-_sage_const_4p1 )
W, Z = NumberField(X**_sage_const_2 +X+_sage_const_1 , 'w', embedding=CC(-_sage_const_0p5 ,-_sage_const_0p8 )), CyclotomicField(_sage_const_3 )
for A, B in ((S, T), (T, S), (S, C), (C, S), (P, M), (S, M), (M, S), (F, G), (G, F), (W, Z), (Z, W), (QuadraticField(_sage_const_5 ), S)):
    a, b = A.gen(), B.gen()
    check(lambda: (a + b, a - b, a*b, a/b, parent(a + b) is A, A(b), A.coerce(b), A.has_coerce_map_from(B), b in A))
    check(lambda: (a == b, a == _sage_const_1  - b, a == -b, a == A(b), A(b) == b))
N3 = NumberField(X**_sage_const_2 -X-_sage_const_1 , 't')
D, E = NumberField(X**_sage_const_3 -_sage_const_2 , 'd', embedding=_sage_const_1p2 ), NumberField(X**_sage_const_3 -_sage_const_2 , 'd', embedding=CC(-_sage_const_0p6 ,_sage_const_1p09 ))
for A, B in ((S, N3), (N3, S), (D, E), (S, QuadraticField(_sage_const_2 )), (S, Z)):
    check(lambda: A.gen() + B.gen())
    check(lambda: A.gen() == B.gen())

# 9. An undefined power of 0 as part of an expression: equal expressions are
# equal, the rest decides where it cancels, and substitution leaves it.
f = function('f')
z = _sage_const_0 **(-pi)
check(lambda: (bool(z == _sage_const_0 **(-pi)), bool(z != _sage_const_0 **(-pi)), {z: _sage_const_1 }[_sage_const_0 **(-pi)], z in [_sage_const_0 **(-pi)], bool(_sage_const_1 /_sage_const_0 **pi == z), bool(_sage_const_0 **(pi*I) == _sage_const_0 **(pi*I))))
check(lambda: (bool(x + z == x + _sage_const_0 **(-pi)), bool(x + z == _sage_const_2 *x + z), bool(z == z + _sage_const_1 ), bool(z < z), bool(z <= z)))
check(lambda: (bool(f(_sage_const_0 **I) == f(_sage_const_0 **I)), bool(f(_sage_const_0 **I) != f(_sage_const_0 **I)), bool(x**(_sage_const_0 **I) == x**(_sage_const_0 **I)), {f(_sage_const_0 **I): _sage_const_3 }[f(_sage_const_0 **I)], bool(sin(_sage_const_0 **I) == sin(_sage_const_0 **I))))
check(lambda: (vector([z, _sage_const_1 ]) == vector([z, _sage_const_1 ]), bool(_sage_const_0 **I + _sage_const_1  == _sage_const_0 **I + _sage_const_1 ), bool(_sage_const_0 **I + x == _sage_const_0 **I + x)))
check(lambda: bool(_sage_const_0 **I == _sage_const_0 **I))
check(lambda: bool(_sage_const_0 **(-_sage_const_1 +I) == _sage_const_0 **(-_sage_const_1 +I)))
check(lambda: bool(f(_sage_const_0 **I) == f(_sage_const_0 **(_sage_const_2 *I))))
check(lambda: bool(sin(_sage_const_0 **I) == _sage_const_0 ))
check(lambda: bool(z < _sage_const_0 ))
check(lambda: ((f(_sage_const_0 **I)*x).subs(x=_sage_const_2 ), (f(_sage_const_0 **(_sage_const_1 +I))*x).subs(x=_sage_const_2 ), (x < _sage_const_1 **I).subs(x=_sage_const_0 ), (x == _sage_const_0 **I).subs(x=_sage_const_1 ), (x < _sage_const_0 **(_sage_const_1 +I)).subs(x=_sage_const_0 )))
check(lambda: ((f(_sage_const_1 **I) + x).subs(x=_sage_const_1 ), (sin(_sage_const_0 **(_sage_const_1 +I))*x).subs(x=_sage_const_2 ), (x**(_sage_const_0 **I)).subs(x=_sage_const_2 ), ((_sage_const_0 **(_sage_const_1 +I))**x).subs(x=_sage_const_2 )))
check(lambda: ((_sage_const_0 **I)**x).subs(x=_sage_const_2 ))
check(lambda: (f(_sage_const_0 **I)*x**I).subs(x=_sage_const_0 ))

# 10. Powers of a held power: evaluated for an integer exponent, or where the
# product of the exponents is real.
check(lambda: ((_sage_const_0 **(_sage_const_1 +I))**(_sage_const_1 /_sage_const_2 ), sqrt(_sage_const_0 **(_sage_const_1 +I)), sqrt(_sage_const_1 **I), sqrt(_sage_const_0 **I), (_sage_const_1 **I)**(_sage_const_1 /_sage_const_3 ), (_sage_const_0 **(_sage_const_1 +I))**(-_sage_const_1 /_sage_const_2 ), (_sage_const_0 **(_sage_const_1 +I))**SR(_sage_const_1 /_sage_const_2 )))
check(lambda: ((_sage_const_0 **(_sage_const_1 +I))**I, (_sage_const_0 **(_sage_const_1 +I))**(_sage_const_1 +I), (_sage_const_0 **(_sage_const_1 +I))**(_sage_const_1 -I), (_sage_const_1 **I)**I, (_sage_const_0 **I)**_sage_const_0 , (_sage_const_0 **I)**_sage_const_1 , (_sage_const_0 **(_sage_const_1 +I))**_sage_const_3 , (_sage_const_1 **I)**(-_sage_const_1 )))
check(lambda: (_sage_const_0 **I)**_sage_const_2 )
check(lambda: (_sage_const_0 **I)**I)
check(lambda: (_sage_const_0 **(_sage_const_1 +I))**(-_sage_const_1 +I))
check(lambda: bool((_sage_const_0 **(_sage_const_1 +I))**I == _sage_const_0 ))
check(lambda: (bool(sqrt(_sage_const_1 **I) == _sage_const_1 ), bool(sqrt(_sage_const_0 **(_sage_const_1 +I)) == _sage_const_0 ), N(sqrt(_sage_const_0 **(_sage_const_1 +I))), N(sqrt(_sage_const_1 **I))))

# 11. Nested and symbolic powers of units, by the principal logarithm.
check(lambda: (bool((-_sage_const_1 )**(_sage_const_7 /_sage_const_3 +_sage_const_2 *I) == (-_sage_const_1 )**(_sage_const_1 /_sage_const_3 )*e**(-_sage_const_2 *pi)), bool((I**I)**I == -I), bool((-_sage_const_1 )**(I*sqrt(_sage_const_2 )) == e**(-pi*sqrt(_sage_const_2 )))))
check(lambda: (bool(abs((-_sage_const_1 )**(_sage_const_1 +I)) == e**(-pi)), bool((-_sage_const_1 )**(_sage_const_1 +pi*I) == -e**(-pi**_sage_const_2 )), bool((I**(_sage_const_5 /_sage_const_2 +I))**_sage_const_2  == I**(_sage_const_5 +_sage_const_2 *I))))
check(lambda: (bool(((-_sage_const_1 )**(_sage_const_1 /_sage_const_2 +I))**(_sage_const_1 /_sage_const_2 ) == I**(_sage_const_1 /_sage_const_2 +I)), bool(I**(_sage_const_1 /_sage_const_3 +I) == I**(_sage_const_1 /_sage_const_3 )*e**(-pi/_sage_const_2 )), bool((-_sage_const_1 )**(_sage_const_1 /_sage_const_6 +I) == I**(_sage_const_1 /_sage_const_3 )*e**(-pi))))

# 12. psi at 1 and 2 in coarse and directed fields, and in RR and CC.
for p in (_sage_const_2 , _sage_const_10 , _sage_const_20 , _sage_const_53 , _sage_const_64 , _sage_const_200 ):
    for rnd in ('RNDN', 'RNDU', 'RNDD', 'RNDZ'):
        R = RealField(p, rnd=rnd)
        check(lambda: [psi(R(k)).exact_rational() for k in (_sage_const_1 , _sage_const_2 , _sage_const_3 )])
check(lambda: (psi(RealField(_sage_const_20 )(_sage_const_2 )).str(), psi(_sage_const_1p0 ), psi(_sage_const_2p0 ), psi(-_sage_const_0p5 ), psi(_sage_const_0p1 ), psi(-_sage_const_1e15 -_sage_const_0p5 ), psi(CC(-_sage_const_0p5 )), psi(SR(-_sage_const_0p5 ))))
check(lambda: [psi(RR(k)/_sage_const_7 ).exact_rational() for k in (-_sage_const_20 , -_sage_const_9 , _sage_const_1 , _sage_const_5 , _sage_const_12 , _sage_const_100 , _sage_const_7001 )])
check(lambda: (psi(RR(_sage_const_0 )), psi(RR(-_sage_const_2 )), psi(RR(_sage_const_1en310 )), psi(RR('1e400'))))