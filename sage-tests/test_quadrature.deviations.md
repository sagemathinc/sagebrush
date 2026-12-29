# test_quadrature: recorded deviations from Sage 10.10
- `moment machine`: `integrate(exp(-x^2)*log(x), x, 4, 5).n()` is `1.93316631591500e-8` in Sage, a difference of two close values of an antiderivative. The integral is 1.93316636034284596...e-8.
