# Rill corpus: summary() of an lm fit whose residuals and fitted values are replaced, R 4.5.3's switch for the perfect-fit
# warning to adjacent doubles, with an intercept, without one and alone.  Not in SCOPE.json: Rill can't change an lm object
# yet (class<-); test_3.R brackets the same switch with data.
#-- perfect-int-ones
y <- c(1, 2, 3, 4, 6, 5); g <- c(0, 1, 0, 1, 0, 1); m <- lm(y ~ g)
with_resid <- function(t) { r <- list(residuals = c(t, 0, 0, 0, 0, 0), coefficients = m$coefficients, rank = m$rank, fitted.values = rep(1, 6), qr = m$qr, df.residual = m$df.residual, call = m$call, terms = m$terms); class(r) <- "lm"; r }
below <- with_resid(0x1.203af9ee75615p-49); above <- with_resid(0x1.203af9ee75616p-49)
s <- summary(below); s <- summary(above); sprintf("%.17g", s$sigma)
#-- perfect-int-mix
y <- c(1, 2, 3, 4, 6, 5); g <- c(0, 1, 0, 1, 0, 1); m <- lm(y ~ g)
with_resid <- function(t) { r <- list(residuals = c(t, 0, 0, 0, 0, 0), coefficients = m$coefficients, rank = m$rank, fitted.values = c(1, 2, 1, 2, 1, 2), qr = m$qr, df.residual = m$df.residual, call = m$call, terms = m$terms); class(r) <- "lm"; r }
below <- with_resid(0x1.cc445a267fe4cp-49); above <- with_resid(0x1.cc445a267fe4dp-49)
s <- summary(below); s <- summary(above); sprintf("%.17g", s$sigma)
#-- perfect-int-zero
y <- c(1, 2, 3, 4, 6, 5); g <- c(0, 1, 0, 1, 0, 1); m <- lm(y ~ g)
with_resid <- function(t) { r <- list(residuals = c(t, 0, 0, 0, 0, 0), coefficients = m$coefficients, rank = m$rank, fitted.values = c(1, -1, 1, -1, 1, -1), qr = m$qr, df.residual = m$df.residual, call = m$call, terms = m$terms); class(r) <- "lm"; r }
below <- with_resid(0x1.3bbd952e06de5p-49); above <- with_resid(0x1.3bbd952e06de6p-49)
s <- summary(below); s <- summary(above); sprintf("%.17g", s$sigma)
#-- perfect-int-big
y <- c(1, 2, 3, 4, 6, 5); g <- c(0, 1, 0, 1, 0, 1); m <- lm(y ~ g)
with_resid <- function(t) { r <- list(residuals = c(t, 0, 0, 0, 0, 0), coefficients = m$coefficients, rank = m$rank, fitted.values = c(1e5, 3e5, 1e5, 3e5, 1e5, 3e5), qr = m$qr, df.residual = m$df.residual, call = m$call, terms = m$terms); class(r) <- "lm"; r }
below <- with_resid(0x1.f574572a5fed7p-32); above <- with_resid(0x1.f574572a5fed8p-32)
s <- summary(below); s <- summary(above); sprintf("%.17g", s$sigma)
#-- perfect-int-tiny
y <- c(1, 2, 3, 4, 6, 5); g <- c(0, 1, 0, 1, 0, 1); m <- lm(y ~ g)
with_resid <- function(t) { r <- list(residuals = c(t, 0, 0, 0, 0, 0), coefficients = m$coefficients, rank = m$rank, fitted.values = c(1, 2, 1, 2, 1, 2) * 1e-9, qr = m$qr, df.residual = m$df.residual, call = m$call, terms = m$terms); class(r) <- "lm"; r }
below <- with_resid(0x1.ee353ad150e7bp-79); above <- with_resid(0x1.ee353ad150e7cp-79)
s <- summary(below); s <- summary(above); sprintf("%.17g", s$sigma)
#-- perfect-noint-ones
y <- c(1, 2, 3, 4, 6, 5); g <- c(0, 1, 0, 1, 0, 1); m <- lm(y ~ g + 0)
with_resid <- function(t) { r <- list(residuals = c(t, 0, 0, 0, 0, 0), coefficients = m$coefficients, rank = m$rank, fitted.values = rep(1, 6), qr = m$qr, df.residual = m$df.residual, call = m$call, terms = m$terms); class(r) <- "lm"; r }
below <- with_resid(0x1.424058f0d36f6p-49); above <- with_resid(0x1.424058f0d36f7p-49)
s <- summary(below); s <- summary(above); sprintf("%.17g", s$sigma)
#-- perfect-noint-mix
y <- c(1, 2, 3, 4, 6, 5); g <- c(0, 1, 0, 1, 0, 1); m <- lm(y ~ g + 0)
with_resid <- function(t) { r <- list(residuals = c(t, 0, 0, 0, 0, 0), coefficients = m$coefficients, rank = m$rank, fitted.values = c(1, 2, 1, 2, 1, 2), qr = m$qr, df.residual = m$df.residual, call = m$call, terms = m$terms); class(r) <- "lm"; r }
below <- with_resid(0x1.014c0d2019022p-48); above <- with_resid(0x1.014c0d2019023p-48)
s <- summary(below); s <- summary(above); sprintf("%.17g", s$sigma)
#-- perfect-noint-big
y <- c(1, 2, 3, 4, 6, 5); g <- c(0, 1, 0, 1, 0, 1); m <- lm(y ~ g + 0)
with_resid <- function(t) { r <- list(residuals = c(t, 0, 0, 0, 0, 0), coefficients = m$coefficients, rank = m$rank, fitted.values = c(1e5, 3e5, 1e5, 3e5, 1e5, 3e5), qr = m$qr, df.residual = m$df.residual, call = m$call, terms = m$terms); class(r) <- "lm"; r }
below <- with_resid(0x1.185251e7b4714p-31); above <- with_resid(0x1.185251e7b4715p-31)
s <- summary(below); s <- summary(above); sprintf("%.17g", s$sigma)
#-- perfect-only-zero
y <- c(1, 2, 3, 4, 6, 5); g <- c(0, 1, 0, 1, 0, 1); m <- lm(y ~ 1)
with_resid <- function(t) { r <- list(residuals = c(t, 0, 0, 0, 0, 0), coefficients = m$coefficients, rank = m$rank, fitted.values = c(1, -1, 1, -1, 1, -1), qr = m$qr, df.residual = m$df.residual, call = m$call, terms = m$terms); class(r) <- "lm"; r }
below <- with_resid(0x1.61023885dd126p-49); above <- with_resid(0x1.61023885dd127p-49)
s <- summary(below); s <- summary(above); sprintf("%.17g", s$sigma)
#-- perfect-only-tiny
y <- c(1, 2, 3, 4, 6, 5); g <- c(0, 1, 0, 1, 0, 1); m <- lm(y ~ 1)
with_resid <- function(t) { r <- list(residuals = c(t, 0, 0, 0, 0, 0), coefficients = m$coefficients, rank = m$rank, fitted.values = c(1, 2, 1, 2, 1, 2) * 1e-9, qr = m$qr, df.residual = m$df.residual, call = m$call, terms = m$terms); class(r) <- "lm"; r }
below <- with_resid(0x1.144548115f2dep-78); above <- with_resid(0x1.144548115f2dfp-78)
s <- summary(below); s <- summary(above); sprintf("%.17g", s$sigma)
#-- perfect-weights
y <- c(1, 2, 3, 4, 6, 5); g <- c(0, 1, 0, 1, 0, 1); m <- lm(y ~ g, weights = c(1, 2, 3, 4, 5, 60)); m$fitted.values <- c(1, 2, 1, 2, 1, 6)
below <- m; below$residuals <- c(0, 0, 0x1.e40d8a68c9504p-49, 0, 0, 0); above <- m; above$residuals <- c(0, 0, 0x1.e40d8a68c9505p-49, 0, 0, 0)
s <- summary(below); s <- summary(above); sprintf("%.17g", s$sigma)
#-- alone-r2
y <- c(1, 2, 3, 4, 6); m <- lm(y ~ 1); m$fitted.values <- c(1, 2, 3, 4, 5); s <- summary(m); s$r.squared; s$adj.r.squared
#-- perfect-zero-residuals-overflow
x <- 1:5; y <- c(1, 2, 3, 4, 6); m <- lm(y ~ x + 0); m$residuals <- rep(0, 5); m$fitted.values <- rep(1e200, 5); summary(m)$sigma
