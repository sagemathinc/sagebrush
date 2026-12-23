# What a review of legend(), layout(), the plot() methods and the quantile plots found missing, as R 4.5.3 runs it: margins
# without room, layout()'s limits, arguments that are never read, labels given as NULL.
#-- boxplot-empty-list
tryCatch(boxplot(list()), error = function(e) cat("error:", conditionMessage(e), "\n"))
tryCatch(boxplot(list(), plot = FALSE), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- boxplot-undrawn-notch
print(boxplot(1:3, plot = FALSE, notch = NULL)$n)
#-- boxplot-undrawn-add
print(boxplot(1:3, plot = FALSE, add = NULL)$n)
#-- boxplot-undrawn-ann
print(boxplot(1:3, plot = FALSE, ann = NULL)$n)
#-- boxplot-undrawn-varwidth
print(boxplot(1:3, plot = FALSE, varwidth = NULL)$n)
#-- boxplot-undrawn-log
print(boxplot(1:3, plot = FALSE, log = NULL)$n)
#-- boxplot-undrawn-pars
print(boxplot(1:3, plot = FALSE, pars = c(ylim = 5))$n)
#-- boxplot-undrawn-horizontal
print(boxplot(1:3, plot = FALSE, horizontal = NULL)$n)
#-- boxplot-undrawn-log-y
print(boxplot(1:3, plot = FALSE, log = "y")$n)
#-- type-n-col-null
plot(1:3, type = "n", col = NULL); print(par("usr"))
points(1:3, type = "n", col = NULL); lines(1:3, type = "n", col = NULL)
#-- col-null
plot(1:3, col = NULL); print(par("usr"))
points(1:3, col = NULL); lines(1:3, col = NULL)
#-- axis-logical-labels
plot(1:3)
print(axis(3, at = 1:3, labels = rep(NA, 3)))
print(axis(3, at = 1:3, labels = c(TRUE, FALSE, NA)))
print(axis(3, at = 1:3, labels = c(FALSE, TRUE)))
print(axis(3, labels = NA))
print(axis(3, at = 1:3, labels = logical(0)))
#-- layout-zero-width
layout(matrix(1:2, 1), widths = c(1, 1e-18))
print(par("pin")); print(par("plt")); print(par("fig")); print(par("fin"))
#-- layout-zero-width-plots
layout(matrix(1:2, 1), widths = c(1, 1e-18))
plot(1:3); print(par("usr"))
tryCatch(plot(1:3), error = function(e) cat("error:", conditionMessage(e), "\n"))
print(par("mfg"))
#-- layout-limit-columns
tryCatch(layout(matrix(1:201, 1)), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- layout-limit-rows
tryCatch(layout(matrix(1:201, 201)), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- layout-limit-cells
tryCatch(layout(matrix(1:10200, 102)), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- layout-limit-rows-first
tryCatch(layout(matrix(rep(1, 201 * 201), 201)), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- layout-limit-reached
print(layout(matrix(1:200, 1))); print(layout(matrix(1:200, 200))); print(layout(matrix(1:10000, 100)))
#-- margins-layout
layout(matrix(1:2, 1), widths = c(1, 10))
tryCatch(plot(1:3), error = function(e) cat("error:", conditionMessage(e), "\n"))
tryCatch(plot(1:3), error = function(e) cat("error:", conditionMessage(e), "\n"))
print(par("mfg"))
#-- margins-layout-second
layout(matrix(1:2, 1), widths = c(10, 1))
plot(1:3); print(par("usr"))
tryCatch(plot(1:3), error = function(e) cat("error:", conditionMessage(e), "\n"))
print(par("mfg"))
#-- margins-mfrow-plot
par(mfrow = c(9, 1))
tryCatch(plot(1:3), error = function(e) cat("error:", conditionMessage(e), "\n"))
print(par("mfg"))
#-- margins-mfrow-barplot
par(mfrow = c(9, 1))
tryCatch(barplot(1:3), error = function(e) cat("error:", conditionMessage(e), "\n"))
print(par("mfg"))
#-- margins-mfrow-boxplot
par(mfrow = c(9, 1))
tryCatch(boxplot(1:3), error = function(e) cat("error:", conditionMessage(e), "\n"))
print(par("mfg"))
#-- margins-mfrow-hist
par(mfrow = c(9, 1))
tryCatch(hist(1:3), error = function(e) cat("error:", conditionMessage(e), "\n"))
print(par("mfg"))
#-- margins-mfrow-curve
par(mfrow = c(9, 1))
tryCatch(curve(sin, 0, 1), error = function(e) cat("error:", conditionMessage(e), "\n"))
print(par("mfg"))
#-- margins-mfrow-matplot
par(mfrow = c(9, 1))
tryCatch(matplot(1:3, type = "p"), error = function(e) cat("error:", conditionMessage(e), "\n"))
print(par("mfg"))
#-- margins-mfrow-colour
par(mfrow = c(9, 1))
tryCatch(plot(1:3, col = "nocol"), error = function(e) cat("error:", conditionMessage(e), "\n"))
print(par("mfg"))
#-- margins-mar
par(mar = c(20, 20, 20, 20))
tryCatch(plot(1:3), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- margins-oma
par(oma = c(20, 20, 20, 20))
tryCatch(plot(1:3), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- margins-just-fit
par(mai = c(1, 1, 6, 1)); plot(1:3); print(par("usr"))
#-- formula-subset-null
d <- data.frame(x = 1:3, y = 4:6, f = factor(c("a", "b", "a")))
plot(y ~ x, d, subset = NULL, xlim = c(0, 4), ylim = c(0, 4)); print(par("usr"))
tryCatch(suppressWarnings(plot(y ~ x, d, subset = NULL)), error = function(e) cat("error:", conditionMessage(e), "\n"))
tryCatch(suppressWarnings(plot(y ~ x, d, subset = integer(0))), error = function(e) cat("error:", conditionMessage(e), "\n"))
tryCatch(suppressWarnings(plot(y ~ x, d, subset = NULL, xlim = c(0, 4))), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- plot-nothing-finite
tryCatch(suppressWarnings(plot(NA_real_)), error = function(e) cat("error:", conditionMessage(e), "\n"))
tryCatch(suppressWarnings(plot(numeric(0))), error = function(e) cat("error:", conditionMessage(e), "\n"))
tryCatch(suppressWarnings(plot(c(NA, NA), c(1, 2))), error = function(e) cat("error:", conditionMessage(e), "\n"))
tryCatch(suppressWarnings(matplot(c(NA_real_, NA))), error = function(e) cat("error:", conditionMessage(e), "\n"))
plot(c(NA, 1), c(1, NA)); print(par("usr"))
plot(NA_real_, xlim = c(0, 1), ylim = c(0, 1)); print(par("usr"))
#-- factor-labels
d <- data.frame(x = 1:3, y = 4:6, f = factor(c("a", "b", "a")))
plot(d$f, 1:3, xlab = "Group"); plot(d$f, 1:3, ylab = NULL); plot(y ~ f, d, xlab = "Group", ylab = "Y"); print(par("usr"))
#-- formula-label-null
d <- data.frame(x = 1:3, y = 4:6, f = factor(c("a", "b", "a")))
plot(y ~ x, d, xlab = NULL); plot(y ~ x, d, ylab = NULL); print(par("usr"))
#-- legend-missing
plot(1:3)
tryCatch(legend("top", 1:3), error = function(e) cat("error:", conditionMessage(e), "\n"))
tryCatch(legend("top"), error = function(e) cat("error:", conditionMessage(e), "\n"))
tryCatch(legend(1, 2), error = function(e) cat("error:", conditionMessage(e), "\n"))
tryCatch(legend("top", 1:3, pch = 1), error = function(e) cat("error:", conditionMessage(e), "\n"))
tryCatch(legend("top", factor("a")), error = function(e) cat("error:", conditionMessage(e), "\n"))
print(legend("top", "a")$rect$w); print(legend(1, "a")$rect$w); print(legend("top", 1:3, "a")$rect$w)
#-- table-type-empty
tryCatch(print(plot(table(1:2), type = "")), error = function(e) cat("error:", conditionMessage(e), "\n"))
print(plot(table(1:2), type = "p"))
#-- unread-qqnorm
x <- 0
q <- qqnorm(1:3, plot.it = FALSE, main = { x <- 1; "H" }, xlab = { x <- 2; "a" }, ylim = { x <- 3; 1:2 }, col = { x <- 4; 1 }); print(x)
q <- qqnorm(1:3, plot.it = FALSE, datax = { x <- 5; FALSE }); print(x)
#-- unread-qqplot
x <- 0
q <- qqplot(1:3, 1:3, plot.it = FALSE, main = { x <- 1; "H" }, xlim = { x <- 2; 1:2 }, col = { x <- 3; 1 }); print(x)
q <- qqplot(1:3, 1:3, plot.it = FALSE, xlab = { x <- 5; "a" }); print(x)
#-- unread-matplot
x <- 0; plot(1:3)
matlines(1:3, main = { x <- 1; "H" }); matpoints(1:3, main = { x <- 2; "H" }, sub = { x <- 3; "S" }); print(x)
matplot(1:3, add = TRUE, main = { x <- 4; "H" }, cex.main = { x <- 5; 1 }); print(x)
matplot(1:3, add = TRUE, ylab = { x <- 6; "H" }); print(x)
matplot(1:3, main = { x <- 7; "H" }); print(x)
#-- unread-legend
x <- 0; plot(1:3)
r <- legend("top", legend = "a", plot = FALSE, bg = { x <- 1; "red" })
r <- legend("top", legend = "a", plot = FALSE, box.col = { x <- 2; "red" })
r <- legend("top", legend = "a", plot = FALSE, col = { x <- 3; "red" })
r <- legend("top", legend = "a", plot = FALSE, text.col = { x <- 4; 2 })
r <- legend("top", legend = "a", plot = FALSE, border = { x <- 5; 2 })
r <- legend("top", legend = "a", plot = FALSE, bty = { x <- 6; "o" })
r <- legend("top", legend = "a", plot = FALSE, xjust = { x <- 7; 0 })
r <- legend("top", legend = "a", plot = FALSE, yjust = { x <- 8; 0 })
r <- legend("top", legend = "a", plot = FALSE, y = { x <- 9; 1 })
r <- legend("top", legend = "a", plot = FALSE, pt.cex = { x <- 10; 2 })
r <- legend("top", legend = "a", plot = FALSE, pt.bg = { x <- 11; 2 })
print(x)
r <- legend("top", legend = "a", border = { x <- 20; 2 }, col = { x <- 21; 2 }, title.col = { x <- 22; 2 }); print(x)
r <- legend(1, 2, legend = "a", inset = { x <- 23; 0 }); print(x)
r <- legend("top", legend = "a", pch = 1, plot = FALSE, pt.cex = { x <- 24; 1 }); print(x)
r <- legend("top", legend = "a", bg = { x <- 25; "red" }); print(x)
r <- legend("top", legend = "a", plot = FALSE, x.intersp = { x <- 26; 1 }); print(x)
#-- wrapped-dots
a <- c(1, 2, 4); u <- 1:3
h <- function(...) qqplot(...); print(h(a, u, plot.it = FALSE)$y)
k <- function(...) legend("top", ...); plot(1:3); print(k(c("p", "q"), pch = 1)$rect$h)
m <- function(...) matplot(...); m(cbind(u, a), type = "l"); print(par("usr"))
do.call(matplot, list(u)); print(par("usr"))
print(do.call(ppoints, list(3, a = 0.5)))
#-- ppoints-name
print(ppoints(c(n = 1))); print(ppoints(c(n = 2))); print(ppoints(c(a = 1, b = 2)))
#-- ppoints-unread
print(ppoints(0, a = stop("unused"))); print(ppoints(-1, a = stop("unused")))
tryCatch(ppoints(2, a = stop("used")), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- ppoints-a
print(ppoints(3, a = 1)); print(ppoints(1, a = 1)); print(ppoints(3, a = 2)); print(ppoints(3, a = -1)); print(ppoints(5, a = 3))
#-- label-descending
for (v in list(4:1, 4:3, 2:-2, 1:4, c(4L, 2L), c(1L, 2L, 1L))) print(do.call(hist, list(v, plot = FALSE))$xname)
