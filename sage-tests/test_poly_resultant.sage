# Resultants and discriminants of univariate polynomials over ZZ and QQ, as Sage 10.10:
# constants, zero, shared factors, rational coefficients, either degree larger, and a
# degree-40 pair whose resultant has hundreds of digits.  One line per item, an error
# printed as its name.  The .out is Sage 10.10's.
RZ = PolynomialRing(ZZ, 'x')
RQ = PolynomialRing(QQ, 'x')
x = RZ.gen()
y = RQ.gen()
def show(f):
    try:
        v = f()
        print(v, parent(v))
    except Exception as ex:
        print(type(ex).__name__)
def coeffs(n, seed):
    return [((i + seed) ** 3 * 7 + i * i * 11 + seed) % 2001 - 1000 for i in range(n + 1)]
f40 = RZ(coeffs(40, 3))
g40 = RZ(coeffs(39, 5))
rows = [
    lambda: (x**2 - 2).resultant(x**2 - 3),
    lambda: (x - 1).resultant(x**2 - 1),
    lambda: RZ(5).resultant(1 + 2*x + 3*x**2),
    lambda: (1 + 2*x + 3*x**2).resultant(RZ(5)),
    lambda: RZ(0).resultant(x + 1),
    lambda: RZ(7).resultant(RZ(3)),
    lambda: (x**3 + 2*x + 1).resultant(x**5 - x + 4),
    lambda: (x**5 - x + 4).resultant(x**3 + 2*x + 1),
    lambda: (-3*x**4 + x - 2).resultant(2*x**2 - 5),
    lambda: (y**2/3 - y/2 + 1).resultant(y**3 - y/5),
    lambda: (y/7 + 1).resultant(y**2/4 - 9),
    lambda: ((x**2 + 1) * (x**3 - x + 1)).resultant((x**2 + 1) * (x + 5)),
    lambda: f40.resultant(g40),
    lambda: g40.resultant(f40),
    lambda: (x**2 + x + 1).discriminant(),
    lambda: (x**3 - 2).discriminant(),
    lambda: (y**3/2 - y + 1/3).discriminant(),
    lambda: f40.discriminant(),
    lambda: ((x - 1)**2 * (x + 2)).discriminant(),
    lambda: RZ(3).discriminant(),
    lambda: RQ(0).discriminant(),
    lambda: (x + 1).resultant(PolynomialRing(ZZ, 'w').gen() - 1),
    lambda: (x + 1).resultant(ZZ(2)),
    lambda: (y + 1).resultant(y - 1),
    lambda: (y + 1).discriminant(),
    lambda: RQ(0).resultant(y),
    lambda: RZ(-(2**15000)).resultant(x) + 2**15000,
    lambda: (x + 1).resultant(PolynomialRing(RR, 'x').gen() - 1),
    lambda: (x + 1).resultant(PolynomialRing(GF(5), 'x').gen() - 1),
    lambda: (x**2 + 5*x + 1).resultant(PolynomialRing(GF(5), 'x').gen() - 2),
    lambda: (x + 1).resultant(__import__('fractions').Fraction(1, 2)),
    lambda: (x + 1).resultant(PolynomialRing(Zmod(8), 'x').gen() + 2),
    lambda: (x**2 + 3).resultant(PolynomialRing(Zmod(8), 'x').gen() + 2),
    lambda: (x + 1).resultant(PolynomialRing(QuadraticField(2), 'x').gen() + 2),
    lambda: (x**2 - 3).resultant(PolynomialRing(QuadraticField(2), 'x').gen() + QuadraticField(2).gen()),
    lambda: (x + 1).resultant(QQ(1)/2),
    lambda: (y + 1).resultant(PolynomialRing(GF(5), 'x').gen() + 2),
    lambda: (x + 2**53 + 1).resultant(PolynomialRing(RR, 'x').gen() + 2**53),
]
for r in rows:
    show(r)
