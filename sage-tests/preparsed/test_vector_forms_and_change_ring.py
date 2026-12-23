# Generated from ../test_vector_forms_and_change_ring.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_7 = Integer(7); _sage_const_6 = Integer(6); _sage_const_4 = Integer(4); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_3 = Integer(3); _sage_const_2p0 = RealNumber('2.0'); _sage_const_5 = Integer(5); _sage_const_0p5 = RealNumber('0.5'); _sage_const_0p3 = RealNumber('0.3'); _sage_const_9 = Integer(9)# vector(R, n), vector(R, n, entries), dictionaries, vector(entries, R); change_ring; symbolic entries over QQ and ZZ.
def p(s, f):
    try:
        r = f()
        print(s, '->', r, '|', parent(r))
    except Exception as e:
        print(s, '->', type(e).__name__)

K = QuadraticField(_sage_const_2 , names=('a',)); (a,) = K._first_ngens(1)
for R in (ZZ, QQ, SR, GF(_sage_const_7 ), RR, RDF, CDF, K, Zmod(_sage_const_6 ), QQbar, GF(_sage_const_4 , 'b')):
    p('%s, 2' % R, lambda: vector(R, _sage_const_2 ))
    p('%s, 2, [1, 0]' % R, lambda: vector(R, _sage_const_2 , [_sage_const_1 , _sage_const_0 ]))
    p('%s, 0' % R, lambda: vector(R, _sage_const_0 ))
p('too many', lambda: vector(QQ, _sage_const_2 , [_sage_const_1 , _sage_const_2 , _sage_const_3 ]))
p('too few', lambda: vector(QQ, _sage_const_3 , [_sage_const_1 , _sage_const_2 ]))
p('negative', lambda: vector(QQ, -_sage_const_1 ))
p('no ring', lambda: vector(_sage_const_3 ))
p('no ring, entries', lambda: vector(_sage_const_3 , [_sage_const_1 , _sage_const_2 , _sage_const_3 ]))
p('ring last', lambda: vector([_sage_const_1 , _sage_const_2 ], QQ))
p('ring last, not in it', lambda: vector([_sage_const_1 /_sage_const_2 , _sage_const_2 ], ZZ))
p('degree, ring', lambda: vector(_sage_const_2 , QQ))
p('degree, ring, entries', lambda: vector(_sage_const_2 , QQ, [_sage_const_1 , _sage_const_2 ]))
p('a number for the entries', lambda: vector(QQ, _sage_const_2 , _sage_const_0 ))
p('None', lambda: vector(QQ, _sage_const_2 , None))
p('a decimal degree', lambda: vector(QQ, _sage_const_2p0 ))
print(vector(QQ, {_sage_const_1 : _sage_const_3 , _sage_const_4 : _sage_const_5 }), vector(QQ, _sage_const_3 , {_sage_const_1 : _sage_const_3 }), vector({_sage_const_0 : _sage_const_1 , _sage_const_2 : _sage_const_1 /_sage_const_2 }), vector(ZZ, {}))
p('dictionary past the degree', lambda: vector(QQ, _sage_const_2 , {_sage_const_2 : _sage_const_3 }).list())
for q in (SR(_sage_const_0p5 ), SR(_sage_const_0p3 ), SR(RDF(_sage_const_0p3 )), SR(CC(_sage_const_0p5 , _sage_const_0 )), SR(CC(_sage_const_1 , _sage_const_1 )), SR(_sage_const_2p0 ), SR(_sage_const_1 /_sage_const_2 ), SR(pi), x):
    for R in (QQ, ZZ):
        p('%s in %s' % (q, R), lambda: R(q))
        p('matrix of %s over %s' % (q, R), lambda: matrix(R, [[q]]))
        p('vector of %s over %s' % (q, R), lambda: vector(R, [q]))
for R in (ZZ, QQ, SR, RR, RDF, CDF, GF(_sage_const_7 )):
    for v in (vector(ZZ, [_sage_const_1 , _sage_const_2 ]), vector(QQ, [_sage_const_1 /_sage_const_2 , _sage_const_3 ]), vector(RDF, [_sage_const_0p5 , _sage_const_2 ]), vector(SR, [_sage_const_0p5 , x])):
        p('%s to %s' % (v, R), lambda: v.change_ring(R))
for R in (ZZ, QQ, GF(_sage_const_7 ), RDF):
    p('GF(7) to %s' % R, lambda: vector(GF(_sage_const_7 ), [_sage_const_1 , _sage_const_9 ]).change_ring(R))