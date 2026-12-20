# Refinement must retain the unit offset lost by double precision.
s = sin(SR(10^20 + 1))
v = RealIntervalField(256)(s)
print(v.lower() > 29/100, v.upper() < 30/100, floor(s), ceil(s))
for t in [log(8)/log(2), log(27)/log(3)]:
    print(bool(t == RIF(3)), bool(RIF(3) == t), bool(t == RIF(4)))
