# Rill corpus: lm(subset =) and lm(weights =), and summary() of a weighted fit, against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_12.out.json (run.py --regen).
#-- lm12-subset-logical
m <- lm(mpg ~ wt + hp, data = mtcars, subset = cyl == 4); m; summary(m); m$residuals; m$df.residual; head(m$model, 3)
#-- lm12-subset-numbers
d <- data.frame(y = c(1, 3, 2, 5, 4, 7, 9, 8), x = c(1, 2, 3, 4, 5, 7, 8, 9)); r <- function(m) m$residuals
r(lm(y ~ x, d, subset = 3:7)); r(lm(y ~ x, d, subset = -c(1, 4))); r(lm(y ~ x, d, subset = c(8, 1, 1, 0, 3.7, 1))); lm(y ~ x, d, 2:6)$model
#-- lm12-subset-names
r <- lm(mpg ~ wt, mtcars, subset = c("Fiat 128", "Merc 230", "Volvo 142E", "Fiat 128")); r; r$residuals
#-- lm12-subset-recycled
d <- data.frame(y = c(1, 3, 2, 5, 4, 7, 9, 8), x = c(1, 2, 3, 4, 5, 7, 8, 9)); lm(y ~ x, d, subset = c(TRUE, FALSE, TRUE))$residuals; lm(y ~ x, d, subset = NULL)
#-- lm12-subset-missing
# (an NA, and a row that isn't there, count as rows dropped for a missing value)
d <- data.frame(y = c(1, 3, NA, 5, 4, 7, 9, 8), x = c(1, 2, 3, 4, 5, 7, 8, 9), g = c(1, 1, 1, NA, 2, 1, 1, 1))
m <- lm(y ~ x, d, subset = g == 1); summary(m); m$na.action; m <- lm(y ~ x, d, subset = c(1, 2, 3, 20, 6, 7)); m$residuals; m$na.action
#-- lm12-subset-vectors
y <- c(a = 1, b = 3, c = 2, d = 5, e = 4, f = 90); x <- c(1, 2, 3, 4, 5, 7); lm(y ~ x, subset = y < 50)$residuals; names(y) <- NULL; lm(y ~ x, subset = -6)$residuals; lm(y ~ x, subset = x > 2)$model
#-- lm12-subset-errors
e <- function(v) tryCatch(v, error = conditionMessage); d <- data.frame(y = c(1, 3, 2, 5), x = c(1, 2, 3, 5))
e(lm(y ~ x, d, subset = x > 9)); e(lm(y ~ x, d, subset = NA)); e(lm(y ~ x, d, subset = "q")); e(lm(y ~ x, d, subset = c(-1, 2))); e(lm(y ~ x, d, subset = list(1)))
#-- lm12-weights
m <- lm(mpg ~ wt, data = mtcars, weights = hp); m; summary(m); names(m); names(summary(m)); head(m$weights); head(m$residuals); head(summary(m)$residuals); head(m$model, 3)
#-- lm12-weights-definition
# (R's help page of lm: least squares minimising sum(w * e^2), so the fit of the rows times sqrt(w), without an intercept
# of its own; summary.lm's: sigma^2 = sum(w * e^2) / (n - p))
d <- data.frame(y = c(1.2, 3.1, 2.4, 5.5, 4.1, 7.7), x = c(1, 2, 3, 4, 5, 7), w = c(1, 2, 1, 0.5, 3, 1))
m <- lm(y ~ x, d, weights = w); s <- sqrt(d$w); n <- lm(I ~ 0 + one + v, data.frame(I = s * d$y, one = s, v = s * d$x))
all.equal(as.vector(m$coefficients), as.vector(n$coefficients)); all.equal(summary(m)$sigma, sqrt(sum(d$w * m$residuals^2) / 4)); summary(m)$r.squared; summary(m)$fstatistic
#-- lm12-weights-counts
# (whole-number weights give the coefficients of the repeated rows, with other degrees of freedom)
d <- data.frame(y = c(1, 3, 2, 5, 4), x = c(1, 2, 3, 4, 6)); k <- c(2L, 1L, 3L, 1L, 2L); m <- lm(y ~ x, d, weights = k); m; class(m$weights); lm(y ~ x, d[rep(1:5, k), ]); m$df.residual
#-- lm12-weights-zero
d <- data.frame(y = c(1.2, 3.1, 2.4, 5.5, 4.1, 7.7, 9.3, 8.1, 12.6, 10.2), x = c(1, 2, 3, 4, 5, 7, 8, 9, 10, 12), w = c(1, 2, 1, 0.5, 3, 1, 0, 0, 2, 1))
m <- lm(y ~ x, d, weights = w); m$residuals; m$fitted.values; m$df.residual; length(m$effects); dim(m$qr$qr); s <- summary(m); s; s$df; s$weights; summary(lm(y ~ 1, d, weights = w)); summary(lm(y ~ 0 + x, d, weights = w, subset = x > 2))
#-- lm12-equal-weights
d <- data.frame(y = c(1.2, 3.1, 2.4, 5.5, 4.1, 7.7), x = c(1, 2, 3, 4, 5, 7)); summary(lm(y ~ x, d, weights = rep(2, 6)))
#-- lm12-weights-missing
d <- data.frame(y = c(1.2, 3.1, 2.4, 5.5, 4.1, 7.7), x = c(1, 2, 3, 4, 5, 7.3), w = c(1, NA, 2, 1, NaN, 1)); m <- lm(y ~ x, d, weights = w); m$weights; m$na.action; summary(m)
#-- lm12-weights-errors
e <- function(v) tryCatch(v, error = conditionMessage); d <- data.frame(y = c(1, 3, 2, 5), x = c(1, 2, 3, 5), g = c("a", "b", "a", "b"))
e(lm(y ~ x, d, weights = -x)); e(lm(y ~ x, d, weights = g)); e(lm(y ~ x, d, weights = factor(g))); e(lm(y ~ x, d, weights = x > 1)); e(lm(y ~ x, d, weights = 1:3)); e(lm(y ~ x, d, weights = list(1, 2, 3, 4))); e(lm(y ~ x, d, weights = c(1, Inf, 1, 1)))
e(lm(y ~ x, d, weights = -x, subset = FALSE)); e(lm(y ~ x, d, weights = g, subset = FALSE)); e(lm(y ~ x, d, weights = 1:3, subset = 1:3)); lm(y ~ x, d, weights = c(1, -1, 1, 1), subset = -2)$df.residual
#-- lm12-weights-infinite
d <- data.frame(y = c(1.2, 3.1, 2.4, 5.5, 4.1), x = c(1, Inf, 3, 4, 5)); m <- lm(y ~ x, d, weights = c(1, 0, 1, 1, 2)); m$residuals; m$coefficients
#-- lm12-both
m <- lm(mpg ~ wt + qsec, data = mtcars, subset = cyl > 4, weights = 1 / hp); m; summary(m); w <- 1:3; hp <- "no"; lm(mpg ~ wt, mtcars, weights = hp, subset = 1:9)$weights
#-- lm12-in-function
# (the columns first, then what the function has)
f <- function(d, k) lm(mpg ~ wt, data = d, subset = cyl == k); f(mtcars, 6); g <- function(a, b, w) lm(b ~ a, weights = w); g(1:5, c(2, 1, 4, 3, 7), 5:1)
sapply(c(4, 6, 8), function(k) lm(mpg ~ wt, mtcars, subset = cyl == k)$coefficients); with(mtcars, lm(mpg ~ wt, weights = hp, subset = gear == 4))
#-- lm12-formula-elsewhere
# (a formula made at top level: its variables, and those of subset, are the top level's, not the function's)
k <- 6; p <- function(d, form) { k <- 4; lm(form, d, subset = cyl == k) }; p(mtcars, mpg ~ wt)$df.residual
#-- lm12-weights-all-zero
d <- data.frame(y = c(1, 3, 2, 5), x = c(1, 2, 3, 5)); lm(y ~ x, d, weights = c(0, 0, 0, 0))$coefficients
#-- lm12-weights-classed
d <- data.frame(y = c(1, 3, 2, 5), x = c(1, 2, 3, 5)); lm(y ~ x, d, weights = table(c(1, 1, 2, 3, 4)))$coefficients
