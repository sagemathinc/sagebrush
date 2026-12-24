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
