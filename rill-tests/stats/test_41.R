# Rill corpus: weighted.mean()'s shapes, argument order, methods and refusals, against R 4.5.3.
# Each case runs in a fresh R session; its recorded output is test_41.out.json (run.py --regen).
#-- weighted-shapes
H <- function(e) cat(conditionMessage(e), "\n"); a <- matrix(1:6, 2); b <- matrix(1:6, 3)
tryCatch(weighted.mean(a, b), error = H); weighted.mean(a, a); weighted.mean(a, 1:6); weighted.mean(1:6, a); weighted.mean(a, b, na.rm = TRUE)
tryCatch(weighted.mean(a, array(1:6, 6)), error = H); weighted.mean(1:6, array(1:6, 6)); tryCatch(weighted.mean(matrix(1:6, 1), matrix(1:6, 6)), error = H)
tryCatch(weighted.mean(matrix(0, 0, 2), matrix(0, 0, 3)), error = H); weighted.mean(matrix(0, 0, 2), matrix(0, 0, 3), na.rm = TRUE)
#-- weighted-shapes-first-error
H <- function(e) cat(conditionMessage(e), "\n"); a <- matrix(1:6, 2); b <- matrix(1:6, 3)
tryCatch(weighted.mean(a, matrix(1:4, 2)), error = H); tryCatch(weighted.mean(matrix(letters[1:6], 2), b), error = H); tryCatch(weighted.mean(a, b, na.rm = stop("read")), error = H)
tryCatch(weighted.mean(matrix(c(1, NA, 3:6), 2), b), error = H); tryCatch(weighted.mean(a, matrix(0, 3, 2)), error = H); tryCatch(weighted.mean(matrix(50000L, 2, 3), matrix(50000L, 3, 2)), error = H)
#-- weighted-argument-order
weighted.mean(na.rm = { cat("n "); TRUE }, w = { cat("w "); 1:3 }, x = { cat("x "); 1:3 }); weighted.mean(na.rm = { cat("n "); TRUE }, x = { cat("x "); 1:3 }); weighted.mean(w = { cat("w "); 1:3 }, { cat("x "); 1:3 })
#-- weighted-argument-order-errors
H <- function(e) cat(conditionMessage(e), "\n")
tryCatch(weighted.mean(1:3, 1:2, na.rm = stop("n")), error = H); tryCatch(weighted.mean(1:3, 1:3, na.rm = stop("n")), error = H); tryCatch(weighted.mean("a", 1, na.rm = stop("n")), error = H)
tryCatch(weighted.mean(w = stop("w"), x = stop("x")), error = H); tryCatch(weighted.mean(na.rm = stop("n"), w = stop("w"), x = 1:3), error = H); tryCatch(weighted.mean(1:3, na.rm = stop("n")), error = H)
#-- weighted-quotient-overflow
weighted.mean(c(1e300, -1e300), c(1, -1 + 2^-50)); weighted.mean(c(-1e300, 1e300), c(1, -1 + 2^-50)); weighted.mean(c(1e300, -1e300), c(-1, 1 - 2^-50)); weighted.mean(c(-1e300, 1e300), c(-1, 1 - 2^-50))
#-- weighted-cancelling-products
weighted.mean(c(1e20, 1, -1e20)); weighted.mean(c(1e20, 1, -1e20), c(1, 1, 1))
#-- weighted-user-class-lazy
weighted.mean.foo <- function(x, w, ...) { cat("foo "); w }
weighted.mean(w = { cat("w "); 2 }, x = { cat("x "); structure(1:3, class = "foo") }); weighted.mean.numeric <- 5; weighted.mean(1:3, 3:1)
#-- weighted-own-methods
weighted.mean.numeric <- function(x, w, ...) "numeric"
weighted.mean(1:3, 1:3)
#-- weighted-own-methods-matrix
weighted.mean.matrix <- function(x, w, ...) "matrix"
weighted.mean(1:4, 1:4); weighted.mean(matrix(1:4, 2), 1:4)
#-- weighted-own-methods-default
f <- function() { weighted.mean.default <- function(x, w, ...) "default"; weighted.mean(1:3, 1:3) }
weighted.mean(1:3, 1:3); f()
#-- weighted-partial-name
weighted.mean(c(1, NA, 3), 1:3, na = TRUE)
#-- weighted-na-rm-na
tryCatch(weighted.mean(1:3, 1:3, na.rm = NA), error = function(e) cat(conditionMessage(e), "\n"))
#-- weighted-na-rm-one
weighted.mean(c(1, NA, 3), 1:3, na.rm = 1)
#-- weighted-na-rm-null
tryCatch(weighted.mean(1:3, 1:3, na.rm = NULL), error = function(e) cat(conditionMessage(e), "\n"))
#-- weighted-missing-weight-nan
weighted.mean(c(NaN, 1), c(1, NA)); weighted.mean(c(1, NaN), c(NA, 1))
#-- weighted-missing-weight-inf
weighted.mean(c(Inf, 1), c(1, NA)); weighted.mean(c(1, 2), c(Inf, NA))
