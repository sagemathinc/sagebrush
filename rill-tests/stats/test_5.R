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
