# A rational compares with a real number in the real number's field, from either side, in every order.
import operator as op
A = [1/3, 2/3, -1/3, 1/10, 7/5, 22/7, (2^60+1)/3, 3/1, 0/1, 1/10^400, 10^400/3]
F = [RR, RealField(100), RealField(20), RealField(53, rnd='RNDD'), RDF, float]
for f in F:
    out = []
    for a in A[:-1] if f is float else A:
        b = f(a)
        for x, y in ((a, b), (b, a)):
            out.append(''.join('TF'[int(not g(x, y))] for g in (op.eq, op.ne, op.lt, op.le, op.gt, op.ge)))
    print(f, out)
for f in (CC, ComplexField(100), CDF, complex):
    print(f, [(a == f(a), f(a) == a, a != f(a)) for a in A[:9]])
print([RealField(100)(n) == n for n in (2^60+1, 2^100+1, 2^101+1, 3)], [RealField(20)(n) == n for n in (2^21+1, 2^60+1, 3)], [RealField(20)(n) <= n for n in (2^21+1, 2^60+1)])
print(1/3 == RR(1/3) + RR(2)^-54, 1/3 < RR(0.34), 1/3 > RR(0.33), RR(0.34) > 1/3, 1/3 == RR('NaN'), 1/3 < RR(oo), 1/3 > RR(-oo), 1/3 < RDF(oo), RDF('NaN') == 1/3)
print(sorted([RR(1/2), 1/3, RDF(1/4), 2/3, RealField(100)(3/5)]), max(1/3, RR(0.3)), 0.1 == 1/10, 1/10 == 0.1, 0.3333 == 1/3, 1/3 in [RR(1/3)], RR(1/3) in [1/3])
# Past the range of doubles: RR and CC have no such bounds, RDF and Python's float do.
B = 10^400; six = lambda x, y: ''.join('TF'[int(not g(x, y))] for g in (op.eq, op.ne, op.lt, op.le, op.gt, op.ge))
for a, b in [(1/B, RR(0)), (-1/B, RR(0)), (1/QQ(2)^1075, RR(0)), (1/QQ(2)^1074/3, RR(0)), (QQ(B), RR('+infinity')), (QQ(-B), RR('-infinity')), (QQ(2)^1024, RR('+infinity')), (B/3, RR(1)), (1/B, RR(1/B)), (B/3, RR(B/3)), (1/B, RealField(100)(0)), (1/B, RDF(0)), (B/3, RDF('+infinity')), (1/B, float(0)), (QQ(2)^1024 - 1/3, RR(2)^1023)]:
    print(six(a, b), six(b, a))
print(sorted([1/B, 0.0, -1/B]) == [-1/B, 0.0, 1/B], max(B/3, RR('+infinity')))
print([(a == z, a != z, z == a, z != a) for a, z in [(1/B, CC(0)), (B/3, CC(1)), (B/3, CDF(1)), (B/3, complex(1)), (1/3, CC(1/3)), (B, CDF(1)), (B, CDF(oo)), (-B/3, CDF(-oo))]])
# The least normal double and the subnormal ones, where a double keeps fewer bits than RR.
s = 1/QQ(2)^1074; m = 1/QQ(2)^1022; e = 1/B^3
for a, b in [(s, s), (s + e, s + e), (3*s, 3*s), (m/256 + e, m/256 + e), (m, m), (m - s/2, m), (m - s/4, m), (m + s/2, m), (-m + s/2, -m), (m - s, m - s), (m - s, m), (-3*s - e, -3*s)]:
    print([six(a, r(b)) + ' ' + six(r(b), a) for r in (RR, RealField(100), RDF)], [(a == z, z == a, a != z, z != a) for z in ([] if abs(a) == m - s/2 else [CC(b)]) + [CDF(b), CC(b, 1)]])
R.<t> = QQ[]; S.<u,v> = QQ[]
print([(P(a) == RR(a), RR(a) == P(a), P(a) == CC(a), CC(a) != P(a), P(m - s/2) == RR(m)) for P in (R, S) for a in (s, s + e, 3*s)])
