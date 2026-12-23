# An interval or ball with inner points beside a symbolic constant, and what is done with the result
def show(n, g):
    try: v = g(); print(n, '=>', v, '|', parent(v))
    except Exception as e: print(n, '=>', type(e).__name__)
a, b = RIF(1, 3), RIF(pi)
for n, g in (('b + sqrt(2)', lambda: b + sqrt(2)), ('sqrt(2) - b', lambda: sqrt(2) - b), ('2*pi*a', lambda: 2*pi*a), ('log(2)*a', lambda: log(2)*a), ('a/sin(1)', lambda: a/sin(1)), ('b^sqrt(2)', lambda: b^sqrt(2)), ('2*b^(1/3)', lambda: 2*SR(b)^(1/3)),
             ('b*(pi + 1)', lambda: b*(pi + 1)), ('b - euler_gamma', lambda: b - euler_gamma), ('b + I*pi', lambda: b + I*pi), ('b*sqrt(-2)', lambda: b*sqrt(-2)), ('RBF(1/3)*sqrt(2)', lambda: RBF(1/3)*sqrt(2)), ('b + pi', lambda: b + pi), ('b + pi + e', lambda: b + pi + e)): show(n, g)
for m, v in (('b + sqrt(2)', b + sqrt(2)), ('b + pi', b + pi), ('SR(a)', SR(a)), ('b - 2*pi', b - 2*pi)):
    for n, g in (('RIF', lambda: RIF(v)), ('CIF', lambda: CIF(v)), ('RR', lambda: RR(v)), ('n', lambda: v.n()), ('n(30)', lambda: v.n(30)), ('-v', lambda: -v), ('abs', lambda: abs(v)), ('v + v', lambda: v + v), ('1/v', lambda: 1/v), ('sin', lambda: sin(v)), ('exp', lambda: exp(v)), ('v > -9', lambda: bool(v > -9)), ('v == v + 1', lambda: bool(v == v + 1)), ('hash', lambda: hash(v) == hash(v)), ('latex', lambda: str(latex(v))), ('sum', lambda: sum([v, v, 1]))): show(m + ' ' + n, g)
# each result holds the value: with the interval replaced by a point of it, at 200 bits
F = RealIntervalField(200); bad = 0; count = 0
import operator
for p, w in ((1/3, 0), (22/7, 1/1000), (-5/4, 1/7), (100, 3)):
    for c in (sqrt(2), 2*pi, pi + 1, log(2), sin(1), 3^(1/3), euler_gamma, pi, e, -sqrt(5)/7):
        for f in (operator.add, operator.sub, operator.mul, operator.truediv):
            i, y = RIF(p - w, p + w), F(c)
            for r, t in ((f(i, c), f(F(p), y)), (f(c, i), f(y, F(p))), (abs(f(i, c)), abs(f(F(p), y).center().exact_rational()))):
                r = RIF(r); t = F(t).center().exact_rational(); count += 1; bad += not (r.lower().exact_rational() <= t <= r.upper().exact_rational())
print(count, bad)

# An enclosure is not a floating-point number, beside a constant or not.
print([[e in F for F in (RR, RDF, RealField(100), CC)]
       for e in (RIF(3, 4), RIF(3, 4) + pi, sqrt(2)*RIF(3, 4), SR(RIF(3, 4)), RBF(2, 0.5) + sqrt(3))])
