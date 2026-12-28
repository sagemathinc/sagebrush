# S(p), p a quotient of polynomials: an element of the series ring S, or an error.
rows = []
for K in ("QQ", "ZZ", "GF(5)"):
    V = "%s['y']['x']" % K; W = "%s['x']['y']" % K; F = "Frac(%s['y'])" % K; B = "%s['y']" % K
    for mk in ("PowerSeriesRing", "LaurentSeriesRing"):
        for C, P, z in ((F, V, 'y'), (B, W, 'x'), (B, V, 'y')):
            S = "%s(%s, 't')" % (mk, C); g = P + ".gen()"; c = "%s(%s['%s'].gen())" % (P, K, z)
            for p in ("1/%s" % g, "%s/%s" % (c, g), "1/(1 + %s)" % g):
                rows.append("%s(%s)" % (S, p))
        S = "%s(%s, 't')" % (mk, K); t = "%s['t'].gen()" % K
        for p in ("1/%s" % t, "1/(1 + %s)" % t, "(%s + %s**2)/%s" % (t, t, t)):
            rows.append("%s(%s)" % (S, p))
    for p in ("%s['y']['x'].gen()", "1/%s['y']['x'].gen()"):
        rows.append("PowerSeriesRing(SR, 't')(%s)" % (p % K))
for e in rows:
    try:
        r = eval(e); print(e, '|', r, '|', parent(r))
    except Exception as x: print(e, '|', type(x).__name__)
