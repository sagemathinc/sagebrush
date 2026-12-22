# Generated from ../test_polynomial_matrices_mixed.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_7 = Integer(7); _sage_const_5 = Integer(5); _sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_40 = Integer(40); _sage_const_0p1 = RealNumber('0.1'); _sage_const_400 = Integer(400); _sage_const_25 = Integer(25); _sage_const_100 = Integer(100)# Integer and rational matrices beside polynomial ones, whose ring is inferred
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
print(matrix(ZZ,_sage_const_1 ,_sage_const_1 ,[_sage_const_7 ]).augment(matrix(GF(_sage_const_5 ),_sage_const_1 ,_sage_const_1 ,[_sage_const_7 ])), matrix(ZZ,_sage_const_1 ,_sage_const_1 ,[_sage_const_7 ]).stack(matrix(GF(_sage_const_5 ),_sage_const_1 ,_sage_const_1 ,[_sage_const_7 ])))
print(result(lambda: matrix(GF(_sage_const_5 ),_sage_const_1 ,_sage_const_1 ,[_sage_const_1 ]).augment(vector([_sage_const_1 /_sage_const_2 ]))), result(lambda: matrix(K,_sage_const_1 ,_sage_const_1 ,[s]).apply_map(lambda t: t+_sage_const_1 , QQ)))
print(matrix(GF(_sage_const_7 ),[[_sage_const_1 ,_sage_const_2 ],[_sage_const_3 ,_sage_const_4 ]]).apply_map(lambda t: t**_sage_const_2 ), matrix(K,_sage_const_1 ,_sage_const_1 ,[s]).apply_map(lambda t: t**_sage_const_2 , QQ).base_ring())