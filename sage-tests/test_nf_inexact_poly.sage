# an element of a number field with an embedding, or a polynomial over it, beside a polynomial over or a number of
# RealField(40), ComplexField(40): by the embedding, whichever root it is, as in Sage
x = polygen(QQ, 'x')
def t(s, f):
    try: r = f(); print(s, "|", r, "|", r.parent() if hasattr(r, "parent") else "")
    except TypeError: print(s, "| TypeError")
for k, f, e in (("q", x^2 - 2, -1.41), ("h", 2*x^2 - 1, 0.7), ("b", x^3 - 2, 1.26), ("c", x^3 - 2, CC(-0.63, 1.09)), ("n", x^2 - 2, None)):
    K = NumberField(f, k, embedding=e); a = K.gen(); T = K['t']; g = a*T.gen()^2 + T.gen() + 1
    for m, P in (("R", RealField(40)), ("C", ComplexField(40))):
        p = P(1.5)*P['t'].gen() + 1; c = P(1.5)
        for u, v, w in ((k, "p", (a, p)), (k + "[t]", "p", (g, p)), (k + "[t]", m, (g, c))):
            for i, o in ((0, " "), (1, " reversed ")):
                y, z = (w[1], w[0]) if i else w
                t(u + " +" + o + m + v, lambda: y + z); t(u + " -" + o + m + v, lambda: y - z); t(u + " *" + o + m + v, lambda: y*z)
                print(y == z, y != z)
        t(k + "[t]/" + m, lambda: g/c); t(m + "p/" + k, lambda: p/a)
        t(k + "[t](" + m + ")", lambda: g(c)); t(m + "p(" + k + ")", lambda: p(a)); t(k + "[t](" + m + "p)", lambda: g(p)); t(m + "p(" + k + "[t])", lambda: p(g))
        t("other variable", lambda: g + P['u'].gen())
        if e is None: t("1.5 % t", lambda: c % T.gen())
