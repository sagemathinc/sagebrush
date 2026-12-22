#-- plot-formula-environment
x <- 1:3; y <- c(10, 20, 30); f <- function(fo) { x <- 4:6; y <- 1:3; plot(fo); par("usr") }; print(f(y ~ x))
#-- plot-forwarded-ylim
d <- data.frame(x = 1:6, y = c(3, 1, 4, 1, 5, 9)); y <- c(0, 100); f <- function(...) plot(y ~ x, ...); f(data = d, ylim = range(y)); par("usr")
#-- plot-forwarded-subset
d <- data.frame(x = 1:6, y = c(3, 1, 4, 1, 5, 9)); x <- 1:2; f <- function(...) plot(y ~ x, ...); f(data = d, subset = x < 2); par("usr")
#-- plot-forwarded-missing-variable
d <- data.frame(xx = 1:6, yy = c(3, 1, 4, 1, 5, 9)); f <- function(...) plot(yy ~ xx, ...); f(data = d, ylim = c(0, max(yy))); par("usr")
#-- plot-direct-ylim-in-data
d <- data.frame(x = 1:6, y = c(3, 1, 4, 1, 5, 9)); y <- c(0, 100); plot(y ~ x, d, ylim = range(y)); par("usr")
#-- plot-formula-by-name
d <- data.frame(x = 1:6, y = c(3, 1, 4, 1, 5, 9)); plot(formula = y ~ x, data = d); par("usr")
#-- plot-formula-by-name-subset
d <- data.frame(x = 1:6, y = c(3, 1, 4, 1, 5, 9)); plot(formula = y ~ x, data = d, subset = x > 2); par("usr")
#-- plot-no-arguments
plot()
#-- plot-only-named
plot(main = "a")
#-- plot-y-only
plot(y = 1:3)
#-- plot-dots-in-function
x <- c(1, 3, 2); y <- c(4, 6, 9); h <- function(...) plot(...); h(x, y); par("usr")
#-- plot-do-call-values
do.call(plot, list(c(1, 3, 2), c(4, 6, 9))); par("usr")
#-- plot-pty-square
par(pty = "s"); plot(1:3); par("pin"); par("plt")
#-- legend-pty-square
par(pty = "s"); plot(1:3); r <- legend("top", "a", lty = 1); print(r$rect$w)
#-- pty-square-mfrow
par(pty = "s", mfrow = c(1, 2)); plot(1:3); par("pin"); par("plt")
#-- pty-square-oma
par(pty = "s", oma = c(1, 2, 3, 4)); plot(1:3); par("pin"); par("plt")
#-- axis-labels-without-at
plot(1:5); axis(1, labels = letters[1:5])
#-- axis-labels-false-without-at
plot(1:5); print(axis(1, labels = FALSE))
#-- legend-lwd-null
plot(1:3); print(legend("top", "a", pch = 1, lwd = NULL)$rect$w)
#-- legend-lty-zero-lwd
plot(1:3); print(legend("top", c("a", "b"), pch = 1, lty = 0, lwd = 2)$rect$w)
#-- ppoints-a-null
ppoints(5, a = NULL)
#-- boxplot-pars-label
d <- data.frame(y = 1:4, g = c("a", "b", "a", "b")); print(boxplot(y ~ g, d, pars = list(xlab = "X", main = "M"))$n)
#-- boxplot-col-null
print(boxplot(1:4, col = NULL)$n)
#-- plot-factor-horizontal
f <- factor(c("a", "b", "a", "b")); y <- c(1, 2, 3, 5); plot(f, y, horizontal = TRUE); par("usr")
#-- plot-formula-factor-horizontal
d <- data.frame(y = c(1, 2, 3, 5), g = factor(c("a", "b", "a", "b"))); plot(y ~ g, d, horizontal = TRUE); par("usr")
#-- matplot-pch-null
f <- function(m, pch = NULL) matplot(m, pch = pch); f(matrix(1:6, 3)); par("usr")
#-- legend-fill-na
plot(1:3); r <- legend("topright", c("aa", "bb", "cc"), fill = c(2, NA, 4)); print(r$rect$w)
#-- legend-text-na
plot(1:3); print(legend("top", "a", title = "T", text.col = NA, title.col = NA)$rect$w)
#-- layout-respect-zero
layout(matrix(1:2, 1), respect = 0)
#-- matplot-y-only
matplot(y = matrix(1:6, 3)); par("usr")
#-- hist-do-call-value
print(do.call(hist, list(c(1, 2, 3), plot = FALSE)))
#-- hist-do-call-integers
print(do.call(hist, list(1:3, plot = FALSE))$xname)
#-- hist-dots-in-function
v <- c(1, 2, 9); print((function(...) hist(..., plot = FALSE))(v)$xname)
