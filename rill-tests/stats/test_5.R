# Rill corpus: lm() of numeric main effects, its print and its summary (lib/_rill/lm.py, lib/_rill/qr.py), against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_5.out.json (run.py --regen).
#-- lm-demo
model <- lm(mpg ~ wt + hp + cyl, data = mtcars); model; summary(model)
#-- lm-one-predictor
m <- lm(mpg ~ wt, data = mtcars); m; summary(m)
#-- lm-vectors
x <- c(1, 2, 3, 4, 5); y <- c(2.1, 3.9, 6.2, 7.8, 10.1); lm(y ~ x); summary(lm(y ~ x))
#-- lm-aliased
d <- data.frame(mpg = mtcars$mpg, wt = mtcars$wt, wt2 = mtcars$wt); lm(mpg ~ wt + wt2, data = d); summary(lm(mpg ~ wt + wt2, data = d))
#-- lm-no-intercept
lm(mpg ~ 0 + wt, data = mtcars); summary(lm(mpg ~ 0 + wt, data = mtcars))
#-- lm-na-omitted
d <- data.frame(x = c(1, 2, NA, 4, 5, 6, 7, 8, 9), y = c(2, 4, 5, 9, 10, 13, 13, 17, 18)); lm(y ~ x, data = d); summary(lm(y ~ x, data = d))
#-- lm-five-predictors
summary(lm(mpg ~ wt + hp + disp + drat + qsec, data = mtcars))
#-- lm-names
model <- lm(mpg ~ wt, data = mtcars); names(model); model$coefficients; model$df.residual; model$rank
#-- lm-factor-refused
lm(Sepal.Length ~ Species, data = iris)
#-- lm-zero-column
x <- c(0, 0, 0, 0, 0); y <- c(1, 3, 2, 5, 4); m <- lm(y ~ x); m; m$rank; m$df.residual; summary(m)
#-- lm-zero-column-before
x <- c(0, 0, 0, 0, 0); z <- c(1, 2, 4, 3, 5); y <- c(1, 3, 2, 5, 4); lm(y ~ x + z); lm(y ~ 0 + x + z)
#-- lm-zero-residuals
x <- 1:5; y <- c(0, 0, 0, 0, 0); summary(lm(y ~ x))
#-- lm-exact-fit-no-intercept
x <- c(1, 0, 0, 0); y <- c(2, 0, 0, 0); summary(lm(y ~ 0 + x))
#-- lm-intercept-only-zero
y <- c(0, 0, 0); summary(lm(y ~ 1))
#-- lm-zero-column-frame
d <- data.frame(y = mtcars$mpg, z = 0, wt = mtcars$wt); m <- lm(y ~ z + wt, data = d); m; summary(m)
#-- lm-zero-response-eight
x <- c(1, 2, 3, 4, 5, 6, 7, 8); y <- c(0, 0, 0, 0, 0, 0, 0, 0); summary(lm(y ~ x))
#-- lm-saturated
x <- c(1, 2); y <- c(3, 5); summary(lm(y ~ x))
#-- lm-inf-x
x <- c(1, Inf, 2); y <- c(1, 4, 2); lm(y ~ x)
#-- lm-inf-y
x <- c(1, 2, 3); y <- c(1, -Inf, 2); lm(y ~ x)
#-- lm-row-names
a <- c(a = 1, b = 2, c = 4); b <- c(2, 3, 7); m <- lm(a ~ b); m$residuals; names(m$fitted.values); x <- 1:3; y <- c(2, 7, 4); d <- data.frame(z = 1:2); m2 <- lm(y ~ x, data = d); m2$coefficients; names(m2$residuals)
#-- lm-metadata
m <- lm(mpg ~ wt, data = mtcars); s <- summary(m); attr(s$cov.unscaled, "dimnames"); names(s); class(attr(m$model, "terms")); d <- data.frame(x = 1:4, y = c(2, 3, 1, 5)); lm(data = d, formula = y ~ x)$call
#-- lm-print-controls
m <- lm(mpg ~ wt, data = mtcars); print(m, digits = 9); print(summary(m), digits = 6); options(show.signif.stars = FALSE); summary(m)
#-- lm-logical-response
y <- c(TRUE, FALSE, TRUE, TRUE); x <- c(1, 2, 3, 5); lm(y ~ x)$coefficients
#-- lm-large-offset
x <- 1:6; y <- 1e15 + c(2, 1, 6, 7, 11, 13); summary(lm(y ~ x))
#-- complex-nan-part-median-var-sd
z <- complex(real = c(1, 2, 3), imaginary = c(NaN, 0, 1)); print(median(z)); print(median(z, na.rm = TRUE))
print(var(z)); print(var(z, na.rm = TRUE)); print(sd(z, na.rm = TRUE)); print(median(complex(real = NaN, imaginary = 0)))
#-- mad-infinite-and-nan
print(mad(c(Inf, -Inf))); print(is.nan(mad(c(Inf, -Inf)))); print(mad(c(1, NaN))); print(median(c(NaN, 1)))
#-- fivenum-empty-and-kept-na-logical
print(typeof(fivenum(numeric(0)))); print(typeof(fivenum(NA_real_, na.rm = TRUE))); print(typeof(fivenum(c(1, NA), na.rm = FALSE))); print(fivenum(c(1, NA), na.rm = FALSE))
#-- mad-low-and-high-odd-length
print(mad(1:3, low = TRUE, high = TRUE)); print(mad(c(1, 5, 9, 20, 3), low = TRUE, high = TRUE))
#-- mad-low-and-high-even-length
mad(1:4, low = TRUE, high = TRUE)
#-- mad-low-high-nan-deviations
print(mad(c(1, Inf), low = TRUE)); print(mad(c(1, 2, 3, Inf), center = Inf, high = TRUE)); print(mad(c(1, Inf), constant = 0, low = TRUE))
#-- mad-high-partial-out-of-bounds
mad(c(1, Inf), high = TRUE)
#-- mad-low-partial-out-of-bounds
mad(c(Inf, -Inf), low = TRUE)
#-- complex-nan-imaginary-no-warning
z <- complex(real = c(1, 2, 3), imaginary = c(NaN, 0, 0)); print(var(z, na.rm = TRUE)); print(sd(z, na.rm = TRUE))
