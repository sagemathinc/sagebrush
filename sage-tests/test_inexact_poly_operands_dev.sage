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
