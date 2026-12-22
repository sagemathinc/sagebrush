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
