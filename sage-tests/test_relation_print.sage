# How Sage prints a side of a relation: in parentheses when it is a
# non-integer rational, a non-real number other than I and -I, a float with a
# signed exponent, or a single reciprocal; bare otherwise.  (Sides whose
# canonical form differs from Sage's, such as 1/(1 - y), or e^(-1), which
# prints 1/e, are left out.)
x, y = var('x y')
cases = [
    ('rational', lambda: x == 1/2), ('negative rational', lambda: x == -2/3),
    ('rational le', lambda: x <= 1/2), ('rational ne', lambda: x != 1/2),
    ('rational lhs', lambda: SR(1/2) < x),
    ('integer', lambda: x == -3), ('I', lambda: x == I), ('minus I', lambda: x == -I),
    ('3I', lambda: x == 3*I), ('I + 1', lambda: x == 1 + I), ('3/2 I', lambda: x == 3*I/2),
    ('CC', lambda: x == CC(1, 2)), ('CDF', lambda: x == CDF(1, 2)), ('float I', lambda: x == SR(1.5)*I),
    ('RR', lambda: x == RR(1.5)), ('RR negative', lambda: x == -2.5),
    ('RR e-20', lambda: x == 1.0e-20), ('RR -e-20', lambda: x == -1.0e-20),
    ('RR e20', lambda: x == 1.0e20), ('RR e10', lambda: x == 1e10),
    ('RDF e+20', lambda: x == RDF(1e20)), ('RF100 e-30', lambda: x == RealField(100)(1e-30)),
    ('1/x', lambda: x == 1/x), ('1/x lhs', lambda: 1/x == 2), ('1/(x+1)', lambda: x == 1/(x + 1)),
    ('1/pi', lambda: x == 1/pi), ('1/(y-1)', lambda: x == 1/(y - 1)), ('-1/(1-y)', lambda: x == -1/(1 - y)),
    ('2/x', lambda: x == 2/x), ('-1/x', lambda: x == -1/x), ('-1/x^2', lambda: x == -1/x^2),
    ('1/(x*y)', lambda: x == 1/(x*y)), ('1/(2x)', lambda: x == 1/(2*x)),
    ('x^-2', lambda: x == 1/x^2), ('1/sqrt', lambda: x == 1/sqrt(x + 1)),
    ('e^-x', lambda: x == e^(-x)),
    ('pi/2', lambda: x == pi/2), ('sqrt2/2', lambda: x == sqrt(2)/2), ('sum', lambda: x == x/2 + 1/2),
    ('list', lambda: [x == 1/2, x == 3]), ('tuple', lambda: (x == 1/2, 1)),
    ('solve', lambda: [s for s in solve(2*x^2 - 5*x + 2 == 0, x) if s.rhs() < 1][0]), ('solve linear', lambda: solve(2*x + 3 == 0, x)[0]),
]
for name, f in cases:
    try:
        r = f()
    except Exception as ex:
        r = '!' + type(ex).__name__
    print(name, '|', r)
