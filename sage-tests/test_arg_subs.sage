# The symbolic arg of a number reached by substitution, as Sage 10.10 gives
# it: the exact 0 on the positive real axis, pi in the field for a negative
# real, an RDF zero itself, a complex zero 0.0 (backlog #18357, #18358);
# is_integer() tells the exact 0 from a float zero.
x = var('x')
e = SR('arg(x)')
values = [('2.0', 2.0), ('-2.0', -2.0), ('RDF(2)', RDF(2)), ('RDF(-2)', RDF(-2)),
          ('RDF(-0.0)', RDF(-0.0)), ('RDF(0.0)', RDF(0.0)), ('-0.0', -0.0), ('RR(0)', RR(0)),
          ('CDF(1, 1)', CDF(1, 1)), ('CDF(-1, -0.0)', CDF(-1, -0.0)), ('CDF(1, 0)', CDF(1, 0)),
          ('CDF(1, -0.0)', CDF(1, -0.0)), ('CDF(0, 0)', CDF(0, 0)), ('CDF(-0.0, 0)', CDF(-0.0, 0)),
          ('CC(1, 0)', CC(1, 0)), ('CC(0, 0)', CC(0, 0)), ('CC(-1, 0)', CC(-1, 0)),
          ('RR(+oo)', RR('inf')), ('RDF(+oo)', RDF('inf')), ('RDF(-oo)', RDF('-inf')),
          ('2', 2), ('-2', -2), ('1/2', 1/2)]
for name, v in values:
    try:
        r = e.subs(x=v)
        print(name, '|', r, '|', 'exact integer' if r.is_integer() else '-')
    except Exception as ex:
        print(name, '|', type(ex).__name__)
for name, f in [('SR arg(2.5)', lambda: SR('arg(2.5)')), ('SR arg(-2.5)', lambda: SR('arg(-2.5)')),
                ('product', lambda: (x*SR('arg(x)')).subs(x=3.0))]:
    try:
        print(name, '|', f())
    except Exception as ex:
        print(name, '|', type(ex).__name__)
