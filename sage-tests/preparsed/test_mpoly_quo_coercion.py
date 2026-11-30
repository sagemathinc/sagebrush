# Generated from ../test_mpoly_quo_coercion.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_8 = Integer(8)# Sage 10.10 distinguishes canonical coercion from explicit conversion.
R = PolynomialRing(GF(_sage_const_2 ), 'x,y')
x, y = R.gens()
Q = R.quo([x**_sage_const_2  - x, y**_sage_const_2  - y])
a = Q.gen()

def result(f):
    try:
        return f()
    except TypeError:
        return 'TypeError'

for name, k in [('other characteristic zero', GF(_sage_const_3 )(_sage_const_0 )),
                ('other characteristic one', GF(_sage_const_3 )(_sage_const_1 )),
                ('rational one', QQ(_sage_const_1 )), ('rational half', QQ(_sage_const_1 )/_sage_const_2 ),
                ('string', '1'), ('float', float(_sage_const_1 )), ('infinity', float('inf')),
                ('symbolic one', SR(_sage_const_1 )), ('same field', GF(_sage_const_2 )(_sage_const_1 )),
                ('modular multiple', Zmod(_sage_const_4 )(_sage_const_3 )), ('integer', int(_sage_const_1 )),
                ('boolean', True), ('cover generator', x),
                ('integer polynomial', ZZ['x,y'].gen()),
                ('foreign variables', GF(_sage_const_2 )['u,v'].one()),
                ('foreign coefficients', QQ['x,y'].zero())]:
    print(name, (Q.zero() == k, Q.one() == k, k == Q.one(), a == k),
          (result(lambda: a + k), result(lambda: k + a),
           result(lambda: a - k), result(lambda: k - a),
           result(lambda: a * k), result(lambda: k * a)))

print('explicit conversions', Q(GF(_sage_const_3 )(_sage_const_1 )), Q(QQ(_sage_const_1 )), Q('1'))

for K in [GF(_sage_const_4 , 'z'), GF(_sage_const_8 , 'w')]:
    z = K.gen()
    b = a + z
    print('extension', b, z + a, a - z, z - a, a*z, z*a,
          b.parent().base_ring() is K, (b-z)**_sage_const_2  == b-z)
    print('extension one', Q.one() == K(_sage_const_1 ), K(_sage_const_1 ) == Q.one(),
          (a+K(_sage_const_1 )).parent().base_ring() is K)

P = R.quo([x**_sage_const_2  - x, y**_sage_const_2  - y], names=('X', 'Y'))
K = GF(_sage_const_4 , 'z')
print('extension names', P.gen() + K.gen())
print('extension polynomial', a + K['x,y'].gen(_sage_const_1 ))
print('extension shared parent', (a + K.gen()).parent() is (a + K.gen()).parent(), (K.gen() * a).parent() is (a - K.gen()).parent())