# Constant polynomials where Sage 10.10 has another answer: see test_poly_constant_numbers_dev.deviations.md.
def show(f):
    try:
        v = f()
    except Exception as e:
        return type(e).__name__
    return '%s in %s' % (v, parent(v)) if hasattr(v, 'parent') else str(v)

# a constant of an extension field, as the element itself
a = GF(9, 'a')
for F in (int, RR, CC, RealField(100), ComplexField(100)):
    print(show(lambda: F(a(2))), '|', show(lambda: F(a['x'](2))))

# matrices of intervals, with any entry
print(show(lambda: matrix(RIF, 1, 1, [5/2])), '|', show(lambda: matrix(RIF, 1, 1, [QQ['x'](5/2)])))

# an interval and a number of a field in the complex numbers
for K in (QuadraticField(-1, 'j'), CyclotomicField(5), NumberField(QQ['x'].gen()^3 - 2, 'c')):
    print(show(lambda: RIF(1) + K(2)), '|', show(lambda: K(2)*RIF(1)))

# an integral constant as the integer argument of a function
c = QQ['x'](2)
print(show(lambda: randint(c, c)), show(lambda: random_prime(c)), show(lambda: len(random_vector(ZZ, c))), show(lambda: PowerSeriesRing(QQ, 'y', default_prec=c).default_prec()), show(lambda: fibonacci(c)), show(lambda: AA['x'](3)^c))

# more digits from a complex number, as from the number itself
print(show(lambda: RealField(100)(CC(0.1))), '|', show(lambda: RealField(100)(CC['x'](0.1))))

# a residue as a rational number, and rings where Sage finds no map
print(show(lambda: QQ(GF(5)(2))), '|', show(lambda: QQ(GF(5)['x'](2))), '|', show(lambda: RIF(GF(5)['x'](2))))
print(show(lambda: RR['y'](Frac(ZZ['x'])(5/2))), '|', show(lambda: RDF['y'](Frac(ZZ['x,z'])(5/2))), '|', show(lambda: RR['y'](Frac(QQ['x,z'])(2))))
