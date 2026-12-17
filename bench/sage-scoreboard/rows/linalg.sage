#@ construct mat-construct-qq
matrix(QQ, 2, [1, 2, 3, 4])

#@ construct mat-construct-zz-rows
matrix(ZZ, [[1, -1, 0], [2, 5, 7]])

#@ construct mat-construct-gf
matrix(GF(5), 2, 3, [1, 2, 3, 4, 5, 6])

#@ construct mat-construct-parent
matrix(QQ, 3, 2, range(6)).parent()

#@ construct mat-identity
identity_matrix(QQ, 3)

#@ construct mat-zero
zero_matrix(ZZ, 2, 4)

#@ construct mat-diagonal
diagonal_matrix(QQ, [2, -1, 1/3])

#@ construct mat-infer-ring
matrix([[1, 1/2], [0, 3]]).base_ring()

#@ construct mat-dims
M = matrix(ZZ, 3, 5, range(15))
(M.nrows(), M.ncols(), M.dimensions())

#@ construct mat-entry-access
M = matrix(QQ, 3, [1..9])
(M[1, 2], M[2], M.column(0))

#@ construct mat-submatrix-slice
M = matrix(ZZ, 4, [1..16])
M[1:3, 0:2]

#@ construct mat-set-entry
M = matrix(QQ, 2, [1, 2, 3, 4])
M[0, 1] = 7/2
M

#@ construct mat-immutable-hash
M = matrix(ZZ, 2, [1, 2, 3, 4])
M.set_immutable()
(M.is_immutable(), {M: 1}[M])

#@ construct mat-block
A = matrix(QQ, 2, [1, 2, 3, 4])
block_matrix([[A, identity_matrix(QQ, 2)], [zero_matrix(QQ, 2), A]])

#@ construct vec-construct
vector(QQ, [1, -2, 1/2])

#@ construct vec-parent
vector([1, 2, 3]).parent()

#@ arithmetic mat-add
matrix(QQ, 2, [1, 2, 3, 4]) + matrix(QQ, 2, [0, 1, 1, 0])

#@ arithmetic mat-mul
matrix(ZZ, 2, 3, [1, 0, 2, -1, 3, 1]) * matrix(ZZ, 3, 2, [3, 1, 2, 1, 1, 0])

#@ arithmetic mat-mul-dimension-mismatch
matrix(ZZ, 2, 3, range(6)) * matrix(ZZ, 2, 2, range(4))

#@ arithmetic mat-scalar-mul
(1/2) * matrix(ZZ, 2, [2, 4, 6, 8])

#@ arithmetic mat-pow
matrix(ZZ, 2, [1, 1, 1, 0])^10

#@ arithmetic mat-pow-negative
matrix(QQ, 2, [2, 1, 1, 1])^-2

#@ arithmetic mat-vec-mul
matrix(QQ, 2, [1, 2, 3, 4]) * vector(QQ, [1, -1])

#@ arithmetic vec-mat-mul
vector(QQ, [1, -1]) * matrix(QQ, 2, [1, 2, 3, 4])

#@ arithmetic mat-transpose
matrix(QQ, 2, 3, [1, 2, 3, 4, 5, 6]).transpose()

#@ arithmetic mat-trace
matrix(ZZ, 3, [2, 0, 1, 4, -3, 2, 1, 1, 5]).trace()

#@ arithmetic vec-dot-cross
u = vector(QQ, [1, 2, 3])
v = vector(QQ, [-1, 0, 4])
(u.dot_product(v), u.cross_product(v))

#@ arithmetic vec-norm
vector(QQ, [3, 4]).norm()

#@ arithmetic mat-gf-mul
A = matrix(GF(7), 2, [3, 5, 6, 2])
A * A

#@ arithmetic mat-equality
matrix(ZZ, 2, [1, 0, 0, 1]) == identity_matrix(QQ, 2)

#@ det mat-det-qq
matrix(QQ, 3, [2, -1, 0, 1, 3, 4, 0, 5, -2]).det()

#@ det mat-det-zz-large-entries
matrix(ZZ, 3, [10^12, 3, 7, 5, 10^9, 2, 1, 1, 1]).det()

#@ det mat-det-gf
matrix(GF(11), 3, [1, 2, 3, 4, 5, 6, 7, 8, 10]).det()

#@ det mat-det-singular
matrix(QQ, 3, [1..9]).det()

#@ det mat-det-non-square
matrix(QQ, 2, 3, range(6)).det()

#@ det mat-det-symbolic-free-poly
R.<x> = QQ[]
matrix(R, 2, [x, 1, 1, x]).det()

#@ det mat-det-rdf
matrix(RDF, 2, [1.5, 2, -1, 4]).det()

#@ rank mat-rank-qq
matrix(QQ, 3, [1, 2, 3, 2, 4, 6, 1, 0, 1]).rank()

#@ rank mat-rank-gf
matrix(GF(2), 3, [1, 1, 0, 0, 1, 1, 1, 0, 1]).rank()

#@ rank mat-rank-zz-zero
zero_matrix(ZZ, 3).rank()

#@ rank mat-nullity
matrix(QQ, 3, 4, [1, 2, 0, 1, 0, 0, 1, 1, 1, 2, 1, 2]).right_nullity()

#@ echelon mat-echelon-qq
matrix(QQ, 3, [2, 4, 1, 1, 2, 3, 0, 0, 5]).echelon_form()

#@ echelon mat-echelon-zz-hermite
matrix(ZZ, 2, [4, 6, 2, 8]).echelon_form()

#@ echelon mat-rref
matrix(QQ, 3, 4, [1, 2, -1, 3, 2, 4, 1, 0, 0, 0, 3, -6]).rref()

#@ echelon mat-echelon-gf
matrix(GF(3), 3, [1, 2, 0, 2, 1, 1, 0, 0, 2]).echelon_form()

#@ echelon mat-pivots
matrix(QQ, 3, 4, [1, 2, 0, 1, 2, 4, 1, 3, 0, 0, 1, 1]).pivots()

#@ echelon mat-echelon-rdf
matrix(RDF, 2, [2.0, 1.0, 4.0, 3.0]).echelon_form()

#@ inverse mat-inverse-qq
matrix(QQ, 2, [3, 1, 5, 2]).inverse()

#@ inverse mat-inverse-zz-to-qq
A = matrix(ZZ, 2, [2, 1, 1, 1])
B = matrix(ZZ, 2, [2, 0, 0, 1])
(A.inverse().parent(), B.inverse())

#@ inverse mat-inverse-tilde
~matrix(QQ, 3, [1, 0, 2, 0, 1, 0, 1, 1, 1])

#@ inverse mat-inverse-singular
matrix(QQ, 2, [1, 2, 2, 4]).inverse()

#@ inverse mat-inverse-gf
matrix(GF(7), 2, [3, 1, 4, 2]).inverse()

#@ inverse mat-is-invertible
(matrix(ZZ, 2, [2, 1, 1, 1]).is_invertible(), matrix(ZZ, 2, [2, 0, 0, 1]).is_invertible())

#@ solve mat-solve-right-qq
A = matrix(QQ, 2, [1, 2, 3, 4])
A.solve_right(vector(QQ, [5, 6]))

#@ solve mat-solve-right-matrix
A = matrix(QQ, 2, [2, 1, 1, 3])
A.solve_right(matrix(QQ, 2, [1, 0, 0, 1]))

#@ solve mat-solve-right-3x3
A = matrix(QQ, 3, [1, 1, 1, 0, 2, 5, 2, 5, -1])
A.solve_right(vector(QQ, [6, -4, 27]))

#@ solve mat-solve-left
A = matrix(QQ, 2, [1, 2, 3, 4])
A.solve_left(vector(QQ, [1, 1]))

#@ solve mat-solve-inconsistent
A = matrix(QQ, 2, [1, 1, 2, 2])
A.solve_right(vector(QQ, [1, 3]))

#@ solve mat-solve-underdetermined
A = matrix(QQ, 1, 3, [1, 2, 3])
A.solve_right(vector(QQ, [6]))

#@ solve mat-solve-gf
A = matrix(GF(5), 2, [1, 2, 3, 4])
A.solve_right(vector(GF(5), [1, 1]))

#@ solve mat-solve-zz-needs-rational
A = matrix(ZZ, 2, [2, 0, 0, 2])
A.solve_right(vector(ZZ, [1, 1]))

#@ kernel mat-right-kernel-qq
matrix(QQ, 2, 3, [1, 2, 3, 2, 4, 6]).right_kernel()

#@ kernel mat-kernel-is-left
matrix(QQ, 3, 2, [1, 2, 2, 4, 0, 1]).kernel()

#@ kernel mat-right-kernel-matrix
matrix(QQ, 2, 4, [1, 0, 2, -1, 0, 1, 1, 1]).right_kernel_matrix()

#@ kernel mat-kernel-zz
matrix(ZZ, 2, 3, [2, 4, 6, 1, 1, 1]).right_kernel()

#@ kernel mat-kernel-gf
matrix(GF(2), 2, 3, [1, 1, 0, 0, 1, 1]).right_kernel().basis()

#@ kernel mat-image-column-space
matrix(QQ, 3, [1, 2, 3, 2, 4, 6, 0, 1, 1]).column_space()

#@ charpoly mat-charpoly-qq
matrix(QQ, 3, [1, 2, 3, 4, 5, 6, 7, 8, 10]).charpoly()

#@ charpoly mat-charpoly-var
matrix(ZZ, 2, [0, 1, -1, 0]).charpoly('t')

#@ charpoly mat-charpoly-gf
matrix(GF(3), 3, [1, 1, 0, 0, 1, 1, 2, 0, 1]).charpoly()

#@ charpoly mat-minpoly
matrix(QQ, 3, [2, 0, 0, 0, 2, 0, 0, 0, 3]).minpoly()

#@ charpoly mat-charpoly-factor
matrix(QQ, 3, [2, 1, 0, 0, 2, 0, 0, 0, -1]).charpoly().factor()

#@ eigen mat-eigenvalues-qq-rational
matrix(QQ, 2, [2, 1, 1, 2]).eigenvalues()

#@ eigen mat-eigenvalues-irrational
matrix(QQ, 2, [1, 1, 1, 0]).eigenvalues()

#@ eigen mat-eigenvalues-complex
matrix(QQ, 2, [0, -1, 1, 0]).eigenvalues()

#@ eigen mat-eigenvectors-right
matrix(QQ, 2, [4, 1, 2, 3]).eigenvectors_right()

#@ eigen mat-eigenvalues-repeated
matrix(QQ, 3, [1, 1, 0, 0, 1, 0, 0, 0, 2]).eigenvalues()

#@ eigen mat-eigenvalues-qqbar
matrix(QQbar, 2, [1, 2, 3, 4]).eigenvalues()

#@ eigen mat-eigenvalues-rdf-sorted
sorted(matrix(RDF, 2, [2.0, 0.0, 0.0, -1.0]).eigenvalues())

#@ eigen mat-is-diagonalizable
(matrix(QQ, 2, [1, 1, 0, 1]).is_diagonalizable(), matrix(QQ, 2, [1, 0, 0, 2]).is_diagonalizable())

#@ eigen mat-jordan-form
matrix(QQ, 3, [2, 1, 0, 0, 2, 0, 0, 0, 3]).jordan_form()

#@ eigen mat-eigenspaces-right
matrix(QQ, 2, [1, 0, 0, 1]).eigenspaces_right()

#@ change-ring mat-change-ring-gf
matrix(ZZ, 2, [7, 8, 9, 10]).change_ring(GF(3))

#@ change-ring mat-change-ring-qq-to-zz-fails
matrix(QQ, 2, [1/2, 0, 0, 1]).change_ring(ZZ)

#@ change-ring mat-change-ring-rdf
matrix(QQ, 2, [1/4, 1/2, 3/4, 1]).change_ring(RDF)

#@ change-ring mat-coerce-sum
(matrix(ZZ, 2, [1, 2, 3, 4]) + matrix(QQ, 2, [1/2, 0, 0, 1/2])).parent()

#@ properties mat-is-symmetric
(matrix(QQ, 2, [1, 2, 2, 1]).is_symmetric(), matrix(QQ, 2, [1, 2, 3, 1]).is_symmetric())

#@ properties mat-is-square
(matrix(QQ, 2, 3, range(6)).is_square(), identity_matrix(QQ, 4).is_square())

#@ properties mat-is-zero
(zero_matrix(QQ, 2).is_zero(), identity_matrix(QQ, 2).is_zero())

#@ decomposition mat-lu-qq
P, L, U = matrix(QQ, 2, [0, 1, 2, 3]).LU()
(P, L, U)

#@ decomposition mat-smith-form
matrix(ZZ, 2, [2, 4, 6, 8]).smith_form()[0]

#@ decomposition mat-elementary-divisors
matrix(ZZ, 3, [2, 0, 0, 0, 4, 0, 0, 0, 6]).elementary_divisors()

#@ decomposition mat-hermite-form
matrix(ZZ, 2, 3, [3, 6, 9, 2, 5, 7]).hermite_form()

#@ gf-matrix mat-gf-det-inverse
A = matrix(GF(7), 3, [1, 2, 3, 4, 5, 6, 0, 1, 1])
(A.det(), A.inverse())

#@ gf-matrix mat-gf-solve
A = matrix(GF(5), 3, [1, 1, 1, 1, 2, 3, 1, 4, 4])
A.solve_right(vector(GF(5), [1, 0, 2]))

#@ gf-matrix mat-gf-rank-echelon
A = matrix(GF(2), 3, 4, [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1])
(A.rank(), A.echelon_form())

#@ gf-matrix mat-gf-charpoly-factor
matrix(GF(5), 3, [0, 1, 0, 0, 0, 1, 1, 1, 0]).charpoly().factor()

#@ gf-matrix mat-gf-power
matrix(GF(3), 2, [1, 1, 0, 1])^10

#@ gf-matrix mat-gf-kernel
matrix(GF(3), 2, 3, [1, 2, 0, 0, 1, 1]).right_kernel()

#@ arithmetic mat-hadamard-elementwise
A = matrix(ZZ, 2, [1, 2, 3, 4])
A.elementwise_product(A)

#@ arithmetic mat-commutator
A = matrix(QQ, 2, [1, 2, 3, 4])
B = matrix(QQ, 2, [0, 1, 1, 0])
A*B - B*A

#@ arithmetic mat-scalar-add
matrix(QQ, 2, [1, 2, 3, 4]) + 5

#@ arithmetic mat-negation
-matrix(ZZ, 2, [1, -2, 3, 0])

#@ arithmetic mat-kronecker
matrix(ZZ, 2, [1, 2, 3, 4]).tensor_product(matrix(ZZ, 2, [0, 1, 1, 0]))

#@ arithmetic mat-augment-stack
A = matrix(QQ, 2, [1, 2, 3, 4])
(A.augment(vector(QQ, [5, 6])), A.stack(vector(QQ, [7, 8])))

#@ arithmetic mat-columns-rows
A = matrix(ZZ, 2, 3, range(6))
(A.rows(), A.columns())

#@ arithmetic mat-apply-map
matrix(ZZ, 2, [1, 2, 3, 4]).apply_map(lambda t: t^2)

#@ arithmetic vec-arith
u = vector(QQ, [1, 2, 3])
(2*u, u + u, u - vector(QQ, [1, 1, 1]), u * u)

#@ arithmetic vec-pairwise-product
vector(ZZ, [1, 2, 3]).pairwise_product(vector(ZZ, [4, 5, 6]))

#@ det mat-det-zz-4x4
matrix(ZZ, 4, [2, 1, 0, 0, 1, 2, 1, 0, 0, 1, 2, 1, 0, 0, 1, 2]).det()

#@ det mat-det-identity-large
identity_matrix(QQ, 12).det()

#@ det mat-adjugate
matrix(QQ, 2, [1, 2, 3, 4]).adjugate()

#@ det mat-minors
matrix(ZZ, 3, [1, 2, 3, 4, 5, 6, 7, 8, 10]).minors(2)

#@ rank mat-rank-rectangular
matrix(QQ, 2, 4, [1, 2, 3, 4, 2, 4, 6, 8]).rank()

#@ rank mat-nullity-left
matrix(QQ, 3, 2, [1, 2, 2, 4, 3, 6]).left_nullity()

#@ echelon mat-echelon-rational-entries
matrix(QQ, 2, [1/2, 1/3, 1/4, 1/5]).echelon_form()

#@ echelon mat-rref-zero-rows
matrix(QQ, 3, [0, 0, 0, 1, 2, 3, 2, 4, 6]).rref()

#@ inverse mat-inverse-3x3-qq
matrix(QQ, 3, [2, 0, 1, 1, 1, 0, 0, 3, 1]).inverse()

#@ inverse mat-inverse-check
A = matrix(QQ, 3, [2, 0, 1, 1, 1, 0, 0, 3, 1])
A * ~A == 1

#@ solve mat-solve-many-rhs
A = matrix(QQ, 2, [1, 1, 1, -1])
A.solve_right(matrix(QQ, 2, 3, [2, 3, 4, 0, 1, 2]))

#@ solve mat-solve-zz-integral
matrix(ZZ, 2, [1, 1, 0, 1]).solve_right(vector(ZZ, [3, 1]))

#@ kernel mat-kernel-basis-matrix
matrix(QQ, 3, [1, 2, 3, 4, 5, 6, 7, 8, 9]).right_kernel().basis_matrix()

#@ kernel mat-kernel-dimension
matrix(QQ, 2, 5, range(10)).right_kernel().dimension()

#@ kernel mat-image-dimension
matrix(QQ, 3, [1, 2, 3, 4, 5, 6, 7, 8, 9]).image().dimension()

#@ charpoly mat-charpoly-companion
companion_matrix([1, 0, 2, 1], format='right')

#@ charpoly mat-trace-power
(matrix(QQ, 2, [1, 1, 1, 0])^5).trace()

#@ eigen mat-eigenvalues-symmetric
matrix(QQ, 2, [2, 1, 1, 2]).eigenvalues()

#@ eigen mat-eigenvectors-left
matrix(QQ, 2, [2, 0, 1, 3]).eigenvectors_left()

#@ eigen mat-eigenvalues-rdf-symmetric
sorted(matrix(RDF, 2, [2, 1, 1, 2]).eigenvalues())

#@ eigen mat-diagonalization
D, P = matrix(QQ, 2, [2, 1, 1, 2]).diagonalization()
(D, P)

#@ properties mat-is-diagonal-triangular
A = matrix(QQ, 2, [1, 0, 0, 2])
(A.is_diagonal(), matrix(QQ, 2, [1, 2, 0, 3]).is_triangular())

#@ properties mat-is-one-is-scalar
(identity_matrix(QQ, 3).is_one(), (2*identity_matrix(QQ, 2)).is_scalar(2))

#@ properties mat-is-skew-symmetric
matrix(QQ, 2, [0, 1, -1, 0]).is_skew_symmetric()

#@ decomposition mat-cholesky-qq
matrix(QQ, 2, [4, 2, 2, 3]).cholesky()

#@ decomposition mat-qr-rdf
Q, R = matrix(RDF, 2, [3, 0, 4, 5]).QR()
(Q.nrows(), R.ncols())

#@ norms mat-norm-frobenius
matrix(QQ, 2, [3, 0, 0, 4]).norm('frob')

#@ norms vec-norms
v = vector(QQ, [3, -4])
(v.norm(), v.norm(1), v.norm(Infinity))
