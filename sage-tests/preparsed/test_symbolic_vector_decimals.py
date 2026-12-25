# Generated from ../test_symbolic_vector_decimals.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_0 = Integer(0); _sage_const_4 = Integer(4); _sage_const_0p3 = RealNumber('0.3'); _sage_const_0p5 = RealNumber('0.5'); _sage_const_1p25 = RealNumber('1.25'); _sage_const_100 = Integer(100); _sage_const_0p1 = RealNumber('0.1'); _sage_const_1p5 = RealNumber('1.5')# A decimal, or an element of RDF or CDF, stays one in a vector or a matrix over SR.
def p(s, f):
    try:
        r = f()
        print(s, '->', r, '|', r.parent())
    except Exception as e:
        print(s, '->', type(e).__name__)

s = var('s')
v = vector(SR, [_sage_const_1 , _sage_const_2 ]); w = vector(SR, [s, _sage_const_1 /_sage_const_3 ]); z = vector(SR, [_sage_const_0 , _sage_const_0 ])
A = matrix(SR, [[_sage_const_1 , _sage_const_2 ], [_sage_const_3 , _sage_const_4 ]]); B = matrix(SR, [[s, _sage_const_1 /_sage_const_3 ], [_sage_const_0 , _sage_const_1 ]])
for c in (_sage_const_0p3 , RDF(_sage_const_0p3 ), RR(_sage_const_0p3 ), float(_sage_const_0p3 ), CC(_sage_const_1 , _sage_const_0p5 ), CDF(_sage_const_1 , _sage_const_0p5 ), _sage_const_1p25 , RealField(_sage_const_100 )(_sage_const_1 /_sage_const_3 ), _sage_const_3 , _sage_const_1 /_sage_const_3 , SR(_sage_const_2 ), pi):
    for name, u in (('v', v), ('w', w), ('z', z), ('A', A), ('B', B)):
        p('%s*%s' % (name, c), lambda: u*c)
        p('%s*%s' % (c, name), lambda: c*u)
        p('%s/%s' % (name, c), lambda: u/c)
for c in (_sage_const_0p3 , RDF(_sage_const_0p3 ), _sage_const_2 ):
    p('A+%s' % c, lambda: A + c)
    p('%s-B' % c, lambda: c - B)
p('vector', lambda: vector(SR, [_sage_const_0p3 , _sage_const_1 , RDF(_sage_const_0p1 ), CC(_sage_const_0 , _sage_const_1 )]))
p('matrix', lambda: matrix(SR, [[_sage_const_0p3 , _sage_const_1 ], [RDF(_sage_const_0p1 ), CC(_sage_const_0 , _sage_const_1 )]]))
p('matrix list', lambda: matrix(SR, _sage_const_2 , _sage_const_2 , [_sage_const_0p5 , _sage_const_0 , _sage_const_0 , _sage_const_1p5 ]))
p('row', lambda: matrix(SR, [[_sage_const_0p5 , _sage_const_0 ], [_sage_const_0 , _sage_const_1p5 ]])[_sage_const_0 ])
p('det', lambda: matrix(SR, [[_sage_const_0p5 , s], [_sage_const_0 , _sage_const_1p5 ]]).det())
p('trace', lambda: matrix(SR, [[_sage_const_0p5 , s], [_sage_const_0 , _sage_const_1p5 ]]).trace())
p('product', lambda: matrix(SR, [[_sage_const_0p5 , s], [_sage_const_0 , _sage_const_1p5 ]])*matrix(SR, [[_sage_const_2 , _sage_const_0 ], [_sage_const_0 , _sage_const_2 ]]))
p('transpose', lambda: matrix(SR, [[_sage_const_0p5 , s], [_sage_const_0 , _sage_const_1p5 ]]).transpose())
p('subs', lambda: matrix(SR, [[_sage_const_0p5 *s, s], [_sage_const_0 , _sage_const_1p5 ]]).subs(s=_sage_const_2 ))
p('dot', lambda: vector(SR, [_sage_const_0p5 , s])*vector(SR, [_sage_const_2 , _sage_const_1 ]))
p('sum', lambda: vector(SR, [_sage_const_0p5 , s]) + vector(SR, [_sage_const_2 , _sage_const_1 ]))
p('inverse', lambda: matrix(SR, [[_sage_const_0p5 , _sage_const_0 ], [_sage_const_0 , _sage_const_2 ]]).inverse())
p('change', lambda: matrix(SR, [[_sage_const_0p5 , _sage_const_0 ], [_sage_const_0 , _sage_const_2 ]]).change_ring(QQ))
p('change RR', lambda: matrix(SR, [[_sage_const_0p5 , _sage_const_0 ], [_sage_const_0 , _sage_const_2 ]]).change_ring(RR))
p('from RR', lambda: matrix(RR, [[_sage_const_0p5 , _sage_const_0 ], [_sage_const_0 , _sage_const_2 ]]).change_ring(SR))
p('from RDF', lambda: vector(RDF, [_sage_const_0p5 , _sage_const_2 ]).change_ring(SR))
p('set', lambda: [m.set_immutable() or m for m in [matrix(SR, [[_sage_const_0p5 ]])]][_sage_const_0 ])
p('v/0', lambda: v/_sage_const_0 )
p('A/0', lambda: A/_sage_const_0 )
print(vector(SR, [_sage_const_0p5 , _sage_const_1 ]) == vector(SR, [_sage_const_1 /_sage_const_2 , _sage_const_1 ]), matrix(SR, [[_sage_const_0p5 ]]) == matrix(SR, [[_sage_const_1 /_sage_const_2 ]]))
M = matrix(SR, _sage_const_1 , _sage_const_2 ); M[_sage_const_0 , _sage_const_0 ] = _sage_const_0p3 ; M[_sage_const_0 , _sage_const_1 ] = RDF(_sage_const_0p1 ); print(M)
u = vector(SR, _sage_const_2 ); u[_sage_const_0 ] = _sage_const_0p3 ; print(u)