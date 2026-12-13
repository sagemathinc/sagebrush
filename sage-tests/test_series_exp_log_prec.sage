# exp and log of power series with an explicit precision (B28 F2): the result's precision is the series' own or
# prec, whichever is less, and an exact series takes prec or the ring's default; each row as Sage 10.10 prints it.
def show(l, f):
    try:
        r = f()
        print(l, "|", r, "|", r.prec())
    except Exception as e:
        print(l, "|", type(e).__name__, "|", e)

for B in [QQ, GF(7), GF(2), GF(9, 'c')]:
    R = PowerSeriesRing(B, 'x'); x = R.gen()
    print("--", R)
    for name, f in [("x+O(x^5)", x + O(x^5)), ("x", x), ("2*x+x^3", 2*x + x^3), ("R(0)", R(0)), ("O(x^3)", O(x^3)), ("x^2+O(x^10)", x^2 + O(x^10)), ("1+x", 1 + x)]:
        for p in [None, 0, 1, 2, 3, 6, 7, 8, 12]:
            show("(%s).exp(prec=%s)" % (name, p), lambda: f.exp(prec=p) if p is not None else f.exp())
    for name, f in [("1+x+O(x^5)", 1 + x + O(x^5)), ("1+x", 1 + x), ("R(1)", R(1)), ("1+O(x^3)", 1 + O(x^3)), ("1-x^2", 1 - x^2), ("x", x), ("1+2*x+x^4+O(x^8)", 1 + 2*x + x^4 + O(x^8))]:
        for p in [None, 0, 1, 2, 3, 6, 7, 8, 12]:
            show("(%s).log(prec=%s)" % (name, p), lambda: f.log(prec=p) if p is not None else f.log())
