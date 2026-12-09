# Generated from ../test_step_derivatives.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_0 = Integer(0)# The derivatives of sgn, heaviside, floor and ceil (deltas and formal derivatives), dirac_delta's values and integrals, as Sage.
x, y, a = var('x y a')
for f in [sign(x), heaviside(x), floor(x), ceil(x), sign(x**_sage_const_2  - _sage_const_1 ), heaviside(_sage_const_2 *x + _sage_const_1 ), floor(x**_sage_const_2 ), sign(x)*x, heaviside(x)*x**_sage_const_2 , ceil(sin(x))]:
    print(f, '|', diff(f, x), '|', diff(f, x, _sage_const_2 ))
for f, rng in [(dirac_delta(x), None), (dirac_delta(_sage_const_2 *x + _sage_const_1 ), None), (_sage_const_3 *dirac_delta(x - _sage_const_2 ), None), (x*dirac_delta(x), None), (cos(x)*dirac_delta(x), None),
               (dirac_delta(x), (-_sage_const_1 , _sage_const_1 )), (_sage_const_2 *dirac_delta(x), (-_sage_const_1 , _sage_const_1 )), (dirac_delta(x), (_sage_const_1 , _sage_const_2 )), (dirac_delta(x - _sage_const_1 /_sage_const_2 ), (_sage_const_0 , _sage_const_1 )), (dirac_delta(_sage_const_2 *x + _sage_const_1 ), (-_sage_const_1 , _sage_const_1 )), (diff(sign(x), x), (-_sage_const_1 , _sage_const_1 )), (diff(heaviside(x), x), (-_sage_const_1 , _sage_const_1 )),
               (diff(sign(x), x), (_sage_const_1 , _sage_const_3 )), (diff(heaviside(x - _sage_const_1 ), x), (_sage_const_0 , _sage_const_2 )), (dirac_delta(a*x), None), (diff(floor(x), x), None)]:
    print(f, rng, '|', integrate(f, x) if rng is None else integrate(f, x, *rng))
print(dirac_delta(_sage_const_1 ), dirac_delta(-_sage_const_2 ), dirac_delta(_sage_const_0 ), dirac_delta(_sage_const_1 /_sage_const_3 ), dirac_delta(pi), n(dirac_delta(_sage_const_2 )))
print(diff(sign(y), x), diff(floor(x), y))