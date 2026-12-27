# restore() and a user's own names, a float beside a rational block, and
# ideals in local term orders (#20831, #19635, #21655)
def row(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
# #20831: digits is no default global of Sage, so restore() leaves it alone
slider = 5; ZZ = 7; factor = 8; digits = [1, 2, 3]
restore()
print(digits, slider, ZZ, factor(12))
restore('ZZ')
print(ZZ)
# #19635: a Python float is a float, not an exact rational
def blk(*row):
    m = block_matrix([list(row)], subdivide=False)
    return m.list(), m.base_ring()
one = matrix(QQ, [[1]])
row("QQ, float", lambda: blk(one, float('2.5')))
row("ZZ, float", lambda: blk(matrix(ZZ, [[1]]), float('0.1')))
row("float first", lambda: blk(float('0.1'), one))
row("QQ, complex", lambda: blk(one, complex(0, 1)))
row("QQ, literal", lambda: blk(one, 0.1))
row("RR, float", lambda: blk(matrix(RR, [[1]]), float('0.5')))
row("QQ, int", lambda: blk(one, int(3)))
# #21655: dimensions in local orders (the localization at the origin)
for order in ('neglex', 'negdegrevlex', 'negdeglex'):
    R = PolynomialRing(QQ, 'x,y,z', order=order); x, y, z = R.gens()
    row(order, lambda: [R.ideal(g).dimension() for g in (
        [x - 1, y], [x, y], [x], [R(0)], [R(1)], [x - x^2, y], [x*y, x*z], [x*(y - 1), y*(x - 1)],
        [x*(x - 1), y*(x - 1), z*(x - 1)], [x^2 - y^3, z], [x*y*z], [x + y + x*y, y - z^2])])
R = PolynomialRing(QQ, 'x,y,z', order='degrevlex'); x, y, z = R.gens()
row("global", lambda: [R.ideal(g).dimension() for g in ([x - 1, y], [x*y, x*z], [x*(x - 1), y*(x - 1), z*(x - 1)], [R(1)])])
R = PolynomialRing(GF(7), 'x,y', order='neglex'); x, y = R.gens()
row("GF(7)", lambda: [R.ideal(g).dimension() for g in ([x - 1, y], [x*y + x^2*y], [x^7 - x, y])])
for order in ('neglex', 'negdeglex'):
    R = PolynomialRing(QQ, 'x,y', order=order); x, y = R.gens()
    row("one generator", lambda: [R.ideal(g).groebner_basis() for g in (x^2 - y^3, x - 1, 2*x, x + y^2)])
R = PolynomialRing(QQ, 'h,hh', order='neglex'); h, hh = R.gens()
row("names h, hh", lambda: (R.ideal(h - 1, hh).dimension(), R.ideal(h, hh).dimension(), R.ideal(h*(hh - 1)).dimension()))
# subdivisions and symbolic entries beside a float
z = matrix(ZZ, [[1]]); f = float(0.5)
print(block_matrix([[z, f], [f, z]])); print(block_matrix([[z, f], [f, z]]).subdivisions())
print(block_matrix([[matrix(GF(5), [[1]]), 2], [0, z]]))
row("QQ, pi", lambda: blk(one, pi))
row("QQ, pi, float", lambda: blk(one, pi, f)[1])
import numpy as np
row("ZZ, numpy", lambda: (blk(z, np.float64(2.5)), blk(z, np.float32(2.5)), blk(z, np.complex128(2.5)), blk(z, np.int64(2))))
row("numpy, RDF", lambda: [blk(c, matrix(RDF, [[1]])) for c in (np.float32(1.5), np.float64(1.5))])
row("numpy, CDF", lambda: [blk(np.complex128(1+2j), matrix(CDF, [[1]])), blk(np.complex64(1+2j), matrix(CDF, [[1]]))])
R = PolynomialRing(QQ, 'x,y', order='neglex'); x, y = R.gens()
row("redundant", lambda: [R.ideal(g).groebner_basis() for g in ((x, x^2), (x, 2*x), (x, x*y), (x - 1, y), ((x - 1)*(y - 1), x*(x - 1)))])
row("equal", lambda: (R.ideal(x) == R.ideal(x, x^2), R.ideal(x - 1, y) == R.ideal(R(1))))
row("variety", lambda: R.ideal(x*(x - 1), y*(x - 1)).variety())
row("variety of the whole ring", lambda: R.ideal(x - 1, y).variety())
for S in (PolynomialRing(Zmod(4), 'x,y'), PolynomialRing(Zmod(4), 'x,y', order='neglex')):
    row("dimension over Z/4", lambda: S.ideal(S.gen(0) - 1, S.gen(1)).dimension())
