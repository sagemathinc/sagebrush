# a rational element of a number field K beside a polynomial in several variables over QQ: over K, as in Sage (u^2 - 2
# factors); beside a series over QQ: refused, not kept over QQ (in Sage it is over K)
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
# a rational function of several variables is over K too, beside every number of K (Sage converts K(2) to QQ and refuses
# u/v + a); one of a single variable stays over QQ beside a rational number of K, as in Sage
x = polygen(QQ); K = QuadraticField(2, "a")
print((u + K(2)).base_ring(), (K(2)*v).base_ring(), (K(2) + u/v).parent().base_ring(), (K(2) + 1/x).parent().base_ring())
print(K(2)*(1/x), u/v + K(-2), (u^2/v^2 + K(-2)).numerator().factor())
print(u/v + K.gen())
