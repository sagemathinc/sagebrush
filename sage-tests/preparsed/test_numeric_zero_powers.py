# Generated from ../test_numeric_zero_powers.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_100 = Integer(100); _sage_const_30 = Integer(30); _sage_const_8 = Integer(8); _sage_const_4 = Integer(4); _sage_const_7 = Integer(7); _sage_const_24 = Integer(24); _sage_const_5 = Integer(5); _sage_const_11 = Integer(11); _sage_const_3p00000000000000000000 = RealNumber('3.00000000000000000000'); _sage_const_0p500000000000000000000 = RealNumber('0.500000000000000000000'); _sage_const_1000000p50000000000000 = RealNumber('1000000.50000000000000'); _sage_const_1p0000000000000000000e30 = RealNumber('1.0000000000000000000e30'); _sage_const_1p0000000000000000000en30 = RealNumber('1.0000000000000000000e-30'); _sage_const_1p0000000000000000000e4000 = RealNumber('1.0000000000000000000e4000'); _sage_const_10 = Integer(10); _sage_const_54 = Integer(54); _sage_const_113 = Integer(113); _sage_const_250 = Integer(250); _sage_const_1001 = Integer(1001); _sage_const_99 = Integer(99); _sage_const_13 = Integer(13); _sage_const_300 = Integer(300); _sage_const_200 = Integer(200); _sage_const_22 = Integer(22); _sage_const_15 = Integer(15); _sage_const_80 = Integer(80); _sage_const_500 = Integer(500); _sage_const_3000 = Integer(3000); _sage_const_20 = Integer(20); _sage_const_52 = Integer(52); _sage_const_1p6 = RealNumber('1.6'); _sage_const_0p6 = RealNumber('0.6'); _sage_const_2p2 = RealNumber('2.2'); _sage_const_0p28 = RealNumber('0.28'); _sage_const_68 = Integer(68); _sage_const_4p1 = RealNumber('4.1'); _sage_const_0p5 = RealNumber('0.5'); _sage_const_0p8 = RealNumber('0.8'); _sage_const_1p2 = RealNumber('1.2'); _sage_const_1p09 = RealNumber('1.09'); _sage_const_6 = Integer(6); _sage_const_53 = Integer(53); _sage_const_64 = Integer(64); _sage_const_1p0 = RealNumber('1.0'); _sage_const_2p0 = RealNumber('2.0'); _sage_const_0p1 = RealNumber('0.1'); _sage_const_1e15 = RealNumber('1e15'); _sage_const_9 = Integer(9); _sage_const_12 = Integer(12); _sage_const_7001 = Integer(7001); _sage_const_1en310 = RealNumber('1e-310'); _sage_const_1000 = Integer(1000); _sage_const_40 = Integer(40); _sage_const_14 = Integer(14); _sage_const_60 = Integer(60)# Powers of 0 and of units to complex exponents, digamma at any precision,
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

# 13. A number field element and a polynomial meet in a polynomial ring over
# the field, never at x = the generator.
a, b, c = QuadraticField(_sage_const_2 ,'a').gen(), QuadraticField(_sage_const_8 ,'b').gen(), NumberField(X**_sage_const_3 -_sage_const_2 ,'c').gen()
KX, LX, ZX = polygen(a.parent(),'X'), polygen(b.parent(),'X'), polygen(ZZ,'X')
check(lambda: (X*(a+b), (X+a)*(X+b), X*a, a*X, X+a, a-X, X-a, (X**_sage_const_2 +_sage_const_1 )/a, a/X, X == a, (a+X**_sage_const_2 )*b, (X**_sage_const_2 +_sage_const_1 )-b))
check(lambda: (ZX*a, polygen(QQ,'a')*a, KX*b, KX+b, b*KX, b-KX, KX-b, KX/b, X*c, c-X, CyclotomicField(_sage_const_5 ).gen()*X + _sage_const_1 , sum([X,a,_sage_const_1 ])))
check(lambda: [parent(t) is KX.parent() for t in (X*a, X*a*b, KX*b, KX*LX, X.parent()(_sage_const_3 )*a, X.parent()(_sage_const_3 )+a, a*X.parent()(_sage_const_0 ), KX+LX.parent()(_sage_const_0 ))])
check(lambda: ((KX+a)*(LX-b), (KX+a)-(LX+b/_sage_const_2 ), KX+a == LX+b/_sage_const_2 , KX+a == LX+b, LX+b/_sage_const_2  == KX+a, hash(KX+a) == hash(LX+b/_sage_const_2 )))
check(lambda: KX*c)
check(lambda: a.parent()(X+_sage_const_1 ))

# 14. Directed coarse reals minus a CC: rounded as CC - real, then negated.
for p in (_sage_const_3 , _sage_const_20 , _sage_const_52 , _sage_const_53 ):
    for rnd in ('RNDN', 'RNDU', 'RNDD', 'RNDZ'):
        R = RealField(p, rnd=rnd)
        for u, v in ((R(_sage_const_1 ), CC(_sage_const_1 /_sage_const_7 )), (R(_sage_const_1 /_sage_const_3 ), CC(_sage_const_1 /_sage_const_7 ,_sage_const_2 /_sage_const_3 )), (-R(_sage_const_1 /_sage_const_3 ), CC(_sage_const_1 /_sage_const_7 ,-_sage_const_2 /_sage_const_3 ))):
            check(lambda: ((u-v).real().exact_rational(), (u-v).imag().exact_rational(), u-v == -(v-u)))

# 15. psi past the largest number: rounded in the field's direction.
for rnd in ('RNDN', 'RNDU', 'RNDD', 'RNDZ'):
    R = RealField(_sage_const_20 , rnd=rnd)
    q = R(_sage_const_0 ).nextabove()
    check(lambda: [(psi(k*q).is_infinity(), psi(k*q) == R(oo).nextbelow(), psi(k*q) == R(-oo).nextabove()) for k in (_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_5 ,-_sage_const_1 ,-_sage_const_2 ,-_sage_const_3 ,-_sage_const_5 )])

# 16. Substitution keeps a power of 0 or 1 that was there and evaluates one it forms.
y = var('y'); h = _sage_const_0 **(_sage_const_1 +I)
for g in (lambda: (x**I+x*sin(_sage_const_0 **I)).subs(x=_sage_const_0 ), lambda: (x**I+sin(_sage_const_0 **I)).subs(x=_sage_const_0 ), lambda: f(x**I).subs(x=_sage_const_0 ), lambda: (x**I*f(_sage_const_0 **I)).subs(x=_sage_const_0 ), lambda: (x*y).subs(x=_sage_const_0 **I), lambda: (_sage_const_2 *x).subs(x=_sage_const_0 **I), lambda: (x**y).subs(x=_sage_const_0 ,y=I)):
    check(g)
check(lambda: ((x**(_sage_const_1 +I)+f(h)).subs(x=_sage_const_0 ), (sin(x**(_sage_const_1 +I))+x*sin(h)).subs(x=_sage_const_0 ), (x+sin(_sage_const_0 **I)).subs(x=_sage_const_0 ), f(x**(_sage_const_1 +I)).subs(x=_sage_const_0 ), (f(_sage_const_0 **I)+x).subs(x=f(_sage_const_0 **I)), (f(_sage_const_1 **I)+x**I).subs(x=_sage_const_1 )))
check(lambda: ((x*y).subs(x=h), (x+y).subs(x=h,y=h), (x**_sage_const_2 ).subs(x=h), sqrt(x).subs(x=h), (f(h)+x).subs({f(h): _sage_const_3 }), f(h,x).subs({h: x}), (x**y+f(h)).subs(x=_sage_const_0 ,y=_sage_const_1 +I), (f(x)*f(h)).subs(x=h)))

# 17. Nested powers of 0, and exponents past the doubles.
for z in (lambda: (_sage_const_0 **pi)**(_sage_const_1 +I), lambda: (h)**(_sage_const_1 +I), lambda: (_sage_const_0 **pi)**pi, lambda: ((_sage_const_0 **pi)**pi)**(_sage_const_2 +I), lambda: ((_sage_const_0 **pi)**(_sage_const_1 +I)+_sage_const_1 )**_sage_const_2  - _sage_const_1 , lambda: (_sage_const_0 **pi)**I, lambda: (_sage_const_0 **pi)**(-_sage_const_1 ), lambda: _sage_const_0 **(_sage_const_1 +I*exp(_sage_const_1000 )), lambda: _sage_const_0 **(exp(_sage_const_1000 )*(_sage_const_1 +I)), lambda: _sage_const_0 **(exp(-_sage_const_1000 )+I), lambda: _sage_const_0 **(-_sage_const_1 +I*exp(_sage_const_1000 )), lambda: _sage_const_0 **(I*exp(_sage_const_1000 ))):
    check(lambda: (bool(z() == _sage_const_0 ), z().is_zero(), bool(N(z()) == _sage_const_0 )))

# 18. Roots of unity in radicals, and powers of an absolute value.
r2 = sqrt(_sage_const_2 )
for u, v in ((I**(_sage_const_1 /_sage_const_2 +I), (_sage_const_1 +I)/r2*e**(-pi/_sage_const_2 )), ((-_sage_const_1 )**(_sage_const_1 /_sage_const_3 +I), (_sage_const_1 +I*sqrt(_sage_const_3 ))/_sage_const_2 *e**(-pi)), (I**(_sage_const_1 /_sage_const_3 +I), (sqrt(_sage_const_3 )+I)/_sage_const_2 *e**(-pi/_sage_const_2 )), ((-I)**(_sage_const_1 /_sage_const_2 +I), (_sage_const_1 -I)/r2*e**(pi/_sage_const_2 )), ((-_sage_const_1 )**(_sage_const_3 /_sage_const_4 +I), (I-_sage_const_1 )/r2*e**(-pi)), (I**(_sage_const_1 /_sage_const_2 +I)+_sage_const_1 , (_sage_const_1 +I)/r2*e**(-pi/_sage_const_2 )+_sage_const_1 ), (I**(_sage_const_1 /_sage_const_2 +I)*x, x*(_sage_const_1 +I)/r2*e**(-pi/_sage_const_2 )), (sqrt(I), (_sage_const_1 +I)/r2), (I**(_sage_const_1 /_sage_const_2 +I), (_sage_const_1 -I)/r2*e**(-pi/_sage_const_2 )), ((-_sage_const_1 )**(_sage_const_1 /_sage_const_12 +I), ((sqrt(_sage_const_6 )+r2)/_sage_const_4 +I*(sqrt(_sage_const_6 )-r2)/_sage_const_4 )*e**(-pi))):
    check(lambda: (bool(u == v), bool(u != v), bool(v == u), (u-v).is_zero()))
check(lambda: (bool(abs(I**I)**I == -I), bool(abs(I**I)**I != -I), bool(abs(I**(_sage_const_1 +I))**(_sage_const_2 *I) == -_sage_const_1 ), bool(abs(I**I)**(_sage_const_1 +I) == -I*e**(-pi/_sage_const_2 )), bool((_sage_const_2 *I**I)**I == -I*_sage_const_2 **I), bool(sqrt(I**I)**(_sage_const_2 *I) == -I)))

# 19. A coarse real minus a complex number: a part that cancels is +0.
for p in (_sage_const_2 , _sage_const_10 , _sage_const_40 ):
    for rnd in ('RNDN', 'RNDU', 'RNDD', 'RNDZ'):
        R = RealField(p, rnd=rnd)
        check(lambda: (R(_sage_const_1 )-CC(_sage_const_1 ), log(R(_sage_const_1 )-CC(_sage_const_2 )), (R(_sage_const_1 )-CC(_sage_const_2 )).argument(), (R(_sage_const_1 )-CC(_sage_const_2 ))**(_sage_const_1 /_sage_const_3 ), R(_sage_const_1 )-CC(_sage_const_1 ,_sage_const_1 ), R(_sage_const_0 )-CC(_sage_const_0 ), -R(_sage_const_0 )-CC(_sage_const_0 ), R(_sage_const_0 )-CC(_sage_const_1 )))

# 20. Substitution: a value that forms another power of 0, a rule on an
# exponent, and a variable named like the placeholders.
g = x**(_sage_const_1 +I); v = var('_held0_')
for t in (lambda: g**(_sage_const_1 +I), lambda: g**(_sage_const_1 +I) + _sage_const_5 *y, lambda: _sage_const_1 /(_sage_const_1 +g**(_sage_const_1 +I)), lambda: g**(-_sage_const_1 +I), lambda: g**I + _sage_const_1 , lambda: f(g**(_sage_const_1 +I))):
    check(lambda: t().subs(x=_sage_const_0 ))
check(lambda: ((x*y)**I).subs({x: h}))
check(lambda: ((v+x+f(h)).subs(x=_sage_const_1 ), (v*x+f(h)).subs(x=_sage_const_2 )))
check(lambda: (f(h).subs({SR(_sage_const_1 +I): _sage_const_2 }), f(_sage_const_0 **I).subs({SR(_sage_const_0 ): _sage_const_1 }), f(_sage_const_1 **I).subs({SR(_sage_const_1 ): _sage_const_2 }), (x+f(_sage_const_1 **I)).subs({SR(_sage_const_1 ): _sage_const_2 })))

# 21. Units to rational powers inside other powers; the zero test beside
# high powers of sums.
w = (-_sage_const_1 )**(_sage_const_1 /_sage_const_3 ); q = var('q')
check(lambda: (bool(w**I == e**(-pi/_sage_const_3 )), (w**I - e**(-pi/_sage_const_3 )).is_zero(), bool(w*w**I == w*e**(-pi/_sage_const_3 )), bool(sqrt(I)**I == e**(-pi/_sage_const_4 ))))
check(lambda: (N(w**I), N(sqrt(I)**I), (abs(w)-_sage_const_1 ).is_zero(), bool((-I)**(_sage_const_1 /_sage_const_5 ) == (-_sage_const_1 )**(-_sage_const_1 /_sage_const_10 )), bool((-I)**(_sage_const_1 /_sage_const_5 ) == (-_sage_const_1 )**(_sage_const_1 /_sage_const_10 ))))
check(lambda: ((w/(x+y+q+_sage_const_1 )**_sage_const_14  - _sage_const_1 ).is_zero(), bool((-_sage_const_1 )**I*w/(x+y+q+_sage_const_1 )**_sage_const_14  == _sage_const_1 )))
check(lambda: (bool((x+y+_sage_const_1 )**_sage_const_60 *w*(-_sage_const_1 )**I == (x+y+_sage_const_1 )**_sage_const_60 *w*(-_sage_const_1 )**I + _sage_const_1 ), bool((x+y+_sage_const_1 )**_sage_const_60 *w*(-_sage_const_1 )**I == (x+y+_sage_const_1 )**_sage_const_60 *w*(-_sage_const_1 )**I)))

# 22. Polynomials beside elements of embedded fields: the common ring, its
# scalars, equality in both orders.
X = polygen(QQ, 'X'); K = QuadraticField(_sage_const_2 , 'a'); L = QuadraticField(_sage_const_8 , 'b'); a = K.gen(); b = L.gen(); U = polygen(K, 'X')
p = (X+a) - X; t = U/b
check(lambda: (a == p, p == a, a != p, a in [p], p in [a], hash(a) == hash(p), b == (U+b)-U, (U+b)-U == b))
check(lambda: (t.denominator(), t.parent() == U.parent(), t.parent().is_field(), ((X**_sage_const_2 +_sage_const_1 )/a).denominator(), (((_sage_const_1 +a)/_sage_const_6 )*U + a/_sage_const_4 ).denominator(), (U*_sage_const_0 ).denominator()))
check(lambda: (U*b, b*U, U+b, b-U, U-b, b/U, (U**_sage_const_2 +_sage_const_1 )//b, (U+_sage_const_1 )%b))
for e in (b, L(_sage_const_3 ), L(_sage_const_0 ), _sage_const_1 +b/_sage_const_2 ):
    for q in (U, _sage_const_2 *U**_sage_const_2 +a*U+_sage_const_1 , U.parent()(a), U.parent()(_sage_const_0 )):
        check(lambda: (e+q, q-e, e-q, e*q, q*e, e == q, q == e, (q*e).parent() == U.parent()))
        check(lambda: (q/e, (q/e).parent() == U.parent()))

# 23. 13 bits.
for rnd in ('RNDN', 'RNDU', 'RNDD', 'RNDZ'):
    R = RealField(_sage_const_13 , rnd=rnd); q = R(_sage_const_0 ).nextabove().nextabove()
    check(lambda: (psi(q).is_infinity(), psi(q) == R(-oo).nextabove(), (R(_sage_const_1 )-CC(_sage_const_2 )).argument(), (R(_sage_const_1 )-CC(_sage_const_2 ,_sage_const_1 )).argument()))