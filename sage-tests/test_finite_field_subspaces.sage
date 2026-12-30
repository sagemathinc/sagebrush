# Vector spaces over finite fields and their subspaces, kernels in a given basis, the shapes and rings of matrices
# (audit B164): one row per call, as Sage 10.10.
def show(label, f):
    try:
        print(label, "|", repr(f()).replace("\n", " / "))
    except Exception as e:
        print(label, "| ERR", type(e).__name__, "|", e)

for F in (GF(2), GF(5), GF(4)):
    V = VectorSpace(F, 3); g = F.multiplicative_generator() if F.degree() == 1 else F.gen()
    spaces = [("V", V), ("0", V.subspace([])), ("L", V.subspace([[1, g, 0]])), ("P", V.subspace([[1, 0, 0], [0, 1, 1]])),
              ("Q", V.subspace([[0, 1, 0], [0, 0, 1]])), ("all", V.subspace([[1, 0, 0], [0, 1, 0], [0, 0, 1]])),
              ("S", V.subspace_with_basis([[g, 0, 0], [g, 1, 1]]))]
    print(F)
    for n, U in spaces:
        show(n, lambda: U)
        show(n + ".basis, gens, dimensions", lambda: (list(U.basis()), U.gens(), U.dimension(), U.rank(), U.ngens(), U.degree(), U.cardinality(), len(U)))
        show(n + ".basis_matrix, echelonized", lambda: (U.basis_matrix(), U.echelonized_basis_matrix(), U.basis_matrix().is_immutable()))
        show(n + ".is_full, is_ambient", lambda: (U.is_full(), U.is_ambient(), U.is_finite()))
        show(n + "(0), zero", lambda: (U(0), U.zero(), U.zero().parent() == U, U.an_element() in U, U.random_element() in U))
        show(n + " elements", lambda: (U[0], U[-1], U[len(U) // 2], U[:3], U.list()[:4]))
        for v in ([1, 0, 0], [0, g, g], [1, g, 0]):
            show("%s(%s)" % (n, v), lambda: (U(v), U(v).parent() == U))
            show("%s in %s" % (v, n), lambda: (v in U, tuple(v) in U, vector(F, v) in U))
            show("%s.coordinates(%s)" % (n, v), lambda: (U.coordinates(v), U.coordinate_vector(v)))
        for m, W in spaces:
            show("%s, %s" % (n, m), lambda: (U == W, U != W, U.is_subspace(W), U <= W, U < W, U >= W, U > W))
            show("%s & %s" % (n, m), lambda: U.intersection(W).echelonized_basis_matrix())
            show("%s + %s" % (n, m), lambda: U + W)
    show("0 in", lambda: (0 in V, 0 in spaces[2][1], 1 in V, None in V, "a" in V, F(0) in V))

K = GF(5); X = K^2; U = X.subspace([[1, 2]])
show("vectors of a subspace", lambda: [(v, v.parent() == U) for v in (U.0, U.0 + U.0, 3*U.0, U.0*3, -U.0, U.0 - U.0)])
show("leaving it", lambda: (U.0 + X([0, 1])).parent())
show("basis vectors are immutable", lambda: U.basis()[0].__setitem__(0, 1))
show("a copy is not", lambda: (lambda v: (v.__setitem__(0, 3), v))(copy(U.0)))
for label, gens in [("cut", [[1, 0], [1, 0, 0]]), ("short", [[1]]), ("scalar", [1]), ("zero", [0]), ("QQ", [vector(QQ, [1/2, 0])]),
                    ("GF(3)", [vector(GF(3), [0, 1])]), ("tuple", [(1, 2)]), ("not a list", 5), ("a space", U), ("a matrix", matrix(K, [[1, 1]]))]:
    show("subspace, " + label, lambda: X.subspace(gens))
show("U.subspace inside", lambda: U.subspace([[2, 4]]))
show("U.subspace outside", lambda: U.subspace([[0, 1]]))
show("U.span outside", lambda: U.span([[0, 1]]))
show("U.subspace_with_basis outside", lambda: U.subspace_with_basis([[1, 0]]))
show("dependent basis", lambda: X.subspace_with_basis([[1, 1], [2, 2]]))
show("U outside", lambda: U([0, 1]))
show("other ambient", lambda: U.intersection(K^3))
show("other ambient sum", lambda: U + K^3)
show("index past the end", lambda: X[25])
show("index 1.5", lambda: X[float(1.5)])
show("index 1/2", lambda: X[1/2])
show("a large space", lambda: (len(identity_matrix(GF(4), 40).row_space()[0]), matrix(GF(1500007), 0, 0).row_space()[0]))

# kernels in the basis asked for
for A in (matrix(K, [[1, 2, 3, 4], [0, 0, 1, 1]]), matrix(GF(2), [[1, 1, 1, 0, 1], [0, 0, 1, 1, 1]]), matrix(GF(7), 0, 2), matrix(GF(7), 2, 0),
          matrix(GF(7), [[1, 0], [0, 1]]), matrix(QQ, [[1/2, 2/3, 3, 5]]), matrix(ZZ, [[2, 4, 7]])):
    for b in ("echelon", "pivot", "LLL", "bad") if A.base_ring() is not ZZ else ("echelon", "pivot", "bad"):
        show("right_kernel_matrix(%r)" % b, lambda: A.right_kernel_matrix(basis=b))
show("left_kernel_matrix", lambda: matrix(GF(7), [[1], [2], [3]]).left_kernel_matrix(basis="pivot"))
show("right_kernel", lambda: matrix(GF(7), [[1, 2, 3]]).right_kernel(basis="pivot"))

# shapes and rings
F = GF(4); a = F.gen()
show("a flat list", lambda: (matrix(F, [1, a]), matrix(K, (1, 2)), matrix(K, range(3)), matrix(K, vector(ZZ, [1, 2])), matrix(vector(K, [1, 2])), matrix(RDF, [1, 2]), matrix(K, (i for i in range(3)))))
show("rows given", lambda: (matrix(K, 2, [1, 2, 3, 4]), matrix(K, 2, (1, 2)), matrix(K, [[1], [2]]), matrix(K, []).dimensions()))
show("no rows", lambda: [M.dimensions() for M in (matrix(F, 0, 1).change_ring(GF(16)), matrix(K, 0, 3).change_ring(QQ), matrix(K, [[1, 2]])[:0, :], matrix(K, [[1, 2]])[:0, 1], matrix(K, [[1, 2]])[:0, :1], matrix(K, 0, 3).lift(), matrix(K, 3, 0).change_ring(QQ))])
show("stack", lambda: matrix(GF(2), [[1]]).stack(vector(F, [a])))
show("stack ZZ", lambda: matrix(K, [[1]]).stack(vector(ZZ, [8])))
for M, v in [(matrix(GF(2), [[1]]), vector(GF(3), [1])), (matrix(K, [[1, 2]]), vector(K, [1]))]:
    try:
        print(M.stack(v))
    except TypeError:
        print("no stack: TypeError")
show("row_space(base_ring)", lambda: matrix(F, [[1, 1]]).row_space(base_ring=GF(2)))
def echelonized(A):
    r = A.echelonize()
    return r, A
show("echelonize", lambda: echelonized(matrix(K, [[2, 4], [1, 3]])))
show("echelon_form is immutable", lambda: [A.echelon_form().is_immutable() for A in (matrix(K, [[2]]), matrix(QQ, [[2]]), matrix(ZZ, [[2]]))] + [matrix(ZZ, [[2]]).hermite_form().is_immutable(), matrix(QQ, [[2]]).rref().is_immutable()])
show("changing it", lambda: matrix(QQ, [[1]]).echelon_form().__setitem__((0, 0), 2))

# matrices from rows, truth values, conversions, mutability, indices
K = GF(5); V = K^2; U = V.subspace([[1, 2]]); z = GF(4).gen()
show("matrix from its rows", lambda: (matrix(K, 2, list(identity_matrix(K, 2))), matrix(RDF, 2, list(identity_matrix(RDF, 2))), matrix(K, 2, [vector(ZZ, [1, 2]), (3, 4)]), matrix(K, 2, [range(2), range(2)]), matrix(K, 1, [vector(K, [1, 2])])))
show("too few rows", lambda: matrix(K, 3, list(identity_matrix(K, 2))).dimensions())
show("bool", lambda: (bool(GF(2)^100), bool(VectorSpace(RR, 2)), bool(U)))
show("z2 over GF(2)", lambda: (GF(2)^2).subspace([[z, 1]]))
show("z2 over GF(2), a vector", lambda: (GF(2)^2).span_of_basis([vector([z, 1])]))
show("QQ to GF(5)", lambda: V.subspace([[1/2, 1]]))
show("immutable vectors", lambda: [v.is_immutable() for v in (V.gen(0), V.gens()[1], V.basis()[0], U.basis()[0], U.echelonized_basis()[0], V.echelonized_basis()[0], V.zero(), U.zero(), V.an_element(), V.zero_vector(), V([1, 2]), U([1, 2]), V[3])])
show("unchecked coordinates", lambda: (U.coordinates([1, 0], check=False), U.coordinate_vector([1, 0], check=False), V.subspace_with_basis([[2, 2]]).coordinates([1, 0], check=False), (K^3).subspace_with_basis([[1, 2, 3], [1, 3, 1]]).coordinates([1, 4, 0], check=False), V.coordinates([1, 3], check=False)))
W = (K^3).subspace([[1, 0, 2], [0, 1, 2]])
show("short coefficient lists", lambda: (W.linear_combination_of_basis([2]), W.linear_combination_of_basis([]), W.linear_combination_of_basis([1, 2])))
show("a long one", lambda: W.linear_combination_of_basis([1, 2, 3]))
show("a short one for K^2", lambda: V.linear_combination_of_basis([2]))
show("V[-25]", lambda: V[-25])
show("V[-26]", lambda: V[-26])
show("U[5]", lambda: U[5])
show("U[1:], then U[5]", lambda: (U[1:], U[5]))
show("the list, then the index past it", lambda: (len((GF(3)^2).list()), (GF(3)^2)[9]))
show("GF(4) and GF(16)", lambda: (vector([z]) + vector([GF(16).gen()]), matrix(GF(4), [[1]]) == matrix(GF(16), [[1]])))
