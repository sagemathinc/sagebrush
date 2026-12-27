# polynomials of more than 2^20 coefficients: made, converted, added, multiplied, raised to powers
n = 2^20
Q.<x> = QQ[]; Z.<t> = ZZ[]; T.<y> = Q[]; S.<r> = RR[]; G.<g> = GF(7)[]; M.<m> = Zmod(12)[]
A = QQ['x,z']; X = A.gen(0)
def show(f): print(f.degree(), f[f.degree()], f[0], f[f.degree() - 1], f.parent())
for f in (x^n, x^(2^21), t^n, y^n, r^n, g^n, m^n, (3*g)^n): show(f)
for f in (x.shift(n), x.reverse(n), t.shift(n), g.shift(n), Q(X^n), Q({n: 1}), Z({n: 5, 3: -2}), Q([1]*(n + 1)), Z(range(n + 3))): show(f)
for f in ((x + 1)^3*x^(n - 2), (t^n - 1)*(t + 1), (g^n + 3)*(g + 1)): show(f)
f = Z(range(n + 3)); h = t^n + t + 1
print(f - f == 0, (f + h)[n], (h - f)[n + 2], (3*f)[n], (-f)[n + 1], h - t^n, f(1) == sum(range(n + 3)))
print((x^n + x/2) - x^n, (g + 1)^(7^6) == g^(7^6) + 1, ((g + 1)^(7^6 - 1))(1) == GF(7)(2)^(7^6 - 1))
x0 = SR.var('x0'); print(QQ['x0'](x0^n + 1).degree(), RR['x0'](x0^n).degree())
# powers whose coefficients are long
p = (t + 1)^4096; print(p.degree(), p(1) == 2^4096, p[2048] == p[2047]*2049/2048, p[1])
p = (x/3 - 1/2)^2000; print(p.degree(), p(3) == (1/2)^2000, p[1] == 2000*(1/3)*(-1/2)^1999, p[2000] == 1/3^2000)
p = (3*t^2 - 5*t + 7)^500; print(p(1) == 5^500, p(-1) == 15^500, p[0] == 7^500, p[1] == -2500*7^499, p[1000] == 3^500)
print((t - 1)^7, (2/3*x - 1)^5, (x^3 - x)^4, (1 - t)^6)
# products modulo n of long lists, against the values at a point
for n1 in (7, 12, 2^61 - 1, 10^20):
    R.<z> = Zmod(n1)[]; a = R([(k^2 + 1) % n1 for k in range(40000)]); b = R([(3*k + 2) % n1 for k in range(50000)]); c = a*b
    print(c.degree(), c[0], c[1], c[45000], c[89990], c(3) == a(3)*b(3))
# long sums: integers, fractions, different lengths
for (u, v) in ((5000, 9000), (9000, 5000), (6000, 6000)):
    a = Z([k^3 - 7 for k in range(u)]); b = Z([5 - k for k in range(v)]); c = QQ['t']([QQ(k)/6 for k in range(v)])
    print((a + b).degree(), (a - b).degree(), sum(a + b) == sum(a) + sum(b), (a - b)[8000], (b - a)[8000], (a + c)[5500], (c - a)[5500], (a - a).degree(), (0*a).degree(), (a - (a - 1)), (c*6)[4000], (a/3)[4001])
# values, a derivative of a polynomial too long for one call of the engine
f = (t + 1)^11000; print(f.degree(), f(1) == 2^11000, f(1/2) == (3/2)^11000, parent(f(-1)), parent(f(1/2)))
d = f.derivative(); print(d.degree(), d[0], d[1] == 11000*10999, d(1) == 11000*2^10999, d.parent() is f.parent())
# powers of one term, over fields whose zero is an element of its own; c^e may be 0 modulo n
K.<a> = NumberField(QQ["X"].gen()^2 + 5); N.<y> = K[]; C.<w> = CC[]; F.<b> = PolynomialRing(GF(9, 'c')); M8.<e> = Zmod(8)[]
for f in ((a*y)^3, y^4, (2*y^2)^3, w^5, (-w)^3, (2*w^2)^2, r^4, (3*r)^2, r^0, (GF(9, 'c').gen()*b)^5, b^8, (3*g^2)^4, (2*e)^2, (2*e)^3, (2*e)^5, (3*e^2)^3, (2*e + 4*e^2)^2): print(f, "|", f.degree(), f.parent())
print((y^(2^12))(a) == a^(2^12), (g^(2^14)).degree(), ((3*g)^(2^14))(1) == GF(7)(3)^(2^14))
# the signs of zero in powers of one term
def sg(x): return str(float(x)) + ("" if abs(float(x)) else " %d" % copysign(1, float(x)))
from math import copysign
for F in (CDF, CC, ComplexField(100)):
    P = F['t']
    for c in (F(1), F(1, -0.0), F(1, 0), F(-1), F(0, 1), F(-1, -0.0)):
        print(F, c, [[(sg(z.real()), sg(z.imag())) for z in (P([0, c])^k).list()[-1:]] for k in (1, 2, 3, 4, 7)])
for F in (RR, RealField(100), RealField(4)):
    P = F['t']
    for v in ([0, 1], [F('-0.0'), 1], [0, F('-0.0'), 1], [F('-0.0'), 0, 1]): print(F, v, [[sg(z) for z in (P(v)^k).list()] for k in (1, 2, 3)])
R4 = RealField(4)['x']; f = R4['y']([0, R4(3/2)]); print(float((f^11)[11][0]))
# products modulo n whose integers are multiplied in parts, or made in parts; a power whose last products are
R.<z> = Zmod(10^2000)[]; a = R([-k^2 - 1 for k in range(5000)]); b = R([3*k - 2 for k in range(3000)]); c = a*b; d = b*a
print(c.degree(), c == d, c(1) == a(1)*b(1), c(3) == a(3)*b(3), c(-1) == a(-1)*b(-1), [ZZ(c[k]) % 10^9 for k in (0, 1, 2499, 2500, 2501, 5499, 7997, 7998)])
R.<z> = Zmod(10^20000)[]; a = R([-k^2 - 1 for k in range(2100)]); b = R([3*k - 2 for k in range(30)]); c = a*b
print(c.degree(), c == b*a, c(1) == a(1)*b(1), c(-1) == a(-1)*b(-1), [ZZ(c[k]) % 10^9 for k in (0, 1, 1049, 1050, 1051, 1079, 1080, 2127, 2128)])
f = (3*t - 1)^8000; print(f.degree(), f(1) == 2^8000, f(-1) == 4^8000, f[8000] == 3^8000, f[1], [f[k] % 10^9 for k in (2, 3999, 4000, 4001, 7999)])
