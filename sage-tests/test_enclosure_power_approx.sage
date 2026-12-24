# Numerical approximations of powers of intervals and balls with an irrational exponent, alone and in expressions:
# at the middle of a ball, at the middle of an interval's logarithm. A power c^a of a constant c keeps the enclosure.
import warnings; warnings.formatwarning = lambda m, c, *a, **k: f"{c.__name__}: {m}\n"
def show(label, f):
    try:
        v = f()
        print(label, '=>', v, '|', parent(v))
    except Exception as e:
        print(label, '=>', type(e).__name__)
print(N(RIF(1, 2)^pi, digits=10), (RBF(2, 1/4)^pi).n(), N(pi^RIF(0, 1), digits=10))
bases = (('RIF(1, 2)', RIF(1, 2)), ('RIF(1/2, 3)', RIF(1/2, 3)), ('RIF(3)', RIF(3)), ('RIF(-3, -2)', RIF(-3, -2)), ('100 bits', RealIntervalField(100)(2, 3)),
         ('RBF(2, 1/4)', RBF(2, 1/4)), ('RBF(1/2, 1/8)', RBF(1/2, 1/8)), ('RBF(-2, 1/4)', RBF(-2, 1/4)), ('RBF(3)', RBF(3)), ('CBF(1, 2)', CBF(RBF(1, 1/4), RBF(2, 1/4))))
constants = (('pi', pi), ('sqrt(2)', sqrt(2)), ('e', e), ('-pi', -pi), ('pi + 1', pi + 1), ('sin(1)', sin(1)), ('2*pi', 2*pi), ('sqrt(5) - 3', sqrt(5) - 3))
for n, a in bases:
    for m, c in constants:
        for k, g in (('n', lambda v: v.n()), ('n(30)', lambda v: v.n(30)), ('N, 10 digits', lambda v: N(v, digits=10)), ('n(200)', lambda v: v.n(200))):
            show('%s^(%s) %s' % (n, m, k), lambda: g(a^c))
for n, a in bases:
    for m, c in constants[:2]:
        for k, f in (('+ 1', lambda v: v + 1), ('*2', lambda v: v*2), ('+ pi', lambda v: v + pi), ('^2', lambda v: v^2), ('1/', lambda v: 1/v), ('-', lambda v: -v), ('exp', lambda v: exp(v))):
            show('%s^(%s) %s' % (n, m, k), lambda: f(a^c).n(40))
        for k, f in (('float', float), ('complex', complex), ('RR', RR), ('CC', CC), ('RealField(100)', RealField(100)), ('ComplexField(100)', ComplexField(100))):
            show('%s^(%s) %s' % (n, m, k), lambda: f(a^c))
for n, a in bases:
    for m, c in (('pi', pi), ('log(2)', log(2)), ('pi + 1', pi + 1), ('sqrt(2)', sqrt(2)), ('e', e)):
        show('(%s)^%s' % (m, n), lambda: N(c^a, digits=10))
        if m == 'pi':
            for k, f in (('^2', lambda v: v^2), ('1/', lambda v: 1/v), ('exp', lambda v: exp(v))):
                show('(%s)^%s %s' % (m, n, k), lambda: f(c^a).n())
import pickle
for v in (RIF(1, 2)^pi, pi^RIF(0, 1), 1 + RBF(2, 1/4)^pi):
    w = pickle.loads(pickle.dumps(v)); print(w.n(), w.n() == v.n() or str(w.n()) == str(v.n()))
