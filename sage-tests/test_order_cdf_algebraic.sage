# the order of CDF and CC beside algebraic numbers, real or not, in both directions, past the doubles too
I2 = QQbar(I); w = QQbar(-2).sqrt(); z = QQbar.zeta(3); big = 10^400*QQbar(1 + I); s = AA(2).sqrt()
for n, a in enumerate((CDF(0, 1), CDF(0, 2), CDF(1), CDF(-1/2, 3), CDF(oo), CDF(-oo, 1), CDF(s), CDF(w), CC(0, 1), CC(s), CC(w), ComplexField(100)(s), ComplexField(20)(s, 1))):
    for b in (I2, w, z, QQbar(1), QQbar(1 + I), big, -big, s, QQbar(s), -s, AA(10)^400):
        print(n, a < b, a <= b, a > b, a >= b, '|', b < a, b <= a, b > a, b >= a)
print(sorted([CDF(0, 2), w, I2, CDF(0, 1/2), z]) == [z, CDF(0, 1/2), I2, w, CDF(0, 2)], max(CDF(0, 1), w) == w, min(CDF(1), z) == z)
print(CDF(0, 2) > I2 + 1, CC(0, 2) > big, ComplexField(30)(0, 2) > w, RDF(1) < I2, RR(1) < I2, RDF(1) > z)
# ComplexField(p) at its own precision: differences that 53 bits do not see, and ones that p bits do not
for p in (20, 53, 54, 100, 200):
    C = ComplexField(p)
    for t in (s, QQbar(s), w, 1/3 + QQbar(I)*s, z):
        for d in (0, 1/2^10, 1/10^20, 1/2^150, I2/10^20, -I2/2^150):
            for a, b in ((C(t), t + d), (C(t + d), t), (C(t) + C(d), t)):
                print(p, a < b, a <= b, a > b, a >= b, '|', b < a, b <= a, b > a, b >= a)
# numbers of 53 bits beside ComplexField(p): compared at the smaller precision, not at p bits
s = RealField(300)(2).sqrt()
for p in (20, 53, 54, 64, 100, 200):
    C = ComplexField(p); c = C(s)
    for nm, o in (('float', float(s)), ('RDF', RDF(s)), ('RR', RR(s)), ('CDF', CDF(s)), ('CC', CC(s)), ('R20', RealField(20)(s)), ('R200', RealField(200)(s)), ('int', 1), ('q', 1/3), ('complex', complex(s))):
        for k, x in enumerate((c, C(o) if nm != 'complex' else c, C(RDF(s)) + C(1/2^70), C(RDF(s)) - C(1/2^70))):
            r = []
            for f in (lambda: x < o, lambda: x <= o, lambda: x > o, lambda: o < x, lambda: o <= x, lambda: o > x):
                try: r.append(str(bool(f()))[0])
                except TypeError: r.append('E')
            print(p, nm, k, ''.join(r))
