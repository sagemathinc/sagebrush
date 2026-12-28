# Characteristic polynomials over real and complex fields: powers with a modulus, Sylvester
# matrices, polynomials over AA and QQbar as either operand, numbers of AA and QQbar, True.
def r(f):
    try: return f()
    except Exception as e: return type(e).__name__
for F in (RR, RDF, CC, CDF, RealField(100)):
    print(F)
    p = matrix(F, [[2, 1], [0, 3]]).charpoly(); q = matrix(F, [[2, 0], [0, 5]]).charpoly(); x = p.parent().gen()
    print(pow(p, 3, q), '|', pow(p, 0, q), '|', pow(x^3 - 1, 5, x^2 + 1), '|', pow(p, 3, x^0), '|', pow(p, 3, 2), '|', pow(p, 2, None))
    print(pow(p, 3, QQ['x']([1, 1])), '|', pow(p, QQ(2), q), '|', r(lambda: pow(p, 1/2, q)), '|', r(lambda: pow(p, 2, 'x')))
    print(p.sylvester_matrix(q, x) == p.sylvester_matrix(q) == p.sylvester_matrix(q, variable=x) == p.sylvester_matrix(q, None))
    print(p.sylvester_matrix(q, x))
    print(p.sylvester_matrix(QQ['x']([1, 1]), QQ['x'].gen()).det(), r(lambda: p.sylvester_matrix(0*x, x)))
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
print(xgcd(QuadraticField(3, 'a').gen(), x - 1), xgcd(QuadraticField(3, 'a').gen(), 0*x))
# common factors whose monic form is rounded; a small entry beside large ones
for F in (RR, RDF, RealField(100)):
    t = F['x'].gen(); g = 7*t - 1000000
    print(((g*t^4)/g).partial_fraction_decomposition(), ((g*t)/g).partial_fraction_decomposition())
print(matrix(RR, [[1, 0, 0], [2^(-30), 2, 1], [1, 0, 3]]).minpoly())
# number fields: with an embedding in the complex numbers, in the real numbers, without one
p = matrix(RR, [[2, 1], [0, 3]]).charpoly(); y = polygen(QQ, 'y')
for K, L in ((QuadraticField(-1, 'i'), (RR, CC, RDF, CDF, RealField(100))), (QuadraticField(8, 's'), (RR, CC)), (NumberField(y^2 + 1, 'e'), (RR, CC, RDF)), (CyclotomicField(2, 'u'), (RR, CC, RDF)), (NumberField(y^3 - 2, 'h', embedding=QQbar(2)^(1/3)), (RR, RDF))):
    m = K['x']([K.gen(), 1]); print(K)
    for F in L:
        t = F['x'].gen()
        print(r(lambda: (pow(t, 2, m), pow(t, 2, m).parent())), '|', r(lambda: t.sylvester_matrix(m, t).det()), '|', r(lambda: (t.gcd(m), t.resultant(m), xgcd(m, t), xgcd(t, m))), '|', r(lambda: (t^2 + 1).gcd(m)), '|', r(lambda: t.lcm(m)))
# the power of a constant is one, in its own ring, whatever the modulus is
for A in (AA, QQbar, RealField(100)):
    a = A['x'](2^53 + 1)
    for m in (p, p^0, 0*p + 2, a, a - 1, A['x'].gen()^2 + 1):
        print(r(lambda: (pow(a, 1, m)[0] - 2^53, pow(a, 1, m).parent())), '|', r(lambda: pow(a, 0, m)), '|', r(lambda: (pow(a, 2, m) - a^2, pow(a, 2, m).parent())), '|', r(lambda: pow(a, 1/2, m)))
print(pow(RR['x'](2), 3, RR['x'](2)), pow(RR['x'](2), 3, x), pow(RR['x'](2), -1, x), power_mod(RR['x'](2), 3, RR['x'](2)))
print([power_mod(AA['x'](3), k, m) for k in (0, 1, 2) for m in (AA['x'](7), 7, AA['x'].gen(), p)])
# exponents that are no integers, with a modulus that is a unit
for m in (x^0, 0*x + 3, p, x):
    print([r(lambda: pow(b, e, m)) for b in (p, p^0, AA['x'].gen(), AA['x'](2)) for e in (1/2, 0.5, 2.0, CC(2), None, 'a', True)])
# numbers of AA and QQbar have their own inverse
for m in (p, x + 1, x^0, AA['x']([1, 1]), QQ['x'].gen(), GF(7)['x'].gen(), CDF['x'].gen(), PolynomialRing(RR, 'x', sparse=True).gen()):
    print([r(lambda: inverse_mod(c, m)) for c in (AA(2), QQbar(-1).sqrt(), AA(2).sqrt(), QQbar(3))], r(lambda: inverse_mod(AA(2), m).parent()))
print([inverse_mod(c, m) for c in (QQ(2), QQ(-3/2)) for m in (p, x + 1, x^0, CDF['x'].gen())])
# sparse beside dense; the fields of different precision
R = [F['x'] for F in (RR, RealField(100), RDF, AA, QQbar)] + [PolynomialRing(F, 'x', sparse=True) for F in (RR, CC, AA)]
for P in R:
    for Q in R:
        if P.base_ring() in (RR, CC, RDF) or P.base_ring() is RealField(100) or P.base_ring() in (AA, QQbar) and Q.base_ring() in (RR, CC, RDF):
            f = P([3, 2, 1]); h = Q([1, 1])
            print(gcd(h, f).parent(), (h + f).parent() is (f + h).parent(), (h*f).parent().is_sparse(), pow(f, 2, h).parent().is_sparse(), lcm(f, h).parent() is gcd(f, h).parent(), f.sylvester_matrix(h).parent())
# a polynomial over AA or QQbar first
for A in (AA, QQbar):
    h = A['x']([1, 1]); u = A['x'].gen()
    print(' | '.join(str(r(k)) for k in (lambda: h.sylvester_matrix(p, x).det(), lambda: h.sylvester_matrix(p), lambda: h.pseudo_quo_rem(p), lambda: h.pseudo_quo_rem(h), lambda: p.pseudo_quo_rem(h))))
