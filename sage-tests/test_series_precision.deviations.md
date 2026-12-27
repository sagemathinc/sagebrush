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
- `f.integral(x)` over RR, and for every Laurent series: a TypeError in Sage, whose `integral()` takes no variable there. The integral here, the one of `f.integral()`.
- `((1 + w)^4)^(5/2)` at a default precision below 4: Sage cuts the root 1 + 2*w + w^2 off before it takes the 5th power. The root is exact, so the power is.
- `(1 + v^3 + O(v^7))^(1/3)` in characteristic 3: 1 + v + O(v^7) in Sage. 1 + v + c*v^3 has the cube 1 + v^3 + c*v^9, so v^3 isn't known. 1 + v + O(v^3) here.
- `f.resultant(y + x)` for `f = 1 + x*y + O(x^2)*y^2`: -1 + x^2 in Sage, which drops the last coefficient. With x^2 there it is 1 - x^2 + x^4. A TypeError here, as the discriminant is in both.
- Square roots over Qp with a coefficient O(5^2): Sage drops it and calls the root exact. The precisions of the coefficients and of the series are given here.
- Powers to fractions over Qp, `((1 + z)^2)^(1/2)` too: Sage calls the root exact. The coefficients 1 + O(5^4), 2 + O(5^4) stand for many numbers, and most of those series have no polynomial as root, so the power has the O() of the default precision here.
- `P([h, h, h]).discriminant()` for `h = O(x^2)`: 0 in Sage, though with x^2 for each h it is -3*x^4. A TypeError here.
