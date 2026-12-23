# Base graphics on the default device. Each case starts with a fresh session.
#-- legend-keywords
plot(1:10)
legend("topright", c("red", "blue"), col = c("red", "blue"), pch = 1:2)
print(legend("bottomleft", legend = c("A", "B"), lty = 1:2, inset = 0.05))
#-- legend-merged
plot(1:5)
print(legend("topright", c("One", "Two"), pch = c(16, 17), lty = 1, col = 2:3, bty = "n"))
#-- legend-coordinates
plot(1:6)
print(legend(2, 4, c("aa", "bbb"), xjust = 0.5, yjust = 0.5, fill = c("red", "blue")))
print(legend(c(2, 5), c(3, 6), "point", pch = 1))
#-- legend-columns
plot(1:4)
print(legend("center", c("a", "bb", "ccc"), ncol = 2, title = "Group", cex = 0.8, plot = FALSE))
print(legend("bottom", c("a", "b"), horiz = TRUE, lwd = 2))
#-- legend-empty
plot(1:2)
legend("top", character(0))
#-- legend-no-plot
tryCatch({
  legend("topright", "A")
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- matplot-index
m <- matrix(c(-2, 1, 3, 5, 7, 11), nrow = 3)
matplot(m)
print(par("usr"))
print(matplot(m, type = "l", col = c("red", "blue"), lty = 2:1))
#-- matplot-recycle
x <- matrix(c(1:3, 4:6), 3)
y <- matrix(1:9, 3)
matplot(x, y, type = c("l", "p", "b"), col = 1:2, lty = c(2, 1), pch = c(16, 17))
print(par("usr"))
#-- matplot-limits
matplot(1:3, cbind(1:3, c(NA, 7, 5)), xlim = c(0, 4), ylim = c(-1, 8), type = "o", pch = "ab")
print(par("usr"))
#-- matlines-overlay
plot(1:3)
matlines(1:3, cbind(4:6, 7:9), col = 2:3, lty = c("dashed", "solid"))
print(matlines(matrix(1:6, 3)))
print(par("usr"))
#-- matpoints-overlay
plot(1:4)
matpoints(cbind(4:1, 1:4), col = 2, pch = 15:16)
print(matpoints(1:4, 2:5))
print(par("usr"))
#-- matplot-add
plot(1:4)
matplot(matrix(1:8, 4), type = "l", add = TRUE)
print(par("usr"))
#-- matplot-row-count
matplot(1:2, matrix(1:6, 3))
#-- layout-span
n <- layout(matrix(c(2, 1, 3, 3), 2, byrow = TRUE))
print(n)
print(typeof(n))
print(par(c("mfrow", "mfcol", "cex", "mfg", "page")))
for (i in 1:4) {
  plot(1:3, (1:3) * i)
  print(par(c("mfg", "usr", "fig", "page")))
}
#-- layout-weights
layout(matrix(c(1, 1, 2, 3), 2, byrow = TRUE), widths = c(1, 2), heights = c(1, 2))
plot(1:4)
print(par(c("fig", "fin", "pin", "usr")))
plot(1:3)
print(par(c("fig", "mfg", "usr")))
#-- layout-hole-reset
print(layout(matrix(c(1, 0, 2, 2), 2)))
plot(1:2)
plot(1:3)
print(par(c("mfg", "page")))
par(mfrow = c(1, 1))
plot(3:5)
print(par(c("mfg", "page", "usr")))
#-- layout-gap
layout(matrix(c(1, 3), 1))
#-- plot-log-x
plot(c(1, 10, 100), 1:3, log = "x")
print(par(c("usr", "xlog", "ylog")))
plot(1:3)
print(par(c("usr", "xlog", "ylog")))
#-- plot-log-y
plot(c(2, 3, 5), log = "y", ylim = c(0.01, 10))
print(par(c("usr", "xlog", "ylog")))
plot(rep(10, 3), log = "y")
print(par("usr"))
#-- plot-log-xy
plot(c(0.1, 1, 10), c(10, 100, 1000), log = "xy", type = "b")
print(par(c("usr", "xlog", "ylog")))
print(legend("topright", c("x", "y"), plot = FALSE))
#-- plot-log-omit
tryCatch(suppressWarnings({
  plot(c(0, 1, 10), c(-1, 2, 30), log = "xy")
  print(par("usr"))
}), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- plot-log-negative-limit
tryCatch({
  plot(1:3, log = "y", ylim = c(-1, 10))
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- plot-title-style
plot(1:4, main = "Heading", sub = "Sub", xlab = "x", ylab = "y",
     col.main = "blue", col.sub = "red", col.lab = 3, font.main = 3, cex.main = 1.5)
print(par(c("col.main", "col.sub", "col.lab", "font.main", "cex.main")))
#-- title-style
plot(1:3)
print(title("Main", "Caption", "X", "Y", col.main = 2, col.lab = "blue",
            col.sub = "green", font.main = 4, cex.main = 2))
print(par("usr"))
#-- legend-panel
layout(matrix(1:4, 2))
plot(1:4)
print(legend("right", c("AV", "Total"), inset = c(0.05, 0.1), lty = 1:2, pch = 1:2))
print(par("usr"))
#-- legend-invalid-position
tryCatch({
  plot(1:3)
  legend("invalid", "a")
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- matlines-no-plot
tryCatch({
  matlines(1:4)
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- matpoints-no-plot
tryCatch({
  matpoints(1:4)
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- matplot-y-log
matplot(y = matrix(c(1, 10, 100, 2, 3, 4), 3), log = "y", type = "l")
print(par(c("usr", "xlog", "ylog")))
#-- layout-vector
layout(1:2)
plot(1:2, log = "x")
print(par(c("mfrow", "mfg", "usr", "xlog")))
plot(2:4)
print(par(c("mfg", "usr", "xlog")))
#-- plot-log-axes
plot(c(1, 10, 100), 1:3, log = "xy")
print(par(c("xaxp", "yaxp", "cxy")))
print(axis(1))
print(axis(2))
print(axis(3, at = c(1, 10, 100)))
points(10, 2)
text(10, 2, "mid")
abline(v = 10)
plot(1:3, log = "x", xlim = c(0.1, 1000))
print(par(c("xaxp", "yaxp", "usr")))
#-- plot-log-all-omitted
tryCatch(suppressWarnings({
  plot(-1:-3, log = "y")
}), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- legend-fill-symbols
matplot(matrix(1:6, 3), pch = 21:22, bg = c("red", "blue"))
print(legend("topright", c("a", "b"), pch = 21:22, pt.bg = c("red", "blue")))
print(legend(2, legend = "xy", plot = FALSE))
#-- legend-text-start-rounding
plot(1:10)
print(legend("topright", c("aa", "b"), fill = c("red", "blue"), title = "T")$text$x)
print(legend(3.3, 7.1, c("aa", "b"), lty = 1, fill = 2)$text$x)
#-- legend-width-to-the-last-bit
plot(1:10); options(digits = 15)
for (k in c(0.7, 1, 1.3)) {
  print(legend("topleft", c("a", "bb"), pch = 1, lty = 1, cex = k)$rect$w)
  print(legend("topleft", c("a", "bb"), pch = 1, lty = 1, fill = 2, cex = k)$rect$w)
  print(legend("topleft", c("a", "bb"), lty = 1, ncol = 2, cex = k)$text$x)
}
#-- legend-two-corners-columns
plot(1:10)
print(legend(c(2, 5), c(3, 8), c("a", "b", "c"), fill = 2:4, ncol = 2))
#-- legend-na-label
plot(1:10)
print(legend("topright", legend = c("a", NA), lty = 1)$rect$w)
print(legend("topright", legend = c(1.5, NA), lty = 1)$rect$w)
#-- legend-pch-first-string
plot(1:10); legend("topleft", c("a", "b"), pch = c("ab", "c"))
#-- legend-text-width-negative
plot(1:10); legend("topright", c("a", "bb"), text.width = -1)
#-- matplot-type-letters
matplot(cbind(1:3, 3:1, 2:4), type = "lp"); print(par("usr"))
matplot(cbind(1:3, 3:1), type = "bogus")
#-- matplot-type-bad-first
tryCatch({
  matplot(cbind(1:3, 3:1), type = "z")
}, error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- log-axis-values
f <- function(a, b) { plot(c(a, b), 1:2, log = "x"); axis(1) }
print(f(3, 50)); print(f(3, 30)); print(f(0.3, 5)); print(f(1.5, 15)); print(f(2, 300)); print(f(3, 3000)); print(f(2, 20000)); print(f(8, 20)); print(f(0.5, 2000))
