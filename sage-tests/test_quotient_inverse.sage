# Inverses in R[x]/(f) for every kind of base ring.  Over ZZ the search for
# an inverse never ended: 1/2 divided by w, or ~w, in ZZ[x]/(x^3 + 2).
def show(f):
    try:
        v = f()
        return "%s | %s" % (v, v.parent()) if hasattr(v, 'parent') and v is not True and v is not False else str(v)
    except Exception as e:
        return type(e).__name__
moduli = [lambda x: x^3 + 2, lambda x: x^2 + 1, lambda x: x^4 + x^3 + x^2 + x + 1, lambda x: x + 3, lambda x: x^3 - x - 1]
for B in [ZZ, QQ, GF(7), GF(9, 'a'), Zmod(6), Zmod(8), Zmod(36)]:
    R = B['x']; x = R.gen()
    for g in moduli:
        Q = R.quotient(g(x), 'w'); w = Q.gen()
        print(Q)
        for e in [w, w + 1, w - 1, w + 3, w^2 + w + 1, 2*w + 1, Q(-1), Q(2), Q(0), 3*w^2 - 1]:
            print("   ", e, ";", show(lambda: ~e), ";", show(lambda: 1/e), ";", show(lambda: 3/e), ";", show(lambda: (w + 1)/e), ";", show(lambda: e^-2))
def message(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)
R.<x> = ZZ[]; Q.<w> = R.quotient(x^3 + 2)
message(lambda: 1/2/w)
message(lambda: (1/2/w).parent())
message(lambda: ~w)
message(lambda: ~(w + 1))
message(lambda: GF(7)(3)/w)
message(lambda: ((x + 1)/(x^2 + 2))(w))
message(lambda: ((x^2 + 2)/(x + 1))(w))
S.<t> = QQ[]; U.<u> = S.quotient(t^2 - 1)
message(lambda: ~(u + 1))
message(lambda: ~U(0))
# one modulus over two rings of one characteristic
R.<x> = ZZ[]; Q.<w> = R.quotient(x^3 + 2)
p, g, h = [B['x'].quotient(B['x'].gen()^3 + 2, 'w').gen() for B in (QQ, GF(7), GF(49, 'a'))]
print((w*(1/3))*w, p*w, p + w, p == w, p/(w + 1), (w*QQ(3)) == 3*w, h*g, h + g, h == g)
print((p*w).parent().base_ring(), (h*g).parent().base_ring(), show(lambda: p + g), show(lambda: g*p), p == g)
