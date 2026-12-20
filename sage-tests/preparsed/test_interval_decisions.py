# Generated from ../test_interval_decisions.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_10 = Integer(10); _sage_const_20 = Integer(20); _sage_const_1 = Integer(1); _sage_const_256 = Integer(256); _sage_const_29 = Integer(29); _sage_const_100 = Integer(100); _sage_const_30 = Integer(30); _sage_const_8 = Integer(8); _sage_const_2 = Integer(2); _sage_const_27 = Integer(27); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4)# Refinement must retain the unit offset lost by double precision.
s = sin(SR(_sage_const_10 **_sage_const_20  + _sage_const_1 ))
v = RealIntervalField(_sage_const_256 )(s)
print(v.lower() > _sage_const_29 /_sage_const_100 , v.upper() < _sage_const_30 /_sage_const_100 , floor(s), ceil(s))
for t in [log(_sage_const_8 )/log(_sage_const_2 ), log(_sage_const_27 )/log(_sage_const_3 )]:
    print(bool(t == RIF(_sage_const_3 )), bool(RIF(_sage_const_3 ) == t), bool(t == RIF(_sage_const_4 )))