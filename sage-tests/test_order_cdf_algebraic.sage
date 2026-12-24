# the order of CDF and CC beside algebraic numbers, real or not, in both directions, past the doubles too
I2 = QQbar(I); w = QQbar(-2).sqrt(); z = QQbar.zeta(3); big = 10^400*QQbar(1 + I); s = AA(2).sqrt()
for n, a in enumerate((CDF(0, 1), CDF(0, 2), CDF(1), CDF(-1/2, 3), CDF(oo), CDF(-oo, 1), CDF(s), CDF(w), CC(0, 1), CC(s), CC(w), ComplexField(100)(s), ComplexField(20)(s, 1))):
    for b in (I2, w, z, QQbar(1), QQbar(1 + I), big, -big, s, QQbar(s), -s, AA(10)^400):
        print(n, a < b, a <= b, a > b, a >= b, '|', b < a, b <= a, b > a, b >= a)
print(sorted([CDF(0, 2), w, I2, CDF(0, 1/2), z]) == [z, CDF(0, 1/2), I2, w, CDF(0, 2)], max(CDF(0, 1), w) == w, min(CDF(1), z) == z)
print(CDF(0, 2) > I2 + 1, CC(0, 2) > big, ComplexField(30)(0, 2) > w, RDF(1) < I2, RR(1) < I2, RDF(1) > z)
