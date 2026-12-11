# test_laplace_float_pole: recorded deviations from Sage 10.10

- Line 1, `inverse_laplace(1/(s - RDF(1))**2, s, t)`: Sage returns `t*e^t` (its Maxima turns the float 1.0 into the
  rational 1). Ours returns `t*e^(1.0*t)`, keeping the float, as its inverse of 1/(s - RDF(1)) is `e^(1.0*t)`. Before
  this fix ours raised `ZeroDivisionError`. The values agree.
- Line 2, `inverse_laplace(1/(s + RDF(2))**2, s, t)`: by the same rule, `t*e^(-2.0*t)` (Sage 10.10 returns `t*e^(-2*t)`: checked against the oracle). The values agree.
