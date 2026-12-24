# tryCatch(), withCallingHandlers() and try() given their code through `...`, and the order colSums() and rowSums()
# evaluate an array's arguments in (R 4.5.3).

#-- dots-value
f <- function(...) tryCatch(..., error = function(e, ...) "E")
f(1 + 1)

#-- dots-error
f <- function(...) tryCatch(..., error = function(e, ...) "E")
f(stop("x"))

#-- dots-as-expr
g <- function(...) tryCatch(expr = ..., error = function(e) "E")
tryCatch(g(1 + 1), error = function(e) cat(conditionMessage(e), "\n"))

#-- dots-handler-too
h <- function(...) tryCatch(..., finally = cat("fin\n"))
h(stop("x"), error = function(e) "handled")
h(3, error = function(e) "handled")

#-- dots-alone
k <- function(...) tryCatch(...)
k(5)
k(stop("x"), error = function(e) conditionMessage(e))
tryCatch(k(), error = function(e) conditionMessage(e))

#-- dots-warning
f <- function(...) tryCatch(..., warning = function(w) "W")
f(warning("x"))
f(2)

#-- dots-calling-handler
f <- function(...) withCallingHandlers(..., warning = function(w) { cat("w\n"); invokeRestart("muffleWarning") })
f({warning("x"); 7})

#-- dots-try
f <- function(...) try(..., silent = TRUE)
f(3)
class(f(stop("x")))

#-- array-sums-order
a <- array(1:8, c(2, 2, 2))
rowSums(na.rm = {cat("n\n"); TRUE}, dims = {cat("d\n"); 1}, x = {cat("x\n"); a})
colSums(a, na.rm = {cat("n\n"); TRUE}, dims = {cat("d\n"); 2})

#-- array-sums-dots
f <- function(...) colSums(...)
f(array(1:8, c(2, 2, 2)), dims = 2)
tryCatch(f(array(1:8, c(2, 2, 2)), stop("d")), error = function(e) conditionMessage(e))

#-- array-sums-error
rowSums(array(1:8, c(2, 2, 2)), stop("d"))
