# test_series_quotient_conversion: recorded deviations from Sage 10.10

6 of the 78 lines: `S(p)` for a quotient `p` of polynomials in `t` over GF(5) and `S` the ring `GF(5)[['t']]` or `GF(5)(('t'))`. Sage 10.10 raises a `NotImplementedError` for all six.

- Five have a value in `S`, and Sagebrush gives it: `1/(1 + t)` and `(t + t^2)/t` in both rings, `1/t` in the Laurent series. The quotient of polynomials $n/d$ goes to $n \cdot d^{-1}$, where $d$ is a unit of the Laurent series over a field; it lies in the power series exactly when its valuation isn't negative.
- `1/t` has no value in `GF(5)[['t']]`: a `TypeError`, as over QQ and ZZ.

The other lines are Sage's output.
