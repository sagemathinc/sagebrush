# Irreducibility and modular powers in GF(p)[x]: answers recorded from Sage 10.10.
# The polynomials come from a fixed linear congruential generator, so every system builds the same inputs.
state = [20261217]
def rnd(n):
    state[0] = (state[0] * 6364136223846793005 + 1442695040888963407) % 2**64
    return (state[0] >> 17) % n

def poly(R, d):
    p = R.base_ring().characteristic()
    c = [rnd(p) for _ in range(d)] + [1 + rnd(p - 1)]
    return R(c)

for p in [2, 3, 101, 2305843009213693951]:
    R = PolynomialRing(GF(p), 'x')
    x = R.gen()
    flags = []
    for d in list(range(1, 25)) + [31, 40, 60]:
        for _ in range(3 if p > 2 else 6):
            f = poly(R, d)
            flags.append(int(f.is_irreducible()))
    print(p, "irreducible flags", "".join(str(b) for b in flags))
    # products are never irreducible; nor are squares
    g, h = poly(R, 5), poly(R, 7)
    print(p, "products", (g * h).is_irreducible(), (g * g).is_irreducible(), (x * g).is_irreducible())
    f = poly(R, 12)
    for e in [1, 2, 3, p, p**2, 10**6, 2**64 + 7, 3**200]:
        print(p, "power_mod", e, power_mod(x + 1, e, f) == pow(x + 1, e, f), pow(x^3 + 2, e, f))
print("trinomial", (PolynomialRing(GF(2), 'w').gen()**31 + PolynomialRing(GF(2), 'w').gen()**3 + 1).is_irreducible())
R = PolynomialRing(GF(7), 'y'); y = R.gen()
print("x^2+1 over GF(7):", (y^2 + 1).is_irreducible(), "over GF(5):", (PolynomialRing(GF(5), 'z').gen()^2 + 1).is_irreducible())
