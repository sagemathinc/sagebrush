# Uniformizers: valuation 1 at P, by factorization and by membership; at the other primes >= 0, or <= 0.
x = polygen(QQ, 'x')
for f in [x^3 + 8*x + 6, x^3 - 3*x^2 + 2*x + 40, x^3 - 242, x^4 - 2, x^2 - 1/12]:
    K = NumberField(f, 'a')
    one = K.ideal(1)
    n = 0
    for P in K.primes_above(2) + K.primes_above(3) + K.primes_above(5) + K.primes_above(7):
        u = K.uniformizer(P)
        v = K.uniformizer(P, others="negative")
        ok = u in P and u not in P^2 and u.is_integral()
        J = P/K.ideal(v)
        ok = ok and J.is_integral() and J + P == one
        ok = ok and all((e == 1) if Q == P else (e > 0) for Q, e in K.ideal(u).factor())
        ok = ok and all((e == 1) if Q == P else (e < 0) for Q, e in K.ideal(v).factor())
        n += 1 if ok else 1000
    print(f, n)
K = NumberField(x^3 + 4*x + 6, 'a')
for bad in [lambda: K.uniformizer(K.ideal(6)), lambda: K.uniformizer(K.prime_above(5), others="both")]:
    try:
        bad(); print("no error")
    except ValueError:
        print("ValueError")
