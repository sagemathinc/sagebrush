# Generated from ../test_exact_polynomial_inputs.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_30 = Integer(30); _sage_const_27 = Integer(27); _sage_const_8 = Integer(8); _sage_const_3 = Integer(3)# Exact polynomial inputs pinned to Sage 10.10.
def show(label, result):
    try:
        print(label, result())
    except Exception as e:
        print(label, type(e).__name__)

Q = QQ['x']
show("large root index", lambda: Q(_sage_const_2 )**(QQ(_sage_const_1 )/_sage_const_2 **_sage_const_30 ))
show("large root index on denominator", lambda: Q(QQ(_sage_const_1 )/_sage_const_2 )**(QQ(_sage_const_1 )/_sage_const_2 **_sage_const_30 ))
show("large root index on unit", lambda: Q(_sage_const_1 )**(QQ(_sage_const_1 )/_sage_const_2 **_sage_const_30 ))
show("root at bit length", lambda: Q(_sage_const_2 )**(QQ(_sage_const_1 )/_sage_const_2 ))
show("signed rational exact root", lambda: Q(-QQ(_sage_const_27 )/_sage_const_8 )**(QQ(_sage_const_1 )/_sage_const_3 ))
show("mixed-script coefficient", lambda: Q('x + 1\u0660'))
show("mixed-script exponent", lambda: Q('x^1\u0660'))
show("ASCII rational", lambda: Q('x + 10/20'))
show("Unicode identifier", lambda: QQ['a\u0660']('a\u0660 + 10'))