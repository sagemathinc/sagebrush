# Adapted from Computational Mathematics with SageMath (CC BY-SA 4.0),
# answers 2 and 9, chapters 5 and 8. Expected output from Sage 10.10.
def error_type(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

# The last column is over QQ[x,y,z,t]. Its nonconstant remainder is not a unit.
A = matrix(QQ, [[2,-3,2,-12,33], [6,1,26,-16,69], [10,-29,-18,-53,32], [2,0,8,-18,84]])
S.<x,y,z,t> = QQ[]
C = matrix(S, 4, 1, [x,y,z,t])
print(C.parent(), C.list())
B = block_matrix([A,C], ncols=2)
print(B)
C = B.echelon_form()
print(C.parent(), C.is_immutable())
print(C.column(5))
print(C[3,5]*350)
print(matrix(S, [[x,1],[1,x]]).echelon_form())
print(matrix(S, [[x,2],[y,3]]).echelon_form())
error_type(lambda: block_matrix([A,B], ncols=3))

R.<x,y> = QQ[]
f = 7 + 3*x*y - (y/2)
print(f[x*y], f[y], f[x], f[R.one()], f[1,1], parent(f[x]))
error_type(lambda: f[R.zero()])
error_type(lambda: f[S.gen()])
print(SR(f))
J = (x^2+y^2-1, 4*x^2*y^2-1)*R
basis = J.normal_basis()
xbasis = [(x*p).reduce(J) for p in basis]
mat = matrix([[xp[q] for q in basis] for xp in xbasis])
print(mat)
charpoly = mat.characteristic_polynomial()
print(charpoly)
print(repr(solve(SR(charpoly), SR(x))))

# Compare the types with a constructed matrix and its generator, independent
# of both the random stream and the implementation's class names.
P.<x> = GF(5)[]
M = MatrixSpace(P,3,3)
set_random_seed(131)
print(max(a.degree() for a in MatrixSpace(P,6).random_element().list()))
print(max(a.degree() for a in random_matrix(P,6).list()))
for D in [M.random_element(), random_matrix(P,2,3), random_matrix(P,2,1)]:
    print(D.parent(), D.dimensions(), type(D) == type(M.zero()))
    print(all(type(a) == type(x) and a.parent() == P and a.degree() <= 2 for a in D.list()))
print(all(a.degree() <= 0 for a in random_matrix(P,2,3,degree=0).list()))

# Freeze the sample entries to pin reduction, the monic denominator and the free variable.
A = matrix(P, [[4*x^2+x+4,x^2+4,4*x+3], [x^2+x+2,x^2+1,3*x^2+4*x+3]])
b = matrix(P, 2, 1, [3*x^2+3*x+2,4*x^2+3*x+1])
X = A.solve_right(b)
print(X.parent())
print(X)
print(A*X == b)
R.<u> = GF(7)[]
A = matrix(R, [[u,1,2],[0,u+1,3]])
b = matrix(R, [[1,u],[1,2]])
print(A.solve_right(b))
print(A.solve_right(vector(R,[1,u])))
D = matrix(R, [[0,u,1],[0,u,1]])
print(D.solve_right(vector([1,1])))
print(D.solve_right(matrix(R, [[u],[u]])).base_ring())
error_type(lambda: D.solve_right(vector([1,2])))
error_type(lambda: D.solve_right(matrix(R, [[1]])))
error_type(lambda: D.solve_right([1,1]))
# Inferred polynomial entries and an RHS already in the fraction field.
A = matrix([[u,2],[1,1]])
print(A.base_ring(), A.solve_right(vector([u,1])))
print(A.solve_right(vector(R.fraction_field(),[1/u,1])))
error_type(lambda: A.solve_right(vector(QQ,[1,2])))

# Positional and keyword data share the same row and shape rules.
print(matrix(R,2,2,entries=[u,1,2,3]).list())
print(matrix(R,nrows=2,ncols=2,entries=[[u,1],[2,3]]).list())
print(matrix(R,2,entries=[u,1,2,3,4,5]).dimensions())
error_type(lambda: matrix(R,1,1,[u],entries=[1]))
S.<x,y> = QQ[]
print(matrix(S,[x,1]).dimensions(), matrix(S,[x,1]).list())
print(matrix(S,(a for a in [x,y])).dimensions(), matrix(S,[[x],[y]]).dimensions())

# A nonunit is a pivot only over the fraction field.
A = matrix(S,[[x,y]])
print(A.echelon_form().list(), A.rref().list())
print(A.rref().base_ring(), A.rref().is_immutable())
print(matrix(S,[[0,x,y],[x,0,1]]).rref().list())
print(matrix(S,[[x,y],[x^2,x*y]]).rref().list())
print(zero_matrix(S,0,3).rref().dimensions())
print(matrix(R,[[u,1]]).rref().list())

# Specifying a degree fixes it, including over the two-element field.
P.<t> = GF(2)[]
set_random_seed(131)
print(all(a == 1 for a in random_matrix(P,6,degree=0).list()))
print(all(a.degree() == 2 for a in MatrixSpace(P,6).random_element(degree=2).list()))
print(all(a.degree() == 1 for a in random_matrix(R,6,degree=1).list()))
print(all(a == 0 for a in random_matrix(P,2,degree=-1).list()))
error_type(lambda: random_matrix(P,2,degree=-2))
print(any(a.degree() < 2 for a in random_matrix(P,6).list()))

# Preserve the RHS parent and the width of an empty matrix.
A = matrix(R,[[u]])
error_type(lambda: A.solve_left(matrix(QQ,[[1/2]])))
error_type(lambda: A.solve_left(matrix(QQ,[[1]])))
print(A.solve_left(matrix(ZZ,[[1]])))
F = R.fraction_field()
print(zero_matrix(R,0,3).change_ring(F).dimensions())
print(zero_matrix(F,0,4).change_ring(R).dimensions())

# Keep one output row per regression, including failures and their inputs' state.
def result(thunk):
    try:
        return thunk()
    except Exception as e:
        return type(e).__name__

a = SR.var('a')
G = S.fraction_field()
B = matrix([[x]])
Q = matrix(QQ,[[1]])
M = matrix(ZZ,[[1]])
H = matrix(F,[[u]])
v = vector(GF(5),[4])
f = 2*x+3*y
print(matrix([[x,a]]).list(), vector([x,a]).list(), matrix([[x,ZZ['x,y'].gen()]]).list())
print((B+Q).list(), (Q+B).list(), (B*Q).list(), (Q*B).list())
print((A/2).list(), (A/2).base_ring() == R, (A*(1/u)).list(), ((1/u)*A).base_ring() == F)
print(A.change_ring(F).change_ring(R).list(), A.rref().change_ring(R).list(), result(lambda: matrix(F,[[1/u]]).change_ring(R)))
print(result(lambda: block_matrix([M,M],nrows=0,ncols=1).dimensions()), M.list())
print(matrix(base_ring=R,ncols=2,entries=[u,1]).list(), matrix([u,1],ncols=1).dimensions(),
      result(lambda: matrix([u],entries=[1])), matrix(entries=zero_matrix(R,0,2)).base_ring() == R,
      matrix(R,2,2,entries=[u,u]).list())
print(matrix(G,2,2,entries=G(x+y)).list(), matrix(F,2,2,entries=1/u).list())
print(A.solve_left(vector([1])))
print(result(lambda: H.solve_right(v)), result(lambda: H.solve_left(v)), H.list())
print(result(lambda: A.solve_right(vector(QQ,[1,2]))), A.list())
print(A.rref().rref().is_immutable(), B.rref().rref().is_immutable())
print(result(lambda: f[-1,0]), f[QQ(3)/2,0], result(lambda: f["1",0]))
print(all(v==1 for v in random_matrix(P,2,degree=(0,0)).list()), result(lambda: random_matrix(P,1,degree=QQ(3)/2)))
set_random_seed(131)
print(any(v==0 for v in random_matrix(P,12,density=1).list()))
D = matrix(R,[u,1],sparse=True)
print(D.parent(), D.is_sparse(), D.list(), D == matrix(R,[u,1]))
print(zero_matrix(R,0,0).solve_right(zero_matrix(F,0,10000000)).dimensions())

# A callable fraction is a scalar even when the target is QQ or ZZ.
c = matrix([[2*x,x]]).rref()[0,1]
M = matrix(QQ,2,2,entries=c)
print(c, M.list(), M.det())
print(matrix(ZZ,2,2,2*c).list(), matrix(QQ,2,-c).list())
print(matrix(QQ,2,3,entries=G(0)).list(), result(lambda: matrix(QQ,2,3,c)))
print(result(lambda: matrix(ZZ,2,2,c)), result(lambda: matrix(QQ,2,2,G(x))),
      result(lambda: matrix(QQ,2,2,1/y)))
print(matrix(QQ,2,2,lambda i,j: i+j).list())
print(matrix(QQ,2,2,lambda i,j: c).list(), matrix(QQ,[[c,c],[c,c]]).det())
print(matrix(SR,2,2,entries=x/y).list(), matrix(QQ,2,2,S(2)).list())
h = (ZZ['t'].fraction_field()(2)/3)
print(matrix(QQ,2,2,h).list(), result(lambda: matrix(ZZ,2,2,h)))
print(matrix(ZZ,2,2,F(2)).list(), result(lambda: matrix(QQ,2,2,F(2))),
      result(lambda: matrix(ZZ,2,2,1/u)), result(lambda: matrix(ZZ,2,2,F(u))))
print(result(lambda: matrix(QQ,entries=G(0))), result(lambda: matrix(QQ,G(0))),
      result(lambda: matrix(QQ,entries=QQ(0))), matrix(QQ,2,2,R(2)).list())

# block matrices of fraction-field results
bx, by = QQ['x,y'].gens()
A = matrix([[bx, by]]).rref()
print(block_matrix([[A, A]]).list(), block_matrix([[A, A]]).base_ring())
print(block_matrix([[A, matrix([[1, 2]])]]).list(), block_matrix([[A], [A]]).list())
print(block_matrix([[A, 0], [0, A]]).list(), A.augment(A).list(), A.stack(A).list())
print([K.fraction_field().characteristic() for K in [QQ['x,y'], ZZ['x,y'], GF(5)['x,y'], QQ['t'], GF(7)['t']]])
