# Generated from ../test_global_transpose.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_7 = Integer(7); _sage_const_11 = Integer(11); _sage_const_13 = Integer(13); _sage_const_1 = Integer(1); _sage_const_8 = Integer(8); _sage_const_9 = Integer(9); _sage_const_4 = Integer(4); _sage_const_10 = Integer(10); _sage_const_100 = Integer(100); _sage_const_0 = Integer(0)# Sage 10.10. Rectangles distinguish transpose from the identity.
print(transpose(matrix(ZZ, [[_sage_const_2 , _sage_const_3 , _sage_const_5 ], [_sage_const_7 , _sage_const_11 , _sage_const_13 ]])).rows())
print(transpose(matrix(QQ, [[_sage_const_1 /_sage_const_3 ], [_sage_const_2 /_sage_const_5 ]])).rows())
print(transpose(matrix(GF(_sage_const_7 ), [[_sage_const_8 , _sage_const_9 ], [_sage_const_3 , _sage_const_4 ]])).rows())
print(transpose(matrix(Zmod(_sage_const_8 ), [[_sage_const_9 , _sage_const_10 , _sage_const_11 ]])).nrows())
print(transpose(matrix(RDF, [[_sage_const_1 , _sage_const_2 ], [_sage_const_3 , _sage_const_4 ]])).rows())
print(transpose(matrix(CDF, [[_sage_const_1 +I, _sage_const_2 ]])).list())
print(transpose(matrix(SR, [[var('t'), _sage_const_2 ]])).list())
print(transpose(matrix(RealField(_sage_const_100 ), [[_sage_const_2 , _sage_const_3 ]])).ncols())
print(transpose(matrix(Zp(_sage_const_5 ), [[_sage_const_2 , _sage_const_3 ]])).nrows())
print(transpose(matrix(ZZ, _sage_const_0 , _sage_const_3 )).dimensions())
try:
    transpose([_sage_const_1 , _sage_const_2 ])
except Exception as exc:
    print(type(exc).__name__, str(exc))