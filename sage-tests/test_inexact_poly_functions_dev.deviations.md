# test_inexact_poly_functions_dev: recorded deviations from Sage 10.10
The reasons are in `design/sage-deviations.md`, "gcd and resultant over inexact fields".
- The first six rows: `xgcd` and `gcd` of two polynomials with the common roots 1/2 and 1/4, all coefficients exact in binary. Sage rounds on the way and calls them coprime.
- `inverse_mod`: the last digits. Here the exact inverse, rounded once: 100/9 and -32/9, 5/6 and -1/6.
- `is_gen`: the characteristic polynomial of the matrix 0 is `x`, and Sage says it isn't the generator.
- `(x-0.1)^2` is squarefree here: `0.1^2` is rounded in the product, which is then no square.
