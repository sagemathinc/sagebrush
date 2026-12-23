# A split by a nonconstant initial, and a repeated fibre.
R = PolynomialRing(QQ, 'a,b')
a,b = R.gens()
D = R.ideal(a^2+b^2-4, 2*a*b+3*b^2)
T = D.triangular_decomposition()
print(T)
print(T[0].ring().term_order())
print([J.gens() for J in R.ideal(a^2,a*b,b^2).triangular_decomposition()])
print([J.gens() for J in R.ideal(a^2,a*b,b^2).triangular_decomposition('singular:triangM')])
print([J.gens() for J in R.ideal(a^2-9,b-4).triangular_decomposition('singular:triangLfak')])
L = PolynomialRing(QQ, 'a,b', order='lex')
u,v = L.gens()
for fun in (L.ideal(u*v).triangular_decomposition, R.ideal(1).triangular_decomposition):
    try:
        fun()
    except TypeError as e:
        print(type(e).__name__, e)
try:
    D.triangular_decomposition('unknown')
except TypeError as e:
    print(type(e).__name__, e)

# The walk keeps the input parent. Explicit FGLM returns a lex sequence.
H = R.ideal(a*b-3, a^2-b)
print(H.transformed_basis(), H.transformed_basis().universe() == R)
print(H.transformed_basis('fglm'), H.transformed_basis('fglm').universe() == L)
S = PolynomialRing(QQ, 'u,v,w')
u,v,w = S.gens()
K = S.ideal(2*u-v^2, 3*v-w^2, w^5-3)
print(K.transformed_basis())
print(K.transformed_basis('fglm'))
try:
    D.transformed_basis('unknown')
except TypeError as e:
    print(type(e).__name__, e)

# Embedded components, zero-dimensional splitting and field extensions.
M = R.ideal(a^5+a^3*b, a^3*b)
print(M.primary_decomposition())
print(M.associated_primes())
for J in (R.ideal(a*b), R.ideal(a^3,b^2,a*b), R.ideal((a+2)*(a-1)^2,b-a), R.ideal(a^2-2,b^2-2), R.ideal(1), R.ideal(0)):
    Q = J.primary_decomposition()
    print([q.gens() for q in Q], [p.gens() for p in J.associated_primes()])
    if len(Q) > 1:
        print(Q[0].intersection(Q[1]) == J)
F = PolynomialRing(GF(7), 'r,s')
r,s = F.gens()
for J in (F.ideal(r^3,r*s), F.ideal(r^2-1,s-r), F.ideal(r^2+1,s^2)):
    print([q.gens() for q in J.primary_decomposition()], [p.gens() for p in J.associated_primes()])

# The sampled rectangle is the extent of the contour primitive.
C = R.ideal((a-2)^2+(b+3)^2-1)
for G in (C.plot(), C.plot((b,1,4),(a,3,-2),color='red',plot_points=15), R.ideal(b-a^2).plot((a,-2,2),plot_points=20)):
    print(G, sorted(G.get_minmax_data().items()))
A = PolynomialRing(RR, 'r,s')
r,s = A.gens()
print(A.ideal(r^2+s^2-9).plot(plot_points=20))
for args in (((1,2),), ((a+b,0,1),), ((a,0,1),(b,1,2),(a,2,3)), ((a,0,0),)):
    try:
        C.plot(*args)
    except (TypeError, ValueError) as e:
        print(type(e).__name__, e)
try:
    D.plot()
except NotImplementedError as e:
    print(type(e).__name__)

# Scaled generators, a free coordinate, and an extra embedded prime.
r,s = F.gens()
P = F.ideal(2*r+3*s, s^2+1)
print(P.primary_decomposition(), P.associated_primes())
for J in (S.ideal(u*v,u*w), S.ideal((u-1)*(u+2),v-u), R.ideal(a^2*b,a*b^2), R.ideal(a^2-b^2)):
    print([q.gens() for q in J.primary_decomposition()], [p.gens() for p in J.associated_primes()])
try:
    S.ideal(u*v+w).plot()
except TypeError as e:
    print(type(e).__name__, e)
for fun in (R.ideal(a*b).triangular_decomposition, lambda: R.ideal(a*b).transformed_basis('fglm')):
    try:
        fun()
    except TypeError as e:
        print(type(e).__name__)
