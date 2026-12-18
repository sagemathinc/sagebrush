# Composition f(g) of power series (B28 F1): the precision is f's O(t^P) as O(x^(P w)), and g's O(x^Q) reaching the
# first nonconstant term of f; a finite f at an exact 0 is its constant term; an exact f substitutes anything; each
# row as Sage 10.10 prints it, a refusal as its type and message.
def show(l, f):
    try:
        r = f()
        print(l, "|", r, "|", r.prec() if hasattr(r, "prec") else "-", "|", parent(r))
    except Exception as e:
        print(l, "|", type(e).__name__, "|", e)

for B in [QQ, GF(5)]:
    R.<x> = PowerSeriesRing(B)
    print("--", R)
    fs = [("1+x+O(x^5)", 1 + x + O(x^5)), ("O(x^3)", O(x^3)), ("x+O(x^5)", x + O(x^5)), ("x^2+x^3+O(x^6)", x^2 + x^3 + O(x^6)),
          ("1+x^3+O(x^4)", 1 + x^3 + O(x^4)), ("1+x", 1 + x), ("R(0)", R(0)), ("R(2)", R(2)), ("2+O(x^3)", 2 + O(x^3)), ("x^2", x^2),
          ("3+2*x^4+x^5+O(x^9)", 3 + 2*x^4 + x^5 + O(x^9)), ("O(x^0)", O(x^0)), ("1+x+x^2+x^3", 1 + x + x^2 + x^3)]
    gs = [("x^2+O(x^5)", x^2 + O(x^5)), ("x+O(x^4)", x + O(x^4)), ("x", x), ("x^3", x^3), ("R(0)", R(0)), ("O(x^3)", O(x^3)),
          ("2*x^2+x^3+O(x^7)", 2*x^2 + x^3 + O(x^7)), ("1+x", 1 + x), ("O(x^0)", O(x^0)), ("x^4+O(x^5)", x^4 + O(x^5)), ("R(3)", R(3)),
          ("1+x+O(x^3)", 1 + x + O(x^3))]
    for fn, f in fs:
        for gn, g in gs:
            show("(%s)(%s)" % (fn, gn), lambda: f(g))
