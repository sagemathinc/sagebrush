# Generated from ../test_aa_parent.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_8 = Integer(8); _sage_const_5 = Integer(5); _sage_const_7 = Integer(7); _sage_const_14 = Integer(14); _sage_const_30 = Integer(30)# AA arithmetic with rational numbers stays in AA (1/x, x^-1, 2 + x, 2*x, ...), as in Sage; QQbar elements make QQbar.
x = AA(_sage_const_2 ).sqrt(); y = AA(-_sage_const_3 )
for tag, f in [("1/x", lambda: _sage_const_1 /x), ("x^-1", lambda: x**-_sage_const_1 ), ("x^-2", lambda: x**-_sage_const_2 ), ("y^-1", lambda: y**-_sage_const_1 ), ("1/y", lambda: _sage_const_1 /y), ("2+x", lambda: _sage_const_2 +x), ("x+2", lambda: x+_sage_const_2 ), ("2-x", lambda: _sage_const_2 -x), ("2*x", lambda: _sage_const_2 *x),
               ("QQ(1)/2/x", lambda: QQ(_sage_const_1 )/_sage_const_2 /x), ("ZZ(3)/x", lambda: ZZ(_sage_const_3 )/x), ("int(3)/x", lambda: int(_sage_const_3 )/x), ("x/2", lambda: x/_sage_const_2 ), ("1/AA(4)", lambda: _sage_const_1 /AA(_sage_const_4 )), ("AA(4)^-1", lambda: AA(_sage_const_4 )**-_sage_const_1 ),
               ("x^(-1/2)", lambda: x**(-_sage_const_1 /_sage_const_2 )), ("AA(4)^(-1/2)", lambda: AA(_sage_const_4 )**(QQ(-_sage_const_1 )/_sage_const_2 )), ("AA(-8)^(-1/3)", lambda: AA(-_sage_const_8 )**(QQ(-_sage_const_1 )/_sage_const_3 )), ("1/QQbar(2)", lambda: _sage_const_1 /QQbar(_sage_const_2 )), ("QQbar(I)^-1", lambda: QQbar(I)**-_sage_const_1 ),
               ("~x", lambda: ~x)]:
    try:
        r = f(); print(tag, r, r.parent())
    except Exception as e:
        print(tag, type(e).__name__, e)
for a in [AA(_sage_const_2 ).sqrt(), AA(-_sage_const_3 ), AA(QQ(_sage_const_1 )/_sage_const_4 ), AA(_sage_const_3 ).nth_root(_sage_const_3 )]:
    for b in [_sage_const_2 , -_sage_const_1 , QQ(_sage_const_2 )/_sage_const_3 , ZZ(_sage_const_5 ), int(_sage_const_7 ), AA(_sage_const_2 ), QQbar(_sage_const_2 ), QQbar(I)]:
        rs = [a + b, b + a, a - b, b - a, a * b, b * a, a / b, b / a, a ** _sage_const_2 , a ** -_sage_const_3 ]
        print([str(r.parent())[:_sage_const_14 ] for r in rs], [CDF(r).real().n(_sage_const_30 ) for r in rs[:_sage_const_4 ]])