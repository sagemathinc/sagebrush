# Generated from ../test_vector_entries_kept.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_0 = Integer(0); _sage_const_5 = Integer(5); _sage_const_7 = Integer(7); _sage_const_4 = Integer(4); _sage_const_6 = Integer(6); _sage_const_2p5 = RealNumber('2.5'); _sage_const_9 = Integer(9); _sage_const_1p5 = RealNumber('1.5')# vectors: what is stored by v[...] = ..., what a slice, a matrix's rows and sum() give, and what an unset ring lets in.
# Expected output from Sage 10.10.
import operator
def t(f):
    try:
        return f()
    except (TypeError, ValueError, IndexError) as e:
        return type(e).__name__
def put(v, i, x):
    v[i] = x
    return v, v.base_ring()

v = vector([_sage_const_1 , _sage_const_2 ]); v[:] = [_sage_const_1 , _sage_const_3 ]; print(v, v[_sage_const_0 ]/v[_sage_const_1 ], v[_sage_const_1 ].is_prime()); v[_sage_const_0 ] = _sage_const_5 ; print(v[_sage_const_0 ]/v[_sage_const_1 ], v[_sage_const_0 ].is_prime())
v = vector(QQ, [_sage_const_1 , _sage_const_2 ]); v[:] = [_sage_const_1 , _sage_const_3 ]; print(v[_sage_const_0 ]/v[_sage_const_1 ], v[_sage_const_1 ].parent(), (v[_sage_const_0 ] + v[_sage_const_1 ]).parent())

# the rows of a matrix are read as they are asked for
for R in [ZZ, QQ, GF(_sage_const_7 ), SR, RR, RDF, QuadraticField(_sage_const_2 , 'a')]:
    M = matrix(R, [[_sage_const_1 , _sage_const_2 ], [_sage_const_3 , _sage_const_4 ], [_sage_const_5 , _sage_const_6 ]]); it = iter(M); r = next(it); M[_sage_const_1 , _sage_const_0 ] = _sage_const_6 ; r[_sage_const_0 ] = _sage_const_0 ; print(next(it), M[_sage_const_0 ], r)
    M[_sage_const_2 ] = [_sage_const_0 , _sage_const_1 ]; print(next(it), t(lambda: next(it, "end")), [r.is_immutable() for r in M])

# a slice keeps the ring
x, y = var('x y')
for v in [vector([x, _sage_const_1 ]), vector(SR, [_sage_const_1 , _sage_const_2 ]), vector([_sage_const_1 /_sage_const_2 , _sage_const_2 ]), vector(QQ, [_sage_const_1 , _sage_const_2 ]), vector([_sage_const_1 , _sage_const_2 ]), vector([x, _sage_const_1 , _sage_const_2 ]) + vector([-x, _sage_const_1 , _sage_const_2 ]), _sage_const_2 *vector([x, _sage_const_1 ])]:
    for s in [slice(_sage_const_1 , None), slice(_sage_const_0 , _sage_const_1 ), slice(None), slice(None, None, -_sage_const_1 ), slice(_sage_const_0 , _sage_const_0 )]:
        w = v[s]
        print(w, w.base_ring(), [t(lambda: put(copy(w), _sage_const_0 , z)) for z in ([x, _sage_const_1 /_sage_const_2 , _sage_const_3 ] if len(w) else [])])

# an integer vector, however it is made, takes no fraction
v = vector([_sage_const_1 , _sage_const_2 ]); V = v.parent(); M = matrix([[_sage_const_1 , _sage_const_2 ], [_sage_const_3 , _sage_const_4 ]])
for w in [V([_sage_const_1 , _sage_const_2 ]), V([_sage_const_1 /_sage_const_1 , _sage_const_2 ]), V(v), v + v, v - v, -v, _sage_const_2 *v, v*_sage_const_2 , v[:], copy(v), M.row(_sage_const_0 ), M*v, v*M, M.column(_sage_const_1 ), v.cross_product(v) if len(v) == _sage_const_3  else v]:
    w = copy(w); print(w, w.base_ring(), t(lambda: put(w, _sage_const_0 , _sage_const_1 /_sage_const_2 )), w, t(lambda: put(w, _sage_const_0 , _sage_const_4 /_sage_const_2 )))
for w in [v/_sage_const_1 , v/_sage_const_2 , v*(_sage_const_1 /_sage_const_2 ), (_sage_const_1 /_sage_const_2 )*v, vector(QQ, [_sage_const_1 , _sage_const_2 ]) + v, v - vector(QQ, [_sage_const_1 , _sage_const_2 ]), vector(QQ, v), M.change_ring(QQ)*v, v*M.change_ring(QQ), VectorSpace(QQ, _sage_const_2 )(v), VectorSpace(QQ, _sage_const_2 ).zero()]:
    w = copy(w); print(w, w.base_ring(), t(lambda: put(w, _sage_const_0 , _sage_const_1 /_sage_const_2 )))

# power series: what the ring converts
S = QQ[['s']]; s = S.gen(); T = ZZ[['s']]
for x in [['2', _sage_const_2 ], [ZZ['t'](_sage_const_2 ), _sage_const_2 ], [QQ['t'](_sage_const_1 /_sage_const_2 ), None], [_sage_const_1 /_sage_const_2 , s], [_sage_const_2p5 , _sage_const_1 ]]:
    v = vector(S, [_sage_const_1 , _sage_const_2 ]); print(t(lambda: put(v, slice(None), x)), v)
v = vector(S, [_sage_const_1 , _sage_const_2 ]); print(t(lambda: put(v, _sage_const_0 , 'x+')), t(lambda: put(v, _sage_const_0 , [_sage_const_1 , _sage_const_2 ])), v)
v = vector(T, [_sage_const_1 , _sage_const_2 ]); print(t(lambda: put(v, _sage_const_0 , '3')), t(lambda: put(v, _sage_const_0 , ZZ['t'](_sage_const_4 ))), t(lambda: put(v, _sage_const_0 , _sage_const_1 /_sage_const_2 )), v)

# sum() of one vector is that vector
for R in [ZZ, QQ, SR, GF(_sage_const_7 ), RR, QQbar, QuadraticField(_sage_const_2 , 'a'), QQ['t'], QQ[['s']]]:
    v = vector(R, [_sage_const_1 , _sage_const_2 ]); w = sum([v]); w[_sage_const_0 ] = _sage_const_9 ; u = copy(v); u.set_immutable()
    print(v, w is v, sum([u]).is_immutable(), sum(iter([v, v])), sum(r for r in [v, v, v]), (_sage_const_0  + v) is v, (v - _sage_const_0 ) is v, (_sage_const_0  + u).is_immutable())
print(sum([matrix([[_sage_const_1 , _sage_const_2 ]])[_sage_const_0 ]]).is_immutable(), sum([]), sum([_sage_const_5 ]), sum([_sage_const_1 /_sage_const_2 , _sage_const_1 /_sage_const_2 ]), sum(range(_sage_const_5 )), sum([x for x in [_sage_const_1p5 , _sage_const_2 ]]), sum([M, M]), sum([[_sage_const_1 ], [_sage_const_2 ]], []), sum([_sage_const_1 , _sage_const_2 ], _sage_const_5 ))

# += of a list, and its function
a = [_sage_const_0 ]; a += vector([_sage_const_1 , _sage_const_2 ]); print(a, operator.iadd([_sage_const_0 ], vector([_sage_const_1 , _sage_const_2 ])), t(lambda: [_sage_const_0 ] + vector([_sage_const_1 , _sage_const_2 ])), t(lambda: sum([vector([_sage_const_1 , _sage_const_2 ])], [_sage_const_0 ])))