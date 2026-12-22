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
print(u < v, 3*u < 4*u, sorted([6*u, u, v, 2*v]))
N.<m,n> = NumberField(polygen(QQ)^3 - 2, "c")[]
c = N.base_ring().gen()
print(c*m < m, c*m < -c*m, 3*m < c*m, (1 - c)*m < -2*m, m < m - c, m < m - 1, sorted([c*m, n, m, -m, c^2*n, 2*m]))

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
