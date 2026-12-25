# Generated from ../test_b104_p2.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_11 = Integer(11); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_12 = Integer(12); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_13 = Integer(13); _sage_const_30 = Integer(30); _sage_const_14 = Integer(14); _sage_const_560 = Integer(560); _sage_const_280 = Integer(280); _sage_const_512 = Integer(512); _sage_const_1024 = Integer(1024); _sage_const_15 = Integer(15); _sage_const_16 = Integer(16); _sage_const_17 = Integer(17); _sage_const_42 = Integer(42); _sage_const_18 = Integer(18); _sage_const_19 = Integer(19); _sage_const_20 = Integer(20); _sage_const_21 = Integer(21); _sage_const_100 = Integer(100); _sage_const_22 = Integer(22); _sage_const_5 = Integer(5); _sage_const_10 = Integer(10); _sage_const_23 = Integer(23); _sage_const_24 = Integer(24); _sage_const_25 = Integer(25); _sage_const_26 = Integer(26); _sage_const_27 = Integer(27); _sage_const_8 = Integer(8); _sage_const_28 = Integer(28); _sage_const_1p4 = RealNumber('1.4'); _sage_const_29 = Integer(29); _sage_const_7 = Integer(7); _sage_const_31 = Integer(31); _sage_const_32 = Integer(32); _sage_const_33 = Integer(33); _sage_const_34 = Integer(34)# Sage 10.10 results for continued fractions and algebraic constructors.
import sys
sys.tracebacklimit = _sage_const_0

def row(n, f):
    try:
        print(n, f())
    except Exception as e:
        print(n, type(e).__name__)

row(_sage_const_11 , lambda: (AA(-_sage_const_1 ).sqrt(all=True, extend=False), AA(_sage_const_0 ).sqrt(all=True),
                 AA(_sage_const_4 ).sqrt(all=True, extend=False)))
row(_sage_const_11 , lambda: AA(-_sage_const_1 ).sqrt(extend=False))
row(_sage_const_12 , lambda: AA(_sage_const_2 ).nth_root(_sage_const_3 /_sage_const_2 ))
row(_sage_const_12 , lambda: QQbar(_sage_const_2 ).nth_root(_sage_const_3 /_sage_const_2 , all=True))

def principal_sqrt(y):
    z = QQbar(_sage_const_1  + y*I)
    r = z.sqrt()
    return r.real() > _sage_const_0 , r.imag() > _sage_const_0 , r*r == z
row(_sage_const_13 , lambda: (principal_sqrt(_sage_const_2 **-_sage_const_30 ), principal_sqrt(-_sage_const_2 **-_sage_const_30 )))
row(_sage_const_14 , lambda: (QQbar(-_sage_const_2 **-_sage_const_560 ).sqrt().real(), QQbar(-_sage_const_2 **-_sage_const_560 ).sqrt().imag() == _sage_const_2 **-_sage_const_280 ))
x = QQ['x'].gen()
def huge_roots():
    f = (x-_sage_const_2 **_sage_const_512 )**_sage_const_2 +_sage_const_2 **_sage_const_1024
    roots = f.roots(QQbar)
    return len(roots), [m for r,m in roots], [r.real() == _sage_const_2 **_sage_const_512  for r,m in roots]
row(_sage_const_15 , huge_roots)
row(_sage_const_16 , lambda: (continued_fraction(AA(_sage_const_2 ).sqrt()).convergent(_sage_const_4 ),
                 continued_fraction(AA(_sage_const_2 /_sage_const_3 )).value()))
row(_sage_const_17 , lambda: [continued_fraction(sqrt(_sage_const_2 )+_sage_const_1 /_sage_const_512 )[i] for i in [_sage_const_0 , _sage_const_1 , _sage_const_4 , _sage_const_42 ]])
row(_sage_const_18 , lambda: [continued_fraction(exp(_sage_const_1 /_sage_const_3 ))[i] for i in [_sage_const_0 , _sage_const_4 , _sage_const_14 , _sage_const_42 ]])
row(_sage_const_19 , lambda: (continued_fraction(([_sage_const_1 ],[_sage_const_2 ])).convergent(_sage_const_4 ),
                 continued_fraction(([],[_sage_const_2 ])).convergent(_sage_const_4 ),
                 str(continued_fraction(([_sage_const_1 ,_sage_const_2 ],[_sage_const_2 ,_sage_const_2 ]))),
                 AA(continued_fraction(([_sage_const_1 ],[_sage_const_2 ])).value())**_sage_const_2  == _sage_const_2 ))
row(_sage_const_20 , lambda: list(continued_fraction([_sage_const_1 ,_sage_const_1 ,_sage_const_2 ])[:_sage_const_2 ]))
row(_sage_const_20 , lambda: continued_fraction(_sage_const_1 /_sage_const_2 )[:_sage_const_0 ])
row(_sage_const_20 , lambda: continued_fraction([_sage_const_1 ,_sage_const_1 ,_sage_const_2 ]).convergent(_sage_const_0 ))
row(_sage_const_21 , lambda: (continued_fraction(_sage_const_1 /_sage_const_2 ).quotient(_sage_const_2 ), continued_fraction(_sage_const_1 /_sage_const_2 ).quotient(_sage_const_100 )))
row(_sage_const_21 , lambda: continued_fraction(_sage_const_1 /_sage_const_2 )[_sage_const_2 ])
row(_sage_const_22 , lambda: (RR('0.1234').nearby_rational(max_denominator=_sage_const_5 ),
                 RR('-0.1234').nearby_rational(max_denominator=_sage_const_5 ),
                 RR('0.1234').nearby_rational(max_error=_sage_const_1 /_sage_const_10 ),
                 RealField(_sage_const_100 )(_sage_const_1 /_sage_const_3 ).nearby_rational(max_denominator=_sage_const_5 )))
row(_sage_const_23 , lambda: [RIF(a,b).simplest_rational() for a,b in [(_sage_const_1 /_sage_const_3 ,_sage_const_1 /_sage_const_2 ),(-_sage_const_1 /_sage_const_2 ,-_sage_const_1 /_sage_const_3 ),(-_sage_const_2 ,_sage_const_1 ),(_sage_const_1 /_sage_const_2 ,_sage_const_1 /_sage_const_2 )]])
row(_sage_const_24 , lambda: x.parent()(_sage_const_0 ).roots(AA))
row(_sage_const_24 , lambda: x.parent()(_sage_const_0 ).roots(QQbar))

def algebraic_ring(K):
    R = PolynomialRing(K, 't')
    t, a = R.gen(), K(_sage_const_2 ).sqrt()
    return repr(R), R.base_ring() is K, ((t+a)**_sage_const_2 )(-a) == _sage_const_0 , (t+a).gcd((t+a)**_sage_const_2 ) == t+a
row(_sage_const_25 , lambda: (algebraic_ring(AA), algebraic_ring(QQbar)))
row(_sage_const_26 , lambda: (AA.polynomial_root(x**_sage_const_2 -_sage_const_2 , RIF(_sage_const_1 ,_sage_const_2 )).minpoly(),
                 AA.polynomial_root(x**_sage_const_2 -_sage_const_2 , RIF(-_sage_const_2 ,-_sage_const_1 )) < _sage_const_0 ,
                 QQbar.polynomial_root(x**_sage_const_2 -_sage_const_2 , RIF(_sage_const_1 ,_sage_const_2 )).parent() is QQbar))
row(_sage_const_26 , lambda: AA.polynomial_root(x**_sage_const_2 -_sage_const_2 , RIF(-_sage_const_2 ,_sage_const_2 )).minpoly())
row(_sage_const_26 , lambda: AA.polynomial_root((x**_sage_const_2 -_sage_const_2 )**_sage_const_2 , RIF(_sage_const_1 ,_sage_const_2 ), multiplicity=_sage_const_2 ).minpoly())
row(_sage_const_26 , lambda: AA.polynomial_root((x**_sage_const_2 -_sage_const_2 )**_sage_const_2 , RIF(_sage_const_1 ,_sage_const_2 )).minpoly())
row(_sage_const_27 , lambda: (QQbar.zeta(_sage_const_4 ), QQbar.zeta(_sage_const_8 )**_sage_const_4  == -_sage_const_1 , AA.zeta(_sage_const_2 ), QQbar.zeta()))
row(_sage_const_27 , lambda: AA.zeta(_sage_const_3 ))
row(_sage_const_28 , lambda: (QQbar(QuadraticField(_sage_const_2 ,'a').gen()).minpoly(),
                 QQbar(QuadraticField(_sage_const_2 ,'a').gen()) > _sage_const_0 ,
                 QQbar(QuadraticField(_sage_const_2 ,'a',embedding=-_sage_const_1p4 ).gen()) < _sage_const_0 ,
                 QQbar(QuadraticField(-_sage_const_1 ,'b').gen()) == I,
                 QQbar(QuadraticField(_sage_const_2 ,'a')(_sage_const_3 /_sage_const_5 ))))
row(_sage_const_28 , lambda: QQbar(QuadraticField(_sage_const_2 ,'a',embedding=False).gen()))
row(_sage_const_29 , lambda: (QQbar(cos(pi/_sage_const_7 )).minpoly(), QQbar(cos(_sage_const_2 *pi/_sage_const_7 )).minpoly(),
                 AA(sin(pi/_sage_const_7 )) > _sage_const_0 ))
row(_sage_const_30 , lambda: (AA((-_sage_const_8 )**(_sage_const_1 /_sage_const_3 )), AA((-_sage_const_8 )**(_sage_const_2 /_sage_const_3 )), AA((-_sage_const_8 )**(-_sage_const_1 /_sage_const_3 ))))
row(_sage_const_31 , lambda: QQbar(I).ceil())
row(_sage_const_31 , lambda: (hasattr(QQbar(_sage_const_1 ), 'ceil'), AA(_sage_const_3 /_sage_const_2 ).ceil()))
row(_sage_const_32 , lambda: (QQ(AA(_sage_const_1 /_sage_const_2 )), QQ(QQbar(_sage_const_1 /_sage_const_2 ))))
row(_sage_const_32 , lambda: QQ(AA(_sage_const_2 ).sqrt()))
row(_sage_const_33 , lambda: (continued_fraction(continued_fraction(sqrt(_sage_const_2 ))).convergent(_sage_const_4 ),
                 continued_fraction(continued_fraction(_sage_const_1 /_sage_const_2 )).value()))
row(_sage_const_34 , lambda: (AA(_sage_const_0 )**(-_sage_const_1 /_sage_const_3 ), QQbar(_sage_const_0 )**(-_sage_const_1 /_sage_const_2 )))
row(_sage_const_34 , lambda: AA(_sage_const_0 )**(-_sage_const_1 ))
