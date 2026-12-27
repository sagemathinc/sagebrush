# A sparse polynomial or fraction beside a dense one over another base ring: the result is in a dense ring.
def show(*fs):
    for f in fs:
        try:
            v = f(); print(v, "|", parent(v))
        except (TypeError, NotImplementedError, ZeroDivisionError) as e:
            print(type(e).__name__)

z = ZZ['x'].gen(); q = QQ['x'].gen()
K.<a> = QuadraticField(2)
rings = [GF(5), GF(4, 'c'), Zmod(12), K, CC, RR]
for B in rings:
    s = PolynomialRing(B, 'x', sparse=True).gen()
    print("over", B)
    show(lambda: s + z, lambda: z + s, lambda: s - z, lambda: z - s, lambda: s*z, lambda: z*s)
    show(lambda: s^2 % z)

print("remainders, the dense one on the left")
for B in (K, CC, RR):
    s = PolynomialRing(B, 'x', sparse=True).gen()
    show(lambda: z^2 % s)

print("gcd")
for B in (GF(5), GF(4, 'c'), K):
    s = PolynomialRing(B, 'x', sparse=True).gen()
    show(lambda: (s^2 - 1).gcd(z - 1))

print("over QQ")
for B in (K, CC):
    s = PolynomialRing(B, 'x', sparse=True).gen()
    show(lambda: s + q/2, lambda: q/2 + s, lambda: s*q, lambda: q*s)

print("fractions")
for B in (GF(5), GF(4, 'c'), K, RR):
    s = PolynomialRing(B, 'x', sparse=True).gen()
    show(lambda: 1/s + z, lambda: z + 1/s, lambda: s + 1/z, lambda: 1/z + s, lambda: 1/s*(1/z), lambda: 1/z*(1/s))

print("both sparse, and refused")
t = PolynomialRing(ZZ, 'x', sparse=True).gen(); y = ZZ['y'].gen()
for B in (GF(5), Zmod(12), K, CC):
    s = PolynomialRing(B, 'x', sparse=True).gen()
    show(lambda: s + t, lambda: t*s, lambda: s + y, lambda: y + s)
s = PolynomialRing(GF(5), 'x', sparse=True).gen(); g = GF(7)['x'].gen()
show(lambda: s + g, lambda: g + s, lambda: s + q, lambda: q*s)

print("beside a ring made with NTL")
w = PolynomialRing(ZZ, 'x', implementation='NTL').gen()
for B in (GF(5), GF(4, 'c'), Zmod(12)):
    s = PolynomialRing(B, 'x', sparse=True).gen()
    show(lambda: s + w, lambda: w*s, lambda: (s^2 + 1).gcd(w + 1), lambda: (s^2 + 1).gcd(w^0))
