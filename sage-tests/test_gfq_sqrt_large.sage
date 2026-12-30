# Square roots in GF(p^n) for large p, with moduli whose root generates the
# multiplicative group and with others. Every line of the .out file is Sage 10.10's.
def _show(f):
    try:
        return repr(f())
    except Exception as e:
        return type(e).__name__

def field(p, n):
    # x^n + c x + 1: its root isn't a generator, having norm 1 or -1
    R.<t> = GF(p)[]
    c = 1
    while not (t^n + c*t + 1).is_irreducible():
        c += 1
    return GF(p^n, 'a', modulus=t^n + c*t + 1)

for p in (10007, 1000003, 2^31 - 1, 2^61 - 1):
    F = GF(p)
    print(p, 1, [F(k)^2 == F((k^2 % p)).sqrt()^2 for k in (5, 123456)])
    for n in (2 .. 6):
        K = field(p, n); a = K.gen()
        x, y = 3*a + 5, a^(n - 1) + 7
        ok = [s.sqrt()^2 == s and s.is_square() and set(s.sqrt(all=True)) == set([z, -z]) for z in (x, y, x*y, K(2), a) for s in [z^2]]
        # (x or x*z is no square for the first z = a + k that is none)
        z = next(a + k for k in range(100) if not (a + k).is_square())
        print(p, n, K.modulus(), all(ok), _show(lambda: z.sqrt()), z.sqrt(all=True), (z*x^2).is_square(), K(4).sqrt()^2, K(0).sqrt(), K(0).sqrt(all=True))
R.<t> = GF(1000003)[]; K.<a> = GF(1000003^2, modulus=t^2 + 1)
print(sorted([K(4).sqrt(), -K(4).sqrt()]), sorted(K(-1).sqrt(all=True)), sorted((a + 1).sqrt(all=True)) if (a + 1).is_square() else None)
b = K.multiplicative_generator(); print(b.multiplicative_order() == 1000003^2 - 1)
