# RealField(p) functions rounded once, in the field's rounding mode (Codex audit B77, items 17, 19-22, 24).
# RR's transcendental functions are libm's, faithfully rounded: test_realfield_once.deviations.md.

# sec and csc: 1/cos and 1/sin rounded once (item 19)
print(RealField(7)(1).sec().exact_rational(), RealField(7)(1).csc().exact_rational())
print(RealField(100)(1).sec(), RealField(100)(1).csc())

# arcsin: +-pi/2 at +-1 in a directed mode, and near +-1 (item 20)
print(RealField(2, rnd='RNDU')(-1).arcsin().exact_rational(), RealField(2, rnd='RNDD')(1).arcsin().exact_rational())
print(RealField(60)(-3/4).arcsin(), RealField(60)(1 - 1/2^59).arcsin(), RealField(100)(1/2).arcsin())

# arccosh just above 1 (item 21)
print(RealField(80)(1 + 1/2^78).arccosh(), RealField(60)(1).arccosh(), RealField(100)(2).arccosh())

# log_gamma rounded once (item 22)
print(RealField(2)('0.75').log_gamma().exact_rational(), RealField(60)(3).log_gamma(), RealField(60)('0.5').log_gamma())

# nth_root: exact roots exact, negative odd roots in the field's direction (item 24)
print(RealField(7, rnd='RNDZ')(1/64).nth_root(3).exact_rational(), RealField(60)(27).nth_root(3), RealField(60)(-8).nth_root(3))
print(RealField(7, rnd='RNDD')(-2).nth_root(3).exact_rational(), RealField(7, rnd='RNDU')(-2).nth_root(3).exact_rational())
print(RealField(100)(2).nth_root(3), RealField(60)(1/4).nth_root(2))

# float() in the field's rounding mode (item 17)
print(float(RealField(53, rnd='RNDD')(QQ(2)**1024)), float(RealField(53, rnd='RNDU')(QQ(2)**1024)))
print(float(RealField(60, rnd='RNDZ')(1/3)), float(RealField(60, rnd='RNDU')(1/3)), float(RealField(60, rnd='RNDD')(-1/3)))
print(float(RealField(60, rnd='RNDU')(QQ(2)**-1080)), float(RealField(60, rnd='RNDZ')(-QQ(2)**-1080)), float(RealField(200, rnd='RNDA')(QQ(10)**400)))
