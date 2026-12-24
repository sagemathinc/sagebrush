# Multivariate polynomials: the default variable of a resultant, homogenize,
# fractional and negative powers, division, gcd, mixed arithmetic, comparison,
# content and factorizations, as Sage 10.10 gives them.

def refused(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

def show(f):
    try:
        v = f()
    except Exception as e:
        print(type(e).__name__ + ":", e)
        return
    print(v)

print("# resultant")
R.<x,y,z> = QQ[]
f, g = x*y - z, y^2 + x + z
print(f.resultant(g), "|", f.resultant(g, y), "|", f.resultant(g, z))
print((y + z).resultant(y - z), (y^2 - 2).resultant(y - z), R(3).resultant(R(5)), R(0).resultant(x + 1))
print((y + z).resultant(y - z, y), R(2).resultant(x^3 + y), (x^3 + y).resultant(R(2)))
S.<u,v> = GF(7)[]
print((u*v + 3).resultant(u - v^2), (v + 1).resultant(v + 2), (v + 1).resultant(v + 2, v))
Z.<s,t> = ZZ[]
print((s*t + 3).resultant(2*s - t^2), (2*t + 1).resultant(3*t + 2, t))
W.<p,q> = Zmod(6)[]
show(lambda: (p + q).resultant(p - q))

print("# homogenize")
f = x^2 + y + 1
print(f.homogenize(), "|", f.homogenize().parent())
print(f.homogenize("w"), "|", f.homogenize(z), "|", f.homogenize(2), "|", f.homogenize(y))
print((x^2 + x).homogenize(x), "|", (x^2 + y*z).homogenize().parent(), "|", R(0).homogenize(), "|", R(5).homogenize().parent())
show(lambda: f.homogenize(3))
show(lambda: f.homogenize(1/2))
print((s^2 + 3*t).homogenize("h"), "|", (u^3 + v + 1).homogenize(v))

print("# powers")
print(((x + 2*y)^2)^(1/2), "|", ((x - y)^3)^(1/3), "|", ((x + y)^4)^(3/2), "|", (4*x^2)^(1/2), "|", ((-x - 1)^2)^(1/2))
show(lambda: x^(1/2))
show(lambda: (x^2 + y)^(1/2))
show(lambda: (2*x^2)^(1/2))
show(lambda: R(2)^(1/2))
print(R(4)^(1/2), R(4)^(-1/2), (R(4)^(1/2)).parent())
print(((x*y + 1)^6).nth_root(3), "|", ((s - 2*t)^2)^(1/2), "|", (((u + v)^3)^(1/3)))
print(x^-1, (x + y)^-2, (x^-1).parent(), R(3)^-1, (R(3)^-1).parent())
print(((-2*x)/(4*y))^-1, (x/y)^-2, ((x^2/y^2))^(1/2))
show(lambda: R(0)^-1)
show(lambda: (x/y - x/y)^-1)
show(lambda: p^-1)
show(lambda: x^y)

print("# division")
for a, b in [(x^2*y + z, x*y + 1), (x^2 + y^2, 2*x), (x*y^2 + 1, y - z), (x^3 - y^3, x - y), (x + 1, R(2)), (R(5), x), (x*z^2 + y*z, z + x)]:
    q0, r0 = a.quo_rem(b)
    print(a, "by", b, "=>", q0, "|", r0, "|", a // b, "|", a % b, "|", a == q0*b + r0)
for a, b in [(7*s^2 + 3*s*t + 1, 2*s), (-7*s, 2*s), (5*s, Z(3)), (6*s*t + 4*s, 2*s)]:
    print(a, "by", b, "=>", a.quo_rem(b), a // b)
print((x + 1)/2, ((x + 1)/2).parent(), "|", (s + 1)/2, "|", (2*x*y)/(4*y), "|", (u + 1)/3)
print(R(2).divides(x), x.divides(x*y), x.divides(y), x.divides(R(0)), Z(2).divides(s), (2*s).divides(4*s*t))
show(lambda: x // R(0))
show(lambda: x / R(0))
show(lambda: (p^2 + 1) // (p + q))

print("# gcd and lcm")
print(gcd(4*x^2 - 4*y^2, 6*x - 6*y), "|", gcd(4*x, 6*x), "|", gcd(-2*x, R(0)), "|", (x/2 + y/3).gcd(x/2 + y/3))
print(gcd(4*s, 6*s*t), "|", (4*s).gcd(Z(6)), "|", (2*x).lcm(4*x*y), "|", (4*s).lcm(6*t), "|", (3*u + 3*v).gcd(u + v))

print("# mixed arithmetic")
print((s + 1/2), "|", (s + 1/2).parent(), "|", (1/3)*t, "|", s - 1/2, "|", 1/2 - s)
print((x + 1.5).parent(), "|", (s * 0.5).parent())
print(Z(2) + QQ(1/2), "|", s == 1/2, Z(1) == 1/1, x == s, R(1/2) == 1/2)
refused(lambda: u + 1/2)
refused(lambda: u * 1.5)
refused(lambda: x + "y")
refused(lambda: "2" * x)
refused(lambda: x + u)

print("# elements of two rings")
rings = [ZZ["x,y"], QQ["z,x"], QQ["x,y,z"], ZZ["x,z"], GF(7)["y,z"], RR["y,z"], ZZ["t,z"], GF(49, "c")["x,z"]]
for i, A in enumerate(rings):
    for j, B in enumerate(rings):
        if i != j:
            for a in A.gens():
                b = B.gen(0)
                try:
                    print(i, j, a, b, "=>", a + b, a*b, a == b, (a + b).parent())
                except TypeError:
                    print(i, j, a, b, "=> TypeError", a == b)
print((x/y)*QQ["y,z"].gen(0)/2, s/t == QQ["t,s"].gen(1)/QQ["t,s"].gen(0))

print("# comparison")
print(x > y, y > z, x^2 > x*y, -x < y, x < 0, x - 1 < x, x + y > x, R(2) < R(3), sorted([z, x, y, x*y, R(1), -x]))
print(max(x, y, z), min(x, y, z), sorted([2*x, x, 3*x + 1, 3*x]))
print(u < v, v < u, 3*u < 4*u, 4*u < 3*u, u < 6*u, 6*u < u, v < 2*v, 2*v < v, 6*u < v, v < 6*u, 2*v < u)
N.<m,n> = NumberField(polygen(QQ)^3 - 2, "c")[]
c = N.base_ring().gen()
print(c*m < m, c*m < -c*m, 3*m < c*m, (1 - c)*m < -2*m, m < m - c, m < m - 1)
print([a < b for a in (c*m, n, m, -m, c^2*n) for b in (n, m, c^2*n, 2*m)])

print("# coefficients")
f = 2/3*x*y - 4/5*z + 6
print(f.content(), f.numerator(), f.denominator(), f.lc(), f.lc().parent(), f.numerator().parent())
print(f.constant_coefficient(), f.monomial_coefficient(z), f.coefficients(), (4*s + 6*t).content(), (4*u + 6).content())
print(f.monomial_coefficient(z).parent(), f.constant_coefficient().parent())

print("# factor")
print(factor(6*x^2*y), "|", factor(R(6)), "|", factor(R(-3/4)), "|", factor(-x*y^2 + y^2))
print(factor(12*s*(s - t)^2*t), "|", factor(-s*(s - t)^2*t^3), "|", factor(2*s^2), "|", factor(-6*s), "|", factor(4*s^2 - 4))
print(factor(-x*(x^2 + y)*(y - z)^2), "|", R(6).factor().unit(), "|", list(factor(12*s)))
print((x^2 + y).is_squarefree(), (x^2*y).is_squarefree())

def val(f):
    try:
        r = f()
        print(r, "|", r.parent() if hasattr(r, "parent") else type(r).__name__)
    except Exception as e:
        print(type(e).__name__)

print("# different characteristics")
A.<x,y> = QQbar[]
B.<x,y> = AA[]
G.<u,v> = GF(7)[]
H = GF(7)["x,y"]
Z6 = Zmod(6)["x,y"]
for T in (A, B, QQ["x,y"], RR["x,y"], CC["x,y"]):
    for W in (H, Z6):
        val(lambda: T.gen(0)/2 * W.gen(1))
        val(lambda: T(1/2) + W.gen(1))
        print(T(1) == W(1), T.gen(0) == W.gen(0))
for c in (QQbar(1/2), AA(1/2), QQbar(2).sqrt(), 1/2, RR(1/2), CC(0, 1), 1.5):
    val(lambda: u*c)
    val(lambda: c + u)
    print(u == c)
val(lambda: Zmod(12)["x,y"].gen(0) + Zmod(18)["x,y"].gen(1))
val(lambda: Zmod(4)["x,y"].gen(0) + Zmod(9)["x,y"].gen(1))
val(lambda: GF(5)["x,y"].gen(0) + GF(7)["x,y"].gen(1))

print("# a float enters")
R.<x,y> = QQ[]
S.<s,t> = ZZ[]
p = x^2 + 0.5*y
val(lambda: p.derivative(x))
val(lambda: diff(p, y))
val(lambda: p.derivative(x, 2))
val(lambda: p.derivative(x, y))
val(lambda: (s^2 + 0.5*t).derivative(s))
print(jacobian([p, x*y*0.5], [x, y]))
val(lambda: p.resultant(x - y, x))
val(lambda: p.resultant(x - y, y))
val(lambda: (x - y).resultant(p, x))
O = PolynomialRing(QQ, 1, "w")
w = O.gen()
print((w^2 + 0.5).derivative(w), "|", w + 1/2, "|", (w^2 + 0.5)(w=2))
print(x in p.parent(), p in p.parent(), s in (s*0.5).parent(), p in R, x + 1 in p.parent())
val(lambda: (x^2 + y).derivative(s))
val(lambda: p.content())
val(lambda: (2.0*x + 4.0*y).content())
val(lambda: (x^2 - 0.25).content())
print(factor(x^2 - 0.25), "|", factor(2.0*x - 1), "|", factor(x*1.0))
val(lambda: (x^2 + 0.5*y).factor())

print("# number fields and real numbers")
for K in (QuadraticField(5, "c"), QuadraticField(-1, "i"), CyclotomicField(5)):
    M.<m,n> = K[]
    val(lambda: m + 0.5)
    val(lambda: m*1.5)
    val(lambda: m/0.5)
    val(lambda: sum([m, 0.5]))
    val(lambda: 0.5 - m)
    print(M(2) == 2.0, M(2) == 2.5, m == 0.5)
M.<m,n> = QuadraticField(5, "c")[]
c = M.base_ring().gen()
print(sorted([m, 0.5]))
val(lambda: c*m + 0.5)
val(lambda: c*m + QQbar(2).sqrt())
val(lambda: c*m + RealField(100)(1.5))
val(lambda: c*m + CC(1, 2))
M.<m,n> = NumberField(polygen(QQ)^3 - 2, "c")[]
val(lambda: m + 0.5)
val(lambda: m + QQbar(2))
print(M(2) == 2.0)

print("# rings with some of the variables")
R.<x,y,z> = ZZ[]
val(lambda: x*QQ["x,z"].gen(0)/2)
print(R(1) == QQ["x,z"](1), QQ["x,z"].gen(0) == R.gen(0), QQ["x,z"].gen(1) == R.gen(1))
L = ["x", "y", "z", "x,y", "y,x", "x,z", "z,x", "y,z", "z,y", "x,y,z", "z,y,x", "y,x,z", "x,z,w", "w,x,y", "z,w"]
for a in L:
    for b in L:
        P = PolynomialRing(ZZ, len(a.split(",")), a)
        Q = PolynomialRing(QQ, len(b.split(",")), b)
        try:
            q = P.gen(0) + Q.gens()[-1]/2
            print(a, "+", b, ":", q, "in", ",".join(str(g) for g in q.parent().gens()), P(1) == Q(1), P.gen(0) == Q.gen(0))
        except TypeError:
            print(a, "+", b, ": TypeError", P(1) == Q(1))
W = PolynomialRing(QQ, 0, names=[])
for T in (S, G, Z6):
    val(lambda: T(3) + W(1))
    val(lambda: T(3) * W(1/5))
    print(T(1) == W(1), W(1) == T(1), W(2) == T(1))

print("# division")
q, r = ((u + v + 1)^30).quo_rem(u^2 + 3*u*v + v)
print(len(q.dict()), len(r.dict()), r.lc(), q*(u^2 + 3*u*v + v) + r == (u + v + 1)^30)
R.<x,y> = ZZ[]
for f, g in ((7*y^2, x + 3*y), (5*y, -7*x - 3*y), (-x*y^2, 3*x*y + 9*x), (-y^2, 2*y + 3), (4*x^2 + 5*y^2, -8*x + 6*y),
             (3*x^2*y + x*y^2 - x^2 + 2*y, -8*x - 8*y), (-7*x*y, 2*x*y + 3*y - 3), (5*x*y + 4*y, 2*y - x)):
    print(f.quo_rem(g), f // g, f % g)
R.<x,y> = QQ[]
print((x^3*y + x + 1/2).quo_rem(2*x*y), (x^3 + y) // (x - y), (x^3 + y) % (x - y))

print("# signs")
for T in (RR, RDF, AA, CC, CDF, QQbar):
    R.<x,y> = T[]
    print(x - 1/2, "|", 1/2 - x, "|", -x - y, "|", x - 5/2*y, "|", x*y - 1, "|", -x*y^2 + 3)

# Division by a polynomial in one variable keeps its denominator, and a vector is no scalar
for B in [ZZ, QQ, GF(5), QuadraticField(2, 'a')]:
    P.<x,y> = B[]
    t = B['x'].gen()
    for q, n, d in [((x^2*y - y)/(t + 1), x*y - y, P(1)), ((x + y)/t, x + y, x), ((x^2*y + x)/(t^2 + 2*t), x*y + 1, x + 2)]:
        print(q*d == n)
    for f in [lambda: x*vector([1, 2]), lambda: x + vector([1, 2]), lambda: GF(9, 'c')['x,y'].gen(0) + SR('x')]:
        try:
            print(f())
        except TypeError:
            print('TypeError')

print("# fractions and scalars or fractions of other rings")
P5, P7, PQ, PZ, PR = [B['x,y'].gens() for B in (GF(5), GF(7), QQ, ZZ, RR)]
F = [(x + 1)/y for x, y in (P5, P7, PQ, PZ, PR)]
for f in F:
    for c in (2, 7/3, GF(5)(2), GF(7)(2), Zmod(6)(2), QQbar(2), RR(2), RDF(2), P5[0], P7[1], PQ[0], PR[1], F[0], F[1], F[2]):
        for n, op in (("*", lambda: f*c), ("==", lambda: f == c), ("r==", lambda: c == f), ("-", lambda: c - f)):
            try:
                r = op()
                # (over RR only the parent: Sage does not reduce there)
                print(f, n, c, "=>", r.parent() if n in "*-" and "Real" in str(r.parent()) else r)
            except TypeError:
                print(f, n, c, "=> TypeError")

print("# fractions at fractions")
R.<x,y> = QQ[]
S.<s,t> = ZZ[]
U.<u,v> = GF(7)[]
X = QQ["x"].gen()
for f in [lambda: (1/x).subs(x=x/y), lambda: (1/x)(x/y, 1), lambda: (1/x)(1/x, 1/y), lambda: (1/x).subs(x=x/y, y=2),
          lambda: ((x + 1)/y).subs(y=x/y), lambda: ((x + y)/(x - y)).subs(x=1/y), lambda: ((x + y)/(x - y))(1/2, 1/3),
          lambda: (1/s).subs(s=s/t), lambda: (1/u).subs(u=u/v), lambda: x(1/x, 1/y), lambda: (x^2 + y).subs(x=1/y),
          lambda: (1/x)(1.5, 2), lambda: ((1/x)(RR(2), 1)).parent(), lambda: (1/x).subs(x=0), lambda: ((x + 1)/y)(X, X + 1)]:
    refused(f)

print("# real and complex factorization")
P.<p,q> = RR[]
for f in [1.0*p^4 - 1, (1.0*p + 1)^2*(p - 1), p^2 + 1, p^3 - 1, (p^2 + 1)^2*(p - 3), p^2*(p^2 + 1), 3*p^4 - 3, p^6 - 1, q^4 - 1,
          (p - 1)^2*(p + 1)^3, p^4 + 1, p^3 - 2]:
    F = f.factor()
    print(F, "|", F.unit(), sum(k*g.degree() for g, k in F) == f.degree())
for f in [1.0*p^4 - 1, (1.0*p + 1)^2*(p - 1), (p - 1)^2*(p + 1)^3, 3*p^4 - 3]:
    print(f.factor().value() == f)
C.<p,q> = CC[]
print(((p - 1)^2*(p + 1)).factor(), "|", (p^2 + 1).factor())

print("# division by zero with zero divisors")
Z.<a,b> = Zmod(6)[]
for f in [lambda: a.quo_rem(Z(0)), lambda: a//Z(0), lambda: a%Z(0), lambda: a//0, lambda: Z(0)//Z(0), lambda: a//(a + b), lambda: (a^2*b)//a,
          lambda: x//R(0), lambda: s%S(0), lambda: u.quo_rem(U(0))]:
    refused(f)

print("# fractional powers over finite fields")
G.<g,h> = GF(4, "z")[]
z = G.base_ring().gen()
W.<k,l> = GF(9, "c")[]
c = W.base_ring().gen()
for f in [lambda: (4*u^2)^(1/2), lambda: ((2*u + 2)^2)^(1/2), lambda: (3*u^2)^(1/2), lambda: (6*u^3)^(1/3), lambda: ((3*u + v)^3)^(1/3),
          lambda: (2*u^2 + u)^(1/2), lambda: (4*u^2).nth_root(2), lambda: ((3*u + v + 1)^3).nth_root(3), lambda: (2*u^7).nth_root(7),
          lambda: U(4)^(1/2), lambda: U(3).nth_root(2), lambda: ((z*g + h)^2)^(1/2), lambda: ((z*g + h)^3).nth_root(3),
          lambda: ((c*k + l)^2).nth_root(2), lambda: (u^14)^(1/14)]:
    refused(f)
print([[a.nth_root(k) for a in GF(q, "w") if a and a^((q - 1)/gcd(k, q - 1)) == 1] for q, k in ((13, 2), (13, 4), (25, 3), (16, 5), (27, 2), (31, 6))])
print(GF(13)(4).nth_root(-2), GF(7)(1).nth_root(3), GF(10^9 + 7)(4).nth_root(2), GF(2^61 - 1)(27).nth_root(3))
E.<e> = GF(3)[]
print(((e + 1)^2).nth_root(2), "|", (4*(polygen(GF(101)) + 1)^2).nth_root(2))

print("# comparison over extension fields")
M.<m,n> = QuadraticField(2, "d")[]
d = M.base_ring().gen()
# (either order holds; Sage has both, see the deviations file)
print((c + 1)*k < c*k or c*k < (c + 1)*k, (d + 1)*m < d*m or d*m < (d + 1)*m)
print(k < c*k, c*k < k, k < l, l < k, 2*k < k, k < 2*k, W(1) < W(c), W(c) < W(1), W(2) < W(1), c*k > W(0), k <= c*k)
print(m < d*m, d*m < m, 2*m < d*m, 3*m < 2*m, -d*m < d*m, M(d) < M(1), M(1/2) < M(d))

print("# roots over inexact fields")
for B in (RR, CC, RDF, CDF, RealField(100)):
    P.<p,q> = B[]
    for f in [lambda: (2*p^2).nth_root(2), lambda: (4*p^2).nth_root(2), lambda: (p^2).nth_root(2), lambda: (8*p^3).nth_root(3),
              lambda: (16*p^2).nth_root(2), lambda: (2*p^2 + p).nth_root(2), lambda: (p^3).nth_root(2), lambda: P(4).nth_root(2),
              lambda: (4*p^2)^(1/2), lambda: (2*p^2)^(1/2)]:
        refused(f)
    # (the whole root is checked, not only its trailing coefficient)
    for base, order in [(5*p + 2, 2), (5*p + 1/2, 2), (3*p + 2, 4), (3*p + 2, 3), (5*p + 2, 3)]:
        refused(lambda: ((base^order).nth_root(order) == base, (base^order).nth_root(order)^order - base^order))

print("# gcd and lcm over number fields")
f = 2*m + 3*n
print(f.gcd(f), "|", f.lcm(f), "|", f.gcd(2*f), "|", (f*m).gcd(f*n), "|", f.lcm(m), "|", (2*m).lcm(4*m*n), "|", (d*m).gcd(d*m), "|", (d*m).lcm(m))
f = d*m + n
print(f.gcd(f*(m + 1)), "|", f.lcm(f*(m + 1)), "|", (m^2 - 2*n^2).gcd(m - d*n), "|", (m^2 - 2*n^2).lcm(m - d*n), "|", M(2).gcd(M(4)), "|", M(2).lcm(m))
f = d*m + d*n
print(f.gcd(f), "|", f.lcm(f), "|", f.gcd(m + n), "|", ((1 + d)*f).gcd(f), "|", (f/3).gcd(6*f*m), "|", (2*m/3).gcd(4*m), "|", f.gcd(M(0)))
print((2*x + 3*y).lcm(2*x + 3*y), "|", (2*u + 3*v).gcd(2*u + 3*v), "|", (c*k).lcm(c*k))

print("# rational scalars")
for f in [lambda: u + QQ(2), lambda: QQ(2) + u, lambda: u - QQ(2), lambda: QQ(2)*u, lambda: u/QQ(2), lambda: QQ(2)/u, lambda: u//QQ(2),
          lambda: u + 2, lambda: u/2, lambda: a + QQ(1), lambda: a/QQ(1), lambda: (1/u)*QQ(2), lambda: k*QQ(2),
          lambda: (s*QQ(2)).parent(), lambda: (QQ(2) + s).parent(), lambda: (s - QQ(2)).parent(), lambda: (s*QQ(0)).parent(),
          lambda: (s*2).parent(), lambda: s/QQ(2), lambda: ((1/s)*QQ(2)).parent(), lambda: s//QQ(2), lambda: QQ(2)//s,
          lambda: (m*QQ(2)).parent()]:
    refused(f)

print("# a number divided by a polynomial")
for f in [lambda: 0.5/u, lambda: (1/2)/u, lambda: (1/2)/s, lambda: ((1/2)/s).parent(), lambda: (0.5/x).parent(), lambda: (1/2)/x,
          lambda: d/m, lambda: d/x, lambda: (d/s).parent(), lambda: GF(7)(3)/s, lambda: GF(7)(3)/x, lambda: GF(5)(3)/u, lambda: GF(7)(3)/u,
          lambda: RDF(1)/u, lambda: CC(1)/x, lambda: QQbar(2)/u, lambda: float(0.5)/u, lambda: "3"/x, lambda: None/x, lambda: QQ(0)/u,
          lambda: (1/2)/a, lambda: 2/R(2), lambda: QQ(1/2)/S(2), lambda: (1/S(2)).parent(), lambda: 0.5/U(2), lambda: 1/U(0),
          lambda: (1/2)//s, lambda: 2//u, lambda: 3//S(2), lambda: d//m, lambda: RDF(2)//s, lambda: 3 % x, lambda: 3 % S(2),
          lambda: d % m, lambda: QQ(2) % x, lambda: (1/2) % s, lambda: GF(7)(3) % u, lambda: 1.5 % x, lambda: RDF(2) % s]:
    refused(f)

print("# division by a polynomial in one variable over a finite field")
A = GF(7)["x"].gen()
for f in [lambda: (7*x + 1)/(A + 1), lambda: (x/7)/(A + 1), lambda: (7*x + 7)/(A + 1), lambda: (7*x + 1)*(A + 1), lambda: (7*x + 1) + (A + 1),
          lambda: x/(1/A), lambda: (7*x + 1)/GF(7)["w"].gen(), lambda: s/(A + 1), lambda: s/(X + 1), lambda: (x^2 - 1)/(X + 1)]:
    refused(f)

print("# constant factors")
print(R(6).factor()[0][0].parent(), "|", R(2).factor()[0][0].is_prime(), "|", R(6/5).factor(), "|", R(6/5).factor()[0][0].parent(), "|", R(12).factor().value().parent())
print(S(6).factor()[0][0].parent(), "|", (2*s).factor()[0][0].parent(), "|", (6*s).factor()[2][0].parent(), "|", (6*s*t).factor().value() == 6*s*t)
print(R(-12).factor(), "|", S(-6).factor(), "|", (6*s).factor(), "|", (6*x).factor(), "|", R(-1).factor(), "|", R(12).factor().unit().parent(), "|", U(3).factor())
print(list(R(-12).factor()), "|", list((6*s^2).factor()), "|", latex(R(12).factor()), "|", latex((6*s).factor()), "|", is_prime(R(2).factor()[0][0]))
print((x^2)^(x/x), "|", x^(x/x))
