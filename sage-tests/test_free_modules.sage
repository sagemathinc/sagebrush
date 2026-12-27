# Check the first SR conversion before constructing any symbolic kernels.
print(vector(SR, [1,2]) in (ZZ^2).span([[1,2]]), vector(SR, [1,2]) in (ZZ^2))

early = (QQ^2).span_of_basis([[2,0]])
symbolic_unit = vector(SR, [1,0])
before_kernel = symbolic_unit in early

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
U = (QQ^2).span_of_basis([[1,0]])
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

# Copy on addition, including the initial zero of sum().
v = (ZZ^2)([1,2])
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
print([1,0] in M, [0,1,0] in U, 0 in U, QQ(0) in L)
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
for T in (M, L, U):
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

# Existing vector, matrix and kernel paths.
v = vector(QQ, [])
print(matrix(v).dimensions(), matrix(v).base_ring(), matrix(v, sparse=True).base_ring())
print([vector(R, [1,2]) in (QQ^2) for R in (RR, RDF)])
v = vector(RR, [1,2])
print(v in (QQ^2).span([[1,2]]), [v in matrix(R, [[2,-1]]).right_kernel() for R in (QQ, ZZ)])
for R in (QQ, ZZ, SR):
    K = matrix(R, [[1,0,0]]).right_kernel()
    for w in (vector([0,1]), vector([0,1,1,1])):
        try:
            print(K.coordinate_vector(w))
        except ArithmeticError as e:
            print(type(e).__name__)

# In-place arithmetic rebinds and preserves the parent.
v = L([2,0])
old = v
v += v
print(old, v, v.parent() is L)
v *= 3
v -= old
print(v, v.parent() is L, v * old)
for R in (ZZ, QQ):
    P = R^2
    U = P.span_of_basis([[0,1],[1,0]])
    a = U.gen(0)
    print((a+P.zero()).parent().coordinates(a), (a-P.zero()).parent() is U, P == U, U == P)
    w = U([0,1])
    w += a
    print(w, w.parent() is U, U.coordinates(w))

# Assignment converts entries but does not change the vector's parent.
v = L([2,0])
try:
    v[0] = 1/2
except TypeError as e:
    print(type(e).__name__, v, v.base_ring())
v[1] = 1
print(v in L, vector(ZZ, list(v)) in L)
try:
    v[:] = [1]
except IndexError as e:
    print(type(e).__name__, v)
w = U([0,1])
w[0] = 1/2
print(w, w.base_ring())
for T in (M, L, U):
    a = T.gen(0)
    print(T(a) is a, T(a).is_immutable(), T.zero().is_immutable(), T(0).is_immutable())
    print(T.basis() is T.basis(), T.basis()[0] is a, T.gens()[0] is a)
print(M is FreeModule(ZZ,2), M.zero() is M.zero(), L.gen(0) is L.gen(0))
print(vector(GF(5), [2,0]) in L, vector(GF(5), [1,0]) in L)

# Canonical elements and defining data of morphisms.
print(E.basis() == E.basis(), E.basis() is E.basis(), E.basis()[1] is E.basis()[1], E.zero() is E.zero())
f = E.module_morphism(on_basis=E.term, codomain=E)
g = E.module_morphism(on_basis=E.term, codomain=E)
h = E.module_morphism(on_basis=E.term, codomain=E, triangular='lower')
print(f == g, f == h, f == E.module_morphism(on_basis=lambda i: E.term(i), codomain=E))
d = lambda i: i
print(E.module_morphism(diagonal=d, codomain=E) == E.module_morphism(diagonal=d, codomain=E))

print(M(), M.gen(0)-0, 0-M.gen(0))
try:
    print(M.subspace([[1,0]]).rank())
except AttributeError as e:
    print(type(e).__name__)
print(repr(CombinatorialFreeModule(QQ, [(1,2)]).term((1,2))))
print(E.term(1) in E, E.term(3))

# Integer module elements in a symbolic kernel.
K = matrix(SR, [[1,0,0]]).right_kernel()
print((ZZ^3)([0,1,0]) in K, (ZZ^3).gen(1) in K)
T = (ZZ^3).span_of_basis([[0,1,0],[1,0,0]])
print(T.gen(0) in K, T.gen(1) in K)
print((ZZ^3).span_of_basis([[0,1,0]]).gen(0) in K)

# Forward and reflected products, including a vector returned by QQ^2.
M = ZZ^2; V = QQ^2
L = M.span([[2,0]]); a = L.gen(0)
U = V.span_of_basis([[2,0]]); W = V.span([[1,0]])
v = V.gen(0)
for x in (vector([3,5]), M([3,5]), V([3,5]), U.gen(0)):
    print([x*y for y in (vector([1,2]), M([1,2]), V.gen(1), a)])
    print([y*x for y in (vector([1,2]), M([1,2]), V.gen(1), a)])
print(vector(QQ,[1/3,2])*a, a*vector(QQ,[1/3,2]), 3*a, a*3)
print(vector(GF(5),[3,5])*a, a*vector(GF(5),[3,5]))
try:
    print(vector([1])*a)
except TypeError as e:
    print(type(e).__name__)

# A sum uses the generated lattice, including its index and ordered basis.
for B in ([[4,0]], [[0,1]], [[1,1]], [[3,0]]):
    b = M.span(B).gen(0)
    for s in (a+b, b+a, a-b):
        P = s.parent()
        print(s, P.rank(), P.coordinates(s), M.gen(0) in P)
T = M.span_of_basis([[0,1],[2,0]])
s = T.gen(0) + a
print(s.parent().coordinates(s))
s = U.gen(0) + V.span([[0,1]]).gen(0)
print(s.parent().coordinates(s))
print(W == U, U == W, W != U, U != W)
P = vector([1,2]).parent()
print(P == M, M == P, P == L, L == P)
for s in (U.gen(0)+W.gen(0), W.gen(0)+U.gen(0)):
    print(s.parent().coordinates(s))

# Copies in the ambient module retain the entry ring.
for w in (M.gen(0)[:], vector([0,1])+M.gen(0), M.gen(0)+vector([0,1])):
    try:
        w[0] = 1/2
    except TypeError as e:
        print(type(e).__name__, w)

# A symbolic kernel generator has its own source subspace.
k = matrix(SR, [[0,1]]).right_kernel().gen(0)
h = matrix(SR, [[1,0]]).right_kernel().gen(0)
print(k in U, h in U, k in W, h in W)
print(k in M, k in V, k in L, 2*k in L)
print(k in M.span([[1,0]]), h in M.span([[1,0]]))

# Mapping keys are never the coordinates of a generator.
D = {0:5, 1:7}
for f in (lambda: M(D), lambda: M.submodule([D]).basis_matrix(),
          lambda: L.span([D]), lambda: V(D), lambda: V.span_of_basis([D]),
          lambda: V.span([D]), lambda: U(D)):
    try:
        print(f())
    except TypeError as e:
        print(type(e).__name__)

# Integral rational generators over ZZ and fractional generators over QQ.
print(M.span([[QQ(2),0]]).basis_matrix().list())
print(M.submodule([[QQ(2),0]]).basis_matrix().list())
try:
    print(L.submodule([[1,0]]))
except ArithmeticError as e:
    print(type(e).__name__)
print(V.span([[1/2,0],[1/3,0]]).basis_matrix().list())
print(V.span_of_basis([[1/2,0]]).coordinates([1,0]))
print(M.span([[2,0]]).coordinates([1,0]))

# An explicit ring or shape overrides the module vector's default row.
print(matrix(v, ring=ZZ).base_ring(), matrix(v, nrows=2).dimensions())
print(matrix(v, ncols=1).dimensions(), matrix(v, nrows=2, ring=ZZ).base_ring())
for f in (lambda: matrix(v,nrows=3), lambda: matrix(v,nrows=2,ncols=2),
          lambda: matrix(U([1/2,0]), ring=ZZ)):
    try:
        print(f())
    except (ValueError, TypeError) as e:
        print(type(e).__name__)

E = CombinatorialFreeModule(QQ, [1,2])
print(E.term(1,coeff=None), E.term(1,0))
d = E.module_morphism(diagonal=lambda i: None, codomain=E)
print(d(E.term(1)), d(2*E.term(2)))
try:
    print(E.module_morphism(E.term,E)(E.term(1)))
except ValueError as e:
    print(type(e).__name__)
f = E.module_morphism(E.term, codomain=E)
print(f(E.term(1)), f in Hom(E,E), f in Hom(E,CombinatorialFreeModule(QQ,[1])))
print(CombinatorialFreeModule(QQ, 'ab').dimension())

# Entries alone do not decide conversion out of a symbolic kernel.
k = matrix(SR, [[0,0,1]]).right_kernel().gen(0)
for R in (ZZ, QQ):
    P = R^3
    for B in ([[1,0,0]], [[1,0,0],[0,1,0]], [[1,0,0],[0,0,1]]):
        print(k in P.span(B), k in P.span_of_basis(B))
print(V == V.span([[1,0],[0,1]]), V.span([[1,0],[0,1]]) == V)
print(vector(D), vector(ZZ,{1:8}), vector(GF(5),D), D in V)
print(M.submodule([0]).rank(), M.submodule(L).basis_matrix(), V.span_of_basis(U).basis_matrix())
A = PowerSeriesRing(QQ, 't')
w = vector(A,[1,A.gen()])
print(w*vector([2,3]), vector([2,3])*w, w*M([2,3]), M([2,3])*w)

z = (ZZ^0).zero()
print(matrix(z).dimensions(), matrix(z,ncols=2).dimensions(), matrix(z,ring=QQ).base_ring())

# The initial conversion decision is cached separately for each span.
print(before_kernel, symbolic_unit in early, symbolic_unit in U, symbolic_unit in W)
print(symbolic_unit in M.span([[1,0]]), symbolic_unit in L)

# Integer kernels of rank 0: no rows, and independent rows.
for M in (matrix(ZZ, 0, 3), matrix(QQ, 0, 3), matrix(ZZ, [[1, 2], [3, 4]]), matrix(QQ, [[1/2, 0], [0, 1/3]])):
    K = M.integer_kernel()
    print(K, list(K.basis()), K.base_ring())
for M in (FreeModule(ZZ,2), VectorSpace(QQ,2), FreeModule(ZZ,3).submodule([[1,2,3],[0,2,1]]), FreeModule(ZZ,0)):
    for v in (M.zero(), 0*M.zero()) + tuple(0*g for g in M.gens()) + tuple(M.gens()):
        n = len(v)
        A = matrix(v)
        print("zero vector", v, A.dimensions(), A.list(), A.base_ring())
        for kw in ({'ncols':1}, {'nrows':n}, {'nrows':1}, {'ncols':n}) if n else ():
            B = matrix(v, **kw)
            print("zero vector", kw, B.dimensions(), B.list(), B.base_ring())
        print("zero vector", matrix([v, v]).dimensions(), matrix(QQ, [v]).dimensions(), bool(v), v == 0, block_matrix([[A],[A]], subdivide=False).dimensions() if n else None)
# equal spaces have equal hashes, whichever way they were made; a symbolic vector and the zero subspace
A = matrix(QQ, [[1, 2], [2, 4]]); K = A.right_kernel(); E = A.eigenspaces_right()[1][1]; U = (QQ^2).span_of_basis([[4, -2]])
W = (QQ^2).span_of_basis([[1, 1], [1, -1]]); Z = FreeModule(ZZ, 2); L = Z.span([[1, 0], [0, 1]]); P = vector([1, 2]).parent()
print(U == K, K == U, U == E, E == U, W == QQ^2, QQ^2 == W, L == Z, Z == P, Z.span([[2, -1]]) == matrix(ZZ, [[1, 2]]).right_kernel())
print(len({A.right_kernel(), (QQ^2).subspace([[2, -1]])}), len({Z, FreeModule(ZZ, 2)}), len({Z.span([[2, 0]]), Z.span([[2, 0], [4, 0]])}))
O = (QQ^2).subspace([]); x = SR.var("x")
print(vector([x, 1]) in O, vector(SR, [0, 0]) in O, vector([x - x, 0]) in O, vector(SR, [0, 0, 0]) in O)
g = matrix(QQ, [[1,-1]]).right_kernel().gen(0)
for a in (lambda: [1,2] + g, lambda: sum([g], []), lambda: [1,2] + matrix(ZZ, [[1,-1]]).right_kernel().gen(0), lambda: [1,2] + matrix(QQ, [[1,2]]).row_space().gen(0)):
    try: print(a())
    except TypeError: print('TypeError')
print(sum([g, g]), 0 + g, vector(QQ, [1,2]) + g, (1,2) + (3,))
# Sage keeps the real, p-adic or other coefficient (1.41421356237310*B[1]); ours stay in QQ and refuse it
e = CombinatorialFreeModule(QQ, [1,2]).term(1)
print(e/1.5, 2*e, 1/2*e, e*int(3), e*True)
for a in (lambda: '3'*e,):
    try: print(a())
    except TypeError: print('TypeError')
