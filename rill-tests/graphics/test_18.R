# When plot(), curve(), matplot(), hist(), barplot(), legend() and axis() read each argument and which error comes first, calls
# without their first argument or with one their caller left out, limits with an NA, curve() by way of ..., axis() at dates, and errors in do.call() (R 4.5.3).

#-- plot-order-all
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(plot(lwd = m("lwd", 1), sub = m("sub", "s"), font.main = m("font.main", 2), ylim = m("ylim", c(0, 6)), main = m("main", "m"), cex = m("cex", 1), col.main = m("col.main", 1), y = m("y", 1:3), xlim = m("xlim", c(0, 6)), col = m("col", 1), type = m("type", "p"), pch = m("pch", 1), ylab = m("ylab", "y"), log = m("log", ""), xlab = m("xlab", "x"), x = m("x", 1:3)))
u(curve(lwd = m("lwd", 1), sub = m("sub", "s"), font.main = m("font.main", 2), ylim = m("ylim", c(0, 6)), main = m("main", "m"), col.main = m("col.main", 1), xlim = m("xlim", c(0, 6)), col = m("col", 1), type = m("type", "l"), ylab = m("ylab", "y"), xlab = m("xlab", "x"), add = m("add", FALSE), n = m("n", 5), sin))
#-- plot-first-error
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(plot(1:3, type = "z", xlim = c(1, NA)))
u(plot(1:3, y = 1:4, log = stop("log")))
u(plot(1:3, log = "q", cex.main = 0))
u(plot(1:3, ylim = 1:3, log = "q"))
u(plot(1:3, col = "bad", type = "z"))
u(plot(1:3, main = stop("main"), col = "bad"))
u(plot(1:3, log = "x", xlim = c(-1, 1), ylim = c(NA, 1)))
u(plot(1:3, log = "xy", col.main = "bad"))
u(curve(sin, col = "bad", main = stop("main")))
u(curve(sin, cex.main = 0, type = "z"))
u(curve(sin, ylab = stop("ylab"), n = NA))
#-- limits-integer-na
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(plot(1:3, xlim = c(NA_integer_, 1L)))
u(plot(1:3, xlim = c(1L, NA)))
u(plot(1:3, ylim = c(NA_integer_, NA_integer_)))
u(plot(1:3, xlim = c(NA, 1)))
u(plot(1:3, xlim = c(NA, 1), ylim = c(NA_integer_, 1L)))
u(hist(1:3, xlim = c(NA_integer_, 1L), ylim = c(NA, 1)))
u(barplot(1:3, ylim = c(1L, NA)))
u(matplot(1:3, ylim = c(1L, NA)))
#-- failed-device
f <- function(e) { tryCatch(e, error = function(e) cat(conditionMessage(e), "")); par(mfrow = c(6, 1)); tryCatch(plot(1), error = function(e) cat("|", conditionMessage(e), "\n")); graphics.off() }
f(plot(1:3, log = "q")); f(plot(1:3, cex.main = 0)); f(plot(1:3, cex.main = c(1, 2))); f(plot(1:3, font.main = 0)); f(plot(1:3, xlim = c(NA_integer_, 1L))); f(plot(1:3, type = "z")); f(plot(1:3, y = 1:4)); f(plot(1:3))
f(hist(1:3, cex.main = c(1, 2))); f(barplot(1:3, cex.main = 0)); f(matplot(1:3, log = "q")); f({ plot(1:2); box(bty = "zz") })
#-- own-method-classed
plot.numeric <- function(x, ...) cat("mine")
plot(I(1:3)); print(par("usr"))
#-- first-argument-missing
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(hist(col = stop("first")))
u(hist(breaks = m("breaks", 3), plot = stop("plot")))
u(hist())
u(barplot(width = m("width", 1), plot = m("plot", TRUE), names.arg = m("names.arg", 1), axisnames = m("axisnames", TRUE), col = m("col", 1), space = m("space", 1)))
u(barplot(col = m("col", 1), width = stop("width"), names.arg = stop("names")))
u(barplot(inside = m("inside", 1)))
u(barplot(plot = stop("plot"), inside = stop("inside")))
u(plot(main = m("main", "a"), y = stop("y")))
u(plot(main = m("main", "a"), log = stop("log")))
u(lines(col = stop("col")))
u(lines(col = m("col", 1), type = m("type", "l"), y = m("y", 1)))
u(points(col = m("col", 1), type = "z", y = m("y", 1)))
u(text(labels = m("labels", "a"), y = m("y", 1)))
u(curve(from = stop("from")))
#-- curve-ends
for (r in list(c(0, 3), c(0, 1), c(1, 10), c(0, 9), c(0, 31), c(1, 100), c(-7, -2), c(1.5, 9.25), c(0.1, 0.7), c(1990, 2020), c(0, 5))) { plot(r, 1:2); v <- curve(x + 0, n = 3, add = TRUE); cat(is.integer(v$x), sprintf("%.17g", v$x), "\n") }
plot(0:3, 0:3); suppressWarnings(cat(curve(1/x, n = 4, add = NULL)$y[1], "\n")); plot(0:3, 0:3); suppressWarnings(cat(curve(1/x, n = 4, add = 1)$y[1], "\n")); plot(0:3, 0:3); v <- curve(x^2, n = 4, add = TRUE); print(v$x); print(is.integer(v$x))
#-- curve-add-reads
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u({ plot(1:3); curve(sin, add = TRUE, main = m("main", "m"), cex.main = m("cex.main", 1), sub = m("sub", "s"), ylim = m("ylim", 1:3), type = m("type", "l"), col = m("col", 1), lwd = m("lwd", 1), xlab = m("xlab", "x"), xlim = m("xlim", 1:2), pch = m("pch", 1), cex = m("cex", 1)) })
u({ plot(1:3); curve(sin, add = TRUE, pch = m("pch", 1), cex = m("cex", 1), cex.main = 0) })
u({ plot(1:3); curve(sin, add = TRUE, font.main = 0, type = "z") })
u({ plot(1:3); curve(sin, add = TRUE, col.main = "bad", sub = stop("sub")) })
#-- curve-through-dots
f <- function(...) curve(..., n = 3)
v <- f(x^2, 0, 2); print(v$y); v <- f(expr = sin, 0, 2); print(v$y)
a <- 3; f <- function(...) { a <- 5; curve(..., n = 3) }; v <- f(x * a, 0, 2); print(v$y)
f <- function(...) { g <- function(...) curve(..., n = 3); g(...) }; v <- f(x^2, 0, 2); print(v$y)
f <- function(...) curve(from = 0, to = 2, n = 3, ...); v <- f(x^2); print(v$y)
f <- function(...) curve(...); cat(tryCatch(f(5, 0, 2), error = function(e) conditionMessage(e)), "\n"); cat(tryCatch(f(), error = function(e) conditionMessage(e)), "\n")
#-- curve-through-argument
f <- function(e, ...) curve(e, ...); cat(tryCatch(f(x^2, 0, 2), error = function(e) conditionMessage(e)), "\n")
v <- f(sin, 0, 2, n = 3); print(v$y)
#-- marks-order
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(points(2, 2, bg = m("bg", 1), pch = m("pch", 1), cex = m("cex", 1), col = m("col", 1), lwd = m("lwd", 1), lty = m("lty", 1)))
u(lines(2, 2, bg = m("bg", 1), lty = m("lty", 1), pch = m("pch", 1), cex = m("cex", 1), col = m("col", 1), lwd = m("lwd", 1)))
u(points(2, 2, bg = m("bg", 1))); u(points(2, 2, bg = stop("bg"), col = "bad")); u(points(2, 2, lwd = stop("lwd"), bg = stop("bg")))
#-- matplot-order
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(matplot(cex.main = m("cex.main", 1), sub = m("sub", "s"), main = m("main", "m"), verbose = m("verbose", FALSE), add = m("add", FALSE), cex = m("cex", 1), bg = m("bg", NA), col = m("col", 1), lend = m("lend", 0), lwd = m("lwd", 1), lty = m("lty", 1), ylim = m("ylim", c(0, 6)), xlim = m("xlim", c(0, 6)), ylab = m("ylab", "y"), xlab = m("xlab", "x"), log = m("log", ""), pch = m("pch", 1), type = m("type", "p"), y = m("y", 1:3), x = m("x", 1:3)))
f <- function(...) { tryCatch(matplot(1:3, ...), error = function(e) cat(conditionMessage(e), "")); r <- tryCatch(dev.off(), error = function(e) "no device"); cat("|", r, "\n") }
f(add = stop("add")); f(col = stop("col")); f(lwd = stop("lwd")); f(cex = stop("cex")); f(lty = stop("lty")); f(type = stop("type")); f(ylim = stop("ylim"))
#-- matplot-first-error
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(matplot(1:3, 1:4, add = stop("add")))
u(matplot(1:3, 1:4, type = stop("type")))
u(matplot(1:3, 1:4, xlim = stop("xlim"), col = stop("col")))
u(matplot(1:2, matrix(1:6, 3), xlab = m("xlab", "s"), type = m("type", "p")))
u(matplot(1:3, 1:4, log = stop("log")))
u(matplot(1:3, log = "q"))
u(matplot(1:3, log = "q", type = "z"))
u(matplot(1:3, type = "z", col = "bad"))
u(matplot(1:3, type = "z", main = stop("main")))
u(matplot(1:3, log = "xy", col.main = "bad"))
#-- matplot-add-type
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(matplot(1:3, add = TRUE, type = "z"))
u(matplot(1:3, add = TRUE, col = "bad"))
u(matplot(1:3, add = TRUE, main = stop("main")))
u(matplot(1:3, add = NULL, type = "z"))
u(matlines(1:3, type = "z"))
u(matpoints(1:3, col = "bad"))
u({ plot(1:3); matplot(1:3, add = TRUE, type = "z", col = "bad") })
u({ plot(1:3); matplot(1:3, add = TRUE, main = stop("main"), col = "bad") })
#-- hist-order
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
h <- c(1, 2, 2, 5)
u(hist(ylab = m("ylab", "y"), xlab = m("xlab", "x"), main = m("main", "m"), ylim = m("ylim", c(0, 6)), xlim = m("xlim", c(0, 6)), warn.unused = m("warn.unused", TRUE), nclass = m("nclass", NULL), labels = m("labels", FALSE), plot = m("plot", TRUE), axes = m("axes", TRUE), border = m("border", 1), col = m("col", 2), angle = m("angle", 45), density = m("density", NULL), fuzz = m("fuzz", 1e-7), right = m("right", TRUE), include.lowest = m("include.lowest", TRUE), probability = m("probability", FALSE), freq = m("freq", TRUE), breaks = m("breaks", 4), x = m("x", h)))
u(hist(h, right = m("right", TRUE), include.lowest = m("include.lowest", TRUE), probability = m("probability", FALSE), freq = m("freq", TRUE), breaks = m("breaks", 0:5), fuzz = m("fuzz", 1e-7)))
u(hist(h, nclass = m("nclass", NULL), include.lowest = m("include.lowest", TRUE), freq = m("freq", TRUE)))
#-- hist-first-error
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(hist(1:3, freq = table(1:3), main = stop("main")))
u(hist(1:3, freq = TRUE, probability = TRUE, right = stop("right")))
u(hist(1:3, breaks = -1, freq = stop("freq")))
u(hist(1:3, breaks = 0:2, axes = stop("axes")))
u(hist(1:3, breaks = 0:2, plot = stop("plot")))
u(hist(1:3, breaks = -1, include.lowest = NA))
u(hist(1:3, breaks = 3, include.lowest = NA, freq = stop("freq")))
u(hist(1:3, breaks = 0:3, include.lowest = stop("lowest"), right = NA))
u(hist(1:3, breaks = 3, right = c(TRUE, FALSE), plot = stop("plot")))
u(hist(numeric(0), right = stop("right")))
u(hist(1:3, main = stop("main"), font.main = 0))
u(hist(1:3, col = stop("col"), col.lab = "bad"))
u(hist(1:3, axes = NA, col = stop("col")))
u(hist(1:3, main = stop("main"), axes = stop("axes"), warn.unused = stop("unused")))
u(hist(1:3, col = "bad", labels = stop("labels")))
u(hist(1:3, plot = NA, ylim = stop("ylim")))
u(hist(c(1, Inf), ylab = m("ylab", "s"), freq = NA))
u(hist(rep(1, 4), probability = logical(0), mai = m("mai", c(1, 1, 1, 1))))
#-- hist-freq-lengths
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(hist(1:3, freq = table(1:2), probability = 2:4, plot = FALSE))
u(hist(1:3, freq = table(1:2), probability = table(1:3), plot = FALSE))
u(hist(1:3, freq = c(1, 2), probability = 3:5, plot = FALSE))
u(hist(1:3, freq = c(1, 2), probability = c(1, 4, 5), plot = FALSE))
u(hist(1:3, freq = table(1), probability = 2:4, plot = FALSE))
u(hist(1:3, freq = table(1:2), probability = 2:5, plot = FALSE))
u(hist(1:3, freq = table(1:3), probability = c(7, 8), plot = FALSE))
u(hist(1:3, freq = table(1:2), probability = table(1:2), plot = FALSE))
u(hist(1:3, freq = table(1:2), probability = 2, plot = FALSE))
u(hist(1:3, freq = 1:2, probability = 3:6, plot = FALSE))
#-- hist-unused-all
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(hist(1:3, plot = FALSE, density = stop("a"), angle = stop("a"), axes = stop("a"), labels = stop("a"), ylim = stop("a"), sub = stop("a"), cex.main = stop("a"), warn.unused = m("warn.unused", TRUE)))
u(hist(1:3, plot = FALSE, col = 2, warn.unused = FALSE))
u(hist(1:3, plot = FALSE, col = 2, warn.unused = NA))
u(hist(1:3, plot = FALSE, nclass = stop("nclass"), breaks = m("breaks", 3)))
u(hist(1:3, plot = FALSE, foo = 2, freq = stop("freq")))
#-- hist-many-breaks
h <- hist(c(1, 2), breaks = 1e6); cat(sum(h$counts), which(h$counts > 0), length(h$breaks), par("usr"), "\n")
h <- hist(c(1, 1.5, 1.5000001, 2, 2), breaks = 1e4, col = 2:3); cat(sum(h$counts), which(h$counts > 0), length(h$breaks), par("usr"), "\n")
#-- barplot-order
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
b <- c(a = 1, b = 2, c = 3)
u(barplot(ylab = m("ylab", "y"), xlab = m("xlab", "x"), main = m("main", "m"), ylim = m("ylim", c(0, 6)), xlim = m("xlim", c(0, 6)), args.legend = m("args.legend", NULL), axis.lty = m("axis.lty", 0), cex.names = m("cex.names", 1), cex.axis = m("cex.axis", 1), legend.text = m("legend.text", NULL), names.arg = m("names.arg", 1:3), ann = m("ann", TRUE), add = m("add", FALSE), offset = m("offset", 0), plot = m("plot", TRUE), inside = m("inside", TRUE), axisnames = m("axisnames", TRUE), axes = m("axes", TRUE), log = m("log", ""), xpd = m("xpd", TRUE), border = m("border", 1), col = m("col", 2), angle = m("angle", 45), density = m("density", NULL), horiz = m("horiz", FALSE), beside = m("beside", FALSE), space = m("space", 0.2), width = m("width", 1), height = m("height", 1:3)))
u(barplot(b, plot = FALSE, ylab = m("ylab", "y"), ylim = m("ylim", c(0, 6)), xlim = m("xlim", c(0, 6)), legend.text = m("legend.text", NULL), names.arg = m("names.arg", 1:3), add = m("add", FALSE), offset = m("offset", 0), inside = m("inside", TRUE), axisnames = m("axisnames", TRUE), axes = m("axes", TRUE), log = m("log", ""), xpd = m("xpd", TRUE), border = m("border", 1), col = m("col", 2), horiz = m("horiz", FALSE), space = m("space", 0.2), width = m("width", 1)))
u(barplot(matrix(1:4, 2), beside = m("beside", TRUE), space = m("space", c(0, 1)), col = m("col", 1:2), offset = m("offset", 0))); u(barplot(matrix(1:4, 2), beside = m("beside", TRUE), width = m("width", 1), col = m("col", 1:2)))
#-- barplot-first-error
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(barplot(1:3, names.arg = 1:2, axes = stop("axes")))
u(barplot(1:3, add = TRUE, axes = stop("axes")))
u(barplot(1:3, add = TRUE, main = stop("main"), ann = TRUE))
u(barplot(1:3, add = TRUE, border = stop("border"), density = stop("density")))
u(barplot(1:3, space = table(1:2), main = stop("main")))
u(barplot(1:3, col = "bad", main = stop("main")))
u(barplot(c(1, 2), col = -1, main = m("main", "s")))
u(barplot(1:3, col = "bad", cex.main = 0))
u(barplot(1:3, names.arg = 1:2, col = "bad"))
u(barplot(NULL, plot = NA, inside = TRUE))
u(barplot(NULL, plot = NA, names.arg = m("names.arg", 1)))
u(barplot(1:3, plot = NA, names.arg = m("names.arg", 1:3), ylim = stop("ylim")))
u(barplot(1:3, plot = NA, names.arg = m("names.arg", 1:3), ylim = m("ylim", 1:3)))
u(barplot("a", offset = stop("offset"), horiz = stop("horiz")))
u(barplot(1:3, horiz = NA, ylim = stop("ylim")))
u(barplot(1:3, xpd = stop("xpd"), add = stop("add")))
#-- barplot-flags
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(barplot(1:3, axes = FALSE, cex.axis = stop("axis")))
u(barplot(1:3, ann = FALSE, sub = stop("sub"), main = stop("main")))
u(barplot(1:3, axisnames = FALSE, names.arg = 1:3, cex.names = stop("names")))
u(barplot(1:3, axisnames = FALSE, names.arg = stop("names.arg")))
u(barplot(1:3, ann = NA, main = m("main", "m")))
u(barplot(1:3, ann = 0, main = m("main", "m"), axes = m("axes", 0)))
u(barplot(1:3, axes = NULL))
u(barplot(1:3, axes = c(TRUE, FALSE)))
u(barplot(1:3, axes = "a"))
u(barplot(1:3, add = NULL, main = m("main", "m"), xpd = m("xpd", TRUE)))
u(barplot(1:3, add = NA, main = m("main", "m")))
u(barplot(1:3, axisnames = NA, horiz = m("horiz", FALSE)))
u(barplot(1:3, axisnames = NA, names.arg = m("names.arg", 1:3), horiz = m("horiz", FALSE), border = m("border", 1), ann = m("ann", TRUE)))
u(barplot(1:3, inside = stop("inside")))
u(barplot(1:3, inside = stop("inside"), col = stop("col")))
#-- barplot-beside-kinds
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(barplot(matrix(1:4, 2), beside = NA, axisnames = stop("axisnames")))
u(barplot(matrix(1:4, 2), beside = NA, space = 0.2, axisnames = m("axisnames", TRUE), offset = stop("offset")))
u(barplot(matrix(1:4, 2), beside = c(TRUE, FALSE), space = 0.2))
u(barplot(matrix(1:4, 2), beside = c(TRUE, FALSE)))
u(barplot(matrix(1:4, 2), beside = NULL, space = 0.2))
u(barplot(matrix(1:4, 2), beside = "a", space = 0.2))
u(barplot(1:3, beside = NA))
#-- barplot-space-table-warned
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(barplot(1:3, space = table(1:2)))
u(barplot(1:4, space = table(1:2)))
u(barplot(1:3, space = table(1:2), plot = FALSE))
#-- barplot-add-order
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u({ plot(1:9); barplot(1:3, add = TRUE, names.arg = 1:2, cex.names = stop("cex.names"), cex.main = stop("cex.main")) })
u({ plot(1:9); barplot(1:3, add = TRUE, names.arg = 1:3, cex.names = m("cex.names", 1), cex.main = m("cex.main", 1), col.main = m("col.main", "bad"), axis.lty = m("axis.lty", 0), ann = m("ann", TRUE), main = m("main", "m")) })
u({ plot(1:9); barplot(1:3, add = TRUE, cex.names = m("cex.names", 1), cex.main = m("cex.main", 1), col.main = m("col.main", "bad"), ann = m("ann", TRUE), main = m("main", "m"), axes = m("axes", TRUE)) })
u({ plot(1:9); barplot(1:3, add = TRUE, main = m("main", "m"), axes = m("axes", TRUE), cex.main = 0) })
#-- legend-order
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(legend("top", "a", y.intersp = stop("y.intersp"), text.width = m("text.width", NULL)))
plot(1:9)
u(legend(seg.len = m("seg.len", 2), title.adj = m("title.adj", 0.5), title.col = m("title.col", 1), text.font = m("text.font", NULL), text.col = m("text.col", 1), text.width = m("text.width", NULL), y.intersp = m("y.intersp", 1), x.intersp = m("x.intersp", 1), pt.cex = m("pt.cex", 1), pt.bg = m("pt.bg", NA), inset = m("inset", 0), title = m("title", "t"), horiz = m("horiz", FALSE), ncol = m("ncol", 1), plot = m("plot", TRUE), trace = m("trace", FALSE), merge = m("merge", TRUE), adj = m("adj", c(0, 0.5)), yjust = m("yjust", 1), xjust = m("xjust", 0), cex = m("cex", 1), box.col = m("box.col", 1), bg = m("bg", 0), bty = m("bty", "o"), angle = m("angle", 45), density = m("density", NULL), pch = m("pch", 1), lwd = m("lwd", 1), lty = m("lty", 1), border = m("border", 1), col = m("col", 1), fill = m("fill", 2), legend = m("legend", "a"), y = m("y", NULL), x = m("x", "top")))
u(legend(2, 2, "a", border = stop("border"), angle = m("angle", 45), yjust = m("yjust", 1), xjust = m("xjust", 0), inset = m("inset", 0), bg = m("bg", 1), bty = m("bty", "n")))
#-- legend-first-error
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u({ plot(1:3); legend("top", "a", bg = c("red", "bad"), box.col = stop("box")) })
u({ plot(1:3); legend("top", "a", bg = c("red", "bad"), box.lwd = stop("box.lwd")) })
u({ plot(1:3); legend("top", "a", fill = "bad", border = stop("edge")) })
u({ plot(1:3); legend("top", "a", fill = "bad", col = stop("col"), lty = 1) })
u({ plot(1:3); legend("top", "a", title.col = stop("title.col"), border = stop("border")) })
u({ plot(1:3); legend("top", "a", plot = NA, bty = m("bty", "n"), fill = m("fill", 1)) })
u({ plot(1:3); legend("top", "a", plot = NA, bty = m("bty", "o"), bg = m("bg", 1)) })
u({ plot(1:3); legend("top", "a", horiz = NA, ncol = stop("ncol")) })
u({ plot(1:3); legend("top", "a", text.width = -1, y.intersp = stop("y.intersp")) })
u({ plot(1:3); legend("top", "a", xpd = stop("xpd"), title = stop("title")) })
u({ plot(1:3); legend("top", character(0), xpd = m("xpd", TRUE), cex = stop("cex")) })
#-- legend-no-columns
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u({ plot(1:3); legend("top", "a", ncol = 0) })
u({ plot(1:3); legend("top", "a", ncol = 0, y.intersp = stop("y.intersp")) })
u({ plot(1:3); legend("top", "a", ncol = 0, title.cex = stop("title.cex")) })
u({ plot(1:3); legend("top", "a", ncol = 0, horiz = TRUE) })
#-- legend-line-colours
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u({ plot(1:9); legend("top", c("a", "b"), lty = c(0, 1), pch = m("pch", 1), col = c("bad", "red"), pt.bg = m("pt.bg", 1)) })
u({ plot(1:9); legend("top", c("a", "b"), lty = c(1, 0), pch = m("pch", 1), col = c("bad", "red"), pt.bg = m("pt.bg", 1)) })
u({ plot(1:9); legend("top", c("a", "b"), lty = 1, lwd = c(NA, 1), pch = m("pch", 1), col = c("bad", "red"), pt.bg = m("pt.bg", 1)) })
#-- legend-density-null
plot(1:9); w <- function(...) legend("top", "a", ...)$rect$w
cat(w(), w(density = NULL), w(fill = 2), w(fill = NULL), w(angle = 3), w(density = NULL, plot = FALSE), "\n")
cat(tryCatch(w(density = NULL, border = "bad"), error = function(e) conditionMessage(e)), "\n")
#-- axis-value-classed
d <- as.Date("2024-01-01") + 0:4; plot(19723:19727, 1:5)
v <- axis(3, at = d, labels = c("a", "b", "c", "d", "e")); print(class(v)); print(v)
v <- axis(3, at = rev(d), labels = format(rev(d), "%d")); print(v); print(axis(3, at = d))
plot(1:3); v <- axis(3, at = summary(1:3)); print(class(v)); print(v)
v <- axis(3, at = I(c(3, NA, 1)), labels = c("c", "n", "a")); print(class(v)); cat(v, "\n")
v <- axis(3, at = as.difftime(1:2, units = "days")); print(v)
#-- do-call-colours
z <- function(e) { r <- tryCatch({ e; "done" }, error = function(e) conditionMessage(e)); cat(r, "\n") }
z(do.call(barplot, list(c(1, 2), col = "nocolour"))); z(do.call(hist, list(1:3, col = ""))); z(do.call(hist, list(1:3, col = 1e10))); z(do.call(barplot, list(c(1, 2), col = 1e10))); z(do.call(hist, list(1:3, border = "bad"))); z(do.call(barplot, list(1:2, border = "bad")))
plot(1:3); z(do.call(rect, list(1, 1, 2, 2, col = "bad"))); z(do.call(segments, list(1, 1, 2, 2, col = "bad"))); z(do.call(axis, list(1, col = "bad"))); z(do.call(box, list(col = "bad"))); z(do.call(polygon, list(1:3, 3:1, border = "bad"))); z(do.call(text, list(1, 1, "a", col = "bad"))); z(do.call(mtext, list("a", col = "bad"))); z(do.call(arrows, list(1, 1, 2, 2, col = "bad")))
r <- try(do.call(hist, list(1:3, col = "")), silent = TRUE); print(class(r))
#-- axis-order
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(axis(at = m("at", 1:2), labels = m("labels", TRUE), side = m("side", 1))); plot(1:3)
u(axis(gap.axis = m("gap.axis", NA), padj = m("padj", NA), hadj = m("hadj", NA), col.ticks = m("col.ticks", NULL), lwd.ticks = m("lwd.ticks", 1), lwd = m("lwd", 1), lty = m("lty", "solid"), font = m("font", NA), outer = m("outer", FALSE), pos = m("pos", NA), line = m("line", NA), tick = m("tick", TRUE), labels = m("labels", c("a", "b")), at = m("at", 1:2), side = m("side", 1), col = m("col", NULL)))
u(axis(hadj = m("hadj", NA), side = m("side", 7), col = m("col", "bad")))
#-- axis-first-error
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(axis()); u(axis(at = 1, side = stop("side"))); plot(1:3)
u(axis(hadj = stop("hadj"), side = stop("side"))); u(axis(1, tick = stop("tick"), col = stop("col")))
u(axis(at = m("at", 1), col = m("col", 1))); u(axis(1, las = stop("las"), at = stop("at"))); u(axis(1, las = stop("las"), at = stop("at"), col = 2))
u(axis(1, at = NaN, labels = c("a", "b"), col = "bad")); u(axis(7, col = "bad")); u(axis(1, labels = c("a", "b"), padj = stop("padj")))
u(axis(1, at = 1:3, labels = c("a", "b"))); u(axis(1, at = NaN))
#-- legend-not-given
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
plot(1:3)
f <- function(xpd) legend("top", "a", pch = 1, xpd = xpd); v <- f(); print(v$rect$w)
f <- function(density) legend("top", "a", pch = 1, density = density); v <- f(); print(v$rect$w)
f <- function(k, density) legend("top", "a", fill = k, density = density); v <- f(); print(v$rect$w)
f <- function(density) legend("top", "a", fill = 2, density = density); u(f())
#-- matplot-not-given
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
f <- function(x, y) matplot(x, y); u(f(1:3)); u(f(y = c(1, 5))); u(f()); g <- function(a, b) f(a, b); u(g(4:9))
f <- function(x, y = z, z) matplot(x, y); u(f(1:4))
f <- function(x, y) matlines(x, y); u(f(1:3)); f <- function(x, y) matpoints(x, y); u(f(1:3)); u(f())
f <- function(x, y) qqnorm(x, y); u(f(c(1, 2, 4))); f <- function(k) qqnorm(c(1, 2, 4), ylim = k); u(f())
#-- hist-not-given
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
f <- function(k) hist(1:3, add = k); u(f()); f <- function(k) hist(1:3, ann = k); u(f()); f <- function(k) hist(1:3, lty = k); u(f())
f <- function(k) hist(1:3, density = 20, col = k, labels = stop("labels")); u(f())
#-- hist-add-ann-lty
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(hist(1:3, lty = m("lty", 1), ann = m("ann", TRUE), add = m("add", FALSE), ylim = m("ylim", 0:1), xlim = m("xlim", 0:1), main = m("main", "m"), axes = m("axes", TRUE), density = m("density", NULL), col = m("col", 2), border = m("border", 1), labels = m("labels", FALSE), xlab = m("xlab", "x"), ylab = m("ylab", "y")))
plot(1:3); u(hist(1:3, add = stop("add"), ylim = stop("ylim"))); u(hist(1:3, lty = stop("lty"), col = stop("col")))
u(hist(1:3, ann = stop("ann"), xlim = 1)); u(hist(1:3, ann = stop("ann"), main = stop("main"))); u(hist(1:3, lty = stop("lty"), col = "bad"))
u(hist(1:3, add = NA)); u(hist(1:3, add = "TRUE")); u(hist(1:3, ann = NA)); u(hist(1:3, ann = "a"))
#-- hist-name-lines
v <- hist({ a <- c(1, 2, 4); a }, plot = FALSE); print(v$xname); cat(v$xname, "\n")
v <- hist({ 1:3 }); cat(v$xname, "\n")
#-- legend-styles-order
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
plot(1:3); s <- function(n) stop(n)
u(legend("top", "a", pch = 1, text.font = s("text.font"), xpd = s("xpd"))); u(legend("top", "a", lty = s("lty"), title.font = s("title.font"), title.cex = s("title.cex")))
u(legend("top", "a", lty = s("lty"), title.font = s("title.font"))); u(legend("top", "a", pch = 1, box.lwd = s("box.lwd"), box.lty = s("box.lty")))
u(legend("top", "a", fill = 1, border = s("border"), angle = s("angle"), density = 10)); u(legend("top", "a", fill = 1, border = s("border"), angle = s("angle")))
#-- bars-limits-colours-order
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
u(hist(1:3, xlim = 1, cex.main = 0)); u(barplot(1:3, ylim = 1:3, cex.main = 0)); u(barplot(1:3, border = "worse", col = "bad"))
graphics.off(); u(barplot(1:3, add = TRUE, density = stop("density"), border = stop("border"))); u(barplot(1:3, add = TRUE, border = stop("border"))); u(barplot(1:3, add = TRUE))
u(matplot(1:3, lend = "round"))
#-- axis-value-tables
plot(1:3); print(axis(3, at = table(c(1, 1, 2)))); print(unclass(axis(3, at = structure(c(2, 1), class = "zz")))); print(axis(3, at = structure(2:1, foo = "zz")))
#-- curve-add-marks-first
m <- function(n, v) { cat(n, ""); v }
u <- function(e) { w <- character(0); r <- tryCatch(withCallingHandlers({ e; "done" }, warning = function(k) { w <<- c(w, conditionMessage(k)); invokeRestart("muffleWarning") }), error = function(e) conditionMessage(e)); cat("|", r, "|", w, "|", par("usr"), par("xlog"), par("ylog"), "\n") }
plot(1:3); u(curve(sin, add = TRUE, font.main = 0, col = "bad")); u(curve(sin, add = TRUE, cex.main = 0, col = "bad")); u(curve(sin, add = TRUE, font.main = 0))
