# Polynomials over ZZ or QQ with ones over GF(q) or Z/n: residues are never lifted to integers, and a polynomial divisor is
# never evaluated at an extension field's generator. Expected output: Sage 10.10.
def show(name, fn):
    try:
        r = fn(); P = r[1].parent() if isinstance(r, tuple) else r.parent(); print(name, "|", r, "|", P)
    except Exception as e: print(name, "|", type(e).__name__ + ": " + str(e))
t = ZZ['x'].gen(); q = QQ['x'].gen(); x7 = GF(7)['x'].gen(); K49 = GF(49,'a'); z49 = K49['x'].gen()
for sn, f in [("t^2+3", t^2+3), ("7t^2+t+3", 7*t^2+t+3), ("0", ZZ['x'](0)), ("q^2+3", q^2+3), ("q^2/7+3", q^2/7+3)]:
    for bn, b in [("x+5", x7+5), ("3", GF(7)['x'](3)), ("0", GF(7)['x'](0)), ("x+a", z49+K49.gen()), ("y", GF(7)['y'].gen())]:
        show("%s res %s" % (sn, bn), lambda: f.resultant(b))
y2 = GF(2)['y'].gen(); p61 = 2^61 - 1; yp = GF(p61)['y'].gen()
for p, k, m in [(7, 2, None), (2, 3, None), (3, 5, None), (2, 73, y2^73 + y2^25 + 1), (p61, 2, yp^2 + 1)]:
    K = GF(p^k, 'a', modulus=m) if m else GF(p^k, 'a'); a = K.gen(); x = K['x'].gen(); f = x^5 + a*x^3 + x + a + 1
    for bn, b in [("t^2+3", t^2+3), ("t^2+t+1", t^2+t+1), ("1", ZZ['x'](1)), ("q+1", q+1), ("y+1", ZZ['y'].gen()+1)]:
        show("GF(%s^%s) quo_rem %s" % (p, k, bn), lambda: f.quo_rem(b)); show("GF(%s^%s) mod %s" % (p, k, bn), lambda: f % b)
    if p > 2: show("GF(%s^%s) inverse_mod" % (p, k), lambda: f.inverse_mod(t^3+t+1))
import random
rng = random.Random(int(5)); Z = ZZ['x']
for n in (4, 6, 8, 9, 15, 100, 2, 7, 10007):
    P = Zmod(n)['x']
    for i in range(12):
        f = Z([rng.randint(-20, 20) for _ in range(rng.randint(1, 6))]); g = P([rng.randint(0, 10**5) for _ in range(rng.randint(1, 6))])
        if i == 0: f = n*Z.gen()^3 + f          # leading term vanishes mod n
        if i == 1: f = Z(0)
        if i == 2: g = P(0)
        if i == 3: f = Z(n)
        try: r = f.resultant(g); r = "%s | %s" % (r, r.parent())
        except Exception as e: r = type(e).__name__ + ": " + str(e)
        print(n, i, f, "|", g, "|", r)

# Operands without a common parent, never read as one field element or as zero; a modulus is converted. (inverse_mod by
# x/3 + 1 over GF(49) is left out: Sage gives 0, which is no inverse; see design/sage-deviations.md.)
others = [("q+1", q+1), ("q^2+3", q^2+3), ("QQ[x] 2", QQ['x'](2)), ("NF[x]", QuadraticField(2,'s')['x'].gen()+1), ("Qp[x]", Qp(7,5)['x'].gen()+1), ("GF(7)[[y]]", GF(7)[['y']].gen()+1), ("vector", vector(GF(7),[1,2])), ("y+1", ZZ['y'].gen()+1)]
for K in (GF(49,'a'), GF(8,'a'), GF(7)):
    x = K['x'].gen(); f = x^3 + 2*x + 1; g = x^2 + K.gen()
    for n, b in others:
        for op in ("quo_rem", "gcd", "xgcd", "resultant"):
            try: getattr(f, op)(b); r = "answers"
            except TypeError: r = "TypeError"
            print(K.order(), op, n, "|", r)
    for n, b in [("q^2+3", q^2+3), ("q+1", q+1), ("QQ[x] 2", QQ['x'](2)), ("t^2+3", t^2+3), ("QQ 1/3", QQ(1)/3), ("3", 3)]:
        if K.order() != 8 or n == "QQ[x] 2" or n == "3" or n == "QQ 1/3":
            try: print(K.order(), "inverse_mod", n, "|", f.inverse_mod(b))
            except (ValueError, ArithmeticError, TypeError) as e: print(K.order(), "inverse_mod", n, "|", "error")
for c in ([1], [1, 1], [0]): show("Zmod(1) %s" % c, lambda: (t^2+3).resultant(Zmod(1)['x'](c)))
# Over a number field, polynomials over ZZ and QQ do have a common parent.
L = QuadraticField(2, 's'); s = L.gen(); w = L['x'].gen(); h = w^3 + s*w + 1
for n, b in [("t^2+3", t^2+3), ("q/3+1", q/3+1), ("QQ[x] 2", QQ['x'](2)), ("2", 2)]:
    for op in ("quo_rem", "gcd", "inverse_mod"): show("NF %s %s" % (op, n), lambda: getattr(h, op)(b))
    show("NF + " + n, lambda: h + b); show("NF r* " + n, lambda: b * h); show("NF % " + n, lambda: h % b)
