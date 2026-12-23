# polynomials in several variables over a number field with an embedding, beside ones over other rings of numbers: by the
# embedding, whichever root it is and whatever the quadratic polynomial, as K.gen() itself
def t(s, f):
    try: r = f(); print(s, "|", r, "|", r.base_ring())
    except TypeError: print(s, "| TypeError")
x = polygen(QQ, 'x'); Q.<q> = QuadraticField(2); C8.<z8> = CyclotomicField(8); C12.<z12> = CyclotomicField(12); W.<w> = QuadraticField(-3)
R = {"QQbar": QQbar['y,z'], "AA": AA['y,z'], "RR40": RealField(40)['y,z'], "CC40": ComplexField(40)['y,z'], "Q": Q['y,z'], "C8": C8['y,z'], "C12": C12['y,z'], "W": W['y,z']}
F = [("s", x^2 - 2, 1.41), ("-s", x^2 - 2, -1.41), ("h", 2*x^2 - 1, 0.7), ("-h", 2*x^2 - 1, -0.7), ("r", x^2 - 1/2, -0.7), ("b", x^2 - 2*x - 1, -0.41), ("B", x^2 - 2*x - 1, 2.41),
     ("-i", x^2 + 2, CC(0, -1.41)), ("w", x^2 + x + 1, CC(-0.5, 0.87)), ("-w", x^2 + x + 1, CC(-0.5, -0.87)), ("c", x^3 - 2, 1.26), ("none", x^2 - 2, None)]
for nm, f, e in F:
    K = NumberField(f, 'a', embedding=e); a = K.gen(); S = K['y,z']; Y = S.gen(0)
    for m in R:
        t(nm + " a*y + z " + m, lambda: (a*Y + R[m].gen(1)))
        t(nm + " a*y, y over " + m, lambda: a*R[m].gen(0))
    t(nm + " q*y", lambda: q*Y)
    if e is not None and e in RR: t(nm + " sqrt(2) in AA", lambda: AA(2).sqrt()*(a*Y))
    print(nm, "==", a*Y == q*R["Q"].gen(0), a*Y == -q*R["Q"].gen(0), 2*a*Y == q*R["Q"].gen(0), -2*a*Y == q*R["Q"].gen(0), (1 - a)*Y == q*R["Q"].gen(0))
for n in (3, 4, 6):
    C = CyclotomicField(n); y = C['y,z'].gen(0)
    for m in ("W", "C12") + (("QQbar",) if n == 4 else ("CC40",)): t("zeta%s y + z %s" % (n, m), lambda: C.gen()*y + R[m].gen(1))
