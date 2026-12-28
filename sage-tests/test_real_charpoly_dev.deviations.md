# test_real_charpoly_dev: recorded deviations from Sage 10.10
The reasons are in `design/sage-deviations.md`, "Matrices over RealField(p) and ComplexField(p) are computed for the stored numbers, and rounded once". Sage computes these polynomials and cofactors in the field's own arithmetic.
- `1`, `2`, `3`: Sage gives `x^3 - 1.0e10*x^2 + 5.99999938560000e10*x` without the constant `-4.99999999310000e10`, `2.2e-16` for the determinant `2.09e-17`, and `0` or `2.2e-16` for the determinants `1e-16` and `2e-16`.
- `4`: `NaN` in Sage for the coefficient `1e400`; here it is `+infinity`. Sage's minimal polynomial of `diag(2, 2, 5)` over RR has degree 3.
- `5`: `1.49011611938477e-8` in Sage for the cofactor `1e-8`, and zeros with a minus sign.
- `6`: 45 matrices for each real and 20 for each complex field against the exact polynomials and cofactors over QQ or Q(i), rounded once. Here all are equal; in Sage about half.
- `7`: Sage decides nilpotence and the factors from the rounded coefficients: `True` and `x^2` for `[[0, 1e-200], [1e-200, 0]]`, `(x - 2e-200) * x` for `diag(1e-200, 1e-200)`. Its minimal polynomial of the first matrix has degree 2, the exact one 4.
- `8`: for `diag(1, 1, h, -h)` with `h = 2^(-540)` Sage prints `0.0` for the cofactor and for the constant coefficient, both `-2^(-1080)`; here `-0.0`. For `RealField(40)` it takes a cofactor of `diag(w, 1, w)` as a number of the size of `w`, where it is `w^2`. In the mode `RNDU` its output ends with an error.
- `9`: 60 matrices over RDF with powers of 2 down to `2^(-1000)` against the exact numbers over QQ, zeros with their signs.
- `10`: the powers of 2 are up to `2^53` apart. The minimal polynomials have the degree of the exact ones, 2, 2, 2, 2, 5 and 3. In the last row the exponents are unrelated, and the coefficients that error bounds don't settle come from the field's arithmetic.
- `11`: the constant coefficient `2e400` is infinite.
- `12`, `13`: matrices over RR with powers of 2 thousands apart, and ones where the entries cut off for the first pass give a wrong coefficient. The expected numbers are computed in the file with Python's integers and fractions, and rounded there.
- `14`: coefficients and cofactors above the largest double keep their sign: `+infinity` and `-infinity`. Sage gives `NaN` for the constant coefficient of `diag(1e200, 2e200)`.
- `15`: results below the smallest normal double, rounded once.
