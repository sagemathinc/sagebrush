# lcm of univariate polynomials over QQ is monic, as Sage's (#3133); over ZZ
# it is the product over the gcd (a positive leading coefficient), as Sage's
R.<x> = QQ[]
print((x^2/2 - 1).lcm(x/3 + 1), (2*x^2 + 4).lcm(3*x - 3))
print(lcm(2*x + 2, 3*x - 3), lcm([2*x, 4*x^2 + 4]), lcm(-x + 1, x + 1))
print((-3*x^2).lcm(-x), R(2).lcm(R(3)), R(-5).lcm(x + 1/2))
print(R(0).lcm(x + 1), (2*x).lcm(R(0)), R(0).lcm(R(0)))
f = (x - 1/2)^2*(3*x + 1); g = (2*x - 1)*(x^2 + 1)
h = f.lcm(g)
print(h, h.parent(), h % f == 0, h % g == 0)
S.<y> = ZZ[]
print((2*y + 2).lcm(3*y - 3), (-2*y).lcm(S(3)), (-y).lcm(-y), lcm(S(-4), S(6)))
print(S(0).lcm(y), (-4*y^2 + 4).lcm(-6*y - 6), lcm([2*y, -3*y^2, 4]))
for a, b in [(2*y, 3*x), (3*x, 2*y)]:
    try:
        k = a.lcm(b)
        print(k, k.parent())
    except Exception as e:
        print(type(e).__name__)
# one polynomial in a list is 1's lcm with it (monic over QQ); an operand
# that is not a compatible polynomial or number is refused, a zero included;
# ZZ and QQ polynomials in the same variable coerce (Codex review of #16259)
T.<w> = QQ[]
z = PolynomialRing(ZZ, 'x').gen()
for f in [lambda: lcm([2*x]), lambda: lcm((-x + 2,)), lambda: lcm([-2*y]), lambda: lcm([S(-4)]), lambda: lcm([R(0)]),
          lambda: (2*z).lcm(3*x), lambda: (3*x).lcm(2*z), lambda: R(0).lcm(z), lambda: R(0).lcm(R(0)), lambda: S(0).lcm(S(0)),
          lambda: R(0).lcm(PowerSeriesRing(QQ, 't').gen()), lambda: x.lcm(PowerSeriesRing(QQ, 't')(0)), lambda: R(0).lcm(1/w),
          lambda: R(0).lcm(PolynomialRing(QQ, 'a,b').gen(1)), lambda: R(0).lcm(3), lambda: R(0).lcm(1/2), lambda: (2*x).lcm(QQ(0))]:
    try:
        k = f()
        print(k, k.parent())
    except Exception as e:
        print(type(e).__name__)
# one listed polynomial is normalized directly, without a product: huge
# coefficients pass (Codex review of #16259, round 2)
for f in [x^4096 + 1/2^65536, x^4096 + 2^65536, 3*x^4096 + 1/2^65536, S(-3)*y^4096 + 2^65536]:
    g = lcm([f])
    print(g == f, g == f.monic() if g.parent().base_ring() is QQ else g == f, g.parent())
