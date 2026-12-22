# Generated from ../test_realfield_once.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_7 = Integer(7); _sage_const_1 = Integer(1); _sage_const_100 = Integer(100); _sage_const_2 = Integer(2); _sage_const_60 = Integer(60); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_59 = Integer(59); _sage_const_80 = Integer(80); _sage_const_78 = Integer(78); _sage_const_64 = Integer(64); _sage_const_27 = Integer(27); _sage_const_8 = Integer(8); _sage_const_53 = Integer(53); _sage_const_1024 = Integer(1024); _sage_const_1080 = Integer(1080); _sage_const_200 = Integer(200); _sage_const_10 = Integer(10); _sage_const_400 = Integer(400)# RealField(p) functions rounded once, in the field's rounding mode (Codex audit B77, items 17, 19-22, 24).
# RR's transcendental functions are libm's, faithfully rounded: test_realfield_once.deviations.md.

# sec and csc: 1/cos and 1/sin rounded once (item 19)
print(RealField(_sage_const_7 )(_sage_const_1 ).sec().exact_rational(), RealField(_sage_const_7 )(_sage_const_1 ).csc().exact_rational())
print(RealField(_sage_const_100 )(_sage_const_1 ).sec(), RealField(_sage_const_100 )(_sage_const_1 ).csc())

# arcsin: +-pi/2 at +-1 in a directed mode, and near +-1 (item 20)
print(RealField(_sage_const_2 , rnd='RNDU')(-_sage_const_1 ).arcsin().exact_rational(), RealField(_sage_const_2 , rnd='RNDD')(_sage_const_1 ).arcsin().exact_rational())
print(RealField(_sage_const_60 )(-_sage_const_3 /_sage_const_4 ).arcsin(), RealField(_sage_const_60 )(_sage_const_1  - _sage_const_1 /_sage_const_2 **_sage_const_59 ).arcsin(), RealField(_sage_const_100 )(_sage_const_1 /_sage_const_2 ).arcsin())

# arccosh just above 1 (item 21)
print(RealField(_sage_const_80 )(_sage_const_1  + _sage_const_1 /_sage_const_2 **_sage_const_78 ).arccosh(), RealField(_sage_const_60 )(_sage_const_1 ).arccosh(), RealField(_sage_const_100 )(_sage_const_2 ).arccosh())

# log_gamma rounded once (item 22)
print(RealField(_sage_const_2 )('0.75').log_gamma().exact_rational(), RealField(_sage_const_60 )(_sage_const_3 ).log_gamma(), RealField(_sage_const_60 )('0.5').log_gamma())

# nth_root: exact roots exact, negative odd roots in the field's direction (item 24)
print(RealField(_sage_const_7 , rnd='RNDZ')(_sage_const_1 /_sage_const_64 ).nth_root(_sage_const_3 ).exact_rational(), RealField(_sage_const_60 )(_sage_const_27 ).nth_root(_sage_const_3 ), RealField(_sage_const_60 )(-_sage_const_8 ).nth_root(_sage_const_3 ))
print(RealField(_sage_const_7 , rnd='RNDD')(-_sage_const_2 ).nth_root(_sage_const_3 ).exact_rational(), RealField(_sage_const_7 , rnd='RNDU')(-_sage_const_2 ).nth_root(_sage_const_3 ).exact_rational())
print(RealField(_sage_const_100 )(_sage_const_2 ).nth_root(_sage_const_3 ), RealField(_sage_const_60 )(_sage_const_1 /_sage_const_4 ).nth_root(_sage_const_2 ))

# float() in the field's rounding mode (item 17)
print(float(RealField(_sage_const_53 , rnd='RNDD')(QQ(_sage_const_2 )**_sage_const_1024 )), float(RealField(_sage_const_53 , rnd='RNDU')(QQ(_sage_const_2 )**_sage_const_1024 )))
print(float(RealField(_sage_const_60 , rnd='RNDZ')(_sage_const_1 /_sage_const_3 )), float(RealField(_sage_const_60 , rnd='RNDU')(_sage_const_1 /_sage_const_3 )), float(RealField(_sage_const_60 , rnd='RNDD')(-_sage_const_1 /_sage_const_3 )))
print(float(RealField(_sage_const_60 , rnd='RNDU')(QQ(_sage_const_2 )**-_sage_const_1080 )), float(RealField(_sage_const_60 , rnd='RNDZ')(-QQ(_sage_const_2 )**-_sage_const_1080 )), float(RealField(_sage_const_200 , rnd='RNDA')(QQ(_sage_const_10 )**_sage_const_400 )))