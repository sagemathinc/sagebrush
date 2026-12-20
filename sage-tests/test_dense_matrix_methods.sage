# Inputs adapted from Computational Mathematics with SageMath (CC BY-SA 4.0).
# Sage 10.10. Pin the actual transformation matrices as well as their identities.
def failure(f):
    try:
        f()
    except Exception as err:
        print(type(err).__name__)

# Row Krylov sequences and the resulting change of basis.
A = matrix(GF(7),[[0,0,3,0,0],[1,0,6,0,0],[0,1,5,0,0],
                  [0,0,0,0,5],[0,0,0,1,5]])
e1 = identity_matrix(GF(7),5)[0]
e4 = identity_matrix(GF(7),5)[3]
for v in (e1, e4, e1+e4, e1-e1):
    print(A.transpose().maxspin(v))
print(matrix(ZZ, [[2,3],[5,7]]).maxspin(vector([1,0])))
print(matrix(QQ, [[1/2,3/2],[5,7]]).maxspin(vector([1,0])))
print(matrix(GF(3),[[2,1],[1,2]]).maxspin(vector([1,-1])))
print(identity_matrix(GF(3),2).maxspin(vector([3,0])))
C = matrix(GF(3),[[0,1,0],[0,0,1],[1,0,0]])
for v in (vector([1,2,0]), vector(GF(3),[1,2,0])):
    spin = C.maxspin(v)
    print(spin, [w.base_ring() for w in spin])
K = GF(4,'z')
print(matrix(K,[[0,1],[1,0]]).maxspin(vector([1,0])))
D = matrix(K,[[0,K.gen()],[1,0]])
failure(lambda: D.maxspin(vector([1,0])))
failure(lambda: D.maxspin(vector(GF(2),[1,0])))
failure(lambda: A.maxspin([1,0,0,0,0]))
A = matrix(GF(97), 4, 4,\
           [86,1,6,68,34,24,8,35,15,36,68,42,27,1,78,26])
e1 = identity_matrix(GF(97),4)[0]
U = matrix(A.transpose().maxspin(e1)).transpose()
F = U^-1*A*U
print(F, F.base_ring())
K.<x> = GF(97)[]
P = x^4-sum(F[i,3]*x^i for i in range(4))
print(P, P == A.charpoly())
M = matrix(QQ, [[1,2],[3,4]])
U = matrix(M.transpose().maxspin(vector(QQ,[1,0]))).transpose()
print(U^-1*M*U)

# Assembly, selection and change of base.
A = matrix([[1,2,3],[4,5,6]])
print(block_matrix([1,A,0,0,-A,2], ncols=3))
failure(lambda: block_matrix([A, A, A], ncols=2))
A = matrix(ZZ,4,4,range(16))
print(A.matrix_from_rows_and_columns([0,2,3],[1,2]))
print(A.matrix_from_rows_and_columns([2,2],[3,0,3]))
failure(lambda: A.matrix_from_rows_and_columns([-1],[0]))
MS = MatrixSpace(GF(3),2,3)
print(MS.base_extend(GF(9,'x')))
print(MatrixSpace(ZZ,2,3).change_ring(GF(3)))
print(MS.change_ring(QQ))
print(MatrixSpace(ZZ,2,3).base_extend(QQ))
failure(lambda: MS.base_extend(GF(5)))
failure(lambda: M.base_extend(ZZ))
print(matrix(GF(3),[[1,2],[2,4]]).base_extend(GF(9,'a')))
print(M.base_extend(RDF))
print(matrix(ZZ,[[2,3],[1,5]]).str({1:'x'}))
print(matrix(GF(5),[[1,2],[2,4]]).str(lambda x: str(x+1)))

# Rational and integral left kernels.
a = matrix(ZZ, 4, 6, [2,1,2,2,2,-1,1,2,-1,2,1,-1,2,1,-1,\
             -1,2,2,2,1,1,-1,-1,-1])
print(a.base_extend(QQ).echelon_form())
a = matrix(ZZ,5,3,[1,1,122,-1,-2,1,-188,2,1,1,-10,1,-1,-1,-1])
b = a.base_extend(QQ)
print(b.kernel())
print(b.integer_kernel())
print(matrix(QQ,[[1/3,1],[1,3]]).integer_kernel())
print(matrix(QQ,0,10^10).integer_kernel())
print(matrix(ZZ,0,10^10).integer_kernel())
print(matrix(QQ,2,0).integer_kernel())
failure(lambda: matrix(GF(3),2).integer_kernel())

# Echelon and Smith forms.
A = matrix(ZZ,4,5,[4,4,0,2,4,5,1,6,5,4,1,1,0,1,0,5,1,6,6,2])
H, U = A.echelon_form(transformation=True)
print(H, U, U*A == H)
print(matrix(GF(5),[[1,2],[2,4]]).echelon_form(transformation=True))
print(M.echelon_form(transformation=True))
A = matrix(ZZ, 4, 5,\
           [-1,-1,-1,-2,-2,-2,1,1,-1,2,2,2,2,2,-1,2,2,2,2,2])
S,U,V = A.smith_form()
print(S,U,V)
print(S == U*A*V, abs(U.det()), abs(V.det()))
print(matrix(ZZ,[[1,2],[3,4]]).smith_form())
print(matrix(ZZ,[[2,0],[0,3]]).smith_form())
print(matrix([[1,1],[1,1]]).smith_form())
print(matrix([[1,2],[3,4],[5,6]]).smith_form())
print(matrix([[1,2,3],[4,5,6]]).smith_form())
print(matrix([[2,4,6],[3,5,7]]).smith_form())
print(matrix([[2,4],[6,8]]).smith_form())
print(matrix([[3,0],[0,2]]).smith_form())
A = matrix(ZZ,8,[[6,0,-2,4,0,0,0,-2],[14,-1,0,6,0,-1,-1,1],\
                 [2,2,0,1,0,0,1,0],[-12,0,5,-8,0,0,0,4],\
                 [0,4,0,0,0,0,4,0],[0,0,0,0,1,0,0,0],\
                 [-14,2,0,-6,0,2,2,-1],[-4,0,2,-4,0,0,0,4]])
S.<x> = QQ[]
B = x*identity_matrix(8) - A
print(B.elementary_divisors())
print((x*identity_matrix(2)-matrix([[1,0],[0,1]])).elementary_divisors())
print((x*identity_matrix(2)-matrix([[1,0],[0,2]])).elementary_divisors())
A = matrix(RDF,[[1,0],[0,1e-20]])
print(A.det() != 0)
try:
    print(A.elementary_divisors())
except NotImplementedError as err:
    print(type(err).__name__, str(err))
failure(lambda: matrix(CC,[[1,2]]).elementary_divisors())
print(matrix(RDF,[[2]]).elementary_divisors(), matrix(RDF,3,2).elementary_divisors())

# Eigenvectors and split Jordan form.
A = matrix(GF(7),4,[5,5,4,3,0,3,3,4,0,1,5,4,6,0,6,3])
D, P = A.eigenmatrix_right()
print(D,P,A*P == P*D)
print(matrix(GF(3),[[2,1],[0,2]]).eigenmatrix_right())
print(matrix(GF(7),[[2,3],[4,6]]).elementary_divisors())
A = matrix(QQ, [[1,-1/2],[-1/2,-1]])
R = QQ[sqrt(5)]
A = A.change_ring(R)
J,U = A.jordan_form(transformation=True,subdivide=False)
print(J,U,A*U == U*J)
print(matrix(QQ[sqrt(2)],[[0,2],[1,0]]).jordan_form(transformation=True,subdivide=False))

# Graded order, with ties broken by decreasing row-major indices.
print([m.list() for m in MatrixSpace(GF(2),2).list()])
print([m.list() for m in MatrixSpace(GF(3),1,2).list()])
print([m.list() for m in MatrixSpace(GF(4,'a'),1,2).list()])
failure(lambda: MatrixSpace(ZZ,2).list())

# Smith factors retain their units, including the last complementary factor.
t = PolynomialRing(QQ,'t').gen()
z = PolynomialRing(ZZ,'z').gen()
print((2*t*identity_matrix(1)).elementary_divisors(), (z*identity_matrix(1)).elementary_divisors())
B = matrix([[t+1,t-1],[t-1,t+1]])
C = matrix([[2*t,0,0],[0,3*t,0],[0,0,4*t+1]])
print(B.elementary_divisors(), C.elementary_divisors())

# Empty shapes and transformation dispatch on a fresh residue ring.
A = matrix(GF(3),0,2)
H, U = A.echelon_form(transformation=True)
binary = matrix(GF(2),0,2).echelon_form(transformation=True)
print(H.dimensions(), A.base_extend(GF(9,'b')).dimensions(), U*A == H, [M.dimensions() for M in binary])
A = matrix(GF(3),0,10^10)
print(A.elementary_divisors(), A.echelon_form(transformation=True)[0].dimensions())
A = matrix(Zmod(13),[[1,2],[2,4]])
fresh = isinstance(A.echelon_form(transformation=True), tuple)
A.base_ring().is_field()
print(fresh, isinstance(A.echelon_form(transformation=True), tuple))

# Check the seed space even for the first dependent product.
def spin_error(A, R):
    before = A.list()
    try:
        A.maxspin(vector(R,[1,0]))
    except (TypeError, ValueError) as err:
        return type(err).__name__, A.list() == before

K = GF(4,'a')
A = matrix(K,[[0,1],[K.gen(),0]])
print(spin_error(A, ZZ), spin_error(A, GF(2)))
K = QuadraticField(2,'a')
print(spin_error(matrix(K,[[0,K.gen()],[1,0]]), ZZ))

print(matrix(ZZ,[[2]]).str(lambda x: str(x.is_prime())))
print(matrix(ZZ,[[1]]).base_extend(SR).base_ring(), MatrixSpace(ZZ,1).base_extend(SR).base_ring())
print([m.dimensions() for m in MatrixSpace(ZZ,0,2).list()])
print(DisjointUnionEnumeratedSets([MatrixSpace(GF(2),1)]).list())

# Exact entries after extension to SR. A floating approximation would floor to 28.
A = matrix(ZZ,[[29,100]]).base_extend(SR)
u,v = A[0,0],A[0,1]
print(u/v, floor(v*(u/v)))
print(parent(u), parent(v), parent(u/v))
A = matrix(QQ,[[-3/4,2/3]]).change_ring(SR)
u,v = A[0,0],A[0,1]
print(parent(u), parent(v), u/v, floor(v*(u/v)))

# A unit pivot normalizes before insertion. A final scalar can scale the complement.
print(matrix([[2,0],[0,t]]).elementary_divisors())
print(matrix([[t,0,0],[0,2,0],[0,0,t]]).elementary_divisors())
print(matrix([[t,0],[0,2]]).elementary_divisors())
print(matrix([[t,0,0],[0,-2,0]]).elementary_divisors())
print(matrix([[t,0,0],[0,2,0],[0,0,3]]).elementary_divisors())
print(matrix([[2,t],[t,0]]).elementary_divisors())
# GF(p) rational form after the polynomial Smith change (the divisors' pivots are GF(p)[x] polynomials)
A = matrix(GF(101), [[1,2,3],[4,5,6],[7,8,10]]); print(A.rational_form())
print(matrix(GF(7), [[0,1],[1,0]]).rational_form(), matrix(GF(5), 3, 3, range(9)).rational_form(format='invariants'))
