# Arithmetic of a number field element, a power series or a fraction with an object that
# converts into its ring but does not coerce: a polynomial, a vector, a symbol, a residue
# (part of #3045)
import operator
def show(label, f):
    try:
        r = f()
        print(label, "|", r)
    except Exception as e:
        print(label, "| ERR", type(e).__name__)

K.<a> = QuadraticField(2)
t = QQ['t'].gen(); z = ZZ['t'].gen(); u = QQ['u'].gen()
S = PowerSeriesRing(ZZ, 't'); s = S.gen(); q = PowerSeriesRing(QQ, 't').gen(); l = LaurentSeriesRing(QQ, 't').gen()
show("field, QQ[t]", lambda: [t + a, a + t, a - t, t - a, a*t, t*a, t/a])
show("field, ZZ[t]", lambda: [z + a, a*z, a*(z^2 - 2)])
show("the ring", lambda: (t + a).parent() is K['t'])
show("field, a fraction", lambda: [a/(z + 1), a - 1/t, 1/t*a, a/(1/t)])
show("the generator's name", lambda: a*QQ['a'].gen())
show("cyclotomic", lambda: CyclotomicField(5).gen()*t)
show("equality", lambda: [K(1) == vector(ZZ, [1]), vector(ZZ, [1]) == K(1), K(1) == [1], K(1) == QQ['t'](1), a == t, K(1) == matrix(ZZ, [[1]])])
show("conversion", lambda: K(t^3))
show("field + list", lambda: a + [1])
show("field, GF(5)[t]", lambda: a*GF(5)['t'].gen())
v = vector(ZZ, [2, 3])
show("series, vector", lambda: [s*v, v*s, q*v, l*v, q*vector(QQ, [1/2, 3])])
show("fraction, vector", lambda: [1/(z + 1)*v, v*(1/(z + 1))])
for name, f in [("series", s), ("series over QQ", q), ("Laurent series", l), ("fraction", 1/(z + 1)), ("polynomial", t)]:
    show(name + " + vector", lambda: f + v)
    show("vector + " + name, lambda: v + f)
for name, f in [("series", s), ("series over QQ", q), ("Laurent series", l)]:
    for g in [u, SR.var('w'), GF(5)['u'].gen(), [0, 1], '1']:
        for op in [operator.add, operator.sub, operator.mul, operator.truediv]:
            show("%s, %s, %s" % (name, op.__name__, g), lambda: op(f, g))
        show("%s == %s" % (name, g), lambda: bool(f == g))
show("series, GF(5)[t]", lambda: [s + GF(5)['t'].gen(), (s*GF(5)['t'].gen()).parent(), s == GF(5)['t'].gen()])
show("series over QQ, GF(5)[t]", lambda: q + GF(5)['t'].gen())
show("series over GF(5), QQ[t]", lambda: PowerSeriesRing(GF(5), 't').gen() + t)
show("series over GF(5), ZZ[t]", lambda: PowerSeriesRing(GF(5), 't').gen() + z)
show("series over ZZ, QQ[t]", lambda: s + t/2)
show("series, residues", lambda: [s - GF(5)(1), (s*GF(5)(2)).parent(), s + Zmod(6)(5)])
show("QQ[t, u], GF(5)[t]", lambda: QQ['t', 'u'].gen(0) + GF(5)['t'].gen())
show("QQ[t, u] == GF(5)[t]", lambda: QQ['t', 'u'].gen(0) == GF(5)['t'].gen())
for M in [matrix(RR, [[1]]), matrix(RDF, [[1, 2]]), matrix(CC, [[1]]), matrix(QQ, [[1]])]:
    show("matrix / 0", lambda: M/0)
show("powermod", lambda: [2.powermod(3, m) for m in [5, -5, 7, -7]])

# a constant of K[t] and of K(t) is the number
K.<b> = QuadraticField(2)
t = QQ['t'].gen()
print(b == t - t + b, b == b*t/t, 3*b == b*QQ['t'](3), b*QQ['t'](3) in K, len({b, b*QQ['t'](1)}), b == K['t'](b), b != K['t'](b), b == K['t'].gen(), K['t'].gen() in K)

# series over SR and RIF with polynomials
s = PowerSeriesRing(SR, 'q').gen()
r = PowerSeriesRing(RIF, 'q').gen()
q = QQ['q'].gen()
print(s + q, s*q, s == q, r + q, q*r, r == q, r == GF(5)['q'].gen())
# a vector over a number field, also a relative one, times a fraction: over the fraction field, on either side
y = polygen(K, "y"); L.<r> = K.extension(y^2 - 3)
for name, u in [("K", vector([a, 1])), ("L", vector(QQ, [1, 2])*r)]:
    p, q, d = u*(1/(t + 1)), 1/(t + 1)*u, u/(t + 1)
    print(name, p, p == q == d, p.base_ring() is q.base_ring() is d.base_ring(), p.base_ring(), list(p*(t + 1)) == list(u))
# fractions over towers of polynomial rings, and a relative extension's elements beside its fractions
A = QQ["x"]; x = A.gen(); T = A["y"]; y = T.gen(); U = Frac(A)["y"]; g = T(1)/T(x)
show("towers", lambda: [1/x == g, g == 1/x, 1/x + g, g + 1/x, 1/x*g, 1/y + 1/x, 1/ZZ["x"].gen() + 1/y, 1/ZZ["x"].gen() + 1/U.gen(), 1/K["x"]["y"].gen() + 1/x])
for name, f in [("z", lambda: 1/QQ["z"].gen() + 1/y), ("GF(5)", lambda: 1/GF(5)["x"].gen() + 1/y), ("y, x", lambda: 1/QQ["y"].gen() + 1/x)]:
    show("towers, " + name, f)
G = L["t"]; h = G(r)/G(1)
show("relative", lambda: [h == r, r == h, h != r, h == b, h - r, h*r, r*h, h/r, r/h, h + b, b/h, 1/G.gen()*r == r/t, h + 1/t, hash(h) == hash(r)])
