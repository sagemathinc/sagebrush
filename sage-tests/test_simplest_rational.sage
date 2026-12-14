# Sage 10.10: least denominator, then least absolute numerator.
q = RR(0).simplest_rational()
print(q, q.parent(), hasattr(RDF(0), 'simplest_rational'), hasattr(CDF(0), 'simplest_rational'))
print(RR(2).sqrt().simplest_rational(), RR(1e-20).simplest_rational(), RR('1e-20').simplest_rational())
# A decimal literal can move the interval centre by half a step at p + 1 bits.
print([RR(x).simplest_rational() for x in (1e23, -1e23, 1e25, -1e25, 1e29, -1e29)])
for p in (24, 53, 80, 200):
    R = RealField(p)
    qs = [R(x).simplest_rational() for x in (0, '-0', 1, -1, 1/3, -1/3, 0.1, -0.1, 2^210, -2^-210)]
    print(p, qs, all(q.parent() is QQ for q in qs))
    # One step either side of 1, with different spacings.
    print([R(x).simplest_rational() for x in (1 - 2^-p, 1 + 2^(1-p))])
    for s in ('nan', 'inf', '-inf'):
        try:
            print(R(s).simplest_rational())
        except Exception as e:
            print(s, type(e).__name__, str(e))

# Even and odd significands admit and exclude the halfway integer.
# QQ(x) keeps integral x, while simplest_rational searches the whole interval.
for rnd in ('RNDN', 'RNDD', 'RNDU', 'RNDZ', 'RNDA'):
    R = RealField(2, rnd=rnd)
    print(rnd, [R(x).simplest_rational() for x in (8, 12, 24, -8, -12, -24)], QQ(R(8)))
    R = RealField(5, rnd=rnd)
    print([R(x).simplest_rational() for x in (31/32, -31/32, 17/16, -17/16)])
print([RealField(1)(x).simplest_rational() for x in (8, -8)])
print(RealField(16385)(1/3).simplest_rational())

# RR beyond the double range, compared exactly without printing huge integers.
print(RR(2^1200).simplest_rational() == 2^1200 - 2^(1200-54))
print(RR(2^-1200).simplest_rational() == 1 / (2^1253 // (2^53 + 1) + 1))

# At a power of two, the p+1 bit centre can shift into either spacing.
print(RR(3.32306998946229e35).simplest_rational() - 2^118, RR(-3.32306998946229e35).simplest_rational() + 2^118)
print([x.simplest_rational() for x in (3.602879701896397e16, -3.602879701896397e16, 7.450580596923828e-9, -7.450580596923828e-9)])
for rnd in ('RNDN', 'RNDD', 'RNDU', 'RNDZ', 'RNDA'):
    R = RealField(80, rnd=rnd)
    print(rnd, [R(x).simplest_rational() - 2^k for x, k in ((7.73712524553362671811953e25, 86), (9.90352031428304219919299e27, 93))])

# Directed underflow followed by a shift back into the normal range.
R = RealField(10, rnd='RNDU')
k = (2^62)
x = (R(1) >> (k+1)) << (k+5)
print(x == R(32), x.simplest_rational(), R(32).simplest_rational())
