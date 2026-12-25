# Differences from R 4.5.3
All are wanted. "Point n" is a number in ANSWERS.md, "After round 15"; "row n" is in BASIS.md. What R prints is taken from kept answers (asked/), the cases or ANSWERS.md; where no answer is kept any more, that is said.

| What | Example | R | Here |
|---|---|---|---|
| Exact arithmetic (rows 24, 25, 31, 81): products that leave the range of doubles in R | `x <- c(1e-200, 2e-200); cor(x, x)` | NaN | 1 |
| | `cor(cbind(c(1e-200, 2e-200), c(1, 3)))` | NA and the warning | 1, no warning |
| Exact arithmetic: sd() where squares leave the range of doubles. The root is taken of the exact variance, so sd() is given although var() of the same numbers is Inf or 0 here | `sd(c(0.3, 1e300))` | Inf | 7.071068e+299 |
| | `sd(c(1e-200, 2e-200))` | 0 | 7.071068e-201 |
| Nearly equal numbers, and last digits everywhere | `cor(1e10 + c(0, 0, 1e-5), 1:3)` | 0.8574929 (c-F2) | 0.8660254, the exact result for the numbers as stored |
| Warning about a zero deviation, 1 (point 1, row 156): never more than one | `d <- data.frame(b = c(3, 1, 2, 7)); d$a <- c(TRUE, NA, TRUE, TRUE); cor(d, use = "pairwise", method = "spearman")` | two warnings (kept for the same column with class difftime, bulk-classes) | one |
| Warning about a zero deviation, 2 (point 1, row 156): never without a constant column | `cor(airquality, method = "kendall")` | the warning, though no column is constant (seen in an earlier round, the answer isn't kept) | none |
| One column, ranks by pairs, y left out (point 2, row 157) | `cor(data.frame(a = c(6, 2)), use = "pairwise", method = "spearman")` | an error; 15 kept answers | 1 |
| One row (point 3, row 158) | `cor(cbind(a = 1, b = 2), cbind(c = 3), method = "kendall")` | not kept | NA with the names a, b and c |
| | `cov(data.frame(a = NA_real_, b = NA_real_), use = "all.obs", method = "kendall")` | a matrix of NA | an error: a missing value with all.obs |
| One complete row that is left over counts as one row (point 3, row 158) | `cor(cbind(a = c(1, 2), b = c(NA, 3)), use = "complete.obs", method = "spearman")` | NA without names | NA with the names a and b |
| Different numbers of rows (point 4, row 159) | `var(c("1", "x"), 1:3)` | the warning about text, then the error | the error alone |
| | `cor(1:4, 1:2, method = "kendall", use = "pairwise")` | not kept | the error, as for every other call |
| Two time series with ranks and complete rows (point 5, row 160) | `cor(ts(c(1, NA, 3, 2)), ts(c(2, 1, 4, 3), start = 2), use = "complete", method = "spearman")` | not kept | refused; as.vector() or ts.intersect() settles it |
| Two time series with the same `tsp` (point 5, row 160) | `cor(ts(c(1, NA, 4, 3)), ts(c(2, 1, 5, 9)), use = "complete.obs", method = "spearman")` | an error | 0.5 |
| A list as a column (point 6, row 161) | `d <- data.frame(a = 1:3); d$z <- list(1, 2, 4); var(d)` | not kept | refused |
| Numbers beside text (point 7, row 162) | `var(data.frame(a = c(1/3, 2/3, 1), b = c("1", "2", "4")))` | can differ from the seventh digit on | exact |
| Several logical columns in one beside text; a matrix of times (point 8, row 163) | `d <- data.frame(b = c("1", "2")); d$m <- cbind(c(TRUE, FALSE), c(TRUE, TRUE)); var(d)` | not kept | refused |
| sd() of a list (point 9, row 164) | `sd(data.frame(a = 1:3))` | an error; NA for a frame with a single value (c-E4) | refused |
| Classes that write numbers their own way beside text (row 152); ranks of such objects (row 154); malformed times (rows 145, 147, 155) | `var(data.frame(a = as.hexmode(1:3), b = c("1", "2", "4")))` | other numbers, or an error | refused |
| Very many columns (row 149) | `cov(matrix(0, 1, 20000))` | not asked | refused above 10^10 bytes |
| Class "POSIXct" without "POSIXt" (row 99) | `cor(structure(c(3, 1, 2.5), class = "POSIXct"), c(2, 9, 4))` | -0.9992601 | an error, as for every date-time |
| Warning about imaginary parts that only missing elements could call for (round 17, row 167) | `var(complex(real = 1:3, imaginary = c(NaN, 0, 0)))` | NA; whether with a warning wasn't asked | NA without a warning, our own choice: a missing element has no value to lose |
