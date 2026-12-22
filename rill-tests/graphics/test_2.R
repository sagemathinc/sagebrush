# Base graphics breadth (Q7, design/rill.md A5): par() and the device, annotations, curve() and plot() of more kinds
# of value, as Rscript runs them (R 4.5.3). They draw on the device and print nothing, except what R prints: par()'s
# reads, dev.off()'s value, and values printed by the case. Their errors and warnings are R's. Each case runs in a fresh
# R session; its recorded output is test_2.out.json (run.py --regen).
#-- par-set-returns-old
op <- par(mfrow = c(2, 1)); print(op); print(par("mfrow")); print(par("mfcol"))
#-- par-restore
op <- par(mfrow = c(2, 1)); par(op); print(par("mfrow"))
#-- par-mai-mar
o <- par(mai = c(1, 1, 1, 1)); print(o); print(par("mar")); par(o); print(par("mar")); print(par("mai"))
#-- par-mar-mgp
o <- par(mar = c(2, 2, 1, 1), mgp = c(2, 0.8, 0)); str(o); print(par("mai"))
#-- par-mex
o <- par(mex = 2); print(par("mar")); print(par("mai"))
#-- par-oma
o <- par(oma = c(1, 2, 3, 4)); print(par("omi"))
#-- par-query-list
x <- par(c("mfrow", "cex")); str(x); y <- par("mfrow", "cex"); str(y)
#-- par-query-one-visible
par("cex")
par("pty")
par("usr")
par("las")
#-- par-set-invisible
par(cex = 1)
par(pty = "s")
#-- par-list
par(list(cex = 1)); print(par("cex"))
#-- par-mfcol
par(mfcol = c(1, 2)); print(par("mfrow")); print(par("mfcol"))
#-- par-truncates
par(mfrow = c(1.5, 2)); print(par("mfrow"))
#-- par-defaults
for (n in c("mar", "mai", "mgp", "oma", "pty", "cex", "cex.main", "las", "lty", "lwd", "col", "pch", "bg", "fg", "xpd", "adj", "ann", "bty", "font.main", "lend", "tcl", "xaxs", "xaxt", "xlog", "srt", "lab", "din", "cin", "cra", "csi", "page")) print(par(n))
#-- par-unknown-set
x <- par(foo = 1); str(x)
#-- par-unknown-get
x <- par("foo"); str(x)
#-- par-empty
x <- par(NULL); print(length(x)); print(names(x)); y <- par(character(0)); print(length(y)); print(class(y))
#-- par-not-a-name
x <- par(1)
#-- par-wrong-length
par(mfrow = 3)
#-- par-wrong-length-mar
par(mar = c(1, 2))
#-- par-invalid-pty
par(pty = "q")
#-- par-invalid-pty-number
par(pty = 1)
#-- par-invalid-mfrow
par(mfrow = c(0, 1))
#-- par-invalid-mar
par(mar = c(-1, 1, 1, 1))
#-- par-invalid-mex
par(mex = 0)
#-- par-invalid-cex
par(cex = -1)
#-- par-usr-plot
plot(1:10)
par("usr")
par(usr = c(0, 10, 0, 10))
print(par("usr"))
#-- dev-off
plot(1:2)
dev.off()
#-- dev-off-value
plot(1:2); x <- dev.off(); print(x); print(names(x)); print(typeof(x))
#-- dev-off-none
dev.off()
#-- dev-off-twice
plot(1:2)
dev.off()
dev.off()
#-- dev-off-after-par
invisible(par(cex = 1))
dev.off()
#-- graphics-off
plot(1:2)
graphics.off()
print(1)
#-- text-no-plot
text(1, 1, "a")
#-- mtext-no-plot
mtext("a")
#-- title-no-plot
title("a")
#-- axis-no-plot
axis(1)
#-- box-no-plot
box()
#-- segments-no-plot
segments(0, 0, 1, 1)
#-- arrows-no-plot
arrows(0, 0, 1, 1)
#-- rect-no-plot
rect(0, 0, 1, 1)
#-- polygon-no-plot
polygon(c(0, 1, 1), c(0, 0, 1))
#-- no-plot-opens-device
r <- tryCatch(text(1, 1, "a"), error = function(e) 0)
dev.off()
#-- annotations-silent
plot(1:10)
text(5, 5, "a")
mtext("m", adj = 0)
mtext("n", side = 1, line = 2, col = "red", adj = 1)
title(sub = "s")
box()
segments(1, 1, 5, 5)
arrows(1, 1, 5, 5)
rect(2, 2, 4, 4)
polygon(c(1, 2, 2), c(1, 1, 2), col = "red")
#-- annotation-values
plot(1:10)
for (v in list(text(1, 1, "a"), mtext("a"), title("a"), box(), segments(0, 0, 1, 1), arrows(0, 0, 1, 1), rect(0, 0, 1, 1), polygon(c(0, 1, 1), c(0, 0, 1)))) print(v)
#-- axis-values
plot(1:10)
print(axis(1))
print(axis(2, at = c(2.5, 7)))
print(axis(3, at = 1:3, labels = c("a", "b", "c")))
axis(4)
#-- axis-labels-length
plot(1:10)
axis(1, at = 1:3, labels = c("a", "b"))
#-- curve-value
x <- curve(x^2, -1, 1, n = 5); print(x)
#-- curve-invisible
curve(x^2, -1, 1, n = 5)
curve(sqrt, 0, 1, n = 3, add = TRUE)
#-- curve-add-range
plot(c(0, 10), c(0, 1))
x <- curve(sqrt, add = TRUE, n = 3); print(x)
#-- curve-function
f <- function(x) x^3
y <- curve(f, 0, 2, n = 3); print(y)
#-- curve-defaults
z <- curve(x + 1, n = 3); print(z)
#-- plot-function-anon
v <- plot(function(x) dnorm(x, log = TRUE), -60, 50, main = "m"); print(range(v$y))
#-- plot-function-curve-add
par(mfrow = c(2, 1))
plot(function(x) pnorm(x, log.p = TRUE), -50, 10, main = "m")
curve(log(pnorm(x)), add = TRUE, col = "red", lwd = 2)
mtext("pnorm(x, log=TRUE)", adj = 0)
mtext("log(pnorm(x))", col = "red", adj = 1)
#-- plot-list
pts <- list(x = cars[, 1], y = cars[, 2])
plot(pts)
#-- plot-list-no-xy
plot(list(a = 1:3))
#-- plot-data-frame
plot(cars, main = "cars")
lines(list(x = c(4, 25), y = c(2, 120)), col = 2)
#-- plot-matrix
plot(matrix(1:6, 3))
#-- mfrow-pages
par(mfrow = c(2, 2))
plot(1:2)
plot(2:3)
plot(3:4)
plot(4:5)
plot(5:6)
print(par("mfrow"))
#-- on-exit-par
f <- function() { opar <- par(mai = c(1, 1, 1, 1)); on.exit(par(opar)); par("mai") }
print(f())
print(par("mai"))
#-- rect-mixed-empty-error
plot(1:2)
tryCatch(rect(numeric(0), 0, 1, 1), error = function(e) cat("caught:", conditionMessage(e), "\n"))
cat("after\n")
#-- rect-all-empty
plot(1:2); rect(numeric(0), numeric(0), numeric(0), numeric(0)); cat("ok\n")
#-- segments-mixed-empty-error
plot(1:2); segments(numeric(0), 0, 1, 1)
#-- text-empty-adj
plot(1:2); text(1, 1, "a", adj = numeric(0)); cat("ok\n")
#-- curve-bare-name-not-function
x <- 5
curve(x, n = 3)
#-- curve-bare-name-unbound
curve(x, n = 3)
#-- curve-xlim
z <- curve(x + 0, n = 3, xlim = c(10, 20)); print(z); print(par("usr"))
#-- curve-xlim-with-range
z <- curve(x^2, 0, 1, n = 3, xlim = c(-10, 10)); print(z); print(par("usr"))
#-- mfrow-sets-cex-and-margins
par(mfrow = c(2, 1)); print(par("cex")); print(par("csi"))
par(mfrow = c(2, 2)); print(par("cex")); print(par("csi")); print(par("mai"))
par(mfrow = c(1, 3)); print(par("cex"))
par(mfrow = c(1, 1)); print(par("cex")); print(par("mai"))
#-- mfrow-resets-mex
par(mex = 2); par(mfrow = c(2, 2)); print(par("mex")); print(par("mai")); print(par("mar"))
#-- axis-sorted-value
plot(1:10); print(axis(1, at = c(7, 2, 5, 2))); print(axis(1, at = c(NA, Inf, 2, NaN)))
#-- par-usr-invalid
plot(1:2)
tryCatch(par(usr = c(0, Inf, 0, 1)), error = function(e) cat("caught:", conditionMessage(e), "\n"))
print(par("usr"))
#-- box-which-invalid
plot(1:2)
tryCatch(box(which = "bogus"), error = function(e) cat("caught:", conditionMessage(e), "\n"))
cat("after\n")
#-- arrows-code-invalid
plot(1:2); arrows(1, 1, 2, 2, code = 5)
#-- arrows-length-invalid
plot(1:2); arrows(1, 1, 2, 2, length = -1)
#-- arrows-code-coercion
plot(1:2)
for (code in list(Inf, NaN, NA, 1e10, 2.5, -0.5, 3.9, TRUE, 0L, 3L)) {
  tryCatch({ arrows(1, 1, 2, 2, code = code); cat("ok\n") }, error = function(e) cat("caught:", conditionMessage(e), "\n"))
}
cat("after\n")
#-- arrows-length-nonfinite
plot(1:2)
for (len in list(NaN, Inf, NA, 0, 0.1)) {
  tryCatch({ arrows(1, 1, 2, 2, length = len); cat("ok\n") }, error = function(e) cat("caught:", conditionMessage(e), "\n"))
}
cat("after\n")
#-- curve-n-coerced
for (n in list(Inf, NaN, NA, -1)) tryCatch(curve(x + 1, n = n), error = function(e) cat("caught:", conditionMessage(e), "\n"))
print(curve(x + 1, n = 2.5)$x); print(curve(x + 1, n = 1.2)$x); print(curve(x + 1, n = 1)$x)
tryCatch(curve(x + 1, from = Inf, n = 3), error = function(e) cat("caught:", conditionMessage(e), "\n"))
tryCatch(curve(x + 1, to = NaN, n = 3), error = function(e) cat("caught:", conditionMessage(e), "\n"))
tryCatch(curve(x + 1, from = NA, n = 3), error = function(e) cat("caught:", conditionMessage(e), "\n"))
#-- curve-n-infinite-error
curve(x + 1, n = Inf)
#-- curve-add-no-device
print(curve(x^2, add = TRUE, n = 3)$x)
#-- curve-add-na-no-device
print(curve(x^2, add = NA, n = 3)$x)
#-- curve-add-na-after-plot
plot(2:4); print(curve(x + 1, add = NA, n = 3)$x); print(par("usr")); print(curve(x + 1, add = NA, n = 3, from = 5)$x); print(par("usr"))
#-- curve-add-device-without-plot
invisible(par("mar")); curve(x^2, add = TRUE, n = 3)
#-- curve-type-invalid
curve(x^2, n = 3, type = "z")
#-- curve-type-invalid-add
plot(1:3); curve(x^2, n = 3, add = TRUE, type = "z")
#-- curve-type-kept
r <- curve(x^2, n = 3, type = "n"); print(r$y); r <- curve(x^2, n = 3, type = "p"); print(r$y); plot(1:2); r <- curve(x, n = 2, add = TRUE, type = "b"); print(r$x)
#-- curve-y-as-given
print(typeof(curve(as.integer(x), 1, 3, n = 3)$y)); print(curve(x > 0, -1, 1, n = 3)$y)
f <- function(x) { names(x) <- c("a", "b", "c"); x }; print(curve(f, n = 3)$y)
#-- curve-expr-checked
tryCatch(curve(c(1, 2, 3), n = 3), error = function(e) cat("caught:", conditionMessage(e), "\n"))
tryCatch(curve(5, n = 3), error = function(e) cat("caught:", conditionMessage(e), "\n"))
x <- 3; tryCatch(curve(sqrt(2), n = 3), error = function(e) cat("caught:", conditionMessage(e), "\n"))
#-- curve-expr-error
curve(c(1, 2, 3), n = 3)
#-- curve-name-finds-function
f <- function(x) x + 7; g <- function() { f <- 1:3; curve(f, n = 3)$y }; print(g())
#-- curve-col-invalid
curve(x^2, n = 3, col = "garbage")
#-- plot-flat-values
plot(rep(0, 3)); print(par("usr")); plot(rep(5, 3)); print(par("usr")); plot(rep(-5, 3)); print(par("usr"))
plot(1, 1); print(par("usr")); plot(data.frame(a = 1:3, b = rep(1, 3))); print(par("usr"))
f <- function(x) x * 0; print(plot(f, -1, 1, n = 3)$y); print(curve(0 * x, n = 3)$y); print(par("usr"))
#-- plot-matrix-columns
plot(matrix(1:6, 3, dimnames = list(NULL, c("u", "v")))); print(par("usr"))
plot(matrix(c(TRUE, FALSE, TRUE, TRUE, FALSE, FALSE), 3)); print(par("usr"))
plot(matrix(1:9, 3)); print(par("usr")); plot(matrix(1:3, 3)); print(par("usr"))
#-- plot-list-strings
plot(list(x = c("1", "2", "3"), y = c("3", "5", "7"))); print(par("usr"))
#-- plot-list-lengths-differ
plot(list(x = 1:3, y = 3:4))
#-- points-before-plot-opens-device
tryCatch(points(1:4), error = function(e) cat("caught:", conditionMessage(e), "\n")); print(dev.off())
tryCatch(abline(h = 2), error = function(e) cat("caught:", conditionMessage(e), "\n")); print(dev.off())
tryCatch(plot(1:4, xlim = c(NA, 4)), error = function(e) cat("caught:", conditionMessage(e), "\n")); print(dev.off())
#-- dev-off-which
print(dev.off(2)); print(dev.off(3)); plot(1); print(dev.off(3)); tryCatch(dev.off(1), error = function(e) cat("caught:", conditionMessage(e), "\n")); print(dev.off(2.7))
#-- dev-off-null-device
plot(1); dev.off(1)
#-- mtext-side-coerced
plot(1:4); mtext("a", side = Inf); mtext("a", side = NaN); mtext("a", side = 5); mtext("a", side = 0); mtext("b", side = 2.7); print(1)
#-- par-margins-extreme
par(mex = 5e-324); par(mai = rep(1, 4)); print(par("mar")); par(mex = 1); par(mex = 1e308); print(par("mai"))
#-- par-margin-units
par(mai = rep(1, 4)); par(mex = 2); print(par(c("mai", "mar")))
par(oma = c(1, 1, 1, 1)); par(mex = 3); print(par(c("oma", "omi")))
par(omi = c(1, 1, 1, 1)); par(mex = 4); print(par(c("oma", "omi")))
#-- par-margin-units-layout
par(mai = rep(1, 4)); par(mfrow = c(2, 2)); print(par(c("mar", "mai", "cex")))
par(mar = c(1, 2, 3, 4)); par(mfrow = c(3, 1)); print(par(c("mar", "mai")))
#-- par-page
par(mfrow = c(2, 1)); print(par("page")); plot(1:3); print(par("page")); plot(1:3); print(par("page"))
par(mfrow = c(2, 1)); print(par("page"))
#-- par-ps
print(par("ps")); print(typeof(par("ps")))
#-- par-integer-range
par(mfrow = c(2147483648, 1))
#-- par-read-only
print(par(cin = c(1, 2))); print(par(page = FALSE)); print(par(din = c(1, 1)))
#-- par-name-na
print(par(c(NA_character_, "cex")))
#-- par-usr-before-plot
par(usr = c(0, 10, 0, 10)); print(par("usr")); plot(1:3); print(par("usr"))
#-- par-usr-reversed-and-flat
plot(1:4); par(usr = c(2, 1, 0, 1)); print(par("usr")); tryCatch(par(usr = c(1, 2, 3, 3)), error = function(e) cat("caught:", conditionMessage(e), "\n"))
#-- par-usr-flat-error
plot(1:4); par(usr = c(1, 1, 2, 3))
#-- axis-default-ticks
plot(1:4); print(axis(1)); print(axis(2)); print(axis(3, at = numeric(0)))
plot(c(0, 7), c(7, 0)); print(axis(1))
plot(c(301.8689, 301.8722), c(301.8722, 301.8689)); print(axis(1))
plot(c(-884.0022, -880.4372), c(1e5, 3e5)); print(axis(1)); print(axis(2))
plot(c(0.5, 0.51), c(-50, -2)); print(axis(1)); print(axis(2))
#-- axis-no-finite-locations
plot(1:4); axis(1, at = c(NA_real_, NaN, Inf, -Inf))
#-- axis-side-checked
plot(1:4); print(axis(2.5, at = 2))
for (s in list(0, NA, 5)) tryCatch(axis(s), error = function(e) cat("caught:", conditionMessage(e), "\n"))
#-- axis-col-invalid
plot(1:4); axis(3, at = 2, col = "garbage")
#-- box-bty-invalid
plot(1:4); box(bty = "x")
#-- box-col-invalid
plot(1:4); box(col = "garbage")
#-- arrows-angle-invalid
plot(1:4); arrows(1, 1, 2, 2, angle = NA)
#-- arrows-zero-length
plot(1:5, type = "n"); arrows(1, 1, 1, 1); arrows(1, 1, 1, 1, code = 0); arrows(Inf, 2, 3, 4); arrows(1, 1, 4, 4, angle = 400, length = 0); print(1)
#-- text-labels-na-and-recycled
plot(1:4); text(1:2, 1:2, labels = NA); text(1, 1, NULL); text(2:3, 2:3, c(11, NA)); print(text(list(x = 1:3, y = 1:2), labels = c("a", "b", "c")))
#-- text-labels-empty
plot(1:4); text(1, 1, character(0))
#-- rect-border-invalid
plot(1:5, type = "n"); rect(1, 1, 2, 2, border = "red"); rect(1, 1, 2, 2, col = 2, border = NA); polygon(1:3, c(1, 3, 1), border = FALSE); rect(1, 1, 2, 2, border = "garbage")
#-- rect-col-invalid
plot(1:5, type = "n"); rect(1, 1, 2, 2, col = "garbage")
#-- segments-col-invalid
plot(1:5); segments(1, 1, 2, 2, col = "garbage")
#-- text-col-invalid
plot(1:5); text(1, 1, "a", col = "garbage")
#-- plot-values-past-1e250
plot(1:2, c(1e251, 2e251)); print(42)
#-- abline-after-usr-past-double-range
plot(1:4); par(usr = c(-1e308, 1e308, 1, 4)); abline(a = 2, b = 0); abline(h = 3); print(42)
#-- curve-add-xlim-first
plot(1:4); print(curve(x + 1, add = NA, xlim = c(2, 3), n = 3)$x); print(par("usr")); plot(1:4); print(curve(x + 1, add = TRUE, xlim = c(2, 3), n = 3)$x); plot(1:4); print(curve(x + 1, add = NA, from = 2, xlim = c(0, 3), n = 3)$x)
#-- axis-at-outside-window
plot(1:4); print(axis(1, at = c(0.8, 2, 4.2), labels = c("QQQ", "ZZZ", "WWW"))); print(axis(3, at = c(2, 3), labels = c("AB", NA)))
#-- polygon-nan-break
plot(1:10, type = "n"); polygon(c(2, 3, 3, NaN, 6, 7, 7), c(2, 2, 3, NaN, 2, 2, 3), col = "red", border = FALSE); print(1)
#-- mtext-na
plot(1:4); mtext(c("XYZ", NA_character_)); mtext(c(NA, 5), side = 4); print(1)
#-- margins-extreme-units
par(mai = rep(1e308, 4)); par(mex = 1e308); print(par("mar")); par(mai = rep(1, 4)); print(par("mar")); par(mex = 1); par(mai = rep(2.6e306, 4)); print(par("mar")); par(mar = rep(1.3e307, 4)); print(par("mai"))
#-- curve-huge-finite-interval
plot(1:4); print(curve(x + 0, from = 0, to = 1e308, add = TRUE, n = 5)$x); print(curve(x + 0, from = -1e308, to = 1e308, add = TRUE, n = 5)$x); x <- curve(x + 0, from = -1e308, to = 1e308, add = TRUE, n = 101)$x; print(sum(!is.finite(x))); print(x[98:101], digits = 17); print(curve(x + 0, from = -1.7e308, to = 1.7e308, add = TRUE, n = 7)$x, digits = 17)
#-- curve-samples-digits
print(curve(x + 0, from = 0.123, to = 7.31, n = 7)$x, digits = 17); print(curve(x + 0, from = -3.3, to = 9.1, n = 11)$x, digits = 17)
#-- plot-function-positional-to
f <- function(x) x^2; r <- plot(f, 0, 1, n = 3, type = "p"); print(r$x); print(r$y); r <- plot(f, 0, n = 3, type = "p"); print(r$x); r <- plot(f, -1, n = 3); print(r$x); r <- plot(x = f, 0, 2, n = 3); print(r$x); r <- plot(f, 0, 2, n = 3, ty = "l"); print(r$x)
#-- plot-function-named-to-positional-from
f <- function(x) x^2; r <- plot(f, 0, 1, to = 2, n = 3, type = "p"); print(r$x); print(r$y); r <- plot(f, from = 0.5, n = 3); print(r$x); r <- plot(f, 0.5, n = 3); print(r$x); r <- plot(f, to = 3, 1, n = 3); print(r$x); r <- plot(f, from = 2, 0, 3, n = 3); print(r$x); r <- plot(f, n = 3, 1, 2); print(r$x)
