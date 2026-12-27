# test_series_symbolic_constants: recorded deviations from Sage 10.10

15 of the 614 lines.

- 4 lines, `R(h^2)` for `h` the variable of a Laurent series ring over `QQ` and `R` a power series ring in `z`: Sage refuses the Laurent series without a negative power with `TypeError`; Sagebrush gives its value.
- 2 lines, a Laurent series in `x` into the power series in `z` over `QQ(x)`: Sage puts it into the coefficients (`x + 1`); Sagebrush refuses with `TypeError`.
- 6 lines, `R(e) == e` for a fraction `e` of polynomials over `QQ[['x']]`, whose series has infinitely many terms: Sage says `True` (equal up to the precision), Sagebrush `False`.
- 3 lines are the same values written in another way: `1/(-x*y + 1)` for `-1/(x*y - 1)`, and coefficients over `SR` that Sage leaves unsimplified (`-((-1))/(1)` for `1`).

The other lines are Sage's output (an error is recorded by its type). Sage's own output is in `test_series_symbolic_constants.sageout`.
