# arg (the argument of a complex number) in Sage mode, as Sage 10.10 gives it:
# symbolic for a symbolic or inexact-free constant it doesn't evaluate, the
# exact angle for exact numbers it does, a real number for reals (backlog
# #17867: arg was not defined in Sage mode).
x, a = var('x a')
cases = [
    ('symbolic', lambda: arg(a)), ('negative integer', lambda: arg(-2)),
    ('positive integer', lambda: arg(3)), ('zero', lambda: arg(0)),
    ('1 + I', lambda: arg(1 + I)), ('I', lambda: arg(I)), ('-I', lambda: arg(-I)),
    ('1 + I*sqrt(3)', lambda: arg(1 + I*sqrt(3))),
    ('negative rational', lambda: arg(-1/2)), ('positive rational', lambda: arg(3/4)),
    ('float', lambda: arg(2.5)), ('negative float', lambda: arg(-2.5)),
    ('CC', lambda: arg(CC(1, 1))), ('negative zero', lambda: arg(-0.0)),
    ('RDF negative zero', lambda: arg(RDF(-0.0))), ('CC -1 - 0.0*I', lambda: arg(CC(-1, -0.0))),
    ('RDF negative', lambda: arg(RDF(-2.5))), ('RealField(100) negative zero', lambda: arg(RealField(100)(-0.0))),
    ('pi', lambda: arg(pi)), ('-pi', lambda: arg(-pi)),
    ('sqrt(2) - 2', lambda: arg(sqrt(2) - 2)), ('e^I', lambda: arg(exp(I))),
    ('subs', lambda: arg(x).subs(x=-1)),
    ('n', lambda: n(arg(1 + 2*I))), ('latex', lambda: latex(arg(a))),
    ('type', lambda: type(arg(a)).__name__),
    ('RDF parent', lambda: parent(arg(RDF(-2))) == RDF),
    ('RealField(100) NaN', lambda: arg(RealField(100)('NaN'))), ('RealField(100) -oo', lambda: arg(RealField(100)('-inf'))),
    ('CDF -0.0 + 0.0*I', lambda: arg(CDF(-0.0, 0.0))), ('CDF -0.0 - 0.0*I', lambda: arg(CDF(-0.0, -0.0))),
    ('complex -0.0 - 0.0j', lambda: arg(complex(-0.0, -0.0))),
    ('CC 0 - 0.0*I', lambda: arg(CC(0, -0.0))), ('CC -0.0 + 0*I', lambda: arg(CC(-0.0, 0))),
    ('CDF method', lambda: CDF(-0.0, 0.0).arg()),
    ('n of arg(pi)', lambda: n(arg(pi))), ('n of arg(-pi), 100 bits', lambda: arg(-pi).n(100)),
    ('product', lambda: arg(a)*x + 1), ('relation', lambda: arg(a)*x == 0),
    ('subs a', lambda: (arg(a)*x).subs(a=-3)), ('sum', lambda: arg(I) + arg(-1)),
    ('operator match', lambda: [t for t in (arg(x) + arg(a)).operands() if t.operator() == arg]),
    ('operator equal', lambda: arg(x).operator() == arg(a).operator()),
    # (last: function('arg') makes a new undefined function, and binds it as arg)
    ('function(arg)', lambda: function('arg')(1.0).variables()),
]
for name, f in cases:
    try:
        r = f()
    except Exception as ex:
        r = type(ex).__name__
    print(name, '|', r)
