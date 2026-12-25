# Generated from ../test_algebraic_floordiv.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0)# // by a constant polynomial of another ring: the constant is converted into the base ring
def show(f):
    try:
        r = f()
        print(r, '|', parent(r))
    except (TypeError, ZeroDivisionError, ValueError) as e:
        print(type(e).__name__)

K = QuadraticField(_sage_const_2 , 'a')
for A in (AA, QQbar):
    p = A['x'].gen()**_sage_const_2  + _sage_const_3 *A['x'].gen() + _sage_const_1 
    for B in (ZZ, QQ, K, AA, QQbar):
        for v in 'xy':
            print(A, 'by', B, v)
            R = B[v]
            show(lambda: p // R(_sage_const_2 ))
            show(lambda: p // R(_sage_const_1 ))
            show(lambda: p // R(_sage_const_0 ))
            show(lambda: p // (R.gen() + _sage_const_1 ))
# a constant with no image in the base ring
x = AA['x'].gen()
show(lambda: (x**_sage_const_2  + _sage_const_1 ) // QQbar['y'](QQbar(I)))
show(lambda: (x**_sage_const_2  + _sage_const_1 ) // QQbar['y'](QQbar(I)**_sage_const_2 ))
show(lambda: (x**_sage_const_2  + _sage_const_2 ) // K['y'](K.gen()))