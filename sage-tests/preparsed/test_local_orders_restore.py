# Generated from ../test_local_orders_restore.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_5 = Integer(5); _sage_const_7 = Integer(7); _sage_const_8 = Integer(8); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_12 = Integer(12); _sage_const_0 = Integer(0); _sage_const_0p1 = RealNumber('0.1'); _sage_const_0p5 = RealNumber('0.5'); _sage_const_2p5 = RealNumber('2.5'); _sage_const_4 = Integer(4)# restore() and a user's own names, a float beside a rational block, and
# ideals in local term orders (#20831, #19635, #21655)
def row(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
# #20831: digits is no default global of Sage, so restore() leaves it alone
slider = _sage_const_5 ; ZZ = _sage_const_7 ; factor = _sage_const_8 ; digits = [_sage_const_1 , _sage_const_2 , _sage_const_3 ]
restore()
print(digits, slider, ZZ, factor(_sage_const_12 ))
restore('ZZ')
print(ZZ)
# #19635: a Python float is a float, not an exact rational
def blk(*row):
    m = block_matrix([list(row)], subdivide=False)
    return m.list(), m.base_ring()
one = matrix(QQ, [[_sage_const_1 ]])
row("QQ, float", lambda: blk(one, float('2.5')))
row("ZZ, float", lambda: blk(matrix(ZZ, [[_sage_const_1 ]]), float('0.1')))
row("float first", lambda: blk(float('0.1'), one))
row("QQ, complex", lambda: blk(one, complex(_sage_const_0 , _sage_const_1 )))
row("QQ, literal", lambda: blk(one, _sage_const_0p1 ))
row("RR, float", lambda: blk(matrix(RR, [[_sage_const_1 ]]), float('0.5')))
row("QQ, int", lambda: blk(one, int(_sage_const_3 )))
# #21655: dimensions in local orders (the localization at the origin)
for order in ('neglex', 'negdegrevlex', 'negdeglex'):
    R = PolynomialRing(QQ, 'x,y,z', order=order); x, y, z = R.gens()
    row(order, lambda: [R.ideal(g).dimension() for g in (
        [x - _sage_const_1 , y], [x, y], [x], [R(_sage_const_0 )], [R(_sage_const_1 )], [x - x**_sage_const_2 , y], [x*y, x*z], [x*(y - _sage_const_1 ), y*(x - _sage_const_1 )],
        [x*(x - _sage_const_1 ), y*(x - _sage_const_1 ), z*(x - _sage_const_1 )], [x**_sage_const_2  - y**_sage_const_3 , z], [x*y*z], [x + y + x*y, y - z**_sage_const_2 ])])
R = PolynomialRing(QQ, 'x,y,z', order='degrevlex'); x, y, z = R.gens()
row("global", lambda: [R.ideal(g).dimension() for g in ([x - _sage_const_1 , y], [x*y, x*z], [x*(x - _sage_const_1 ), y*(x - _sage_const_1 ), z*(x - _sage_const_1 )], [R(_sage_const_1 )])])
R = PolynomialRing(GF(_sage_const_7 ), 'x,y', order='neglex'); x, y = R.gens()
row("GF(7)", lambda: [R.ideal(g).dimension() for g in ([x - _sage_const_1 , y], [x*y + x**_sage_const_2 *y], [x**_sage_const_7  - x, y])])
for order in ('neglex', 'negdeglex'):
    R = PolynomialRing(QQ, 'x,y', order=order); x, y = R.gens()
    row("one generator", lambda: [R.ideal(g).groebner_basis() for g in (x**_sage_const_2  - y**_sage_const_3 , x - _sage_const_1 , _sage_const_2 *x, x + y**_sage_const_2 )])
R = PolynomialRing(QQ, 'h,hh', order='neglex'); h, hh = R.gens()
row("names h, hh", lambda: (R.ideal(h - _sage_const_1 , hh).dimension(), R.ideal(h, hh).dimension(), R.ideal(h*(hh - _sage_const_1 )).dimension()))
# subdivisions and symbolic entries beside a float
z = matrix(ZZ, [[_sage_const_1 ]]); f = float(_sage_const_0p5 )
print(block_matrix([[z, f], [f, z]])); print(block_matrix([[z, f], [f, z]]).subdivisions())
print(block_matrix([[matrix(GF(_sage_const_5 ), [[_sage_const_1 ]]), _sage_const_2 ], [_sage_const_0 , z]]))
row("QQ, pi", lambda: blk(one, pi))
row("QQ, pi, float", lambda: blk(one, pi, f)[_sage_const_1 ])
row("QQ, t", lambda: blk(one, QQ['t'].gen()))
import numpy as np
row("ZZ, numpy", lambda: (blk(z, np.float64(_sage_const_2p5 )), blk(z, np.float32(_sage_const_2p5 )), blk(z, np.complex128(_sage_const_2p5 )), blk(z, np.int64(_sage_const_2 ))))
R = PolynomialRing(QQ, 'x,y', order='neglex'); x, y = R.gens()
row("redundant", lambda: [R.ideal(g).groebner_basis() for g in ((x, x**_sage_const_2 ), (x, _sage_const_2 *x), (x, x*y), (x - _sage_const_1 , y), ((x - _sage_const_1 )*(y - _sage_const_1 ), x*(x - _sage_const_1 )))])
row("equal", lambda: (R.ideal(x) == R.ideal(x, x**_sage_const_2 ), R.ideal(x - _sage_const_1 , y) == R.ideal(R(_sage_const_1 ))))
row("variety", lambda: R.ideal(x*(x - _sage_const_1 ), y*(x - _sage_const_1 )).variety())
row("variety of the whole ring", lambda: R.ideal(x - _sage_const_1 , y).variety())
for S in (PolynomialRing(Zmod(_sage_const_4 ), 'x,y'), PolynomialRing(Zmod(_sage_const_4 ), 'x,y', order='neglex')):
    row("dimension over Z/4", lambda: S.ideal(S.gen(_sage_const_0 ) - _sage_const_1 , S.gen(_sage_const_1 )).dimension())