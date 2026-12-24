# The second reading of barplot(), hist(), boxplot(), text() and legend(): what is read first, arguments passed on without
# having been given, and very large sizes (R 4.5.3).

#-- text-null-labels
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "\n") }
plot(1:3)
z(text(1:3, 1:3, labels = NULL)); z(text(1:3, labels = NULL)); z(text(1:3, 1:3, NULL, col = "bad")); z(text(1:3, 1:3, character(0))); z(text(numeric(0), numeric(0), NULL))
#-- not-given-passed-on
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
f <- function(x, a) hist(x, ylab = a); z(f(1:3))
f <- function(x, a) hist(x, probability = a); z(f(1:3))
f <- function(x, a) hist(x, breaks = c(0, 1, 6), probability = a); z(f(1:5))
f <- function(x, a) hist(x, freq = FALSE, probability = a, ylab = a); z(f(1:5))
f <- function(x, a) hist(x, probability = (a)); z(f(1:3))
f <- function(x, a) hist(x, breaks = a); z(f(1:3))
f <- function(x, a) hist(x, freq = a); z(f(1:3))
f <- function(x, a = b, b) hist(x, probability = a); z(f(1:3))
f <- function(x, a = stop("default")) hist(x, probability = a); z(f(1:3))
g <- function(x, q) boxplot(x, names = q); f <- function(x, a) g(x, a); z(f(list(1:3, 2:4))); z(f(1:3))
f <- function(x, a) boxplot(x, names = a, plot = FALSE)$names; print(f(list(a = 1:3, b = 2:4))); print(f(list(1:3, 2:4))); print(f(1:3))
f <- function(x, a) boxplot(x, col = a); z(f(1:3))
f <- function(x, a) boxplot(x, sep = a); z(f(1:3))
y <- c(1, 2, 3, 4, 5, 7); g <- c(1, 1, 1, 2, 2, 2)
f <- function(a) boxplot(y ~ g, names = a, sep = a); z(f())
f <- function(x, a) barplot(x, angle = a, cex.names = a, axis.lty = a); z(f(1:3))
f <- function(x, a) barplot(x, beside = a); z(f(1:3)); z(f(matrix(1:4, 2)))
f <- function(x, a) barplot(x, names.arg = a); z(f(1:3))
#-- legend-huge-empty
plot(1:3); show <- function(...) print(unlist(legend(..., plot = FALSE)))
show("top", "", cex = 1e308); show("top", c("", NA), cex = 1e308); show("top", NA_character_, cex = 1e308)
show("top", NA_character_, title = "", cex = 1e308); show("top", NA_character_, title = "T", cex = 1e308); show("top", "", title = "T", cex = 1e308)
show(1, 2, c("", ""), ncol = 2, cex = 1e308); show("top", "", pch = 1, lty = 1, cex = 1e308)
#-- hist-reading-order
r <- function(n, v) { cat(n, ""); v }
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "\n") }
h <- function(b, ...) z(suppressWarnings(hist(r("x", c(1, 2, 2, 3, 5)), right = r("right", TRUE), include.lowest = r("lowest", TRUE), breaks = r("breaks", b), ...)))
h(c(0, 2, 4, 6), probability = r("prob", TRUE), plot = r("plot", FALSE))
h(c(0, 2, 4, 6), freq = r("freq", FALSE), probability = r("prob", TRUE), plot = r("plot", TRUE))
h(c(0, 6), plot = stop("plot")); h(c(0, 2), plot = stop("plot"))
h(3, probability = r("prob", TRUE), plot = r("plot", FALSE))
h("Sturges", freq = r("freq", FALSE), probability = r("prob", TRUE), plot = r("plot", TRUE))
z(hist(r("x", c(1, 2, 2, 3, 5)), right = r("right", TRUE), include.lowest = r("lowest", TRUE), probability = r("prob", TRUE), plot = r("plot", TRUE)))
#-- hist-not-numeric
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "\n") }
for (x in list(factor("a"), data.frame(a = 1), as.difftime(1:3, units = "days"), NULL, "a", list(1), sum)) { z(hist(x, breaks = stop("m"))); z(hist(x, plot = stop("m"))) }
z(hist(1:3, breaks = stop("m")))
#-- barplot-height-error-first
r <- function(n, v) { cat(n, ""); v }
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "\n") }
b <- function(x) {
  z(barplot(x, col = stop("m"))); z(barplot(x, beside = stop("m"))); z(barplot(x, xlim = stop("m"))); z(barplot(x, main = stop("m")))
  z(barplot(x, names.arg = stop("m"))); z(barplot(x, width = stop("m"))); z(barplot(x, plot = NA))
  z(barplot(x, col = r("col", 1), names.arg = r("names", 1), space = r("space", 1), width = r("width", 1), plot = r("plot", TRUE)))
  z(barplot(x, col = r("col", 1), names.arg = r("names", 1), space = r("space", 1), width = r("width", 1), plot = r("plot", FALSE)))
}
b(NULL); b(factor("a")); b(data.frame(a = 1)); b(array(1:8, c(2, 2, 2))); b(sum)
z(barplot(table(c(1, 1, 2)), beside = stop("m"))); z(barplot(matrix(1:4, 2), beside = stop("m"))); z(barplot(1:3, col = stop("m")))
#-- barplot-height-kinds
z <- function(x) { r <- tryCatch({ b <- barplot(x, col = stop("m")); "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "\n") }
 z(as.Date("2020-01-01")); z(as.difftime(1:3, units = "days")); z(I(1:3)); z(ordered("a"))
z(c(a = 1, b = 2)); z(table(c(1, 1, 2))); z(matrix(1:4, 2)); z(array(1:3)); z(1:3)
#-- barplot-space-table
z <- function(x) { r <- tryCatch({ format(suppressWarnings(x)) }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
x <- table(c("p", "q", "q")); y <- table(c("a", "b", "b", "c")); one <- table("a"); M <- matrix(1:6, 2)
for (n in 2:4) z(barplot(1:n, space = x))
z(barplot(1:3, space = x, plot = FALSE)); z(barplot(1:3, space = y)); z(barplot(1:3, space = one)); z(barplot(1:3, space = matrix(c(0.1, 0.2), 1))); z(barplot(1:3, space = array(0.2)))
z(barplot(M, space = x)); z(barplot(M, space = x, beside = TRUE)); z(barplot(M[, 1:2], space = x))
z(barplot(1:3, width = x)); z(barplot(1:3, width = y)); z(barplot(1:3, width = one)); z(barplot(1:3, width = x, space = x)); z(barplot(1:2, width = x, space = x)); z(barplot(1:3, width = x, space = y)); z(barplot(1:3, width = y, space = x))
#-- hist-freq-table
z <- function(...) { r <- tryCatch({ format(suppressWarnings(hist(c(1, 2, 2, 5), ...))$density) }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "|", format(par("usr")), "\n") }
x <- table(c("p", "q", "q")); one <- table("a"); none <- table(character(0))
z(freq = x); z(probability = x); z(breaks = c(0, 1, 6), freq = x); z(breaks = c(0, 1, 6), probability = x)
z(freq = x, plot = FALSE); z(probability = x, plot = FALSE); z(freq = one); z(probability = one); z(freq = none); z(probability = none); z(breaks = c(0, 1, 6), freq = none); z(breaks = c(0, 1, 6), probability = none)
z(freq = structure(1, class = "own")); z(freq = I(TRUE)); z(freq = I(NA)); z(freq = factor("a")); z(freq = array(c(1, 0))); z(probability = array(0))
#-- hist-freq-and-probability
z <- function(f, p) cat(tryCatch({ suppressWarnings(hist(c(1, 2, 2, 5), freq = f, probability = p, plot = FALSE)); "done" }, error = function(e) conditionMessage(e)), "\n")
z(TRUE, 1); z(TRUE, 2); z(2, 2); z(TRUE, "TRUE"); z(TRUE, "T"); z("T", "T"); z(TRUE, c(2, 1)); z(FALSE, c(2, 1)); z(c(1, 2), c(2, 1)); z(c(1, 2), 2)
z(TRUE, c(NA, TRUE)); z(TRUE, c(NA, FALSE)); z(NA, 1); z(1, NaN); z("a", NaN); z(numeric(0), NA); z(TRUE, table(c("p", "q", "q"))); z(1i, 1i)
#-- barplot-sums-rounded
for (s in list(c(2^64, 0.5, -2^64), c(2^64, 2^-52, -2^64), c(2^64, -0.25, -2^64), c(-2^64, -1.5, 2^64), c(-1.7e308, -1.7e308, 1.7e308), c(1.7e308, 1.7e308, -1.7e308))) print(as.vector(barplot(1:3, space = s, plot = FALSE)), digits = 15)
#-- barplot-width-mean
for (w in list(c(0.1, 0.2, 0.4), c(1e308, 1e308, -1e308), 1:5, c(2147483647L, 2147483647L, 2147483647L))) print(as.vector(barplot(seq_along(w), width = w, plot = FALSE)), digits = 15)
#-- barplot-widths-cancel
for (w in list(c(1e17, -1e17, 1), c(1e17, 1, -1e17), c(1e16, 1.5, -1e16, 3), c(1e17, -1e17, 1, 0.3))) print(as.vector(barplot(seq_along(w), width = w, plot = FALSE)), digits = 15)
#-- barplot-formula-not-one
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "\n") }
d <- data.frame(y = c(3, 1), g = c("a", "b"))
z(barplot(formula = 1:3)); z(barplot(formula = stop("m"))); z(barplot(data = d, formula = y ~ g)); z(barplot(data = d))
#-- text-nothing-colour
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "\n") }
plot(1:3)
for (l in list(NULL, "a")) { z(text(numeric(0), numeric(0), labels = l, col = "bad")); z(text(numeric(0), labels = l, col = "bad")); z(text(numeric(0), numeric(0), l, col = -1)); z(text(numeric(0), numeric(0), l, col = c("red", "bad"))); z(text(numeric(0), numeric(0), l, col = c("red", "blue"))); z(text(numeric(0), numeric(0), l, col = factor("a"))) }
z(text(1:3, labels = NULL, col = factor("a"))); z(text(numeric(0), numeric(0), character(0), col = "bad")); z(text(numeric(0), numeric(0), col = "bad"))
#-- mtext-nothing
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "\n") }
z(mtext(character(0))); plot(1:3)
z(mtext(character(0))); z(mtext(numeric(0))); z(mtext(factor(character(0)))); z(mtext(NULL)); z(mtext(character(0), side = 7)); z(mtext(character(0), col = "bad")); z(mtext(NULL, col = "bad")); z(mtext(NULL, side = 7))
#-- mtext-nothing-stops
plot(1:3)
mtext(character(0))
#-- hist-freq-factor
z <- function(f, p) cat(tryCatch({ suppressWarnings(hist(c(1, 2, 2, 5), freq = f, probability = p, plot = FALSE)); "done" }, error = function(e) conditionMessage(e)), "\n")
z(factor(1), 1); z(factor(1), 2); z(factor(1), TRUE); z(factor(TRUE), TRUE); z(1, factor(1)); z(TRUE, factor(2)); z(factor(c(1, 2)), 2); z(factor(NA), 1); z(factor(1), NA); z(factor(1), "1"); z(factor(0.1 + 0.2), 0.3); z(ordered(1), 1); z(ordered(1), 2); z(factor("NA"), NA); z(factor(1), logical(0))
cat(tryCatch(hist(c(1, 2, 2, 5), freq = factor(1), probability = 2), error = function(e) conditionMessage(e)), "\n")
#-- barplot-stops-first
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "\n") }
F <- function(a) barplot(1:3, add = a); z(F()); z(barplot(1:3, add = stop("m")))
F <- function(a) barplot(1:3, xpd = a); z(F()); z(barplot(1:3, xpd = stop("m")))
F <- function(a) barplot(1:3, axisnames = a); z(F()); z(barplot(1:3, axisnames = stop("m")))
F <- function(a) barplot(1:3, legend.text = a); z(F()); z(barplot(1:3, legend.text = stop("m")))
F <- function(a) barplot(1:3, log = a); z(F()); z(barplot(1:3, log = stop("m")))
F <- function(a) barplot(1:3, offset = a); z(F()); z(barplot(1:3, offset = stop("m")))
F <- function(a) barplot(1:3, axes = a); z(F()); z(barplot(1:3, axes = stop("m")))
F <- function(a) barplot(1:3, ann = a); z(F()); z(barplot(1:3, ann = stop("m")))
F <- function(a) barplot(1:3, sub = a); z(F()); z(barplot(1:3, sub = stop("m")))
F <- function(a) barplot(1:3, cex.axis = a); z(F()); z(barplot(1:3, cex.axis = stop("m")))
F <- function(a) barplot(1:3, density = a); z(F()); z(barplot(1:3, density = stop("m")))
F <- function(a) barplot(1:3, las = a); z(F()); z(barplot(1:3, las = stop("m")))
F <- function(a) barplot(1:3, border = a); z(F()); z(barplot(1:3, border = stop("m")))
F <- function(a) barplot(1:3, main = a); z(F()); z(barplot(1:3, main = stop("m")))
F <- function(a) barplot(1:3, xlab = a); z(F()); z(barplot(1:3, xlab = stop("m")))
F <- function(a) barplot(1:3, col = a); z(F()); z(barplot(1:3, col = stop("m")))
F <- function(a) barplot(1:3, inside = a, args.legend = a, angle = a, cex.names = a, axis.lty = a); z(F())
F <- function(a) barplot(c(a = 1), cex.names = a); z(F()); F <- function(a) barplot(1:3, names.arg = 1:3, axis.lty = a); z(F())
F <- function(a) barplot(1:3, add = a, plot = FALSE); z(F())
F <- function(a) barplot(1:3, xpd = a, plot = FALSE); z(F())
F <- function(a) barplot(1:3, axisnames = a, plot = FALSE); z(F())
F <- function(a) barplot(1:3, log = a, plot = FALSE); z(F())
F <- function(a) barplot(1:3, offset = a, plot = FALSE); z(F())
F <- function(a) barplot(1:3, ann = a, plot = FALSE); z(F())
F <- function(a) barplot(1:3, density = a, plot = FALSE); z(F())
r <- function(n, v) { cat(n, ""); v }
z(barplot(1:3, foo = stop("foo"), xpd = r("xpd", TRUE), offset = r("offset", 0), log = r("log", ""), axisnames = r("axisnames", TRUE), names.arg = r("names", 1:3), col = r("col", 1), legend.text = r("legend", NULL), add = r("add", FALSE)))
z(barplot(NULL, axisnames = stop("m"))); z(barplot(NULL, log = stop("m"))); z(barplot(NULL, add = stop("m")))
#-- hist-stops-first
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "\n") }
F <- function(a) hist(c(1, 2, 2, 5), fuzz = a); z(F()); z(hist(c(1, 2, 2, 5), fuzz = stop("m")))
F <- function(a) hist(c(1, 2, 2, 5), nclass = a); z(F()); z(hist(c(1, 2, 2, 5), nclass = stop("m")))
F <- function(a) hist(c(1, 2, 2, 5), density = a); z(F()); z(hist(c(1, 2, 2, 5), density = stop("m")))
F <- function(a) hist(c(1, 2, 2, 5), axes = a); z(F()); z(hist(c(1, 2, 2, 5), axes = stop("m")))
F <- function(a) hist(c(1, 2, 2, 5), labels = a); z(F()); z(hist(c(1, 2, 2, 5), labels = stop("m")))
F <- function(a) hist(c(1, 2, 2, 5), las = a); z(F()); z(hist(c(1, 2, 2, 5), las = stop("m")))
F <- function(a) hist(c(1, 2, 2, 5), xlab = a); z(F()); z(hist(c(1, 2, 2, 5), xlab = stop("m")))
F <- function(a) hist(c(1, 2, 2, 5), main = a); z(F()); z(hist(c(1, 2, 2, 5), main = stop("m")))
F <- function(a) hist(c(1, 2, 2, 5), col = a); z(F()); z(hist(c(1, 2, 2, 5), col = stop("m")))
F <- function(a) hist(c(1, 2, 2, 5), border = a); z(F()); z(hist(c(1, 2, 2, 5), border = stop("m")))
F <- function(a) hist(c(1, 2, 2, 5), fuzz = a, plot = FALSE); z(F())
F <- function(a) hist(c(1, 2, 2, 5), nclass = a, plot = FALSE); z(F())
F <- function(a) hist(c(1, 2, 2, 5), warn.unused = a, plot = FALSE); z(F())
F <- function(a) hist(1:3, angle = a); z(F())
r <- function(n, v) { cat(n, ""); v }
z(suppressWarnings(hist(c(1, 2, 2, 5), foo = stop("foo"), xlim = r("xlim", 0:1), right = r("right", TRUE), fuzz = r("fuzz", 1e-7), nclass = r("nclass", NULL), include.lowest = r("lowest", TRUE), ylim = r("ylim", 0:1), plot = r("plot", TRUE), freq = r("freq", TRUE))))
z(suppressWarnings(hist(c(1, 2, 2, 5), breaks = 0:6, include.lowest = r("lowest", TRUE), right = r("right", TRUE), fuzz = r("fuzz", 1e-7), nclass = r("nclass", NULL), labels = stop("labels"))))
#-- text-stops-first
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "\n") }
r <- function(n, v) { cat(n, ""); v }
z(text(1:3, col = stop("m"))); plot(1:3)
F <- function(a) text(1:3, col = a); z(F()); F <- function(a) text(1:3, pos = a); z(F()); z(text(1:3, srt = stop("m")))
z(text(col = r("col", 1), cex = r("cex", 1), adj = r("adj", 0), labels = r("labels", 1:3), y = r("y", 1:3), x = r("x", 1:3)))
#-- barplot-space-names
m <- matrix(1:6, 3); s <- c(a = 0.1, b = 0.4); w <- c(p = 1, q = 2); x <- table(g = c("p", "q", "q"))
for (b in list(barplot(m, space = s), barplot(m, space = x), barplot(m, space = s, width = w), barplot(m, width = w), barplot(m, space = x, plot = FALSE), barplot(m, space = s, horiz = TRUE), barplot(m, space = c(a = 0.1)), barplot(m[, 1, drop = FALSE], space = c(a = 0.1)), barplot(m, space = array(c(0.1, 0.4))), barplot(m, space = matrix(c(0.1, 0.4), 1, dimnames = list("r", c("u", "v")))), barplot(m, space = structure(c(0.1, 0.4), names = c("a", NA))), barplot(m, space = s, beside = TRUE), barplot(1:2, space = s), barplot(cbind(m, m), space = s))) print(b)
#-- sapply-other-form
z <- function(x) { r <- tryCatch({ x; "done" }, error = function(e) paste("error:", conditionMessage(e))); cat("|", r, "\n") }
for (r in list(sapply(FUN = barplot, X = list(1:3, 1:2)), sapply(list(1:3), "barplot"), sapply(FUN = barplot, plot = FALSE, X = list(1:3)))) print(r)
h <- sapply(FUN = hist, plot = FALSE, simplify = FALSE, X = list(c(1, 2, 2, 5))); print(h[[1]]$counts); b <- sapply(FUN = "boxplot", plot = FALSE, simplify = FALSE, X = list(1:5)); print(b[[1]]$stats)
z(sapply(FUN = plot, X = list(1:3))); z(sapply(X = list(1:3), FUN = barplot, col = stop("m"))); barplot.default <- function(...) cat("own\n"); z(sapply(FUN = barplot, X = list(1:3)))
