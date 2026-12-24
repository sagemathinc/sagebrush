# Generated from ../test_polynomial_matrices_mixed.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_7 = Integer(7); _sage_const_5 = Integer(5); _sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_40 = Integer(40); _sage_const_0p1 = RealNumber('0.1'); _sage_const_400 = Integer(400); _sage_const_25 = Integer(25); _sage_const_100 = Integer(100); _sage_const_6 = Integer(6); _sage_const_8 = Integer(8); _sage_const_10 = Integer(10)# Integer and rational matrices beside polynomial ones, whose ring is inferred
# from the entries, and the sparse and random rows (Sage 10.10).
def result(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__
def shown(m):
    return (m.nrows(), m.ncols(), m.list())
for R, B in ((QQ['x,y'], QQ), (QQ['x,y'], ZZ), (GF(_sage_const_7 )['x'], ZZ), (GF(_sage_const_5 )['x,y'], ZZ)):
    print(R)
    x = R.gens()[_sage_const_0 ]; y = R.gens()[-_sage_const_1 ] if R.ngens() == _sage_const_2  else x + _sage_const_1 
    P = matrix([[x,y],[y,x]]); M = matrix(B,[[_sage_const_1 ,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ]]); I2 = identity_matrix(B,_sage_const_2 )
    v = vector([x,y])
    print(shown(M.stack(P)), shown(P.stack(M)), shown(P.augment(M)))
    print(shown(x*M), shown(M*x), shown(x*I2 - M), shown(M - x*I2))
    print(M*v, v*M, P*vector([_sage_const_1 ,_sage_const_2 ]), vector([_sage_const_1 ,_sage_const_2 ])*P, x*vector([_sage_const_1 ,_sage_const_2 ]))
    print(shown(M*P), shown(P*M), shown(M+P), shown(P-M))
    print(result(lambda: matrix(B,[[_sage_const_1 ,_sage_const_2 ]]).stack(matrix([[x],[y]]))), shown(matrix(B,[[_sage_const_1 ,_sage_const_2 ]]).stack(matrix([[x,y]]))))
    print(shown(M.stack(v)), shown(P.augment(v)), shown(P.stack(v)))
    print(shown(block_matrix([[M,P]])), shown(block_matrix([[M],[P]])))
    if R.characteristic() == _sage_const_5 :
        continue  # (no determinants over GF(5)[x, y] here yet)
    print(P.det(), (x*I2 - M).det(), matrix([[x,x],[y,y]]).det(),
          matrix([[x,y,_sage_const_1 ],[y,x,_sage_const_2 ],[_sage_const_1 ,x*y,_sage_const_3 ]]).det())
    print(shown(P.rref()), P.rank() if R.ngens() == _sage_const_1  or B is QQ else _sage_const_2 , P.is_singular(),
          P.is_invertible(), matrix([[x,_sage_const_1 ],[x-_sage_const_1 ,_sage_const_1 ]]).is_invertible(), matrix([[x]]).is_singular())
    print(shown(P.apply_map(lambda e: e**_sage_const_2 )))
x, y = QQ['x,y'].gens()
P = matrix([[x,y],[y,x]]); M = matrix(QQ,[[_sage_const_1 ,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ]])
print(shown(M.augment(P)), shown(M.augment(vector([x,y]))), shown(identity_matrix(QQ,_sage_const_2 ).augment(P)))
print(M.augment(P,subdivide=True))
print(M.augment(P).base_ring(), (x*M).base_ring(), (M*vector([x,y])).base_ring())

# The integers: a unit is 1 or -1, and x is none.
x, y = ZZ['x,y'].gens()
P = matrix([[x,y],[y,x]]); M = matrix(ZZ,[[_sage_const_1 ,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ]])
# (Sage 10.10 refuses M.augment(P) here, and joins M.stack(P))
print(shown(M.stack(P)), shown(P.augment(M)), shown(x*M), M*vector([x,y]), P.det())
print(shown(P(_sage_const_1 ,_sage_const_2 )), shown(P.subs({x: _sage_const_1 })))
print(shown(P.rref()), shown(matrix([[x]]).rref()), result(lambda: matrix([[x,y],[y,x]]).echelon_form()))

# A sparse entry set to 0, the transpose of a sparse matrix, and a density below 1.
R = GF(_sage_const_7 )['u']; u = R.gen()
D = matrix(R,_sage_const_2 ,_sage_const_2 ,[u,_sage_const_1 ,_sage_const_0 ,u],sparse=True)
D[_sage_const_0 ,_sage_const_0 ] = _sage_const_0 
print(D.list(), D.det(), D == matrix(R,_sage_const_2 ,_sage_const_2 ,[_sage_const_0 ,_sage_const_1 ,_sage_const_0 ,u]), D.nonzero_positions())
print(D.transpose().is_sparse(), D.transpose().list(), matrix(R,_sage_const_2 ,_sage_const_2 ,[u,_sage_const_1 ,_sage_const_0 ,u]).transpose().is_sparse())
set_random_seed(_sage_const_7 )
r = random_matrix(R,_sage_const_40 ,density=_sage_const_0p1 )
print(_sage_const_0  < sum(_sage_const_1  for e in r.list() if e != _sage_const_0 ) < _sage_const_400 )

# Two polynomial rings: into the one that takes the other's elements.
z = ZZ['x'].gen(); Zm = matrix([[_sage_const_1 ,z],[_sage_const_3 ,_sage_const_4 ]]); zv = vector([_sage_const_1 ,z])
q = QQ['x'].gen(); Qm = matrix([[_sage_const_1 ,q/_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ]]); qv = vector([_sage_const_1 ,q/_sage_const_2 ])
a, b = QQ['x,y'].gens(); A = matrix([[a,b],[b,a]]); av = vector([a,b])
w = GF(_sage_const_5 )['x'].gen(); W = matrix([[_sage_const_1 ,w],[w,_sage_const_4 ]]); wv = vector([_sage_const_1 ,w])
for M, v, N, u in ((A,av,Zm,zv), (A,av,Qm,qv), (W,wv,Zm,zv)):
    print(shown(M*N), shown(N*M), shown(M+N), shown(M-N))
    print(shown(M.augment(N)), shown(M.stack(N)), shown(M.augment(u)), shown(M.stack(u)))
    print(M*u, u*M, N*v, v*N, shown(N[_sage_const_0 ,_sage_const_1 ]*M), shown(M*N[_sage_const_0 ,_sage_const_1 ]))

# Rings other than polynomial ones: the join's ring and values.
K = QuadraticField(_sage_const_2 , names=('s',)); (s,) = K._first_ngens(1)
print(matrix(GF(_sage_const_25 ,'g'),_sage_const_1 ,_sage_const_1 ,[_sage_const_1 ]).augment(vector(GF(_sage_const_5 ),[_sage_const_2 ])), matrix(CC,_sage_const_1 ,_sage_const_1 ,[_sage_const_1 ]).stack(vector(QQbar,[_sage_const_1 /_sage_const_2 ])))
print(matrix([[pi]]).augment(vector(RealField(_sage_const_100 ),[_sage_const_3 ])), matrix(RR,_sage_const_1 ,_sage_const_1 ,[_sage_const_2 ]).stack(vector([pi])))
print(matrix(ZZ,_sage_const_1 ,_sage_const_1 ,[_sage_const_7 ]).stack(matrix(GF(_sage_const_5 ),_sage_const_1 ,_sage_const_1 ,[_sage_const_7 ])))
print(result(lambda: matrix(GF(_sage_const_5 ),_sage_const_1 ,_sage_const_1 ,[_sage_const_1 ]).augment(vector([_sage_const_1 /_sage_const_2 ]))), result(lambda: matrix(K,_sage_const_1 ,_sage_const_1 ,[s]).apply_map(lambda t: t+_sage_const_1 , QQ)))
print(matrix(GF(_sage_const_7 ),[[_sage_const_1 ,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ]]).apply_map(lambda t: t**_sage_const_2 ), matrix(K,_sage_const_1 ,_sage_const_1 ,[s]).apply_map(lambda t: t**_sage_const_2 , QQ).base_ring())

# augment and stack over every ordered pair of rings: the entries and the ring.
# (ZZ augmented by another ring prints '-': Sage 10.10 converts to ZZ or refuses, Sagebrush joins as stack does.)
def joined(f, R=None, S=None):
    if R is ZZ and S is not ZZ:
        return '-'
    m = result(f)
    return m if isinstance(m, str) else (m.list(), m.base_ring())
rings = [(ZZ,_sage_const_7 ,_sage_const_2 ), (QQ,_sage_const_1 /_sage_const_2 ,_sage_const_3 ), (GF(_sage_const_5 ),_sage_const_3 ,_sage_const_1 ), (GF(_sage_const_5 )['x'],_sage_const_2 *w+_sage_const_3 ,_sage_const_2 ), (GF(_sage_const_7 )['x'],GF(_sage_const_7 )['x'].gen()+_sage_const_6 ,_sage_const_3 ), (QQ['x,y'],a+_sage_const_7 *b,_sage_const_4 )]
for R, r, r0 in rings:
    for S, s, s0 in rings:
        if (S is QQ and R in (ZZ, GF(_sage_const_5 ))):
            continue
        print(R, '|', S)
        for e, f in ((r,s), (r,s0), (r0,s)):
            L = matrix(R,[[e]]); M = matrix(S,[[f]])
            print(joined(lambda: L.augment(M), R, S), joined(lambda: L.stack(M)))
        if S not in (ZZ, QQ, GF(_sage_const_5 )):
            print(joined(lambda: matrix(R,[[r]]).augment(vector(S,[s])), R, S), joined(lambda: matrix(R,[[r]]).stack(vector(S,[s]))))

# Beside ZZ[x], ZZ[x, y] and QQ[x], whose matrices Sagebrush keeps as symbolic ones: the entries.
z2 = ZZ['x,y'].gen(_sage_const_1 )
for p in (z+_sage_const_7 , z2+_sage_const_7 , q/_sage_const_2 +_sage_const_7 ):
    for c in (_sage_const_7 , _sage_const_1 /_sage_const_2 ):
        L = matrix([[c]]); M = matrix([[p]])
        print(L.stack(M).list(), M.stack(L).list(), M.augment(L).list(), M.stack(M).list())
    print(matrix(QQ,[[_sage_const_1 /_sage_const_2 ]]).augment(matrix([[p]])).list())

# The pivot columns.
print(matrix([[w,w**_sage_const_2 ,_sage_const_1 ],[_sage_const_1 ,w,_sage_const_3 ]]).pivots(), matrix([[a,b],[b,a]]).pivots(), matrix([[_sage_const_0 ,w],[_sage_const_0 ,_sage_const_1 ]]).pivots(), matrix(GF(_sage_const_5 )['x'],_sage_const_2 ,_sage_const_2 ,_sage_const_0 ).pivots())

# GF(5)[x, y], whose matrices Sagebrush keeps as symbolic ones: 1/2 has no place there.
h = GF(_sage_const_5 )['x,y'].gen(_sage_const_0 ); H = matrix([[h]])
print([result(lambda: f()) for f in (lambda: matrix([[_sage_const_1 /_sage_const_2 ]]).stack(H), lambda: H.stack(matrix([[_sage_const_1 /_sage_const_2 ]])), lambda: H.augment(matrix([[_sage_const_1 /_sage_const_2 ]])), lambda: matrix([[_sage_const_1 /_sage_const_2 ]]).stack(vector([h])))])
print([m.list() == [h.parent()(e) for e in l] for m, l in ((matrix([[_sage_const_7 ]]).stack(H), (_sage_const_7 ,h)), (H.stack(matrix([[_sage_const_7 ]])), (h,_sage_const_7 )), (H.augment(matrix([[_sage_const_7 ]])), (h,_sage_const_7 )))])

# A number field or GF(25) beside QQ[x] or ZZ[x]: over K[x] as in Sage, or refused, and never x at K's generator.
def kept(f, want):
    m = result(f)
    return m in ('TypeError', 'NotImplementedError') or [want[_sage_const_0 ].parent()(e) for e in m.list()] == want
for R in (K, CyclotomicField(_sage_const_5 ), GF(_sage_const_25 ,'g')):
    r = R.gen()
    A = matrix(R,[[r,_sage_const_1 ],[_sage_const_2 ,_sage_const_3 ]])
    for p in (z, q):
        if R.characteristic() and p is q:
            continue
        T = R['x']; X = T.gen(); M = matrix([[p,_sage_const_1 ],[_sage_const_1 ,p]]); u = vector([p,_sage_const_1 ])
        tests = [(lambda: A.augment(M), [r,_sage_const_1 ,X,_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_1 ,X]), (lambda: A.stack(M), [r,_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,X,_sage_const_1 ,_sage_const_1 ,X]), (lambda: M.augment(A), [X,_sage_const_1 ,r,_sage_const_1 ,_sage_const_1 ,X,_sage_const_2 ,_sage_const_3 ]),
                 (lambda: A.augment(u), [r,_sage_const_1 ,X,_sage_const_2 ,_sage_const_3 ,_sage_const_1 ]), (lambda: A.stack(u), [r,_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,X,_sage_const_1 ]), (lambda: A*M, [r*X+_sage_const_1 ,X+r,_sage_const_2 *X+_sage_const_3 ,_sage_const_3 *X+_sage_const_2 ]),
                 (lambda: M*A, [r*X+_sage_const_2 ,X+_sage_const_3 ,_sage_const_2 *X+r,_sage_const_3 *X+_sage_const_1 ]), (lambda: A+M, [X+r,_sage_const_2 ,_sage_const_3 ,X+_sage_const_3 ]), (lambda: M-A, [X-r,_sage_const_0 ,-_sage_const_1 ,X-_sage_const_3 ])]
        print([kept(f, [T(e) for e in l]) for f, l in tests])
C3 = matrix([[QQ['x'](_sage_const_3 )]])
print(matrix(K,[[K.gen()]]).augment(C3).list(), (matrix(K,[[K.gen()]])*C3).list())

# Equality where the two rings meet.
xs = [GF(_sage_const_7 )['x'].gen(), z, q, a]
for g in xs:
    print([(matrix([[g,_sage_const_1 ]]) == matrix([[h,_sage_const_1 ]]), matrix([[g,_sage_const_1 ]]) != matrix([[h,_sage_const_1 ]]), matrix([[g,_sage_const_1 ]]) == matrix([[h,_sage_const_2 ]]), vector([g,_sage_const_1 ]) == vector([h,_sage_const_1 ])) for h in xs])
for g in (xs[_sage_const_0 ], xs[_sage_const_3 ]):
    print([(matrix([[g]]) == h, matrix([[h]]) == g, matrix([[g]]) == h+_sage_const_1 ) for h in xs])
g = GF(_sage_const_7 )['x'].gen(); g1 = (g**_sage_const_2 +_sage_const_1 )/g
print(matrix([[g1]]) == matrix([[_sage_const_7 +g1]]), matrix([[g1*g]]) == matrix([[z**_sage_const_2 +_sage_const_8 ]]), matrix([[z**_sage_const_2 +_sage_const_8 ]]) == matrix([[g1*g]]))
x1 = QQ['x'].gen(); F2 = QQ['x,y'].fraction_field()
print([(matrix([[p,_sage_const_1 ]]) == matrix([[r,_sage_const_1 ]]), matrix([[r,_sage_const_1 ]]) == matrix([[p,_sage_const_1 ]]), matrix([[p,_sage_const_1 ]]) != matrix([[r,_sage_const_1 ]]), matrix([[p,_sage_const_2 ]]) == matrix([[r,_sage_const_1 ]]))
       for p, r in ((x1,F2(a)), (z,F2(a)), (x1,F2(b)), (a,F2(a)), (g,GF(_sage_const_7 )['x'].fraction_field()(g)), (z,GF(_sage_const_7 )['x'].fraction_field()(g)))])

# Different variables, the subdivisions and sparseness the joins and apply_map keep.
t5 = GF(_sage_const_5 )['u'].gen(); T5 = matrix([[t5,_sage_const_1 ]])
print([result(f) for f in (lambda: T5.augment(matrix([[z]])), lambda: T5.stack(matrix([[z,_sage_const_1 ]])), lambda: T5.augment(vector([z])))])
print(T5.stack(T5,subdivide=True), T5.stack(T5,subdivide=True).subdivisions(), T5.augment(T5,subdivide=True).subdivisions())
T6 = matrix(GF(_sage_const_5 )['u'],_sage_const_1 ,_sage_const_2 ,[t5,_sage_const_0 ],sparse=True)
print([m.is_sparse() for m in (T6.augment(T6), T6.stack(T6), T6.augment(T5), T5.augment(T6), T6.stack(T5), T5.stack(T6), T5.augment(T5), T5.stack(T5), T6.augment(vector([t5])), T5.stack(vector([t5,_sage_const_1 ])))])
print(T5.augment(T5,subdivide=True).apply_map(lambda e: e**_sage_const_2 ).subdivisions())

# A matrix already in echelon form is its own over any ring.
print(matrix([[z-z]]).echelon_form().list(), matrix([[z**_sage_const_0 ,_sage_const_0 ]]).echelon_form().list(), matrix([[x1**_sage_const_0 ,_sage_const_0 ,x1],[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ]]).echelon_form().list())

# GF(5)[x, y] beside its coefficients (joined), and beside rings it does not meet (refused).
h = GF(_sage_const_5 )['x,y'].gen(_sage_const_0 ); H = matrix([[h,_sage_const_1 ]])
print([m.list() == [h.parent()(e) for e in l] and parent(m.list()[_sage_const_1 ]) is h.parent() for m, l in ((H.stack(matrix(GF(_sage_const_5 ),[[_sage_const_3 ,_sage_const_1 ]])), (h,_sage_const_1 ,_sage_const_3 ,_sage_const_1 )), (H.augment(matrix(GF(_sage_const_5 ),[[_sage_const_3 ,_sage_const_1 ]])), (h,_sage_const_1 ,_sage_const_3 ,_sage_const_1 )),
       (matrix(Zmod(_sage_const_10 ),[[_sage_const_7 ,_sage_const_1 ]]).stack(H), (_sage_const_2 ,_sage_const_1 ,h,_sage_const_1 )), (H.stack(matrix(GF(_sage_const_5 ),_sage_const_0 ,_sage_const_2 )), (h,_sage_const_1 )))])
print([result(f) for f in (lambda: H.stack(matrix(RR,[[_sage_const_2 ,_sage_const_1 ]])), lambda: H.stack(matrix([[GF(_sage_const_5 )['t'].gen(),_sage_const_1 ]])), lambda: matrix([[GF(_sage_const_5 )['t'].gen(),_sage_const_1 ]]).augment(H), lambda: H.stack(matrix([[Zmod(_sage_const_10 )['z'].gen(),_sage_const_1 ]])))])