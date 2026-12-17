# Compositional inverses of power series: exact polynomials at the default precision, series with
# a big-oh, a leading coefficient other than 1, an explicit precision, and finite-field bases.
def show(label, f):
    try:
        r = repr(f())
    except Exception as e:
        r = "!" + type(e).__name__
    print(label, r)

R.<t> = PowerSeriesRing(QQ, default_prec=100)
g = (t + t^2).reverse()
show("(t + t^2).reverse() at 100, coefficients 90-99", lambda: [g[k] for k in range(90, 100)])
show("its precision, and g(t + t^2) == t", lambda: (g.prec(), (t + t^2)(g) == t + O(t^100)))
show("(t - t^3 + O(t^6)).reverse()", lambda: (t - t^3 + O(t^6)).reverse())
show("(2*t + t^2 + O(t^8)).reverse()", lambda: (2*t + t^2 + O(t^8)).reverse())
show("(t + t^2).reverse(precision=5)", lambda: (t + t^2).reverse(precision=5))
s = (t - t^3/6 + t^5/120 - t^7/5040 + O(t^30))
show("arcsin-like: (sin truncated).reverse() coefficients 25-29", lambda: list(s.reverse())[25:30])
show("(t^2 + t^3).reverse()", lambda: (t^2 + t^3).reverse())
S.<u> = PowerSeriesRing(GF(7), default_prec=50)
h = (u + u^3 + 2*u^4).reverse()
show("GF(7): (u + u^3 + 2*u^4).reverse(), coefficients 40-49", lambda: [h[k] for k in range(40, 50)])
show("GF(7): composition is u", lambda: (u + u^3 + 2*u^4)(h) == u + O(u^50))
T.<w> = PowerSeriesRing(QQ, default_prec=30)
d = sum(w^k / factorial(k) for k in range(1, 30)) + O(w^30)
show("e^w - 1 reversed is log(1 + w): coefficients 25-29", lambda: list(d.reverse())[25:30])
