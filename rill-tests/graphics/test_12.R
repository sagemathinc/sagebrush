# boxplot()'s numbers: hinges, whiskers, notches and outliers for 1 to 9 values, ties, NA, Inf, other ranges and no value
# (R 4.5.3; ?boxplot.stats, ?fivenum).

#-- boxplot-numbers-1-to-9
x <- c(3, 1.5, 8, 2, 9.25, 4, 7, 30, -6); for (n in 1:9) { r <- boxplot(x[1:n], plot = FALSE); cat(n, r$stats, "|", r$conf, "|", r$n, "|", r$out, "\n") }
#-- boxplot-numbers-ties
for (x in list(c(1, 1, 1), c(1, 1, 2, 2), c(0, 5, 5, 5, 5, 9), rep(3, 7), c(1, 2, 2, 3, 3, 3, 10))) { r <- boxplot(x, plot = FALSE); cat(r$stats, "|", r$conf, "|", r$out, "\n") }
#-- boxplot-numbers-na
for (x in list(c(1, NA, 3, 4), c(NaN, 2, 5), c(NA_real_, NA))) { r <- boxplot(x, plot = FALSE); cat(r$stats, "|", r$conf, "|", r$n, "|", r$out, "\n") }
#-- boxplot-numbers-inf
for (x in list(c(1, 2, 3, Inf), c(-Inf, 1, 2, 3, 4), c(-Inf, 1, 2, Inf))) { r <- suppressWarnings(boxplot(x, plot = FALSE)); cat(r$stats, "|", r$conf, "|", r$n, "|", r$out, "\n") }
#-- boxplot-numbers-range
x <- c(1:9, 14, 30); for (k in c(0, 0.5, 1, 1.4, 1.5, 1.6, 4)) { r <- boxplot(x, range = k, plot = FALSE); cat(k, r$stats, "|", r$conf, "|", r$out, "\n") }
#-- boxplot-numbers-default-range
r <- boxplot(c(1:7, 11.9999, 12.0001), plot = FALSE); cat(r$stats, "|", r$out, "\n"); r <- boxplot(c(0, 2, 4, 9.99), c(0, 2, 4, 10.01), plot = FALSE); cat(r$stats, "|", r$out, "\n"); r <- boxplot(c(0, 2, 3, 4, 7), c(0, 2, 3, 4, 7.0001), plot = FALSE); cat(r$stats, "|", r$out, "\n")
#-- boxplot-numbers-empty
r <- boxplot(numeric(0), plot = FALSE); print(r); r <- boxplot(a = 1:3, b = numeric(0), plot = FALSE); print(r$stats); print(r$n)
#-- box-default-range
print(boxplot(c(1, 2, 3, 4, 7), plot = FALSE)$out); print(boxplot(c(1, 2, 3, 4, 7.0000001), plot = FALSE)$out, digits = 9)
#-- box-largest-integer
print(boxplot(1073741823L, plot = FALSE)$stats[3])
#-- box-largest-double
print(boxplot(2^1023 * (1 - 2^-53), plot = FALSE)$stats[3], digits = 15)

# The formula helpers of boxplot() and plot(): where the variables and arguments are looked up, the rows of subset =, the
# errors for variables that don't fit, and arguments that are left out (R 4.5.3; ?boxplot, ?plot.formula, ?plot.factor).

#-- boxplot-formula-data-vector
say <- function(e) cat("error:", conditionMessage(e), "\n"); y <- 1:2; g <- 1:2
tryCatch(boxplot(y ~ g, data = 1:3), error = say); tryCatch(boxplot(y ~ g, data = "a"), error = say); tryCatch(plot(y ~ g, data = FALSE), error = say)
#-- plot-formula-caller-subset
k <- 3; d <- data.frame(x = 1:6, y = 1:6); f <- function(fo) { k <- 1; plot(fo, data = d, subset = x > k); par("usr") }; f(y ~ x)
#-- plot-formula-assign-in-argument
d <- data.frame(x = 1:3, y = 4:6); plot(y ~ x, d, ylim = { y <- c(0, 1); c(0, 9) }, xlim = c(0, max(y))); par("usr")
#-- boxplot-formula-variable-kind
say <- function(e) cat("error:", conditionMessage(e), "\n"); y <- 1:3; l <- list(1, 2, 3); n <- NULL
tryCatch(boxplot(y ~ mean), error = say); tryCatch(boxplot(y ~ l), error = say); tryCatch(boxplot(y ~ sum), error = say); tryCatch(boxplot(y ~ n), error = say)
#-- formula-lengths-differ
say <- function(e) cat("error:", conditionMessage(e), "\n"); y <- 1:4; g <- 1:3
tryCatch(boxplot(y ~ g), error = say); tryCatch(plot(y ~ g), error = say)
#-- formula-lengths-differ-factor
say <- function(e) cat("error:", conditionMessage(e), "\n"); y <- 1:4; g <- 1:2; `a b` <- 1:3
tryCatch(plot(y ~ factor(g)), error = say); tryCatch(plot(y ~ factor(`a b`)), error = say)
#-- boxplot-subset-null
d <- data.frame(y = c(1, 2, 3, 50), g = c("a", "b", "a", "b")); boxplot(y ~ g, d, subset = NULL, plot = FALSE)$n
#-- boxplot-subset-list
d <- data.frame(y = c(1, 2, 3, 50), g = c("a", "b", "a", "b")); tryCatch(boxplot(y ~ g, d, subset = list(1)), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- boxplot-subset-complex
d <- data.frame(y = c(1, 2, 3, 50), g = c("a", "b", "a", "b")); tryCatch(boxplot(y ~ g, d, subset = 1i), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- boxplot-subset-mixed-signs
d <- data.frame(y = c(1, 2, 3, 50), g = c("a", "b", "a", "b")); tryCatch(boxplot(y ~ g, d, subset = c(-1, 2)), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- boxplot-subset-rows
d <- data.frame(y = c(1, 2, 4, 8), f = factor(c("b", "a", "b", "a")))
for (s in list(c(TRUE, FALSE), c(0, 1.9, 2.9), -1, c(1, NA, 9, 3), c(1, 1, 3), d$f, rep(1:4, 3), integer(0))) { b <- boxplot(y ~ f, d, subset = s, plot = FALSE); cat(b$n, "|", b$stats[3, ], "\n") }
#-- plot-subset-missing-rows
y <- c(4, 5, 7); suppressWarnings(plot(y ~ y, subset = c(1, NA, 9, 2))); par("usr")
#-- plot-subset-other-arguments
y <- c(3, 7, 8); x <- 1:3; d <- data.frame(x = x, y = y); plot(y ~ x, d, ylim = c(0, 10), subset = 1); par("usr")
plot(y ~ x, ylim = c(0, 10), subset = 1); par("usr"); plot(y ~ x, list(x = x, y = y), ylim = c(0, 10), subset = 1); par("usr")
plot(y ~ x, d[1:2, ], ylim = c(0, 10), subset = c(1, 1)); par("usr")
#-- boxplot-formula-outlier-names
d <- list(y = c(p = 1, q = 2, r = 3, s = 2, t = 50), g = rep("a", 5)); boxplot(y ~ g, d, plot = FALSE)$out
#-- boxplot-formula-group-nan
d <- list(y = 1:3, g = c(NaN, 1, NA)); b <- boxplot(y ~ g, d, plot = FALSE); print(b$n); print(b$names)
#-- boxplot-argument-order
d <- data.frame(y = c(1, 2, 3, 50), g = c("a", "b", "a", "b")); boxplot(y ~ g, main = {cat("main "); "m"}, ylab = {cat("ylab "); "b"}, xlab = {cat("xlab "); "a"}, subset = {cat("subset "); 1:4}, data = d)$n
#-- plot-argument-order
d <- data.frame(x = 1:3, y = 4:6); plot(y ~ x, subset = {cat("subset "); 1:3}, ylab = {cat("ylab "); "b"}, main = {cat("main "); "m"}, data = d)
#-- points-x-first
plot(1:3); points(col = {cat("col "); 2}, x = {cat("x "); 1:3}, 3:1); lines(col = {cat("col "); 2}, x = {cat("x "); 1:3}, 3:1); text(col = {cat("col "); 2}, x = {cat("x "); 1:3}, 3:1)
#-- boxplot-formula-given-as-x
d <- data.frame(y = c(1, 2, 3, 50), g = c("a", "b", "a", "b")); tryCatch(boxplot(x = y ~ g, data = d), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- boxplot-formula-incorrect
say <- function(e) cat("error:", conditionMessage(e), "\n"); d <- data.frame(y = c(1, 2, 3, 50), g = c("a", "b", "a", "b"))
tryCatch(boxplot(y ~ g, f = 3, data = d), error = say); tryCatch(boxplot(foo = y ~ g, data = d), error = say)
#-- boxplot-formula-by-name-beside-x
boxplot(formula = y ~ g, 4:6, plot = FALSE)$stats[3]
#-- boxplot-formula-beside-another
y <- 1:4; g <- c("a", "a", "b", "b"); f <- function(fo) { y <- 9:6; boxplot(fo, main = u ~ v, plot = FALSE)$stats[3, ] }; f(y ~ g)
#-- boxplot-pars-null
boxplot(1:3, 4:6, pars = NULL); par("usr")
#-- boxplot-pars-null-given
boxplot(1:3, ylim = NULL, pars = list(ylim = c(0, 10))); par("usr")
#-- plot-factor-lengths
tryCatch(plot(factor(c("a", "b")), 1:4), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- plot-factor-legend-text
plot(factor(c("a", "b")), 1:2, legend.text = "q")$n
#-- plot-subset-not-given
f <- function(d, keep) plot(mpg ~ hp, data = d, subset = keep); f(mtcars); par("usr")
f <- function(d, keep) plot(mpg ~ factor(cyl), data = d, subset = keep); f(mtcars); par("usr")
f <- function(d, keep) plot(Sepal.Length ~ Species, data = d, subset = keep); f(iris); par("usr")
#-- plot-subset-default-not-given
d <- data.frame(x = 1:4, y = c(1, 2, 3, 50)); f <- function(d, keep) plot(y ~ x, d, subset = keep); g <- function(d, k) f(d, k); g(d); par("usr")
f <- function(d, a, b = a, c = b) plot(y ~ x, d, subset = c); f(d); par("usr"); f <- function(d, ...) plot(y ~ x, d, subset = ..1); f(d); par("usr")
f <- function(d, x) plot(y ~ x, d, subset = x); f(d); par("usr"); f <- function(d, keep = 1:2) plot(y ~ x, d, subset = keep); f(d); par("usr")
#-- plot-subset-not-given-stops
say <- function(e) cat("error:", conditionMessage(e), "\n"); d <- data.frame(x = 1:4, y = c(1, 2, 3, 50), g = c("a", "b"))
f <- function(d, keep) plot(y ~ x, d, subset = (keep)); tryCatch(f(d), error = say); f <- function(d, keep) plot(y ~ x, d, subset = keep > 1); tryCatch(f(d), error = say)
f <- function(d, keep) boxplot(y ~ g, d, subset = keep); tryCatch(f(d), error = say); f <- function(keep) plot(factor(1:2), 1:2, subset = keep); tryCatch(f(), error = say)
f <- function(d, keep) sapply(1, function(i) plot(y ~ x, d, subset = keep)); tryCatch(f(d), error = say)
#-- plot-callback-subset-in-with
d <- data.frame(x = 1:4, y = c(1, 2, 3, 50), k = 4:1); e <- data.frame(k = c(0, 5, 5, 5)); r <- with(e, lapply(list(y ~ x), plot, data = d, subset = k > 1)); par("usr")
#-- colour-number-string
say <- function(e) cat("error:", conditionMessage(e), "\n"); boxplot(1:4, col = "2", border = "03"); par("usr")
tryCatch(boxplot(1:4, col = "-1"), error = say); tryCatch(boxplot(1:4, col = " 2"), error = say)
#-- boxplot-formula-error-header
f <- function(d) boxplot(y ~ g, d, subset = nosuch > 1); f(data.frame(y = 1:4, g = c("a", "b")))
#-- plot-formula-error-header
f <- function(d) plot(nosuch ~ x, d); f(data.frame(x = 1:4))
#-- plot-subset-default-names-itself
x <- 1:4; y <- c(1, 2, 3, 50); f <- function(k = k) plot(y ~ x, subset = k); f(); par("usr"); f(1:2); par("usr")
f <- function(k = j, j = k) plot(y ~ x, subset = k); f(); par("usr"); f(j = 1:2); par("usr"); f <- function(k = j, j = i, i = k) plot(y ~ x, subset = k); f(); par("usr")
#-- plot-subset-default-passed-on
x <- 1:4; y <- c(1, 2, 3, 50); f <- function(k) plot(y ~ x, subset = k); g <- function(j = j) f(j); g(); par("usr"); g <- function(j = i, i) f(j); g(); par("usr"); g(i = 1:2); par("usr")
g <- function(...) f(...); h <- function(j = j) g(j); h(); par("usr"); h(1:2); par("usr"); g <- function(...) plot(y ~ x, subset = ..1); h(); par("usr"); h(1:2); par("usr")
#-- plot-subset-default-stops
say <- function(e) cat("error:", conditionMessage(e), "\n"); x <- 1:4; y <- c(1, 2, 3, 50); g <- c("a", "b", "a", "b")
f <- function(k = (k)) plot(y ~ x, subset = k); tryCatch(f(), error = say); f <- function(k = k) plot(y ~ x, subset = (k)); tryCatch(f(), error = say)
f <- function(k = k) boxplot(y ~ g, subset = k); tryCatch(f(), error = say); f <- function(k = j, j = k) boxplot(y ~ g, subset = k); tryCatch(f(), error = say)
f <- function(k = k) { h <- function() plot(y ~ x, subset = k); h() }; tryCatch(f(), error = say)
#-- plot-subset-outer-dots
say <- function(e) cat("error:", conditionMessage(e), "\n"); x <- 1:4; y <- c(1, 2, 3, 50)
f <- function(...) { g <- function() plot(y ~ x, subset = ..1); g() }; f(1:2); par("usr"); tryCatch(f(), error = say)
