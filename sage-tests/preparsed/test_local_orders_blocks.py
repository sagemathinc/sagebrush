# Generated from ../test_local_orders_blocks.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_4 = Integer(4); _sage_const_9 = Integer(9); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_6 = Integer(6); _sage_const_5 = Integer(5); _sage_const_7 = Integer(7); _sage_const_8 = Integer(8); _sage_const_1p5 = RealNumber('1.5')# Standard bases in local term orders, and the ring of a block matrix (the
# review of #22740).  Every row is an answer or an error class of Sage 10.10.
def row(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
# a nonunit constant is not a unit of the localization
for K in (ZZ, Zmod(_sage_const_4 ), Zmod(_sage_const_9 )):
    R = PolynomialRing(K, 'x,y', order='neglex'); x, y = R.gens(); n = _sage_const_2  if K is not Zmod(_sage_const_9 ) else _sage_const_3 
    row("%s units" % K, lambda: [list(R.ideal(g).groebner_basis()) for g in ([x + _sage_const_1 ], [y + _sage_const_1 , x], [R(_sage_const_1 )], [x + x*y], [x, x**_sage_const_2 ], [x, y], [n*x], [n*x, x**_sage_const_2 ], [R(n)], [R(_sage_const_0 )])])
    row("%s equal" % K, lambda: (R.ideal(n) == R.ideal(_sage_const_1 ), R.ideal(x, x*y) == R.ideal(x), R.ideal(x + _sage_const_1 ) == R.ideal(_sage_const_1 )))
    row("%s dimension" % K, lambda: R.ideal(x).dimension())
    row("%s variety" % K, lambda: R.ideal(x, y).variety())
    row("%s vector space" % K, lambda: R.ideal(x, y).vector_space_dimension())
R = PolynomialRing(ZZ, 'x,y', order='neglex'); x, y = R.gens()
row("ZZ constants", lambda: [list(R.ideal(g).groebner_basis()) for g in ([x + _sage_const_2 ], [-x - _sage_const_2 ], [_sage_const_2  - x], [_sage_const_6 *x + _sage_const_4 ], [_sage_const_2 *y + _sage_const_4 *x], [_sage_const_2  + x, y], [_sage_const_2 , x], [_sage_const_2 *x, y], [_sage_const_4 *x, _sage_const_2 *x], [_sage_const_2 *x*(_sage_const_1  + y)], [x - x**_sage_const_2 ])])
row("ZZ is_one", lambda: (R.ideal(x + _sage_const_1 ).is_one(), R.ideal(_sage_const_2 , x).is_one()))
Rg = PolynomialRing(ZZ, 'x,y'); row("ZZ, global order", lambda: Rg.ideal(Rg.gen(_sage_const_0 )).dimension()); row("ZZ, global variety", lambda: Rg.ideal(Rg.gen(_sage_const_0 )).variety())
# no variables
for K in (QQ, GF(_sage_const_5 )):
    for order in ('neglex', 'negdegrevlex', 'degrevlex'):
        S = PolynomialRing(K, _sage_const_0 , 'x', order=order)
        row("no variables", lambda: [(I.dimension(), list(I.groebner_basis()), I.is_one()) for I in (S.ideal(S(_sage_const_1 )), S.ideal(S(_sage_const_2 ), S(_sage_const_0 )), S.ideal(S(_sage_const_0 )))])
        row("no variables, variety", lambda: S.ideal(S(_sage_const_1 )).variety())
# varieties: the dimension is checked first, then the order
for K in (QQ, CDF, QQbar):
    R = PolynomialRing(K, 'x,y', order='neglex'); x, y = R.gens()
    for i, g in enumerate(([x], [x*y], [x, y], [x - _sage_const_1 , y], [x*(x - _sage_const_1 ), y], [R(_sage_const_0 )], [x**_sage_const_2  - y**_sage_const_3 ])):
        row("variety over %s %s" % (K, i), lambda: R.ideal(g).variety())
R = PolynomialRing(CDF, 'x,y', order='neglex'); x, y = R.gens(); j = CDF(_sage_const_0 , _sage_const_1 )
for g in ([x - j, y], [x - j*y, y], [j*x], [x*(x - j), y]):
    row("CDF", lambda: (R.ideal(g).dimension(), R.ideal(g).variety()))
row("CDF bases", lambda: [R.ideal(g).dimension() for g in ([x**_sage_const_2  + y**_sage_const_2 , x - j*y], [x + j*y, x - j*y], [x*y, x - j])])
# standard bases: the division by a generator need not end
for order in ('neglex', 'negdegrevlex', 'negdeglex'):
    R = PolynomialRing(QQ, 'x,y', order=order); x, y = R.gens()
    for g in ([x - x**_sage_const_2 , x**_sage_const_2 ], [x - x**_sage_const_2 ], [x - x*y], [x - x**_sage_const_2 , y - y**_sage_const_2 ], [x**_sage_const_2  - y**_sage_const_3 , x*y - y**_sage_const_4 ], [x**_sage_const_2  + y**_sage_const_2 , x**_sage_const_3 ], [x + y + y**_sage_const_2 , y + x**_sage_const_2 ],
              [y + x**_sage_const_3 , x + y**_sage_const_2 ], [x**_sage_const_2  + x**_sage_const_3 , y**_sage_const_2 ], [x*(x - _sage_const_1 ), y*(x - _sage_const_1 )], [x + y**_sage_const_2 , y**_sage_const_3 ], [x + _sage_const_2 *y, _sage_const_3 *y], [x*y, x**_sage_const_2 *(_sage_const_1  + y), y**_sage_const_4 ]):
        J = R.ideal(g)
        row("%s %s" % (order, g), lambda: (list(J.groebner_basis()), J.dimension(), x**_sage_const_2  in J, x in J, x + x**_sage_const_2  in J, J == R.ideal([(_sage_const_1  + x)*h for h in g])))
    row("quotients", lambda: [R.ideal(g).vector_space_dimension() for g in ([x**_sage_const_2  - y**_sage_const_3 , x*y - y**_sage_const_4 ], [x**_sage_const_2  + y**_sage_const_2 , x**_sage_const_3 ], [x + y**_sage_const_2 , y**_sage_const_3  - y**_sage_const_4 ], [x**_sage_const_2  - x**_sage_const_3 , y**_sage_const_2  + x*y])])
    row("standard monomials", lambda: [sorted(map(str, R.ideal(g).normal_basis())) for g in ([x**_sage_const_2  - y**_sage_const_3 , x*y - y**_sage_const_4 ], [x**_sage_const_2  + y**_sage_const_2 , x**_sage_const_3 ])])
    row("reduce", lambda: [R.ideal(g).reduce(f) for g, f in (([x - x**_sage_const_2 , y], x**_sage_const_3  + y), ([x**_sage_const_2  + y**_sage_const_2 , x**_sage_const_3 ], x**_sage_const_2  + x*y), ([x**_sage_const_2  - y**_sage_const_3 , x*y - y**_sage_const_4 ], x**_sage_const_2  + y**_sage_const_3 ), ([x], x*y + y), ([x**_sage_const_2  + y**_sage_const_2 ], x + y))])
    row("one", lambda: (R.ideal(x - _sage_const_1 , y).is_one(), R.ideal(x, y).is_one(), _sage_const_1  in R.ideal((x - _sage_const_1 )*(y - _sage_const_1 ), x*(x - _sage_const_1 ))))
    row("elimination", lambda: [list(R.ideal(g).elimination_ideal(v).gens()) for g, v in (([x - _sage_const_1 , y], x), ([x*(y - _sage_const_1 ), y**_sage_const_2 ], y))])
    row("intersection", lambda: (list(R.ideal(x*(y - _sage_const_1 )).intersection(R.ideal(y)).groebner_basis()), list(R.ideal(x*(y - _sage_const_1 )).quotient(R.ideal(x)).groebner_basis())))
    row("hash", lambda: hash(R.ideal(x - x**_sage_const_2 )) == hash(R.ideal(x)))
R = PolynomialRing(GF(_sage_const_5 ), 'x,y,z', order='negdegrevlex'); x, y, z = R.gens()
row("GF(5)", lambda: [list(R.ideal(g).groebner_basis()) for g in ([x - x**_sage_const_2 , y**_sage_const_2  + z**_sage_const_3 , z**_sage_const_2 ], [x*y - z**_sage_const_3 , x**_sage_const_2 , y**_sage_const_2 , z**_sage_const_4  + x*z**_sage_const_4 ], [x + y*z, y + x*z, z**_sage_const_3  - x*y])])
# blocks: only matrices, vectors (columns) and ring elements
A = matrix(QQ, [[_sage_const_1 /_sage_const_2 ]]); B = matrix(ZZ, [[_sage_const_1 ]]); C = matrix(QQ, _sage_const_3 , _sage_const_2 , range(_sage_const_6 ))
def blk(*r):
    m = block_matrix([list(r)], subdivide=False)
    return m.list(), m.base_ring(), sorted(set(str(parent(v)) for v in m.list()))
for i, v in enumerate((Permutation([_sage_const_1 ]), Permutation([_sage_const_2 , _sage_const_1 ]), SymmetricGroup(_sage_const_3 ).gen(_sage_const_0 ), None, [_sage_const_1 ], (_sage_const_1 ,), {_sage_const_1 : _sage_const_2 }, {_sage_const_1 }, lambda t: t, Partition([_sage_const_1 ]))):
    row("no block %s" % i, lambda: blk(A, v)); row("no block first", lambda: blk(v, A))
v = vector(QQ, [_sage_const_7 , _sage_const_8 , _sage_const_9 ])
row("vectors", lambda: (blk(A, vector(ZZ, [_sage_const_2 ])), blk(C, v), blk(v, v, C), blk(v, _sage_const_0 *v)))
print(block_matrix([[C, v], [_sage_const_1 , _sage_const_0 ]]))
row("vector of another height", lambda: blk(A, v)); row("vector over GF(5)", lambda: blk(matrix(GF(_sage_const_5 ), [[_sage_const_2 ]]), vector(GF(_sage_const_5 ), [_sage_const_3 ])))
row("vector over GF(5) and QQ", lambda: blk(A, vector(GF(_sage_const_5 ), [_sage_const_3 ])))
# one parent for all entries
S = QQ['t']; t = S.gen(); g = GF(_sage_const_2 )['t'].gen()
for r in ((A, g), (g, A), (A, t, g), (matrix(GF(_sage_const_2 ), [[_sage_const_1 ]]), t), (A, g, float(_sage_const_1 )), (matrix(GF(_sage_const_2 ), [[_sage_const_1 ]]), pi), (matrix(SR, [[SR.var('w')]]), g)):
    row("no common parent", lambda: blk(*r))
row("symbolic", lambda: (blk(A, pi), blk(pi, A), blk(B, SR.var('u'), _sage_const_3 ), blk(A, pi, t), blk(int(_sage_const_2 ), pi, A)))
m = block_matrix([[A, SR.var('u')], [pi, A]])
row("symbolic entries", lambda: (m[_sage_const_0 , _sage_const_0 ].parent(), m.row(_sage_const_0 ).base_ring(), m.column(_sage_const_1 ).base_ring(), m.det(), m.trace(), (m*m).base_ring(), (_sage_const_2 *m).list()))
row("given ring", lambda: (block_matrix(QQ, [[A, B, _sage_const_2 , GF(_sage_const_5 )(_sage_const_2 )]]).list(), block_matrix(ZZ, [[B, _sage_const_3 ]]).list(), block_matrix(ZZ, [[B, matrix(GF(_sage_const_5 ), [[_sage_const_3 ]])]]).list()))
row("given ring refuses", lambda: block_matrix(QQ, [[A, pi]])); row("given ring refuses 1/2", lambda: block_matrix(ZZ, [[B, A]])); row("given ring refuses complex", lambda: block_matrix(QQ, [[A, complex(_sage_const_1 , _sage_const_1 )]]))
import numpy as np
for nm in ('float16', 'float32', 'float64', 'longdouble', 'complex64', 'complex128', 'clongdouble', 'int8', 'int64', 'uint8'):
    try:
        c = getattr(np, nm); c(_sage_const_1 )
    except (AttributeError, NotImplementedError):  # (sagebrush's own NumPy lacks three of them)
        c = complex if nm[_sage_const_0 ] == 'c' else float
    row("NumPy %s" % nm, lambda: (blk(A, c(_sage_const_1p5 )), blk(c(_sage_const_1p5 ), B)))
row("NumPy bool", lambda: blk(A, np.bool_(True))); row("NumPy array", lambda: blk(A, np.array([_sage_const_1p5 ]))); row("NumPy float32", lambda: blk(A, np.float32(_sage_const_1 /_sage_const_3 )))