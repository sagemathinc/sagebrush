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
