# A change of order preserves the coefficient field and variable names.
R = PolynomialRing(QQ, 'a,b')
a,b = R.gens()
I = R.ideal(a-1,b-2)
for base, names in [(QQ,'u,v'),(QQ,'a,b,c'),(QQ,'a'),(GF(2),'a,b'),(ZZ,'a,b')]:
    try:
        print(I.transformed_basis('fglm',PolynomialRing(base,names,order='lex')))
    except TypeError as e:
        print(type(e).__name__)
for order in ('lex','deglex','degrevlex'):
    T = PolynomialRing(QQ,'b,a',order=order)
    B = I.transformed_basis('fglm',T)
    print(B, B.universe() == T)
print(I.transformed_basis('gwalk',PolynomialRing(QQ,'u,v',order='lex')))

# Keep the non-reduced fibre, including its power in the last variable.
S = PolynomialRing(QQ, 'u,v,w')
u,v,w = S.gens()
for f in (v*w, u*w):
    J = S.ideal(u^2,v^2,w^2,u*v,f)
    print([P.gens() for P in J.triangular_decomposition('singular:triangM')])

# The lower splits have multiplicity even when their lifts coincide.
D = S.ideal(u^2+v*w,v^2+u*w,w^2+u*v)
T = D.triangular_decomposition()
print(len(T), T[0].gens(), all(P.gens() == T[0].gens() for P in T))

# A mixed leading term alone does not clear a denominator on the walk.
print(R.ideal(a^2-b,2*a*b-b).transformed_basis())
print(R.ideal(a^2+b^2-4,2*a*b+3*b^2).transformed_basis())

# Specifying both ranges bypasses automatic slices of the zero equation.
for base in (QQ, RR, ZZ):
    A = PolynomialRing(base, 'r,s')
    r,s = A.gens()
    G = A.ideal(0).plot((r,-5,5),(s,-2,2),plot_points=11)
    print(len(G), sorted(G.get_minmax_data().items()))
    try:
        A.ideal(0).plot(plot_points=11)
    except AttributeError as e:
        print(type(e).__name__)
print(sorted(A.ideal(r^2+s^2-9).plot(plot_points=21).get_minmax_data().items()))
C = R.ideal(a^2+b^2-1)
print(sorted(C.plot((a,0,0),(a,0,1),plot_points=21).get_minmax_data().items()))
print(len(implicit_plot(lambda x,y:x*x+y*y-1,(-2,2),(-2,2),contours=[1,2],plot_points=21)))

# Nested initials, factor signs, and scales of primary components.
print([P.gens() for P in S.ideal(u^2,v^2,w^2,u*v*w).triangular_decomposition()])
for f in (2*a-b^2,2*a-b):
    print([P.gens() for P in R.ideal(f,3*b^3-1).triangular_decomposition('singular:triangLfak')])
for f in (b^2-b,b^2+b):
    print([P.gens() for P in R.ideal((a-1)^2,f).associated_primes()])
F = PolynomialRing(GF(7), 'r,s')
r,s = F.gens()
for f in (2*r+s,2*r+3*s):
    J = F.ideal(f,2*s+1)
    print([P.gens() for P in J.primary_decomposition()], [P.gens() for P in J.associated_primes()])
A = PolynomialRing(RR, 'r,s')
r,s = A.gens()
print(sorted(A.ideal(0).plot((r,1,2),plot_points=11).get_minmax_data().items()))
