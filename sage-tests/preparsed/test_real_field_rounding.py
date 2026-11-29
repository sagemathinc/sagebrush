# Generated from ../test_real_field_rounding.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_0p5 = RealNumber('0.5'); _sage_const_0p25 = RealNumber('0.25'); _sage_const_7 = Integer(7); _sage_const_33 = Integer(33); _sage_const_32 = Integer(32); _sage_const_31 = Integer(31); _sage_const_100 = Integer(100); _sage_const_4 = Integer(4); _sage_const_24 = Integer(24); _sage_const_53 = Integer(53); _sage_const_1024 = Integer(1024); _sage_const_60 = Integer(60); _sage_const_1080 = Integer(1080); _sage_const_59 = Integer(59); _sage_const_80 = Integer(80); _sage_const_78 = Integer(78); _sage_const_64 = Integer(64); _sage_const_27 = Integer(27); _sage_const_8 = Integer(8)# Rounding in RealField(p) and ComplexField(p) as Sage's MPFR (Codex audit B77, items 9, 10, 14-17, 19-22, 24):
# one rounding where MPFR rounds once, Sage's own operation sequences where it rounds each step, directed modes.
# RR's and CC's transcendental functions are faithfully rounded (libm), not correctly: test_real_field_rounding.deviations.md.

# CC: 0^0 for a CC exponent, (inf + inf i) i, division in Sage's sequence (items 9, 10, 16)
print(CC(_sage_const_0 )**CC(_sage_const_0 ), CC(_sage_const_0 )**_sage_const_0 )
print(CC('inf', 'inf') * CC(_sage_const_0 , _sage_const_1 ))
print((CC('0.1', '0.2') / CC('0.1')).imag().exact_rational(), CC(_sage_const_1 ) / CC(_sage_const_0 ))
print(CC(_sage_const_1 , _sage_const_2 ) * CC(_sage_const_3 , -_sage_const_1 ), CC(_sage_const_1 , _sage_const_2 ) / CC(_sage_const_3 , -_sage_const_1 ), CC(-_sage_const_2 , _sage_const_5 ) / CC(_sage_const_0p5 , _sage_const_0p25 ))

# ComplexField(p): products and quotients rounded each step, as Sage's (items 14, 15)
C7 = ComplexField(_sage_const_7 )
z = C7(_sage_const_33 /_sage_const_32 , _sage_const_1 ) * C7(_sage_const_31 /_sage_const_32 , _sage_const_1 )
print(z.real().exact_rational(), z.imag().exact_rational())
print(ComplexField(_sage_const_2 )(_sage_const_1 , _sage_const_1 ).sin(), ComplexField(_sage_const_2 )(_sage_const_1 , _sage_const_1 ).cos(), ComplexField(_sage_const_2 )(_sage_const_1 , _sage_const_1 ).exp())
C = ComplexField(_sage_const_100 )
print(C(_sage_const_1 , _sage_const_1 ).sin(), C(_sage_const_1 , _sage_const_1 ).cos())
print(C(_sage_const_1 , _sage_const_1 ).exp(), C(_sage_const_2 , -_sage_const_3 ) / C(_sage_const_1 , _sage_const_4 ))
print(ComplexField(_sage_const_24 )(_sage_const_1 , _sage_const_2 ) * ComplexField(_sage_const_24 )(_sage_const_1 /_sage_const_3 , -_sage_const_5 /_sage_const_7 ), ComplexField(_sage_const_24 )(_sage_const_1 , _sage_const_2 ) / ComplexField(_sage_const_24 )(_sage_const_1 /_sage_const_3 , -_sage_const_5 /_sage_const_7 ))

# float() of a directed field rounds in its mode (item 17)
print(float(RealField(_sage_const_53 , rnd='RNDD')(QQ(_sage_const_2 )**_sage_const_1024 )), float(RealField(_sage_const_53 , rnd='RNDU')(QQ(_sage_const_2 )**_sage_const_1024 )))
print(float(RealField(_sage_const_60 , rnd='RNDZ')(_sage_const_1 /_sage_const_3 )), float(RealField(_sage_const_60 , rnd='RNDU')(_sage_const_1 /_sage_const_3 )), float(RealField(_sage_const_60 , rnd='RNDD')(-_sage_const_1 /_sage_const_3 )))
print(float(RealField(_sage_const_60 , rnd='RNDU')(QQ(_sage_const_2 )**-_sage_const_1080 )), float(RealField(_sage_const_60 , rnd='RNDZ')(-QQ(_sage_const_2 )**-_sage_const_1080 )))

# RealField(p) functions rounded once (items 19-22, 24)
print(RealField(_sage_const_7 )(_sage_const_1 ).sec().exact_rational(), RealField(_sage_const_7 )(_sage_const_1 ).csc().exact_rational(), RealField(_sage_const_100 )(_sage_const_1 ).sec())
print(RealField(_sage_const_2 , rnd='RNDU')(-_sage_const_1 ).arcsin().exact_rational(), RealField(_sage_const_2 , rnd='RNDD')(_sage_const_1 ).arcsin().exact_rational())
print(RealField(_sage_const_60 )(-_sage_const_3 /_sage_const_4 ).arcsin(), RealField(_sage_const_60 )(_sage_const_1  - _sage_const_1 /_sage_const_2 **_sage_const_59 ).arcsin())
print(RealField(_sage_const_80 )(_sage_const_1  + _sage_const_1 /_sage_const_2 **_sage_const_78 ).arccosh(), RealField(_sage_const_60 )(_sage_const_1 ).arccosh(), RealField(_sage_const_100 )(_sage_const_2 ).arccosh())
print(RealField(_sage_const_2 )('0.75').log_gamma().exact_rational(), RealField(_sage_const_60 )(_sage_const_3 ).log_gamma(), RealField(_sage_const_60 )('0.5').log_gamma())
print(RealField(_sage_const_7 , rnd='RNDZ')(_sage_const_1 /_sage_const_64 ).nth_root(_sage_const_3 ).exact_rational(), RealField(_sage_const_60 )(_sage_const_27 ).nth_root(_sage_const_3 ), RealField(_sage_const_60 )(-_sage_const_8 ).nth_root(_sage_const_3 ))
print(RealField(_sage_const_7 , rnd='RNDD')(-_sage_const_2 ).nth_root(_sage_const_3 ).exact_rational(), RealField(_sage_const_7 , rnd='RNDU')(-_sage_const_2 ).nth_root(_sage_const_3 ).exact_rational(), RealField(_sage_const_100 )(_sage_const_2 ).nth_root(_sage_const_3 ))