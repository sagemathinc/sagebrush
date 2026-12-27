# A ComplexField(p) number meets RR, RDF and CC in CC, whose numbers have
# MPFR's exponents: parts next to the largest and smallest doubles, ties
# that round there, subnormal ones, and parts past the doubles.
C = ComplexField(100)
MAXD = (2 - QQ(2)^-52) * 2^1023
vals = [MAXD + QQ(2)^970, QQ(2)^1024, QQ(2)^-1022 - QQ(2)^-1076 - QQ(2)^-1110, QQ(2)^-1074, QQ(2)^-1075, QQ(2)^-1100]
for v in vals:
    for sgn in [1, -1]:
        for z in [C(sgn * v, 1), C(1, sgn * v)]:
            for f in [lambda: z + RR(1), lambda: RDF(1) + z, lambda: z * RDF(2), lambda: RR(1) - z, lambda: CC(1, 1) * z]:
                print(f())
for f in [lambda: C(QQ(10)**400, 0) + RR(1), lambda: C(QQ(10)**400, 0) * RR(1), lambda: C(2**2000, 2**-2000) * CC(1, 1),
          lambda: C(1, QQ(10)**-330) + RR(1), lambda: CC(1, 1) + C(QQ(10)**400, 0), lambda: C(QQ(10)**-320, 1) + RR(1),
          lambda: RDF(3) * C(QQ(10)**-320, 1), lambda: RealField(100)(QQ(10)**400) * CC(1, 1)]:
    print(f(), parent(f()))
# literals, conversions and square roots past the doubles, and parts under
# the normal doubles, which keep all 53 bits
print(1e400j, 1e-400j, 1e-400j == 0, 1e-320j, 1.5e-310 + 1j, 1e-320j*2)
print(ComplexNumber('1e400', '2'), CC('1e-320', '1e-321'), CC(1e-320), CC(0, 1/10^320), CC(1e-320) == 1e-320)
print(vector(CC, [1e-320, 1]), CC(1e-320) + 1e-320, CC(3, 1e-320).conjugate(), CC(-1e-320).sqrt())
print(sqrt(-RR('1e800')), sqrt(-RR('1e400'), all=True), CC(RR('1e400')) == RR('1e400'), CC(1) != RR('1e400'))
