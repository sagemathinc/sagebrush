# A relation keeps its sides as typed when a number is on the left (#1634):
# 2 == x is not x == 2.  A Python float, complex or bool swaps, as in Sage.
import operator
x = var('x'); y = var('y')
numbers = [('ZZ', 2), ('QQ', 1/2), ('RR', RR(1.5)), ('RDF', RDF(1.5)), ('CC', CC(1, 2)),
           ('CDF', CDF(1, 2)), ('RealField(100)', RealField(100)(1.5)),
           ('ComplexField(100)', ComplexField(100)(1, 2)), ('AA', AA(2)), ('QQbar', QQbar(2)),
           ('pi', pi), ('oo', oo), ('-oo', -oo), ('NaN', RR('nan'))]
ops = ('eq', 'ne', 'lt', 'le', 'gt', 'ge')
for name, c in numbers:
    for op in ops:
        for e in (x, x + y):
            r = getattr(operator, op)(c, e)
            print(name, op, r, '|', r.lhs(), '|', r.rhs())
for op in ops:
    print(getattr(operator, op)(True, x), getattr(operator, op)(1.5r, x).lhs(), getattr(operator, op)(complex(1, 2), x).lhs())
print(latex(2 == x), latex(RR(1.5) <= x), latex(3 > x + y))
print((2 == x).subs(x=y), (1/2 < x).subs(x=3), bool(2 == SR(2)), bool(1 < SR(2)), bool(3 < SR(2)))
print({SR(2): 1}[2], {2: 1}[SR(2)], 2 in [x, SR(2)], [x, SR(2)].index(2), 2 == x + 1)
print((2 == x) + 1, (1 < x)*2, (2 == x).add_to_both_sides(y), 2 == x == 3)
