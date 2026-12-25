# Generated from ../test_algebraic_floordiv.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_7 = Integer(7)# // by a constant polynomial of another ring: the constant is converted into the base ring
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
# constants of rings in several variables, over SR, towers and rational functions; the zero dividend
rings = (QQ['y,z'], PolynomialRing(QQ, _sage_const_1 , 'w'), SR['y'], ZZ['t']['y'], QQ['t'].fraction_field()['y'], QQ['y'].fraction_field(), K['y,z'])
for A in (AA, QQbar):
    x = A['x'].gen(); z = A['x'](_sage_const_0 )
    for R in rings:
        print(A, 'by', R)
        for d in (R(_sage_const_2 ), R(_sage_const_0 ), R.gen(_sage_const_0 )):
            show(lambda: x // d)
            show(lambda: z // d)
    for d in (ZZ['y'](_sage_const_0 ), _sage_const_0 , QQ(_sage_const_0 ), A['x'](_sage_const_0 ), RR['y'](_sage_const_2 ), GF(_sage_const_7 )['y'](_sage_const_2 ), GF(_sage_const_7 )['y'](_sage_const_0 ), RR(_sage_const_0 )):
        show(lambda: z // d)
        show(lambda: x // d)
# a relative number field keeps its answers
t = QQ['t'].gen()
L = K.extension(t**_sage_const_2  - _sage_const_3 , 'b')
show(lambda: L['x'](_sage_const_0 ) // K['x'].gen())
show(lambda: L['x'].gen() // L['x'](_sage_const_2 ))