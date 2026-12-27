# vectors: what is stored by v[...] = ..., what a slice, a matrix's rows and sum() give, and what an unset ring lets in.
# Expected output from Sage 10.10.
import operator
def t(f):
    try:
        return f()
    except (TypeError, ValueError, IndexError) as e:
        return type(e).__name__
def put(v, i, x):
    v[i] = x
    return v, v.base_ring()

v = vector([1, 2]); v[:] = [1, 3]; print(v, v[0]/v[1], v[1].is_prime()); v[0] = 5; print(v[0]/v[1], v[0].is_prime())
v = vector(QQ, [1, 2]); v[:] = [1, 3]; print(v[0]/v[1], v[1].parent(), (v[0] + v[1]).parent())

# the rows of a matrix are read as they are asked for
for R in [ZZ, QQ, GF(7), SR, RR, RDF, QuadraticField(2, 'a')]:
    M = matrix(R, [[1, 2], [3, 4], [5, 6]]); it = iter(M); r = next(it); M[1, 0] = 6; r[0] = 0; print(next(it), M[0], r)
    M[2] = [0, 1]; print(next(it), t(lambda: next(it, "end")), [r.is_immutable() for r in M])

# a slice keeps the ring
x, y = var('x y')
for v in [vector([x, 1]), vector(SR, [1, 2]), vector([1/2, 2]), vector(QQ, [1, 2]), vector([1, 2]), vector([x, 1, 2]) + vector([-x, 1, 2]), 2*vector([x, 1])]:
    for s in [slice(1, None), slice(0, 1), slice(None), slice(None, None, -1), slice(0, 0)]:
        w = v[s]
        print(w, w.base_ring(), [t(lambda: put(copy(w), 0, z)) for z in ([x, 1/2, 3] if len(w) else [])])

# an integer vector, however it is made, takes no fraction
v = vector([1, 2]); V = v.parent(); M = matrix([[1, 2], [3, 4]])
for w in [V([1, 2]), V([1/1, 2]), V(v), v + v, v - v, -v, 2*v, v*2, v[:], copy(v), M.row(0), M*v, v*M, M.column(1), v.cross_product(v) if len(v) == 3 else v]:
    w = copy(w); print(w, w.base_ring(), t(lambda: put(w, 0, 1/2)), w, t(lambda: put(w, 0, 4/2)))
for w in [v/1, v/2, v*(1/2), (1/2)*v, vector(QQ, [1, 2]) + v, v - vector(QQ, [1, 2]), vector(QQ, v), M.change_ring(QQ)*v, v*M.change_ring(QQ), VectorSpace(QQ, 2)(v), VectorSpace(QQ, 2).zero()]:
    w = copy(w); print(w, w.base_ring(), t(lambda: put(w, 0, 1/2)))

# power series: what the ring converts
S = QQ[['s']]; s = S.gen(); T = ZZ[['s']]
for x in [['2', 2], [ZZ['t'](2), 2], [QQ['t'](1/2), None], [1/2, s], [2.5, 1]]:
    v = vector(S, [1, 2]); print(t(lambda: put(v, slice(None), x)), v)
v = vector(S, [1, 2]); print(t(lambda: put(v, 0, 'x+')), t(lambda: put(v, 0, [1, 2])), v)
v = vector(T, [1, 2]); print(t(lambda: put(v, 0, '3')), t(lambda: put(v, 0, ZZ['t'](4))), t(lambda: put(v, 0, 1/2)), v)

# sum() of one vector is that vector
for R in [ZZ, QQ, SR, GF(7), RR, QQbar, QuadraticField(2, 'a'), QQ['t'], QQ[['s']]]:
    v = vector(R, [1, 2]); w = sum([v]); w[0] = 9; u = copy(v); u.set_immutable()
    print(v, w is v, sum([u]).is_immutable(), sum(iter([v, v])), sum(r for r in [v, v, v]), (0 + v) is v, (v - 0) is v, (0 + u).is_immutable())
print(sum([matrix([[1, 2]])[0]]).is_immutable(), sum([]), sum([5]), sum([1/2, 1/2]), sum(range(5)), sum([x for x in [1.5, 2]]), sum([M, M]), sum([[1], [2]], []), sum([1, 2], 5))

# += of a list, and its function
a = [0]; a += vector([1, 2]); print(a, operator.iadd([0], vector([1, 2])), t(lambda: [0] + vector([1, 2])), t(lambda: sum([vector([1, 2])], [0])))
