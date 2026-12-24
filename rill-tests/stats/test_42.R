# Rill corpus: weighted.mean() at the limits of doubles, weights left out by a function around, and unused arguments, against
# R 4.5.3.  Each case runs in a fresh R session; its recorded output is test_42.out.json (run.py --regen).
#-- weighted-limit-products
M <- .Machine$double.xmax; W <- function(...) cat(format(weighted.mean(...), digits = 15), "")
W(M/5, 5); W(-M/5, 5); W(M/3, 3); W(M/2, 2); W(M/7, 7); W(c(M/5, 1), c(5, 1)); W(c(M/5, 2^960), c(5, 1)); W(c(M/5, M/5), c(5, 5)); W(c(M, M, -M), c(1, 1, 1)); W(c(M, -M, M), c(1, 1, 1))
#-- weighted-limit-weights
M <- .Machine$double.xmax; W <- function(...) cat(format(weighted.mean(...), digits = 15), "")
W(c(.5, .5, .5), c(M, 2^959, 1)); W(c(.5, .5, .5), c(1, M, 2^959)); W(c(.5, .5, .5), c(2^959, 2^950, M)); W(c(.5, .5, .5), c(M, 2^959, 2^959)); W(c(.5, .5), c(M, 2^960)); W(rep(.5, 4), c(M, 2^959, 2^958, 1)); W(c(1, 1, 1), c(M, M, -M))
#-- weighted-limit-alone
M <- .Machine$double.xmax; weighted.mean(c(M, 2^959, 1)); weighted.mean(c(M, 2^960)); weighted.mean(c(M, M)); weighted.mean(c(-M, -M))
#-- weighted-omitted-passed-on
H <- function(e) cat(conditionMessage(e), "\n"); f <- function(x, w) weighted.mean(x, w); g <- function(x, w) f(x, w); f(1:3); f(1:3, 3:1); g(1:3); sapply(list(1:3), f)
h <- function(x, w, r) weighted.mean(x, w = w, na.rm = TRUE); h(c(1, NA, 3)); k <- function(x, w = v, v) weighted.mean(x, w); k(1:3); k(1:3, v = 3:1); d <- function(x, ...) weighted.mean(x, ...); d(1:3); d(1:3, 3:1)
#-- weighted-omitted-used
H <- function(e) cat(conditionMessage(e), "\n"); k <- function(x, w) weighted.mean(x, w + 0); tryCatch(k(1:3), error = H); k <- function(x, w) weighted.mean(x, (w)); tryCatch(k(1:3), error = H)
k <- function(x, n) weighted.mean(x, na.rm = n); tryCatch(k(1:3), error = H); k <- function(x, w = stop("dflt")) weighted.mean(x, w); tryCatch(k(1:3), error = H); k <- function(x) weighted.mean(x); tryCatch(k(), error = H)
k <- function(x, w) { if (missing(w)) cat("none "); weighted.mean(x, w) }; k(1:3); k(1:3, 3:1)
#-- weighted-unused
H <- function(e) cat(conditionMessage(e), "\n")
weighted.mean(1:3, 1:3, na = stop("unused")); weighted.mean(1:3, 1:3, { cat("read "); TRUE }); weighted.mean(c(1, NA, 3), 1:3, TRUE); weighted.mean(c(1, NA, 3), 1:3, na.rm = TRUE, 5); weighted.mean(1:3, foo = stop("a"), 3:1)
weighted.mean(1:3, weights = 3:1); weighted.mean(w = 3:1, x = 1:3, zz); tryCatch(weighted.mean(1:3, 1:2, foo = stop("a")), error = H); sapply(list(1:3), weighted.mean, 3:1, 7)
