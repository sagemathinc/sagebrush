# Power series over Zp, Qp and their extensions in rings of polynomials, and polynomials in rings of such series.
y = QQ['y'].gen()
Bs = [("Zp", Zp(3,4)), ("Qp", Qp(3,4)), ("Zq", Zq(9,4,names='a')), ("Qq", Qq(9,4,names='a')), ("Ze", Zp(3,4).extension(y^2-3,names='e')), ("Qe", Qp(3,4).extension(y^2-3,names='w'))]
Ts = [("ZZ[x]", ZZ['x']), ("QQ[x]", QQ['x']), ("ZZ[t]", ZZ['t']), ("Zp[x]", Zp(3,4)['x']), ("Qp[x]", Qp(3,4)['x'])]
for bn, B in Bs:
    R = PowerSeriesRing(B, 'x'); x = R.gen(); z = LaurentSeriesRing(B, 'x').gen()
    F = [("x", x), ("1", R(1)), ("0", R(0)), ("1+2x", 1+2*x), ("O(3)x", B(0,1)*x), ("x+O3", x+O(x^3)), ("2-x+O3", 2-x+O(x^3)), ("x/2+O3", x/2+O(x^3)), ("O3", R(0)+O(x^3)), ("z", z), ("z+O3", z+O(z^3))]
    for tn, T in Ts:
        if (bn, tn) == ("Zq", "QQ[x]"): continue  # (Sage's own AttributeError)
        print(bn, tn, " ".join("%s:%s" % (fn, str(f in T)[0]) for fn, f in F))
    P = ZZ['x']
    print(bn, "polynomials over ZZ in the ring", [p in R for p in (P.gen(), P(1), 2+3*P.gen(), P(0), ZZ['t'].gen())], [R(p) for p in (P.gen(), 2+3*P.gen())])
f = PowerSeriesRing(Qq(9, names='a'), 'x').gen(); print(f in ZZ['x'], f in QQ['x'], f in ZZ['x,y'], f in f.parent())
