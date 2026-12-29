# test_series_coefficients_polynomials: recorded deviations from Sage 10.10

228 of the 1,568 lines.

- **147 lines: Sagebrush refuses and Sage answers, or (12 of them) both refuse with different types of error.** They are sums, products and, 6 times, `==`, mostly of a series over a polynomial ring over series, over `CC`, `QQbar`, `Qp`, `RDF` or a number field, beside `QQ['x']['x']`, or beside a polynomial ring whose generators Sage reads as coefficients.
- **24 lines: Sage refuses and Sagebrush answers.** The names of the variables decide here: `x` is `x`.
- **57 lines: both have a value.**
  - In 30 the value and its ring are the same and the text differs: over `RR`, `CC` and `RDF`, Sage prints `y + 0.000000000000000 + x`, `(0.0 + x)*y` or, for 24 conversions `S(g)`, `0.000000000000000 + 1.00000000000000*x` where Sagebrush leaves the zero out.
  - In 6 the value is the same and lies in the ring with the levels the other way round (polynomials in `y` over series in `x`, for Sage's series in `x` over polynomials).
  - In 11, `s == h`, the generator `x` of the series ring beside the inner `x` of the other ring, differs: beside `QQ['x']['y']` it is `True` here and `False` in Sage (5 lines), beside `QQ['x']['x']` `False` here and `True` in Sage (6 lines).
  - In 10, the generator of a Laurent series ring in `x` over `RR`, `CC`, `RDF`, `QQbar` or `QQ(sqrt 2)` equals the generator of `Frac(QQ['y'])['x']` here; Sage says `False`, as it finds no common ring. The two are equal by the names of their variables, the rule of `design/sage-deviations.md`, "Series over fraction fields beside other rings".

The other lines are Sage's output (an error is recorded by its type).
