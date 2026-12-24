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
