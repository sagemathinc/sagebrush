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
