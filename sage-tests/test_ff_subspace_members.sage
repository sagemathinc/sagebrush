# Elements and subspaces of a proper subspace of F^n: only vectors in it.
def show(name, f):
    try:
        r = repr(f())
    except (TypeError, ArithmeticError) as e:
        r = type(e).__name__ + ": " + str(e)
    print(name, r.replace("\n", " | "))

for F in (GF(2), GF(5), GF(4, 'a'), GF(9, 'b')):
    V = VectorSpace(F, 4)
    W = V.subspace([V([1, 1, 0, 0]), V([0, 0, 1, 1])])
    Z = V.subspace([])
    print(F)
    show("in", lambda: W([1, 1, 1, 1]))
    show("in, over ZZ", lambda: W(vector(ZZ, [1, 1, 0, 0])))
    show("in, parent", lambda: W([1, 1, 1, 1]).parent() == W)
    show("out", lambda: W([1, 0, 0, 0]))
    show("out, a vector", lambda: W(V([1, 1, 1, 0])))
    show("zero", lambda: (W(0), W(), Z([0, 0, 0, 0])))
    show("out of the zero space", lambda: Z([0, 0, 0, 1]))
    show("subspace", lambda: W.subspace([V([1, 1, 1, 1])]))
    show("subspace, no generators", lambda: W.subspace([]))
    show("subspace, a generator outside", lambda: W.subspace([V([1, 1, 0, 0]), V([0, 1, 0, 0])]))
    show("subspace, a list outside", lambda: W.subspace([[0, 1, 0, 0]]))
    show("span, a generator outside", lambda: W.span([V([0, 1, 0, 0])]))
    show("the whole space", lambda: V.subspace(V.basis())([1, 0, 1, 0]))
    # random elements stay inside, belong to W and reach all of it
    seen = [W.random_element() for _ in range(1500)]
    show("random", lambda: (all(w in W for w in seen), seen[0].parent() == W, len(set(tuple(w) for w in seen)) == W.cardinality()))
    show("random, the zero space", lambda: Z.random_element())
A = matrix(GF(7), [[1, 2, 3, 4, 5], [0, 1, 1, 0, 6]])
K = A.right_kernel()
L = A.transpose().left_kernel()
print(all((A * K.random_element()).is_zero() for _ in range(100)), all((L.random_element() * A.transpose()).is_zero() for _ in range(100)))
# a large subspace: members, a vector outside, random elements
import copy
for F in (GF(2), GF(101)):
    B = block_matrix(1, 2, [identity_matrix(F, 30), matrix(F, 30, 30, [i*i + 3*j for i in range(30) for j in range(30)])], subdivide=False)
    W = B.row_space()
    w = W.random_element()
    e = B[0] + B[7] + VectorSpace(F, 60).basis()[59]
    show("large", lambda: (W(list(w)) == w, w in W, copy.copy(w).parent() == W, W.subspace([w, B[0], B[1] + B[2]]).dimension() in (2, 3)))
    show("large, a vector outside", lambda: (e in W, W(list(e))))
# inexact fields: the basis is rounded, so nothing is refused
for F in (RDF, CDF, RR, CC, RealField(100), ComplexField(30)):
    W = matrix(F, [[1, 2, 3], [2, 1, 7]]).row_space()
    show(str(F), lambda: (W([1, 2, 3]) == vector(F, [1, 2, 3]), W.subspace([[1, 2, 3]]).dimension(), W([1, 2, 3]).parent() == W))
    # membership: the space's own vectors, and others that the basis gives exactly
    V = VectorSpace(F, 3)
    v = W([1, 2, 3])
    show("own", lambda: (v in v.parent(), v in W, all(b in W for b in W.basis()), V(0) in W))
    show("others", lambda: (V([1, 2, 3]) in W, V([0, 0, 1]) in W, V([1, 0, 0]) in W, V([1, 0, 0]) in V.subspace([])))
    L = VectorSpace(F, 3).subspace([[1, 2, 3]])
    show("too many", lambda: L.subspace([[1, 0, 0], [0, 1, 0]]))
    show("the zero space", lambda: VectorSpace(F, 3).subspace([]).subspace([[1, 0, 0]]))
    if F in (RDF, RR, RealField(100)):
        show("random", lambda: [W(w).parent() == W and w in W for w in [W.random_element() for _ in range(20)]] == [True] * 20)
