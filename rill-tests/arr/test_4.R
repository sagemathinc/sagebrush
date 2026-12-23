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
#-- product-two-na-refused
array(1, c(NA, NA))
#-- product-na-zero-refused
array(1, c(0, NA))
#-- product-past-refused
array(1, c(2^30, 2^30, 8))
#-- product-past-zero-refused
length(array(1, c(2^30, 2^30, 2^30, 0)))
