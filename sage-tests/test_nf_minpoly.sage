# Minimal polynomials of number field elements: rational elements, zero, generators, elements of
# lower degree than the field, and elements whose characteristic polynomial is a proper power.
x = polygen(QQ, 'x')
K.<a> = NumberField(x^3 - x - 1)
print([e.minpoly() for e in [a, a^5 + a + 1, K(3), K(0), -a^2 + 7/3*a, (a + 1)^10]])
L.<b> = NumberField(x^4 - 2)
print([e.minpoly() for e in [b, b^2, b^2 + 1, 3*b^2 - 5, b + b^3, K(1/2) if False else L(1/2)]])
M.<c> = NumberField(x^6 + x + 1)
print([e.minpoly() for e in [c, c^3 + 2*c, c^6, 2*c - 1]])
Z.<z> = CyclotomicField(12)
print([e.minpoly() for e in [z, z^2, z^3, z^4, z^6, z + z^-1, z^2 + z^-2]])
Q.<r> = QuadraticField(-5)
print([e.minpoly('t') for e in [r, 1 + r, (1 + r)/2]])
print([e.charpoly() for e in [b^2, z^3, K(5)]])
