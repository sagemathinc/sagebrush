# The Frobenius power x^(p^k) of finite field elements for k of every size
# (B33 F1): k is reduced mod the degree before p^k is computed.
for q, name in [(4, 'a'), (9, 'b'), (16, 'c'), (125, 'd'), (2^8, 'e'), (7^4, 'f')]:
    F = GF(q, name)
    g = F.gen()
    xs = [g, g + 1, g^3 + 2*g if F.degree() > 2 else g + 2, F(1), F(0)]
    n = F.degree()
    for k in [0, 1, 2, 3, n - 1, n, n + 1, 2*n + 1, -1, -n, -n - 1, 10^6 + 3, 2^31 - 4, 2147483641, -(2^31 - 4)]:
        print(q, k, [x.frobenius(k) for x in xs])
    print(q, all(x.frobenius(n) == x for x in xs), [x.frobenius() == x^F.characteristic() for x in xs])
