# arctanh and arccosh on their cuts, at the branch points and at the infinities, as Sage 10.10 (#12893, #12897,
# #13271, #13272): the value of (log(1 + z) - log(1 - z))/2 and log(z + sqrt(z + 1)*sqrt(z - 1)) in the complex
# fields and for floats in SR, whatever the sign of a zero imaginary part; the n() of an exact constant has
# arctanh's other branch.
def show(label, f):
    try:
        v = f()
        print(label, '|', v)
    except Exception as e:
        print(label, '| ERR', type(e).__name__)
C = ComplexField(100)
xs = [2, -2, 3, -3, 1/2, -1/2, 1.5, -1.25]
for name, F in [('arctanh', arctanh), ('arccosh', arccosh)]:
    for a in xs:
        for n, K in [('CC', CC), ('C100', C), ('SR(RR)', lambda a: SR(RR(a))), ('SR(CC)', lambda a: SR(CC(a))), ('SR(C100)', lambda a: SR(C(a)))]:
            show('%s(%s(%s))' % (name, n, a), lambda: F(K(a)))
        show('%s(CDF(%s))' % (name, a), lambda: CC(F(CDF(a))))
        for zero in [RR(0), -RR(0)]:
            show('%s(CC(%s, %s))' % (name, a, zero), lambda: F(CC(RR(a), zero)))
        show('%s(%s).n()' % (name, a), lambda: F(QQ(a)).n() if name == 'arctanh' or abs(a) > 1 else 0)
    # both sides of the cuts, and the imaginary axis
    for a in [(2, 1e-10), (2, -1e-10), (-2, 1e-10), (-2, -1e-10), (0, 2), (0, -2), (0, 1/2), (0, -1), (1, 1), (-1, -2), (-3, 1)]:
        show('%s(CC%s)' % (name, a), lambda: F(CC(*a)))
        show('%s(C100%s)' % (name, a), lambda: F(C(*a)))
show('arccosh(CC(-1))', lambda: arccosh(CC(-1)))
show('arccosh(CC(1))', lambda: arccosh(CC(1)))
show('arccosh(RDF(-2)) real part positive', lambda: arccosh(RDF(-2)).real() > 0)
show('arctanh(x) at 2.0', lambda: arctanh(x).subs(x=2.0))
show('arccosh(x) at -2.0', lambda: arccosh(x).subs(x=-2.0))
# apart from the implementation: the logarithms' formulas, on, above and below the cuts
bad = 0
for a in [-5, -2, -1.5, -0.5, 0, 0.5, 1.5, 2, 5]:
    for b in [0, 1e-8, -1e-8, 1, -1, 4, -4]:
        z = CC(a, b)
        bad += abs(arctanh(z) - ((1 + z).log() - (1 - z).log())/2) > 1e-12
        bad += abs(arccosh(z) - (z + (z + 1).sqrt()*(z - 1).sqrt()).log()) > 1e-12
print('formulas', bad)
# the infinities and the poles
for name, F in [('arctanh', arctanh), ('arccosh', arccosh), ('arcsinh', arcsinh), ('arccot', arccot), ('log', log)]:
    for a in [oo, -oo]:
        show('%s(%s)' % (name, a), lambda: SR(F(a)))
        show('(%s(%s) + 1).n()' % (name, a), lambda: (F(a) + 1).n())
for s in [1, -1]:
    show('arctanh(%s)' % s, lambda: arctanh(s))
    show('arctanh(%s) real part' % s, lambda: arctanh(s).real_part().n())
    show('arctanh(%s) imaginary part' % s, lambda: arctanh(s).imag_part().n())
    show('arctanh(%s) + 1' % s, lambda: (arctanh(s) + 1).n())
    show('2*arctanh(%s) n100' % s, lambda: (2*arctanh(s)).n(100))
    show('arctanh(%s*oo) parts' % s, lambda: arctanh(s*oo).imag_part().n())
    show('arccosh(%s*oo) parts' % s, lambda: arccosh(s*oo).real_part().n())
    show('arctanh(x) at %s' % s, lambda: arctanh(x).subs(x=s))
show('exp(arctanh(oo))', lambda: exp(arctanh(oo)).n())
show('arctanh(1) > 0', lambda: bool(arctanh(1) > 0))
show('arctanh near -1', lambda: [arctanh(CC(-1 + 2^-k)) for k in (10, 30, 53)] + [arctanh(SR(-1.0 + 2^-k)) for k in (10, 30, 53)])
