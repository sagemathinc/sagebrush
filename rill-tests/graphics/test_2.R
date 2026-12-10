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
