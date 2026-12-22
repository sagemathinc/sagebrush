# gcd, lcm, xgcd, resultant and subresultants of polynomials with different parents (#21960): Sage coerces both into
# their canonical common parent, or raises TypeError. Expected output: Sage 10.10.
R = GF(7)['x']; x = R.gen(); T = ZZ['x']; Q = QQ['x']; K = GF(49,'a'); a = K.gen(); S = K['x']; z = S.gen()
cases = [("ZZx x+1", T.gen()+1), ("ZZx 3", T(3)), ("ZZx 7", T(7)), ("ZZx 0", T(0)), ("QQx x+1", Q.gen()+1), ("QQx 0", Q(0)), ("GF49x x+a", z+a), ("GF49x 0", S(0)), ("GF49 a", a), ("GF7y", GF(7)['y'].gen()), ("ZZy", ZZ['y'].gen()), ("GF5x", GF(5)['x'].gen()), ("GF5 1", GF(5)(1)), ("QQ 1/2", QQ(1)/2), ("None", None), ("str", "x"), ("int 0", 0), ("int 3", 3), ("int 7", 7), ("GF7 3", GF(7)(3)), ("same", x^3+x+1), ("same 0", R(0)), ("RRx", RR['x'].gen()), ("RR 1", RR(1)), ("Zmod14", Zmod(14)(3))]
def show(name, f, b):
    for op in ("gcd", "lcm", "xgcd", "resultant", "subresultants"):
        try: r = getattr(f, op)(b); r = str(r)
        except Exception as e: r = type(e).__name__ + ": " + str(e)
        print(name, op, "|", r)
for name, b in cases: show("GF7 " + name, x^2+3, b)
for name, b in [("GF7x", x+1), ("ZZx", T.gen()+1), ("GF7x 0", R(0)), ("QQx", Q.gen())]: show("GF49 " + name, z^2+a, b)
# The review of #22466: a modulus is converted into the ring of the inverse, never the ring to the modulus's; zero operands;
# a series in the same variable divides in the ring of series. Expected output: Sage 10.10.
def out(name, fn):
    try:
        r = fn(); P = r[0].parent() if isinstance(r, tuple) else r.parent(); print(name, "|", r, "|", P)
    except Exception as e: print(name, "|", type(e).__name__)
t = T.gen(); q = Q.gen(); w = Zmod(14)['x'].gen(); v = Zmod(4)['x'].gen(); s = K[['x']].gen(); l = LaurentSeriesRing(GF(7),'x').gen()
mods = [("x+a", z+a), ("K x+1", z+1), ("GF7 x+3", x+3), ("GF7 2", R(2)), ("GF7 0", R(0)), ("Z14 x+3", w+3), ("Z14 7x+1", 7*w+1), ("GF2 x+1", GF(2)['x'].gen()+1), ("t^2+3", t^2+3), ("7t", 7*t), ("q+1", q+1), ("7q", 7*q), ("q/3", q/3), ("QQ[x] 1/3", Q(1/3)), ("QQ 1/3", QQ(1)/3), ("0", 0), ("3", 3), ("y", GF(7)['y'].gen()), ("a", a), ("RR", RR['x'].gen()+1.5)]
for fn, f in [("GF7 x", x), ("GF7 3", R(3)), ("GF7 x+1", x+1), ("Z14 x", w), ("Z14 3", w.parent()(3)), ("Z14 x+1", w+1), ("Z4 2x+1", 2*v+1)]:
    for mn, m in mods:
        if fn == "Z4 2x+1" and mn not in ("0", "3", "a"): continue
        out("%s inverse_mod %s" % (fn, mn), lambda: f.inverse_mod(m))
F4 = GF(4,'b')['x']; F16 = GF(16,'c')['x']
for an, f in [("GF4 x", F4.gen()), ("GF16 x", F16.gen()), ("GF2 x", GF(2)['x'].gen()), ("GF49 x", z), ("GF7 x", x)]:
    for bn, b in [("GF16 x+1", F16.gen()+1), ("GF4 x+1", F4.gen()+1), ("GF2 x+1", GF(2)['x'].gen()+1), ("GF49 x+a", z+a), ("GF7 x+1", x+1)]:
        out("%s resultant %s" % (an, bn), lambda: f.resultant(b)); out("%s quo_rem %s" % (an, bn), lambda: (f^2+1).quo_rem(b))
for bn, b in [("s", s), ("s^2+O(s^5)", s^2+O(s^5)), ("1+s", 1+s), ("s0", s.parent()(0)), ("ZZ s", ZZ[['x']].gen()), ("QQ s", QQ[['x']].gen()), ("1/l", l^-1), ("l^2+l^3", l^2+l^3), ("QQ 1/3", QQ(1)/3), ("str", "1"), ("Z14 3", Zmod(14)(3)), ("Z14 x+3", w+3)]:
    for an, f in [("GF7", x^2+1), ("GF7 x^3", x^3), ("GF49", z^2+1)]:
        out("%s quo_rem %s" % (an, bn), lambda: f.quo_rem(b)); out("%s mod %s" % (an, bn), lambda: f % b)
for an, f in [("0", R(0)), ("3", R(3)), ("3x+3", 3*x+3)]:
    for bn, b in [("0", R(0)), ("7t", 7*t), ("K 0", S(0)), ("3", R(3)), ("2x", 2*x)]:
        out("%s gcd %s" % (an, bn), lambda: f.gcd(b)); out("%s lcm %s" % (an, bn), lambda: f.lcm(b)); out("%s gcd %s, reversed" % (bn, an), lambda: R(b).gcd(f) if bn != "K 0" else f.gcd(f))
B = GF(next_prime(2^64))['x']; print("past a word |", (3*B.gen()+3).gcd(0), B(0).gcd(3))
