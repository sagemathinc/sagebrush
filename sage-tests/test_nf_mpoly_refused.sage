# a rational element of a number field K beside a polynomial in several variables is over K, where u^2 - 2 factors, and
# so it is beside a series over QQ
R.<u,v> = QQ[]; p = ZZ["p,q"].gen(0); w = PowerSeriesRing(QQ, "w").gen()
def t(s, f):
    try: print(s, "|", f())
    except TypeError: print(s, "| TypeError")
for K in (QuadraticField(2, "a"), CyclotomicField(3), NumberField(polygen(QQ)^3 - 2, "c")):
    t("factor(u^2 + K(-2))", lambda: factor(u^2 + K(-2)))
    t("factor(u^2 + K(-2)*v^2)", lambda: factor(u^2 + K(-2)*v^2))
    t("irreducible", lambda: (u^2 + K(-2)).is_irreducible())
    for nm, b in (("u", u), ("p", p), ("w", w), ("1/w", 1/w)):
        for op, f in (("b + 2", lambda: b + K(2)), ("2 + b", lambda: K(2) + b), ("b - 2", lambda: b - K(2)), ("2 - b", lambda: K(2) - b), ("b*2", lambda: b*K(2)), ("2*b", lambda: K(2)*b), ("b/2", lambda: b/K(2)), ("2/b", lambda: K(2)/b)):
            t(nm + ": " + op, f)
    print([f.parent().base_ring() is K for f in (w + K(2), K(2) - w, w*K(2), w/K(2), 1/w + K(2), K(2)/w, u*K(2))])
# a rational function over QQ is over K too (in Sage it stays over QQ)
x = polygen(QQ); K = QuadraticField(2, "a")
print(K(2)*(1/x), u/v + K(-2), (u^2/v^2 + K(-2)).numerator().factor())
