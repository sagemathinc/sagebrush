# Differences (round 18)

`eigen()` above size 2 and `solve()` of a qr object are worked out by the part `decomp`; its DIFFERENCES.md has them.

## Refused, though a course or a textbook uses it
* `solve()`, `det()`, `determinant()`, `chol2inv()` (size 2 and more) with Inf in the numbers: `det(matrix(c(Inf, 1, 2, 3), 2))` (S16p to C11a).
* The vectors of a complex matrix, not Hermitian, with two equally long elements: `eigen(matrix(c(1+1i, 2, 2, 1+1i), 2))`; the values come with `only.values = TRUE` (Z4b, Z4e). Two values of the same modulus: `eigen(matrix(c(1+0i, 2i, 2i, 1+0i), 2))` (Z5a).
* `solve(m, tol = 0)` where rounding, not the matrix, makes a pivot 0: `solve(matrix(c(1, 1/3, 1/3, 1/9), 2), tol = 0)` (S6g). At the default `tol` it is the error on the condition number, as in R. (R may name U[k,k] there: `solve(matrix(c(5, 3, 1, 0.6000000000000001), 2))`.)
* `solve()` of a matrix whose numbers are near 1e-308, so that its inverse nearly leaves the range of doubles. Never in a course.
* `eigen()` without `symmetric` where the elements that differ from their mirror images add up beyond the largest double: `eigen(matrix(c(1, 1.7e308, 1.6e308, 2), 2))`. With `symmetric = TRUE` or `FALSE` there is an answer (Z2h); a complex matrix can then still meet the refusals Z3i and Z5a. Never in a course.
* `det()` of a regular matrix whose factorization hangs on numbers below 2^-1022, unless its determinant is shown to round to 0: `det(matrix(c(3,1,0,0, 1,1/3,0,0, 0,0,1,5e-324, 0,0,0,1), 4))` (D4q). `determinant()` as before.
* `diag<-` on a data frame whose columns don't fit its rows (G8m).
* `diag<-` with text that isn't a plain date on a Date column, and on columns of other classes (G8h to G8k). Raw vectors: Rill has none in TASK.md.

## Wanted differences (ANSWERS.md, after round 15)
| What | Example | Ours |
|---|---|---|
| a missing number in 'a' makes the whole solution unknown | case 12, `solve(matrix(c(NA, 1, 2, 3), 2))`: R prints -1 and 1 in the second row | NA in all four places |
| the same for `chol2inv()` | `chol2inv(matrix(c(1, 0, 0, NA), 2))` | NA in all four places |
| a missing number makes the determinant unknown (D6c) | `det(matrix(c(2,3.5,3.5, NA,1,1, 7,7,7), 3))`: R prints 0, but NA for `det(matrix(c(1, NA, 0, 0), 2))` | NA in both |
| the sign of an unknown determinant (D6c) | `determinant(matrix(c(1, NA, 3, 4, 5, 6, 7, 8, 10), 3))`: modulus NA and sign -1 in R; the same with NaN | modulus NA, sign 1 always |
| an exactly singular matrix is an error at every `tol`; its determinant is 0 | `solve(matrix(1:16, 4), tol = 0)`; `determinant(matrix(1:16, 4))` | the error; -Inf, sign 1. R may show what rounding left |
| the digits in the text of the error | case 9: 2.34967e-17 and 5.89149e-21 | 2.51268e-17 and 1.10522e-20 |
| tenths may look singular and aren't, as doubles | `solve(I - P, tol = 0)`, P a matrix of transitions: R may find the pivot 0 | numbers near 1e16, or the refusal above |
| the order of checks, the number of warnings | `diag(nrow = 2+1i)` | one warning; arguments in the order of the page |
| whether a matrix counts as symmetric is decided with exact numbers | a matrix within a rounding of the tolerance, `eigen(matrix(c(5, 1, 1 + d, 3), 2))` with d next to 100 * 2^-52 | exactly the tolerance is symmetric, anything above isn't; R rounds on the way and may decide otherwise (Z2i) |
| too small a determinant without logarithm | `determinant(diag(c(-1e-200, 1e-200)), FALSE)` | modulus 0, sign -1 |
| arguments with an effect before an error | `solve(matrix(0, 0, 0), tol = {cat("tol "); 1e-9})` and a `b` without columns: R reads `tol` first | the same error, `tol` unread |
| the first rows of a data frame as 'a' | `d <- data.frame(a = c(1,2,3), b = c(3,5,9)); solve(d[1:2, ])`: R names the columns 1 and 2, as `d[1:2, ]` keeps its row numbers as names there; the same with `head(d, 2)` | the same numbers, columns without names, as for a new data frame (S20). `solve(d[2:3, ])` has the names on both sides |

## Cases of CASES.md that aren't given
9 (digits, above), 12 (above), 53 (`chol2inv()` of numbers that leave the range: the order of the sums decides, C9b), 103 (size 3).
Not run by test_cases.py, but with rill-tests/: 30, 40, 42, 43 (chol()), 68 (break and next in an argument), 85 (print()), 99 (as.numeric()), 116 (text of an unused argument). Of 39, 41, 79 and 92 only our part.

`det(x, logarithm = FALSE)`: R's error, with another function in its header.

## Iteration and rounding
* `tol` next to R's own number: the estimates differ in the last digits, so the decision may be the other one. At the default `tol`, 2 of 6,000 near-singular matrices, both with a condition number within a few percent of 2.2e-16. Example: `matrix(c(20, 4.69, 4.689999999059305, 4.69, 14.157899999999998, 14.15790000702177, 4.689999999059305, 14.15790000702177, 14.157900014043555), 3)`: R 2.15278e-16 and the error, we solve it.
* A matrix of whole numbers with `tol` near the reciprocal condition number: `solve(matrix(c(4L, 6L, 7L, 7L), 2), tol = 0.1)`. We compare the number the page solve describes; R decided otherwise in 22 of 600 such matrices with `tol` 0.1 or 0.01, in 0 of 600 at the usual `tol`.
* The last printed digit of `det()` can differ where the exact value lies at a half: `det(matrix(c(-8.7,4,3.5,0.2,7.6,7.4,7.3,9,7.3,-7.9,4.5,7.9,8.8,-4.2,7.6,7.9), 4))` is 3551.1135 to 13 digits; Rill prints 3551.113 and R 3551.114.
* `determinant(m)$modulus[1]`, `determinant(m)$modulus[[1]]` and `c(determinant(m)$modulus)` are refused by Rill's own `[`, `[[` and `c()`, because the value carries the attribute "logarithm"; R prints the number. `as.numeric(determinant(m)$modulus)` works.
* `det()` near 1e-300 can be rounding noise, in R as here.
* An element of the solution that is 0 in exact arithmetic comes out as 0 or as a rounding rest, not always as R's: `solve(matrix(c(3, 0.27, -3, 0), 2))` has 0 where R prints 7.401487e-17. So in 5 of 420 random calls of order 1 to 6.
* Size 1, or one element in each row and column: we compare the exact number, R a rounded one. `solve(matrix(3.60476599423449), tol = 1)`: the number is exactly 1, not below `tol`, so we solve it; R gives the error (9 of 200 matrices i/7 at `tol = 1`, none at `1 - 1e-15`; asked/one18). At `tol` far below 1 there is no difference.
* Elements near 1e-308: many refusals (S7f). In 5 of 38,000 matrices made on that limit we give the error where LAPACK, taking two rows in the other order, gives a value (S7n).
* Vectors of a symmetric matrix whose two values agree in nearly all digits: the angle hangs on the last digit (63 of 3,451 matrices made for this).
* Above order 128 L and U come from the engine, where an element isn't one sum rounded once (S2c).
* The sign of a zero.
