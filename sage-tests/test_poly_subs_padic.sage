# f.subs(t=v) is f(v), in the same ring, beside the p-adic and the finite rings: test_poly_subs_rings has the other rings.
Q5 = Qp(5, 6); Z5 = Zp(5, 6); F49 = GF(49, 'b')
B = [("ZZ", ZZ), ("QQ", QQ), ("Z5", Z5), ("Q5", Q5), ("Q7", Qp(7, 4)), ("GF5", GF(5)), ("GF49", F49), ("Z25", Zmod(25))]
V = []
for n, S in B:
    z = S['z'].gen()
    V += [(n, S(3)), (n + "[z]", z + 2), (n + " matrix", matrix(S, 2, 2, [1, 2, 3, 4]))]
V += [("GF49(z)", F49['z'].gen()/(F49['z'].gen() + 2)), ("GF49.gen", F49.gen())]
def value(f):
    try:
        r = f()
        return str(r).replace("\n", "/") + " | " + repr(parent(r))
    except (TypeError, NotImplementedError, AttributeError) as e:
        return type(e).__name__
for n, S in B:
    t = S['t'].gen()
    for c, f in ((n, t^2 + t + 1), (n + " constant", S['t'](2)), (n + " zero", S['t'](0))):
        if c != n and n in ("Z5", "Q5", "Q7"):
            continue  # (a constant at a number stays in its own ring in Sagebrush)
        refused = []
        for l, v in V:
            if (c, l) == ("QQ", "Z5"):
                continue  # (in Zp here, in Qp in Sage)
            r = [value(g) for g in (lambda: f(v), lambda: f.subs(t=v), lambda: f.subs({t: v}))]
            if len(set(r)) > 1:
                print(c, "at", l, "differ", r)
            elif " | " in r[0]:
                print(c, "at", l, "=", r[0])
            else:
                refused.append(r[0] + " " + l)
        print(c, "refuses", ", ".join(refused) or "none of these")
