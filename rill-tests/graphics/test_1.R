# Base graphics (design/rill.md A5): plot(), points(), lines() and abline() as Rscript runs them (R 4.5.3). They draw on a
# device and print nothing; each returns NULL, invisibly. Their errors are R's, from the functions R names. Each case runs
# in a fresh R session; its recorded output is test_1.out.json (run.py --regen).
#-- plot-returns-null-invisibly
x <- plot(1:3); x; plot(1:3, 3:1)
#-- low-level-return-null-invisibly
plot(1:3); y <- abline(h = 2); y; z <- points(1, 2); z; w <- lines(1:2); w
#-- demo-scatter-and-fit-silent
plot(mtcars$wt, mtcars$mpg, xlab = "Weight (1000 lbs)", ylab = "Miles per Gallon", main = "Fuel Efficiency vs Vehicle Weight", pch = 19)
trend <- lm(mpg ~ wt, data = mtcars)
abline(trend, col = "red", lwd = 2)
cor(mtcars$mpg, mtcars$wt)
#-- plot-types-silent
plot(1:5, c(2, 4, 3, 5, 1), type = "l"); plot(1:5, type = "b", col = "blue"); plot(1:5, type = "o"); plot(1:5, type = "n")
#-- plot-options-silent
plot(c(1, 4, 9), c(2, 3, 5), xlim = c(0, 10), ylim = c(0, 6), main = "t", xlab = "a", ylab = "b", col = 2, pch = 17, cex = 1.5)
#-- plot-missing-values-silent
plot(c(1, NA, 3, 4), c(2, 3, NA, 5)); lines(c(1, NA, 3), c(1, 2, 3)); points(c(2, NA), c(NA, 2))
#-- abline-forms-silent
plot(0:10, 0:10); abline(1, 0.5); abline(c(2, 1), col = "gray50"); abline(h = c(2, 4), v = 5); abline(h = NA)
#-- points-before-plot-error
points(1:3)
#-- lines-before-plot-error
lines(1:3)
#-- abline-before-plot-error
abline(h = 1)
#-- abline-before-plot-in-print-error
print(abline(h = 2))
#-- plot-lengths-differ-error
plot(1:3, 1:4)
#-- points-lengths-differ-error
plot(1:3); points(1:3, 1:4)
#-- lines-lengths-differ-error
plot(1:3); lines(1:3, 1:4)
#-- plot-invalid-type-error
plot(1:3, type = "q")
#-- points-invalid-type-error
plot(1:3); points(1:3, type = "z")
#-- plot-invalid-color-error
plot(1:3, col = "nosuchcolor")
#-- abline-invalid-color-error
plot(1:3); abline(h = 2, col = "nosuchcolor")
#-- output-before-error-kept
plot(1:3); print("drawn"); lines(1:4, 1:3)
#-- abline-nonfinite-coefficients-error
plot(1:3); abline(NA_real_, 1)
#-- abline-nonfinite-pair-error
plot(1:3); abline(c(1, Inf))
#-- abline-three-coefficients-warns
x <- 1:5; z <- c(1, 0, 0, 1, 1); y <- c(2, 4, 7, 7, 9); plot(x, y); abline(lm(y ~ x + z))
#-- plot-nonfinite-xlim-error
plot(1:3, xlim = c(0, Inf))
#-- plot-missing-ylim-error
plot(1:3, ylim = c(NA, 2))
#-- plot-empty-type-error
plot(1:3, type = "")
#-- plot-negative-color-error
plot(1:3, col = -1)
#-- plot-color-names-as-r-reads-them
plot(1:3, col = "Dark Green"); points(2, 2, col = "purple", cex = 2); lines(1:3, col = "gray50"); abline(h = 2, col = 8)
#-- plot-literal-dollar-labels
plot(1:3, xlab = "$x$", main = "$test$")
#-- plot-zero-cex-and-lwd-silent
plot(1:3, type = "l", cex = 0); plot(1:3, type = "l", lwd = 0); plot(1:3, cex = 0); abline(h = 2, lwd = 0)
plot(1:3, type = "o", cex = 0, lwd = 0, pch = 19)
#-- plot-generic-then-default-matching
plot(1:3, 4:6, "l"); plot(1:3, ty = "l"); plot(y = 4:6, x = 1:3, main = "t"); f <- function(...) plot(...); f(1:3, type = "b"); cat("ok\n")
#-- plot-default-partial-match-error
plot(1:3, pan = 1)
#-- plot-default-partial-match-error-first
plot(pan = 1, 1:3)
#-- plot-generic-matches-before-forcing
print(tryCatch(plot(x = stop("forced x"), y = 4:6, y = 7:9), error = conditionMessage))
print(tryCatch(plot(x = {cat("forced x\n"); 1:3}, y = 4:6, y = 7:9), error = conditionMessage))
print(tryCatch(plot(x = stop("X"), 1:3, y = 2, z = 1, z = 2), error = conditionMessage))
#-- plot-asis
plot(I(1:3)); cat("ok\n")
plot(I(c(2, 5, 3)), I(1:3)); x <- I(1:3); plot(x, type = "l"); cat("ok2\n")
