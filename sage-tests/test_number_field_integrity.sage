# Number fields against Sage: reals converted as the simplest rational,
# cyclotomic tuples, membership of integers and rationals, prime ideal
# powers as ideals, CyclotomicField's order and name, constructor keywords,
# exponents, norms and traces in QQ, and primes above composite numbers.

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)

x = polygen(QQ, 'x')
K = NumberField(x^2 - 2, 'a')
a = K.gen()

# a real is the simplest rational at its precision
print([K(v) for v in [0.1, 1.5, 2.0, RealField(100)(0.1), float(0.1), 1e-30]])
show(lambda: K(float('inf')))
print(K(1/3), K([1, 2]), K(x^2 + x), K(x^3))

# a cyclotomic field reads a tuple as (numerator, denominator)
C = CyclotomicField(3, 'z')
print(C((1, 2)), C([1, 2]), C((3, 4)))
for v in [(1, 2, 3), (3,), ()]:
    show(lambda: C(v))

# membership: the field's elements, integers and rationals
print([v in K for v in [ZZ(1), 1/2, 1, 0.5, a, CyclotomicField(3).gen(), x, '1']])

# a prime ideal's power is an ideal
P = K.prime_above(2)
print(P^2, P^2 == K.ideal(2), P^0, P^0 == K.ideal(1), (P^3).norm(), P^1 == P, (P^4) == K.ideal(4))
L = NumberField(x^2 + 5, 'b')
Q = L.prime_above(3)
print((Q^2).norm(), Q^2 == Q^2, Q^2 == L.ideal(9), (Q^2).factor())
show(lambda: P^(1/2))

# CyclotomicField: the order and the name
print(CyclotomicField(1), CyclotomicField(2), CyclotomicField(3.0), CyclotomicField(6))
print(CyclotomicField(3, 'zeta').variable_name(), CyclotomicField(3).variable_name(), CyclotomicField(5, 'w').gen())
show(lambda: CyclotomicField(-1))
show(lambda: CyclotomicField(5/2))

# constructor keywords
print(NumberField(x^2 - 2, 'b', check=False), NumberField(x^2 - 2, 'c', latex_name='C'))
show(lambda: NumberField(x^2 - 2, 'a', invalid=True))

# exponents, norms and traces
print(a^2, a^-2, a^(4/2), a^0, (a + 1)^5, (a + 1)^-3)
show(lambda: a^'2')
show(lambda: a^(1/2))
show(lambda: a^2.0)
print(a.norm(), a.trace(), parent(a.norm()), parent(a.trace()), (a + 1/2).norm(), a.absolute_norm())
print(a.polynomial(), (3*a + 1/2).polynomial(), K(5).polynomial())

# primes above composite and rational numbers, and the degree filter
print(L.primes_above(12), L.primes_above(1), L.primes_above(-3), L.primes_above(3/2))
print(L.primes_above(3, degree=1), L.primes_above(3, degree=2), L.primes_above(2, degree=2.0), len(K.primes_above(4)), K.primes_above(4)[0].norm())
show(lambda: L.prime_above(3, degree=2))
show(lambda: L.primes_above(2, degree=1/2))
print(L.prime_above(6))

# primes above a composite by residue degree, then p; cyclotomic tuples of
# integers only; reals in embedded fields; constant polynomials; ideal
# methods and exponents; exponent dispatch; integer literals as text
print([P.smallest_integer() for P in K.primes_above(21)], K.prime_above(21).smallest_integer(), [P.smallest_integer() for P in K.primes_above(7/3)])
M = NumberField(x^3 - 2, 'c')
print([(P.smallest_integer(), P.residue_class_degree()) for P in M.primes_above(5 * 31)], [(P.smallest_integer(), P.residue_class_degree()) for P in L.primes_above(42)])
print(C((2, 4)), C((-3, 6)), C((1.0, 2)))
for v in [(1/2, 3), (1, 0)]:
    show(lambda: C(v))
R.<w> = QQ[]
print([v in C for v in [0.5, 0.1, RR(2).sqrt(), R(1), R(3), w]], [v in K for v in [0.5, R(1), R(1/2)]], 0.5 in QuadraticField(2))
print((P^1).factor() == P.factor(), (Q^2).is_prime(), Q.is_prime(), P^True == P, P^int(2))
show(lambda: P^(2/1))
show(lambda: a^RR(0.5))
show(lambda: a^RR(2))
show(lambda: a^2.5)
print(CyclotomicField('3'), CyclotomicField(' 3'), len(K.primes_above(21, degree='1')), len(K.primes_above('21')))
show(lambda: CyclotomicField('3.0'))
show(lambda: K.primes_above(21, degree='1/1'))

# powers of rational ideals and of prime-ideal powers, True as 1, absolute
# norms; no complex value is a member; integer text as Sage reads it in
# tuples, orders and degrees, rational text for primes_above
print(((P**2)**2).norm(), (Q**2)**True == Q**2, (P**2).absolute_norm(), (Q**2)**3 == Q**6, ((Q**2)**2).norm(), (Q**2).absolute_norm(), (P**2)**0)
print([v in C for v in [ComplexField(100)(1, 1), ComplexField(100)(1, 0), CC(0.5), CC(0.5, 1), CDF(0.5)]])
print(C(('0x2', 3)), C(('2', '3')), C((' 2', 3)), C((b'2', 3)))
for t in [('1.0', 2), ('2/1', 3)]:
    show(lambda: C(t))
print(CyclotomicField('0x3'), CyclotomicField('011'), CyclotomicField('0b11'), len(K.primes_above(21, degree='0x1')))
print([R.smallest_integer() for R in K.primes_above('7/3')], len(K.primes_above('0x15')), len(K.primes_above(' 21 ')), len(K.primes_above('7.0')))
print(len((P**1).factor()), list((P**1).factor()) == [(P, 1)], list((Q**2).factor()) == [(Q, 2)])
print(len(K.primes_above('1e3')), [R.smallest_integer() for R in K.primes_above('1e3')], len(K.primes_above('7.0e0')))
