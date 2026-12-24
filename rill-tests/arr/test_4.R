# array()'s extents: which of its errors comes, at the limits of their product.
#-- product-na
f <- function(...) tryCatch({array(1, c(...)); cat("ok\n")}, error = function(e) cat(conditionMessage(e), "\n"))
f(NA); f(NA, 2, 5); f(3, NA); f(NA, 1); f(NA, 1048576)
#-- product-large
f <- function(...) tryCatch({array(1, c(...)); cat("ok\n")}, error = function(e) cat(conditionMessage(e), "\n"))
f(2^30, 2^30); f(2^22, 2^30, 2); f(2^26, 2^26 + 1); f(2^30, 2^30, 2^2); f(-2^30, -2^30)
#-- product-negative
f <- function(...) tryCatch({array(1, c(...)); cat("ok\n")}, error = function(e) cat(conditionMessage(e), "\n"))
f(-1); f(-1, 3); f(-1, 0); f(0, -1); f(-1, -1); f(-1, 2, -3); f(-2^30, 2^30)
#-- product-zero
dim(array(1, c(0, 5))); dim(array(1, c(2^30, 0, 2^30)))
#-- product-two-na
array(1, c(NA, NA))
#-- product-na-zero
array(1, c(0, NA))
#-- product-past
array(1, c(2^30, 2^30, 8))
#-- product-past-zero
length(array(1, c(2^30, 2^30, 2^30, 0)))
#-- product-zero-large
f <- function(...) tryCatch(cat(length(array(1, c(...))), "\n"), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(0, 2^21, 2^21, 2^21); f(2^21, 2^21, 2^21, 0); do.call(f, as.list(c(0, rep(2^30, 40))))
#-- product-na-counts
f <- function(...) tryCatch(cat(length(array(1, c(...))), "\n"), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(NA, NA); f(NA, NA, 1); f(NA, NA, 2); f(NA, 2^31 - 1, -2); f(NA, 2^31 - 1, -3); f(NA, 2^21, -2); f(NA, NA, NA)
#-- product-first-bad
f <- function(...) tryCatch(cat(length(array(1, c(...))), "\n"), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(0, NA); f(NA, 0); f(0, -1, NA); f(0, NA, -1); f(-1, -1, 2)
#-- product-two-to-63
f <- function(...) tryCatch(cat(length(array(1, c(...))), "\n"), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(2^30, 2^30, 7); f(2^30, 2^30, 8); f(2^31 - 1, 2^31 - 1, 2); f(2^31 - 1, 2^31 - 1, 3); f(2^30, -2^30, -7); f(2^30, -2^30, -8)
#-- product-two-to-52
f <- function(...) tryCatch(cat(length(array(1, c(...))), "\n"), error = function(e, ...) cat(conditionMessage(e), "\n"))
f(2^26, 2^26, 2); f(-1, -1, 2^26, 2^26, 2)
#-- product-past-double
f <- function(...) tryCatch(cat(length(array(1, c(...))), "\n"), error = function(e, ...) cat(conditionMessage(e), "\n"))
do.call(f, as.list(c(rep(2^30, 34), 0))); do.call(f, as.list(c(rep(2^30, 35), 0)))
#-- length-product-in-doubles
f <- function(d) tryCatch(length(array(1, d)), error = conditionMessage); f(c(2^27 - 1, 2^27 + 1, 512)); f(c(2^27 - 1, 2^27 + 1, 511)); f(c(2^27 - 1, 2^27 + 1, 512, 0)); f(c(2^27 - 1, 2^27 + 1, rep(2^30, 32), 1024, 0))
