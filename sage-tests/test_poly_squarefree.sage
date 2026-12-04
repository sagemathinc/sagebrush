# is_squarefree of univariate polynomials over ZZ and QQ, as Sage 10.10: the content over ZZ
# (4x = 2^2 x is not squarefree), units, zero, constants, repeated factors of high degree.
# One line per item, an error printed as its name.  The .out is Sage 10.10's.
RZ = PolynomialRing(ZZ, 'x')
RQ = PolynomialRing(QQ, 'y')
x = RZ.gen()
y = RQ.gen()
def show(f):
    try:
        print(f())
    except Exception as ex:
        print(type(ex).__name__)
def coeffs(n, seed):
    return [((i + seed) ** 3 * 7 + i * i * 11 + seed) % 201 - 100 for i in range(n + 1)]
p20 = RZ(coeffs(20, 3))
q20 = RZ(coeffs(20, 4))
rows = [
    lambda: (x**2 - 1).is_squarefree(),
    lambda: ((x - 1)**2).is_squarefree(),
    lambda: (4*x).is_squarefree(),
    lambda: (6*x).is_squarefree(),
    lambda: (-6*x**2 + 6).is_squarefree(),
    lambda: (12*x + 12).is_squarefree(),
    lambda: (2*x**2).is_squarefree(),
    lambda: RZ(4).is_squarefree(),
    lambda: RZ(-6).is_squarefree(),
    lambda: RZ(1).is_squarefree(),
    lambda: RZ(-1).is_squarefree(),
    lambda: RZ(0).is_squarefree(),
    lambda: RQ(0).is_squarefree(),
    lambda: RQ(4).is_squarefree(),
    lambda: (4*y).is_squarefree(),
    lambda: (y**2/9 - 1/4).is_squarefree(),
    lambda: ((y - 1/2)**3 * (y + 3)).is_squarefree(),
    lambda: (p20 * q20).is_squarefree(),
    lambda: (p20**2 * q20).is_squarefree(),
    lambda: (p20 * q20**3).change_ring(QQ).is_squarefree(),
    lambda: (x**128 - 1).is_squarefree(),
    lambda: ((x**64 - 1) * (x**32 - 1)).is_squarefree(),
]
for r in rows:
    show(r)
