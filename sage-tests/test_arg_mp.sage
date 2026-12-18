# The symbolic arg of a multiple-precision number reached by substitution, as
# Sage 10.10 gives it: the exact 0 for a positive real (RealField(p),
# ComplexField(p), +oo), pi in the field for a negative sign (-0.0 and -oo
# included), a +0 zero in its field; RDF/CDF/CC NaN give NaN, and NaN terms never
# cancel; the conjugate of a real float is itself; latex of a CDF zero is 0.0.
x = var('x')
e = SR('arg(x)')
R = RealField(100)
C = ComplexField(100)
values = [('R(2)', R(2)), ('R(-2)', R(-2)), ('R(0)', R(0)), ('R(-0.0)', R(-0.0)),
          ('R(+oo)', R('inf')), ('R(-oo)', R('-inf')), ('C(2)', C(2)), ('C(-2)', C(-2)),
          ('C(1, 1)', C(1, 1)), ('C(0)', C(0)), ('RR(+oo)', RR('inf')),
          ('RDF NaN', RDF('nan')), ('CDF(NaN, 0)', CDF(float('nan'), 0)), ('CC(NaN, 0)', CC(float('nan'), 0))]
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
                ('direct arg(R(3))', lambda: arg(R(3))),
                # (NaN terms never cancel: an RR NaN's arg is NaN here, Sage's arg(NaN) - arg(NaN + 1) stays nonzero too)
                ('arg(x)-arg(x+1) at RR NaN is_zero', lambda: SR('arg(x)-arg(x+1)').subs(x=RR('nan')).is_zero()),
                ('arg(x)/arg(x+1) at RR NaN is_integer', lambda: SR('arg(x)/arg(x+1)').subs(x=RR('nan')).is_integer()),
                ('arg(x)-arg(conjugate(x)) at RR NaN is_integer', lambda: SR('arg(x)-arg(conjugate(x))').subs(x=RR('nan')).is_integer()),
                ('arg(x)-arg(x+1) at float NaN is_zero', lambda: SR('arg(x)-arg(x+1)').subs(x=float('nan')).is_zero()),
                ('arg(x)-arg(x+1) at R NaN is_zero', lambda: SR('arg(x)-arg(x+1)').subs(x=R('nan')).is_zero()),
                ('arg(x)/arg(x+1) at R NaN is_integer', lambda: SR('arg(x)/arg(x+1)').subs(x=R('nan')).is_integer())]:
    try:
        print(name, '|', f())
    except Exception as ex:
        print(name, '|', type(ex).__name__)
