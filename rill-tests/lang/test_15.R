# Rill corpus: ... written in expression() and alist(), which keep it whatever it holds.  Recorded on R 4.5.3.
#-- dots-kept-count
f <- function(...) c(length(expression(...)), length(alist(...))); f(); f(1); f(a, b)
f <- function(...) c(length(expression(1, ..., 2)), length(alist(a = 1, ..., b = 2)), length(alist(..., ...)), length(alist(x = ...))); f(); f(5); f(5, 6)
#-- dots-kept-value
f <- function(...) expression(...); f(); f(a = x, y)
f <- function(...) identical(alist(...)[[1]], quote(...)); f(); f(1, 2)
f <- function(...) names(alist(a = 1, ..., b = 2)); f(); f(z = 3)
#-- dots-kept-inside
f <- function(...) { h <- function() c(length(alist(...)), length(expression(...))); h() }; f(); f(1, 2)
f <- function(...) length(eval(quote(alist(...)))); f(); g <- function(...) f(...); g()
#-- dots-kept-outside
m <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
m(length(expression(...))); m(length(alist(...))); f <- function(x) c(m(length(expression(...))), m(length(alist(...)))); f(1)
#-- dots-kept-spliced
x <- 3; f <- function(...) bquote(.(x) + ..(alist(...)), splice = TRUE); f(); f(1)
f <- function(...) length(as.call(alist(...))); f()
