# A multiple of a vector of a subspace stays in it when the base ring does; another ring's goes to the ambient space.
K.<a> = QuadraticField(2)
def show(*fs):
    print([(w, w.parent().dimension(), w.base_ring() is K) for w in (f() for f in fs)])
for v in (matrix(QQ, [[1, 2]]).row_space().basis()[0], matrix(K, [[1, a]]).row_space().basis()[0]):
    show(lambda: 2*v, lambda: v*2, lambda: (1/2)*v, lambda: v*(1/2), lambda: v/2, lambda: -v, lambda: v + v, lambda: v - v)
    show(lambda: a*v, lambda: v*a, lambda: v/a, lambda: v + vector([1, 2]), lambda: vector([a, 1]) + v)
v = matrix(GF(5), [[1, 2]]).row_space().basis()[0]; b = GF(25, 'b').gen()
show(lambda: 2*v, lambda: v*2, lambda: b*v, lambda: v*b)
print((2*v).parent() == v.parent())

# The vectors a space over a field hands out are immutable.
for V in (GF(5)^2, RR^2, matrix(GF(5), [[1, 2]]).row_space(), matrix(K, [[1, a]]).row_space()):
    print([u.is_immutable() for u in (V.gen(0), V.basis()[0], V.zero())])
    u = V.gen(0)
    try: u[0] = 3
    except ValueError as e: print('ValueError')
    print(V.gen(0) == V.basis()[0], len({V.gen(0), V.basis()[0]}))
# a list of another length: Sage's message depends on the field
for B in (GF(7), GF(2147483629), GF(2147483647), GF(2147483659), GF(9, 'a'), Zmod(6), Zmod(2^31 - 2), Zmod(2^31)):
    V = B^3
    for S in ((V, V.subspace([[1, 1, 0]])) if B.is_field() else (V,)):
        for X in ([1], (1, 2), [1, 2, 3, 4], vector(QQ, [1, 2])):
            try: S(X)
            except TypeError as e: print(B, S is V, len(X), e)
# v + 0 is a new mutable vector (changing it leaves v as it was); sum([v]) is v itself
R.<x> = QQ[]
for v in (vector([1, 2]), vector(QQ, [1, 1/2]), vector(GF(7), [1, 2]), vector(GF(9, 'b'), [1, 2]), vector(RDF, [1, 2]), vector(SR, [1, x]), vector(R, [x, 2]), vector(Zmod(6), [1, 2]), vector(K, [1, a]),
          matrix(QQ, [[1, 2]]).row_space().basis()[0], matrix(GF(7), [[1, 2]]).row_space().basis()[0], (GF(7)^2).basis()[0]):
    old = str(v)
    for w in (v + 0, 0 + v, sum([v], 0)):
        same = w == v, str(w.parent()) == str(v.parent()), w.is_mutable()
        w[1] = 0; print(same, w, str(v) == old)
    print([f([v]) is v for f in (sum, add)], sum(u for u in [v]) is v, sum([v, v]) == 2*v, sum([v, v]).is_mutable())
print(sum([]), sum(()), sum(i for i in range(5)), sum(i for i in []), add([1/2, 3]), sum([[1], [2]], []))
# a vector of a basis is no element of a finite field: only a vector over the prime field converts, by its coordinates
F = GF(4, 'c')
M = matrix([[1, 1]])
for S in (M.row_space(), M.right_kernel(), M.change_ring(QQ).row_space(), M.change_ring(QQ).right_kernel(), QQ^2, matrix(K, [[1, 1]]).row_space(), matrix(SR, [[1, 1]]).right_kernel(), matrix(GF(7), [[1, 1]]).row_space(), GF(7)^2,
          matrix(GF(2), [[1, 1]]).row_space(), matrix(GF(2), [[1, 1]]).right_kernel(), GF(2)^2, identity_matrix(GF(2), 2).row_space()):
    v = S.basis()[0]; r = [v in GF(25, 'd'), v in GF(2)] + ([v in F] if v.base_ring() is not GF(2) else [])
    for G in (F, GF(25, 'd'), GF(2)):
        try: r.append(G(v))
        except TypeError: r.append('TypeError')
    print(r)
print(F(vector(GF(2), [1, 1])))
import operator
# v += w, v -= w and v *= c make a new vector: another name of the old one keeps its value
for v in (vector([1, 2]), vector(QQ, [1, 1/2]), vector(SR, [1, x]), vector(R, [x, 2]), vector(RDF, [1, 2]), vector(K, [1, a]), matrix(QQ, [[1, 2]]).row_space().basis()[0], (QQ^2).basis()[0]):
    old = str(v)
    w = v; w += v; r = [w]
    w = v; w -= v; r.append(w)
    w = v; w *= 3; r.append(w)
    w = v; w *= v; r.append(w)
    w = v; w += 0; r.append(w is v)
    w = v; w /= 1; r.append(w)
    print(r, str(v) == old)
u = vector([1, 2])
for g in (lambda: operator.iadd(u, [3]), lambda: operator.iadd(u, vector([1, 2, 3])), lambda: operator.iadd(u, 1)):
    try: print(g())
    except (TypeError, ArithmeticError): print(u)
# a combination of combinations stays in the subspace
for N in (matrix(ZZ, [[1, 2, 3]]), matrix(QQ, [[1, 2, 3]]), matrix(GF(7), [[1, 2, 3]]), matrix(K, [[1, a, 3]])):
    u, v = N.right_kernel().basis()
    print([w.parent().dimension() for w in (2*u, u + v, 2*u - v, v - 2*u, (u + v) + v, -(u - v)*2, (2*u + 0) - v, 2*u + vector([1, 2, 3]))])
# a Sequence keeps the elements of one space as they are
for A in (QQ, GF(7), SR, R, R.fraction_field(), K):
    u, v = vector(A, [1, 2]), vector(A, [3, 4]); s = Sequence([u, v])
    print(s, s[1] is v, s.universe() == v.parent(), Sequence([u, v, vector(A, [1, 2, 3])]).universe() == u.parent())
# a vector beside a matrix is no scalar: + and - are refused, the product is a vector
import operator as op; x = SR.var('x')
M = matrix([[1, 2], [3, 4]]); N = matrix(QQ, [[1, 1/2], [3, 4]]); L = matrix(QQ, [[1, 2]]).right_kernel()
for v in (vector([1, 2]), vector(QQ, [1/2, 2]), L.basis()[0], VectorSpace(QQ, 2).gen(1), L(0), vector(QQ, [0, 0]), vector([x, 1])):
    for A in (M, N, matrix(QQ, 1, 2, [1, 2]), matrix([[x, 1], [1, x]])):
        if A.base_ring() is SR and v.parent() == L: continue
        r = []
        for f in (lambda: v + A, lambda: A + v, lambda: v - A, lambda: A - v, lambda: v*A, lambda: A*v, lambda: op.iadd(v, A), lambda: A == v):
            try: r.append(str(f()))
            except (TypeError, ValueError) as e: r.append(type(e).__name__)
        print(v, r)
# basis vectors, generators and zeros are immutable, what is computed from them is not
for V in (QQ^2, GF(7)^2, VectorSpace(QQ, 2)):
    print([t.is_immutable() for t in (V.gen(0), V.zero(), V(0), V([1, 2]), V.gens()[0])])
for V in (QQ^2, GF(7)^2, vector([1, 2]).parent(), matrix(QQ, [[1, 2, 3]]).right_kernel()):
    c = V.basis()[0]; d = copy(c)
    print(c, [t.is_immutable() for t in (c, d, c + 0, 0 + c, c + c, 2*c, -c)], (c + 0).parent() == V, d.parent() == V)
v = vector([1,2]); v.set_immutable(); s = sum([v]); print(s is v, (v + 0).is_immutable(), sum([v, v]).is_immutable())
v = vector([1,2]); w = v; v += vector([3,4]); v -= vector([1,1]); v *= 2; print(v, w)
v = (vector([1, 2]).parent())([1, 2]); v[0] = 7; print(v, v.parent()); v = (vector([1, 2]).parent())(0); v[0] = 7; print(v)
import copy as C, pickle
c = matrix(QQ,[[1,2,3]]).right_kernel().basis()[0]; d = C.deepcopy(c); print(d.is_immutable(), d.parent() == c.parent(), pickle.loads(pickle.dumps(c)) == c)
