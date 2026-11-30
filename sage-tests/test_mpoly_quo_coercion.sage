# Sage 10.10 distinguishes canonical coercion from explicit conversion.
R = PolynomialRing(GF(2), 'x,y')
x, y = R.gens()
Q = R.quo([x^2 - x, y^2 - y])
a = Q.gen()

def result(f):
    try:
        return f()
    except TypeError:
        return 'TypeError'

for name, k in [('other characteristic zero', GF(3)(0)),
                ('other characteristic one', GF(3)(1)),
                ('rational one', QQ(1)), ('rational half', QQ(1)/2),
                ('string', '1'), ('float', float(1)), ('infinity', float('inf')),
                ('symbolic one', SR(1)), ('same field', GF(2)(1)),
                ('modular multiple', Zmod(4)(3)), ('integer', int(1)),
                ('boolean', True), ('cover generator', x),
                ('integer polynomial', ZZ['x,y'].gen()),
                ('foreign variables', GF(2)['u,v'].one()),
                ('foreign coefficients', QQ['x,y'].zero())]:
    print(name, (Q.zero() == k, Q.one() == k, k == Q.one(), a == k),
          (result(lambda: a + k), result(lambda: k + a),
           result(lambda: a - k), result(lambda: k - a),
           result(lambda: a * k), result(lambda: k * a)))

print('explicit conversions', Q(GF(3)(1)), Q(QQ(1)), Q('1'))

for K in [GF(4, 'z'), GF(8, 'w')]:
    z = K.gen()
    b = a + z
    print('extension', b, z + a, a - z, z - a, a*z, z*a,
          b.parent().base_ring() is K, (b-z)^2 == b-z)
    print('extension one', Q.one() == K(1), K(1) == Q.one(),
          (a+K(1)).parent().base_ring() is K)

P = R.quo([x^2 - x, y^2 - y], names=('X', 'Y'))
K = GF(4, 'z')
print('extension names', P.gen() + K.gen())
print('extension polynomial', a + K['x,y'].gen(1))
print('extension shared parent', (a + K.gen()).parent() is (a + K.gen()).parent(), (K.gen() * a).parent() is (a - K.gen()).parent())
