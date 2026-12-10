# Generated from ../test_coercion_b1399.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_4 = Integer(4); _sage_const_3 = Integer(3); _sage_const_7 = Integer(7); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_5 = Integer(5); _sage_const_3p0 = RealNumber('3.0'); _sage_const_10p0 = RealNumber('10.0'); _sage_const_1024 = Integer(1024); _sage_const_1p0 = RealNumber('1.0'); _sage_const_100 = Integer(100); _sage_const_6 = Integer(6)# Rings and coercion (audit B1399): conversions, base changes, mixed arithmetic and comparisons, as Sage 10.10
import numpy as np
def t(f):
    try:
        r = f()
    except Exception as e:
        r = "%s: %s" % (type(e).__name__, e)
    print(r)
class N(int):
    def __int__(self):
        return int(_sage_const_4 )
t(lambda: (ZZ(N(_sage_const_3 )), parent(ZZ(N(_sage_const_3 )))))
t(lambda: (QQ(N(_sage_const_3 )), parent(QQ(N(_sage_const_3 )))))
t(lambda: ZZ(N(-_sage_const_7 )) + _sage_const_1 )
R = ZZ['x']
t(lambda: parent(matrix(ZZ, [[_sage_const_1 ]]).change_ring(R)[_sage_const_0 , _sage_const_0 ]) is R)
t(lambda: parent(matrix(ZZ, [[_sage_const_1 , _sage_const_2 ], [_sage_const_3 , _sage_const_4 ]]).change_ring(QQ['y'])[_sage_const_1 , _sage_const_1 ]))
t(lambda: matrix(QQ, [[_sage_const_1 /_sage_const_2 ]]).change_ring(R))
t(lambda: (lambda s: (s, parent(s)))(GF(_sage_const_2 )['x'].gen() + Zmod(_sage_const_4 )['x,y'].gen()))
t(lambda: (lambda s: (s, parent(s)))(Zmod(_sage_const_4 )['x,y'].gen() + GF(_sage_const_2 )['x'].gen()))
t(lambda: (lambda c: (c, parent(c), c.degree()))(RR['x'](_sage_const_1 )(QQ['x'].gen())))
t(lambda: (parent(RR(_sage_const_1 ).exact_rational()), parent(RealField(_sage_const_5 )(_sage_const_1 ).exact_rational())))
t(lambda: (RR(_sage_const_3 /_sage_const_2 ).exact_rational(), RealField(_sage_const_5 )(-_sage_const_4 ).exact_rational()))
t(lambda: (GF(_sage_const_7 )(_sage_const_0 ) == float(_sage_const_0 ), float(_sage_const_0 ) == GF(_sage_const_7 )(_sage_const_0 ), GF(_sage_const_7 )(_sage_const_3 ) == _sage_const_3p0 , GF(_sage_const_7 )(_sage_const_3 ) == _sage_const_10p0 ))
t(lambda: bool(QQ(_sage_const_1 /_sage_const_3 ) == np.float32(_sage_const_1 /_sage_const_3 )))
t(lambda: Zmod(_sage_const_4 )['x'].gen() / Zmod(_sage_const_4 )['x'].gen())
t(lambda: (ZZ['x']({_sage_const_1 : _sage_const_1 }), QQ['x']({_sage_const_1 : _sage_const_1 , _sage_const_3 : _sage_const_2 /_sage_const_3 })))
t(lambda: ZZ['x'].base_extend(QQ))
t(lambda: QQ['x'].base_extend(GF(_sage_const_7 )))
t(lambda: matrix(QQ, [[_sage_const_1 /_sage_const_2 ]]).change_ring(GF(_sage_const_7 )).base_ring())
t(lambda: matrix(QQ, [[_sage_const_1 /_sage_const_7 ]]).change_ring(GF(_sage_const_7 )))
t(lambda: (lambda p: (p, parent(p)))((GF(_sage_const_7 )['x,y'].gen() + _sage_const_2 ).change_ring(QQ)))
t(lambda: GF(_sage_const_7 )(_sage_const_3 )**RR('1.5'))
t(lambda: GF(_sage_const_7 )(_sage_const_3 )**RR('2'))
t(lambda: QQ(_sage_const_2 **_sage_const_1024 ) + float('-inf'))
t(lambda: QQ(_sage_const_2 **_sage_const_1024 ) + float('inf'))
t(lambda: (QQ(_sage_const_1 )/_sage_const_3  == _sage_const_1p0 /_sage_const_3 , _sage_const_1p0 /_sage_const_3  == QQ(_sage_const_1 )/_sage_const_3 , QQ(_sage_const_1 )/_sage_const_3  < _sage_const_1p0 /_sage_const_3 , QQ(_sage_const_1 )/_sage_const_3  != _sage_const_1p0 /_sage_const_3 , QQ(_sage_const_1 )/_sage_const_3  == RDF(_sage_const_1 /_sage_const_3 ), QQ(_sage_const_1 )/_sage_const_3  == RealField(_sage_const_100 )(_sage_const_1 )/_sage_const_3 ))
t(lambda: (lambda s: (s, parent(s)))(GF(_sage_const_5 )['x'].gen() + ZZ['x'].gen()))
t(lambda: (lambda s: (s, parent(s)))(ZZ['x'].gen() + GF(_sage_const_5 )['x'].gen()))
t(lambda: (lambda s: (s, parent(s)))(GF(_sage_const_5 )['x'].gen() - ZZ['x'](_sage_const_7 )))
t(lambda: (lambda s: (s, parent(s)))(Zmod(_sage_const_6 )['x'].gen() + GF(_sage_const_3 )['x'].gen()))
t(lambda: (lambda s: (s, parent(s)))(GF(_sage_const_3 )['x'].gen() + Zmod(_sage_const_6 )['x'].gen()))
t(lambda: (lambda s: (s, parent(s)))(Zmod(_sage_const_6 )['x'](_sage_const_4 ) * GF(_sage_const_3 )['x'].gen()))
print("end")