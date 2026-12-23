# powers of polynomials whose size is known at once: monomials, constants and units of ZZ[x], QQ[x], Zmod(n)[x], GF(q)[x]
R.<x> = ZZ[]; Q.<y> = QQ[]
f = x^1000000
print(f.degree(), f[1000000], f[0], f.parent() is R)
print((-2*x^3)^5, (-2/3*y)^3, (2/3*y^2)^2, (x + 1)^0, x^1, (2*x + 3)^1)
print(R(3)^7, Q(1/2)^5, R(0)^(10^15), R(0)^0, R(-1)^(10^9 + 1), R(-1)^(10^9), R(1)^(10^15))
print((R(3)^7).parent() is R, (Q(1/2)^5).parent() is Q, ((2/3*y^2)^2).parent() is Q)
g = (x + 1)^2048
print(g.degree(), g(1) == 2^2048, g[1024] == binomial(2048, 1024))
h = (y/3 - 1/2)^300
print(h.degree(), h(3) == (1/2)^300, h[1] == 300*(1/3)*(-1/2)^299)
print((R(2)^(2^20))[0] == 2^(2^20))
# nilpotent coefficients: the degree stays small whatever the exponent
A.<e> = Zmod(4)[]; B.<t> = Zmod(12)[]
print((2*e + 1)^(2^20), (2*e)^5, (2*e + 1)^3, (6*t^2 + 1)^(10^6), ((6*t^2 + t + 1)^4).degree())
F.<w> = GF(7)[]
print((w^3)^5, (3*w)^4, (w + 1)^7, ((w + 1)^(7^5)).degree())
K.<i> = QuadraticField(-1); N.<n> = K[]
print((n + i)^3, (n^2)^4)
print(factor((2^521 - 1)^11) == Factorization([(2^521 - 1, 11)]), factor(-12*(2^127 - 1)^4))
print(factor((2^127 - 1)^3*(2^89 - 1)^3) == Factorization([(2^89 - 1, 3), (2^127 - 1, 3)]))
