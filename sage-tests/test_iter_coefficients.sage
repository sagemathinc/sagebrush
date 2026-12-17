# Iterating over a polynomial or power series gives its coefficient list, as
# Sage does; it must end (a coefficient past the degree is 0, so iteration by
# index alone would never stop).
def show(label, f):
    try:
        r = repr(f())
    except Exception as e:
        r = "!" + type(e).__name__
    print(label, r)

a = Zmod(2)['a'].gen()
show("list(Zmod(2)['a'].gen())", lambda: list(a))
show("list(Zmod(2)['a'](0))", lambda: list(Zmod(2)['a'](0)))
R.<x> = GF(5)[]
show("list(2*x^3 + 4)", lambda: list(2*x^3 + 4))
show("[c for c in x^2 + 1]", lambda: [c for c in x^2 + 1])
show("tuple(GF(9, 'b')['y'].gen() + 1)", lambda: tuple(GF(9, 'b')['y'].gen() + 1))
show("sum over coefficients", lambda: sum(c for c in 3*x^4 + x + 2))
S.<t> = PowerSeriesRing(QQ, default_prec=5)
show("list(1 + 2*t + t^3 + O(t^5))", lambda: list(1 + 2*t + t^3 + O(t^5)))
show("list(1/(1 - t))", lambda: list(1/(1 - t)))
L.<u> = LaurentSeriesRing(QQ)
show("list(u^-1 + 1 + O(u^2))", lambda: list(u^-1 + 1 + O(u^2)))
T.<s> = PowerSeriesRing(GF(3))
show("list(1 + s^2 + O(s^4))", lambda: list(1 + s^2 + O(s^4)))
print("-- ring elements stay entries: iterable, but never a matrix or vector row")
for R in [GF(5)['x'], QQ['x'], PowerSeriesRing(QQ, 't'), Qp(3, 6)['x']]:
    g = R.gen()
    # (the entries, not their base ring: matrices over these rings are a separate gap)
    show("matrix([g, g]) over %s" % R, lambda: (matrix([g, g]).dimensions(), str(matrix([g, g]))))
    show("matrix([[g, 1], [0, g]]) over %s" % R, lambda: matrix([[g, 1], [0, g]]).dimensions())
    show("vector([g, g]) over %s" % R, lambda: (len(vector([g, g])), str(vector([g, g]))))
show("matrix(GF(5), 1, 2, GF(5)['x'].gen())", lambda: matrix(GF(5), 1, 2, GF(5)['x'].gen()))
print("-- coefficients keep their parent")
f = PowerSeriesRing(QQ, 't')([1, 2]).add_bigoh(2)
show("[c.parent() for c in f], sum(f).parent()", lambda: ([c.parent() for c in f], sum(f).parent()))
L.<u> = LaurentSeriesRing(QQ)
show("[c.parent() for c in u^-1 + 3]", lambda: [c.parent() for c in u^-1 + 3])
show("[c.parent() for c in QQ['x']([1, 2])]", lambda: [c.parent() for c in QQ['x']([1, 2])])
print("-- p-adic polynomials")
show("list(Qp(3, 6)['x'].gen())", lambda: list(Qp(3, 6)['x'].gen()))
show("list(Zp(3, 6)['x']([1, 0, 2]))", lambda: list(Zp(3, 6)['x']([1, 0, 2])))
print("-- a p-adic polynomial is a scalar to the matrix constructors")
K = Qp(3, 5); p = K['x'].gen()
show("matrix(2, 2, p^3)", lambda: str(matrix(2, 2, p^3)))
show("matrix(K, 1, 2, p)", lambda: matrix(K, 1, 2, p))
show("MatrixSpace(K, 1, 2)(p)", lambda: MatrixSpace(K, 1, 2)(p))
show("matrix(K, 2, 2, K(3))", lambda: str(matrix(K, 2, 2, K(3))))
