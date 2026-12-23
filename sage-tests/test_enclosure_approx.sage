# Numerical approximations of intervals and balls, alone and beside a symbolic constant: the middle, rounded once.
def show(k, f):
    try: v = f(); r = str(v) + ' ' + str(parent(v))
    except Exception as e: r = type(e).__name__
    print(k, r)
ops = (('n', lambda v: v.n()), ('n20', lambda v: v.n(20)), ('n60', lambda v: v.n(60)), ('n90', lambda v: v.n(90)), ('n200', lambda v: v.n(200)), ('d20', lambda v: v.n(digits=20)), ('N', lambda v: N(v)), ('N80', lambda v: N(v, 80)), ('Nd20', lambda v: N(v, digits=20)),
       ('RR', lambda v: RR(v)), ('R80', lambda v: RealField(80)(v)), ('CC', lambda v: CC(v)), ('C80', lambda v: ComplexField(80)(v)), ('float', lambda v: float(v)), ('RDF', lambda v: RDF(v)), ('CDF', lambda v: CDF(v)), ('complex', lambda v: complex(v)))
for n, K in (('RIF', RIF), ('RIF100', RealIntervalField(100)), ('RIF150', RealIntervalField(150)), ('RBF', RBF), ('RBF100', RealBallField(100)), ('CIF', ComplexIntervalField(53)), ('CIF100', ComplexIntervalField(100)), ('CBF', CBF), ('CBF100', ComplexBallField(100))):
    vs = [('pi', lambda: K(pi)), ('3', lambda: SR(K(3))), ('SR', lambda: SR(K(1)/3))]
    if K(1).parent().precision() > 53:
        vs += [('pi+sqrt(2)', lambda: K(pi) + sqrt(2)), ('-', lambda: -K(pi) - sqrt(2)), ('*', lambda: K(1)/3*sqrt(2)), ('/', lambda: sqrt(2)/K(3))]
    for m, v in vs:
        for a, g in ops:
            if a != 'n200' or m in ('pi', '3', 'SR'): show(n + ' ' + m + ' ' + a, lambda: g(v()))
# against the exact values: within the enclosure's own precision
R = RealField(300); bad = []
for p in (53, 100, 150):
    for K in (RealIntervalField(p), RealBallField(p)):
        for c in (sqrt(2), pi, e, log(2), sin(1)):
            for i, (v, w) in enumerate(((K(pi) + c, pi + c), (K(3)*c, 3*c), (c/K(7), c/7), (K(1)/3 - c, 1/3 - c))):
                if any(abs(R(v.n(q)) - R(w)) > 2^(6 - min(p, q)) for q in (30, 53, 70, 100, 200)): bad.append((p, c, i))
print('outside', bad)
for v in (RIF(1, 2), RIF(-1, 1), RIF(0), RIF(-oo, oo), RIF(1, oo), RBF(0, 1), CIF(RIF(1, 2), RIF(3, 4)), CIF(1, 0), CBF(1, RBF(2, 1/4)), RBF(2, 1/4) + sqrt(2), RealIntervalField(100)(10)^400, RIF(2)^-1100):
    for a, g in ops[:1] + ops[9:10] + ops[11:12] + ops[13:14]: show(a, lambda: g(v))
for g in (lambda: RIF(1) in RR, lambda: RBF(1) in CC, lambda: RIF(pi).n(54), lambda: RIF(pi).n(0), lambda: RealIntervalField(150)(pi).numerical_approx(digits=30), lambda: RBF(pi).numerical_approx(100), lambda: SR(RIF(1, 2)).n(300)): show('other', g)
