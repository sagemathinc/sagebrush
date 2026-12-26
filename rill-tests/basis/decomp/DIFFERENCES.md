# Differences
## Refused, though a course may use it
- `qr.fitted()` and `qr.resid()` of `qr(x, LAPACK = TRUE)`: the page says only LINPACK's form is supported.
- Complex matrices (TASK.md: only if easy) in `qr()`, `svd()`, `chol()`, `rcond()`, `kappa()`, and in `eigen()` unless Hermitian.
- `qr.qty()`, `qr.qy()`, `qr.coef()`, `qr.solve()` after `qr(x, LAPACK = TRUE)` when a column of y has an infinite value and no NA or NaN.
- `qr(LAPACK = TRUE)` with NA, NaN or infinite values (another error than R's); `chol(pivot = TRUE, tol = NA)`.
- `qr(x, tol = c(1e-7, 1e-7))`: `tol` is one number, else an error (our own choice; R takes several).
- `kappa()` of a factor (R gives 1), and a "qr" object whose `pivot` was changed by hand.

## Wanted differences (ANSWERS.md, after round 3)
| Point | Ordinary example | R 4.5.3 (stored answers) | Rill |
|---|---|---|---|
| 1 signs | `svd(matrix(c(-6, 2, 5, -5), 2))$u` | first column -0.8357365, 0.5491306 | 0.8357365, -0.5491306; `v` changes with it. The largest entry of a vector is positive, the first one of equals. Same for `eigen()` from size 3 on, Hermitian matrices too |
| 2 equal values | `eigen(diag(3))$vectors` | not compared again | unit vectors of places 3, 2, 1 |
| 3 rcond | `rcond(matrix(c(85.7,14.5,91.4,46.7,82.9,30.1,25,89,45.5), 3))` | 0.2823590 | 0.2949614; exact 0.0874174. Both are estimates from the same kind of method; see the rate below |
| 3 kappa, "direct" | `kappa(0.9^abs(outer(1:4, 1:4, "-")), method = "direct")` | 68.59, here the exact number | 52.345. It is 1/rcond, so the same estimate |
| 4 kappa, "I" | `kappa(matrix(c(0, 2, 4, 2, -9, 5, -4, 4, -8), 3), norm = "I")` | 3.124983 | 9.306472, an estimate for the infinity norm, as the page promises |
| 4 wide QR | `kappa(qr(matrix(c(1, 2, 3, 4, 5, 7), 2)))` | not compared | 30.38489 (exact = TRUE: 27.75914) |
| 5 missing values | `chol(matrix(c(4, 1, NA, 3), 2), pivot = TRUE)` | goes on without an error | an error |
| 5 | `norm(matrix(c(1, NaN, 3, 2), 2), "2")` | NA | NaN |
| 6 beyond the rank | `chol(matrix(c(4, 7, 7, 2), 2), pivot = TRUE)` | last entry -10.25 | 0. Use the first `rank` rows only |
| 7 k below 0 | `qr.fitted(q, y, k = -1)` | zeros | an error |

**Missing values in y after LAPACK = TRUE (ANSWERS.md, after round 6, point 1).** `x <- cbind(1, 1:4); qr.qty(qr(x, LAPACK = TRUE), c(1, NA, 3, 4))` gives four NA here, with NaN in place of NA four NaN, and so do `qr.qy()`, `qr.coef()` and `qr.solve()` for all their elements: our own rule, so R may show something else (not compared).

**How often rcond() differs.** The second reader's count: 3 of 163 ordinary calls, and one `kappa(method = "direct")`. In the stored ordinary calls 46 of 696 differ: 45 of them have a singular matrix or one that is singular but for rounding, 1 is a true second estimate (0.2069193 here, 0.2115010 there, exact 0.1482807). In the reader's 2,000 random matrices ours was never below the exact number, and in 10 more than twice as high.

## Other differences on ordinary input
- **No "assign" from a fitted model.** The decomposition that Rill's `lm()` keeps has no attribute "assign", so `qr.X(qr(fit))`, `qr(fit)$qr`, `fit$qr$qr` and `qr.R(qr(fit), complete = TRUE)` print the matrix without R's last lines, `attr(,"assign")` and `[1] 0 1` (`fit <- lm(mpg ~ wt, mtcars)`). The numbers agree. With it Rill would refuse `fit$qr$qr > 0` or `fit$qr$qr[1, 2]`, which it answers. A matrix from `model.matrix()` keeps it.
- **`rcond()` of a data frame that isn't square** is refused: `rcond(data.frame(a = 1:3, b = c(2.5, 1, 0)))` is 0.4872367 in R. The same numbers as a matrix are answered.
- **`kappa()` of a "qr" object or a fitted model with `norm` by place**: `kappa(qr(m), FALSE, "1")` is an error in R ("argument is not interpretable as logical"); here "1" is `norm`, as in `kappa(m, FALSE, "1")` and by the page's usage. With `norm = "1"` both give the same.
- **`norm(x, "2")` of a data frame with a column of a class** (a date) is refused.
- **Texts of errors are our own**, but for `solve()` of a "qr" object, whose three texts programs have printed. Cases 2, 9, 11, 16, 17, 19, 22 and 26 to 28 record R's words.
- **`qr(x, LAPACK = TRUE)` with columns of equal length.** Which of them comes next is decided by rounding once a column has been taken out, as in `chol(pivot = TRUE)`: 1 of 5,000 random matrices of whole numbers has another pivot than R's. Both are right decompositions.
- **Matrices that are singular but for rounding.** An example of the help page: `kappa(rbind(c(4.1, 2.8), c(9.676, 6.608)), exact = TRUE)`: the page 8.675057e+15, R 4.5.3 8.987462e+15, ours Inf, since our smallest singular value comes out as 0 (R: 1.4e-15 beside 12.7). No digit of the number is certain. In the same way `kappa()` with exactly dependent columns gives Inf or another number of size 1e16 and more: `x <- cbind(1:3, 2 * (1:3), c(1, 0, 1))`: `kappa(x)` 3.5e16 in R, 4.2e16 here; `exact = TRUE` 1.6e16 and 3.5e16. A program should ask whether 1/kappa is below 1e-15, not compare the number.
- **`chol(pivot = TRUE)` with equal diagonal values.** Which of the equal ones comes next is decided by rounding: `chol(0.3^abs(outer(1:5, 1:5, "-")), pivot = TRUE)` has the pivot 1 5 3 4 2 in R and 1 5 3 2 4 here; the columns of R stand in that order. R'R gives the matrix in both. 6 of the reader's 4,500 ordinary calls.
- **NA beside NaN in one column of y, without LAPACK.** `a <- matrix(c(4, 1, 2, 1, 5, 3, 2, 3, 6), 3); qr.coef(qr(a), c(NA, NaN, 1))` is NaN NaN NaN in R, and NA NA NA for c(NaN, NA, 1); ours is NA for both. The same in `backsolve()` and `forwardsolve()`.
- **`qr.coef()` and `qr.solve()` after LAPACK = TRUE with dependent columns.** The rank isn't found there. If rounding leaves exactly 0 on the diagonal of R, we stop: "the matrix is singular"; R 4.5.3 gives numbers of size 1e15. If it leaves 1e-16, both give such numbers, but others: `qr.coef(qr(cbind(1:3, 2 * (1:3)), LAPACK = TRUE), c(1, 2, 4))` is -3.9e14, 1.9e14 in R and -1.7e14, 8.7e13 here. Without LAPACK it is 1.214286 NA in both.
- **A data frame as y** stops in `qr.fitted()`, `qr.resid()`, `qr.qy()` and `qr.qty()` (R stops too, but lets one with a single row pass, and any with rank 0 in `qr.resid()`, as we do). So does a factor, but not after LAPACK = TRUE. **A function as y** stops for every rank; R wasn't asked.

## At the join: ordinary calls of a course
4,915 calls of the 21 functions and of `eigen()`, the printed text compared, signs of vectors left out: 4,793 print the same. The other 122: numbers that are 0 but for rounding, dependent columns, `kappa(norm = "I")`, one `rcond()`.

## The random calls again
Before the join, determinant() (201 of those that differ) still among them: 65,500 stored calls; 8,000 of them (f1 to f4) are new in round 7 and leave out what ANSWERS.md settled. Signs and phases are left out of the comparison and aren't counted. 61,164 agree, in 555 more both stop. The others, each under its cause:

- 666: left out: missing or infinite values in y after LAPACK = TRUE (row 137)
- 455: eigen: a repeated value is split by rounding in another way
- 414: refused: eigen() of a complex matrix that isn't Hermitian
- 406: odd argument that R lets pass: we stop
- 340: vectors of equal or zero values: any basis is right
- 208: refused: qr(LAPACK = TRUE) with NA, NaN or infinite values
- 207: singular matrix: a condition number above 1e11 or infinite is rounding error
- 168: columns of u, v beyond min(n, p): any completion is right
- 146: point 4: kappa, norm "I", default estimate
- 113: point 7: qr.fitted, k below 0 stops
- 107: point 6: chol(pivot = TRUE), rows beyond the rank are 0
- 86: LAPACK = TRUE, dependent columns: what is left is rounding error
- 80: point 5: chol(pivot = TRUE) with NA, NaN, Inf stops
- 59: dependent columns: entries of the dependent part are rounding error
- 48: R gave no answer (time or text of the program)
- 16: entries near 1e-310: we give the value, R 0, Inf, NaN or an error
- 16: eigen: values of equal modulus (r, -r) in another order, or entries near 1e150
- 9: NA, NaN and infinite values in one sum: which of them comes out (row 64)
- 7: qr.X(ncol = 0): no dimnames of two NULLs
- 6: odd argument that we take: text or a list as a matrix, Dvec with three extents
- 5: refused: chol(pivot = TRUE) without a number as 'tol'
- 5: a list or data frame as matrix: row names
- 5: a data frame of one row as y: we stop as for any data frame
- 4: a solution that is 0 but for rounding
- 2: point 5: norm(type = "2") with NaN
- 1: rcond: two estimates of one number, both allowed
- 1: kappa, entry near 1e150: we give the value, R Inf

"Repeated value": the page eigen says that repeated real eigenvalues may come out as conjugate pairs; which of them do is rounding. Our residual is within 10 n eps |A| in every one. For a matrix that counts as symmetric it is measured on the lower triangle, the part that is read.

Whether a matrix counts as symmetric or Hermitian: 2,754 new calls to eigen() near the limits: every Hermitian one (534) is taken where R gives real values and refused where it gives complex ones; all 2,220 real ones agree in values and order (a wrong choice shows there only beside negative values). For real matrices with one uneven pair, R's isSymmetric() was asked for every pair of sizes 4 to 40.

Printed text, new in round 6: of 1,129 ordinary calls 877 print the same. In 156 the numbers agree and the text doesn't: signs of vectors (143) and digits of numbers that are 0 but for rounding (13).

Printed text, new in round 7: of 1,104 ordinary calls 852 print the same; in 162 the values agree and the text doesn't: signs of vectors (154), other digits (8); 35 are complex and not compared; 37 stop here and in R; the other 18 have causes of the list above.

## Cases of CASES.md not given here
The author's test leaves out 12 (chol2inv isn't in this part), 18, 20, 38, 29, 35, 37, 39 and 40, which need the rest of Rill; rill-tests/ runs them. Cases 41 and 42 agree to 1e-15, not in digits 16 and 17.

## Speed
In the engine: size 100: svd 0.8 s, symmetric eigen 0.6 s, general eigen 2.1 s; size 200: svd 4.6 s, symmetric eigen 2.4 s; size 500: the values of a symmetric matrix 16 s. General eigen of size 500 takes minutes.
