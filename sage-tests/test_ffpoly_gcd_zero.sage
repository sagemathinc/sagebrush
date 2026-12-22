# gcd and xgcd over finite fields with a zero argument: over GF(p), p < 2^64,
# and over extension fields the other argument comes back unchanged; over a
# larger prime field it is made monic (p = 2^64 - 59 and 2^64 + 13 are the
# primes on either side; 2^63 + 29 is past the engine's word-size limit)
for q in (2, 3, 7, 2^61 - 1, 2^63 - 25, 2^63 + 29, 2^64 - 59, 2^64 + 13, 10^20 + 39, 4, 9, 49):
    F = GF(q, 'a')
    R = PolynomialRing(F, 'y'); y = R.gen()
    c = F(-1)
    for f in (R(0), R(c), c*y + 1, c*y^3 + y):
        for u, v in ((f, R(0)), (R(0), f)):
            r = u.xgcd(v)
            print(q, '|', u, '|', v, '|', u.gcd(v), '|', r, r[0] == r[1]*u + r[2]*v, all(w.parent() is R for w in r))
    print(q, (c*y + 1).gcd(c*y + 1), (c*y + 1).xgcd(R(c)), R(c).xgcd(R(c)))
R.<x> = GF(7)[]
print(gcd(R(3), R(0)), gcd(R(0), 3*x), xgcd(3*x, R(0)), (3*x + 1).lcm(3*x + 1), (3*x + 1).inverse_mod(x^2 + 1))
print((R(0) / (3*x + 1)), (3*x) / (3*x + 1), (3*x^7 + 1).is_squarefree())
