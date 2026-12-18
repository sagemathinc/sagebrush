#-- lm-formula-environment-data
make <- function() { x <- 1:4; y <- 2 * x + 3; y ~ x }
f <- make()
x <- 1:4
y <- 10 * x
lm(y ~ x)$coefficients
d <- data.frame(x = 1:4, y = c(5, 7, 9, 11))
lm(f, data = d)$coefficients
h <- function() { d2 <- data.frame(x = 1:4, y = c(1, 3, 5, 7)); lm(y ~ x, data = d2)$coefficients }
h()
