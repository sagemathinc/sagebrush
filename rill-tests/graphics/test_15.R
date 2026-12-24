# hist(), barplot(), boxplot(), legend() and text(): arguments only read for drawing, reversed limits, missing and very
# large values (R 4.5.3; ?hist, ?barplot, ?boxplot, ?legend, ?text).

#-- unused-barplot
s <- function(n, v) { cat(n, ""); v }
for (p in c(FALSE, TRUE)) { r <- barplot(1:3, names.arg = s("names.arg", 1:3), border = s("border", 1), main = s("main", "m"), xlab = s("xlab", "x"), ylab = s("ylab", "y"), beside = s("beside", FALSE), horiz = s("horiz", FALSE), xlim = s("xlim", c(0, 4)), ylim = s("ylim", c(0, 4)), col = s("col", 2), width = s("width", 1), space = s("space", 0.2), plot = s("plot", p)); cat("\n") }
for (p in c(FALSE, TRUE)) { r <- barplot(matrix(1:4, 2), beside = s("beside", TRUE), horiz = s("horiz", FALSE), col = s("col", 2), plot = s("plot", p)); cat("\n") }
for (p in c(FALSE, TRUE)) { r <- barplot(matrix(1:4, 2), beside = s("beside", TRUE), col = s("col", 2), space = s("space", c(0, 1)), plot = s("plot", p)); cat("\n") }
cat(barplot(1:3, main = stop("a"), xlab = stop("b"), sub = stop("c"), border = stop("d"), names.arg = 1:7, beside = stop("e"), density = stop("f"), angle = stop("g"), axes = stop("h"), axisnames = stop("i"), cex.names = stop("j"), cex.axis = stop("k"), xpd = stop("l"), axis.lty = stop("m"), add = stop("n"), ann = stop("o"), args.legend = stop("p"), plot = FALSE), "\n")
for (k in c("col", "horiz", "xlim", "ylim")) tryCatch(do.call(barplot, setNames(list(quote(1:3), quote(stop("read")), FALSE), c("height", k, "plot"))), error = function(e) cat(k, conditionMessage(e), "\n"))
#-- unused-hist
s <- function(n, v) { cat(n, ""); v }
for (p in c(FALSE, TRUE)) { h <- suppressWarnings(hist(1:3, ylab = s("ylab", "y"), xlab = s("xlab", "x"), main = s("main", "m"), border = s("border", 1), col = s("col", 2), xlim = s("xlim", c(0, 4)), ylim = s("ylim", c(0, 4)), plot = s("plot", p), right = s("right", TRUE), include.lowest = s("include.lowest", TRUE), freq = s("freq", TRUE), breaks = s("breaks", 3))); cat("\n") }
cat(suppressWarnings(hist(1:3, main = stop("a"), xlab = stop("b"), ylab = stop("c"), col = stop("d"), border = stop("e"), xlim = stop("f"), ylim = stop("g"), plot = FALSE))$counts, "\n")
tryCatch(hist("a", breaks = stop("read")), error = function(e) cat(conditionMessage(e), "\n"))
#-- unused-hist-not-given
f <- function(x, col) hist(x, col = col, plot = FALSE)$counts; f(1:3)
#-- unused-boxplot
s <- function(n, v) { cat(n, ""); v }
for (p in c(FALSE, TRUE)) { b <- boxplot(1:3, at = s("at", 1), ann = s("ann", TRUE), add = s("add", FALSE), horizontal = s("horizontal", FALSE), outline = s("outline", TRUE), border = s("border", 1), log = s("log", ""), varwidth = s("varwidth", FALSE), width = s("width", NULL), notch = s("notch", FALSE), col = s("col", 1), pars = s("pars", NULL), plot = s("plot", p), range = s("range", 1.5), names = s("names", "a"), ylim = s("ylim", c(0, 4)), main = s("main", "m")); cat("\n") }
y <- 1:4; g <- c(1, 1, 2, 2)
for (p in c(FALSE, TRUE)) { b <- boxplot(y ~ g, border = s("border", 1), col = s("col", 1), range = s("range", 1.5), names = s("names", c("a", "b")), ylim = s("ylim", c(0, 4)), main = s("main", "m"), plot = s("plot", p)); cat("\n") }
for (h in c(FALSE, TRUE)) { boxplot(y ~ g, main = s("main", "m"), xlab = s("xlab", "x"), horizontal = s("horizontal", h), plot = FALSE); boxplot(y ~ g, main = s("main", "m"), ylab = s("ylab", "y"), horizontal = s("horizontal", h), plot = FALSE); cat("\n") }
cat(boxplot(1:3, col = stop("a"), border = stop("b"), at = stop("c"), horizontal = stop("d"), add = stop("e"), pars = stop("f"), log = stop("g"), notch = stop("h"), plot = FALSE)$n, "\n")
tryCatch(boxplot(y ~ g, horizontal = stop("read"), plot = FALSE), error = function(e) cat(conditionMessage(e), "\n"))
cat(boxplot(y ~ g, horizontal = stop("read"), xlab = "x", ylab = "y", plot = FALSE)$n, "\n")
#-- hist-both-na
say <- function(e) cat(conditionMessage(e), "\n")
for (v in list(NA, NaN, NA_character_)) { tryCatch(hist(1:3, probability = TRUE, freq = v), error = say); tryCatch(hist(1:3, probability = v, freq = FALSE, plot = FALSE), error = say) }
#-- hist-break-twice
for (b in list(c(1, 2, 2, 3), c(1, 1, 2, 3))) { tryCatch(hist(1:3, breaks = b, probability = TRUE), error = function(e) cat(conditionMessage(e), "\n")); h <- hist(1:3, breaks = b, ylim = c(0, 1)); print(h$density); print(par("usr")) }
#-- hist-na-colour
for (k in list(NA, c(NA, "red"), "0", 0)) { h <- hist(1:3, col = k, border = "0"); cat(h$counts, par("usr"), "\n") }
#-- barplot-reversed
for (h in c(FALSE, TRUE)) for (l in list(c(4, 0), c(3.7, -0.2), c(-1, -3))) { barplot(1:3, xlim = l, horiz = h); print(par("usr")); print(par("xaxp")); barplot(1:3, ylim = l, horiz = h); print(par("usr")); print(par("yaxp")) }
barplot(1:3, xlim = c(4, 0)); r <- curve(x^2, add = TRUE); print(r$x[1:2])
#-- barplot-huge-spaces
for (s in list(c(1e17, 0, -1e17), c(1e16, 0.2, 0.2), c(1, NaN, 1), c(1, Inf, -Inf), c(1, NA, 1))) print(as.vector(barplot(1:3, space = s, plot = FALSE)), digits = 17)
print(as.vector(barplot(1:3, width = c(1, Inf, 1), plot = FALSE)))
print(as.vector(barplot(1:2, width = c(1e308, 1e308), space = -0.5, plot = FALSE)), digits = 15)
#-- barplot-spaces-drawn
for (s in list(c(1, NaN, 1), c(1, Inf, 1))) { tryCatch(barplot(1:3, space = s), error = function(e) cat(conditionMessage(e), "\n")); barplot(1:3, space = s, xlim = c(0, 5), names.arg = 1:3); print(par("usr")) }
#-- barplot-main-list
cat(barplot(1:3, plot = FALSE, main = list("Main", cex = 2)), "\n")
#-- box-large
for (x in list(c(1, 2, 3, 4, 2^1023), 2^1023, -2^1023, c(1, 2^1023), c(1, 2, 3, 1.7e308), c(-1.7e308, 1.7e308))) { b <- boxplot(x, plot = FALSE); print(b$stats[, 1]); print(b$conf[, 1]); print(b$out) }
boxplot(c(1, 2, 3, 4, 2^1023)); print(par("usr"))
#-- box-logical-colours
for (k in list(FALSE, TRUE, NA, c(TRUE, FALSE), "0")) { boxplot(1:3, border = k); print(par("usr")); boxplot(1:3, 4:6, col = k); print(par("usr")) }
#-- box-formula-only
x <- list(1:3, 4:6)
for (v in list(NULL, 1, NA, FALSE, "x")) { b <- boxplot(x, data = v, subset = v, na.action = v, drop = v, sep = v, lex.order = v, plot = FALSE); cat(b$n, b$names, "\n") }
b <- boxplot(1:3, 4:6, subset = NULL, plot = FALSE); print(b$names); boxplot(x, data = NULL); print(par("usr"))
#-- box-ann
say <- function(e) cat(conditionMessage(e), "\n")
plot(1:5); boxplot(1:5, at = 3, add = TRUE, ann = TRUE, main = "OVER", xlab = "LAB"); print(par("usr")); boxplot(1:5, ann = FALSE); print(par("usr"))
for (v in list(NA, NULL, c(TRUE, FALSE))) tryCatch(boxplot(1:5, at = 3, add = TRUE, ann = v, main = "M"), error = say)
#-- legend-huge
plot(1:3); for (k in c(1e307, 1e308)) { print(unlist(legend("top", "a", plot = FALSE, cex = k))); print(unlist(legend(1, 2, c("a", "b"), plot = FALSE, cex = k))); print(unlist(legend("topleft", "a", plot = FALSE, cex = k))) }
#-- legend-lty-na
plot(1:3); for (k in list(c(NA, "solid"), c("blank", NA), NA_character_, c(NA, 1))) cat(legend("top", c("a", "b"), lty = k)$rect$w, "")
tryCatch(legend("top", c("a", "b"), lty = NA_real_), error = function(e) cat(conditionMessage(e), "\n"))
#-- legend-plot-values
plot(1:3); say <- function(e) cat(conditionMessage(e), "\n")
for (k in list(2, 0, -1, 0.5, 1i, TRUE)) cat(round(legend("top", "a", plot = k)$rect$w, 5), "\n")
for (k in list(NA, NaN, logical(0), "TRUE", NULL, c(TRUE, FALSE))) tryCatch(legend("top", "a", plot = k), error = say)
#-- text-nothing
plot(1:3); say <- function(e) cat(conditionMessage(e), "\n")
tryCatch(text(numeric(0), numeric(0)), error = say); tryCatch(text(numeric(0)), error = say); tryCatch(text(numeric(0), numeric(0), character(0)), error = say)
tryCatch(text(numeric(0), numeric(0), "a"), error = say); tryCatch(text(numeric(0), numeric(0), NULL), error = say)
#-- legend-huge-from
plot(1:3); top <- .Machine$double.xmax / 12
for (k in top * c(1 - 2^-52, 1)) print(unlist(legend("top", "a", plot = FALSE, cex = k)))
#-- barplot-infinite-places
for (s in list(c(1, Inf, 1), c(1, 1, Inf), c(1, 1, NaN))) { b <- barplot(1:3, space = s, xlim = c(0, 5), names.arg = c("a", "b", "c")); print(as.vector(b)); print(par("usr")) }
say <- function(e) cat(conditionMessage(e), "|", par("usr"), "\n")
tryCatch(barplot(1:2, space = c(Inf, 1), xlim = c(0, 5), names.arg = 1:2), error = say)
tryCatch(barplot(1:2, width = c(1, Inf), xlim = c(0, 5), names.arg = 1:2), error = say)
barplot(1:2, space = c(Inf, 1), xlim = c(0, 5)); print(par("usr"))
#-- barplot-sum-halves
for (s in list(c(2^64, 0, -2^64), c(2^64, 2, -2^64), c(2^64, 4, -2^64), c(-2^64, 0, 2^64))) print(as.vector(barplot(1:3, space = s, plot = FALSE)), digits = 17)
