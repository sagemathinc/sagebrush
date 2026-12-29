# Coefficient rings, interpolation and finite enumeration
def check(label, fun):
    try:
        print(label, fun())
    except Exception as e:
        print(label, type(e).__name__, str(e))

def sample(P):
    f = P.random_element(5)
    g = P.random_element(degree=(2, 4), monic=True)
    return (f.parent() is P, f.degree(), len(f.list()), g.is_monic(),
            2 <= g.degree() <= 4, P.random_element(-1))

A.<u> = QQ[]
B.<v> = GF(5)[]
D.<w> = ZZ[]
check("random integer", lambda: sample(D))
check("random rational", lambda: sample(A))
check("random prime", lambda: sample(GF(2)['s']))
check("random real", lambda: sample(RR['r']))
check("bounds", lambda: D.random_element(4, x=3, y=4))
check("negative", lambda: A.random_element(-3))
check("empty interval", lambda: B.random_element((5, 2)))
check("bad interval", lambda: D.random_element((1, 3, 4)))
H = B.quo(v^2 + 2)
check("quotient", lambda: sample(H['s']))
check("quotient base", lambda: H['s'].random_element(2).base_ring() == H)
check("quotient print", lambda: H['s']([H(3), H(v + 1), H(1)]))

data = [(-1, 3), (0, 2), (2, 4)]
check("rational", lambda: A.lagrange_polynomial(data))
check("prime", lambda: B.lagrange_polynomial(data))
check("empty", lambda: A.lagrange_polynomial([]))
check("one point", lambda: B.lagrange_polynomial([(3, 4)]))
check("duplicate rational", lambda: A.lagrange_polynomial([(2, 1), (2, 1)]))
check("duplicate prime", lambda: B.lagrange_polynomial([(2, 1), (7, 4)]))
C = GF(3)['z']
check("degree", lambda: list(C.polynomials(of_degree=1)))
check("bounded", lambda: list(C.polynomials(max_degree=1)))
check("constants", lambda: list(C.polynomials(of_degree=0)))
check("minus one", lambda: list(C.polynomials(max_degree=-1)))
check("both degrees", lambda: list(C.polynomials(max_degree=1, of_degree=1)))
check("no degree", lambda: list(C.polynomials()))

# Coefficient maps, substitution and number fields
K.<j> = QuadraticField(-2)
T.<t> = K[]
check("conjugate", lambda: ((j+1)*t^3 - j).map_coefficients(lambda c: c.conjugate()))
check("sparse", lambda: (u^3 - 3).map_coefficients(lambda c: c+1))
check("real map", lambda: (RR['r'].gen()^2 + 3).map_coefficients(lambda c: 2*c))
check("compose", lambda: (u^2 - 3*u).subs(u^2 + 1))
check("field", lambda: (u^2 - 7).root_field('b'))
check("linear", lambda: (u + 7).root_field('b'))
check("reducible", lambda: (u^2 - 9).root_field('b'))
L.<h> = (u^3 + 2).root_field()
check("field relation", lambda: h^3)
check("real roots", lambda: ((2*u+1)^2*(u-3)^2*u).roots(AA))
check("linear parts", lambda: ((2*u+1)^2*(u-3)).roots(AA))

def factors(f):
    F = f.factor()
    return F, F.unit(), F.value() == f
check("fraction", lambda: factors(7*(u-2)^2/(3*(u+1)^3)))
check("fraction constant", lambda: factors(A.fraction_field()(2/3)))
check("fraction primes", lambda: factors(6*(w+1)/(5*(w+2))))
check("fraction finite", lambda: factors(3*(v+2)/(v-2)))
check("fraction zero", lambda: A.fraction_field()(0).factor())

# Collection in one variable and ideal operations
P.<a,b,c> = QQ[]
f = (a + 2*b)*c^2 + a*b*c - b
check("collect", lambda: (f.polynomial(c), f.polynomial(c).reverse()))
check("coefficient ring", lambda: f.polynomial(a).parent())
check("nonvariable", lambda: f.polynomial(a+b))
check("variables", lambda: ((b+c).variable(0), f.variable(-1)))
check("no variable", lambda: P(4).variable(0))
check("indexed substitution", lambda: f.subs(3*u^2 + 2))
check("bad keys", lambda: f.subs(a^2))
check("map base", lambda: (a+2*b).map_coefficients(lambda n: n+1, GF(2)))
J = P.ideal(a-b^2, a*b-1)
check("mod polynomial", lambda: (a^3+2*b^3).mod(a-b))
check("mod ideal", lambda: (b^4 + c).mod(J))
check("mod list", lambda: (b^4 + c).mod(list(J.gens())))
check("lift", lambda: (b^3-1).lift(J))
check("unit lift", lambda: P(1).lift(P.ideal(a-b, a+b-2, b-4)))
check("zero lift", lambda: P(0).lift(J))
check("nonmember", lambda: c.lift(J))
def finite_lift():
    M = GF(7)['r,s']
    r,s = M.gens()
    I = M.ideal(r^2-s, r*s-1)
    g = s^2-r
    z = g.lift(I)
    return z, z[0]*I.gen(0) + z[1]*I.gen(1) == g, g.mod(I)
check("finite lift", finite_lift)

S.<p,q> = InfinitePolynomialRing(ZZ, order='lex')
check("indexed parent", lambda: (S, p, p[5].parent() is S))
check("indexed product", lambda: mul(p[i]+q[i] for i in [2,5]) - p[10])
check("indexed compare", lambda: (p[3] > q[80], p[5] < p[10], (p[5]+q[2])^2))
check("negative index", lambda: q[-2])
check("indexed integer", lambda: (p[1] > 4, q[3] <= 2, p[2] == p[2] + q[1] - q[1]))
check("variables", lambda: ((u^3 + 1).variables(), A(7).variables()))
check("sparse digits", lambda: list(GF(2)['d'].polynomials(of_degree=3)))
check("extension order", lambda: list(GF(4, 'k')['s'].polynomials(of_degree=1)))
check("cofactor order", lambda: (a^2 - b^2).lift(P.ideal(a+b,a-b)))
check("duplicate generator", lambda: b.lift(P.ideal(b,b)))
check("zero ideal", lambda: a.mod(P.ideal(0)))
W.<m,n> = QQ[]
check("one remaining", lambda: (m+n).polynomial(n).base_ring())
check("factor parent", lambda: (3/(2*u+1)).factor().unit().parent())
check("rational bounds", lambda: all(abs(c.numerator()) <= 1 and c.denominator() <= 3
                                     for c in A.random_element(8, num_bound=1, den_bound=3).list()))

# Parent, coercion and boundary cases
check("fractional degree", lambda: list(B.polynomials(of_degree=3/2)))
check("eager validation", lambda: B.polynomials())
check("rational degree", lambda: B.random_element(2/1))
check("integer interval", lambda: D.random_element(2, x=3, y=3))
check("denominator bound", lambda: A.random_element(2, num_bound=3, den_bound=0))
check("prime variables", lambda: ((v+1).variables(), B(0).variables()))
check("integer interpolation", lambda: D.lagrange_polynomial([(1, 2)]))
check("point conversion", lambda: A.lagrange_polynomial([(1, 2, 7), (2, GF(5)(4))]))
check("neville", lambda: A.lagrange_polynomial([(1, 2), (2, 4), (3, 9)], algorithm='neville'))
check("resume neville", lambda: A.lagrange_polynomial([(1, 2), (2, 3)], algorithm='neville', previous_row=[5]))
check("interpolation algorithm", lambda: A.lagrange_polynomial([], algorithm='other'))
check("content linear", lambda: (2*w+2).root_field('r'))
check("content quadratic", lambda: (2*w^2+2).root_field('r'))
check("prime constant", lambda: D(5).root_field('r'))
check("real conjugate", lambda: QuadraticField(3, 'h').gen().conjugate())
check("mixed signature", lambda: (u^3-2).root_field('h').gen().conjugate())
check("negative reverse", lambda: (t^2+j).reverse(-1))
check("fractional reverse", lambda: (t^2+j).reverse(3/2))
check("low precision map", lambda: (RealField(8)['x'].gen()+1).map_coefficients(lambda z: z+1, QQ))

def fraction_data(h):
    F = h.factor()
    return F, F.unit().parent(), F.value().parent(), F.value() == h
check("constant factors", lambda: fraction_data(D.fraction_field()(-6)))
check("rational factors", lambda: fraction_data(D.fraction_field()(2)/3))
check("integer factors", lambda: fraction_data(D.fraction_field()(2*w+2)))
check("quotient dict", lambda: H['s']({2: H.gen(), 0: H(1)}))
check("quotient variable", lambda: H['s'](GF(5)['s'].gen()) == H['s'].gen())
check("quotient domain", lambda: H['s'].is_integral_domain())
check("collector", lambda: (m+n).polynomial(n).parent() is QQ['m']['n'])
check("outer variable", lambda: (m+n).polynomial(n).parent()(QQ['n'].gen()))
check("outer dict", lambda: (m+n).polynomial(n).parent()({2: 3, 0: 1}))
check("collect back", lambda: W((m*n+m+n).polynomial(n)))
check("collect equality", lambda: ((m+n).polynomial(n) == m+n, hash((m+n).polynomial(n)) == hash(m+n)))
check("collect arithmetic", lambda: (m+n).polynomial(n)*n)
check("collect unit", lambda: m.polynomial(n).is_unit())
check("other generator", lambda: (m+n).polynomial(ZZ['m,n'].gen()))
check("subs parent", lambda: (m+n).subs(u+2).parent() is W)
check("subs conflict", lambda: (m+n).subs(u+2, m=5))
check("subs characteristic", lambda: (m+n).subs(v+1))
check("subs index", lambda: (m+n).subs(u^2))
check("mod parent", lambda: m.mod(QQ['y,z'].ideal(0)))
check("empty lift", lambda: W(0).lift([]))
check("foreign lift", lambda: m.lift(QQ['y,z'].ideal(QQ['y,z'].gen())))
Z = ZZ['y,z']
check("integer lift", lambda: Z.gen().lift([Z.gen()]))
check("integer remainder", lambda: Z.gen().mod([Z.gen()+1]))

check("indexed cache", lambda: (InfinitePolynomialRing(ZZ, names=('p','q')) is S, S.gen() is p, p[2] is p[2]))
check("indexed hash", lambda: (hash(p[1]) == hash(p[1]+q[0]-q[0]), hash(S(2)) == hash(2)))
check("indexed signs", lambda: (-p[0]<1, -p[1]<-p[0], p[1]-q[1]<p[1]))
check("indexed names", lambda: InfinitePolynomialRing(ZZ, names='abc').gens())
check("indexed empty", lambda: InfinitePolynomialRing(ZZ, names=()))
check("indexed invalid", lambda: InfinitePolynomialRing(ZZ, names='a,b'))
check("indexed repeat", lambda: InfinitePolynomialRing(ZZ, names=('a','a')))
check("indexed exponent", lambda: p[0]^(3/2))
check("indexed negative", lambda: p[0]^(-1))
check("indexed fraction", lambda: p[3/2])
check("indexed structure", lambda: (S.variable_names(), S.ngens(), S.characteristic(), S.is_field()))
check("indexed degrees", lambda: (S(0).degree(), (p[1]*q[0]).degree(), (p[1]^3).degree(p[1])))
check("indexed variables", lambda: (p[1]+q[0]+p[5]).variables())
check("indexed units", lambda: (S(1).is_unit(), S(0).is_zero(), p[0].is_constant(), p[0].is_unit()))
check("indexed promotion", lambda: (p[1]+1/2, (p[1]+1/2).base_ring(), p[4]+GF(5)(4)))
check("indexed division", lambda: (p[1]+q[0])/2)
check("indexed subset", lambda: p[1]+InfinitePolynomialRing(ZZ,names=('p',)).gen()[1])
check("indexed conversion", lambda: (S('p_1'), S(ZZ['p_1'].gen())))
def indexed_order():
    x = InfinitePolynomialRing(ZZ, names=('x',), order='deglex').gen()
    return x[0]^3+x[2]
check("indexed order", indexed_order)

def collect_order(R):
    f, g = R.gens()
    # (f.polynomial(f) == f: design/sage-deviations.md, "Names, not places")
    return [(h == f or h.polynomial(h) == h, R.has_coerce_map_from(h.polynomial(h).parent()),
             R(h.polynomial(h)) == h) for h in (f, g)]
check("tower order", lambda: collect_order(W))
check("prime tower", lambda: collect_order(GF(3)['m,n']))
check("tower source", lambda: (m+n).polynomial(n).parent().has_coerce_map_from(W))
def close_roots():
    roots = ((u-1)*(u-1-1/2^65)).roots(AA, multiplicities=False)
    return roots[0] < roots[1], roots[0] == 1
check("close order", close_roots)
check("close display", lambda: ((u-1)*(u-1-1/2^65)).roots(AA))
check("separated display", lambda: ((u-1-1/2^65)*(u-3)).roots(AA))
def field_parents():
    F = (u^2-3).root_field('r')
    G = (w^2-3).root_field('r')
    return F == G, F is G, F is (ZZ['u'].gen()^2-3).root_field('r')
check("defining variable", field_parents)
check("absent index", lambda: (p[3].degree(q[0]), (p[1]+q[2]).degree(p[0])))
check("nongenerator degree", lambda: p[1].degree(p[1]^2))

# Coercion, ordering and validation across coefficient rings
def error_type(f):
    try:
        return f()
    except Exception as e:
        return type(e).__name__

check("fractional bound", lambda: A.random_element(1, num_bound=1/2, den_bound=2))
def substitution_parents():
    x,y = ZZ['x,y'].gens()
    return (parent(x.subs({x:QQ(2)})), parent((x+y).subs({x:QQ(2)})),
            parent(x.subs({x:GF(5)(2)})), parent(x.subs({x:2})))
check("scalar parents", substitution_parents)
check("iteration", lambda: [error_type(lambda: next(iter(R))) for R in
                            (A, B, W, T, A['s'], A.quo(u^2+1,'i'))])
check("inner variable", lambda: (A['s'](ZZ['u'].gen()), W['s'](QQ['m'].gen())))
X,Y,Z = PolynomialRing(QQ, 'x,y,z', order='lex').gens()
check("collected order", lambda: (X+Y+Z^2).polynomial(Y)[0].lm())
def collected_division():
    x,y = GF(5)['x,y'].gens()
    return (x*y).polynomial(y).quo_rem(y.polynomial(y))
check("collected division", collected_division)
U = A.quo(u^2+2, 'i')
V = U['w']
check("residue constants", lambda: (U(2)==V(2), V(2)==U(2), V(2)==2, hash(V(2))==hash(2)))
check("residue units", lambda: D.quo(w^2+1,'a')['s'](2).is_unit())
def indexed_comparisons():
    c,d = InfinitePolynomialRing(GF(5), names=('x','y')).gens()
    return (c[1]>d[2], d[2]>c[1], -c[1]>d[2], 2*c[1]>c[1])
check("indexed comparisons", indexed_comparisons)
check("indexed operands", lambda: (error_type(lambda: p[1]+InfinitePolynomialRing(ZZ,names=('q','p')).gen()[1]),
                                   p[1]=='p_1', error_type(lambda: p[1]+'p_1')))
check("indexed prime division", lambda: p[1]/GF(5)(2))
check("residue bounds", lambda: V.random_element(3, monic=True, num_bound=1, den_bound=2).degree())
check("constant validation", lambda: A.random_element(0, monic=True, num_bound=-1))
check("rational image", lambda: (t^2+t+2).map_coefficients(lambda c:c+1, QQ))
def integer_ideals():
    x,y = ZZ['x,y'].gens()
    G = [x^2-y, x*y-1]
    return ((x+y).lift([x,y]), (x+y).mod([x,y]), (y^2-x).lift(G), (y^2-x).mod(G))
check("integer ideals", integer_ideals)
check("reducible unnamed", lambda: (u^2-4).root_field(None))
check("pari duplicate", lambda: A.lagrange_polynomial([(1,2),(1,3)], algorithm='pari'))
check("nearby dyadics", lambda: ((u-1)*(u-1-1/2^45)).roots(AA))

check("prime root field", lambda: (v^2+2).root_field('a'))
check("prime neville", lambda: B.lagrange_polynomial([(0,1),(1,3),(2,2)], algorithm='neville'))
check("dictionary substitution", lambda: (u^2+2).subs({u:u+1}))
check("mixed substitution", lambda: (v^2+2).subs(3,v=2))
check("cyclotomic conjugate", lambda: CyclotomicField(5).gen().conjugate())
check("inner derivative", lambda: (X+Y).polynomial(Y).derivative(QQ['x,z'].gen()))
check("indexed expression", lambda: S('p_0+q_2'))
check("indexed real", lambda: (p[1]+RR(2), (p[1]+RR(2)).base_ring()))
check("fractional denominator", lambda: A.random_element(0, monic=True, num_bound=2, den_bound=1/2))
check("finite residues", lambda: list(C.quo(C.gen()^2+1,'k')))
check("tower coercions", lambda: (D['s'](QQ['w'].gen()), B['s'](ZZ['v'].gen())))
def divide_with_coefficients():
    x,y = GF(5)['x,y'].gens()
    return [(x*y).polynomial(y).quo_rem(g.polynomial(y)) for g in [2*y+1,x*y]]
check("coefficient division", divide_with_coefficients)
check("trivial units", lambda: [D.quo(w^2+1,'a')['s'](k).is_unit() for k in [0,1,-1]])
check("pari duplicate one", lambda: A.lagrange_polynomial([(1,1),(1,4)], algorithm='pari'))
check("adjacent intervals", lambda: [((u-1)*(u-1-1/2^k)).roots(AA, multiplicities=False) for k in [40,44,46,48,50]])
check("shifted dyadics", lambda: ((u-10)*(u-10-1/2^45)).roots(AA))

# Parent selection precedes arithmetic, even for integral coefficients.
jx,jy = ZZ['jx,jy'].gens()
def image(g):
    return parent(g), g
def rational_image():
    g = (u+1).subs({u:jx+jy})
    return g.parent(), g.quo_rem(2)
check("rational multivariate", rational_image)
check("rational keyword", lambda: image((u^2+1).subs(u=jx-jy)))
check("rational positional", lambda: image((u+1)(matrix(ZZ,[[1,2],[0,1]]))))
check("rational constant", lambda: image(A(0).subs(jx+jy)))
check("rational incompatible", lambda: (u^2+u+1).subs({u:GF(5)(4)}))
check("finite dictionary", lambda: image((v^2+v+1).subs({v:ZZ['z'].gen()})))
check("finite keyword", lambda: image((v+1)(v=jx+jy)))
check("extension composition", lambda: image((GF(25,'g')['d'].gen()+1)(v)))
check("residue composition", lambda: image((Zmod(6)['d'].gen()+1).subs(d=jx+jy)))
check("number field dictionary", lambda: image((QuadraticField(2,'j')['d'].gen()+1).subs({0:jx+jy})))
check("real dictionary", lambda: image((RR['d'].gen()+1).subs({0:jx+jy})))
check("complex dictionary", lambda: image((CC['d'].gen()+1).subs({0:jx+jy})))
check("conflicting keys", lambda: (u^2+u+1).subs({u:3,0:2}))
check("vanishing term", lambda: image((5*jx*jy+1).subs({jx:GF(5)(2)})))
check("unused variable", lambda: image(jx.subs({jx:2,jy:1/2})))
check("multi promotion", lambda: image((a^2+1).subs({a:jx+jy})))
check("multi positional", lambda: image((a+1)(jx+jy,0,0)))
check("prime reduction", lambda: image(GF(5)['d,e'].gen().subs(d=u+1/2)))

check("zero numerator bound", lambda: A.random_element(3,num_bound=0,den_bound=2).degree())
check("prime pari duplicate", lambda: B.lagrange_polynomial([(1,2),(1,3)],algorithm='pari'))
check("integer nonunit lift", lambda: (2*jx+jy).lift([2*jx,jy]))
check("integer nonunit mod", lambda: (2*jx+jy).mod([2*jx,jy]))
check("integer gcd pair", lambda: (jx*jy).lift([2*jx,3*jy]))
check("integer residues", lambda: (3*jx+2*jy).mod([2*jx,3*jy]))
def collected_mixed():
    h = (a*b^2+b*c+a).polynomial(b)
    r,s = h.base_ring().gen(),h.parent().gen()
    return h.derivative(r,s), h.derivative(s,2,r)
check("collected mixed", collected_mixed)
def nonexact_division():
    i,j = GF(5)['i,j'].gens()
    return (i*j^2+i*j+i).polynomial(j).quo_rem((i*j+1).polynomial(j))
check("collected nonexact", nonexact_division)
check("tower finite source", lambda: QQ['x']['s'](GF(5)['x'].gen()))
check("indexed leading zeros", lambda: InfinitePolynomialRing(ZZ)('x_1+x_01'))
check("indexed rational", lambda: InfinitePolynomialRing(GF(5)).gen()[1]+1/3)
check("indexed real signs", lambda: InfinitePolynomialRing(RR).gen()[1]-2)
check("short dyadics", lambda: ((u-1)*(u-1-1/2^20)).roots(AA,multiplicities=False))

# Embedded coefficients, the zero polynomial and surviving generators
J2 = QuadraticField(2,'j')
check("embedded argument", lambda: image(RR['d'].gen().subs(d=QuadraticField(3,'j').gen())))
check("embedded coefficient", lambda: image((J2['d'].gen()+J2.gen())(CC(2))))
check("embedded multiple", lambda: image((J2['d,e'].gen()+1).subs(d=RR(2))))
check("zero multivariate", lambda: image(jx.parent()(0).subs({jx:GF(5)(2)})))
check("partial matrix", lambda: image((jx^2+jx*jy+1).subs({jx:matrix(ZZ,[[1,2],[0,1]])})))
check("partial complex", lambda: image((jx^2+jx*jy+1).subs(jx=CC(2,1))))
check("key order", lambda: jx.subs({jx:3,0:2}))
check("common variable", lambda: image((jx+jy).subs(jx=QQ['jx'].gen())))
check("prime common variable", lambda: image((jx*jy).subs(jx=GF(5)['jx'].gen()+1)))
def incompatible_product():
    i,j = GF(5)['i,j'].gens()
    return (i*j).subs({i:QQ['i'].gen()+1})
check("prime mixed product", lambda: error_type(incompatible_product))

# Matrix entries and surviving generators share a coefficient ring.
def matrix_quotient():
    g = (jy-jx).subs({jx:matrix(QQ,[[1,2],[3,4]])})
    return parent(g), g, g[0,0].quo_rem(2)
check("rational matrix quotient", matrix_quotient)
check("rational matrix unit", lambda: image((jy-jx).subs(jx=matrix(QQ,[[1]]))))
check("rational scalar quotient", lambda: (jy-jx).subs(jx=QQ(1)).quo_rem(2))
check("prime matrix", lambda: image((jy-jx)(matrix(GF(5),[[2]]),jy)))
check("real matrix", lambda: image((jy-jx).subs(jx=matrix(RR,[[1/2]]))))
check("complex matrix", lambda: image((jy+jx).subs({jx:matrix(CC,[[CC(0,1)]])})))
def reduced_matrix():
    x,y = GF(5)['x,y'].gens()
    return image((y-x).subs(x=matrix(QQ,[[1/2]])))
check("reduced matrix", reduced_matrix)
def mixed_matrix():
    x,y = RealField(100)['x,y'].gens()
    return image((y+x)(matrix(CDF,[[1]]),y))
check("mixed precision matrix", mixed_matrix)

# Inexact coefficients act on the replacement even when they are units.
def complex_image():
    t = CC['t'].gen()
    r,s = RR['r,s'].gens()
    g = (t+1).subs({t:r+s})
    return parent(g), g, g.parent()(CC(0,1))
check("complex over real", complex_image)
def inexact_image(A, B):
    t = A['t'].gen()
    r,s = B['r,s'].gens()
    return image((t+1).subs(t=r+s))
check("double complex over real", lambda: inexact_image(CDF,RDF))
check("real over double complex", lambda: inexact_image(RR,CDF))
check("complex over high real", lambda: inexact_image(ComplexField(100),RealField(100)))
check("lower precision", lambda: inexact_image(RR,RealField(100)))
check("higher precision", lambda: inexact_image(RealField(100),RR))
check("double over high real", lambda: inexact_image(RDF,RealField(100)))
check("real over complex", lambda: image((RR['t'].gen()+1)(CC['r,s'].gen())))
