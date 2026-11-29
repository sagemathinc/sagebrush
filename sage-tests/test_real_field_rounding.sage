# Rounding in RealField(p) and ComplexField(p) as Sage's MPFR (Codex audit B77, items 9, 10, 14-17, 19-22, 24):
# one rounding where MPFR rounds once, Sage's own operation sequences where it rounds each step, directed modes.
# RR's and CC's transcendental functions are faithfully rounded (libm), not correctly: test_real_field_rounding.deviations.md.

# CC: 0^0 for a CC exponent, (inf + inf i) i, division in Sage's sequence (items 9, 10, 16)
print(CC(0)^CC(0), CC(0)^0)
print(CC('inf', 'inf') * CC(0, 1))
print((CC('0.1', '0.2') / CC('0.1')).imag().exact_rational(), CC(1) / CC(0))
print(CC(1, 2) * CC(3, -1), CC(1, 2) / CC(3, -1), CC(-2, 5) / CC(0.5, 0.25))

# ComplexField(p): products and quotients rounded each step, as Sage's (items 14, 15)
C7 = ComplexField(7)
z = C7(33/32, 1) * C7(31/32, 1)
print(z.real().exact_rational(), z.imag().exact_rational())
print(ComplexField(2)(1, 1).sin(), ComplexField(2)(1, 1).cos(), ComplexField(2)(1, 1).exp())
C = ComplexField(100)
print(C(1, 1).sin(), C(1, 1).cos())
print(C(1, 1).exp(), C(2, -3) / C(1, 4))
print(ComplexField(24)(1, 2) * ComplexField(24)(1/3, -5/7), ComplexField(24)(1, 2) / ComplexField(24)(1/3, -5/7))

# float() of a directed field rounds in its mode (item 17)
print(float(RealField(53, rnd='RNDD')(QQ(2)**1024)), float(RealField(53, rnd='RNDU')(QQ(2)**1024)))
print(float(RealField(60, rnd='RNDZ')(1/3)), float(RealField(60, rnd='RNDU')(1/3)), float(RealField(60, rnd='RNDD')(-1/3)))
print(float(RealField(60, rnd='RNDU')(QQ(2)**-1080)), float(RealField(60, rnd='RNDZ')(-QQ(2)**-1080)))

# RealField(p) functions rounded once (items 19-22, 24)
print(RealField(7)(1).sec().exact_rational(), RealField(7)(1).csc().exact_rational(), RealField(100)(1).sec())
print(RealField(2, rnd='RNDU')(-1).arcsin().exact_rational(), RealField(2, rnd='RNDD')(1).arcsin().exact_rational())
print(RealField(60)(-3/4).arcsin(), RealField(60)(1 - 1/2^59).arcsin())
print(RealField(80)(1 + 1/2^78).arccosh(), RealField(60)(1).arccosh(), RealField(100)(2).arccosh())
print(RealField(2)('0.75').log_gamma().exact_rational(), RealField(60)(3).log_gamma(), RealField(60)('0.5').log_gamma())
print(RealField(7, rnd='RNDZ')(1/64).nth_root(3).exact_rational(), RealField(60)(27).nth_root(3), RealField(60)(-8).nth_root(3))
print(RealField(7, rnd='RNDD')(-2).nth_root(3).exact_rational(), RealField(7, rnd='RNDU')(-2).nth_root(3).exact_rational(), RealField(100)(2).nth_root(3))
