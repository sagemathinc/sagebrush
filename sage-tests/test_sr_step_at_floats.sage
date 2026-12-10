# floor, ceil, sgn, heaviside and dirac_delta at a real float are exact
# integers; sgn of a complex number is kept (audit B1412 #6, #8, #14)
x = var('x')
vals = [RDF(0.5), RDF(-1.5), RDF(0), RDF(-0.0), RDF(2), RDF(1e300), RDF('inf'), RDF('-inf'),
        RR(0.5), RR(-2.5), RR(0), RR('+inf'), RR('-inf'), CDF(1, 1), CDF(2, 0), CC(1, 1), CDF(0, 0), CDF(-3, 0),
        I, 1 + I, 2*I, -I, sqrt(2)*I, 3*I - 1]
for nm in ['floor', 'ceil', 'sgn', 'heaviside', 'dirac_delta']:
    for v in vals:
        if nm in ('floor', 'ceil') and v in (I, 1 + I, 2*I, -I, sqrt(2)*I, 3*I - 1):
            continue
        try:
            r = eval(nm)(x).subs({x: v})
            print(nm, repr(v), '->', r, r / 3)
        except Exception as ex:
            print(nm, repr(v), '!', type(ex).__name__, ex)
print(sgn(x).subs({x: I}), sgn(SR(I)), sgn(SR(-2*I)), sgn(SR(3)), sgn(SR(-1/2)))
print(diff(heaviside(x), x).subs({x: RR(0.5)}), diff(heaviside(x), x).subs({x: oo}))
print(diff(sgn(x), x).subs({x: RR(-0.5)}), (heaviside(x) + floor(x)).subs(x=RDF(2.5)))
print(floor(x).subs({x: RDF(-1.5)}) + 1/2, ceil(x).subs(x=RR(7.25)) * 3)
for v in [oo, -oo]:
    print([F(x).subs({x: v}) for F in (sgn, heaviside, dirac_delta, abs)], [F(SR(v)) for F in (sgn, heaviside, dirac_delta, abs)])
