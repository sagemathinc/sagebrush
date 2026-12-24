# Which plot's window the arguments of plot(), hist() and barplot() see, the window left by a logarithmic axis that
# failed, ppoints() of one position, labels made of values, and axis() beside reversed bars (R 4.5.3).

#-- failed-log-window
plot(1:3); try(plot(1:3, xlim = c(NA, 3), log = "x"), silent = TRUE); print(par("xlog")); print(par("usr"))
u <- function(e) { r <- tryCatch({ e; "done" }, error = function(e) conditionMessage(e)); cat(r, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
f <- function(...) { plot(1:3); u(plot(1:3, ...)) }
f(xlim = c(NA, 3), log = "y"); f(ylim = c(NA, 3), log = "x"); f(ylim = c(NA, 3), log = "y"); f(xlim = c(NA, 3), log = "xy"); f(ylim = c(1, NA), log = "yx"); f(xlim = c(NA, 3))
#-- failed-log-window-order
u <- function(e) { r <- tryCatch({ e; "done" }, error = function(e) conditionMessage(e)); cat(r, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
f <- function(...) { plot(1:3); u(plot(1:3, ...)) }
f(xlim = c(-1, 3), log = "x"); f(ylim = c(-1, 3), log = "xy"); f(xlim = c(-1, 3), ylim = c(NA, 3), log = "xy"); f(xlim = 1:3, log = "x"); f(ylim = 1:3, log = "y"); f(xlim = c("a", "b"), log = "x")
f(log = "z"); f(col.main = "nocolour", log = "x"); f(cex.main = -1, log = "xy"); f(cex.main = stop("m"), log = "x"); f(xlim = stop("m"), log = "x"); f(type = "z", log = "x")
#-- failed-log-window-before
u <- function(e) { r <- tryCatch({ e; "done" }, error = function(e) conditionMessage(e)); cat(r, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
bad <- function() u(plot(1:3, xlim = c(NA, 3), log = "xy"))
bad(); r <- dev.off(); plot(1:3, log = "x"); bad(); plot(1:9); bad(); par(mfrow = c(2, 1)); bad(); plot(2:9, log = "y"); bad(); r <- dev.off(); bad(); plot(1:3); u(NULL)
#-- failed-log-window-usr
plot(2:9, log = "xy"); par(usr = c(0, 1, 0, 2)); r <- tryCatch(plot(1:3, xlim = c(NA, 3), log = "xy"), error = function(e) cat(conditionMessage(e), "\n")); print(par("usr"))
#-- failed-log-window-matplot
u <- function(e) { r <- tryCatch({ e; "done" }, error = function(e) conditionMessage(e)); cat(r, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(matplot(1:3, xlim = c(NA, 3), log = "x")); u(matplot(1:3, xlim = 1:3, log = "x")); u(matplot(1:3, cex.main = -1, log = "x")); x <- 1:3; y <- 1:3; u(plot(y ~ x, ylim = c(NA, 3), log = "y"))
#-- plot-usr-in-arguments
r <- function(n, v) { cat("[", n, par("usr"), "] "); v }
new <- function() { cat("\n"); plot(c(10, 20), c(100, 200)) }
new(); plot(1:3, main = r("main", "m"), type = r("type", "p"), col.main = r("col.main", 1), sub = r("sub", "s"), xlim = r("xlim", c(0, 4)), xlab = r("xlab", "x"), col = r("col", 1))
new(); matplot(1:3, main = r("main", "m"), type = r("type", "p"), cex.main = r("cex.main", 1), xlim = r("xlim", c(0, 4)), col = r("col", 1))
new(); curve(sin, 0, 1, main = r("main", "m"), type = r("type", "l"), col = r("col", 1), ylab = r("ylab", "y"))
new(); plot(table(c(1, 2, 2)), main = r("main", "m"), cex.main = r("cex.main", 1), col = r("col", 1), ylab = r("ylab", "y"))
new(); x <- 1:3; y <- 1:3; plot(y ~ x, main = r("main", "m"), col = r("col", 1))
new(); plot(data.frame(x, y), main = r("main", "m")); new(); z <- qqnorm(c(1, 2, 4), main = r("main", "m"), col = r("col", 1)); cat("\n")
#-- hist-usr-in-arguments
r <- function(n, v) { cat("[", n, par("usr"), "] "); v }
plot(c(10, 20), c(100, 200)); hist(c(1, 2, 2, 5), main = r("main", "m"), xlab = r("xlab", "x"), ylab = r("ylab", "y"), col = r("col", 2), border = r("border", 1), xlim = r("xlim", c(0, 6)), ylim = r("ylim", c(0, 3)), breaks = r("breaks", 3)); cat("\n")
hist(1:3, main = r("main", "m")); hist(1:3, main = paste(par("usr")), xlab = "x"); print(par("usr"))
#-- hist-stops-window
u <- function(e) { plot(1:3); r <- tryCatch({ e; "done" }, error = function(e) conditionMessage(e)); cat(r, "|", par("usr"), "\n") }
h <- c(1, 2, 2, 5); u(hist(h, ylim = stop("m"))); u(hist(h, xlim = stop("m"))); u(hist(h, main = stop("m"))); u(hist(h, ylab = stop("m"))); u(hist(h, col = stop("m"))); u(hist(h, border = "nocolour")); u(hist(h, xlim = c(NA, 1), main = stop("m"))); u(hist(h, xlim = 1:3)); u(hist(h, freq = NA, main = stop("m"))); u(hist(h, breaks = 0:3, main = stop("m"))); u(hist(h, axes = stop("m"))); u(hist(h, las = stop("m")))
#-- barplot-usr-in-arguments
r <- function(n, v) { cat("[", n, par("usr"), "] "); v }
plot(c(10, 20), c(100, 200)); barplot(1:3, main = r("main", "m"), xlab = r("xlab", "x"), ylab = r("ylab", "y"), border = r("border", 1), col = r("col", 2), names.arg = r("names.arg", 1:3), ylim = r("ylim", c(0, 4)), space = r("space", 0.2)); cat("\n")
barplot(c(a = 1, b = 2), horiz = TRUE, main = r("main", "m")); barplot(matrix(1:4, 2), beside = TRUE, main = r("main", "m")); barplot(1:3, main = paste(par("usr"))[1]); print(par("usr"))
#-- barplot-stops-window
u <- function(e) { plot(1:3); r <- tryCatch({ e; "done" }, error = function(e) conditionMessage(e)); cat(r, "|", par("usr"), "\n") }
b <- c(a = 1, b = 2); u(barplot(b, ylim = stop("m"))); u(barplot(b, las = stop("m"))); u(barplot(b, border = stop("m"))); u(barplot(b, main = stop("m"))); u(barplot(b, cex.names = stop("m"))); u(barplot(b, axes = stop("m"))); u(barplot(b, xpd = stop("m")))
u(barplot(b, col = "nocolour", main = stop("m"))); u(barplot(b, col = "nocolour", border = stop("m"))); u(barplot(1:3, names.arg = 1:2, main = stop("m"))); u(barplot(1:3, names.arg = 1:2, border = stop("m"))); u(barplot(b, xlim = 1:3, main = stop("m"))); u(barplot(b, xlim = c(NA, 1), main = stop("m"))); u(barplot(1:3, width = NA, xlim = c(0, 3), names.arg = 1:3, main = stop("m")))
#-- table-abline-no-colour
print(plot(table(1:3), col = NULL)); print(par("usr")); plot(1:3, type = "n"); print(abline(h = 2, col = NULL)); print(abline(1, 1, col = character(0))); abline(v = 2, col = NA); abline(h = 1:3, v = 2, col = NULL); tryCatch(abline(NA, 1, col = NULL), error = function(e) cat(conditionMessage(e), "\n"))
#-- ppoints-shown
ppoints(n <- 3)
ppoints(3, a = b <- 0.4)
ppoints(invisible(3))
ppoints(n <- 0)
x <- ppoints(m <- 2); print(m)
#-- ppoints-named-offset
print(names(ppoints(1, a = c(k = 0.5)))); ppoints(c(n = 1), a = c(k = 0.5)); ppoints(c(n = 1)); ppoints(c(n = 1), 0.3); ppoints(3, a = c(k = 0.5)); ppoints(0, a = c(k = 0.5)); ppoints(1L, a = c(k = 0))
#-- plot-value-labels
x <- c(1, NA, 4); y <- 1:3; plot(y ~ x, xlab = NULL); print(par("usr"))
d <- data.frame(x = 3:1, y = 1:3); plot(y ~ x, d, subset = NULL, xlab = NULL, ylab = NULL, xlim = c(0, 4), ylim = c(0, 4)); print(par("usr")); do.call(plot, list(c(1, NA, 4), 1:3)); print(par("usr"))
#-- names-of-an-array
print(barplot(1:3, names.arg = array(c("p", "q", "r")))); print(barplot(1:4, names.arg = matrix(1:4, 2))); r <- tryCatch(barplot(1:3, names.arg = array(1:2)), error = function(e) cat(conditionMessage(e), "\n"))
#-- axis-reversed-bars
b <- barplot(1:3, ylim = c(4, 0)); print(axis(4)); print(axis(2)); for (l in list(c(3, -1), c(3.7, -0.2), c(100, 0), c(10, 1), c(0.5, -0.5), c(7, 3), c(0.3, 0))) { barplot(1:3, ylim = l); print(axis(4)) }
barplot(1:3, xlim = c(4, 0)); print(axis(1)); barplot(1:3, horiz = TRUE, xlim = c(4, 0)); print(axis(3)); print(axis(2))
#-- plot-device-closed-in-argument
off <- function(v) { cat("off "); dev.off(); v }
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { r <- tryCatch({ e; "done" }, error = function(e) conditionMessage(e)); cat("|", r, "|", par("usr"), par("xlog"), "\n"); graphics.off() }
u(plot(1:3, main = off("a"), sub = m("sub", "s"))); u(plot(1:3, main = m("main", "a"), sub = off("s"))); u(plot(1:3, type = off("p"), pch = m("pch", 1), col = m("col", 1), main = m("main", "a"))); u(plot(1:3, type = off("n"), col = m("col", 1), main = m("main", "a"))); u(plot(1:3, type = off("z")))
u(plot(1:3, col = off(1), cex = m("cex", 1), lwd = m("lwd", 1), main = m("main", "a"))); u(plot(1:3, col = off("nocolour"))); u(plot(1:3, col = off(NULL), main = m("main", "a"))); u(plot(1:3, main = off("a"), log = "x")); u(plot(1:3, cex.main = off(1), xlim = 1:3)); u(plot(1:3, xlim = off(c(0, 5))))
u(plot(table(c(1, 2, 2)), main = off("a"))); u(curve(sin, 0, 1, main = off("a"))); u(qqnorm(1:3, main = off("a"))); u(matplot(matrix(1:6, 3), main = off("a"), sub = m("sub", "s"))); plot(1:3); u(matplot(1:3, col = off(1)))
#-- bars-device-closed-in-argument
off <- function(v) { cat("off "); dev.off(); v }
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { r <- tryCatch({ e; "done" }, error = function(e) conditionMessage(e)); cat("|", r, "|", par("usr"), "\n"); graphics.off() }
b <- c(a = 1, b = 2); u(barplot(b, main = off("a"), xlab = m("xlab", "x"), ylab = m("ylab", "y"))); u(barplot(b, ylab = off("y"), main = m("main", "a"))); u(barplot(b, border = off(1), main = m("main", "a"))); u(barplot(b, col = off(1))); u(barplot(1:2, names.arg = off(c("p", "q")), main = m("main", "a")))
h <- c(1, 2, 2, 5); u(hist(h, main = off("a"), xlab = m("xlab", "x"), ylab = m("ylab", "y"), col = m("col", 1))); u(hist(h, col = off(1), border = m("border", 1))); u(hist(h, border = off(1))); plot(1:3); u(hist(h, ylim = off(c(0, 3))))
#-- plot-after-failed-inner-plot
void <- function(v) { par(mar = rep(60, 4)); try(plot(1), silent = TRUE); v }
r <- tryCatch(plot(1:3, main = void("a")), error = function(e) cat(conditionMessage(e), "\n")); print(par("usr"))
#-- hist-density-angle
u <- function(e) { r <- tryCatch({ e; "done" }, error = function(e) conditionMessage(e)); cat(r, "\n") }
h <- c(1, 2, 2, 5); u(hist(h, angle = stop("angle"), col = stop("col"))); u(hist(h, density = 10, angle = stop("angle"), col = stop("col"), border = stop("border"))); u(hist(h, density = 10, col = stop("col"), border = stop("border"))); u(hist(h, col = stop("col"), border = stop("border"))); u(hist(h, density = stop("density"), angle = stop("angle"), axes = stop("axes"))); u(hist(h, density = stop("density"), angle = stop("angle"))); u(hist(h, labels = stop("labels"), border = stop("border")))
#-- barplot-axes-order
u <- function(e) { r <- tryCatch({ e; "done" }, error = function(e) conditionMessage(e)); cat(r, "\n") }
u(barplot(1:3, cex.axis = stop("cex.axis"), axes = stop("axes"))); u(barplot(1:3, cex.axis = stop("cex.axis"), axes = stop("axes"), ylab = stop("ylab"))); u(barplot(1:3, cex.axis = stop("cex.axis")))
#-- qqnorm-order
u <- function(e) { r <- tryCatch({ e; "done" }, error = function(e) conditionMessage(e)); cat(r, "\n") }
m <- function(n, v) { cat(n, ""); v }
u(qqnorm(c(1, 5, 3), xlim = stop("xl"), ylim = stop("yl"))); u(qqnorm(c(1, 5, 3), ylim = stop("yl"), log = stop("log"))); u(qqnorm(c(1, 5, 3), datax = TRUE, ylim = stop("yl"), log = stop("log")))
u(qqnorm(c(1, 5, 3), ylab = m("ylab", "y"), xlab = m("xlab", "x"), ylim = m("ylim", c(0, 6)), xlim = m("xlim", c(-2, 2)), log = m("log", ""), main = m("main", "a"), type = m("type", "p")))
u(qqnorm(c(1, 5, 3), datax = TRUE, ylab = m("ylab", "y"), xlab = m("xlab", "x"), ylim = m("ylim", c(0, 6)), log = m("log", ""), main = m("main", "a"), type = m("type", "p")))
#-- axis-value-attributes
b <- barplot(1:3); print(axis(1, at = b)); print(axis(1, at = b, labels = c("a", "b", "c"))); b <- barplot(matrix(1:4, 2), beside = TRUE); print(axis(1, at = b))
plot(1:10); print(axis(1, at = matrix(c(6, 2, 4, 8), 2))); print(axis(1, at = c(a = 6, b = 2, c = 4))); print(axis(1, at = matrix(c(2, NA, 6, 8), 2))); print(axis(1, at = c(a = NA, b = 2))); print(axis(1, at = matrix(c(2, 4), 1, dimnames = list("r", c("p", "q"))))); print(axis(1, at = c(a = 3L))); print(axis(1, at = c(a = 1)[0])); print(axis(1, at = c(3, 1)))
#-- plot-device-closed-uncaught
plot(1:3, main = { dev.off(); "outer" })
#-- margins-past-largest-double
for (k in c(1e307, 1e308)) { graphics.off(); par(mex = k); r <- tryCatch(plot(1:3), error = function(e) cat(conditionMessage(e), "\n")); graphics.off(); par(mfrow = c(2, 2)); par(mex = k); r <- tryCatch(plot(1:3), error = function(e) cat(conditionMessage(e), "\n")) }
