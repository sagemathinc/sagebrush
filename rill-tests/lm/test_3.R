# Rill corpus: when summary() of an lm fit warns of a perfect fit (lib/_rill/lm.py), against R 4.5.3: the residual
# variance against 1e-30 (mean(f)^2 + var(f)), f the fitted values.  The first cases bracket it to adjacent doubles, the
# predictors being 0 at the rows with residuals (test_4.R has the same with an intercept, on altered fits).
# Each case runs in a fresh R session; its recorded output is test_3.out.json (run.py --regen).
#-- perfect-data-one
g <- c(1, 0, 0, 0, 0, 0)
t <- 0x1.1c32f095caf6bp-50; y <- c(1, t, 0, 0, 0, 0); below <- lm(y ~ g + 0)
t <- 0x1.1c32f095caf6cp-50; y <- c(1, t, 0, 0, 0, 0); above <- lm(y ~ g + 0)
s <- summary(below); s <- summary(above); sprintf("%.17g", s$sigma)
#-- perfect-data-large
g <- c(1, 0, 0, 0, 0, 0)
t <- 0x1.453d6bc3ec9ep-32; y <- c(3e5, t, 0, 0, 0, 0); below <- lm(y ~ g + 0)
t <- 0x1.453d6bc3ec9e1p-32; y <- c(3e5, t, 0, 0, 0, 0); above <- lm(y ~ g + 0)
s <- summary(below); s <- summary(above); sprintf("%.17g", s$sigma)
#-- perfect-data-small
g <- c(1, 0, 0, 0, 0, 0)
t <- 0x1.0b0304df422b6p-77; y <- c(7e-9, t, 0, 0, 0, 0); below <- lm(y ~ g + 0)
t <- 0x1.0b0304df422b7p-77; y <- c(7e-9, t, 0, 0, 0, 0); above <- lm(y ~ g + 0)
s <- summary(below); s <- summary(above); sprintf("%.17g", s$sigma)
#-- perfect-data-negative
g <- c(1, 0, 0, 0)
t <- 0x1.92d06f2d084b4p-46; y <- c(-40, t, -t, t); below <- lm(y ~ g + 0)
t <- 0x1.92d06f2d084b5p-46; y <- c(-40, t, -t, t); above <- lm(y ~ g + 0)
s <- summary(below); s <- summary(above); sprintf("%.17g", s$sigma)
#-- perfect-data-rank2
g <- c(1, 0, 0, 0, 0); h <- c(0, 1, 0, 0, 0)
t <- 0x1.76b311b5fefe8p-49; y <- c(2, 5, t, -t, t); below <- lm(y ~ g + h + 0)
t <- 0x1.76b311b5fefe9p-49; y <- c(2, 5, t, -t, t); above <- lm(y ~ g + h + 0)
s <- summary(below); s <- summary(above); sprintf("%.17g", s$sigma)
#-- perfect-intercept-8-0
x <- rep(c(-1, 1), 4); e <- rep(c(1, 1, -1, -1), 2); f <- 0 + x; u <- sqrt(1e-30 * (mean(f)^2 + var(f)))
y <- f + 0.5 * u * e; below <- lm(y ~ x); y <- f + 2 * u * e; above <- lm(y ~ x)
s <- summary(below); s <- summary(above); s$df
#-- perfect-intercept-8-5
x <- rep(c(-1, 1), 4); e <- rep(c(1, 1, -1, -1), 2); f <- 5 + x; u <- sqrt(1e-30 * (mean(f)^2 + var(f)))
y <- f + 0.5 * u * e; below <- lm(y ~ x); y <- f + 2 * u * e; above <- lm(y ~ x)
s <- summary(below); s <- summary(above); s$df
#-- perfect-intercept-40-0
x <- rep(c(-1, 1), 20); e <- rep(c(1, 1, -1, -1), 10); f <- 0 + x; u <- sqrt(1e-30 * (mean(f)^2 + var(f)))
y <- f + 0.5 * u * e; below <- lm(y ~ x); y <- f + 2 * u * e; above <- lm(y ~ x)
s <- summary(below); s <- summary(above); s$df
#-- perfect-intercept-40-5
x <- rep(c(-1, 1), 20); e <- rep(c(1, 1, -1, -1), 10); f <- 5 + x; u <- sqrt(1e-30 * (mean(f)^2 + var(f)))
y <- f + 0.5 * u * e; below <- lm(y ~ x); y <- f + 2 * u * e; above <- lm(y ~ x)
s <- summary(below); s <- summary(above); s$df
#-- perfect-calls
x <- 1:5; y <- 2 * x; m <- lm(y ~ x)
a <- summary(m)
b <- summary(object = m)
f <- function(z) summary(z)
d <- f(m); d$df
#-- perfect-inline
x <- c(1, 2, 4, 8); y <- 3 * x + 1
summary(lm(y ~ x))$df
#-- perfect-zero-fit
x <- c(1, 2, 4); y <- c(0, 0, 0)
summary(lm(y ~ x))$sigma
#-- perfect-saturated
x <- c(1, 3); y <- c(1, 2)
s <- summary(lm(y ~ x)); s$df
#-- perfect-not
x <- c(1, 2, 3, 4); y <- 1e6 + c(0, 0, 0, 1e-8)
s <- summary(lm(y ~ x)); s$df
#-- lm-rdf-5
x <- c(1, 2, 3, 4, 5, 6, 7); y <- c(2.1, 3.9, 6.2, 7.8, 10.1, 12.3, 13.7); summary(lm(y ~ x))
#-- lm-rdf-6
x <- c(1, 2, 3, 4, 5, 6, 7, 8); y <- c(2.1, 3.9, 6.2, 7.8, 10.1, 12.3, 13.7, 16.4); summary(lm(y ~ x))
#-- lm-sigma-digits
x <- c(1, 2, 3, 4, 5, 6, 7, 8); y <- c(2.1, 3.9, 6.2, 7.8, 10.1, 12.3, 13.7, 16.4); m <- lm(y ~ x); options(digits = 12); summary(m)
#-- lm-sigma-digits-print
x <- c(1, 2, 3, 4, 5, 6, 7, 8); y <- c(2.1, 3.9, 6.2, 7.8, 10.1, 12.3, 13.7, 16.4); m <- lm(y ~ x); options(digits = 3); print(summary(m), digits = 9)
