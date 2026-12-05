# Generated from ../test_poly_compose.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_4 = Integer(4); _sage_const_1 = Integer(1); _sage_const_8 = Integer(8); _sage_const_5 = Integer(5); _sage_const_9 = Integer(9); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_25 = Integer(25); _sage_const_20000 = Integer(20000)# Composition over ZZ and QQ, with coefficients and parents from Sage 10.10.
import sys
sys.tracebacklimit = _sage_const_0 

Z = PolynomialRing(ZZ, 'x')
Q = PolynomialRing(QQ, 'x')
W = PolynomialRing(ZZ, 'y')
T = PolynomialRing(QQ, 'y')
x, q, y, t = Z.gen(), Q.gen(), W.gen(), T.gen()

rows = [
    lambda: Z([_sage_const_3 , _sage_const_0 , -_sage_const_2 , _sage_const_4 , -_sage_const_1 ])(W([-_sage_const_2 , _sage_const_3 , _sage_const_0 , -_sage_const_1 ])),
    lambda: (x**_sage_const_8  - _sage_const_3 *x**_sage_const_5  + x - _sage_const_1 )(_sage_const_1  - y - y**_sage_const_2 ),
    lambda: (x**_sage_const_9  - x**_sage_const_2 )(-y**_sage_const_2 ),
    lambda: (q**_sage_const_2  + _sage_const_1 /_sage_const_2 )(t/_sage_const_3  - _sage_const_1 /_sage_const_2 ),
    lambda: (q**_sage_const_5 /_sage_const_6  - q**_sage_const_3 /_sage_const_4  + q/_sage_const_3  + _sage_const_1 /_sage_const_2 )(t**_sage_const_2 /_sage_const_3  - t/_sage_const_2  - _sage_const_1 /_sage_const_5 ),
    lambda: (q**_sage_const_4 /_sage_const_9  + q/_sage_const_3  - _sage_const_2 )(y + _sage_const_1 ),
    lambda: (x**_sage_const_5  + _sage_const_3 *x**_sage_const_2  - _sage_const_7 )(t/_sage_const_6  + _sage_const_2 ),
    lambda: (q**_sage_const_3  - _sage_const_1 )(T(_sage_const_1 )),
    lambda: (q**_sage_const_2  - _sage_const_2 *q + _sage_const_1 )(T(_sage_const_5 /_sage_const_3 )),
    lambda: (q**_sage_const_3  - _sage_const_1 /_sage_const_3 )(W(_sage_const_0 )),
    lambda: Z(_sage_const_0 )(t),
    lambda: Q(_sage_const_0 )(y),
    lambda: Q(_sage_const_3 )(W(_sage_const_0 )),
    lambda: Z(-_sage_const_5 )(T(_sage_const_0 )),
    lambda: (q/_sage_const_7 )(y),
    lambda: (x**_sage_const_3  - _sage_const_2 *x + _sage_const_5 )(x=y+_sage_const_2 ),
    lambda: (q**_sage_const_2  + _sage_const_1 )(QQ(_sage_const_1 )/_sage_const_3 ),
    # a constant outer polynomial ignores its argument's coefficients
    lambda: Z(_sage_const_1 )(W(_sage_const_1  << (_sage_const_1  << _sage_const_25 ))),
    # a sparse outer polynomial at a constant
    lambda: Z([_sage_const_0 ] * _sage_const_20000  + [_sage_const_1 ])(W(_sage_const_1 )),
    lambda: Z([_sage_const_0 ] * _sage_const_20000  + [_sage_const_3 ])(W(-_sage_const_2 )) - W(_sage_const_3  * _sage_const_2 **_sage_const_20000 ),
]

for row in rows:
    try:
        result = row()
        print(result, parent(result))
    except Exception as exc:
        print(type(exc).__name__, str(exc))