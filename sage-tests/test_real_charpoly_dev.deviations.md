# test_real_charpoly_dev: recorded deviations from Sage 10.10
The reasons are in `design/sage-deviations.md`, "Matrices over RealField(p) and ComplexField(p) are computed for the stored numbers, and rounded once". Sage computes these polynomials and cofactors in the field's own arithmetic.
- `1`, `2`, `3`: Sage gives `x^3 - 1.0e10*x^2 + 5.99999938560000e10*x` without the constant `-4.99999999310000e10`, `2.2e-16` for the determinant `2.09e-17`, and `0` or `2.2e-16` for the determinants `1e-16` and `2e-16`.
- `4`: `NaN` in Sage for the coefficient `1e400`; here it is `+infinity`. Sage's minimal polynomial of `diag(2, 2, 5)` over RR has degree 3.
- `5`: `1.49011611938477e-8` in Sage for the cofactor `1e-8`, and zeros with a minus sign.
- `6`: 45 matrices for each real and 20 for each complex field against the exact polynomials and cofactors over QQ or Q(i), rounded once. Here all are equal; in Sage about half.
