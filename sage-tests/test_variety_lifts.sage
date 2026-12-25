# Sage 10.10. Check each original equation after lifting and rounding.
R.<u,v> = QQ[]
B = R.ideal(u-v^2, v^3-2)
for F in (RR, RealField(51), RealField(113), CC, ComplexField(97)):
    points = B.variety(F)
    print(F.prec(), len(points))
    for point in points:
        assert all(t.parent() == F for t in point.values())
        assert all(abs(f(point[u], point[v])) < 16 / 2^F.prec() for f in B.gens())
# A small residual also accepts a one-ulp error. Both real coordinates
# are between 1 and 2, so scaling by 2^52 gives their exact significands.
p = B.variety(RR)[0]
print([ZZ(p[k]*2^52) for k in (u,v)])
