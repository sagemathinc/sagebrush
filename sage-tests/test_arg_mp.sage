# The symbolic arg of a multiple-precision number reached by substitution, as
# Sage 10.10 gives it: the exact 0 for a positive real (RealField(p),
# ComplexField(p), +oo), pi in the field for a negative sign (-0.0 and -oo
# included), a +0 zero in its field; a real NaN's arg unevaluated; the
# conjugate of a real float is itself; latex of a CDF zero is 0.0.
x = var('x')
e = SR('arg(x)')
R = RealField(100)
C = ComplexField(100)
values = [('R(2)', R(2)), ('R(-2)', R(-2)), ('R(0)', R(0)), ('R(-0.0)', R(-0.0)),
          ('R(+oo)', R('inf')), ('R(-oo)', R('-inf')), ('C(2)', C(2)), ('C(-2)', C(-2)),
          ('C(1, 1)', C(1, 1)), ('C(0)', C(0)), ('RR NaN', RR('nan')), ('RR(+oo)', RR('inf')),
          ('RDF NaN', RDF('nan')), ('CDF(NaN, 0)', CDF(float('nan'), 0)), ('CC(NaN, 0)', CC(float('nan'), 0)), ('float NaN', float('nan'))]
for name, v in values:
    try:
        r = e.subs(x=v)
        print(name, '|', r, '|', 'exact integer' if r.is_integer() else '-')
    except Exception as ex:
        print(name, '|', type(ex).__name__)
for name, f in [('arg(conjugate(x)) at RR(-2)', lambda: SR('arg(conjugate(x))').subs(x=RR(-2))),
                ('arg(conjugate(x)) at -2', lambda: SR('arg(conjugate(x))').subs(x=-2)),
                ('conjugate(x) at RR(-2)', lambda: SR('conjugate(x)').subs(x=RR(-2))),
                ('latex CDF(-0.0, 0)', lambda: latex(SR(CDF(-0.0, 0)))), ('latex CDF(0, -0.0)', lambda: latex(SR(CDF(0, -0.0)))),
                ('latex CDF(-0.0, 2)', lambda: latex(SR(CDF(-0.0, 2)))), ('latex RDF(-0.0)', lambda: latex(SR(RDF(-0.0)))),
                ('direct arg(R(3))', lambda: arg(R(3)))]:
    try:
        print(name, '|', f())
    except Exception as ex:
        print(name, '|', type(ex).__name__)
