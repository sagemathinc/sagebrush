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
