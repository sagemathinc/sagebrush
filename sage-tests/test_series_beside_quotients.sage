# A series beside elements of residue fields, quotient rings and Z/n: == is True only where the two have a common ring and
# the values are equal in it, and both orders agree; a coefficient on the left of a series over series; ranges as indices
def ty(f):
    try:
        return str(f())
    except Exception as e:
        return type(e).__name__
def kpp(p):
    return NumberField(QQ['w'].gen()^2 + 1, 'i').primes_above(p)[0].residue_field()
kp = kpp(5); k3 = kpp(3); P5 = GF(5)['v']; v = P5.gen(); q = P5.quotient(v^2 + v + 2, 'vb')
O = {"kp(1)": kp(1), "k3(1)": k3(1), "q(1)": q(1), "q(0)": q(0), "vb": q.gen(), "Zmod(1)(0)": Zmod(1)(0), "Zmod(5)(1)": Zmod(5)(1), "Zmod(10)(1)": Zmod(10)(1), "y/2 of QQ[x,y]": QQ['x,y'].gen(1)/2}
for b in (Frac(ZZ['x']), ZZ['x']['y'], ZZ['x,y'], Zmod(25)['x'], Zmod(6)['x'], P5, GF(5)['x'], GF(25,'a'), GF(9,'a'), ZZ):
    for F in (PowerSeriesRing, LaurentSeriesRing):
        S = F(b, 't')
        for m, o in O.items():
            row = []
            for c in (0, 1, 6):
                e = S(c); row += [ty(lambda: e == o), ty(lambda: o == e), ty(lambda: e != o), ty(lambda: o != e)]
            e = S(1); print(F.__name__, b, m, *row, *([] if m in ("Zmod(1)(0)", "Zmod(10)(1)") and b is ZZ['x']['y'] else [ty(lambda: e + o), ty(lambda: e*o)]))

for K in (Frac(QQ['a']), Frac(GF(5)['a']), QQ):
    for F, G in ((PowerSeriesRing, PowerSeriesRing), (LaurentSeriesRing, PowerSeriesRing), (PowerSeriesRing, LaurentSeriesRing), (LaurentSeriesRing, LaurentSeriesRing)):
        S = F(K, 'y', default_prec=4); R = G(S, 'x', default_prec=4); y = S.gen(); x = R.gen()
        print(y + x, x + y, y - x, y*x, y == x, x == y, y != x, R(y) == y, y == R(y), y/(1 + x), (1 + y)*(1 + x), y*x*y, sum([y, x]), (y*x).parent() is R)

M = matrix(GF(5), 3, 4, range(12)); Z = matrix(GF(5), 0, 4)
for A in (M, Z):
    for f in (lambda: A[range(2), range(1, 3)], lambda: A[range(0), range(4)], lambda: A[range(2, -1, -1), 0], lambda: A[:, range(5)], lambda: A[range(-2, 0), :], lambda: A[range(1), range(-4, 4)]):
        print(ty(f))
