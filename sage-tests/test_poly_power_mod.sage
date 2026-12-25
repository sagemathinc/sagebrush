# inverse_mod and power_mod of polynomials in one variable: the common ring,
# the exponents, and what is refused, over ZZ, QQ, GF(7), Z/6, QQ(sqrt(2)), AA and QQbar.

def T(f):
    try:
        r = f()
    except Exception as e:
        return type(e).__name__
    return "%s in %s" % (r, parent(r).base_ring())

R.<x> = QQ[]; Z.<z> = ZZ[]; G.<g> = GF(7)[]; D.<d> = Zmod(6)[]; K.<a> = QuadraticField(2); S.<t> = K[]
A.<u> = AA[]; y = QQ['u'].gen(); V = QQbar['u'].gen(); i = QQbar(-1).sqrt()
half = (2*x - 1).roots()[0][0]; one = (x + 1).roots()[0][0]
for P, Q in (((x, 2*x + 1, R(2), R(0)), (x, 2*x + 1, x^2 + 1, x^2, R(2), R(0), 3, 0)),
             ((z, 2*z + 1, 2*z^2 + 1, Z(1), Z(2), Z(0)), (z, 2*z + 1, z^2 + 1, 2*z^2 + 2*z + 1, 2*z^2 + 2, Z(-1), Z(0), 2, 3, 0)),
             ((g, g + 3, G(3), G(0)), (g, g^2 + 1, 2*g^2 + 3, G(3), G(0), 1, 0)),
             ((d, 2*d + 1, D(5)), (d, 2*d^2, d^2 + 1, D(5), D(2), D(0), 0)),
             ((t, a*t + 1, S(a), S(0)), (t, t^2, t^2 - a, S(2), S(0), 3, 0)),
             ((u, u + 1, A(0)), (u, u^2 + 1, y^2 + 1/2, V^2 + i, V^2 + 1, 0*V, A(2))),
             ((V, V + i), (u, u^2 + 1, y^2 + 1/2, V^2 + i, 0*u)),
             ((y, y + 1), (y^2 + 1/2, V^2 + 1))):
    print("#", P[0].parent())
    for p in P:
        for m in Q:
            if m != 0 or parent(m) is not ZZ or P[0].parent() is not A:
                print(p, "|", m, "|", T(lambda: inverse_mod(p, m)), "|", *[T(lambda: power_mod(p, k, m)) for k in (-1, one, -2, 0, 3, half)])
print("# an integer to a power modulo a polynomial, and other exponents")
for m in (x^2, z^2 + 1, 2*g, t^2 + 1, u^2 + 1):
    print([T(lambda: power_mod(3, k, m)) for k in (-1, 0, 2)])
print([T(lambda: power_mod(g, k, g^2 + 1)) for k in (QQ(-3), SR(2), GF(7)(2), True, 1.5, pi, 10^30)])
print("# the modulus is converted into the ring of the polynomial")
for f in (lambda: inverse_mod(g, [g^2 + 1]), lambda: inverse_mod(x, [x^2 + 1]), lambda: inverse_mod(x, "x^2 + 1"), lambda: inverse_mod(t, "t^2 + a"),
          lambda: inverse_mod(x, 1/2), lambda: inverse_mod(x, t^2 + 1), lambda: inverse_mod(z, x), lambda: inverse_mod(z, g + 1),
          lambda: inverse_mod(ZZ['x'].gen(), x^2 + 1), lambda: inverse_mod(ZZ['x'].gen(), x^2 + 1/2), lambda: inverse_mod(x, ZZ['x'].gen()^2 + 1),
          lambda: inverse_mod(y, V^2 + i), lambda: power_mod(g, 2, [g]), lambda: power_mod(x, 2, a), lambda: power_mod(x, 2, z)):
    print(T(f))
