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
