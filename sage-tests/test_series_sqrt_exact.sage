# The square root of an exact power series (B28 F4): exact when the root's terms square to the series below the
# precision they were made to, else a series to that relative precision (or the default); a finite series keeps
# its own precision.  Each row as Sage 10.10 prints it, a refusal as its type and message.  (Over ZZ a root moves to
# QQ[[x]] in Sage, B28 F5: coercion M6, not here.)
def show(l, f):
    try:
        r = f()
        print(l, "|", r, "|", r.prec())
    except Exception as e:
        print(l, "|", type(e).__name__, "|", e)

for B in [QQ, GF(7), GF(9, 'c')]:
    R.<x> = PowerSeriesRing(B)
    print("--", R)
    fs = [("(1+x)^2", (1 + x)^2), ("4", R(4)), ("x^2", x^2), ("(2+3*x^2)^2", (2 + 3*x^2)^2), ("x^4*(1-x)^2", x^4*(1 - x)^2),
          ("1+x", 1 + x), ("x^2*(1+x)", x^2*(1 + x)), ("(1+x)^2+O(x^5)", (1 + x)^2 + O(x^5)), ("1+x+O(x^5)", 1 + x + O(x^5)),
          ("2", R(2)), ("3", R(3)), ("x^3", x^3), ("9*x^2", 9*x^2), ("(1+x+x^5)^2", (1 + x + x^5)^2), ("(1+x^3)^2", (1 + x^3)^2),
          ("x^6*(1+2*x)^2", x^6*(1 + 2*x)^2)]
    for name, f in fs:
        # (which root of 2 in GF(9) is the finite field's own choice, which differs: not this)
        if B.characteristic() == 3 and name == "2":
            continue
        show("(%s).sqrt()" % name, lambda: f.sqrt())
        for p in [0, 1, 2, 3, 5, 6, 7, 11]:
            show("(%s).sqrt(prec=%d)" % (name, p), lambda: f.sqrt(prec=p))
