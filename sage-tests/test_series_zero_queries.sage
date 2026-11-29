# Square roots of zero and of pure order terms, a power series' negative precision, a pure order term's
# valuation (power and Laurent), an exact zero's relative precision, and the leading-term queries of a zero multivariate polynomial (B28 F3, F6,
# F8, F9): each row as Sage 10.10 prints it, a refusal as its type and message.  (A nonzero square root over
# ZZ changes its parent in Sage, B28 F5: that is coercion M6's, not here.)
def show(label, f, parent=True):
    try:
        r = f()
        # (infinity's parent is the parent model's, not these routines': coercion M1)
        try:
            p = "" if repr(r) == "+Infinity" or not parent else r.parent()
        except AttributeError:
            p = type(r).__name__
        print(label, "|", repr(r), "|", p)
    except Exception as e:
        print(label, "|", type(e).__name__, "|", e)

for B in [QQ, ZZ, GF(3), GF(5)]:
    R = PowerSeriesRing(B, 'x'); x = R.gen()
    L = LaurentSeriesRing(B, 'y'); y = L.gen()
    print("--", R)
    show("R(0).sqrt()", lambda: R(0).sqrt())
    show("R(0).sqrt().prec()", lambda: R(0).sqrt().prec())
    for p in [0, 1, 2, 3, 4, 5, 8]:
        show("O(x^%d).sqrt()" % p, lambda: O(x^p).sqrt())
        show("O(x^%d).sqrt().prec()" % p, lambda: O(x^p).sqrt().prec())
        show("O(x^%d).valuation()" % p, lambda: O(x^p).valuation())
        show("O(y^%d).valuation()" % p, lambda: O(y^p).valuation())
        show("O(y^%d).sqrt()" % p, lambda: O(y^p).sqrt())
    show("R(0).sqrt(prec=3)", lambda: R(0).sqrt(prec=3))
    show("O(x^4).sqrt(prec=10)", lambda: O(x^4).sqrt(prec=10))
    show("(x - x + O(x^6)).sqrt()", lambda: (x - x + O(x^6)).sqrt())
    show("(x^2 - x^2 + O(x^6)).valuation()", lambda: (x^2 - x^2 + O(x^6)).valuation())
    show("L(0).sqrt()", lambda: L(0).sqrt())
    show("O(y^-2).sqrt()", lambda: O(y^-2).sqrt())
    show("O(y^-2).valuation()", lambda: O(y^-2).valuation())
    show("(y - y + O(y^3)).valuation()", lambda: (y - y + O(y^3)).valuation())
    show("L(0).valuation()", lambda: L(0).valuation())
    show("R(0).valuation()", lambda: R(0).valuation())
    for name, f in [("R(0)", R(0)), ("R(1)", R(1)), ("x^2", x^2), ("O(x^3)", O(x^3)), ("x + O(x^4)", x + O(x^4)), ("L(0)", L(0)), ("y^-2", y^-2), ("O(y^2)", O(y^2)), ("y^-1 + O(y^3)", y^-1 + O(y^3))]:
        # (an int's parent is the parent model's, B22 F1: coercion M1)
        show(name + ".precision_relative()", lambda: f.precision_relative(), False)
    for p in [-3, -1, 0, 2]:
        for name, f in [("R(1)", R(1)), ("R(0)", R(0)), ("x", x), ("1+x+O(x^5)", 1 + x + O(x^5))]:
            show("%s.add_bigoh(%d)" % (name, p), lambda: f.add_bigoh(p))
            show("%s.O(%d)" % (name, p), lambda: f.O(p))
        show("L(1).add_bigoh(%d)" % p, lambda: L(1).add_bigoh(p))
        show("y.add_bigoh(%d)" % p, lambda: y.add_bigoh(p))

for B in [QQ, ZZ, GF(2), GF(3)]:
    for order in ['degrevlex', 'lex', 'deglex']:
        P = PolynomialRing(B, names=('a', 'b', 'c'), order=order)
        a, b, c = P.gens()
        print("--", P, order)
        for name, f in [("P(0)", P(0)), ("a - a", a - a), ("a*b - b*a", a*b - b*a), ("2*a + b", 2*a + b)]:
            show(name + ".lt()", lambda: f.lt())
            show(name + ".lm()", lambda: f.lm())
            # (lc's parent over QQ is the parent model's, B22: coercion M1)
            show(name + ".lc()", lambda: f.lc(), False)
            show(name + ".leading_term()", lambda: f.leading_term())
            show(name + ".leading_monomial()", lambda: f.leading_monomial())
            show(name + ".leading_coefficient()", lambda: f.leading_coefficient(), False)
