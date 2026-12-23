# Base graphics methods and quantile plots. Bare calls check invisibility, print() exposes the returned values.
#-- factor-bars
f <- factor(c("b", "a", "b", NA), levels = c("b", "a", "c"))
plot(f)
print(plot(f, col = "blue", main = "Counts"))
print(par("usr"))
#-- factor-horizontal
print(plot(ordered(c(1, 2, 2, 2)), horiz = TRUE, space = 0))
print(par("usr"))
#-- factor-zero
print(plot(factor(c(NA, NA), levels = c("a", "b"))))
print(par("usr"))
#-- factor-response
b <- plot(factor(c("b", "a", "b", "a")), 1:4)
print(b$stats)
print(b$names)
print(par("usr"))
#-- table-labels
t <- table(c("a", "c", "a", "b", "c", "a"))
plot(t)
v <- plot(t, col = "red", lwd = 2)
print(v)
print(typeof(v))
print(par("usr"))
#-- table-numeric-order
print(plot(table(c("10", "2", "10", "-4")), type = "l"))
print(par("usr"))
#-- table-limits
print(plot(table(c(5, 5, 5)), ylim = c(1, 6), xlab = "x", ylab = "count"))
print(par("usr"))
#-- formula-data
x <- 100:102
d <- data.frame(x = 1:3, y = c(7, 8, 5))
plot(y ~ x, data = d, col = "red", pch = 19)
print(plot(y ~ x, data = d, type = "l"))
print(par("usr"))
#-- formula-missing
d <- data.frame(x = c(100, 2, NA, 4), y = c(NA, 11, -20, 13))
plot(y ~ x, d)
print(par("usr"))
#-- formula-subset
x <- 20:23
d <- data.frame(x = 1:4, y = c(4, 1, 6, 20))
plot(y ~ x, data = d, subset = x < 4)
print(par("usr"))
#-- formula-boxes
d <- data.frame(g = factor(c("a", "b", "a", "b"), levels = c("b", "a", "c")), y = c(9, 4, 10, 8))
plot(y ~ g, data = d, col = "red")
print(plot(y ~ g, data = d))
print(par("usr"))
#-- formula-factor-call
d <- data.frame(g = c(10, 20, 20, 10), y = 1:4)
plot(y ~ factor(g), data = d, horizontal = TRUE)
print(par("usr"))
#-- formula-local
x <- 5:7
y <- 1:3
plot(y ~ x)
print(par("usr"))
#-- qqnorm-ranks
v <- c(4, 2, 2, 9, NA, 1)
qqnorm(v)
print(qqnorm(v, main = "Normal", pch = 19))
print(par("usr"))
#-- qqnorm-ppoints
print(qqnorm(1:10, plot.it = FALSE)$x)
print(qqnorm(1:11, plot.it = FALSE)$x)
print(qqnorm(7, plot.it = FALSE))
#-- qqnorm-swap
v <- c(z = 3L, y = NA, x = 2L, w = 2L)
a <- qqnorm(v, datax = TRUE, ylim = c(-2, 8))
print(a)
print(typeof(a$x))
print(par("usr"))
#-- qqnorm-no-plot
plot(1:3)
qqnorm(10:20, plot.it = FALSE)
print(qqnorm(c(1, NA, NaN, 3), plot.it = FALSE))
print(par("usr"))
#-- qqnorm-empty
qqnorm(c(NA, NA))
#-- qqline-draw
v <- c(3, 10, NA, 5, 8)
qqnorm(v)
qqline(v)
print(qqline(v, col = "red", lwd = 2, probs = c(0.1, 0.9), qtype = 8))
print(par("usr"))
#-- qqline-no-device
tryCatch({
  qqline(1:4)
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- qqline-vertical
tryCatch({
  qqnorm(rep(2, 5), datax = TRUE)
  qqline(rep(2, 5), datax = TRUE)
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- qqline-probs
plot(1:3)
qqline(1:3, probs = 0.5)
#-- qqplot-equal
x <- c(a = 4L, b = 1L, c = 3L)
y <- c(8L, 3L, 9L)
qqplot(x, y)
p <- qqplot(x, y, main = "Two samples", col = "blue")
print(p)
print(typeof(p$x))
print(par("usr"))
#-- qqplot-interpolate-x
p <- qqplot(6:1, c(9L, 6L, 4L, 2L))
print(p)
print(typeof(p$x))
print(typeof(p$y))
print(par("usr"))
#-- qqplot-interpolate-y
plot(1:2)
qqplot(1:3, 1:5, plot.it = FALSE)
print(qqplot(c(4, NA, 8, 1), c(5, NaN, 2, 7, 6), plot.it = FALSE))
print(qqplot(3, 7:4, plot.it = FALSE))
print(par("usr"))
#-- qqplot-empty
tryCatch({
  qqplot(numeric(), 1:3)
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- plotting-positions
print(ppoints(0))
print(ppoints(1))
print(ppoints(1:4))
print(ppoints(4, a = 0))
print(all(qnorm(ppoints(11)) == qqnorm(1:11, plot.it = FALSE)$x))
#-- qqline-swap
v <- c(3, 10, NA, 5, 8)
qqnorm(v, datax = TRUE)
qqline(v, datax = TRUE, distribution = qnorm, probs = c(0.1, 0.9), qtype = 8, lty = 2)
print(par("usr"))
#-- table-mixed
print(plot(table(c("A", "10", "20", "20")), type = "p"))
print(par("usr"))
#-- formula-subset-boxes
d <- data.frame(x = c(2, 5, 8), g = factor(c("a", "b", "b")), y = c(100, 8, 9))
plot(y ~ g, data = d, subset = x > 3)
print(par("usr"))
#-- qqnorm-infinite
tryCatch({
  qqnorm(c(1, Inf, 3))
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- formula-arguments-see-the-data
y <- c(100, 200, 300); d <- data.frame(x = 1:3, y = c(3, 1, 2))
plot(y ~ x, d, ylim = range(y)); print(par("usr"))
plot(y ~ x, d, main = {cat("main", y, "\n"); "a"}, ylab = {cat("ylab", y, "\n"); "b"})
f <- function() { y <- 7; plot(y ~ x, d, ylim = c(0, max(y)), subset = y < 3); print(par("usr")) }; f()
#-- formula-factor-empty-level
d <- data.frame(y = 1:4, g = factor(c("a", "a", "c", "c"), levels = c("a", "b", "c")))
plot(y ~ g, d); print(par("usr"))
