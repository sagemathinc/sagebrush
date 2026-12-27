# Generated from ../test_modular_dispatch_b70.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_2187 = Integer(2187); _sage_const_9 = Integer(9); _sage_const_3 = Integer(3); _sage_const_8 = Integer(8); _sage_const_30 = Integer(30); _sage_const_2 = Integer(2); _sage_const_20 = Integer(20); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_7 = Integer(7)
import sys
sys.tracebacklimit = _sage_const_0

print(Zmod(_sage_const_2187 )(_sage_const_9 ).sqrt(all=True))
print(Zmod(_sage_const_2187 )(_sage_const_9 ).sqrt(), Zmod(_sage_const_2187 )(_sage_const_9 ).is_square())
print(Zmod(_sage_const_3 **_sage_const_8 )(_sage_const_3 ).sqrt(extend=False, all=True), Zmod(_sage_const_3 **_sage_const_8 )(_sage_const_3 ).is_square())
print(Zmod(_sage_const_3 **_sage_const_30 )(_sage_const_0 ).sqrt(), Zmod(_sage_const_3 **_sage_const_30 )(_sage_const_0 ).is_square())
print(Zmod(_sage_const_2 **_sage_const_20 )(_sage_const_1 ).sqrt(all=True))
print(Zmod(_sage_const_2 **_sage_const_20 )(_sage_const_4 ).sqrt(all=True), Zmod(_sage_const_2 **_sage_const_20 )(_sage_const_5 ).is_square())
print(log(GF(_sage_const_7 )(_sage_const_2 ), GF(_sage_const_7 )(_sage_const_4 )), log(GF(_sage_const_7 )(_sage_const_2 ), base=GF(_sage_const_7 )(_sage_const_4 )))
print(is_square(GF(_sage_const_7 )(_sage_const_2 )), is_square(GF(_sage_const_7 )(_sage_const_3 )), is_square(GF(_sage_const_4 ,'a').gen()))