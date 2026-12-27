# test_series_precision: recorded deviations from Sage 10.10

In each of these lines Sage states a coefficient that isn't known, or refuses. A term O(x^n) stands for every series from x^n on.

- `g(1)` for `g = B([a^2, O(a^2)])`: a^2 in Sage. The value is a^2 + O(a^2), which is O(a^2).
- `(1 + x).sqrt(1)` and the others to one term: Sage prints the leading term without O(), an exact series whose square isn't the given one. Here it has its O(x). The parents are Sage's.
- `(1 + 2*x + x^2 + x^30).sqrt()`: exactly 1 + x in Sage, whose square has no x^30. `1 + x + O(x^20)` here.
- `(1 + 3*r).sqrt(2)` modulo 9: `1 + 6*x` here, exactly, as (1 + 6x)^2 = 1 + 12x + 36x^2 = 1 + 3x. Sage has the weaker `1 + 6*x + O(x^2)`.
- Square roots in characteristic 2: (s_0 + s_1 x + ...)^2 = s_0^2 + s_1^2 x^2 + ..., so a series known to O(x^p) fixes the coefficients of its root below x^(p/2) only. Sage refuses most of these with a ZeroDivisionError, and says that the root of 1 + O(x^2) is 1 + O(x^2), though 1 + x is another. 1 + x has no root, a ValueError here.
- `O(t^4).sqrt()` for Laurent series: O(t^4) in Sage, though t^2 is a root of t^4. O(t^2) here, and O(t^2) for O(t^3) too, where a root has at least the valuation 3/2.
- `D(1) + O(d^2) == 1/(1 + q^2)`, and 1/(1 + q^2) beside 1/(1 + d^2), over GF(5): False in Sage. They agree in every known coefficient, as for series over QQ in Sage.
- `S(1) == 1/(1 + p^30)`: True in Sage, which cuts the quotient off at O(x^20). The two are known exactly and differ in x^30.
- `(a^2*u + O(u^4)).integral(a)`: O(u^5) in Sage. The integral by a leaves the exponents of u alone, and a*u^4 is one of the terms that O(u^4) stands for.
- `u.integral(x)`, x no variable of the ring: an AttributeError in Sage, a ValueError here.
- `O(t^3).derivative()` for Laurent series: exactly 0 in Sage. t^3 has the derivative 3*t^2.
