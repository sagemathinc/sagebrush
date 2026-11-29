# Generated from ../test_number_field_integrity.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_0p1 = RealNumber('0.1'); _sage_const_1p5 = RealNumber('1.5'); _sage_const_2p0 = RealNumber('2.0'); _sage_const_100 = Integer(100); _sage_const_1en30 = RealNumber('1e-30'); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_0p5 = RealNumber('0.5'); _sage_const_0 = Integer(0); _sage_const_5 = Integer(5); _sage_const_9 = Integer(9); _sage_const_3p0 = RealNumber('3.0'); _sage_const_6 = Integer(6); _sage_const_12 = Integer(12)# Number fields against Sage: reals converted as the simplest rational,
# cyclotomic tuples, membership of integers and rationals, prime ideal
# powers as ideals, CyclotomicField's order and name, constructor keywords,
# exponents, norms and traces in QQ, and primes above composite numbers.

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)

x = polygen(QQ, 'x')
K = NumberField(x**_sage_const_2  - _sage_const_2 , 'a')
a = K.gen()

# a real is the simplest rational at its precision
print([K(v) for v in [_sage_const_0p1 , _sage_const_1p5 , _sage_const_2p0 , RealField(_sage_const_100 )(_sage_const_0p1 ), float(_sage_const_0p1 ), _sage_const_1en30 ]])
show(lambda: K(float('inf')))
print(K(_sage_const_1 /_sage_const_3 ), K([_sage_const_1 , _sage_const_2 ]), K(x**_sage_const_2  + x), K(x**_sage_const_3 ))

# a cyclotomic field reads a tuple as (numerator, denominator)
C = CyclotomicField(_sage_const_3 , 'z')
print(C((_sage_const_1 , _sage_const_2 )), C([_sage_const_1 , _sage_const_2 ]), C((_sage_const_3 , _sage_const_4 )))
for v in [(_sage_const_1 , _sage_const_2 , _sage_const_3 ), (_sage_const_3 ,), ()]:
    show(lambda: C(v))

# membership: the field's elements, integers and rationals
print([v in K for v in [ZZ(_sage_const_1 ), _sage_const_1 /_sage_const_2 , _sage_const_1 , _sage_const_0p5 , a, CyclotomicField(_sage_const_3 ).gen(), x, '1']])

# a prime ideal's power is an ideal
P = K.prime_above(_sage_const_2 )
print(P**_sage_const_2 , P**_sage_const_2  == K.ideal(_sage_const_2 ), P**_sage_const_0 , P**_sage_const_0  == K.ideal(_sage_const_1 ), (P**_sage_const_3 ).norm(), P**_sage_const_1  == P, (P**_sage_const_4 ) == K.ideal(_sage_const_4 ))
L = NumberField(x**_sage_const_2  + _sage_const_5 , 'b')
Q = L.prime_above(_sage_const_3 )
print((Q**_sage_const_2 ).norm(), Q**_sage_const_2  == Q**_sage_const_2 , Q**_sage_const_2  == L.ideal(_sage_const_9 ), (Q**_sage_const_2 ).factor())
show(lambda: P**(_sage_const_1 /_sage_const_2 ))

# CyclotomicField: the order and the name
print(CyclotomicField(_sage_const_1 ), CyclotomicField(_sage_const_2 ), CyclotomicField(_sage_const_3p0 ), CyclotomicField(_sage_const_6 ))
print(CyclotomicField(_sage_const_3 , 'zeta').variable_name(), CyclotomicField(_sage_const_3 ).variable_name(), CyclotomicField(_sage_const_5 , 'w').gen())
show(lambda: CyclotomicField(-_sage_const_1 ))
show(lambda: CyclotomicField(_sage_const_5 /_sage_const_2 ))

# constructor keywords
print(NumberField(x**_sage_const_2  - _sage_const_2 , 'b', check=False), NumberField(x**_sage_const_2  - _sage_const_2 , 'c', latex_name='C'))
show(lambda: NumberField(x**_sage_const_2  - _sage_const_2 , 'a', invalid=True))

# exponents, norms and traces
print(a**_sage_const_2 , a**-_sage_const_2 , a**(_sage_const_4 /_sage_const_2 ), a**_sage_const_0 , (a + _sage_const_1 )**_sage_const_5 , (a + _sage_const_1 )**-_sage_const_3 )
show(lambda: a**'2')
show(lambda: a**(_sage_const_1 /_sage_const_2 ))
show(lambda: a**_sage_const_2p0 )
print(a.norm(), a.trace(), parent(a.norm()), parent(a.trace()), (a + _sage_const_1 /_sage_const_2 ).norm(), a.absolute_norm())
print(a.polynomial(), (_sage_const_3 *a + _sage_const_1 /_sage_const_2 ).polynomial(), K(_sage_const_5 ).polynomial())

# primes above composite and rational numbers, and the degree filter
print(L.primes_above(_sage_const_12 ), L.primes_above(_sage_const_1 ), L.primes_above(-_sage_const_3 ), L.primes_above(_sage_const_3 /_sage_const_2 ))
print(L.primes_above(_sage_const_3 , degree=_sage_const_1 ), L.primes_above(_sage_const_3 , degree=_sage_const_2 ), L.primes_above(_sage_const_2 , degree=_sage_const_2p0 ), len(K.primes_above(_sage_const_4 )), K.primes_above(_sage_const_4 )[_sage_const_0 ].norm())
show(lambda: L.prime_above(_sage_const_3 , degree=_sage_const_2 ))
show(lambda: L.primes_above(_sage_const_2 , degree=_sage_const_1 /_sage_const_2 ))
print(L.prime_above(_sage_const_6 ))