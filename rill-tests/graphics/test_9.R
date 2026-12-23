# Sizes and places that print: logarithmic axes' ticks and limits, layout() and mfrow, legend()'s sizes, the windows of
# boxplot() and plot()'s methods, and plotting positions. Each number in the code has a case that fails with a little
# more and one that fails with a little less.
#-- log-ticks-decades
for (e in c(1:12, 14:16, 20, 24:26, 30)) { plot(1:2, xlim = c(1, 10^e), log = "x"); print(axis(1)); print(par("xaxp")) }
#-- log-ticks-half-decades
for (e in c(1.5, 2.5, 2.9, 3.5, 3.9, 4.5)) { plot(1:2, ylim = c(1, 10^e), log = "y"); print(axis(2)); print(par("yaxp")) }
#-- log-ticks-within-a-decade
for (b in c(3, 5, 8, 9)) { plot(1:2, xlim = c(2, b), log = "x"); print(axis(1)); print(par("xaxp")) }
#-- log-ticks-one-power-inside
for (r in c(6, 8, 8.4, 8.5, 9, 12)) { plot(1:2, xlim = c(3, 3 * r), log = "x"); print(axis(1)); print(par("xaxp")) }
#-- log-ticks-one-power-inside-high
for (r in c(6, 8.4, 8.5, 12)) { plot(1:2, xlim = c(7, 7 * r), log = "x"); print(axis(1)); print(par("xaxp")) }
#-- log-ticks-small-numbers
for (a in c(0.002, 0.05, 0.3)) { plot(1:2, xlim = c(a, 90 * a), log = "x"); print(axis(1)); print(par("xaxp")) }
#-- log-ticks-from-between
for (a in c(1.5, 2, 4, 6)) { plot(1:2, xlim = c(a, 1000), log = "x"); print(axis(1)); print(par("xaxp")) }
#-- log-window
plot(c(2, 300), c(0.5, 70), log = "xy"); print(par("usr"))
plot(c(2, 300), c(0.5, 70), log = "y"); print(par("usr"))
plot(c(2, 300), c(0.5, 70), log = "x", ylim = c(1, 50)); print(par("usr"))
plot(rep(100, 3), log = "y"); print(par("usr"))
#-- mfrow-text-size
for (g in list(c(1, 1), c(1, 2), c(2, 1), c(2, 2), c(2, 3), c(3, 2), c(1, 3), c(3, 1), c(1, 4), c(3, 3))) {
  par(mfrow = g); plot(1:3); cat(g, par("cex"), par("csi"), par("mai"), par("pin"), "\n")
}
#-- layout-text-size
for (m in list(1:2, 1:3, matrix(1:4, 2), matrix(1:6, 2), matrix(1:9, 3), matrix(c(1, 1, 2, 3), 2))) {
  n <- layout(m); plot(1:3); cat(n, par("cex"), par("mai"), par("pin"), "\n")
}
#-- mfrow-order
par(mfrow = c(2, 3)); for (i in 1:7) { plot(1:3); cat(par("mfg"), par("fig"), "\n") }
#-- mfcol-order
par(mfcol = c(2, 3)); for (i in 1:7) { plot(1:3); cat(par("mfg"), par("fig"), "\n") }
#-- layout-order
layout(matrix(c(4, 2, 1, 3, 3, 1), 2)); for (i in 1:5) { plot(1:3); cat(par("fig"), "\n") }
#-- layout-weights-places
layout(matrix(1:6, 2), widths = c(3, 1, 2), heights = c(1, 4)); par(mar = rep(0.5, 4)); for (i in 1:6) { plot(1:3); cat(par("fig"), "\n") }
#-- layout-limit-cells-both-sides
print(layout(matrix(1:10005, 87))); tryCatch(layout(matrix(1:10008, 72)), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- legend-sizes-plain
w <- function(...) { r <- legend(..., legend = c("a", "bbb")); cat(unlist(r$rect), "|", r$text$x, "|", r$text$y, "\n") }
plot(1:10); w("topleft"); w("topleft", fill = 2); w("topleft", pch = 1); w("topleft", lty = 1); w("topleft", lty = 1, pch = 1)
w("topleft", lty = 1, pch = 1, merge = FALSE); w("topleft", lty = 1, pch = 1, fill = 2)
#-- legend-sizes-seg-len
w <- function(...) { r <- legend(..., legend = c("a", "bbb")); cat(unlist(r$rect), "|", r$text$x, "|", r$text$y, "\n") }
plot(1:10); for (s in c(0.5, 1, 3)) { w("top", lty = 1, seg.len = s); w("top", lty = 1, pch = 2, seg.len = s) }
#-- legend-sizes-interspace
w <- function(...) { r <- legend(..., legend = c("a", "bbb")); cat(unlist(r$rect), "|", r$text$x, "|", r$text$y, "\n") }
plot(1:10); for (s in c(0.5, 2)) { w("top", fill = 1, x.intersp = s); w("top", lty = 1, y.intersp = s); w("top", y.intersp = s, title = "T") }
#-- legend-sizes-cex
w <- function(...) { r <- legend(..., legend = c("a", "bbb")); cat(unlist(r$rect), "|", r$text$x, "|", r$text$y, "\n") }
plot(1:10); for (k in c(0.6, 1.5)) { w("right", fill = 1, cex = k); w("bottomright", lty = 1, pch = 1, cex = k, title = "Key") }
par(mfrow = c(2, 2)); plot(1:10); w("center", lty = 1, fill = 2)
#-- legend-sizes-title
w <- function(...) { r <- legend(...); cat(unlist(r$rect), "|", r$text$x, "|", r$text$y, "\n") }
plot(1:10); w("top", c("a", "b"), title = "A long title over short labels"); w("top", c("a", "b"), title = "A long title over short labels", ncol = 2, pch = 1)
#-- legend-sizes-columns
w <- function(...) { r <- legend(...); cat(unlist(r$rect), "|", r$text$x, "|", r$text$y, "\n") }
plot(1:10); w("bottom", letters[1:5], ncol = 2, lty = 1); w("bottom", letters[1:5], ncol = 3, fill = 1); w("left", letters[1:3], horiz = TRUE, pch = 1)
#-- legend-places
plot(c(0, 7), c(-3, 11))
for (p in c("bottomright", "bottom", "bottomleft", "left", "topleft", "top", "topright", "right", "center")) {
  r <- legend(p, "ab", inset = c(0.1, 0.2)); cat(p, unlist(r$rect), r$text$x, r$text$y, "\n")
}
r <- legend(3, 4, "ab", xjust = 0.25, yjust = 0.75); cat(unlist(r$rect), r$text$x, r$text$y, "\n")
#-- legend-places-log
plot(c(1, 1000), c(2, 50), log = "xy"); print(unlist(legend("topright", c("a", "b"), lty = 1))); print(unlist(legend(10, 20, "a", pch = 1)))
#-- boxplot-windows
u <- function(...) { boxplot(...); print(par("usr")) }
u(1:9); u(list(1:3, 2:5)); u(list(1:3, 2:5, 4:7)); u(1:9, horizontal = TRUE); u(list(1:3, 2:5), at = c(1, 4)); u(c(1:5, 30)); u(c(1:5, 30), outline = FALSE)
#-- plot-method-windows
u <- function(...) { r <- plot(...); print(r); print(par("usr")) }
u(factor(c("a", "b", "a"))); u(factor(c("a", "b", "a")), 1:3); u(table(c(3, 5, 5, 9))); u(table(c("x", "y", "y")))
#-- matplot-windows
u <- function(...) { matplot(...); print(par("usr")) }
u(cbind(1:3, 4:6)); u(c(10, 20), cbind(1:2, 7:8)); u(cbind(1:3, 11:13), 1:3)
#-- ppoints-sizes
for (n in c(1, 2, 9, 10, 11, 12)) print(ppoints(n))
#-- ppoints-offsets
for (a in c(0, 1/3, 3/8, 1/2, 1)) print(ppoints(4, a = a))
#-- qqplot-between
print(qqplot(c(1, 2, 4, 8, 16, 32, 64), c(3, 5, 9, 17), plot.it = FALSE)$x); print(qqplot(1:3, c(0, 1, 10, 100, 1000, 10000), plot.it = FALSE)$y)
print(qqplot((1:11)^3, 1:4, plot.it = FALSE)$x); print(qqplot(c(5, 1, 3), c(2, 9), plot.it = FALSE)$x)
#-- legend-reading-order
p <- function(n, v) { cat(n, ""); v }
f <- function(...) { r <- legend(inset = p("inset", 0), title = p("title", "t"), horiz = p("horiz", FALSE), ncol = p("ncol", 1), merge = p("merge", TRUE),
  text.col = p("text.col", 1), text.width = p("text.width", 0.5), y.intersp = p("y.intersp", 1), x.intersp = p("x.intersp", 1), seg.len = p("seg.len", 2),
  yjust = p("yjust", 1), xjust = p("xjust", 0), pt.bg = p("pt.bg", 1), pt.cex = p("pt.cex", 1), cex = p("cex", 1), box.col = p("box.col", 1),
  title.col = p("title.col", 1), bg = p("bg", "white"), bty = p("bty", "o"), pch = p("pch", 1), lwd = p("lwd", 1), lty = p("lty", 1),
  border = p("border", 1), col = p("col", 1), fill = p("fill", 1), legend = p("legend", "a"), ...); cat("\n") }
plot(1:10); f(plot = p("plot", TRUE), x = p("x", "top")); f(plot = p("plot", TRUE), y = p("y", 5), x = p("x", 3))
f(plot = p("plot", TRUE), y = p("y", c(5, 8)), x = p("x", c(3, 6)))
f(plot = p("plot", FALSE), x = p("x", "top")); f(plot = p("plot", FALSE), y = p("y", 5), x = p("x", 3)); f(plot = p("plot", FALSE), y = p("y", c(5, 8)), x = p("x", c(3, 6)))
#-- ppoints-middle
print(ppoints(3, 0.7), digits = 15); print(ppoints(5, 1/3)[3] == 0.5); print(sum(ppoints(6, 1/3) <= 1 - ppoints(6, 1/3)[1]))
for (a in c(0.1, 0.3, 0.7, 0.9)) for (n in c(3, 7, 15, 101)) cat(ppoints(n, a)[(n + 1) / 2] == 0.5, "")
#-- legend-middle-row-at-zero
plot(c(-1, 1), c(-1, 1)); print(legend("center", c("a", "b", "c"))$text$y); print(legend("right", letters[1:5], fill = 1)$text$y)
plot(c(-5, 5), c(-5, 5)); print(legend("left", letters[1:7], pch = 1)$text$y); print(legend("center", c("a", "b"), title = "T")$text$y)
par(mfrow = c(2, 2)); plot(c(-2, 2)); print(legend("right", c("a", "b", "c"), lty = 1)$text$y)
#-- legend-window-overflow
plot(1:2); par(usr = c(0, 1, -1e308, 1e308)); print(legend("top", "a")$rect$w)
#-- legend-sizes-shrinking-layouts
w <- function(...) { plot(1:10); r <- legend(...); cat(signif(unlist(r$rect), 5), "|", signif(r$text$x, 5), "|", signif(r$text$y, 5), "\n") }
f <- function() { w("bottomright", c("alpha", "bb"), fill = 2:3, lty = 1, pch = 1, title = "Title", inset = 0.05); w(3, 8, c("alpha", "bb"), pch = 1, pt.cex = 2, cex = 0.8) }
m <- c(4, 4, 2, 1); par(mfrow = c(2, 2), mar = m); f(); par(mfcol = c(2, 2), mar = m); f(); par(mfrow = c(3, 3), mar = m); f(); par(mfcol = c(3, 1), mar = m); f()
layout(matrix(c(1, 1, 2, 3), 2)); f(); invisible(dev.off()); par(mar = m); f()
#-- legend-sizes-other-layouts
w <- function(...) { plot(1:10); r <- legend(...); cat(signif(unlist(r$rect), 5), "|", signif(r$text$x, 5), "|", signif(r$text$y, 5), "\n") }
f <- function() { w("bottomright", c("alpha", "bb"), fill = 2:3, lty = 1, pch = 1, title = "Title", inset = 0.05); w(3, 8, c("alpha", "bb"), pch = 1, pt.cex = 2, cex = 0.8) }
m <- c(4, 4, 2, 1); par(mfrow = c(1, 1), mar = m); f(); par(mfrow = c(1, 2), mar = m); f(); par(mfcol = c(2, 1), mar = m); f(); layout(matrix(1:2, 1)); f()
