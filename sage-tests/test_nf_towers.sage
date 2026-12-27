# Sage 10.10. The first polynomial defines the top step.
x = polygen(QQ, 'x')
def exception(f):
    try:
        f()
    except Exception as e:
        print(type(e).__name__)
print(NumberField([]), NumberField([x^2-3], 'r'))
T = NumberField([x^2-3, x^2-2], names=('b','a'))
b,a = T.gens()
K = T.base_field()
print(T, K, T.variable_names(), T.is_absolute(), T.base_ring() == K)
print(T.relative_degree(), T.absolute_degree(), T.relative_polynomial(), T.defining_polynomial())
print(NumberField((x^2-3, x^2-2), 'b,a') is T)
print(T.gen(1).parent(), T(K.gen()), K.gen() == a, a == K.gen(), b == x, b == [0,1])
print(T([1,2]), K(T(2)), K.gen()-b, (b+a)^4, b^2, a^2)
exception(lambda: K(b))
exception(lambda: T([1]))
exception(lambda: T.gen(2))
exception(lambda: T.degree())
exception(lambda: T.polynomial())
exception(lambda: T.discriminant())
exception(lambda: NumberField([x^2-2,x^2-8], 'a'))
exception(lambda: NumberField([x^2-3,x^2-2], ('u','u')))
u = b + 2*a + 1
print(u.list(), u.lift(), u.lift('t'), u.polynomial(), 1/u)
print(u.norm(), u.absolute_norm(), u.norm(K), u.relative_norm(), u.norm(T))
print(u.trace(), u.trace(K), u.trace(T), u.trace(QQ))
for w in [u,a,b,T(0),T(3)]:
    print(w.minpoly('t'), w.absolute_minpoly(), w.charpoly(), w.absolute_charpoly('s'))
print(T.absolute_discriminant(), T.relative_discriminant(), T.relative_discriminant().norm())
print(T.absolute_polynomial(), T.structure())
A = T.absolute_field('z')
z = A.gen()
f,g = A.structure()
print(A, f, g, f(z), g(a), g(b), f(g(u)), g(f(z)))
print(T.is_isomorphic(A), A.is_isomorphic(T), A == NumberField(A.polynomial(), 'z'))
# Distinguish the absolute and relative bases. The odd degree pins the sign of the norm.
for p,q in [(x^3-2,x^2-5), (x^2-2,x^3-3), (x^2+1,x^2+x+1)]:
    L = NumberField([p,q], 'd')
    y,c = L.gens()
    B = L.absolute_field('t')
    m,n = B.structure()
    v = (y*c + 2*y - c + 1)/3
    print(L, L.gens(), L.relative_degree(), L.absolute_degree(), L.absolute_polynomial())
    print(v, v.relative_norm(), v.norm(), v.trace(L.base_field()), v.trace(), v.absolute_minpoly())
    print(m(B.gen()), n(v), m(n(v)), n(m(B.gen())))
for p,q in [(2*x^2-3,x^2-2), (x^2-QQ(1)/3,x^2+1), (x^2-3,2*x^2-1)]:
    L = NumberField([p,q], 'd')
    y,c = L.gens()
    print(L, y^2, c^2, y.relative_norm(), (y+c).norm(), y.absolute_minpoly())
# A linear base has no conjugates to separate.
U = NumberField([x^2-2,x-1], 'v')
B = U.absolute_field('t')
print(U.gens(), U.absolute_polynomial(), B.structure()[0](B.gen()), U.relative_discriminant())
print(U.gen(1) in U.base_field(), T(1) in K)
for q in [2*x^2-4, -3*x^2-1, x^2-QQ(1)/2]:
    V = NumberField([x^2-5,q], 'b,a')
    B = V.absolute_field('z')
    f,g = B.structure()
    print(V.absolute_polynomial(), f(B.gen()), g(V.gen(1)), f(g(V.gen(1))))
    print(V.has_coerce_map_from(V.base_field()), V.base_field().has_coerce_map_from(V))
# A nonmonic top equation can change the primitive element even for integral roots.
# For [2*x^2-6, x^2-2], Sage 10.10 gives x^4-4*x^2+1 with generator
# -a*(b+1)/2. The difference b-a gives x^4-10*x^2+1 for the same field.
# Sagebrush refuses this absolute presentation until it can also match the maps.
# Coprime field discriminants give the extended discriminant ideal.
W = NumberField([x^2+1,x^3-3], 'w')
print(W.relative_discriminant(), W.relative_discriminant().norm())
# The variable of M['u']['v'] is no element of M: with d^2 = 3, d*v is not 3.
K.<a> = NumberField(x^2-2)
M.<d> = K.extension(polygen(K)^2-3)
S = M['u']['v']
v = S.gen(); u = S.base_ring().gen()
print(d*v, v*d, d+v, v-d, d*v^2, u*d, (a+d)*v)
print(d == v, v == d, d != v, v in M, S(u) in M, M(S(d)) == d, M(S(a+d)), S(d) == d, d + S(1))
print((d*v).parent() is S, (d+v).parent() is S)
exception(lambda: M(v))
# A number of K beside a constant of M['x,y'], in both orders.
P = M['x,y']
print(K(1) == P(1), P(1) == K(1), K(1) != P(1), P(1) in [K(1)], len({K(1), P(1)}))
print(K(1/2) == P(1/2), P(1/2) == K(1/2), a == P(d), K(1) == P.gen(0), K.maximal_order()(1) == P(1))
# The same beside another field's polynomials: they have no common parent, in either order.
A = NumberField(x^4-10*x^2+1, 'h')
R = A['x,y']
print(K(1) == R(1), R(1) == K(1), K(1) != R(1), R(1) != K(1), len({K(1), R(1)}), A(1) == R(1), R(1) == A(1))
