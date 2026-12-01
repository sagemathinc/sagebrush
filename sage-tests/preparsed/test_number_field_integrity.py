# Generated from ../test_number_field_integrity.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_0p1 = RealNumber('0.1'); _sage_const_1p5 = RealNumber('1.5'); _sage_const_2p0 = RealNumber('2.0'); _sage_const_100 = Integer(100); _sage_const_1en30 = RealNumber('1e-30'); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_0p5 = RealNumber('0.5'); _sage_const_0 = Integer(0); _sage_const_5 = Integer(5); _sage_const_9 = Integer(9); _sage_const_3p0 = RealNumber('3.0'); _sage_const_6 = Integer(6); _sage_const_12 = Integer(12); _sage_const_21 = Integer(21); _sage_const_7 = Integer(7); _sage_const_31 = Integer(31); _sage_const_42 = Integer(42); _sage_const_1p0 = RealNumber('1.0'); _sage_const_2p5 = RealNumber('2.5'); _sage_const_20000 = Integer(20000)# Number fields against Sage: reals converted as the simplest rational,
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

# primes above a composite by residue degree, then p; cyclotomic tuples of
# integers only; reals in embedded fields; constant polynomials; ideal
# methods and exponents; exponent dispatch; integer literals as text
print([P.smallest_integer() for P in K.primes_above(_sage_const_21 )], K.prime_above(_sage_const_21 ).smallest_integer(), [P.smallest_integer() for P in K.primes_above(_sage_const_7 /_sage_const_3 )])
M = NumberField(x**_sage_const_3  - _sage_const_2 , 'c')
print([(P.smallest_integer(), P.residue_class_degree()) for P in M.primes_above(_sage_const_5  * _sage_const_31 )], [(P.smallest_integer(), P.residue_class_degree()) for P in L.primes_above(_sage_const_42 )])
print(C((_sage_const_2 , _sage_const_4 )), C((-_sage_const_3 , _sage_const_6 )), C((_sage_const_1p0 , _sage_const_2 )))
for v in [(_sage_const_1 /_sage_const_2 , _sage_const_3 ), (_sage_const_1 , _sage_const_0 )]:
    show(lambda: C(v))
R = QQ['w']; (w,) = R._first_ngens(1)
print([v in C for v in [_sage_const_0p5 , _sage_const_0p1 , RR(_sage_const_2 ).sqrt(), R(_sage_const_1 ), R(_sage_const_3 ), w]], [v in K for v in [_sage_const_0p5 , R(_sage_const_1 ), R(_sage_const_1 /_sage_const_2 )]], _sage_const_0p5  in QuadraticField(_sage_const_2 ))
print((P**_sage_const_1 ).factor() == P.factor(), (Q**_sage_const_2 ).is_prime(), Q.is_prime(), P**True == P, P**int(_sage_const_2 ))
show(lambda: P**(_sage_const_2 /_sage_const_1 ))
show(lambda: a**RR(_sage_const_0p5 ))
show(lambda: a**RR(_sage_const_2 ))
show(lambda: a**_sage_const_2p5 )
print(CyclotomicField('3'), CyclotomicField(' 3'), len(K.primes_above(_sage_const_21 , degree='1')), len(K.primes_above('21')))
show(lambda: CyclotomicField('3.0'))
show(lambda: K.primes_above(_sage_const_21 , degree='1/1'))

# powers of rational ideals and of prime-ideal powers, True as 1, absolute
# norms; no complex value is a member; integer text as Sage reads it in
# tuples, orders and degrees, rational text for primes_above
print(((P**_sage_const_2 )**_sage_const_2 ).norm(), (Q**_sage_const_2 )**True == Q**_sage_const_2 , (P**_sage_const_2 ).absolute_norm(), (Q**_sage_const_2 )**_sage_const_3  == Q**_sage_const_6 , ((Q**_sage_const_2 )**_sage_const_2 ).norm(), (Q**_sage_const_2 ).absolute_norm(), (P**_sage_const_2 )**_sage_const_0 )
print([v in C for v in [ComplexField(_sage_const_100 )(_sage_const_1 , _sage_const_1 ), ComplexField(_sage_const_100 )(_sage_const_1 , _sage_const_0 ), CC(_sage_const_0p5 ), CC(_sage_const_0p5 , _sage_const_1 ), CDF(_sage_const_0p5 )]])
print(C(('0x2', _sage_const_3 )), C(('2', '3')), C((' 2', _sage_const_3 )), C((b'2', _sage_const_3 )))
for t in [('1.0', _sage_const_2 ), ('2/1', _sage_const_3 )]:
    show(lambda: C(t))
print(CyclotomicField('0x3'), CyclotomicField('011'), CyclotomicField('0b11'), len(K.primes_above(_sage_const_21 , degree='0x1')))
print([R.smallest_integer() for R in K.primes_above('7/3')], len(K.primes_above('0x15')), len(K.primes_above(' 21 ')), len(K.primes_above('7.0')))
print(len((P**_sage_const_1 ).factor()), list((P**_sage_const_1 ).factor()) == [(P, _sage_const_1 )], list((Q**_sage_const_2 ).factor()) == [(Q, _sage_const_2 )])
print(len(K.primes_above('1e3')), [R.smallest_integer() for R in K.primes_above('1e3')], len(K.primes_above('7.0e0')))
# primes_above reads text as Sage evaluates it (an exponent's leading zeros
# are no size); integer text as Integer reads it (underscores anywhere, ASCII
# digits only); a rational ideal's absolute norm in QQ
def kind(f):
    try:
        r = f()
        print([R.smallest_integer() for R in r] if isinstance(r, list) else r)
    except Exception as e:
        print(type(e).__name__)
K2 = NumberField(x**_sage_const_2  - _sage_const_2 , 'a')
for t in ['7.0e+0000000000000000000', '7E+00', '0x7/0x3', '7/-3', '0x7/-0x3', '0b111/11', '0o7/3', '7_0/3', '1_4.0', '7//3', '7/3/1', '--7/3', '7*3', '7+3', '2^3', '7**2', '(7)/3', '7/1.5', '1e-1', '007/3', '0x7e1', '_7/3', 'e1', '7/0', '7\x00/3', '٧/3']:
    kind(lambda: K2.primes_above(t))
show(lambda: K2.prime_above('0x15', degree=_sage_const_3 ))
show(lambda: K2.prime_above('7/3', degree=_sage_const_3 ))
C3 = CyclotomicField(_sage_const_3 )
print(C3(('2__0', _sage_const_3 )), CyclotomicField('_3'), CyclotomicField(b'0x_3'), CyclotomicField(' 3 '), C3(('_2', '0x3')))
for t in ['٣', '3 ', '0 x3', '3.0']:
    kind(lambda: CyclotomicField(t))
I2 = K2.prime_above(_sage_const_2 )**_sage_const_2 
print(I2, parent(I2.absolute_norm()), parent(K2.ideal(_sage_const_3 ).absolute_norm()), K2.ideal(_sage_const_3 ).absolute_norm())
# a long blank text is read in one pass
for t in [' ' * _sage_const_20000  + '!', ' ' * _sage_const_20000  + '3']:
    kind(lambda: CyclotomicField(t))
# bytes are read up to a NUL
print(C3((b'3\x00\xff', _sage_const_2 )), CyclotomicField(b'3\x00\xff'))