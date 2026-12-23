# Generated from ../test_matrix_number_field_entries.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_50 = Integer(50); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_5 = Integer(5); _sage_const_0 = Integer(0); _sage_const_4 = Integer(4)# Matrices whose entries are elements of a number field, and joins with them (review of #20374)
def p(*fs):
    for f in fs:
        try:
            r = f(); s = repr(r).replace("\n", " / ") + (" | " + str(r.base_ring())[:_sage_const_50 ] if hasattr(r, "base_ring") else "")
        except Exception as e:
            s = type(e).__name__
        print(s)

x = polygen(QQ, 'x'); y = var('y')
for K in (NumberField(x**_sage_const_3  - _sage_const_2 , 't'), QuadraticField(_sage_const_2 , 's'), QuadraticField(-_sage_const_1 , 'j'), CyclotomicField(_sage_const_5 )):
    print(K); t = K.gen(); A = matrix(K, [[t, _sage_const_1 ], [_sage_const_2 , _sage_const_1 /_sage_const_2 ]]); u = matrix([[K(_sage_const_1 ), K(_sage_const_0 )]]); v = matrix([[K(_sage_const_1 )], [K(_sage_const_0 )]])
    p(lambda: u, lambda: matrix([[t, _sage_const_1 ]]), lambda: matrix([[K(_sage_const_1 ), _sage_const_2 ]]), lambda: matrix([[K(_sage_const_1 ), _sage_const_1 /_sage_const_2 ]]), lambda: matrix(_sage_const_2 , [K(_sage_const_1 ), K(_sage_const_2 ), K(_sage_const_3 ), K(_sage_const_4 )]), lambda: matrix(_sage_const_1 , _sage_const_2 , [K(_sage_const_0 ), K(_sage_const_0 )]))
    p(lambda: A.stack(u), lambda: A.augment(v), lambda: u.stack(A), lambda: v.augment(A), lambda: u + u, lambda: u*A, lambda: A*v, lambda: v.transpose()*v)
    p(lambda: A.stack(matrix([[_sage_const_1 , _sage_const_2 ]])), lambda: A.stack(vector([K(_sage_const_1 ), K(_sage_const_2 )])), lambda: A.augment(vector([_sage_const_1 /_sage_const_2 , _sage_const_3 ])), lambda: matrix([[K(_sage_const_1 ), K(_sage_const_0 )], [K(_sage_const_0 ), K(_sage_const_1 )]]).inverse())
    p(lambda: u == matrix(QQ, [[_sage_const_1 , _sage_const_0 ]]), lambda: diagonal_matrix([K(_sage_const_1 ), K(_sage_const_2 )]), lambda: column_matrix([[K(_sage_const_1 ), K(_sage_const_2 )]]), lambda: vector([K(_sage_const_1 ), K(_sage_const_0 )]))
    if K is not CyclotomicField(_sage_const_5 ):
        p(lambda: A.stack(matrix([[SR(_sage_const_1 ), SR(_sage_const_2 )]])), lambda: A.stack(matrix([[y, _sage_const_1 ]])), lambda: A.stack(vector(SR, [_sage_const_1 , _sage_const_2 ])))
L = NumberField(x**_sage_const_2  - _sage_const_3 , 'c'); K = NumberField(x**_sage_const_2  - _sage_const_2 , 's')
p(lambda: matrix(K, _sage_const_1 , [K.gen()]).stack(matrix(L, _sage_const_1 , [_sage_const_1 ])), lambda: matrix(K, _sage_const_1 , [K.gen()]).stack(matrix([[L(_sage_const_1 )]])))