# test_series_fraction_powers: recorded deviations from Sage 10.10

23 of the 696 lines.

- **21 lines: the same ring and the same value, another text.**
  - Over `RR`, `RDF` and `RealField(100)` Sage prints a zero before `t` (`0.000000000000000 + 1.00000000000000*t`) where Sagebrush prints `1.00000000000000*t`. In the powers it also adds an `O(y^4)` to a result that ends in `O(s^3)`.
  - In a cube root over `RR` the last digit differs (`0.0617283950617285`, here `0.0617283950617284`): the roundings are done in another order.
- **2 lines: Sagebrush refuses and Sage answers.** `(4 + s + O(s^2))^(1/2)` and `^(-1/2)` over `QuadraticField(-1, 'i')` raise `ValueError`.

The other lines are Sage's output (an error is recorded by its type).
