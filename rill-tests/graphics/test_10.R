# Base graphics: the limits of what hist() counts in a cell, of the axes' ticks, of an arrow's length, of a window's
# width and of the margins, each a little inside and a little outside (R 4.5.3).

#-- hist-edge-1
f <- function(b, x, edge, by) for (k in c(0.99, 1.01)) cat(tryCatch(hist(c(x, edge + k * 1e-7 * by), breaks = b, plot = FALSE)$counts, error = function(e) cat(conditionMessage(e), "")), "\n")
f(c(0, 4), c(1, 2), 4, 3)
#-- hist-edge-2
f <- function(b, x, edge, by) for (k in c(0.99, 1.01)) cat(hist(c(x, edge + k * 1e-7 * by), breaks = b, plot = FALSE)$counts, "\n")
f(c(0, 1, 11), c(0.5, 7.5), 1, 7)
f(c(0, 5, 11), c(1, 10.5), 5, 9.5)
#-- hist-edge-3
f <- function(b, x, edge, by) for (k in c(0.99, 1.01)) cat(hist(c(x, edge + k * 1e-7 * by), breaks = b, plot = FALSE)$counts, "\n")
f(c(0, 1, 11, 111), c(0.5, 37.5), 1, 1)
f(c(0, 10, 13, 113), c(0.5, 37.5), 13, 3)
#-- hist-edge-4
f <- function(b, x, edge, by) for (k in c(0.99, 1.01)) cat(hist(c(x, edge + k * 1e-7 * by), breaks = b, plot = FALSE)$counts, "\n")
f(c(0, 2, 3, 23, 123), c(0.5, 77.5), 2, 1)
f(c(0, 20, 23, 28, 123), c(0.5, 77.5), 23, 3)
#-- hist-edge-5
f <- function(b, x, edge, by) for (k in c(0.99, 1.01)) cat(hist(c(x, edge + k * 1e-7 * by), breaks = b, plot = FALSE)$counts, "\n")
f(c(0, 2, 3, 23, 123, 323), c(0.5, 277.5), 2, 20)
f(c(0, 7, 9, 14, 123, 323), c(0.5, 277.5), 9, 7)
#-- hist-edge-6
f <- function(b, x, edge, by) for (k in c(0.99, 1.01)) cat(hist(c(x, edge + k * 1e-7 * by), breaks = b, plot = FALSE)$counts, "\n")
f(c(0, 2, 3, 23, 123, 323, 325), c(0.5, 277.5), 2, 11)
#-- hist-edge-ends
f <- function(b, x) tryCatch(cat(hist(x, breaks = b, plot = FALSE)$counts, "\n"), error = function(e) cat(conditionMessage(e), "\n"))
f(c(0, 10, 13, 113), c(-0.99e-7 * 3, 5, 50)); f(c(0, 10, 13, 113), c(-1.01e-7 * 3, 5, 50))
f(c(0, 10, 13, 113), c(5, 113 + 0.99e-7 * 3)); f(c(0, 10, 13, 113), c(5, 113 + 1.01e-7 * 3))
#-- hist-equidist
for (d in c(0.999e-7, 1.001e-7)) print(hist(c(0.5, 1.5), breaks = c(0, 1, 2 + d), plot = FALSE)$equidist)
for (d in c(0.999e-7, 1.001e-7)) print(hist(c(500, 1500), breaks = 1000 * c(0, 1, 2 + d), plot = FALSE)$equidist)
#-- axis-ticks-unit
for (w in c(7.77, 7.785, 15.545, 15.565)) { plot(1:2); par(usr = c(0, w, 0, 1)); print(axis(1)) }
#-- axis-tick-just-outside
for (k in c(0.99e-10, 1.01e-10)) { plot(1:2); par(usr = c(2 * k, 10, k, 4)); print(axis(1)); print(axis(2)) }
for (k in c(0.99e-10, 1.01e-10)) { plot(1:2); par(usr = c(0, 10 - 2 * k, 0, 4 - k)); print(axis(1)); print(axis(2)) }
#-- arrows-shortest
plot(1:2); par(usr = c(0, par("pin")[1], 0, par("pin")[2]))
arrows(1, 1, 1.001001, 1); arrows(1, 1, 1, 1.001001); cat("drawn\n")
arrows(1, 1, 1.000999, 1); cat("skipped\n")
#-- wide-range
for (w in c(9e306, 1.1e307, 5e307, 1e308, 1.6e308)) { plot(c(0, w)); print(par("usr")) }
#-- margins-units
print(par("cra")); print(par("cin")); par(mar = rep(1, 4)); print(par("mai")); par(mai = rep(1, 4)); print(par("mar"))
#-- margins-overflow
par(mar = rep(1.24e307, 4)); print(par("mai")); par(mar = rep(1.25e307, 4)); print(par("mai"))
par(mai = rep(2.4e306, 4)); print(par("mar")); par(mai = rep(2.6e306, 4)); print(par("mar"))
#-- hist-auto-breaks-equidist
for (x in list(1700000000.123 + (0:9)/1000, c(1, 1 + 1e-10), 1e6 + c(0, 1e-3), 1.7e9 + c(0, 0.1, 0.3))) { cat(hist(x, plot = FALSE)$equidist, hist(x, breaks = "Sturges", plot = FALSE)$equidist, hist(x, breaks = 3, plot = FALSE)$equidist, ""); hist(x); cat(par("usr")[4], ""); hist(x, freq = TRUE); cat(par("usr")[4], "\n") }
x <- c(1, 1 + 1e-10); print(hist(x, breaks = hist(x, plot = FALSE)$breaks, plot = FALSE)$equidist)
#-- hist-name-in-lapply
print(lapply(mtcars[1:2], hist, plot = FALSE)$cyl$xname); print(sapply(list(1:3), hist, plot = FALSE, simplify = FALSE)[[1]]$xname)
#-- hist-freq-kinds
for (f in list("TRUE", "a", character(0), list(TRUE), 2i, 0i, 0.5, 0, NaN, NA_integer_, NA)) cat(tryCatch({ hist(1:3, breaks = 1:3, freq = f); par("usr")[4] }, error = function(e) conditionMessage(e)), "\n")
for (f in list("TRUE", 0, NaN, NA, logical(0), c(TRUE, FALSE))) cat(tryCatch({ hist(1:3, breaks = c(1, 1.5, 3), freq = f); par("usr")[4] }, error = function(e) conditionMessage(e)), "\n")
#-- hist-probability-kinds
for (p in list("TRUE", "T", "F", "true", "t", "a", NA_character_, 2, 0, NaN, NA, logical(0), c(1, 0))) cat(tryCatch({ hist(1:3, breaks = 1:3, probability = p); par("usr")[4] }, error = function(e) conditionMessage(e)), "\n")
#-- hist-breaks-number-least
for (b in c(0.99, 0.999999999, 1, 1.5, 0, -1, NaN, -Inf)) cat(tryCatch(hist(c(1, 2, 2, 3, 9), breaks = b, plot = FALSE)$breaks, error = function(e) conditionMessage(e)), "\n")
#-- hist-breaks-number-most
for (b in c(1e6, 1e6 + 0.001, 1e6 + 1)) print(length(hist(0:1, breaks = b, plot = FALSE)$counts))
#-- hist-sturges-letters
for (b in c("st", "ST", "Sturges")) print(hist(c(1, 2, 2, 3, 9), breaks = b, plot = FALSE)$breaks)
#-- hist-zero-width-tolerance
for (k in c(0.99, 1.01)) cat(hist(c(1, 3, 2 + k * 2e-7), breaks = c(0, 2, 2, 5, 9), plot = FALSE)$counts, "|", hist(c(1, 3, 2 + k * 1e-7), breaks = c(0, 2, 2, 2, 2, 5, 9), plot = FALSE)$counts, "\n")
#-- window-largest-double
for (r in list(c(1.4e308, 1.79e308), c(-1.4e308, -1.79e308), c(-1.79e308, -1.2e308), c(1.7e308, 1.72e308))) {
  plot(r); print(par("usr"), digits = 15); print(par("usr")[3:4] == c(-1, 1) * .Machine$double.xmax) }
#-- arrows-shortest-log
plot(c(1, 1000), 1:2, log = "x"); d <- 3.24 / par("pin")[1]
arrows(500, 1.5, 500 * 10^(0.001001 * d), 1.5); arrows(2, 1.5, 2 * 10^(0.001001 * d), 1.5); cat("drawn\n")
plot(1:2, c(1, 1000), log = "y"); d <- 3.24 / par("pin")[2]
arrows(1.5, 20, 1.5, 20 * 10^(0.001001 * d)); cat("drawn\n")
#-- arrows-exact
plot(1:2); par(usr = c(0, par("pin")[1], 0, 1)); arrows(0, 0.5, 0.001, 0.5); cat("drawn\n")
