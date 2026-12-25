# Generated from ../test_b104_p1.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_7 = Integer(7); _sage_const_128 = Integer(128); _sage_const_5 = Integer(5); _sage_const_12 = Integer(12); _sage_const_1en20 = RealNumber('1e-20'); _sage_const_2 = Integer(2); _sage_const_100 = Integer(100); _sage_const_10 = Integer(10); _sage_const_8 = Integer(8); _sage_const_4 = Integer(4); _sage_const_6 = Integer(6); _sage_const_9 = Integer(9); _sage_const_108 = Integer(108)# Sage 10.10 results for rounded reals, algebraic arithmetic, and root order.
import sys
sys.tracebacklimit = _sage_const_0

def row(n, f):
    try:
        print(n, f())
    except Exception as e:
        print(n, type(e).__name__, str(e))

row(_sage_const_1 , lambda: (continued_fraction(RealField(_sage_const_3 )(_sage_const_7 /_sage_const_128 )).value(),
                list(continued_fraction(RR('1e-13'))),
                continued_fraction(RealField(_sage_const_3 , rnd='RNDU')(_sage_const_5 /_sage_const_12 )).value(),
                continued_fraction(_sage_const_1en20 ).value() == (_sage_const_1en20 ).exact_rational()))
row(_sage_const_2 , lambda: (divmod(_sage_const_1 /_sage_const_1 , _sage_const_1en20 ), divmod(_sage_const_1 /_sage_const_1 , RR('1e-20')), divmod(_sage_const_1 /_sage_const_1 , -_sage_const_1en20 )))
row(_sage_const_3 , lambda: (AA(_sage_const_1 ) == RR(_sage_const_1 ), RR(_sage_const_1 ) == AA(_sage_const_1 ), QQbar(I) == CC(_sage_const_0 ,_sage_const_1 ), CC(_sage_const_0 ,_sage_const_1 ) == QQbar(I),
                ComplexField(_sage_const_100 )(_sage_const_0 ,_sage_const_1 ) == QQbar(I), QQbar(I) != CC(_sage_const_0 ,_sage_const_2 ),
                AA(_sage_const_1 /_sage_const_10 ) == RDF('0.1'), AA(_sage_const_1 ) != RR('NaN')))
row(_sage_const_3 , lambda: (AA(_sage_const_1 /_sage_const_3 ) == RealField(_sage_const_3 )(_sage_const_1 /_sage_const_3 ), AA(_sage_const_1 /_sage_const_3 ) == RealField(_sage_const_3 )(_sage_const_3 /_sage_const_8 ),
                AA(_sage_const_1 /_sage_const_3 ) == RealField(_sage_const_3 , rnd='RNDD')(_sage_const_1 /_sage_const_3 ), AA(_sage_const_2 ).sqrt() == RR(_sage_const_2 ).sqrt(),
                AA(_sage_const_1 /_sage_const_3 ) == RDF(_sage_const_1 /_sage_const_3 ), CDF(_sage_const_1 /_sage_const_3 ,_sage_const_1 /_sage_const_3 ) == QQbar(_sage_const_1 /_sage_const_3 +I/_sage_const_3 ),
                AA(_sage_const_1 /_sage_const_3 ) == RealField(_sage_const_3 )(AA(_sage_const_1 /_sage_const_3 )), QQbar(_sage_const_1 /_sage_const_3 +I/_sage_const_3 ) == CC(QQbar(_sage_const_1 /_sage_const_3 +I/_sage_const_3 ))))
row(_sage_const_4 , lambda: ((AA(-_sage_const_1 )*_sage_const_1 ).parent() is AA, (AA(-_sage_const_1 )*_sage_const_1 ).nth_root(_sage_const_3 ) == -_sage_const_1 ,
                (_sage_const_1 *AA(-_sage_const_1 )).parent() is AA, (AA(-_sage_const_1 )*QQbar(_sage_const_1 )).parent() is QQbar))
row(_sage_const_5 , lambda: [round(AA(q)) for q in [_sage_const_1 /_sage_const_2 , _sage_const_3 /_sage_const_2 , _sage_const_5 /_sage_const_2 , -_sage_const_1 /_sage_const_2 , -_sage_const_3 /_sage_const_2 , -_sage_const_5 /_sage_const_2 ,
                                       _sage_const_1 /_sage_const_2 +_sage_const_2 **-_sage_const_100 , _sage_const_1 /_sage_const_2 -_sage_const_2 **-_sage_const_100 ]])
row(_sage_const_6 , lambda: (AA(-_sage_const_1 ).nth_root(-_sage_const_2 ) == -I, AA(_sage_const_4 ).nth_root(-_sage_const_2 ), AA(_sage_const_0 ).nth_root(-_sage_const_3 )))
row(_sage_const_7 , lambda: (AA(-_sage_const_1 ).is_square(), AA(_sage_const_0 ).is_square(), AA(_sage_const_2 ).is_square(), QQbar(-_sage_const_1 ).is_square()))

def cube_roots():
    roots = QQbar(_sage_const_1 ).nth_root(_sage_const_3 , all=True)
    return (len(roots), roots[_sage_const_0 ] == _sage_const_1 , [r**_sage_const_3  == _sage_const_1  for r in roots],
            [int(r.imag() > _sage_const_0 ) - int(r.imag() < _sage_const_0 ) for r in roots])
row(_sage_const_8 , cube_roots)
x = QQ['x'].gen()
row(_sage_const_9 , lambda: [r < _sage_const_1  for r,m in ((x-_sage_const_1 )**_sage_const_2 -_sage_const_2 **-_sage_const_108 ).roots(AA)])
row(_sage_const_9 , lambda: [r < _sage_const_1  for r,m in ((x-_sage_const_1 )**_sage_const_2 -_sage_const_2 *_sage_const_2 **-_sage_const_108 ).roots(AA)])
c = continued_fraction(_sage_const_1 /_sage_const_2 )
row(_sage_const_10 , lambda: (c == (_sage_const_0 ,_sage_const_2 ), (_sage_const_0 ,_sage_const_2 ) == c, c != (_sage_const_0 ,_sage_const_2 ), (_sage_const_0 ,_sage_const_2 ) != c,
                 c == continued_fraction([_sage_const_0 ,_sage_const_2 ]), c == continued_fraction(_sage_const_2 /_sage_const_3 )))
