# The derivatives of sgn, heaviside, floor and ceil (deltas and formal derivatives), dirac_delta's values and integrals, as Sage.
x, y, a = var('x y a')
for f in [sign(x), heaviside(x), floor(x), ceil(x), sign(x^2 - 1), heaviside(2*x + 1), floor(x^2), sign(x)*x, heaviside(x)*x^2, ceil(sin(x))]:
    print(f, '|', diff(f, x), '|', diff(f, x, 2))
for f, rng in [(dirac_delta(x), None), (dirac_delta(2*x + 1), None), (3*dirac_delta(x - 2), None), (x*dirac_delta(x), None), (cos(x)*dirac_delta(x), None),
               (dirac_delta(x), (-1, 1)), (2*dirac_delta(x), (-1, 1)), (dirac_delta(x), (1, 2)), (dirac_delta(x - 1/2), (0, 1)), (dirac_delta(2*x + 1), (-1, 1)), (diff(sign(x), x), (-1, 1)), (diff(heaviside(x), x), (-1, 1)),
               (diff(sign(x), x), (1, 3)), (diff(heaviside(x - 1), x), (0, 2)), (dirac_delta(a*x), None), (diff(floor(x), x), None)]:
    print(f, rng, '|', integrate(f, x) if rng is None else integrate(f, x, *rng))
print(dirac_delta(1), dirac_delta(-2), dirac_delta(0), dirac_delta(1/3), dirac_delta(pi), n(dirac_delta(2)))
print(diff(sign(y), x), diff(floor(x), y))
