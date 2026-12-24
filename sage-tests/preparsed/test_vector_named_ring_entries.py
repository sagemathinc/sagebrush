# Generated from ../test_vector_named_ring_entries.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_5 = Integer(5); _sage_const_4 = Integer(4); _sage_const_3 = Integer(3); _sage_const_6 = Integer(6); _sage_const_0p1 = RealNumber('0.1'); _sage_const_0p2 = RealNumber('0.2'); _sage_const_100 = Integer(100); _sage_const_0 = Integer(0)# The entries of vector(R, ...) as R converts them: strings, residues, None, intervals
def show(f):
    try:
        r = f()
    except (TypeError, ZeroDivisionError) as e:
        r = type(e).__name__
    print(r)

R = QQ['x,y']
# a string: x^2/2 is (x^2)/2
for s in ['x^2/2 + y', '(x+y)^3/3', 'x*y/2/3', '-x^2/4', '4/2*x', 'x^(4/2)', '1/2/2', 'x/y', 'x/(y-y)', '0.1*x', '1.5', 'z', 'x y']:
    show(lambda: R(s))
    show(lambda: vector(R, [s, _sage_const_1 ]))
show(lambda: vector(R, _sage_const_2 , ['x^2/2', _sage_const_1 ]))
show(lambda: vector(R, {_sage_const_1 : 'x^2/2'}))
for S in [ZZ['x,y'], GF(_sage_const_5 )['x,y'], RR['x,y'], RDF['x,y']]:
    for s in ['x^2/2 + y', 'x*y/3', 'x/2', '-x^2/4', 'x // 2']:
        if S.base_ring() is ZZ or 'x // 2' != s:
            show(lambda: vector(S, [s, _sage_const_1 ]))
show(lambda: GF(_sage_const_4 , 'a')['x,y']('a*x + x/3'))
show(lambda: QQ['t']['x,y']('t*x/2 + 1.5'))
F = Frac(R)
for s in ['x/y', 'x^-1', '(x^2-y^2)/(x-y)', '3^-1']:
    show(lambda: vector(F, [s, _sage_const_1 ]))
# a residue by its representative, None as 0, an interval that is one number
for S in [R, QuadraticField(_sage_const_2 , 'a')['x,y'], QQ['t']['x,y'], F]:
    show(lambda: vector(S, [GF(_sage_const_5 )(_sage_const_3 ), Zmod(_sage_const_6 )(_sage_const_5 ), GF(_sage_const_2 )(_sage_const_1 ), AA(_sage_const_2 ), None]))
show(lambda: vector(R, [RIF(_sage_const_1 ), _sage_const_1 ]))
show(lambda: vector(R, [GF(_sage_const_4 , 'a').gen(), _sage_const_1 ]))
show(lambda: vector(R, [AA(_sage_const_2 ).sqrt(), _sage_const_1 ]))

# intervals: a real number is the point it is
for x in [RIF(_sage_const_0p1 ), RIF(RR(_sage_const_0p1 )), RIF(float(_sage_const_0p1 )), RIF('0.1'), RIF(_sage_const_1 /_sage_const_3 ), RIF(_sage_const_0p1 , _sage_const_0p2 ), RealIntervalField(_sage_const_100 )(_sage_const_0p1 )]:
    print(x, x.endpoints(), x == x, x - x == _sage_const_0 )
for K in [RIF, RealIntervalField(_sage_const_100 )]:
    v = vector(K, [_sage_const_0p1 , _sage_const_1 ])
    print(v, v == v, v != v, v - v == _sage_const_0 , v - v, _sage_const_2 *v, v + v, v[_sage_const_1 ]*v)
    for w in [v + v, _sage_const_2 *v, v/_sage_const_2 , -v, v + vector(QQ, [_sage_const_1 , _sage_const_2 ]), _sage_const_0 *v]:
        print(w.base_ring() is K or w.base_ring() == K)
    print(vector(K, [_sage_const_1 , _sage_const_2 ]) == vector(QQ, [_sage_const_1 , _sage_const_2 ]), vector(K, [_sage_const_1 , _sage_const_2 ]) == vector([_sage_const_1 , _sage_const_3 ]), v == vector(list(v)))
    v = vector(K, [_sage_const_1 /_sage_const_3 , _sage_const_1 ])
    print(v == v, v != v)

# the ring kept, and == with rational vectors, over Laurent series and a quotient ring
L = LaurentSeriesRing(QQ, names=('s',)); (s,) = L._first_ngens(1)
Q = QQ['t'].quotient(QQ['t'].gen()**_sage_const_2  + _sage_const_1 , names=('b',)); (b,) = Q._first_ngens(1)
for K, g in [(L, _sage_const_1 /s), (Q, b)]:
    v = vector(K, [g, _sage_const_1 ])
    for w in [v + v, _sage_const_2 *v, v*_sage_const_2 , v/_sage_const_2 , v - v, g*v, v + vector(QQ, [_sage_const_1 , _sage_const_2 ])]:
        print(w, w.base_ring() is K)
    print(v == v, vector(K, [_sage_const_1 , _sage_const_0 ]) == vector(QQ, [_sage_const_1 , _sage_const_0 ]), v == vector([_sage_const_1 , _sage_const_2 ]), v == vector(list(v)))

# == and != between vectors over two rings: where Sage has a ring that takes both
Qx = QQ['x']; x = Qx.gen(); Pxy = QQ['x,y']
rings = [('ZZ', ZZ), ('QQ', QQ), ('Qx', Qx), ('Zx', ZZ['x']), ('Qt', QQ['t']), ('Qxy', Pxy), ('FQx', Frac(Qx)), ('G5', GF(_sage_const_5 )), ('G5x', GF(_sage_const_5 )['x']),
         ('K', QuadraticField(_sage_const_2 , 'a')), ('CDF', CDF), ('QQbar', QQbar)]
new = [('RIF', RIF), ('R100', RealIntervalField(_sage_const_100 )), ('Lx', LaurentSeriesRing(QQ, 'x')), ('Ls', LaurentSeriesRing(QQ, 's')),
       ('Q', Qx.quotient(x**_sage_const_2  + _sage_const_1 )), ('Q3', Qx.quotient(x**_sage_const_3  - _sage_const_2 , 'c')), ('Q5', GF(_sage_const_5 )['x'].quotient(GF(_sage_const_5 )['x'].gen()**_sage_const_2  + _sage_const_2 , 'b'))]
for n, R in new:
    for m, S in rings + new:
        out = []
        for a, b in [([_sage_const_1 , _sage_const_2 ], [_sage_const_1 , _sage_const_2 ]), ([_sage_const_1 , _sage_const_2 ], [_sage_const_1 , _sage_const_3 ]), ([_sage_const_0 , _sage_const_0 ], [_sage_const_0 , _sage_const_0 ]), ([_sage_const_1 , _sage_const_2 ], [_sage_const_0 , _sage_const_0 ])]:
            v, w = vector(R, a), vector(S, b)
            out += [v == w, v != w, w == v, w != v]
        if n[_sage_const_0 ] in 'LQ' and m in ('Qx', 'Zx', 'Qxy', 'FQx', 'G5x', n):
            v, w = vector(R, [R.gen(), _sage_const_1 ]), vector(S, [S.gen(_sage_const_0 ), _sage_const_1 ])
            out += [v == w, w == v, v == vector(S, [S.gen(_sage_const_0 )**_sage_const_2 , _sage_const_1 ]), v != w]
        print(n, m, ''.join('T' if t else 'F' for t in out))
print(vector(RIF, [RIF(_sage_const_0 , _sage_const_1 ), _sage_const_1 ]) == vector(Qx, [_sage_const_0 , _sage_const_1 ]), vector(RIF, [_sage_const_1 /_sage_const_3 , _sage_const_1 ]) == vector(Qx, [_sage_const_1 /_sage_const_3 , _sage_const_1 ]), vector(RIF, [_sage_const_1 , _sage_const_2 ]) == vector(Qx, [_sage_const_1 , x]))