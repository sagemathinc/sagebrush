# Fractions of polynomials with real or complex coefficients beside others: equal ones have one hash, a zero
# takes the other to its field, and a sum that vanishes keeps its denominator
def s(n, g):
    try: v = g(); print(n, v, '|', str(parent(v))[-60:])
    except Exception as e: print(n, type(e).__name__)
y = QQ['y'].gen(); z = ZZ['y'].gen(); r = RR['y'].gen(); h = RealField(100)['y'].gen()
fs = {'1/y': 1/y, '1/z': 1/z, '3/y': 3/y, '1/y+2': 1/y + 2, '1/y+1': 1/y + 1, '1/r': 1/r, '3/r': 3/r, '1/h': 1/h, '1/y+RR(2)': 1/y + RR(2), '1/y+RDF(2)': 1/y + RDF(2),
      '1/y+CC(2)': 1/y + CC(2), '(1/y)*3.0': (1/y)*3.0, '1/y+1.0': 1/y + 1.0, '(1/y)*CDF(1)': (1/y)*CDF(1), '0': y/y - 1, 'RR 0': Frac(RR['y'])(0), '(y^2-1)/(y+2)': (y^2 - 1)/(y + 2), '(r^2-1)/(r+2)': (r^2 - 1)/(r + 2)}
for a in fs:
    print(a, [(b, hash(fs[a]) == hash(fs[b]), len({fs[a], fs[b]}), {fs[a]: 7}.get(fs[b])) for b in fs if fs[a] == fs[b]])
print(hash(Frac(RR['y'])(r + 1)) == hash(y + 1), hash(Frac(RR['y'])(1)) == hash(1))
# a zero
F = RR['y'].fraction_field(); H = h.parent().fraction_field()
for n, f, o in (('F(0), 1/y', F(0), 1/y), ('F(0), 1/z', F(0), 1/z), ('H(0), 1/y', H(0), 1/y), ('F(0), y', F(0), y), ('F(0), CC(1,2)', F(0), CC(1, 2)), ('1/r, 0/1', 1/r, y/y - 1), ('F(0), 1/h', F(0), 1/h), ('F(0), 3', F(0), 3), ('1/y+CC(0)', 1/y + CC(0), 1/r)):
    for m, g in (('+', lambda: f + o), ('r+', lambda: o + f), ('-', lambda: f - o), ('r-', lambda: o - f), ('*', lambda: f*o), ('r*', lambda: o*f), ('/', lambda: f/o), ('==', lambda: f == o)): s(n + ' ' + m, g)
g = F(0) + 1/y; print(parent(g) == F, g(3))
# a vanishing sum keeps its denominator, a product with 0 is 0/1
T = SR['y'].gen()
for n, x in (('RR', r), ('100', h), ('SR', T)):
    for m, g in (('cancelled', lambda: (x^2 - 1)/(x - 1) - (x + 1)), ('0/x', lambda: x*0/x), ('1/x-1/x', lambda: 1/x - 1/x), ('0/x+0/(x+1)', lambda: x*0/x + 0*x/(x + 1)), ('0/x+1/x', lambda: x*0/x + 1/x), ('0/x+3', lambda: x*0/x + 3), ('0/x*x', lambda: x*0/x*x), ('0*(1/x)', lambda: 0*(1/x)), ('0/x/(1/x)', lambda: x*0/x/(1/x)), ('(0/x)^2', lambda: (x*0/x)^2), ('derivative', lambda: (1/x - 1/x).derivative())):
        s(n + ' ' + m, g); s(n + ' ' + m + ' denominator', lambda: g().denominator())
    c = (x^2 - 1)/(x - 1) - (x + 1); s(n + ' at 2', lambda: c(2)); s(n + ' at 1', lambda: c(1)); c.reduce(); s(n + ' reduced', lambda: c.denominator())
# complex numbers
a = 1/y + RR(1.5)
for n, c in (('CDF(2)', CDF(2)), ('CDF(1,2)', CDF(1, 2)), ('CC(2)', CC(2)), ('CC(2,3)', CC(2, 3)), ('GF(5)', GF(5)(2)), ('GF(5)[y]', 1/GF(5)['y'].gen()), ('GF(5)[y] 0', Frac(GF(5)['y'])(0)), ('RDF[y]', RDF['y'].gen() + 1), ('CDF[y]', CDF['y'].gen() + 1)):
    for m, g in (('1/y+', lambda: 1/y + c), ('1/y*', lambda: (1/y)*c), ('*1/y', lambda: c*(1/y)), ('a+', lambda: a + c), ('+a', lambda: c + a), ('a*', lambda: a*c), ('a/', lambda: (a/c).denominator())): s(m + n, g)
