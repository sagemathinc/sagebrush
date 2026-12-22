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
