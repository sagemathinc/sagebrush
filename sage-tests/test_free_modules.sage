# Sage 10.10. Tutorial, interactive_shell 070-072.
M = FreeModule(IntegerRing(), 2)
M0, M1 = M.gens()
W = M.submodule([M0 + M1, M0 - 2*M1])
print(M, M.gens())
print(W)
print(W.coordinates(2*M0 - M1))
# Coordinates are rational, membership in the lattice is integral.
print(M0 in W, W.coordinates(M0))
try:
    W(M0)
except TypeError as e:
    print(type(e).__name__, str(e))

N = ZZ^3
a, b, c = N.gens()
L = N.submodule([2*a + b, 3*b, 5*c, 6*b])
print(N.rank(), L.rank(), L.basis_matrix())
print(sum(N.gens()), L == N)
print(L.coordinates(4*a - b + 10*c))
for U in (N.submodule([a+b, 2*b]), N.submodule([])):
    try:
        print(U.coordinates(c))
    except ArithmeticError as e:
        print(type(e).__name__, str(e))

# Tutorial, interactive_shell 077. A user basis need not be echelon.
V = QQ^3; W = V.span_of_basis([V.0, V.1])
print(W)
U = V.span_of_basis([V.1, 2*V.0 + V.1])
print(U.gens(), U.coordinates(V.0), U == W)
print(V.gen(2).base_ring(), matrix(V.0).base_ring())
print(V.span_of_basis([V.2, V.1, 3*V.0]) == V)
try:
    V.span_of_basis([V.0, 2*V.0])
except ValueError as e:
    print(type(e).__name__, str(e))

# Computational Mathematics, ans02 078.
A = matrix(QQ, [[ 2,  -3,   2, -12, 33],
                [ 6,   1,  26, -16, 69],
                [10, -29, -18, -53, 32],
                [ 2,   0,   8, -18, 84]])
K = A.left_kernel()
print(K.0)
print(matrix(K.0).right_kernel())

# ans05 011-017. The implementation class paths in 018-020 are specific to Sage.
E = CombinatorialFreeModule(QQ, [1,2,3])
H = Hom(E,E); H.rename('H')
C = E.category(); print(C)
phi1 = E.module_morphism(on_basis=lambda i: E.term(i), codomain=E)
phi2 = E.module_morphism(on_basis=lambda i: E.term(i),
                         triangular='lower', codomain=E)
phi3 = E.module_morphism(diagonal=lambda i: 1, codomain=E,
                         category=C)
print(phi1.parent() == phi2.parent() == phi3.parent() == H)
print(H, phi2.parent(), E.basis())
v = 2*E.basis()[1] - E.term(3, 1/2)
print(phi1(v), phi2(v), phi3(v))
lower = E.module_morphism(on_basis=lambda i: E.term(i) + E.term(1) if i > 1 else E.term(i),
                          triangular='lower', codomain=E)
diag = E.module_morphism(diagonal=lambda i: i-1, codomain=E, category=C)
print(lower(v), diag(v), diag(v-v))
F = CombinatorialFreeModule(QQ, [1,2])
f = E.module_morphism(on_basis=lambda i: F.term(1, i), codomain=F)
print(f(v), f.parent() == Hom(E,F), f.parent() == H)

# A span uses the ambient space. A subspace checks containment.
U = (QQ^2).span([[1,0]])
for B in ([[0,1]], [[1,1]], [[1,0],[0,1]]):
    S = U.span(B)
    print(S.dimension(), S.basis_matrix().list())
try:
    U.subspace([[0,1]])
except ArithmeticError as e:
    print(type(e).__name__)
U = VectorSpace(QQ,3).subspace([[1,2,0],[0,0,1]])
print(U.span([[0,1,0]]).basis_matrix().list())
for A, outside, inside in (([[1,0]], [[1,0]], [[0,1]]),
                           ([[1,2,0],[2,4,0]], [[0,1,0]], [[0,0,1]])):
    for R in (QQ, ZZ, SR):
        K = matrix(R,A).right_kernel()
        print(R, K.span(outside).basis_matrix().list())
    print(K.span(inside), K.subspace(inside))
    print(K.coordinate_vector(K.basis()[0]))
x = var('x')
K = matrix(SR, [[1,x,0]]).right_kernel()
print(K.subspace([[0,0,x]]).basis_matrix().list(), K.coordinate_vector(K.gen(0)))
try:
    K.subspace([[1,0,0]])
except ArithmeticError as e:
    print(type(e).__name__)

# Copy on addition, including the initial zero of sum().
v = vector([1,2])
for w in (v + 0, 0 + v):
    w[0] = 9
    print(v, w)
M = ZZ^2
L = M.submodule([[2,0]])
print(L.gen(0).parent().rank(), L([2,0]).parent().rank())
U = (QQ^3).span_of_basis([[0,1,0],[1,0,0]])
v = U.gen(0)
print(v.parent().coordinates(v), (v+0).parent().coordinates(v))
print([(w.parent() is U, U.coordinates(w)) for w in (-v, v+v, v-v, 2*v, v/2)])
print((2*L.gen(0)).parent() is L, (L.gen(0)/2).base_ring())
print(0 in M, [2,0] in L, M([2,0]) in L, M([1,0]) in L)
print([1,0] in (QQ^2), [0,1,0] in U, 0 in U, QQ(0) in L)
print(L.coordinates([1/2,0]))
try:
    print(M.coordinates([1/2,0]))
except ArithmeticError as e:
    print(type(e).__name__, str(e))
print(L.span_of_basis([[0,1]]).rank())
print(L.zero(), L(0), 0 in L, L.zero().parent() is L, L.coordinates(0))
for f in (lambda: M.gen(1/2), lambda: L.coordinates([1,0,0])):
    try:
        print(f())
    except TypeError as e:
        print(type(e).__name__, str(e))
for T in (M, QQ^2, L, U):
    a = T.gen(0)
    try:
        a[0] = 9
    except ValueError as e:
        print(type(e).__name__, a, a.is_immutable(), T(0).is_immutable())

E = CombinatorialFreeModule(QQ, [1,2])
z = E.term(1) - E.term(1)
print(bool(z), z == 0, z == QQ(0), bool(E.term(1)))
d = E.module_morphism(diagonal=lambda i: i, codomain=E)
print(d.parent() == Hom(E,E), d(E.term(2)))
H = Hom(E,E)
H.rename('H')
F = CombinatorialFreeModule(QQ, [1,2])
print(H is Hom(F,F), str(Hom(F,F)) == 'H', E is F)
print(E.dimension(), E.base_ring(), len(E.basis()), E.term(1)/2, 0-E.term(1))
