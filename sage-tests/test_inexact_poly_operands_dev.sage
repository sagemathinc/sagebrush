# A polynomial over AA or QQbar before a characteristic polynomial over a real or complex field, and powers with a modulus
def r(f):
    try: return f()
    except Exception as e: return type(e).__name__
for F in (RR, CDF):
    p = matrix(F, [[2, 1], [0, 3]]).charpoly(); q = matrix(F, [[2, 0], [0, 5]]).charpoly(); x = p.parent().gen(); f = AA['x']([-4, 0, 1])
    print(1, gcd(f, p), '|', gcd(p, f), '|', lcm(f, p), '|', f.resultant(p))
    print(2, r(lambda: inverse_mod(f, p)))
    print(3, pow(x, -1, x^2 + 1), '|', r(lambda: pow(p, -1, q)), '|', r(lambda: pow(p, 2, 0*x)))
print(4, r(lambda: p/QQbar['x']([1, 1])), '|', r(lambda: matrix(RR, [[2]]).charpoly()/QQbar['x']([1, 1])), '|', r(lambda: lcm(True, p)))
print(5, r(lambda: p // AA['x']([1, 1])), '|', r(lambda: p // AA(0)), '|', r(lambda: p // QQbar(-1).sqrt()))
x = RR['x'].gen(); m = QuadraticField(-1, 'i')['x']([QuadraticField(-1, 'i').gen(), 1]); w = CyclotomicField(4, 'w')['x']([CyclotomicField(4, 'w').gen(), 1])
print(6, (x + 3).inverse_mod(m), '|', (x^3).pseudo_quo_rem(m))
print(7, pow(x, 2, w), '|', x.resultant(w), '|', (x^2 + 1).gcd(w))
print(8, r(lambda: pow(0*x, -1, x)), '|', r(lambda: AA['x']([1, 1]).inverse_mod(x + 3)), '|', r(lambda: inverse_mod(AA(1), x + 3)), '|', r(lambda: (AA['x'](3)).inverse_mod(x + 3)))
g = 7*x - 1000000
print(9, ((g*x)/(g*(x - 1))).partial_fraction_decomposition(), '|', ((g*x^4 + g)/(3*g)).partial_fraction_decomposition())
