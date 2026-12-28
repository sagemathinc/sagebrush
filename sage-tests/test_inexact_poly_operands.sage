# Characteristic polynomials over real and complex fields: powers with a modulus, Sylvester
# matrices, polynomials over AA and QQbar as either operand, numbers of AA and QQbar, True.
def r(f):
    try: return f()
    except Exception as e: return type(e).__name__
for F in (RR, RDF, CC, CDF, RealField(100)):
    print(F)
    p = matrix(F, [[2, 1], [0, 3]]).charpoly(); q = matrix(F, [[2, 0], [0, 5]]).minpoly(); x = p.parent().gen()
    print(pow(p, 3, q), '|', pow(p, 0, q), '|', pow(x^3 - 1, 5, x^2 + 1), '|', pow(p, 3, x^0), '|', pow(p, 3, 2), '|', pow(p, 2, None))
    print(pow(p, 3, QQ['x']([1, 1])), '|', pow(p, QQ(2), q), '|', r(lambda: pow(p, 1/2, q)), '|', r(lambda: pow(p, 2, 'x')))
    print(p.sylvester_matrix(q, x) == p.sylvester_matrix(q) == p.sylvester_matrix(q, variable=x) == p.sylvester_matrix(q, None))
    print(p.sylvester_matrix(q, x))
    print(p.sylvester_matrix(QQ['x']([1, 1]), QQ['x'].gen()).det(), r(lambda: p.sylvester_matrix(0*x, x)))
    print(q[1] + 7, q[0] - 10)
    for A in (AA, QQbar):
        f = A['x']([-4, 0, 1]); g = A['x']([1, 1]); h = A['x']([-2, 1])
        for k in (lambda: (gcd(h, p), gcd(p, f), h.gcd(p), gcd([h, p]), gcd(g, p), gcd(h, p).parent()),
                  lambda: (lcm(h, p), h.lcm(p) == lcm(p, h), xgcd(g, x - 1), f.xgcd(x) == xgcd(f, x)),
                  lambda: (inverse_mod(g, x^2 + 1), g.inverse_mod(x^2 + 1), inverse_mod(x, g)),
                  lambda: (pow(g, 3, x^2 + 1), pow(x, 3, g), power_mod(p, 2, g), p % g, f % p, f.quo_rem(x - 1), p.resultant(g)),
                  lambda: (f*p == p*f, p + g, g - p)):
            print(r(k))
    for u in (True, AA(2), AA(0), QQbar(4), QQbar(-1).sqrt()):
        print(u, '|', gcd(p, u), '|', lcm(p, u), '|', xgcd(p, u), '|', gcd(u, p), '|', p*u, '|', p + u, '|', r(lambda: p % u))
print(p/AA['x']([1, 1]), '|', AA['x']([1, 1])/p)
x = RR['x'].gen()
f = matrix(RR, [[2, 0], [0, 3]]).charpoly()/matrix(RR, [[2, 0], [0, 5]]).charpoly()
print((1/(x - 1)*f).partial_fraction_decomposition())
# gaps in the degrees, a leading coefficient that isn't 1, a constant
print((x^6 + 1).subresultants(x^3 + 1), (x^7 + 1).subresultants(x^4 + x^2))
print((x/2 + 1/4).pseudo_quo_rem(3*x^3 + 1/2), (3/2*x^3 + 1/4).pseudo_quo_rem(3/4*x + 1/2))
print((x + 1).inverse_mod(x^2), (x^2).is_gen(), x.is_gen(), x.monomial_coefficient(x), (x^2).monomial_coefficient(x))
# a number of a number field first
print(xgcd(QuadraticField(2, 'a').gen(), x - 1), xgcd(QuadraticField(2, 'a').gen(), 0*x))
