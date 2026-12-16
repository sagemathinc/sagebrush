# Generated from ../test_rr_nth_root.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_125 = Integer(125); _sage_const_2 = Integer(2); _sage_const_30 = Integer(30); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_10 = Integer(10); _sage_const_7346640384 = Integer(7346640384); _sage_const_7 = Integer(7); _sage_const_32 = Integer(32); _sage_const_8 = Integer(8); _sage_const_1 = Integer(1); _sage_const_1en320 = RealNumber('1e-320'); _sage_const_1e308 = RealNumber('1e308'); _sage_const_2000 = Integer(2000); _sage_const_2001 = Integer(2001); _sage_const_0 = Integer(0); _sage_const_60 = Integer(60); _sage_const_4 = Integer(4)# RR's nth_root correctly rounded, as MPFR's root, and RealField(p)'s edge cases (n <= 0, even roots of negatives, +-0, +-inf, NaN).

# exact roots exact, others correctly rounded (were abs(x)^(1/n) on doubles)
print(RR(_sage_const_125 /_sage_const_2 **_sage_const_30 ).nth_root(_sage_const_3 ).exact_rational(), RR(_sage_const_125 /_sage_const_2 **_sage_const_30 ).nth_root(_sage_const_5 ).exact_rational(), RR(_sage_const_125 /_sage_const_2 **_sage_const_30 ).nth_root(_sage_const_10 ).exact_rational())
print(RR(-_sage_const_7346640384 ).nth_root(_sage_const_5 ).exact_rational(), RR(_sage_const_7 **_sage_const_10 ).nth_root(_sage_const_3 ).exact_rational(), RR(_sage_const_32 ).nth_root(_sage_const_3 ).exact_rational())
print(RR(_sage_const_8 ).nth_root(_sage_const_3 ), RR(-_sage_const_8 ).nth_root(_sage_const_3 ), RR(_sage_const_2 ).nth_root(_sage_const_1 ), RR(_sage_const_1en320 ).nth_root(_sage_const_3 ), RR(_sage_const_1e308 ).nth_root(_sage_const_2 ))

# past the doubles
print(RR(_sage_const_2 **_sage_const_2000 ).nth_root(_sage_const_2 ), RR(-_sage_const_2 **_sage_const_2001 ).nth_root(_sage_const_3 ))

# signed zeros, infinities, NaN
print(RR(_sage_const_0 ).nth_root(_sage_const_3 ), RR('-0').nth_root(_sage_const_3 ), RR('-0').nth_root(_sage_const_2 ), RR('inf').nth_root(_sage_const_3 ), RR('-inf').nth_root(_sage_const_3 ), RR('nan').nth_root(_sage_const_3 ))
R = RealField(_sage_const_60 )
print(R('-0').nth_root(_sage_const_2 ), R('-inf').nth_root(_sage_const_3 ), R('inf').nth_root(_sage_const_4 ), R('nan').nth_root(_sage_const_2 ))

# errors
for x, n in ((RR(-_sage_const_8 ), _sage_const_2 ), (RR('-inf'), _sage_const_2 ), (RR(-_sage_const_2 **_sage_const_2000 ), _sage_const_2 ), (RR(_sage_const_8 ), _sage_const_0 ), (RR(_sage_const_8 ), -_sage_const_3 ), (R(-_sage_const_8 ), _sage_const_2 ), (R('-inf'), _sage_const_2 ), (R(_sage_const_8 ), _sage_const_0 )):
    try:
        print(x.nth_root(n))
    except ValueError as e:
        print("ValueError:", e)