# test_laplace_step: recorded deviations from Sage 10.10

Both are differences of printed form only; the values agree.

- Line 4, `laplace(heaviside(t - 1.5), t, s)`: Sage 10.10 prints `e^(-1.5*s)/s` (its Maxima prints the float
  short). Ours prints `e^(-1.50000000000000*s)/s`, RR's own printing of 1.5.
- Line 6, `laplace(heaviside(2*t - 2)*sin(t - 1), t, s)`: Sage 10.10 prints `1/(s^2*e^s + e^s)`. Ours prints the
  same value as `e^(-s)/(s^2 + 1)`.
