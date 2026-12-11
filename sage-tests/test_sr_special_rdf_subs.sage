# special functions at an RDF or CDF value put in by subs are evaluated, over
# RDF/CDF, as SR(RDF(...)) is (audit B1412 #13)
x = var('x')
for v in [RDF(0.5), RDF(-1.5), RDF(2), CDF(1, 1), RDF(1e-300)]:
    for F in ['gamma', 'psi', 'erf', 'log_gamma', 'zeta', 'erfc']:
        r = eval(F)(x).subs({x: v})
        p = r.pyobject().parent()
        print(F, v, p, r.is_numeric(), '%.10g' % r.pyobject() if p is RDF else ('%.10g' % r.pyobject().real(), '%.10g' % r.pyobject().imag()))
print(gamma(x).subs({x: RDF(2)}), erf(x).subs(x=RDF(0.5)), erfc(x).subs(x=RDF(-1.5)))
print(gamma(x).subs(x=0.5), gamma(x).subs(x=0.5).pyobject().parent())
print((gamma(x) + 1).subs(x=RDF(2)), sin(gamma(x)).subs(x=RDF(2)))
