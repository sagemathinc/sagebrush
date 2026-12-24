# curve(): which expressions it takes, its limits, n and add, and the values it returns (R 4.5.3; ?curve).

#-- curve-expression-without-x
v <- function(x) { r <- tryCatch(x, error = function(e) paste("error:", conditionMessage(e))); if (is.list(r)) cat(typeof(r$x), format(r$x), "|", typeof(r$y), format(r$y)) else cat(r); cat(" |", format(par("usr")), "\n") }
v(curve(x(2), n = 2))
v(curve((x)(2), n = 2))
v(curve(5, n = 2))
v(curve("sin", n = 2))
v(curve(NULL, n = 2))
v(curve(function(a = x) 2, n = 2))
v(curve(x(x), n = 2))
v(curve(x(2) + x, n = 2))
v(curve((x), n = 2))
v(curve(x(2), add = stop("no"), n = stop("no")))
#-- curve-add-kinds
v <- function(x) { r <- tryCatch(x, error = function(e) paste("error:", conditionMessage(e))); if (is.list(r)) cat(typeof(r$x), format(r$x), "|", typeof(r$y), format(r$y)) else cat(r); cat(" |", format(par("usr")), "\n") }
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = NULL, n = 3))
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = 1, n = 3))
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = 0, n = 3))
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = "TRUE", n = 3))
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = c(TRUE, FALSE), n = 3))
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = list(TRUE), n = 3))
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = logical(0), n = 3))
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = NA, n = 3))
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = c(a = TRUE), n = 3))
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = c(a = FALSE), n = 3))
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = TRUE, n = 3))
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = FALSE, n = 3))
#-- curve-add-no-device
v <- function(x) { r <- tryCatch(x, error = function(e) paste("error:", conditionMessage(e))); if (is.list(r)) cat(typeof(r$x), format(r$x), "|", typeof(r$y), format(r$y)) else cat(r); cat(" |", format(par("usr")), "\n") }
v(suppressWarnings(curve(x + 1, add = NA, n = 3)))
#-- curve-device-without-plot
v <- function(x) { r <- tryCatch(x, error = function(e) paste("error:", conditionMessage(e))); if (is.list(r)) cat(typeof(r$x), format(r$x), "|", typeof(r$y), format(r$y)) else cat(r); cat(" |", format(par("usr")), "\n") }
invisible(par("mar")); v(curve(x + 1, add = TRUE, n = 3)); v(curve(x + 1, add = TRUE, n = 3, type = "z")); v(curve(x + 1, add = TRUE, n = 3, col = "nocol"))
par(usr = c(2, 5, 1, 3)); v(curve(x + 1, add = NA, n = 3))
#-- curve-limits-bad
v <- function(x) { r <- tryCatch(x, error = function(e) paste("error:", conditionMessage(e))); if (is.list(r)) cat(typeof(r$x), format(r$x), "|", typeof(r$y), format(r$y)) else cat(r); cat(" |", format(par("usr")), "\n") }
plot(1:3); v(curve(x + 1, xlim = c(NA, 1), n = 2))
plot(1:3); v(curve(x + 1, xlim = c(0, NA), n = 2))
plot(1:3); v(curve(x + 1, xlim = c(0, Inf), n = 2))
plot(1:3); v(curve(x + 1, xlim = 1, n = 2))
plot(1:3); v(curve(x + 1, xlim = numeric(0), n = 2))
plot(1:3); v(curve(x + 1, xlim = c(0, 1), n = 2))
plot(1:3); v(curve(x + 1, xlim = 1:3, n = 2, add = TRUE))
plot(1:3); v(curve(x + 1, 0, 1, xlim = c(NA, 2), n = 2, add = TRUE))
#-- limits-not-two
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
m <- matrix(1:6, 3)
z(plot(1:3, xlim = 1:3))
z(plot(1:3, xlim = 1:2))
z(plot(1:3, xlim = 1))
z(plot(1:3, xlim = numeric(0)))
z(plot(1:3, xlim = c("1", "2")))
z(plot(1:3, ylim = 1))
z(curve(x + 1, 0, 1, xlim = 1:3))
z(curve(x + 1, 0, 1, ylim = 2))
z(matplot(m, xlim = 1:3))
z(plot(table(1:3), ylim = 1:3))
#-- window-which-error
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
m <- matrix(1:6, 3)
z(plot(1:3, ylim = 1:3, xlim = c(NA, 1)))
z(plot(1:3, ylim = 1:2, xlim = c(NA, 1)))
z(plot(1:3, log = "z", ylim = 1:3))
z(plot(1:3, log = "z", xlim = c(NA, 1)))
z(plot(1:3, log = "z", col.main = "nocol"))
z(matplot(m, ylim = 1:3, xlim = c(NA, 1)))
#-- title-colour-or-limits
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
m <- matrix(1:6, 3)
z(plot(1:3, col.main = "nocol", xlim = 1:3))
z(plot(1:3, col.main = "nocol", ylim = 1:3))
z(plot(1:3, col.main = "nocol", xlim = c(NA, 1)))
z(plot(1:3, col.main = "nocol", type = "z"))
z(matplot(m, col.main = "nocol", xlim = 1:3))
z(matplot(m, col.main = "nocol", xlim = c(NA, 1)))
#-- curve-which-error
v <- function(x) { r <- tryCatch(x, error = function(e) paste("error:", conditionMessage(e))); if (is.list(r)) cat(typeof(r$x), format(r$x), "|", typeof(r$y), format(r$y)) else cat(r); cat(" |", format(par("usr")), "\n") }
v(curve(5, n = NA))
v(curve(x + 1, from = Inf, n = NA))
v(curve(x + 1, from = Inf, n = -1))
v(curve(x + 1, from = Inf, to = NaN))
v(curve(x + 1, to = NaN))
v(curve(nosuch, n = -1))
v(curve(nosuch(x), from = Inf))
v(curve(nosuch(x), n = 3))
v(curve(1:2 + x[1], n = 3, type = "z"))
v(curve(1:2 + x[1], n = 2, type = "z"))
#-- curve-n-near-zero
v <- function(x) { r <- tryCatch(x, error = function(e) paste("error:", conditionMessage(e))); if (is.list(r)) cat(typeof(r$x), format(r$x), "|", typeof(r$y), format(r$y)) else cat(r); cat(" |", format(par("usr")), "\n") }
v(curve((x), 0, 3, n = -0.5, xlim = 0:1, ylim = 0:1))
v(curve((x), 0, 3, n = -0.4999999, xlim = 0:1, ylim = 0:1))
v(curve((x), 0, 3, n = -1e-9, xlim = 0:1, ylim = 0:1))
v(curve((x), 0, 3, n = 0, xlim = 0:1, ylim = 0:1))
v(curve((x), 0, 3, n = 1e-9, xlim = 0:1, ylim = 0:1))
v(curve((x), 0, 3, n = 1, xlim = 0:1, ylim = 0:1))
v(curve((x), 0, 3, n = 1 + 1e-9, xlim = 0:1, ylim = 0:1))
v(curve((x), 0, 3, n = 2, xlim = 0:1, ylim = 0:1))
v(curve((x), 0, 3, n = 2.5, xlim = 0:1, ylim = 0:1))
v(curve((x), 0, 3, n = 3, xlim = 0:1, ylim = 0:1))
v(suppressWarnings(curve((x), n = 0)))
plot(1:3); v(curve(x + 1, n = 0, add = TRUE))
#-- curve-n-zero-ends
v <- function(x) { r <- tryCatch(x, error = function(e) paste("error:", conditionMessage(e))); if (is.list(r)) cat(typeof(r$x), format(r$x), "|", typeof(r$y), format(r$y)) else cat(r); cat(" |", format(par("usr")), "\n") }
v(curve((x), NA, 2, n = 0, xlim = 0:1, ylim = 0:1))
v(curve((x), NA, 2, n = 1, xlim = 0:1, ylim = 0:1))
v(curve((x), 0, Inf, n = 0, xlim = 0:1, ylim = 0:1))
v(curve((x), 0, Inf, n = 1, xlim = 0:1, ylim = 0:1))
#-- curve-integer-x
v <- function(x) { r <- tryCatch(x, error = function(e) paste("error:", conditionMessage(e))); if (is.list(r)) cat(typeof(r$x), format(r$x), "|", typeof(r$y), format(r$y)) else cat(r); cat(" |", format(par("usr")), "\n") }
v(curve((x), 0, 1.5, n = 1))
v(curve((x), 0.5, 1, n = 1))
v(curve((x), 3, 1, n = 3))
v(curve((x), 0, 9, n = 4))
v(curve((x), 0, 10, n = 4))
v(curve((x), 0, 1, n = 2))
v(curve((x), 0, 1, n = 3))
v(curve((x), 0.5, 2.5, n = 3))
v(curve((x), 0, 2147483647, n = 2))
v(curve((x), 0, 2147483648, n = 2))
v(curve((x), 0, 2147483647, n = 1))
v(curve((x), 0, 2147483648, n = 1))
v(curve((x), 2147483648, 0, n = 1))
v(curve(x + 1L, 0, 2, n = 3)); v(curve(x / 2, 0, 2, n = 3)); v(plot(sin, 0, 4, n = 5))
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = TRUE, n = 11))
v(suppressWarnings(curve(x * x, 0, 100000, n = 3)))
#-- curve-colour-null
v <- function(x) { r <- tryCatch(x, error = function(e) paste("error:", conditionMessage(e))); if (is.list(r)) cat(typeof(r$x), format(r$x), "|", typeof(r$y), format(r$y)) else cat(r); cat(" |", format(par("usr")), "\n") }
v(curve(x + 1, n = 2, col = NULL)); v(curve(x + 1, n = 2, col = NULL, add = TRUE)); v(curve(x + 1, n = 2, col = NULL, type = "z"))

# The order in which the arguments are evaluated, which ones an error leaves alone, and the window it leaves (R
# 4.5.3).

#-- plot-order
p <- function(name, value) { cat(name, ""); value }
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
z(plot(main = p("main", "m"), col = p("col", 1), ylim = p("ylim", 1:2), xlim = p("xlim", 1:2), lwd = p("lwd", 1), pch = p("pch", 1), cex = p("cex", 1), log = p("log", ""), type = p("type", "l"), sub = p("sub", "s"), xlab = p("xlab", "a"), ylab = p("ylab", "b"), y = p("y", 1:3), x = p("x", 1:3), col.main = p("col.main", 1), cex.main = p("cex.main", 1), font.main = p("font.main", 1), col.lab = p("col.lab", 1), col.sub = p("col.sub", 1)))
z(plot(col.lab = p("col.lab", 1), cex = p("cex", 1), pch = p("pch", 1), ylab = p("ylab", "b"), xlab = p("xlab", "b"), sub = p("sub", "s"), col = p("col", 1), main = p("main", "m"), p("x", 1:3), p("y", 1:3)))
#-- plot-order-stops
p <- function(name, value) { cat(name, ""); value }
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
plot(2:4); z(plot(p("x", 1:3), p("y", 1:4), xlab = p("xlab", "a"), col = p("col", 1), main = p("main", "m"), type = p("type", "p")))
plot(2:4); z(plot(p("x", 1:3), ylim = p("ylim", nosuch), col = p("col", 1), main = p("main", "m"), type = p("type", "p")))
plot(2:4); z(plot(p("x", 1:3), xlim = p("xlim", "a"), col = p("col", 1), main = p("main", "m"), type = p("type", "p")))
plot(2:4); z(plot(p("x", 1:3), xlim = p("xlim", c(NA, 1)), col = p("col", 1), main = p("main", "m"), type = p("type", "p")))
plot(2:4); z(plot(p("x", 1:3), xlim = p("xlim", 1:2), col = p("col", 1), main = p("main", "m"), type = p("type", "z")))
plot(2:4); z(plot(p("x", 1:3), lwd = p("lwd", 1), col = p("col", "nocol"), main = p("main", "m"), type = p("type", "p")))
plot(2:4); z(plot(p("x", 1:3), cex = p("cex", 1), col = p("col", 1), main = p("main", nosuch), type = p("type", "p")))
#-- plot-order-no-room
p <- function(name, value) { cat(name, ""); value }
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
par(mfrow = c(6, 1)); z(plot(p("x", 1:3), xlab = p("xlab", ""), xlim = p("xlim", 1:3), col.main = p("col.main", 1), type = p("type", "p")))
#-- points-order
p <- function(name, value) { cat(name, ""); value }
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
plot(2:4); z(lines(col = p("col", 1), type = p("type", "p"), lwd = p("lwd", 1), y = p("y", 1:3), cex = p("cex", 1), pch = p("pch", 1), x = p("x", 1:3)))
plot(2:4); z(points(p("x", 1:3), p("y", 1:4), type = p("type", "p"), col = p("col", 1)))
plot(2:4); z(points(p("x", 1:3), p("y", 1:4), type = p("type", "z"), col = p("col", 1)))
plot(2:4); z(lines(p("x", 1:3), lwd = p("lwd", 1), col = p("col", "nocol"), type = p("type", "p"), cex = p("cex", 1)))
points.zz <- function(x, ...) cat("points.zz "); z(points(structure(p("x", 1), class = "zz"), type = p("type", "z")))
#-- points-opens-device
o <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", tryCatch({ dev.off(); "device open" }, error = function(e) "no device"), "\n") }
o(lines(1:3, 1:4))
o(points(1:3, type = "z"))
o(points(list(a = 1)))
o(points(1:3, nosuch))
o(points(1:3))
o(points(1:3, type = NULL))
o(points(1:3, col = "nocol"))
o(lines(1:3, col = nosuch))
#-- plot-opens-device
o <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", tryCatch({ dev.off(); "device open" }, error = function(e) "no device"), "\n") }
m <- matrix(1:6, 3)
o(plot(1:3, 1:4))
o(plot(1:3, ylim = nosuch))
o(plot(1:3, xlim = 1:3))
o(matplot(1:3, 1:4))
o(matplot(m, add = NA))
o(curve(5))
o(curve(x + nosuch))
o(curve(x + 1, n = NA))
o(curve(x + 1, type = "z"))
#-- curve-order
p <- function(name, value) { cat(name, ""); value }
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
z(curve({ cat("expr "); x + 1 }, n = p("n", 3), to = p("to", 1), from = p("from", 0), xlab = p("xlab", "a"), ylab = p("ylab", "b"), type = p("type", "l"), col = p("col", 1), lwd = p("lwd", 1), main = p("main", "m"), xlim = p("xlim", 0:1), ylim = p("ylim", 0:1), add = p("add", FALSE)))
#-- curve-add-order
p <- function(name, value) { cat(name, ""); value }
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
plot(1:3); z(curve({ cat("expr "); x + 1 }, n = p("n", 3), to = p("to", 1), from = p("from", 0), xlab = p("xlab", "a"), ylab = p("ylab", "b"), type = p("type", "l"), col = p("col", 1), lwd = p("lwd", 1), main = p("main", "m"), xlim = p("xlim", 0:1), ylim = p("ylim", 0:1), add = p("add", TRUE)))
plot(1:3); z(curve(x + 1, n = 2, type = p("type", "z"), col = p("col", 1), add = TRUE)); z(curve(x + 1, n = 2, type = p("type", "l"), col = p("col", "nocol"), main = p("main", ""), add = TRUE))
#-- curve-order-limits
p <- function(name, value) { cat(name, ""); value }
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
plot(1:3); z(curve(x + 1, n = p("n", 3), to = p("to", 1), ylab = p("ylab", "b"), xlim = p("xlim", 1:2), add = p("add", NA)))
plot(1:3); z(curve(x + 1, n = p("n", 3), from = p("from", 1), ylab = p("ylab", "b"), xlim = p("xlim", 1:2), add = p("add", TRUE)))
plot(1:3); z(curve(x + 1, n = p("n", 3), from = p("from", 1), to = p("to", 2), ylab = p("ylab", "b"), xlim = p("xlim", 1:2), add = p("add", NA)))
#-- curve-order-stops
p <- function(name, value) { cat(name, ""); value }
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
plot(1:3); z(curve(x(2), n = p("n", 3), add = p("add", FALSE)))
plot(1:3); z(curve(x + 1, n = p("n", -1), from = p("from", 1), to = p("to", 1), xlab = p("xlab", "b")))
plot(1:3); z(curve(x + 1, n = 2, xlab = p("xlab", "b"), col = p("col", 1), type = p("type", "z"), main = p("main", "m")))
plot(1:3); z(curve(x + 1, n = 2, xlab = p("xlab", "b"), col = p("col", "nocol"), main = p("main", "m")))
plot(1:3); z(curve(x + 1, n = 2, main = p("main", nosuch)))
#-- plot-function-order
p <- function(name, value) { cat(name, ""); value }
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
f <- function(x) { cat("called "); x }
z(plot(f, n = p("n", 3), to = p("to", 1), from = p("from", 0), ylab = p("ylab", "b"), xlab = p("xlab", "a"), type = p("type", "l"), col = p("col", 1), main = p("main", "m"), ylim = p("ylim", 0:1)))
z(plot(p("f", f), main = p("main", "m"), p("y", 0), p("to", 1), ylab = p("ylab", "b"), n = p("n", 3)))
#-- plot-table-order
p <- function(name, value) { cat(name, ""); value }
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
t1 <- table(c(1, 1, 2, 4))
z(plot(p("x", t1), sub = p("sub", "s"), main = p("main", "m"), lwd = p("lwd", 1), cex = p("cex", 1), col = p("col", 1), pch = p("pch", 1), type = p("type", "h"), col.lab = p("col.lab", 1), ylim = p("ylim", c(0, 2)), xlim = p("xlim", c(0, 5)), log = p("log", ""), ylab = p("ylab", ""), xlab = p("xlab", "")))
z(plot(t1, type = p("type", "z"), col = p("col", 1))); z(plot(t1, col = p("col", "nocol"), main = p("main", ""))); z(plot(t1, col = NULL)); z(plot(t1, xlim = 1:3, type = p("type", "h")))
#-- matplot-order
p <- function(name, value) { cat(name, ""); value }
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
m <- matrix(1:6, 3)
z(matplot(p("x", m), main = p("main", "a"), sub = p("sub", "b"), col.main = p("col.main", 2), xlim = p("xlim", c(1, 3)), xlab = p("xlab", "x"), type = p("type", "p"), col = p("col", 1), log = p("log", ""), add = p("add", FALSE), bg = p("bg", 1), cex = p("cex", 1), lty = p("lty", 1), lwd = p("lwd", 1), pch = p("pch", 1)))
z(matlines(m, main = p("main", "a"), col.main = p("col.main", 1)))
#-- matplot-order-stops
p <- function(name, value) { cat(name, ""); value }
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
m <- matrix(1:6, 3)
z(matplot(m, main = p("main", nosuch), col = "nocol"))
z(matplot(m, main = p("main", nosuch), col = c("red", "nocol")))
z(matplot(m, main = p("main", nosuch), type = "z"))
z(matplot(m, main = p("main", nosuch), xlim = 1:3))
z(matplot(m, main = p("main", nosuch), col = 1))

# matplot(): its add, colours and types (R 4.5.3; ?matplot).

#-- matplot-add-kinds
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
m <- matrix(1:6, 3)
plot(2:4); z(matplot(m, add = NULL))
plot(2:4); z(matplot(m, add = "TRUE"))
plot(2:4); z(matplot(m, add = character(0)))
plot(2:4); z(matplot(m, add = list(TRUE)))
plot(2:4); z(matplot(m, add = list()))
plot(2:4); z(matplot(m, add = logical(0)))
plot(2:4); z(matplot(m, add = NA))
plot(2:4); z(matplot(m, add = NaN))
plot(2:4); z(matplot(m, add = c(TRUE, FALSE)))
plot(2:4); z(matplot(m, add = c(1, 1)))
plot(2:4); z(matplot(m, add = 0))
plot(2:4); z(matplot(m, add = 0L))
plot(2:4); z(matplot(m, add = 0.1))
plot(2:4); z(matplot(m, add = 2L))
plot(2:4); z(matplot(m, add = 1i))
plot(2:4); z(matplot(m, add = FALSE))
plot(2:4); z(matplot(m, add = TRUE))
plot(2:4); z(matplot(1:3, 1:2, add = NA))
#-- matplot-bad-colour
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
m <- matrix(1:6, 3)
z(matplot(m, col = "nocol", type = "n"))
z(matplot(m, col = "nocol", type = "z"))
z(matplot(m, col = "nocol", bg = "nobg"))
z(matplot(m, bg = "nobg", type = "n"))
z(matplot(m, col = c("red", "nocol")))
z(matplot(m, col = c("red", "blue", "nocol")))
z(matlines(m, col = "nocol", type = "n"))
z(matpoints(m, col = c(1, "nocol")))
#-- matplot-type-letters
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
m <- matrix(1:6, 3)
z(matplot(m, type = c("lp", "z")))
z(matplot(m, type = c("l", "z")))
z(matplot(m, type = "lz"))
z(matplot(m, type = "zl"))
z(matplot(m, type = c("lp", "b")))

# The titles' colours, sizes and fonts: which values are errors, which error comes first and what is evaluated before
# it (R 4.5.3).

#-- title-style-first-in-call
z <- function(x) { r <- tryCatch({ suppressWarnings(x); "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
m <- matrix(1:6, 3)
t1 <- table(c(1, 1, 2, 4))
z(plot(1:3, col.sub = "badsub", col.main = "badmain"))
z(plot(1:3, col.main = "badmain", col.sub = "badsub"))
z(plot(1:3, col.lab = "badlab", col.sub = "badsub"))
z(plot(1:3, col.sub = "badsub"))
z(plot(1:3, col.lab = "badlab"))
z(matplot(m, col.lab = "badlab", col.main = "badmain"))
z(matplot(m, col.main = "badmain", col.lab = "badlab"))
z(matplot(m, col.sub = "badsub"))
z(plot(t1, col.sub = "badsub", col.main = "badmain"))
z(plot(1:3, cex.main = "a", col.main = "bad", font.main = 0))
z(plot(1:3, font.main = 0, cex.main = "a", col.main = "bad"))
z(plot(1:3, col.main = "bad", cex.main = "a"))
z(matplot(m, cex.main = -1, col.main = "bad"))
#-- title-sizes
z <- function(x) { r <- tryCatch({ suppressWarnings(x); "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
m <- matrix(1:6, 3)
for (size in list("a", NA, NA_character_, NaN, Inf, -1, 0, FALSE, 1e-300, 0.5, 2L, NULL, 1:2, numeric(0))) z(plot(1:3, cex.main = size))
z(matplot(m, cex.main = 0)); z(matplot(m, cex.main = 1:2)); z(matplot(m, cex.main = 0.5)); z(plot(table(1:3), cex.main = "a")); z(matlines(m, cex.main = "a"))
#-- title-fonts
z <- function(x) { r <- tryCatch({ suppressWarnings(x); "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
m <- matrix(1:6, 3)
for (font in list("a", NA, NaN, Inf, -1, 0, 0.9999999, 1, 1.7, 4L, 2147483647, 2147483648, NULL, 1:2, numeric(0))) z(plot(1:3, font.main = font))
z(matplot(m, font.main = 0)); z(matplot(m, font.main = 1))
#-- title-colour-length
z <- function(x) { r <- tryCatch({ suppressWarnings(x); "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
z(plot(1:3, col.main = c("red", "blue"))); z(plot(1:3, col.sub = character(0))); z(plot(1:3, col.lab = "red")); z(plot(1:3, col.main = NULL)); z(plot(1:3, col.main = -1))
#-- title-style-or-others
z <- function(x) { r <- tryCatch({ suppressWarnings(x); "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
z(plot(1:3, cex.main = "a", xlim = 1:3))
z(plot(1:3, cex.main = "a", ylim = 1:3))
z(plot(1:3, cex.main = "a", xlim = c(NA, 1)))
z(plot(1:3, cex.main = "a", ylim = c(NA, 1)))
z(plot(1:3, cex.main = "a", log = "z"))
z(plot(1:3, cex.main = "a", type = "z"))
z(plot(1:3, cex.main = "a", col = "nocol"))
z(plot(1:3, cex.main = "a", main = stop("M")))
#-- title-style-read-before-limits
p <- function(name, value) { cat(name, ""); value }
z <- function(x) { r <- tryCatch({ suppressWarnings(x); "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
m <- matrix(1:6, 3)
z(plot(1:3, xlim = 1:3, cex.main = p("cex.main", 1)))
z(plot(1:3, xlim = 1:3, col.main = stop("col.main")))
z(plot(1:3, log = "z", cex.main = p("cex.main", 1)))
z(plot(1:3, cex.main = p("cex.main", "a"), col.main = p("col.main", 1)))
z(matplot(m, xlim = 1:3, cex.main = p("cex.main", 1)))
z(matplot(m, xlim = 1:3, col.main = stop("col.main")))
#-- limits-x-before-y
z <- function(x) { r <- tryCatch({ suppressWarnings(x); "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
m <- matrix(1:6, 3)
z(plot(1:3, xlim = 1, ylim = 1:3))
z(plot(1:3, ylim = 1:3, xlim = 1))
z(plot(1:3, xlim = 1:2, ylim = 1:3))
z(matplot(m, xlim = 1, ylim = 1:3))

# curve(add = TRUE): the order of the arguments it doesn't use, and attributes of add (R 4.5.3).

#-- curve-add-order-unused
p <- function(name, value) { cat(name, ""); value }
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
plot(1:3); z(curve(x + 1, n = 2, add = TRUE, main = p("main", ""), ylim = p("ylim", 1:2))); z(curve(x + 1, n = 2, add = TRUE, ylim = p("ylim", 1:2), main = p("main", "")))
#-- curve-add-order-no-plot
p <- function(name, value) { cat(name, ""); value }
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
invisible(par("mar")); z(curve(x + 1, n = 2, add = TRUE, lwd = p("lwd", 1), main = p("main", ""), col = p("col", 1)))
#-- curve-add-attributes
v <- function(x) { r <- tryCatch(x, error = function(e) paste("error:", conditionMessage(e))); if (is.list(r)) cat(typeof(r$x), format(r$x), "|", typeof(r$y), format(r$y)) else cat(r); cat(" |", format(par("usr")), "\n") }
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = matrix(TRUE), n = 3))
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = matrix(FALSE), n = 3))
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = structure(TRUE, class = "a"), n = 3))
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = matrix(NA), n = 3))
plot(c(0, 10), c(0, 1)); v(curve(x / 10, add = matrix(TRUE, 1, 2), n = 3))

# Colours that are the string NA or a number past an integer's range (R 4.5.3).

#-- colour-na-string
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
m <- matrix(1:6, 3)
for (name in c("NA", "na", " NA")) { z(plot(1:3, col.main = name)); z(plot(1:3, col.sub = name)); z(plot(1:3, col.lab = name)); z(plot(1:3, col = name)); z(matplot(m, col.main = name)); z(curve(x + 1, n = 2, col = name)) }
#-- colour-number-range
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
m <- matrix(1:6, 3)
for (number in c(2147483647, 2147483648, 1e10, -1, -2147483647, -2147483648, -2147483649, -1e10)) { z(plot(1:3, col.main = number)); z(plot(1:3, col = number)); z(matplot(m, col.lab = number)) }

# Vectors of colours with one that isn't a colour: which are looked at (R 4.5.3).

#-- boxplot-colours-used
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
z(boxplot(1:3, col = c(1, 1e10)))
z(boxplot(1:3, col = c(1e10, 1)))
z(boxplot(1:3, col = c(2, "bad")))
z(boxplot(1:3, border = c(1, -1)))
z(boxplot(1:3, border = c(-1, 1)))
z(boxplot(list(1:3, 2:4), col = c(1, -1)))
z(boxplot(list(1:3, 2:4), col = c(1, 2, -1)))
z(boxplot(list(1:3, numeric(0)), col = c(1, -1)))
z(boxplot(list(1:3, numeric(0)), border = c(1, "bad")))
#-- legend-colours-all
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
plot(1:3)
z(legend("top", "a", bg = c(1, 1e10)))
z(legend("top", "a", bg = c(1, "bad")))
z(legend("top", "a", bg = c("bad", "worse")))
z(legend("top", "a", bg = c(1, 2)))
z(legend("top", "a", box.col = c(1, -1)))
z(legend("top", "a", box.col = c(1, 2)))
z(legend("top", "a", bg = c(1, "bad"), box.col = c(1, "worse")))
z(legend("top", "a", bg = c(1, "bad"), bty = "n"))
z(legend("top", "a", box.col = c(1, "bad"), bty = "n"))

# The program's own methods where sapply() and its kin make the call, and the colours of text, boxes and legends (R 4.5.3).

#-- own-default-applied
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
barplot.default <- hist.default <- plot.default <- boxplot.default <- function(...) cat("mine\n")
r <- sapply(list(1:3), barplot); print(r)
z(lapply(list(1:3), barplot, col = 2))
z(lapply(list(1:3), "barplot"))
z(Map(barplot, list(1:4)))
z(mapply(barplot, list(1:5)))
z(lapply(list(c(1, 2, 2, 3, 5)), hist))
z(lapply(list(1:3), plot))
z(lapply(list(2:5), boxplot))
rm(plot.default)
plot(1:3)
points.default <- lines.default <- text.default <- function(...) cat("mine\n")
z(lapply(list(1:2), text))
z(lapply(list(1:2), points))
z(lapply(list(1:2), lines))
#-- own-method-local-applied
f <- function() {
  barplot.integer <- hist.integer <- text.integer <- points.integer <- boxplot.default <- function(...) cat("mine\n")
  print(sapply(list(1:3), barplot)); cat(format(par("usr")), "\n")
  r <- lapply(list(1:5), hist); print(r[[1]]$counts); cat(format(par("usr")), "\n")
  r <- sapply(list(1:2), text); r <- lapply(list(1:2), points)
  r <- lapply(list(1:4), boxplot); cat(format(par("usr")), "\n")
}
f()
#-- text-colour-factor
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
plot(1:3)
z(text(2, 2, "a", col = factor("red")))
z(mtext("a", col = factor("red")))
z(legend("top", "a", text.col = factor("red")))
z(legend("top", "a", title = "T", title.col = factor("red")))
z(legend("top", "a", title.col = factor("red")))
z(legend("top", "a", bg = factor("red"), box.col = factor("red")))
z(points(2, 2, col = factor("red")))
#-- box-colour-first-error
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
z(boxplot(1:3, col = -1, border = "bad"))
z(boxplot(1:3, col = "bad", border = -1))
z(boxplot(1:3, 4:6, col = c(2, "bad"), border = "worse"))
z(boxplot(1:3, 4:6, col = c("bad", 2), border = c("blue", "worse")))
z(boxplot(1:3, 4:6, col = c("red", "bad"), border = c("blue", "worse")))
#-- legend-colours-all-checked
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
plot(1:3)
z(legend("top", "a", text.col = c("red", "bad")))
z(legend("top", c("a", "b"), text.col = c(1, 2, -1)))
z(legend("top", "a", title = "T", title.col = c(1, -1)))
z(legend("top", "a", title = "T", title.col = c(1, 2)))
z(legend("top", "a", title = "", title.col = c(1, "bad")))
z(legend("top", "a", title.col = "bad"))
z(legend("top", "a", title = "T", title.col = "bad", text.col = "worse"))
z(legend("top", "a", fill = 2, border = c(1, "bad")))
z(legend("top", "a", fill = c(1, "bad")))
#-- legend-colours-logical
plot(1:3)
for (v in list(TRUE, FALSE, c(TRUE, FALSE), c(NA, TRUE))) {
  r <- legend("top", "a", box.col = v)
  r <- legend("top", "a", box.col = v, bg = "red")
  r <- legend("top", c("a", "b"), bg = v, fill = v, text.col = v, title = "T", title.col = v)
  r <- legend("top", c("a", "b"), col = v, pt.bg = v, pch = 21, lty = 1)
  cat(v, "|", round(r$rect$w, 2), "\n")
}
#-- text-colours-na-zero
plot(1:3)
for (v in list(NA, NA_character_, "NA", 0, "0")) {
  text(2, 2, "a", col = v); mtext("a", col = v)
  r <- legend("top", "a", title = "T", text.col = v); r <- legend("top", "a", title = "T", title.col = v)
  cat(v, format(par("usr")), "\n")
}
