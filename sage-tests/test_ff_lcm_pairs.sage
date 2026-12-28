# lcm of two elements in both orders: Sage takes the integers' lcm where there is no common parent, or where
# the first has no lcm of its own (Mod(2, 5)); in a common finite field it is 1 or 0
def E(name, f):
    try: r = f(); print("%s | %s | %s" % (name, r, parent(r)))
    except Exception as e: print("%s | %s" % (name, type(e).__name__))
z = GF(4, "z").gen(); w = GF(25, "w").gen()
V = [("Mod(2,5)", Mod(2, 5)), ("Mod(0,5)", Mod(0, 5)), ("GF(5)(4)", GF(5)(4)), ("GF(5)(0)", GF(5)(0)), ("Mod(4,6)", Mod(4, 6)), ("Mod(3,8)", Mod(3, 8)),
     ("Mod(3,10)", Mod(3, 10)), ("Mod(10,25)", Mod(10, 25)), ("Mod(3,7)", Mod(3, 7)), ("GF(7)(3)", GF(7)(3)), ("GF(2)(1)", GF(2)(1)), ("z", z), ("w", w),
     ("6", 6), ("0", 0), ("3/2", 3/2)]
F = [v for v in V if "GF" in v[0] or v[0] in "zw"]
for n, u in V:
    for m, v in F:
        E("lcm(%s, %s)" % (n, m), lambda: lcm(u, v)); E("gcd(%s, %s)" % (n, m), lambda: gcd(u, v))
        if (n, m) != (m, n) and (n, u) not in F: E("lcm(%s, %s)" % (m, n), lambda: lcm(v, u)); E("gcd(%s, %s)" % (m, n), lambda: gcd(v, u))
# a list is folded from 1 (gcd: from 0): lcm([2.5, 6]) is lcm(lcm(1, 2.5), 6)
W = [("2.5", 2.5), ("6.0", 6.0), ("6", 6), ("-4", -4), ("0", 0), ("7/2", 7/2), ("RDF 9", RDF(9)), ("RDF .5", RDF(0.5)), ("CC 6", CC(6))]
def V2(name, f):
    try: r = f(); print("%s | %s" % (name, CC(r)))
    except Exception as e: print("%s | %s" % (name, type(e).__name__))
for n, u in W:
    V2("lcm([%s])" % n, lambda: lcm([u]))
    for m, v in W:
        V2("lcm([%s, %s])" % (n, m), lambda: lcm([u, v])); V2("gcd([%s, %s])" % (n, m), lambda: gcd([u, v]))
        for k, w in W[:3]: V2("lcm([%s, %s, %s])" % (n, m, k), lambda: lcm([u, v, w]))
print(gcd([AA(6), 4]), lcm([AA(6), 4]), gcd(AA(6), 4), lcm(4, AA(6)), gcd(AA(2).sqrt(), 4), gcd([AA(6), 7/2]), parent(gcd([AA(6), 4])))
# a finite field's element beside a power series over it (not a field: refused, not 1); a Laurent series (a field)
t = GF(5)[["t"]].gen(); s = LaurentSeriesRing(GF(5), "s").gen()
for f in (lambda: lcm(GF(5)(2), t), lambda: lcm([GF(5)(1), t]), lambda: gcd(GF(5)(0), t^2), lambda: gcd(t, GF(5)(2)), lambda: lcm(2.5, Infinity), lambda: lcm(GF(5)(2), s), lambda: gcd([GF(5)(0), s^-2])):
    try: r = f(); print(r, parent(r))
    except (TypeError, ValueError): print("refused")
x = GF(5)["x"].gen()
for a, b in ((2.5, Infinity), (RR("inf"), Infinity), (RR("nan"), Infinity), (GF(7)(3), 1/x), (GF(5)(2), 1/x), (GF(7)(3), s)):
    for f in (lambda: gcd(a, b), lambda: gcd(b, a), lambda: lcm(a, b), lambda: gcd([a, b])):
        try: r = f(); print(r, parent(r))
        except (TypeError, ValueError, ArithmeticError): print("refused")
# a symbolic constant beside a decimal or an algebraic number: refused (Sage computes in SR: 10.0 for the first)
for a, b in ((2.5, SR(4)), (CC(1, 1), SR(4)), (AA(2), SR(4)), (QQbar(2), SR(4)), (2.5, pi)):
    for f in (lambda: lcm(a, b), lambda: lcm(b, a), lambda: gcd(a, b), lambda: gcd([b, a])):
        try: r = f(); print(r, parent(r))
        except (TypeError, ValueError, ArithmeticError, AttributeError): print("refused")
