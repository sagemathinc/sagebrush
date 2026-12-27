# test_inexact_poly_gcd_dev: recorded deviations from Sage 10.10
The reasons are in `design/sage-deviations.md`, "gcd and resultant over inexact fields". Every line gives the exact answer for the coefficients as they stand, rounded once.
- Rows `RR` and `CC` (the numbers are the places of the polynomials in the list): Sage computes with rounded numbers and prints what that leaves, for instance a discriminant 2.81892564846231e-18 of $(x-1)^2(x-2)$, 1 for a gcd that is $x-1$, or a quintic with triple roots as squarefree.
- The discriminant of $0.1x^2-0.2x+0.1$ is 0.0 here and -0.0 in Sage.
- Coefficients that aren't finite: Sage answers with NaN, 0 or infinity. A ValueError here.
