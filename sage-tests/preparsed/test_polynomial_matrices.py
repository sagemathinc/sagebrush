# Generated from ../test_polynomial_matrices.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_12 = Integer(12); _sage_const_33 = Integer(33); _sage_const_6 = Integer(6); _sage_const_1 = Integer(1); _sage_const_26 = Integer(26); _sage_const_16 = Integer(16); _sage_const_69 = Integer(69); _sage_const_10 = Integer(10); _sage_const_29 = Integer(29); _sage_const_18 = Integer(18); _sage_const_53 = Integer(53); _sage_const_32 = Integer(32); _sage_const_0 = Integer(0); _sage_const_8 = Integer(8); _sage_const_84 = Integer(84); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_350 = Integer(350); _sage_const_7 = Integer(7); _sage_const_131 = Integer(131); _sage_const_10000000 = Integer(10000000)# Adapted from Computational Mathematics with SageMath (CC BY-SA 4.0),
# answers 2 and 9, chapters 5 and 8. Expected output from Sage 10.10.
def error_type(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

# The last column is over QQ[x,y,z,t]. Its nonconstant remainder is not a unit.
A = matrix(QQ, [[_sage_const_2 ,-_sage_const_3 ,_sage_const_2 ,-_sage_const_12 ,_sage_const_33 ], [_sage_const_6 ,_sage_const_1 ,_sage_const_26 ,-_sage_const_16 ,_sage_const_69 ], [_sage_const_10 ,-_sage_const_29 ,-_sage_const_18 ,-_sage_const_53 ,_sage_const_32 ], [_sage_const_2 ,_sage_const_0 ,_sage_const_8 ,-_sage_const_18 ,_sage_const_84 ]])
S = QQ['x, y, z, t']; (x, y, z, t,) = S._first_ngens(4)
C = matrix(S, _sage_const_4 , _sage_const_1 , [x,y,z,t])
print(C.parent(), C.list())
B = block_matrix([A,C], ncols=_sage_const_2 )
print(B)
C = B.echelon_form()
print(C.parent(), C.is_immutable())
print(C.column(_sage_const_5 ))
print(C[_sage_const_3 ,_sage_const_5 ]*_sage_const_350 )
print(matrix(S, [[x,_sage_const_1 ],[_sage_const_1 ,x]]).echelon_form())
print(matrix(S, [[x,_sage_const_2 ],[y,_sage_const_3 ]]).echelon_form())
error_type(lambda: block_matrix([A,B], ncols=_sage_const_3 ))

R = QQ['x, y']; (x, y,) = R._first_ngens(2)
f = _sage_const_7  + _sage_const_3 *x*y - (y/_sage_const_2 )
print(f[x*y], f[y], f[x], f[R.one()], f[_sage_const_1 ,_sage_const_1 ], parent(f[x]))
error_type(lambda: f[R.zero()])
error_type(lambda: f[S.gen()])
print(SR(f))
J = (x**_sage_const_2 +y**_sage_const_2 -_sage_const_1 , _sage_const_4 *x**_sage_const_2 *y**_sage_const_2 -_sage_const_1 )*R
basis = J.normal_basis()
xbasis = [(x*p).reduce(J) for p in basis]
mat = matrix([[xp[q] for q in basis] for xp in xbasis])
print(mat)
charpoly = mat.characteristic_polynomial()
print(charpoly)
print(repr(solve(SR(charpoly), SR(x))))

# Compare the types with a constructed matrix and its generator, independent
# of both the random stream and the implementation's class names.
P = GF(_sage_const_5 )['x']; (x,) = P._first_ngens(1)
M = MatrixSpace(P,_sage_const_3 ,_sage_const_3 )
set_random_seed(_sage_const_131 )
print(max(a.degree() for a in MatrixSpace(P,_sage_const_6 ).random_element().list()))
print(max(a.degree() for a in random_matrix(P,_sage_const_6 ).list()))
for D in [M.random_element(), random_matrix(P,_sage_const_2 ,_sage_const_3 ), random_matrix(P,_sage_const_2 ,_sage_const_1 )]:
    print(D.parent(), D.dimensions(), type(D) == type(M.zero()))
    print(all(type(a) == type(x) and a.parent() == P and a.degree() <= _sage_const_2  for a in D.list()))
print(all(a.degree() <= _sage_const_0  for a in random_matrix(P,_sage_const_2 ,_sage_const_3 ,degree=_sage_const_0 ).list()))

# Freeze the sample entries to pin reduction, the monic denominator and the free variable.
A = matrix(P, [[_sage_const_4 *x**_sage_const_2 +x+_sage_const_4 ,x**_sage_const_2 +_sage_const_4 ,_sage_const_4 *x+_sage_const_3 ], [x**_sage_const_2 +x+_sage_const_2 ,x**_sage_const_2 +_sage_const_1 ,_sage_const_3 *x**_sage_const_2 +_sage_const_4 *x+_sage_const_3 ]])
b = matrix(P, _sage_const_2 , _sage_const_1 , [_sage_const_3 *x**_sage_const_2 +_sage_const_3 *x+_sage_const_2 ,_sage_const_4 *x**_sage_const_2 +_sage_const_3 *x+_sage_const_1 ])
X = A.solve_right(b)
print(X.parent())
print(X)
print(A*X == b)
R = GF(_sage_const_7 )['u']; (u,) = R._first_ngens(1)
A = matrix(R, [[u,_sage_const_1 ,_sage_const_2 ],[_sage_const_0 ,u+_sage_const_1 ,_sage_const_3 ]])
b = matrix(R, [[_sage_const_1 ,u],[_sage_const_1 ,_sage_const_2 ]])
print(A.solve_right(b))
print(A.solve_right(vector(R,[_sage_const_1 ,u])))
D = matrix(R, [[_sage_const_0 ,u,_sage_const_1 ],[_sage_const_0 ,u,_sage_const_1 ]])
print(D.solve_right(vector([_sage_const_1 ,_sage_const_1 ])))
print(D.solve_right(matrix(R, [[u],[u]])).base_ring())
error_type(lambda: D.solve_right(vector([_sage_const_1 ,_sage_const_2 ])))
error_type(lambda: D.solve_right(matrix(R, [[_sage_const_1 ]])))
error_type(lambda: D.solve_right([_sage_const_1 ,_sage_const_1 ]))
# Inferred polynomial entries and an RHS already in the fraction field.
A = matrix([[u,_sage_const_2 ],[_sage_const_1 ,_sage_const_1 ]])
print(A.base_ring(), A.solve_right(vector([u,_sage_const_1 ])))
print(A.solve_right(vector(R.fraction_field(),[_sage_const_1 /u,_sage_const_1 ])))
error_type(lambda: A.solve_right(vector(QQ,[_sage_const_1 ,_sage_const_2 ])))

# Positional and keyword data share the same row and shape rules.
print(matrix(R,_sage_const_2 ,_sage_const_2 ,entries=[u,_sage_const_1 ,_sage_const_2 ,_sage_const_3 ]).list())
print(matrix(R,nrows=_sage_const_2 ,ncols=_sage_const_2 ,entries=[[u,_sage_const_1 ],[_sage_const_2 ,_sage_const_3 ]]).list())
print(matrix(R,_sage_const_2 ,entries=[u,_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ,_sage_const_5 ]).dimensions())
error_type(lambda: matrix(R,_sage_const_1 ,_sage_const_1 ,[u],entries=[_sage_const_1 ]))
S = QQ['x, y']; (x, y,) = S._first_ngens(2)
print(matrix(S,[x,_sage_const_1 ]).dimensions(), matrix(S,[x,_sage_const_1 ]).list())
print(matrix(S,(a for a in [x,y])).dimensions(), matrix(S,[[x],[y]]).dimensions())

# A nonunit is a pivot only over the fraction field.
A = matrix(S,[[x,y]])
print(A.echelon_form().list(), A.rref().list())
print(A.rref().base_ring(), A.rref().is_immutable())
print(matrix(S,[[_sage_const_0 ,x,y],[x,_sage_const_0 ,_sage_const_1 ]]).rref().list())
print(matrix(S,[[x,y],[x**_sage_const_2 ,x*y]]).rref().list())
print(zero_matrix(S,_sage_const_0 ,_sage_const_3 ).rref().dimensions())
print(matrix(R,[[u,_sage_const_1 ]]).rref().list())

# Specifying a degree fixes it, including over the two-element field.
P = GF(_sage_const_2 )['t']; (t,) = P._first_ngens(1)
set_random_seed(_sage_const_131 )
print(all(a == _sage_const_1  for a in random_matrix(P,_sage_const_6 ,degree=_sage_const_0 ).list()))
print(all(a.degree() == _sage_const_2  for a in MatrixSpace(P,_sage_const_6 ).random_element(degree=_sage_const_2 ).list()))
print(all(a.degree() == _sage_const_1  for a in random_matrix(R,_sage_const_6 ,degree=_sage_const_1 ).list()))
print(all(a == _sage_const_0  for a in random_matrix(P,_sage_const_2 ,degree=-_sage_const_1 ).list()))
error_type(lambda: random_matrix(P,_sage_const_2 ,degree=-_sage_const_2 ))
print(any(a.degree() < _sage_const_2  for a in random_matrix(P,_sage_const_6 ).list()))

# Preserve the RHS parent and the width of an empty matrix.
A = matrix(R,[[u]])
error_type(lambda: A.solve_left(matrix(QQ,[[_sage_const_1 /_sage_const_2 ]])))
error_type(lambda: A.solve_left(matrix(QQ,[[_sage_const_1 ]])))
print(A.solve_left(matrix(ZZ,[[_sage_const_1 ]])))
F = R.fraction_field()
print(zero_matrix(R,_sage_const_0 ,_sage_const_3 ).change_ring(F).dimensions())
print(zero_matrix(F,_sage_const_0 ,_sage_const_4 ).change_ring(R).dimensions())

# Keep one output row per regression, including failures and their inputs' state.
def result(thunk):
    try:
        return thunk()
    except Exception as e:
        return type(e).__name__

a = SR.var('a')
G = S.fraction_field()
B = matrix([[x]])
Q = matrix(QQ,[[_sage_const_1 ]])
M = matrix(ZZ,[[_sage_const_1 ]])
H = matrix(F,[[u]])
v = vector(GF(_sage_const_5 ),[_sage_const_4 ])
f = _sage_const_2 *x+_sage_const_3 *y
print(matrix([[x,a]]).list(), vector([x,a]).list(), matrix([[x,ZZ['x,y'].gen()]]).list())
print((B+Q).list(), (Q+B).list(), (B*Q).list(), (Q*B).list())
print((A/_sage_const_2 ).list(), (A/_sage_const_2 ).base_ring() == R, (A*(_sage_const_1 /u)).list(), ((_sage_const_1 /u)*A).base_ring() == F)
print(A.change_ring(F).change_ring(R).list(), A.rref().change_ring(R).list(), result(lambda: matrix(F,[[_sage_const_1 /u]]).change_ring(R)))
print(result(lambda: block_matrix([M,M],nrows=_sage_const_0 ,ncols=_sage_const_1 ).dimensions()), M.list())
print(matrix(base_ring=R,ncols=_sage_const_2 ,entries=[u,_sage_const_1 ]).list(), matrix([u,_sage_const_1 ],ncols=_sage_const_1 ).dimensions(),
      result(lambda: matrix([u],entries=[_sage_const_1 ])), matrix(entries=zero_matrix(R,_sage_const_0 ,_sage_const_2 )).base_ring() == R,
      matrix(R,_sage_const_2 ,_sage_const_2 ,entries=[u,u]).list())
print(matrix(G,_sage_const_2 ,_sage_const_2 ,entries=G(x+y)).list(), matrix(F,_sage_const_2 ,_sage_const_2 ,entries=_sage_const_1 /u).list())
print(A.solve_left(vector([_sage_const_1 ])))
print(result(lambda: H.solve_right(v)), result(lambda: H.solve_left(v)), H.list())
print(result(lambda: A.solve_right(vector(QQ,[_sage_const_1 ,_sage_const_2 ]))), A.list())
print(A.rref().rref().is_immutable(), B.rref().rref().is_immutable())
print(result(lambda: f[-_sage_const_1 ,_sage_const_0 ]), f[QQ(_sage_const_3 )/_sage_const_2 ,_sage_const_0 ], result(lambda: f["1",_sage_const_0 ]))
print(all(v==_sage_const_1  for v in random_matrix(P,_sage_const_2 ,degree=(_sage_const_0 ,_sage_const_0 )).list()), result(lambda: random_matrix(P,_sage_const_1 ,degree=QQ(_sage_const_3 )/_sage_const_2 )))
set_random_seed(_sage_const_131 )
print(any(v==_sage_const_0  for v in random_matrix(P,_sage_const_12 ,density=_sage_const_1 ).list()))
D = matrix(R,[u,_sage_const_1 ],sparse=True)
print(D.parent(), D.is_sparse(), D.list(), D == matrix(R,[u,_sage_const_1 ]))
print(zero_matrix(R,_sage_const_0 ,_sage_const_0 ).solve_right(zero_matrix(F,_sage_const_0 ,_sage_const_10000000 )).dimensions())

# A callable fraction is a scalar even when the target is QQ or ZZ.
c = matrix([[_sage_const_2 *x,x]]).rref()[_sage_const_0 ,_sage_const_1 ]
M = matrix(QQ,_sage_const_2 ,_sage_const_2 ,entries=c)
print(c, M.list(), M.det())
print(matrix(ZZ,_sage_const_2 ,_sage_const_2 ,_sage_const_2 *c).list(), matrix(QQ,_sage_const_2 ,-c).list())
print(matrix(QQ,_sage_const_2 ,_sage_const_3 ,entries=G(_sage_const_0 )).list(), result(lambda: matrix(QQ,_sage_const_2 ,_sage_const_3 ,c)))
print(result(lambda: matrix(ZZ,_sage_const_2 ,_sage_const_2 ,c)), result(lambda: matrix(QQ,_sage_const_2 ,_sage_const_2 ,G(x))),
      result(lambda: matrix(QQ,_sage_const_2 ,_sage_const_2 ,_sage_const_1 /y)))
print(matrix(QQ,_sage_const_2 ,_sage_const_2 ,lambda i,j: i+j).list())
print(matrix(QQ,_sage_const_2 ,_sage_const_2 ,lambda i,j: c).list(), matrix(QQ,[[c,c],[c,c]]).det())
print(matrix(SR,_sage_const_2 ,_sage_const_2 ,entries=x/y).list(), matrix(QQ,_sage_const_2 ,_sage_const_2 ,S(_sage_const_2 )).list())
h = (ZZ['t'].fraction_field()(_sage_const_2 )/_sage_const_3 )
print(matrix(QQ,_sage_const_2 ,_sage_const_2 ,h).list(), result(lambda: matrix(ZZ,_sage_const_2 ,_sage_const_2 ,h)))
print(matrix(ZZ,_sage_const_2 ,_sage_const_2 ,F(_sage_const_2 )).list(), result(lambda: matrix(QQ,_sage_const_2 ,_sage_const_2 ,F(_sage_const_2 ))),
      result(lambda: matrix(ZZ,_sage_const_2 ,_sage_const_2 ,_sage_const_1 /u)), result(lambda: matrix(ZZ,_sage_const_2 ,_sage_const_2 ,F(u))))
print(result(lambda: matrix(QQ,entries=G(_sage_const_0 ))), result(lambda: matrix(QQ,G(_sage_const_0 ))),
      result(lambda: matrix(QQ,entries=QQ(_sage_const_0 ))), matrix(QQ,_sage_const_2 ,_sage_const_2 ,R(_sage_const_2 )).list())

# block matrices of fraction-field results
bx, by = QQ['x,y'].gens()
A = matrix([[bx, by]]).rref()
print(block_matrix([[A, A]]).list(), block_matrix([[A, A]]).base_ring())
print(block_matrix([[A, matrix([[_sage_const_1 , _sage_const_2 ]])]]).list(), block_matrix([[A], [A]]).list())
print(block_matrix([[A, _sage_const_0 ], [_sage_const_0 , A]]).list(), A.augment(A).list(), A.stack(A).list())
print([K.fraction_field().characteristic() for K in [QQ['x,y'], ZZ['x,y'], GF(_sage_const_5 )['x,y'], QQ['t'], GF(_sage_const_7 )['t']]])