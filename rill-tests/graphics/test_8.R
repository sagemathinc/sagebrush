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
#-- barplot-nothing
for (h in list(c(NA_real_, NA), NA, c(NaN, NaN), matrix(NA_real_, 2, 2))) {
  tryCatch(suppressWarnings(barplot(h, beside = TRUE)), error = function(e) cat("error:", conditionMessage(e), "\n"))
  tryCatch(suppressWarnings(barplot(h, beside = TRUE, horiz = TRUE)), error = function(e) cat("error:", conditionMessage(e), "\n"))
  print(par("usr"))
}
barplot(matrix(NA_real_, 2, 2)); print(par("usr")); barplot(c(0, NA)); print(par("usr"))
barplot(c(NA_real_, NA), ylim = c(0, 1)); print(par("usr"))
tryCatch(suppressWarnings(barplot(c(NA_real_, NA), xlim = c(NA, 1))), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- boxplot-nothing
tryCatch(suppressWarnings(boxplot(c(NA_real_, NA))), error = function(e) cat("error:", conditionMessage(e), "\n"))
tryCatch(suppressWarnings(boxplot(c(NA_real_, NA), horizontal = TRUE)), error = function(e) cat("error:", conditionMessage(e), "\n"))
print(par("usr")); print(boxplot(c(NA_real_, NA), ylim = c(0, 1))$n); print(boxplot(list(NA_real_, 1:3))$n)
#-- margins-zero-region
for (m in list(c(3.5, 0, 3.5, 0), c(1, 3.5, 1, 3.5), c(7, 0, 0, 0))) {
  par(mai = m); tryCatch(plot(1:3), error = function(e) cat("error:", conditionMessage(e), "\n")); print(par("pin"))
}
par(mai = c(0, 0, 0, 6.99)); plot(1:3); print(par("usr"))
#-- margins-zero-mfrow
par(mfrow = c(1, 2), mai = c(1, 1.75, 1, 1.75)); tryCatch(hist(1:3), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- margins-zero-outer
for (m in list(c(3.5, 0, 3.5, 0), c(4, 0, 4, 0), c(0, 3.5, 0, 3.5), c(0, 4, 0, 4), c(3.4, 0, 3.5, 0))) {
  par(omi = m); tryCatch(plot(1:3), error = function(e) cat("error:", conditionMessage(e), "\n"))
}
#-- state-after-no-room
say <- function(e) cat("error:", conditionMessage(e), "\n")
plot(1:3); par(mar = c(40, 1, 1, 1)); tryCatch(plot(4:6), error = say); print(par("usr"))
tryCatch(lines(1:3), error = say); tryCatch(points(1:3, type = "z"), error = say); tryCatch(points(1:3, col = "nocol"), error = say)
tryCatch(abline(h = 1), error = say); tryCatch(axis(9), error = say); tryCatch(text(1, 1, "a"), error = say); tryCatch(mtext("a"), error = say)
tryCatch(title("a"), error = say); tryCatch(box(), error = say); tryCatch(rect(1, 1, 2, 2), error = say); tryCatch(polygon(1:3, 1:3), error = say)
tryCatch(legend("top", "a", plot = FALSE), error = say); tryCatch(curve(sin, add = TRUE), error = say); tryCatch(matlines(1:3), error = say)
tryCatch(boxplot(1:3, add = TRUE), error = say); tryCatch(qqline(1:3), error = say); tryCatch(plot(1:3), error = say)
par(mar = c(1, 1, 1, 1)); tryCatch(lines(1:3), error = say); plot(1:3); lines(1:3); print(par("usr"))
par(mar = c(40, 1, 1, 1)); tryCatch(plot(1:3), error = say); invisible(dev.off()); tryCatch(lines(1:3), error = say)
#-- state-no-plot-yet
say <- function(e) cat("error:", conditionMessage(e), "\n")
par(mar = c(40, 1, 1, 1)); tryCatch(plot(1:3), error = say); tryCatch(plot(1:3), error = say)
tryCatch(lines(1:3), error = say); tryCatch(lines(1:3), error = say); tryCatch(plot(1:3), error = say); tryCatch(lines(1:3), error = say)
#-- state-errors-remembered
say <- function(e) cat("error:", conditionMessage(e), "\n")
noroom <- function() { par(mar = c(40, 1, 1, 1)); tryCatch(plot(1:3), error = say); invisible(dev.off()) }
plot(1:3); noroom()
plot(1:3); tryCatch(lines(1:3, col = "nocol"), error = say); noroom()
plot(1:3); tryCatch(axis(9), error = say); noroom()
plot(1:3); tryCatch(plot(1:3, xlim = c(NA, 1)), error = say); noroom()
plot(1:3); tryCatch(points(1:3, type = "z"), error = say); noroom()
plot(1:3); tryCatch(lines(1:3, 1:2), error = say); noroom()
plot(1:3); tryCatch(legend("top", character(0)), error = say); noroom()
#-- failed-window
say <- function(e) cat("error:", conditionMessage(e), "\n")
now <- function() { print(par("usr")); lines(1:3); par(mfrow = c(1, 1)); plot(1:3) }
plot(1:3)
tryCatch(plot(1:3, xlim = c(NA, 1)), error = say); now()
tryCatch(suppressWarnings(plot(numeric(0))), error = say); now()
tryCatch(hist(1:3, xlim = c(NA, 1)), error = say); now()
tryCatch(barplot(1:3, ylim = c(NA, 1)), error = say); now()
tryCatch(barplot(1:3, ylim = c(NA, 1), horiz = TRUE), error = say); now()
tryCatch(boxplot(1:3, ylim = c(NA, 1)), error = say); now()
tryCatch(matplot(1:3, ylim = c(NA, 1)), error = say); now()
tryCatch(curve(sin, ylim = c(NA, 1)), error = say); now()
tryCatch(plot(factor(1:3), ylim = c(NA, 1)), error = say); now()
tryCatch(barplot(1:3, names.arg = 1:2), error = say); now()
tryCatch(boxplot(1:3, at = 1:2), error = say); now()
#-- barplot-names
say <- function(e) cat("error:", conditionMessage(e), "\n")
barplot(1:3, names.arg = NA); barplot(1:3, names.arg = ""); barplot(1:3, names.arg = "a"); barplot(1:3, names.arg = c("a", NA, "c"))
for (n in list(character(0), c("a", "b"))) tryCatch(barplot(1:3, names.arg = n), error = say)
for (b in c(TRUE, FALSE)) tryCatch(barplot(matrix(1:4, 2), names.arg = NA, beside = b), error = say)
#-- axis-no-labels
plot(1:3)
print(axis(1, at = 1:3, labels = character(0))); print(axis(1, at = 1:3, labels = numeric(0))); print(axis(3, labels = character(0)))
print(axis(3, at = c(1, 3), labels = list()))
#-- unread-legend-more
Z <- function(n) stop(n); plot(1:3); say <- function(e) cat("error:", conditionMessage(e), "\n")
r <- legend("top", "a", bty = "n", bg = Z("bg"), box.col = Z("box")); r <- legend("top", "a", lty = 0, col = Z("col"))
r <- legend("top", c("a", "b"), lty = c(0, 0), col = Z("col")); r <- legend("top", "a", lty = NULL, col = Z("col"))
tryCatch(legend("top", "a", lty = "blank", col = Z("col")), error = say); tryCatch(legend("top", "a", lwd = NULL, col = Z("col")), error = say)
tryCatch(legend("top", "a", lty = 0, pch = 1, col = Z("col")), error = say)
#-- missing-legend-both
say <- function(e) cat("error:", conditionMessage(e), "\n")
tryCatch(legend(), error = say); tryCatch(legend(legend = "a"), error = say); tryCatch(legend(y = 1), error = say)
#-- order-of-evaluation
p <- function(n, v) { cat(n, ""); v }
matplot(main = p("main", "m"), add = p("add", FALSE), log = p("log", ""), ylim = p("ylim", 1:2), xlim = p("xlim", 1:2), ylab = p("ylab", "a"),
        xlab = p("xlab", "b"), bg = p("bg", 2), cex = p("cex", 1), col = p("col", 1), pch = p("pch", 1), lwd = p("lwd", 1), lty = p("lty", 1),
        type = p("type", "l"), y = p("y", 1:3), x = p("x", 1:3)); cat("\n")
q <- qqnorm(col = p("col", 1), datax = p("datax", FALSE), plot.it = p("plot.it", TRUE), ylab = p("ylab", "a"), xlab = p("xlab", "b"),
            ylim = p("ylim", 1:2), y = p("y", 1:3)); cat("\n")
q <- qqnorm(datax = p("datax", TRUE), plot.it = p("plot.it", TRUE), ylab = p("ylab", "a"), xlab = p("xlab", "b"), y = p("y", 1:3)); cat("\n")
tryCatch(qqnorm(datax = p("datax", FALSE), ylab = p("ylab", "a"), y = p("y", NA)), error = function(e) cat("error:", conditionMessage(e), "\n"))
q <- qqplot(col = p("col", 1), ylim = p("ylim", 1:2), xlim = p("xlim", 1:2), ylab = p("ylab", "a"), xlab = p("xlab", "b"),
            plot.it = p("plot.it", TRUE), y = p("y", 1:3), x = p("x", 1:3)); cat("\n")
l <- legend(inset = p("inset", 0), title = p("title", "t"), horiz = p("horiz", FALSE), ncol = p("ncol", 1), plot = p("plot", TRUE),
            merge = p("merge", TRUE), text.col = p("text.col", 1), text.width = p("text.width", 0.5), y.intersp = p("y.intersp", 1),
            x.intersp = p("x.intersp", 1), yjust = p("yjust", 1), xjust = p("xjust", 0), pt.bg = p("pt.bg", 1), pt.cex = p("pt.cex", 1),
            cex = p("cex", 1), box.col = p("box.col", 1), bg = p("bg", "white"), bty = p("bty", "o"), pch = p("pch", 1), lwd = p("lwd", 1),
            lty = p("lty", 1), border = p("border", 1), col = p("col", 1), fill = p("fill", 1), legend = p("legend", "a"), x = p("x", "top")); cat("\n")
#-- matplot-bg
for (g in list("a", "", c("red", "zz"), NA, "red", 1)) for (t in c("l", "b", "n"))
  tryCatch({ matplot(cbind(1:3, 3:1), type = t, bg = g); cat("ok\n") }, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- boxplot-formula-nothing
say <- function(e) cat("error:", conditionMessage(e), "\n")
d <- data.frame(y = c(NA_real_, NA_real_), g = c("a", "b")); f <- factor(c("a", "b"))
tryCatch(boxplot(y ~ g, d), error = say); tryCatch(boxplot(y ~ g, d, plot = FALSE), error = say); tryCatch(boxplot(y ~ g, d, ylim = c(0, 1)), error = say)
tryCatch(suppressWarnings(plot(f, c(NA_real_, NA))), error = say); d$y <- c(NA, 1); print(boxplot(y ~ g, d)$n)
#-- curve-failed
say <- function(e) cat("error:", conditionMessage(e), "\n")
plot(1:3); tryCatch(curve(sin, 0, 1, col = "nocol"), error = say); print(par("usr"))
plot(1:3); tryCatch(curve(sin, 0, 1, xlim = c(NA, 1)), error = say); print(par("usr"))
#-- legend-not-passed
say <- function(e) cat("error:", conditionMessage(e), "\n")
f <- function(d, p, w, t, k) { plot(d); print(legend("top", c("a", "b"), pch = p, lwd = w, lty = t, fill = k)$rect$w) }
f(1:3); f(1:3, 1); f(1:3, w = 2); f(1:3, t = 1); f(1:3, k = 2)
g <- function(q) f(1:3, q); g(); h <- function(...) f(1:3, ...); h(); h(1); d <- function(p = 1) print(legend("top", "a", pch = p)$rect$w); d(); d(2)
tryCatch((function(l) legend("top", l))(), error = say); tryCatch((function(l) legend("top", legend = l))(), error = say)
tryCatch((function(k) legend("top", "a", bg = k))(), error = say); tryCatch((function(k) legend("top", "a", pch = 1, col = k))(), error = say)
r <- (function(k) legend("top", "a", col = k, pt.bg = k, border = k))(); print(r$rect$w)
tryCatch((function(p) { q <- p; legend("top", "a", pch = q) })(), error = say)
#-- legend-order-point
p <- function(n, v) { cat(n, ""); v }; plot(1:3)
r <- legend(pch = p("pch", 1), cex = p("cex", 1), yjust = p("yjust", 1), xjust = p("xjust", 0), legend = p("legend", "a"), y = p("y", 2), x = p("x", 1)); cat("\n")
#-- boxplot-formula-missing-groups
stats <- function(b) print(c(b$n, b$names))
for (y in list(c(NA, 1, 2), c(NaN, 1, 2)))
  for (g in list(c("a", "b", "b"), factor(c("a", "b", "b")), c(1, 2, 2), c(TRUE, FALSE, FALSE), factor(c("a", "b", "b"), levels = c("z", "a", "b")), c("a", NA, "b"))) {
    d <- data.frame(y = y, g = g); stats(boxplot(y ~ g, d, plot = FALSE))
  }
d <- data.frame(y = c(NA, 1, 2), g = c("a", "b", "b"), f = factor(c("a", "b", "b")))
plot(y ~ f, d); print(par("usr")); plot(d$f, d$y); print(par("usr")); boxplot(y ~ g, d); print(par("usr")); boxplot(y ~ f, d); print(par("usr"))
stats(boxplot(y ~ g, d, subset = 2:3, plot = FALSE)); stats(boxplot(split(d$y, d$g), plot = FALSE))
d$y <- NA_real_; print(boxplot(y ~ f, d, plot = FALSE)$n)
#-- formula-one-variable
say <- function(e) cat("error:", conditionMessage(e), "\n")
x <- c(4, 5, 7); d <- data.frame(x = x); plot(x ~ x); print(par("usr")); plot(x ~ x, d, subset = 2:3); print(par("usr"))
plot(x ~ x, log = "y"); print(par("usr")); plot(x ~ x, xlab = NULL, ylab = NULL, ylim = c(0, 9)); print(par("usr"))
plot(x ~ factor(x)); print(par("usr")); x <- c(1, NA, 3); plot(x ~ x); print(par("usr"))
x <- c(NA_real_, NA); tryCatch(suppressWarnings(plot(x ~ x)), error = say)
tryCatch(suppressWarnings(plot(x ~ x, d, subset = NULL)), error = say)
