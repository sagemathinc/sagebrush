# K(S, m): valuations outside S are multiples of m; the order from the unit rank, roots of unity and S-classes; and
# the generators are independent, by the m-th power residue symbols (m prime) at primes of degree one.
x = polygen(QQ, 'x')


def independent(K, gens, m):
    rows, rank, p = [], 0, 60
    while rank < len(gens) and p < 5000:
        p = next_prime(p)
        if p % m != 1:
            continue
        for Q in K.primes_above(p, degree=1):
            F = Q.residue_field()
            if any(K.ideal(g).valuation(Q) for g in gens):
                continue
            z = next(t for t in (F(k)^((p - 1)//m) for k in range(2, p)) if t != 1)
            new = rows + [[next(j for j in range(m) if z^j == F(g)^((p - 1)//m)) for g in gens]]
            if matrix(GF(m), new).rank() > rank:
                rows, rank = new, rank + 1
    return rank == len(gens)


for f, ps, m in [(x^3 + 10*x + 5, [], 2), (x^3 + 10*x + 5, [2, 5], 2), (x^3 + 4*x + 6, [], 3), (x^2 + 3299, [], 3), (x^2 - 79, [5], 3), (x^2 + 3, [2], 3),
                 (x^3 - 7, [], 3), (x^3 - 11, [2], 2), (x^3 + 12*x + 3, [2], 2), (x^4 + x^3 + x^2 + x + 1, [5], 5)]:
    K = NumberField(f, 'a')
    S = [P for p in ps for P in K.primes_above(p)]
    gens, orders = K.selmer_generators(S, m, orders=True)
    CS = K.S_class_group(S)
    order = m^(sum(K.signature()) - 1 + len(S))*gcd(m, K.zeta_order())*prod(gcd(m, d) for d in CS.gens_orders())
    print(f, m, sorted(orders), prod(orders) == order, all(P in S or e % m == 0 for g in gens for P, e in K.ideal(g).factor()), independent(K, gens, m))
# composite m
for f, m in [(x^3 + 10*x + 5, 4), (x^2 + 2184, 6), (x^2 + 1, 8), (x^3 - 43, 6)]:
    K = NumberField(f, 'a')
    gens, orders = K.selmer_generators(K.primes_above(2), m, orders=True)
    print(f, m, sorted(orders), all(P.smallest_integer() == 2 or e % m == 0 for g in gens for P, e in K.ideal(g).factor()))
K = NumberField(x^3 + 6*x + 3, 'a')
print(len(list(K.selmer_group_iterator(K.primes_above(2), 2))), len(list(K.selmer_group_iterator([], 1))))
for m in (0, -2):
    try:
        K.selmer_generators([], m); print("no error")
    except ValueError:
        print("ValueError")
